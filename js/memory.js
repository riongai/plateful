/* The in-memory driver for tests. Loaded only by ../tests/build_test_app.py, after github.js.
   Remote = window.__SEED__ ({path: data}). With ?keep=1 the remote and the offline switch survive a reload
   (sessionStorage), like a real server would.

   window.__mockGit:
     files()           every remote file, {path: data}
     writes            every push/remove in order; failed ones carry `failed` (the status)
     pulls             count of pulls answered
     failNext(status)  the next request (pull, push or remove) fails with that status (0 = network)
     setOffline(b)     every request fails as a network error while true
     setLatency(ms)    delay per request (default 60)
     setTimeoutMs(ms)  like github.js, a request slower than this (default 20000) fails as a network error
                       ('timed out'); a push or remove still lands on the remote afterwards, like a real one can
     edit(path, data)  another device changes the remote file (data null = deletes it)
     release()         with __TEST__.hold, the first pull waits for this */
(function () {
  'use strict';
  const P = window.P;
  const T = window.__TEST__ || {};
  const KEY = '__mockGit';
  const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
  const keep = new URLSearchParams(location.search).get('keep') === '1';
  let n = 0;
  function hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(16); }
  const newSha = (data) => 'm' + Date.now().toString(36) + (++n) + '-' + hash(JSON.stringify(data));

  const remote = new Map();
  let offline = false;
  let saved = null;
  try { saved = keep ? JSON.parse(sessionStorage.getItem(KEY) || 'null') : null; if (!keep) sessionStorage.removeItem(KEY); } catch (e) { saved = null; }
  if (saved && saved.remote) {
    Object.keys(saved.remote).forEach((p) => remote.set(p, saved.remote[p]));
    offline = !!saved.offline;
  } else {
    const seed = window.__SEED__ || {};
    Object.keys(seed).forEach((p) => remote.set(p, { sha: newSha(seed[p]) + '-' + p.length, data: clone(seed[p]) }));
  }
  function save() {
    try { sessionStorage.setItem(KEY, JSON.stringify({ remote: Object.fromEntries(remote), offline: offline })); } catch (e) {}
  }
  save();

  const writes = [];
  let failCode = null;
  let latency = 60;
  let limit = 20000;
  let held = !!T.hold;
  let releaseFn = null;
  const heldP = held ? new Promise((r) => { releaseFn = r; }) : null;
  const api = { pulls: 0 };

  function err(status) { const e = new Error('mock-git ' + status); e.status = status; e.safeMsg = 'mock ' + status; return e; }
  const wait = () => new Promise((r) => setTimeout(r, latency));
  /* run op; if it takes longer than the limit the caller gets a timeout but op carries on (and may land) */
  function timed(op, entryOf) {
    const p = op();
    if (latency <= limit) return p;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        const e = err(0); e.safeMsg = 'timed out';
        const en = entryOf && entryOf(); if (en) en.timedOut = true;
        reject(e);
      }, limit);
      p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
    });
  }
  function gate() {
    if (offline) throw err(0);
    if (failCode !== null) { const s = failCode; failCode = null; throw err(s); }
  }

  const driver = {
    name: 'memory',
    pull(known) { return timed(() => this._pull(known)); },
    push(path, data, sha, msg) { const box = {}; return timed(() => this._push(path, data, sha, msg, box), () => box.entry); },
    remove(path, sha, msg) { const box = {}; return timed(() => this._remove(path, sha, msg, box), () => box.entry); },
    async _pull(known) {
      if (held) await heldP;
      await wait();
      gate();
      api.pulls++;
      const files = {};
      remote.forEach((v, p) => { if (!known || known[p] !== v.sha) files[p] = { sha: v.sha, data: clone(v.data) }; });
      const deleted = Object.keys(known || {}).filter((p) => !remote.has(p));
      return { files: files, deleted: deleted };
    },
    async _push(path, data, sha, msg, box) {
      const entry = { kind: 'put', path: path, msg: msg, sha: sha, data: clone(data), at: Date.now() };
      box.entry = entry;
      await wait();
      try {
        gate();
        const cur = remote.get(path);
        if (cur && !sha) throw err(422); // GitHub: "sha wasn't supplied"
        if (cur ? cur.sha !== sha : !!sha) throw err(cur ? 409 : 404);
      } catch (e) { entry.failed = e.status; writes.push(entry); throw e; }
      const s = newSha(data);
      remote.set(path, { sha: s, data: clone(data) });
      entry.newSha = s;
      writes.push(entry);
      save();
      return s;
    },
    async _remove(path, sha, msg, box) {
      const entry = { kind: 'remove', path: path, msg: msg, sha: sha, at: Date.now() };
      box.entry = entry;
      await wait();
      try {
        gate();
        const cur = remote.get(path);
        if (!cur) throw err(404);
        if (cur.sha !== sha) throw err(409);
      } catch (e) { entry.failed = e.status; writes.push(entry); throw e; }
      remote.delete(path);
      writes.push(entry);
      save();
    },
  };

  Object.assign(api, {
    files: () => { const o = {}; remote.forEach((v, p) => { o[p] = clone(v.data); }); return o; },
    sha: (p) => (remote.get(p) || {}).sha || null,
    writes: writes,
    failNext: (status) => { failCode = status; },
    setOffline: (b) => { offline = !!b; save(); if (!offline) window.dispatchEvent(new Event('online')); },
    setLatency: (ms) => { latency = ms; },
    setTimeoutMs: (ms) => { limit = ms; },
    edit: (path, data) => { if (data === null) remote.delete(path); else remote.set(path, { sha: newSha(data), data: clone(data) }); save(); },
    release: () => { if (held) { held = false; releaseFn(); } },
    isHeld: () => held,
  });
  window.__mockGit = api;
  P.drivers = P.drivers || {};
  P.drivers.memory = driver;
})();
