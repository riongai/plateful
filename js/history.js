/* P.history: every logged set, normalised, across blocks (log/<block>/) and the old log (log/old/<date>.json, from the old training app).
   Entry: {date, at, block, wk, sid, n, name, lib, v, sets: [{w, r, u}], by?, text, id?}
   Units are labels: never converted, except lb / 2.20462 inside best() scoring. */
(function () {
  'use strict';
  const P = window.P;
  const LB = 2.20462;
  const IDS = 'abcdefgh';
  let cache = null;
  let libSeen = false;
  const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
  const low = (s) => str(s).trim().toLowerCase();
  const num = (v) => { const m = String(v || '').replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
  const isBW = (v) => /bw|body/i.test(String(v || ''));

  function libId(name) {
    try {
      const f = P.library && P.library.find && P.library.find(name);
      return f ? (typeof f === 'string' ? f : f.id || '') : '';
    } catch (e) { return ''; }
  }
  function blockData(id) {
    const cur = P.program && P.program.block;
    if (cur && cur.id === id) return cur;
    return P.store.get('program/blocks/' + id + '.json');
  }
  /* the page's vOf and uOf, for any block */
  const vOf = (d) => (!d ? 'main' : typeof d.v === 'string' ? d.v : d.alt === true ? 'a' : 'main');
  function exOf(b, d) {
    const s = b && Array.isArray(b.sessions) ? b.sessions.find((x) => x.id === d.sid) : null;
    return s ? s.ex.find((e) => e.n === d.n) || null : null;
  }
  function asDone(e, v) {
    if (!e || v === 'main') return e;
    if (v === 'x') return { u: 'kg' };
    const a = e.alts && v.length === 1 ? e.alts[IDS.indexOf(v)] : null;
    return a ? Object.assign({ u: 'kg' }, a) : e;
  }
  function unitOf(b, d) {
    if (d && (d.u === 'kg' || d.u === 'lb')) return d.u;
    const x = asDone(exOf(b, d), vOf(d));
    return x && x.u === 'lb' ? 'lb' : 'kg';
  }

  function build() {
    const out = [];
    libSeen = !!(P.library && P.library.find);
    P.store.list('log/').forEach((p) => {
      const m = /^log\/([^/]+)\/([^/]+)\.json$/.exec(p);
      if (!m) return;
      const f = P.store.get(p);
      if (!f || typeof f !== 'object') return;
      if (m[1] === 'old') {
        const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(m[2]);
        if (!dm) return;
        const at = new Date(+dm[1], +dm[2] - 1, +dm[3], 12).getTime();
        (Array.isArray(f.entries) ? f.entries : []).forEach((e, i) => {
          if (!e || typeof e !== 'object') return;
          const u = e.unit === 'lb' ? 'lb' : 'kg';
          const name = str(e.name);
          out.push({ date: m[2], at: at + i, block: 'old', wk: null, sid: null, n: null, name: name, lib: str(e.lib) || libId(name), v: null,
            sets: (Array.isArray(e.sets) ? e.sets : []).filter((s) => s && typeof s === 'object').map((s) => ({ w: e.bw === true && !(num(s.w) > 0) ? 'BW' : str(s.w), r: str(s.r), u: u })),
            by: str(f.by) || undefined, text: str(e.notes) });
        });
        return;
      }
      const b = blockData(m[1]);
      const docs = f.docs && typeof f.docs === 'object' ? f.docs : {};
      Object.keys(docs).forEach((id) => {
        const d = docs[id];
        if (!d || typeof d !== 'object') return;
        const u = unitOf(b, d);
        const v = vOf(d);
        const x = asDone(exOf(b, d), v);
        const name = str(d.name) || (x && x.name) || '';
        const at = +d.at || 0;
        out.push({ id: id, date: at ? P.dayKey(at) : '', at: at, block: m[1], wk: +d.wk || null, sid: str(d.sid), n: str(d.n), name: name, lib: libId(name), v: v,
          sets: (Array.isArray(d.sets) ? d.sets : []).filter((s) => s && typeof s === 'object').map((s) => ({ w: str(s.kg), r: str(s.r), u: u })),
          text: str(d.text) });
      });
    });
    out.sort((a, b) => a.at - b.at);
    return out;
  }
  function all() {
    if (!cache || (!libSeen && P.library && P.library.find)) cache = build();
    return cache;
  }
  P.store.on('log/', () => { cache = null; });
  P.store.on('program/', () => { cache = null; });

  function matcher(q) {
    const k = low(q);
    const lib = libId(q);
    return (e) => (k && low(e.name) === k) || (e.lib && (e.lib === q || (lib && e.lib === lib)));
  }

  /* newest entry for that exercise with reps logged, before `beforeAt` (ms), optionally filtered */
  function last(q, beforeAt, filter) {
    if (!q) return null;
    const hit = matcher(q);
    const lim = beforeAt == null ? Infinity : +beforeAt;
    const A = all();
    for (let i = A.length - 1; i >= 0; i--) {
      const e = A[i];
      if (e.at >= lim || !hit(e) || !e.sets.some((s) => s.r)) continue;
      if (filter && !filter(e)) continue;
      return e;
    }
    return null;
  }

  /* best set by estimated max (Epley on kg; lb / 2.20462 for scoring only; bodyweight sets score r/1000) */
  function best(q) {
    const hit = matcher(q);
    let b = null;
    all().forEach((e) => {
      if (!hit(e)) return;
      e.sets.forEach((s) => {
        const r = parseInt(s.r, 10);
        if (!isFinite(r)) return;
        const v = num(s.w);
        const bw = isBW(s.w) || !isFinite(v);
        const sc = bw ? r / 1000 : (s.u === 'lb' ? v / LB : v) * (1 + r / 30);
        if (!b || sc > b.score) b = { w: s.w, r: s.r, u: s.u, score: sc, entry: e, text: (bw ? (s.w || 'BW') : s.w + ' ' + s.u) + ' × ' + r };
      });
    });
    return b;
  }

  P.history = { all: all, last: last, best: best, unitOf: unitOf };
})();
