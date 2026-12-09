/* P.program: the current block, its week, the session queue from the log, the short day, Done. */
(function () {
  'use strict';
  const P = window.P;
  const fns = [];
  let cache = null;
  let cacheKey = '';
  let refused = false; // the block file is on the phone but the app can't use it
  let warned = '';

  function load() {
    refused = false;
    const c = P.store.get('program/current.json');
    const id = c && typeof c.block === 'string' ? c.block : '';
    if (!id) return null;
    const b = P.store.get('program/blocks/' + id + '.json');
    if (!b) return null;
    const refuse = () => { refused = true; if (warned !== id) { warned = id; console.warn('[program] block ' + id + ' has ids or a shape the app cannot use; not loaded'); } return null; };
    if (typeof b !== 'object' || !Array.isArray(b.sessions) || !Array.isArray(b.weeks)) return refuse();
    /* ids become doc ids, file names, element ids and selectors: refuse a block whose ids could break them */
    const okIds = b.sessions.every((s) => s && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s.id) && Array.isArray(s.ex) &&
      s.ex.every((e) => e && /^[0-9a-z]+$/i.test(String(e.n)) && (!e.alts || Array.isArray(e.alts)))) &&
      b.weeks.every((w, i) => w && +w.n === i + 1);
    if (!okIds) return refuse();
    if (!b.id) b.id = id;
    if (!Array.isArray(b.queue) || !b.queue.length) b.queue = b.sessions.map((s) => s.id);
    return b;
  }
  function block() {
    const key = JSON.stringify([P.store.get('program/current.json'), (P.store.list('program/blocks/') || []).length]);
    if (!cache || key !== cacheKey) { cache = load(); cacheKey = key; }
    return cache;
  }
  const atMidnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const parseDay = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };

  /* 1..weeks, from each week's start date (local time) */
  function week(date) {
    const b = block();
    if (!b) return 1;
    const day = atMidnight(date ? new Date(date) : new Date());
    let wk = 1;
    b.weeks.forEach((w, i) => { const s = parseDay(w.start); if (s && day >= s) wk = (+w.n || i + 1); });
    return Math.max(1, Math.min(b.weeks.length, wk));
  }

  /* the session with the newest activity (doc `at`, or the file's `done`); if its file has `done`, or it was
     last touched before today, the one after it; with nothing logged, the first */
  function next(now) {
    const b = block();
    if (!b) return null;
    const q = b.queue;
    let best = null;
    P.store.list('log/' + b.id + '/').forEach((p) => {
      const m = /\/w(\d+)-(.+)\.json$/.exec(p);
      const f = P.store.get(p);
      if (!m || !f) return;
      let t = 0;
      Object.keys(f.docs || {}).forEach((k) => { const a = +(f.docs[k] && f.docs[k].at) || 0; if (a > t) t = a; });
      const act = Math.max(t, +f.done || 0);
      if (act && q.includes(m[2]) && (!best || act > best.act)) best = { sid: m[2], act: act, done: !!f.done };
    });
    if (!best) return q[0];
    const i = q.indexOf(best.sid);
    const today = atMidnight(now ? new Date(now) : new Date()).getTime();
    return best.done || best.act < today ? q[(i + 1) % q.length] : q[i];
  }

  /* Done: mark that session's file for the week. Resolves when saved on the phone. */
  function done(wk, sid) {
    const b = block();
    if (!b) return Promise.reject(new Error('no program loaded'));
    const path = 'log/' + b.id + '/w' + wk + '-' + sid + '.json';
    const f = P.store.get(path) || { docs: {} };
    if (!f.docs) f.docs = {};
    f.done = Date.now();
    return P.store.put(path, f, 'done w' + wk + '-' + sid);
  }

  /* a short day: that day's sleep under 5 h, or woken 3+ times */
  function shortDay(dayKey) {
    const d = P.store.get(P.dayPath(dayKey || P.dayKey()));
    const s = d && d.sleep;
    if (!s || typeof s !== 'object') return false;
    const h = parseFloat(s.h);
    const w = parseInt(s.wakes, 10);
    return (isFinite(h) && h < 5) || (isFinite(w) && w >= 3);
  }

  function onChange(fn) { fns.push(fn); return () => { const i = fns.indexOf(fn); if (i >= 0) fns.splice(i, 1); }; }
  P.store.on('program/', () => { cache = null; const b = block(); fns.slice().forEach((f) => { try { f(b); } catch (e) { console.error(e); } }); });

  P.program = {
    get block() { return block(); },
    week: week,
    next: next,
    done: done,
    shortDay: shortDay,
    onChange: onChange,
    /* 'refused' when the block file is here but unusable; null otherwise (a missing block is just "none yet") */
    problem: () => { block(); return refused ? 'refused' : null; },
    REFUSED_TITLE: 'The program file couldn\'t be loaded',
    REFUSED_TEXT: 'It has ids the app can\'t use. Your logged sets are safe. The Coach needs to fix the program file.',
    session: (sid) => { const b = block(); return b ? b.sessions.find((s) => s.id === sid) || null : null; },
  };
})();
