/* P.store: local-first files. A mirror of the data repo in IndexedDB, a dirty queue, debounced pushes,
   three-way merge on conflict, and a status for the header chip. See CLAUDE.md "P.store".
   Rule: a put is on the phone (IndexedDB) before it resolves; nothing local is dropped by a sync. */
(function () {
  'use strict';
  const P = window.P;
  const T = P.test;
  const DB_NAME = T ? 'plateful-test' : 'plateful';
  const DEBOUNCE = 4000;
  const PULL_EVERY = 60000;
  const BACKOFF = [2000, 5000, 15000, 30000, 60000];
  const READY_WAIT = 8000; // ready resolves after the first pull, or after this long without one
  const WRITABLE = [
    /^log\/(?!old\/)[a-z0-9-]+\/[a-z0-9-]+\.json$/,
    /^days\/\d{4}-\d{2}\/\d{4}-\d{2}-\d{2}\.json$/,
    /^foods\/[a-z0-9-]+\.json$/,
    /^library\/custom\.json$/,
    /^profile\.json$/,
    /^settings\.json$/,
    /^program\/proposals\/[a-z0-9-]+\.review\.json$/,
  ];
  const clone = P.clone;
  const same = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);

  /* mirror: path -> {path, data, sha, base, dirty, del, msg}; ep (edit epoch) lives in memory only */
  const mirror = new Map();
  const ep = {};
  const timers = {};
  const listeners = [];
  const statusFns = [];
  let idb = null;
  let idbError = null;
  let driver = null;
  let started = false;
  let firstPullDone = false;
  let pullSettled = false; // the first pull has answered (or failed)
  let saving = 0; // puts still being written to the phone
  let st = { state: 'loading', pending: 0, lastSync: 0, error: '' };
  let fault = null; // {kind:'offline'|'auth'|'error'|'rate', msg}
  let retryTimer = null;
  let retryIdx = 0;
  let pullTimer = null;
  let chain = Promise.resolve();
  let readyResolve;
  const ready = new Promise((r) => { readyResolve = r; });

  const writable = (path) => typeof path === 'string' && !path.includes('..') && WRITABLE.some((re) => re.test(path));

  /* ---------------- IndexedDB ---------------- */
  function reqP(req) { return new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); }); }
  function openDb() {
    return new Promise((res, rej) => {
      if (!('indexedDB' in window)) { rej(new Error('IndexedDB is not available')); return; }
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('files')) d.createObjectStore('files', { keyPath: 'path' }); if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => {
        if (!r.error || r.error.name !== 'VersionError') { rej(r.error); return; }
        const r2 = indexedDB.open(DB_NAME); // upgraded elsewhere (another tab or a later app): open whatever is current
        r2.onsuccess = () => res(r2.result);
        r2.onerror = () => rej(r2.error);
      };
      r.onblocked = () => rej(new Error('IndexedDB blocked'));
    });
  }
  function wipeDb() {
    return new Promise((res) => {
      try { const r = indexedDB.deleteDatabase(DB_NAME); r.onsuccess = r.onerror = r.onblocked = () => res(); } catch (e) { res(); }
    });
  }
  /* the connection can die under us (iOS drops it: UnknownError / InvalidStateError, or onclose): reopen it */
  const DEAD = ['InvalidStateError', 'UnknownError'];
  let reopening = null;
  let saveTimer = null;
  function attach(d) {
    d.onclose = () => { if (idb === d) idb = null; if (unsaved.size) { clearTimeout(saveTimer); saveTimer = setTimeout(retryUnsaved, 500); } };
    d.onversionchange = () => { try { d.close(); } catch (e) {} if (idb === d) idb = null; };
    return d;
  }
  function reopen() {
    if (idb) return Promise.resolve(idb);
    if (!reopening) {
      reopening = openDb().then((d) => { idb = attach(d); reopening = null; return d; },
        (e) => { reopening = null; throw e; });
    }
    return reopening;
  }
  /* a frozen copy of this page came back (core.js, pageshow): it is about to reload, and writes and pushes nothing more */
  let stale = false;
  const checkStale = () => { if (stale) throw new Error('this page is out of date'); };
  async function tx(storeName, fn) {
    checkStale();
    if (!idb) await reopen();
    checkStale();
    return new Promise((res, rej) => {
      const d = idb; // a late failure on a dead connection must not close the one opened since
      const fail = (e) => { if (e && DEAD.includes(e.name)) { try { d && d.close(); } catch (x) {} if (idb === d) idb = null; } rej(e); };
      let t;
      try { t = d.transaction(storeName, 'readwrite'); fn(t.objectStore(storeName)); } catch (e) { fail(e); try { t && t.abort(); } catch (x) {} return; }
      t.oncomplete = () => res();
      t.onerror = (ev) => fail(t.error || (ev.target && ev.target.error) || new Error('IndexedDB write failed')); // t.error is still null here: the request has it
      t.onabort = () => fail(t.error || new Error('IndexedDB write aborted'));
      /* commit now: a closing page is torn down before the transaction would commit by itself, and the write is lost.
         Only oncomplete means saved. If commit() is missing or throws, the transaction still commits by itself. */
      try { if (typeof t.commit === 'function') t.commit(); } catch (x) {}
    });
  }
  function rec2db(r) { return { path: r.path, data: r.data, sha: r.sha || null, base: r.base === undefined ? null : r.base, dirty: !!r.dirty, del: !!r.del, msg: r.msg || '' }; }
  /* paths whose last IndexedDB save failed: saved again on the next put or flush */
  const unsaved = new Set();
  /* save one record; any failure marks the path unsaved and schedules another attempt */
  const savedFns = [];
  const persist = (r) => tx('files', (s) => s.put(rec2db(r))).then(() => {
    const was = unsaved.delete(r.path);
    if (idbError && !unsaved.size) { idbError = null; recompute(); }
    if (was) savedFns.slice().forEach((f) => { try { f(r.path); } catch (e) { console.error(e); } });
  }, (e) => {
    unsaved.add(r.path);
    idbError = e;
    recompute();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(retryUnsaved, 3000);
    throw e;
  });
  function retryUnsaved() {
    clearTimeout(saveTimer);
    unsaved.forEach((p) => { const r = mirror.get(p); if (!r) { unsaved.delete(p); return; } persist(r).catch(() => {}); });
  }
  const unpersist = (path) => tx('files', (s) => s.delete(path));
  const setMeta = (k, v) => tx('meta', (s) => s.put(v, k)).catch(() => {});

  /* ---------------- listeners and status ---------------- */
  function emit(paths) {
    if (!paths.length) return;
    listeners.slice().forEach((l) => {
      const hit = paths.filter((p) => p.startsWith(l.prefix));
      if (hit.length) try { l.fn(hit); } catch (e) { console.error('[store] listener threw', e); }
    });
  }
  function pendingCount() { let n = 0; mirror.forEach((r) => { if (r.dirty) n++; }); return n; }
  function recompute() {
    const pending = pendingCount();
    let state;
    if (!started) state = 'loading';
    else if (idbError) state = 'error';
    else if (!driver) state = 'local';
    else if (!pullSettled && !fault) state = firstPullDone ? 'checking' : 'loading';
    else if (fault && fault.kind === 'auth') state = 'auth';
    else if (fault && fault.kind === 'offline') state = 'offline';
    else if (fault) state = 'error';
    else state = pending ? 'pending' : 'synced';
    const error = idbError ? 'This phone could not save: ' + (idbError.name || 'storage error') : fault ? fault.msg : '';
    /* fresh: nothing on this phone yet and the first pull is still out: "Checking for your data…", not "no program" */
    const fresh = !!driver && !pullSettled && !fault && mirror.size === 0;
    const next = { state: state, pending: pending, lastSync: st.lastSync, error: error, phoneError: !!idbError, saving: saving, fresh: fresh };
    if (!same(next, st)) {
      st = next;
      statusFns.slice().forEach((f) => { try { f(Object.assign({}, st)); } catch (e) { console.error(e); } });
    }
  }

  /* ---------------- merge ---------------- */
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const idArray = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && x.id != null);
  /* three-way per key: changed locally since base wins, else remote; never drop a locally changed key */
  function mergeMap(base, local, remote, deep) {
    base = isObj(base) ? base : {};
    local = isObj(local) ? local : {};
    remote = isObj(remote) ? remote : {};
    const out = {};
    const keys = new Set([...Object.keys(remote), ...Object.keys(local), ...Object.keys(base)]);
    keys.forEach((k) => {
      const inL = k in local;
      const inR = k in remote;
      const localChanged = !same(base[k], local[k]) || (k in base) !== inL;
      if (localChanged) {
        if (inL) {
          if (deep && isObj(local[k]) && k === 'docs') out[k] = mergeMap(base[k], local[k], remote[k], false);
          else if (deep && (idArray(local[k]) || idArray(remote[k]))) out[k] = mergeIdArray(base[k], local[k], remote[k]);
          else out[k] = local[k];
        }
        // deleted locally: stays deleted
      } else if (inR) out[k] = remote[k];
    });
    return out;
  }
  function mergeIdArray(base, local, remote) {
    const m = (a) => new Map((Array.isArray(a) ? a : []).filter((x) => isObj(x) && x.id != null).map((x) => [String(x.id), x]));
    const B = m(base), L = m(local), R = m(remote);
    const out = [];
    const seen = new Set();
    const take = (id) => {
      if (seen.has(id)) return;
      seen.add(id);
      const lc = !same(B.get(id), L.get(id));
      if (lc) { if (L.has(id)) out.push(L.get(id)); } else if (R.has(id)) out.push(R.get(id));
    };
    (Array.isArray(remote) ? remote : []).forEach((x) => isObj(x) && x.id != null && take(String(x.id)));
    (Array.isArray(local) ? local : []).forEach((x) => isObj(x) && x.id != null && take(String(x.id)));
    B.forEach((_, id) => take(id));
    return out;
  }
  function merge(base, local, remote) {
    if (isObj(local) && isObj(remote)) {
      if (isObj(local.docs) || isObj(remote.docs)) {
        // log files: per doc id inside docs, per key for the rest (done…)
        const out = mergeMap(base, local, remote, true);
        if (!isObj(out.docs)) out.docs = {};
        return out;
      }
      return mergeMap(base, local, remote, true);
    }
    return same(base, local) ? remote : local;
  }
  P.storeMerge = merge; // exposed for tests

  /* ---------------- faults and retry ---------------- */
  function classify(e) {
    const s = e && typeof e.status === 'number' ? e.status : -1;
    if (s === 0) return { kind: 'offline', msg: 'No connection.' };
    if (e && e.rate) return { kind: 'rate', msg: 'GitHub rate limit; trying again shortly.' };
    if (s === 401 || s === 403) return { kind: 'auth', msg: 'GitHub refused the token (' + s + '). Check it in Settings.' };
    if (s === 404) return { kind: 'error', msg: 'GitHub could not find the repo or branch (404). Check Settings.' };
    return { kind: 'error', msg: 'Sync failed' + (s > 0 ? ' (' + s + ')' : '') + (e && e.safeMsg ? ': ' + e.safeMsg : '') + '.' };
  }
  function setFault(f) {
    fault = f;
    clearTimeout(retryTimer);
    retryTimer = null;
    if (f && f.kind !== 'auth') {
      const ms = BACKOFF[Math.min(retryIdx, BACKOFF.length - 1)];
      retryIdx++;
      retryTimer = setTimeout(() => { retryTimer = null; syncAll(); }, f.kind === 'rate' ? 60000 : ms);
    }
    if (!f) retryIdx = 0;
    recompute();
  }

  /* all remote work runs one at a time */
  function serial(fn) {
    const p = chain.then(fn, fn);
    chain = p.catch(() => {});
    return p;
  }

  /* ---------------- pull ---------------- */
  async function pullNow() {
    if (!driver) return [];
    const known = {};
    mirror.forEach((r, p) => { if (r.sha) known[p] = r.sha; });
    const res = await driver.pull(known);
    const changed = [];
    const writes = [];
    Object.keys(res.files || {}).forEach((path) => {
      const f = res.files[path];
      let r = mirror.get(path);
      if (!r) {
        r = { path: path, data: f.data, sha: f.sha, base: f.data, dirty: false, del: false };
        mirror.set(path, r);
      } else if (!r.dirty) {
        r.data = f.data; r.base = f.data; r.sha = f.sha;
      } else if (r.del) {
        // deleted here, changed there: keep theirs, the delete is dropped
        if (same(r.base, f.data)) { r.sha = f.sha; } else { r.data = f.data; r.base = f.data; r.sha = f.sha; r.dirty = false; r.del = false; }
      } else {
        const merged = merge(r.base, r.data, f.data);
        r.data = merged; r.base = f.data; r.sha = f.sha;
        if (same(merged, f.data)) r.dirty = false;
      }
      changed.push(path);
      writes.push(persist(r));
    });
    (res.deleted || []).forEach((path) => {
      const r = mirror.get(path);
      if (!r) return;
      if (!r.dirty) { mirror.delete(path); writes.push(unpersist(path)); changed.push(path); }
      else { r.sha = null; r.base = null; if (r.del) { mirror.delete(path); writes.push(unpersist(path)); changed.push(path); } else writes.push(persist(r)); }
    });
    await Promise.all(writes.map((w) => w.catch((e) => { idbError = e; })));
    emit(changed);
    return changed;
  }

  /* ---------------- push ---------------- */
  async function pushOne(path) {
    for (let attempt = 0; attempt < 3; attempt++) {
      checkStale();
      const r = mirror.get(path);
      if (!r || !r.dirty) return;
      const myEp = ep[path] || 0;
      const data = r.data;
      const msg = r.msg || ('update ' + path);
      try {
        if (r.del) {
          if (r.sha) await driver.remove(path, r.sha, msg);
          const now = mirror.get(path);
          if (now && (ep[path] || 0) === myEp && now.del) { mirror.delete(path); await unpersist(path).catch((e) => { idbError = e; }); }
          else if (now) { now.sha = null; now.base = null; await persist(now).catch((e) => { idbError = e; }); }
        } else {
          const sha = await driver.push(path, data, r.sha || null, msg);
          const now = mirror.get(path) || r;
          now.sha = sha;
          now.base = data;
          if ((ep[path] || 0) === myEp) { now.dirty = false; now.msg = ''; }
          await persist(now).catch((e) => { idbError = e; });
        }
        return;
      } catch (e) {
        const s = e && e.status;
        const conflict = s === 409 || s === 422 || (s === 404 && r.sha);
        if (!conflict || attempt === 2) throw e;
        await pullNow(); // merges our edits into theirs, then go round again
      }
    }
  }
  async function pushPaths(paths) {
    if (!driver) return;
    if (fault && fault.kind === 'auth') return;
    for (const p of paths) {
      await pushOne(p);
      recompute();
    }
  }
  function dirtyPaths() { const a = []; mirror.forEach((r, p) => { if (r.dirty) a.push(p); }); return a; }

  async function guarded(fn) {
    if (stale) return null;
    try {
      const out = await fn();
      pullSettled = true;
      if (driver) { st.lastSync = Date.now(); setMeta('lastSync', st.lastSync); }
      setFault(null);
      return out;
    } catch (e) {
      pullSettled = true;
      setFault(classify(e));
      return null;
    }
  }
  /* push then pull everything; used by retries, online and "Sync now" */
  function syncAll() {
    if (!driver) return Promise.resolve();
    Object.keys(timers).forEach((p) => { clearTimeout(timers[p]); delete timers[p]; });
    return serial(() => guarded(async () => { await pushPaths(dirtyPaths()); await pullNow(); }));
  }
  function schedulePush(path) {
    clearTimeout(timers[path]);
    timers[path] = setTimeout(() => {
      delete timers[path];
      if (!driver || (fault && fault.kind === 'auth')) return; // sign-in needed: keep it dirty until Settings, Sync now or Done
      serial(() => guarded(() => pushPaths([path])));
    }, DEBOUNCE);
  }

  /* ---------------- public API ---------------- */
  function get(path) {
    const r = mirror.get(path);
    return !r || r.del ? null : clone(r.data);
  }
  function write(path, data, msg, del) {
    if (!writable(path)) throw new Error('read-only path in the app: ' + path);
    if (stale) return Promise.reject(new Error('this page is out of date')); // before the mirror changes
    let r = mirror.get(path);
    if (!r) { r = { path: path, data: null, sha: null, base: null, dirty: false, del: false }; mirror.set(path, r); }
    r.data = del ? null : clone(data);
    r.del = !!del;
    /* the commit message lists every change since the last push, e.g. "log w2-upper-b 1a; log w2-upper-b 2" */
    const m1 = msg || (del ? 'delete ' : 'update ') + path;
    const prev = r.dirty && r.msg ? r.msg.split('; ') : [];
    if (!prev.includes(m1) && prev.length < 8) prev.push(m1);
    r.msg = prev.join('; ');
    r.dirty = true;
    ep[path] = (ep[path] || 0) + 1;
    if (unsaved.size > (unsaved.has(path) ? 1 : 0)) retryUnsaved(); // other files the phone refused earlier
    saving++;
    recompute();
    return persist(r).then(() => {
      saving--;
      recompute();
      emit([path]);
      if (driver) schedulePush(path);
    }, (e) => {
      saving--;
      recompute();
      emit([path]);
      /* not on the phone, but still in memory and dirty: push it as usual, so it is at least in the repo */
      if (driver) schedulePush(path);
      const err = new Error('Could not save on this phone: ' + (e && e.name || 'storage error'));
      err.name = e && e.name || 'StorageError';
      err.idb = true;
      throw err;
    });
  }
  function put(path, data, msg) {
    if (data === undefined) throw new Error('put needs data');
    return write(path, data, msg, false);
  }
  function del(path, msg) { return write(path, null, msg, true); }
  function list(prefix) {
    const out = [];
    mirror.forEach((r, p) => { if (!r.del && p.startsWith(prefix || '')) out.push(p); });
    return out.sort();
  }
  function on(prefix, fn) {
    const l = { prefix: prefix || '', fn: fn };
    listeners.push(l);
    return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); };
  }
  function flush() {
    if (unsaved.size) retryUnsaved();
    if (!driver) return Promise.resolve();
    Object.keys(timers).forEach((p) => { clearTimeout(timers[p]); delete timers[p]; });
    if (fault && fault.kind === 'auth') fault = null; // a deliberate flush tries again
    return serial(() => guarded(() => pushPaths(dirtyPaths())));
  }
  function status() { return Object.assign({}, st); }
  function onStatus(fn) { statusFns.push(fn); return () => { const i = statusFns.indexOf(fn); if (i >= 0) statusFns.splice(i, 1); }; }

  function pickDriver() {
    const D = P.drivers || {};
    if (T && T.driver) return D[T.driver] || null;
    const gh = P.pref('gh', null);
    return gh && gh.token && D.github ? D.github : null;
  }
  /* settings changed: pick the driver again and sync */
  function reconnect() {
    driver = pickDriver();
    fault = null;
    retryIdx = 0;
    recompute();
    if (driver) return syncAll();
    return Promise.resolve();
  }

  async function start() {
    if (started) return ready;
    try {
      if (T && P.query().get('keep') !== '1') await wipeDb();
      idb = attach(await openDb());
      const all = await reqP(idb.transaction('files').objectStore('files').getAll());
      all.forEach((r) => mirror.set(r.path, { path: r.path, data: r.data, sha: r.sha, base: r.base, dirty: !!r.dirty, del: !!r.del, msg: r.msg }));
      try { st.lastSync = (await reqP(idb.transaction('meta').objectStore('meta').get('lastSync'))) || 0; } catch (e) {}
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {}
    } catch (e) {
      idbError = e;
      console.error('[store] IndexedDB failed', e && e.name);
    }
    driver = pickDriver();
    started = true;
    recompute();
    emit([...mirror.keys()]);
    const done = () => { if (!firstPullDone) { firstPullDone = true; readyResolve(); recompute(); } };
    setTimeout(done, READY_WAIT);
    if (driver) serial(() => guarded(async () => { await pullNow(); await pushPaths(dirtyPaths()); })).then(done, done);
    else done();
    pullTimer = setInterval(() => {
      if (!driver || document.visibilityState !== 'visible' || pendingCount() || fault) return;
      serial(() => guarded(() => pullNow()));
    }, PULL_EVERY);
    return ready;
  }

  window.addEventListener('online', () => { if (driver) { fault = fault && fault.kind === 'auth' ? fault : null; syncAll(); } });
  window.addEventListener('pagehide', () => { flush(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
    else if (driver && !pendingCount() && !fault) serial(() => guarded(() => pullNow()));
  });

  P.store = {
    ready: ready,
    /* false while this path's latest content is only in memory (IndexedDB refused it) */
    isSaved: (path) => !unsaved.has(path),
    onSaved: (fn) => { savedFns.push(fn); return () => { const i = savedFns.indexOf(fn); if (i >= 0) savedFns.splice(i, 1); }; },
    start: start,
    get: get,
    put: put,
    del: del,
    list: list,
    on: on,
    flush: flush,
    retire: () => { stale = true; },
    pull: () => (driver ? serial(() => guarded(() => pullNow())) : Promise.resolve()),
    sync: syncAll,
    status: status,
    onStatus: onStatus,
    reconnect: reconnect,
    writable: writable,
    driverName: () => (driver ? driver.name : ''),
  };
})();
