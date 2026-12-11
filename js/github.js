/* The GitHub driver for P.store: one private data repo, read with the trees API, written with the contents API.
   The token lives only in P.pref('gh') on this phone and only ever goes in the Authorization header:
   never in a URL, a console line or an error message. */
(function () {
  'use strict';
  const P = window.P;
  const API = 'https://api.github.com';
  const DEFAULTS = { owner: 'riongai', repo: 'plateful-data', branch: 'main', token: '' };
  let rate = { remaining: null, reset: 0 };
  /* A request that hangs (weak gym signal) is cut off so the store's queue moves on; it then counts as offline
     (status 0) and is retried. A PUT that actually landed before the cut-off is safe: the retry carries the old
     sha, GitHub answers 409, the store pulls, merges (same content) and carries on. */
  const TIMEOUT = 20000;
  const TIMEOUT_TREE = 30000;

  function cfg(over) { return Object.assign({}, DEFAULTS, P.pref('gh', {}) || {}, over || {}); }
  const seg = (s) => encodeURIComponent(String(s));
  const enc = (path) => String(path).split('/').map(seg).join('/');

  function err(status, safeMsg, extra) {
    const e = new Error('GitHub ' + (status || 'network') + (safeMsg ? ': ' + safeMsg : ''));
    e.status = status;
    e.safeMsg = safeMsg || '';
    if (extra) Object.assign(e, extra);
    return e;
  }

  /* base64 <-> UTF-8 text, safe for any characters */
  function b64encode(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64decode(b64) {
    const bin = atob(String(b64).replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  const serialize = (path, data) => (/\.json$/.test(path) ? JSON.stringify(data, null, 1) + '\n' : String(data == null ? '' : data));
  const parse = (path, text) => (/\.json$/.test(path) ? JSON.parse(text) : text);

  async function call(method, url, body, c, opts) {
    c = c || cfg();
    if (!c.token) throw err(401, 'no token saved');
    const headers = { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + c.token, 'X-GitHub-Api-Version': '2022-11-28' };
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const init = { method: method, headers: headers, cache: 'no-store' };
    if (ctl) init.signal = ctl.signal;
    let timedOut = false;
    const timer = ctl ? setTimeout(() => { timedOut = true; ctl.abort(); }, (opts && opts.timeout) || TIMEOUT) : null;
    try {
      return await send(method, url, init, headers, body, opts);
    } catch (e) {
      if (timedOut) throw err(0, 'timed out');
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  async function send(method, url, init, headers, body, opts) {
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      if (init.body.length < 60000) init.keepalive = true; // let a save started on pagehide finish
    }
    let res;
    try {
      res = await fetch(API + url, init);
    } catch (e) {
      throw err(0, 'no connection');
    }
    const rem = res.headers.get('x-ratelimit-remaining');
    if (rem !== null) rate = { remaining: +rem, reset: (+res.headers.get('x-ratelimit-reset') || 0) * 1000 };
    if (res.ok) return res.status === 204 ? null : res.json();
    let msg = '';
    try { const j = await res.json(); msg = j && typeof j.message === 'string' ? j.message.slice(0, 120) : ''; } catch (e) {}
    if ((res.status === 403 || res.status === 429) && (rem === '0' || /rate limit/i.test(msg))) throw err(res.status, 'rate limit', { rate: true });
    if (opts && opts.allow && opts.allow.includes(res.status)) return { __status: res.status, message: msg };
    throw err(res.status, msg);
  }
  const repoUrl = (c) => '/repos/' + seg(c.owner) + '/' + seg(c.repo);

  async function pull(known) {
    const c = cfg();
    const tree = await call('GET', repoUrl(c) + '/git/trees/' + seg(c.branch) + '?recursive=1', undefined, c, { allow: [409], timeout: TIMEOUT_TREE });
    const files = {};
    const deleted = [];
    if (tree && tree.__status === 409) { // empty repo
      Object.keys(known || {}).forEach((p) => deleted.push(p));
      return { files: files, deleted: deleted };
    }
    if (tree.truncated) console.warn('[github] tree listing truncated');
    const want = [];
    const seen = new Set();
    (tree.tree || []).forEach((t) => {
      /* JSON and markdown, plus the watch Shortcut's text files (health/…/*.txt, read-only in the app) */
      if (t.type !== 'blob' || !(/\.(json|md)$/.test(t.path) || /^health\/.+\.txt$/.test(t.path))) return;
      seen.add(t.path);
      if (!known || known[t.path] !== t.sha) want.push(t);
    });
    Object.keys(known || {}).forEach((p) => { if (!seen.has(p)) deleted.push(p); });
    let i = 0;
    async function worker() {
      while (i < want.length) {
        const t = want[i++];
        const blob = await call('GET', repoUrl(c) + '/git/blobs/' + seg(t.sha), undefined, c);
        try { files[t.path] = { sha: t.sha, data: parse(t.path, b64decode(blob.content)) }; } catch (e) { console.warn('[github] skipped unreadable file', t.path); }
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);
    return { files: files, deleted: deleted };
  }

  async function push(path, data, sha, msg) {
    const c = cfg();
    const body = { message: msg || 'update ' + path, content: b64encode(serialize(path, data)), branch: c.branch };
    if (sha) body.sha = sha;
    const res = await call('PUT', repoUrl(c) + '/contents/' + enc(path), body, c);
    return res && res.content && res.content.sha;
  }
  async function remove(path, sha, msg) {
    const c = cfg();
    await call('DELETE', repoUrl(c) + '/contents/' + enc(path), { message: msg || 'delete ' + path, sha: sha, branch: c.branch }, c);
  }

  /* Settings > Test: a GET on the repo, reported in words. Never echoes the token. */
  async function test(over) {
    const c = cfg(over);
    if (!c.owner || !c.repo) return { ok: false, text: 'Enter the owner and the repo name.' };
    if (!c.token) return { ok: false, text: 'Enter a token first.' };
    try {
      const r = await call('GET', repoUrl(c), undefined, c);
      const push = r && r.permissions ? !!r.permissions.push : null;
      const vis = r && r.private ? 'private' : 'public';
      let text = 'Connected to ' + r.full_name + ' (' + vis + '). ';
      text += push === false ? 'The token can read but not write: give it Contents read and write.' : 'The token can read and write.';
      if (vis === 'public') text += ' Warning: this repo is public, and your log would be too.';
      return { ok: push !== false, text: text };
    } catch (e) {
      const s = e.status;
      if (s === 0) return { ok: false, text: 'No connection. Try again with signal.' };
      if (s === 401) return { ok: false, text: 'GitHub refused the token. It may be mistyped or expired.' };
      if (e.rate) return { ok: false, text: 'GitHub rate limit reached. Try again in a few minutes.' };
      if (s === 403) return { ok: false, text: 'The token is valid but may not use this repo.' };
      if (s === 404) return { ok: false, text: 'Repo not found, or the token cannot see it. Check owner, repo and the token\'s repository access.' };
      return { ok: false, text: 'GitHub answered ' + s + '. Try again later.' };
    }
  }

  P.drivers = P.drivers || {};
  P.drivers.github = { name: 'github', pull: pull, push: push, remove: remove, test: test, rate: () => Object.assign({}, rate), defaults: DEFAULTS, _b64: { encode: b64encode, decode: b64decode } };
})();
