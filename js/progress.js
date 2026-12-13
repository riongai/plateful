/* Progress tab: flags, sessions per week, the hand-back table, lift trends (the old log plus the block),
   weekly volume by muscle group, and body and food. Charts are hand-made inline SVG, no libraries.
   Every number carries its source: a title (doc id, old-log date, or "estimate"), and chart points show theirs on tap.
   Also registers P.progress: the page's bestFor / logLines and the share texts the Plan tab's Share uses.
   Units are labels: never converted, except lb ÷ 2.20462 when an estimated max has to be compared across units. */
(function () {
  'use strict';
  const P = window.P;
  const esc = P.esc;
  const LB = 2.20462;
  const IDS = 'abcdefgh';
  const DAY = 864e5;
  const PAIN = /\b(pain|hurt|hurts|sore|pinch|pinches|pinching|numb|tingl\w*|sharp|twinge|tweak\w*)\b/i;
  const PHYSIO = 'If that\'s pain rather than effort, get the physio to look at it.';
  const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
  const num = (v) => { const m = String(v || '').replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
  const isBW = (v) => /bw|body/i.test(String(v || ''));
  const low = (s) => str(s).trim().toLowerCase();
  const r1 = (x) => String(Math.round(x * 10) / 10);
  const planned = (e, w) => (w === 1 ? Math.max(e.min || 2, e.sets - 1) : e.sets);
  const vOf = (d) => (!d ? 'main' : typeof d.v === 'string' ? d.v : d.alt === true ? 'a' : 'main');
  const parseDay = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const dm = (key) => { const d = parseDay(key); return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : str(key); };
  const dmy = (key) => { const d = parseDay(key); return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : str(key); };
  const keyAdd = (key, n) => { const d = parseDay(key); d.setDate(d.getDate() + n); return P.dayKey(d); };
  const monday = (key) => { const d = parseDay(key); return keyAdd(key, -((d.getDay() + 6) % 7)); };
  const ttl = (s) => ' title="' + esc(s) + '"';

  /* ---------------- the block and its log (the page's helpers, taking the block) ---------------- */
  const blk = () => (P.program && P.program.block) || null;
  const sessOf = (b, sid) => (b && b.sessions.find((s) => s.id === sid)) || null;
  const exOf = (b, sid, n) => { const s = sessOf(b, sid); return s ? s.ex.find((e) => e.n === n) || null : null; };
  const altOf = (e, v) => (e && e.alts && v && v.length === 1 ? e.alts[IDS.indexOf(v)] || null : null);
  function eff(e, v, name) {
    if (!e || !v || v === 'main') return e;
    if (v === 'x') return Object.assign({}, e, { name: str(name), start: '', last: 'Not logged', cue: '', u: 'kg', isX: 1 });
    const a = altOf(e, v); return a ? Object.assign({}, e, { u: 'kg', cue: '', start: 'Find it', last: 'Not logged' }, a) : e;
  }
  function uOf(b, d) { if (d && (d.u === 'kg' || d.u === 'lb')) return d.u; const x = eff(exOf(b, d && d.sid, d && d.n), vOf(d), d && d.name); return x && x.u === 'lb' ? 'lb' : 'kg'; }
  function setsOf(d) { return Array.isArray(d && d.sets) ? d.sets.filter((s) => s && typeof s === 'object').map((s) => ({ kg: str(s.kg), r: str(s.r) })) : []; }
  function setsText(sets, u) {
    const g = [];
    sets.forEach((s) => { if (!s.r) return; const last = g[g.length - 1]; if (last && last.kg === s.kg) last.r.push(s.r); else g.push({ kg: s.kg, r: [s.r] }); });
    return g.map((x) => (x.kg ? (/[a-z]/i.test(x.kg) || isNaN(num(x.kg)) ? x.kg : x.kg + ' ' + u) + ' × ' : '') + x.r.join(', ')).join(', then ');
  }
  const sumText = (b, d) => [setsText(setsOf(d), uOf(b, d)), str(d.text)].filter(Boolean).join(' · ');
  function rng(reps) { const m = String(reps || '').match(/\d+/g) || []; return m.length ? { lo: +m[0], hi: +(m[1] || m[0]) } : null; }
  const hardSets = (d) => setsOf(d).filter((s) => s.r.trim()).length;

  /* the block's docs, {id: doc}, as the page's `notes` */
  function notesOf(b) {
    const n = {};
    if (!b) return n;
    P.store.list('log/' + b.id + '/').forEach((p) => {
      const f = P.store.get(p);
      const m = f && f.docs && typeof f.docs === 'object' ? f.docs : null;
      if (m) Object.keys(m).forEach((id) => { const d = m[id]; if (d && typeof d === 'object') n[id] = d; });
    });
    return n;
  }

  /* the page's bestFor, keeping the planned lift and the swaps apart */
  function bestFor(b, notes, sid, n) {
    let bm = null, ba = null;
    Object.keys(notes).forEach((k) => {
      const d = notes[k]; if (d.sid !== sid || d.n !== n) return;
      const u = uOf(b, d), alt = vOf(d) !== 'main';
      setsOf(d).forEach((s) => {
        const r = parseInt(s.r, 10); if (!isFinite(r)) return;
        const v = num(s.kg), bw = isBW(s.kg) || !isFinite(v);
        const c = { sc: bw ? r / 1000 : (u === 'lb' ? v / LB : v) * (1 + r / 30), t: (alt ? (str(d.name) || 'Something else') + ': ' : '') + (bw ? (s.kg || 'BW') : s.kg + ' ' + u) + ' × ' + r + ' (wk ' + (+d.wk || '?') + ')', id: k };
        if (alt) { if (!ba || c.sc > ba.sc) ba = c; } else if (!bm || c.sc > bm.sc) bm = c;
      });
    });
    return { main: bm, alt: ba, text: (bm || ba || {}).t || '' };
  }
  /* a hand-back lift can sit in more than one slot over the block (`also`: the RDL is Lower C 1 in week 1 and
     Full C 1 from week 2): the best over all of them */
  function slotsOf(h) { return [{ sid: h.sid, n: h.n }].concat(Array.isArray(h.also) ? h.also.filter((a) => a && a.sid && a.n != null) : []); }
  function bestOver(b, notes, slots) {
    const pick = (a, c) => (!a ? c : !c ? a : c.sc > a.sc ? c : a);
    let main = null, alt = null;
    slots.forEach((sl) => { const r = bestFor(b, notes, sl.sid, String(sl.n)); main = pick(main, r.main); alt = pick(alt, r.alt); });
    return { main: main, alt: alt, text: (main || alt || {}).t || '' };
  }
  function handback(b, notes) {
    return (b.handback || []).map((h) => Object.assign({}, h, { best: bestOver(b, notes, slotsOf(h)) }));
  }
  /* the week's queue (P.program.queue), as session objects */
  function queueOf(b, wn) {
    const q = P.program && P.program.queue ? P.program.queue(wn) : (b.queue || b.sessions.map((s) => s.id));
    return q.map((id) => sessOf(b, id)).filter(Boolean);
  }
  /* the page's logLines: week, then session, then exercise order */
  function ordered(b, notes, keep) {
    const S = b.sessions;
    return Object.keys(notes).map((k) => { const d = notes[k], si = S.findIndex((s) => s.id === d.sid), ei = si < 0 ? -1 : S[si].ex.findIndex((e) => e.n === d.n); return { id: k, d: d, o: [+d.wk || 0, si, ei] }; })
      .filter((x) => keep(x.d))
      .sort((a, c) => a.o[0] - c.o[0] || a.o[1] - c.o[1] || a.o[2] - c.o[2]);
  }
  function logLines(b, notes) {
    return ordered(b, notes, (d) => sumText(b, d)).map(({ id, d }) => {
      const s = sessOf(b, d.sid);
      return { id: id, d: d, h: 'Week ' + (+d.wk || '?') + ' · ' + (s ? s.name : '?') + ' · ' + str(d.n) + ' ' + (str(d.name) || 'Something else') + (vOf(d) !== 'main' ? ' (swap)' : ''), b: sumText(b, d), at: typeof d.at === 'number' ? new Date(d.at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : '' };
    });
  }
  const logText = (b, notes) => logLines(b, notes).map((l) => l.h + (l.at ? ' (' + l.at + ')' : '') + ': ' + l.b).join('\n');

  /* CSV: one row per set; a doc with a note and no sets gets one row. The note sits on the doc's first row. */
  function csvCell(v) {
    let s = str(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = '\'' + s; // spreadsheet formula guard
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function csv(b, notes) {
    const rows = [['date', 'week', 'session', 'n', 'exercise', 'variant', 'unit', 'set', 'weight', 'reps', 'note']];
    ordered(b, notes, (d) => setsOf(d).length || str(d.text)).forEach(({ d }) => {
      const s = sessOf(b, d.sid), v = vOf(d);
      const base = [typeof d.at === 'number' ? P.dayKey(d.at) : '', +d.wk || '', s ? s.name : str(d.sid), str(d.n), str(d.name) || 'Something else', v === 'main' ? 'planned' : v === 'x' ? 'typed in' : 'alternative ' + v, uOf(b, d)];
      const sets = setsOf(d);
      if (!sets.length) rows.push(base.concat(['', '', '', str(d.text)]));
      sets.forEach((st, i) => rows.push(base.concat([i + 1, st.kg, st.r, i === 0 ? str(d.text) : ''])));
    });
    return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }

  /* sessions per week: a session counts once it has a hard set (a set with reps); short = only its short lifts */
  function consistency(b, notes) {
    /* each week: its queue's sessions (the target), then any other session with a hard set that week */
    const out = b.weeks.map((w) => { const q = queueOf(b, w.n); return { w: w, target: q.length, s: q.map((s) => ({ s: s, ns: [], ids: [] })) }; });
    Object.keys(notes).forEach((k) => {
      const d = notes[k], wi = (+d.wk || 0) - 1, s = sessOf(b, d.sid);
      if (!out[wi] || !s || !hardSets(d)) return;
      let c = out[wi].s.find((x) => x.s.id === s.id);
      if (!c) { c = { s: s, ns: [], ids: [], extra: true }; out[wi].s.push(c); }
      if (!c.ns.includes(d.n)) c.ns.push(d.n);
      c.ids.push(k);
    });
    out.forEach((wk) => {
      wk.s.forEach((c) => { c.done = c.ns.length > 0; c.short = c.done && c.ns.every((n) => (c.s.short || []).includes(n)); });
      wk.done = wk.s.filter((c) => c.done).length;
      wk.short = wk.s.filter((c) => c.short).length;
    });
    return out;
  }

  /* "6" or "6 in week 1, 5 in weeks 2–4" */
  function targetText(C) {
    const runs = [];
    C.forEach((wk) => { const r = runs[runs.length - 1]; if (r && r.t === wk.target) r.to = wk.w.n; else runs.push({ t: wk.target, from: wk.w.n, to: wk.w.n }); });
    if (runs.length === 1) return String(runs[0].t);
    return runs.map((r) => r.t + ' in week' + (r.from === r.to ? ' ' + r.from : 's ' + r.from + '–' + r.to)).join(', ');
  }

  /* trainer summary: plain text */
  function summary(b, notes) {
    const cur = P.program.week();
    const L = [];
    L.push(b.name || 'Training block');
    L.push(dmy(b.start) + ' – ' + dmy(b.end) + ' (' + b.weeks.length + ' weeks)');
    L.push('');
    const C = consistency(b, notes);
    L.push('Sessions per week (target ' + targetText(C) + ')');
    C.forEach((wk) => {
      const n = wk.w.n;
      L.push('Week ' + n + ' (' + wk.w.d + '): ' + (n > cur && !wk.done ? 'not started' : wk.done + ' of ' + wk.target + (wk.short ? ', ' + wk.short + ' short' : '')));
    });
    L.push('');
    L.push('Numbers to hand back (aims if sleep allows)');
    handback(b, notes).forEach((h) => {
      const best = h.best.main ? h.best.main.t + (h.best.alt ? '; swap ' + h.best.alt.t : '') : h.best.text || 'not yet';
      L.push(h.lift + ': last logged ' + h.last + ' · week 1 ' + h.wk1 + ' · aim ' + h.aim + ' · best logged ' + best);
    });
    L.push('');
    L.push('Each lift: best set · last set');
    b.sessions.forEach((s) => {
      const lines = [];
      s.ex.forEach((e) => {
        const bf = bestFor(b, notes, s.id, e.n);
        if (!bf.text) return;
        let lastD = null;
        Object.keys(notes).forEach((k) => { const d = notes[k]; if (d.sid === s.id && d.n === e.n && hardSets(d) && (!lastD || (+d.at || 0) > (+lastD.at || 0))) lastD = d; });
        let last = '';
        if (lastD) {
          const ls = setsOf(lastD).filter((x) => x.r).slice(-1)[0];
          const u = uOf(b, lastD);
          last = (vOf(lastD) !== 'main' ? (str(lastD.name) || 'Something else') + ': ' : '') + (isBW(ls.kg) || isNaN(num(ls.kg)) ? (ls.kg || 'BW') : ls.kg + ' ' + u) + ' × ' + ls.r + ' (wk ' + (+lastD.wk || '?') + (lastD.at ? ', ' + dm(P.dayKey(lastD.at)) : '') + ')';
        }
        const best = bf.main ? bf.main.t + (bf.alt ? '; swap ' + bf.alt.t : '') : bf.text;
        lines.push('  ' + e.n + ' ' + e.name + ': best ' + best + (last ? ' · last ' + last : ''));
      });
      if (lines.length) { L.push(s.name + ' (' + s.tag + ')'); L.push.apply(L, lines); }
    });
    L.push('');
    L.push('Best = strongest set by estimated one-rep max (Epley). Weights as logged, kg or lb per exercise.');
    return L.join('\n');
  }

  /* ---------------- lifts: history matching, points, cards ---------------- */
  function libOf(name) { try { const f = P.library && P.library.find && P.library.find(name); return f ? (typeof f === 'string' ? f : f.id || '') : ''; } catch (e) { return ''; } }
  function matcher(name) { const k = low(name), lib = libOf(name); return (e) => (k && low(e.name) === k) || !!(lib && e.lib === lib); }
  const dayOf = (e) => (e.block === 'old' ? e.date : e.at ? P.dayKey(e.at) : e.date);
  function srcOf(b, e) {
    if (e.block === 'old') return { short: 'old log', long: 'old log' + (e.by ? ' (' + e.by + ')' : '') + ', ' + dm(e.date) + ', unit assumed', id: 'old log ' + e.date };
    const s = sessOf(b, e.sid);
    const where = e.block === (b && b.id) ? (s ? s.name : e.sid) + ' ' + e.n + ', week ' + e.wk : e.block + ' week ' + e.wk;
    return { short: 'week ' + (e.wk || '?'), long: where + (e.v && e.v !== 'main' ? ' (swap)' : '') + ', ' + dm(dayOf(e)), id: e.id || '' };
  }
  const setLine = (e) => setsText(e.sets.map((s) => ({ kg: s.w, r: s.r })), (e.sets[0] && e.sets[0].u) || 'kg');

  /* per day, the best set: Epley in the set's own unit (lb ÷ 2.20462 only to compare), reps for bodyweight lifts,
     heaviest weight for carries and holds (fx) */
  function points(card) {
    const byDay = {};
    card.ents.forEach((e) => {
      const day = dayOf(e);
      if (!day) return;
      e.sets.forEach((s) => {
        const r = parseInt(s.r, 10); if (!isFinite(r) || r <= 0) return;
        const w = num(s.w), sbw = isBW(s.w) || !isFinite(w);
        let v, cmp;
        if (card.bw) { v = r; cmp = r; } else if (sbw) return;
        else if (card.fx) { v = w; cmp = s.u === 'lb' ? w / LB : w; } else { v = w * (1 + r / 30); cmp = (s.u === 'lb' ? w / LB : w) * (1 + r / 30); }
        const c = { day: day, t: parseDay(day).getTime(), v: v, cmp: cmp, u: s.u, w: s.w, r: r, e: e, old: e.block === 'old' };
        if (!byDay[day] || cmp > byDay[day].cmp) byDay[day] = c;
      });
    });
    const pts = Object.keys(byDay).sort().map((k) => byDay[k]);
    let unit = card.bw ? 'reps' : '';
    if (!card.bw) {
      const us = new Set(pts.map((p) => p.u));
      unit = us.size === 1 ? [...us][0] : 'kg';
      if (us.size > 1) { card.mixed = true; pts.forEach((p) => { if (p.u === 'lb') { p.v = p.v / LB; p.conv = true; } }); }
    }
    card.unit = unit;
    return pts;
  }
  function parseAim(s) {
    const t = str(s);
    const m = /(\d+(?:\.\d+)?)\s*×\s*(\d+)/.exec(t);
    if (!m) return null;
    return isBW(t) ? { bw: true, r: +m[2], text: t } : { w: +m[1], r: +m[2], text: t };
  }

  function buildCards(b, notes) {
    const all = P.history ? P.history.all() : [];
    const used = new Set();
    const cards = [];
    const byKey = {};
    const add = (ex, s, hb) => {
      const key = libOf(ex.name) || low(ex.name);
      if (byKey[key]) { if (!byKey[key].slots.some((sl) => sl.s.id === s.id && sl.ex.n === ex.n)) byKey[key].slots.push({ s: s, ex: ex }); if (hb && !byKey[key].hb) byKey[key].hb = hb; return; }
      const hit = matcher(ex.name);
      const ents = all.filter(hit);
      if (!hb && !ents.length) return;
      ents.forEach((e) => used.add(e));
      const c = { name: ex.name, ex: ex, slots: [{ s: s, ex: ex }], hb: hb || null, ents: ents, bw: isBW(ex.start), fx: !!ex.fx, main: true };
      byKey[key] = c;
      cards.push(c);
    };
    (b.handback || []).forEach((h) => { const s = sessOf(b, h.sid), ex = exOf(b, h.sid, h.n); if (s && ex) add(ex, s, h); });
    b.sessions.forEach((s) => s.ex.forEach((ex) => add(ex, s, null)));
    /* swaps done in a card's slots, shown on that card under their own name */
    cards.forEach((c) => {
      const hit = matcher(c.name);
      c.instead = all.filter((e) => e.block === b.id && !hit(e) && c.slots.some((sl) => sl.s.id === e.sid && sl.ex.n === e.n) && e.sets.some((x) => x.r));
    });
    /* everything else: the old log and swaps that match no planned lift, one card per lift */
    const others = {};
    const order = [];
    all.forEach((e) => {
      if (used.has(e) || !e.sets.some((x) => x.r)) return;
      const key = e.lib || low(e.name);
      if (!others[key]) {
        const allBW = e.sets.every((x) => isBW(x.w) || !(num(x.w) > 0));
        others[key] = { name: e.name, ex: null, slots: [], hb: null, ents: [], bw: allBW, fx: false, main: false, instead: [] };
        order.push(others[key]);
      }
      const c = others[key];
      c.ents.push(e);
      if (!e.sets.every((x) => isBW(x.w) || !(num(x.w) > 0))) c.bw = false;
    });
    cards.forEach((c) => { c.pts = points(c); });
    order.forEach((c) => { c.pts = points(c); });
    order.sort((a, c) => (c.ents.length - a.ents.length) || a.name.localeCompare(c.name));
    return { main: cards, other: order };
  }

  /* ---------------- SVG chart ---------------- */
  function ticks(lo, hi, int) {
    if (!(hi - lo > 1e-9)) { const p = int ? 1 : Math.max(1, Math.abs(hi) * 0.05); lo -= p; hi += p; }
    let mag = Math.pow(10, Math.floor(Math.log10((hi - lo) / 2)));
    if (int && mag < 1) mag = 1;
    for (let k = 0; k < 12; k++) {
      for (const f of [1, 2, 2.5, 5]) {
        const st = f * mag;
        if (int && st % 1) continue;
        const a = Math.floor(lo / st + 1e-9) * st, c = Math.ceil(hi / st - 1e-9) * st;
        const n = Math.round((c - a) / st);
        if (n <= 2 && n >= 1) return { a: a, b: c, st: st, n: n };
      }
      mag *= 10;
    }
    return { a: lo, b: hi, st: hi - lo, n: 1 };
  }
  const tickTxt = (v, st) => (st < 1 ? (Math.round(v * 10) / 10).toFixed(1) : String(Math.round(v)));
  const monthTxt = (d) => d.toLocaleDateString('en-GB', { month: 'short' });
  const CH = []; // per chart: its points, for tap-to-source
  /* o: {pts: [{t, v, old, tip, faint?}], line?: pts for an extra line, aim?: {v, text}, unit, aria, int} */
  function chart(o) {
    const W = 340, H = 158, L = 34, R = 60, T = 20, B = 24;
    const pts = o.pts.slice().sort((a, c) => a.t - c.t);
    const main = o.line ? o.line : pts;
    const allT = pts.concat(o.line || []).map((p) => p.t);
    let t0 = Math.min.apply(null, allT), t1 = Math.max.apply(null, allT);
    if (t1 - t0 < 6 * DAY) { t0 -= 3 * DAY; t1 += 3 * DAY; }
    const vals = pts.concat(o.line || []).map((p) => p.v).concat(o.aim ? [o.aim.v] : []);
    const tk = ticks(Math.min.apply(null, vals), Math.max.apply(null, vals), o.int);
    const x = (t) => L + (t - t0) / (t1 - t0) * (W - L - R);
    const y = (v) => T + (1 - (v - tk.a) / (tk.b - tk.a)) * (H - T - B);
    const f1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
    const id = CH.push(pts) - 1;
    let s = '<svg class="ch" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.aria) + '" data-ch="' + id + '" preserveAspectRatio="xMidYMid meet">';
    for (let i = 0; i <= tk.n; i++) {
      const v = tk.a + i * tk.st, yy = f1(y(v));
      s += '<line class="g" x1="' + L + '" x2="' + (W - R + 6) + '" y1="' + yy + '" y2="' + yy + '"/><text class="yt" x="' + (L - 5) + '" y="' + f1(y(v) + 3.5) + '" text-anchor="end">' + tickTxt(v, tk.st) + '</text>';
    }
    // month labels on x
    const d0 = new Date(t0);
    const labs = [];
    for (let m = new Date(d0.getFullYear(), d0.getMonth() + 1, 1); m.getTime() <= t1; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) labs.push({ t: m.getTime(), txt: monthTxt(m), tick: true });
    if (!labs.length || x(labs[0].t) - L > 26) labs.unshift({ t: t0, txt: monthTxt(d0), tick: false });
    let lastX = -99;
    labs.forEach((l) => {
      const xx = x(l.t);
      if (xx - lastX < 24 || xx > W - R + 4) return;
      lastX = xx;
      if (l.tick) s += '<line class="xt" x1="' + f1(xx) + '" x2="' + f1(xx) + '" y1="' + (H - B) + '" y2="' + (H - B + 4) + '"/>';
      s += '<text class="mt" x="' + f1(xx + (l.tick ? 2 : 0)) + '" y="' + (H - 6) + '">' + esc(l.txt) + '</text>';
    });
    s += '<line class="ax" x1="' + L + '" x2="' + (W - R + 6) + '" y1="' + (H - B) + '" y2="' + (H - B) + '"/>';
    // aim
    let aimY = null;
    if (o.aim) {
      aimY = y(o.aim.v);
      s += '<line class="aim" x1="' + L + '" x2="' + (W - R + 6) + '" y1="' + f1(aimY) + '" y2="' + f1(aimY) + '"/><text class="al" x="' + (W - R + 8) + '" y="' + f1(aimY + 3.5) + '">aim ' + esc(o.aim.short || o.aim.label) + '</text>';
    }
    // faint raw points (bodyweight)
    if (o.line) pts.forEach((p) => { s += '<circle class="fd" cx="' + f1(x(p.t)) + '" cy="' + f1(y(p.v)) + '" r="2"/>'; });
    // the line: solid within a source, dashed across the gap between the old log and the block
    for (let i = 1; i < main.length; i++) {
      const a = main[i - 1], c = main[i];
      s += '<line class="' + (!!a.old !== !!c.old ? 'ln gap' : 'ln') + '" x1="' + f1(x(a.t)) + '" y1="' + f1(y(a.v)) + '" x2="' + f1(x(c.t)) + '" y2="' + f1(y(c.v)) + '"/>';
    }
    if (!o.line) {
      pts.forEach((p, i) => {
        const latest = i === pts.length - 1;
        s += '<circle class="' + (p.old ? 'pr' : 'pb') + (latest ? ' lt' : '') + '" cx="' + f1(x(p.t)) + '" cy="' + f1(y(p.v)) + '" r="' + (latest ? 4.6 : 3.4) + '"><title>' + esc(p.tip) + '</title></circle>';
      });
    } else if (main.length) {
      const p = main[main.length - 1];
      s += '<circle class="pb lt" cx="' + f1(x(p.t)) + '" cy="' + f1(y(p.v)) + '" r="4"><title>' + esc(p.tip) + '</title></circle>';
    }
    // direct labels: the latest value, and where the old log sits
    const lp = main[main.length - 1];
    if (lp) {
      let ly = y(lp.v) + 3.5;
      if (aimY != null && Math.abs(ly - 3.5 - aimY) < 12) ly = lp.v >= o.aim.v ? aimY - 8 : aimY + 15;
      const lx = x(lp.t) + 8;
      s += '<text class="dl" x="' + f1(Math.min(lx, W - 50)) + '" y="' + f1(Math.max(10, Math.min(H - B - 2, ly))) + '">' + esc(o.lastLabel || r1(lp.v)) + '</text>';
    }
    const olds = pts.filter((p) => p.old);
    if (olds.length) s += '<text class="rl" x="' + f1(x(olds[0].t)) + '" y="11">old log, unit assumed</text>';
    const blkPts = pts.filter((p) => !p.old);
    if (olds.length && blkPts.length) {
      const bx = x(blkPts[0].t), rx = x(olds[0].t);
      if (bx - rx > 112) s += '<text class="rl" x="' + f1(Math.min(bx, W - R - 46)) + '" y="11">this block</text>';
    }
    return s + '</svg>';
  }

  /* ---------------- render ---------------- */
  let root = null, dirty = true, volWeek = 0, moreOpen = false, timer = 0;
  const state = {};

  function liftCard(b, c, i) {
    const pts = c.pts;
    const unitWord = c.bw ? 'best reps' : c.fx ? 'heaviest weight, ' + c.unit : 'estimated max, ' + c.unit;
    const slotTxt = c.slots.map((sl) => sl.s.name + ' ' + sl.ex.n).join(', ');
    const aim = c.hb ? parseAim(c.hb.aim) : null;
    let aimV = null;
    if (aim) {
      if (c.bw && aim.bw) aimV = { v: aim.r, label: aim.r + ' reps' };
      else if (!c.bw && !aim.bw && c.unit === 'kg') aimV = { v: c.fx ? aim.w : aim.w * (1 + aim.r / 30), label: r1(c.fx ? aim.w : aim.w * (1 + aim.r / 30)), short: String(Math.round(c.fx ? aim.w : aim.w * (1 + aim.r / 30))) };
    }
    const fmtV = (p) => (c.bw ? p.r + ' reps' : r1(p.v) + ' ' + c.unit);
    pts.forEach((p) => {
      const src = srcOf(b, p.e);
      const set = (c.bw ? (isBW(p.w) || !(num(p.w) > 0) ? 'BW' : p.w + ' ' + p.u) : p.w + ' ' + p.u) + ' × ' + p.r;
      p.tip = dm(p.day) + ' · ' + src.long + (low(p.e.name) !== low(c.name) ? ' · as ' + p.e.name : '') + ' · best set ' + set +
        (c.bw ? '' : c.fx ? '' : ' · estimated max ' + r1(p.v) + ' ' + c.unit + (p.conv ? ' (lb ÷ 2.20462 to compare)' : '') + ' (estimate)') +
        (src.id ? ' · ' + src.id : '');
    });
    let svg = '';
    if (pts.length) {
      const first = pts[0], lastP = pts[pts.length - 1];
      const best = pts.reduce((a, p) => (p.cmp > a.cmp ? p : a), pts[0]);
      const aria = c.name + ', ' + unitWord + ': ' + pts.length + (pts.length === 1 ? ' day' : ' days') + ' logged from ' + dm(first.day) + ' to ' + dm(lastP.day) +
        (pts.some((p) => p.old) ? ' (' + pts.filter((p) => p.old).length + ' from the old log, unit assumed)' : '') +
        '. Best ' + fmtV(best) + ' on ' + dm(best.day) + '; latest ' + fmtV(lastP) + ' on ' + dm(lastP.day) + (aimV ? '; aim ' + aimV.label + (c.bw ? '' : ' ' + c.unit) : '') + '.';
      svg = chart({ pts: pts, aim: aimV, unit: c.unit, aria: aria, int: c.bw, lastLabel: c.bw ? lastP.r + ' reps' : r1(lastP.v) + ' ' + c.unit });
    }
    // best set and last 3 sessions
    const bestP = pts.length ? pts.reduce((a, p) => (p.cmp > a.cmp ? p : a), pts[0]) : null;
    const days = [];
    const seen = {};
    for (let k = c.ents.length - 1; k >= 0 && days.length < 3; k--) {
      const e = c.ents[k];
      if (!e.sets.some((x) => x.r)) continue;
      const d = dayOf(e);
      if (seen[d]) { seen[d].push(e); continue; }
      seen[d] = [e];
      days.push(d);
    }
    let h = '<article class="lc" id="lc-' + i + '"><header><h3>' + esc(c.name) + '</h3>' + (c.hb ? '<span class="tag">Hand-back</span>' : '') +
      '<p class="lc-s">' + (slotTxt ? esc(slotTxt) + ' · ' : '') + esc(unitWord) + (c.mixed ? ' (lb sets ÷ 2.20462 to compare)' : '') + '</p></header>';
    h += svg ? svg + '<p class="pt" aria-live="polite">Tap a point for its source.</p>' : '<p class="sub">' + (c.ents.length ? 'No sets with a weight to chart yet.' : 'Nothing logged yet.') + '</p>';
    h += '<dl class="lc-d">';
    if (bestP) {
      const src = srcOf(b, bestP.e);
      const set = (isBW(bestP.w) || !(num(bestP.w) > 0) ? 'BW' : bestP.w + ' ' + bestP.u) + ' × ' + bestP.r;
      h += '<div><dt>Best set</dt><dd' + ttl((src.id || src.long) + (c.bw || c.fx ? '' : ' · estimated max ' + r1(bestP.v) + ' ' + c.unit + ' (estimate)')) + '>' + esc(set) + ' <small>' + esc(src.short === 'old log' ? 'old log, ' + dm(bestP.day) : src.long) + (low(bestP.e.name) !== low(c.name) ? ', as ' + esc(bestP.e.name) : '') + '</small></dd></div>';
    }
    if (c.hb) {
      h += '<div><dt>Aim</dt><dd' + ttl('The plan\'s hand-back table' + (aimV && !c.bw ? '; estimated max ' + aimV.label + ' ' + c.unit + ' (estimate)' : '')) + '>' + esc(c.hb.aim) + ' by week 4' + (aimV && !c.bw ? ' <small>est. max ' + esc(aimV.label) + ' ' + c.unit + '</small>' : '') + '</dd></div>';
    }
    h += '</dl>';
    if (days.length) {
      h += '<h4>Last ' + (days.length === 1 ? 'session' : days.length + ' sessions') + '</h4><ul class="lc-l">' + days.map((d) => seen[d].map((e) => {
        const src = srcOf(b, e);
        return '<li' + ttl(src.id || src.long) + '><span class="lc-dt">' + esc(dm(d)) + '</span><span>' + esc(setLine(e)) + ' <small>' + esc(src.short === 'old log' ? 'old log' : src.long.replace(/, \d+ \w+$/, '')) + (low(e.name) !== low(c.name) ? ', as ' + esc(e.name) : '') + '</small></span></li>';
      }).join('')).join('') + '</ul>';
    }
    if (c.instead && c.instead.length) {
      h += '<p class="lc-x"><b>Done instead in this block</b>' + c.instead.slice(-3).map((e) => '<span' + ttl(e.id || '') + '>' + esc(e.name || 'Something else') + ': ' + esc(setLine(e)) + ' <small>(week ' + esc(e.wk) + ', ' + esc(e.id || '') + ')</small></span>').join('') + '</p>';
    }
    return h + '</article>';
  }

  function flags(b, notes, cards) {
    const out = [];
    // 1. no estimated-max gain across the last 3 exposures in the block
    cards.main.forEach((c) => {
      const bp = c.pts.filter((p) => !p.old && p.e.block === b.id);
      if (bp.length < 3) return;
      const l3 = bp.slice(-3);
      if (Math.max(l3[1].cmp, l3[2].cmp) <= l3[0].cmp) {
        const v = (p) => (c.bw ? p.r + ' reps' : r1(p.v));
        out.push({ k: 'Stalled', t: '<b>' + esc(c.name) + '</b>: no ' + (c.bw ? 'gain in best reps' : 'estimated-max gain') + ' across its last 3 sessions (' + l3.map((p) => esc(dm(p.day)) + ' ' + esc(v(p))).join(', ') + (c.bw ? '' : ' ' + c.unit + ', estimates') + ').', src: l3.map((p) => p.e.id).join(', ') });
      }
    });
    // 2. two or more sets below the rep range, on each slot's latest doc
    const latest = {};
    Object.keys(notes).forEach((k) => { const d = notes[k], key = d.sid + '|' + d.n; if (!latest[key] || (+d.wk || 0) > (+latest[key].d.wk || 0) || ((+d.wk || 0) === (+latest[key].d.wk || 0) && (+d.at || 0) > (+latest[key].d.at || 0))) latest[key] = { k: k, d: d }; });
    Object.keys(latest).forEach((key) => {
      const { k, d } = latest[key];
      const x = eff(exOf(b, d.sid, d.n), vOf(d), d.name);
      if (!x || x.fx) return;
      const R = rng(x.reps); if (!R) return;
      const lw = setsOf(d).map((s) => parseInt(s.r, 10)).filter((r) => isFinite(r) && r < R.lo).length;
      if (lw >= 2) {
        const s = sessOf(b, d.sid);
        out.push({ k: 'Below range', t: '<b>' + esc(str(d.name) || x.name) + '</b> (' + esc(s ? s.name : d.sid) + ' ' + esc(d.n) + ', week ' + esc(d.wk) + '): ' + lw + ' sets fell below ' + R.lo + ': drop the weight 5–10%.', src: k });
      }
    });
    // 3. notes that mention pain: the note, and the physio line. Nothing else.
    Object.keys(notes).forEach((k) => {
      const d = notes[k], t = str(d.text);
      if (!PAIN.test(t)) return;
      const s = sessOf(b, d.sid);
      out.push({ k: 'Note', note: true, t: '<b>' + esc(str(d.name) || 'Something else') + '</b> (' + esc(s ? s.name : d.sid) + ', week ' + esc(d.wk) + '): “' + esc(t) + '”<span class="ph">' + esc(PHYSIO) + '</span>', src: k });
    });
    P.store.list('days/').forEach((p) => {
      const m = /(\d{4}-\d{2}-\d{2})\.json$/.exec(p);
      if (!m || (b.start && m[1] < b.start)) return;
      const f = P.store.get(p), t = f && str(f.note);
      if (t && PAIN.test(t)) out.push({ k: 'Note', note: true, t: '<b>Day note</b> (' + esc(dm(m[1])) + '): “' + esc(t) + '”<span class="ph">' + esc(PHYSIO) + '</span>', src: 'day ' + m[1] });
    });
    return out;
  }

  function volume(b, notes) {
    const groups = (b.volume || []).map((v) => ({ key: v.key, muscle: v.muscle, plan: v.plan, before: v.before, hi: !!v.hi }));
    const gOf = {};
    groups.forEach((g) => { gOf[g.key] = g; });
    b.sessions.forEach((s) => s.ex.forEach((e) => { if (e.vg && !gOf[e.vg]) { gOf[e.vg] = { key: e.vg, muscle: e.vg, plan: null, before: null }; groups.push(gOf[e.vg]); } }));
    const weeks = b.weeks.map((w) => {
      const plan = {}, done = {}, ids = {};
      groups.forEach((g) => { plan[g.key] = 0; done[g.key] = 0; ids[g.key] = []; });
      queueOf(b, w.n).forEach((s) => s.ex.forEach((e) => { if (e.vg) plan[e.vg] += planned(e, w.n); }));
      return { w: w, plan: plan, done: done, ids: ids, tp: Object.values(plan).reduce((a, c) => a + c, 0), td: 0 };
    });
    Object.keys(notes).forEach((k) => {
      const d = notes[k], wk = weeks[(+d.wk || 0) - 1], e = exOf(b, d.sid, d.n);
      if (!wk || !e || !e.vg) return;
      const n = hardSets(d);
      if (!n) return;
      wk.done[e.vg] += n; wk.td += n; wk.ids[e.vg].push(k + ' (' + n + ')');
    });
    // check weeks 2+ against the plan's own table
    const off = [];
    weeks.slice(1).forEach((wk) => groups.forEach((g) => { if (g.plan != null && wk.plan[g.key] !== g.plan) off.push(g.muscle + ' week ' + wk.w.n + ': ' + wk.plan[g.key] + ' vs ' + g.plan); }));
    return { groups: groups, weeks: weeks, off: off };
  }

  function volHtml(b, V, wi) {
    const wk = V.weeks[wi];
    const max = Math.max(28, ...V.weeks.map((x) => Math.max(...Object.values(x.plan), ...Object.values(x.done))), ...V.groups.map((g) => g.before || 0));
    const pc = (v) => (v / max * 100).toFixed(1) + '%';
    const BL = String((b && b.prose && b.prose.volume && b.prose.volume.beforeLabel) || 'Before this block');
    let h = '<div class="weeks" role="group" aria-label="Week">' + V.weeks.map((x, i) => '<button type="button" data-vw="' + i + '" aria-pressed="' + (i === wi) + '">Week ' + x.w.n + '<span>' + esc(x.w.d) + '</span></button>').join('') + '</div>';
    h += '<p class="vtot">Week ' + wk.w.n + ': <b' + ttl('Sets with reps entered, from the log') + '>' + wk.td + '</b> hard sets done of <b' + ttl('Planned sets per exercise, summed' + (wk.w.n === 1 ? ' (week 1: one fewer, never below 2)' : '')) + '>' + wk.tp + '</b> planned.</p>';
    h += '<div class="rows vrows">' + V.groups.map((g) => {
      const d = wk.done[g.key], p = wk.plan[g.key];
      const tip = d ? 'Done: ' + wk.ids[g.key].join(', ') : 'Nothing logged for this group in week ' + wk.w.n;
      return '<div class="row' + (g.hi ? ' bk' : '') + '"><span>' + esc(g.muscle) + '</span><div class="trk" role="img" aria-label="' + esc(g.muscle + ': ' + d + ' of ' + p + ' planned sets' + (g.before != null ? ', ' + BL + ' ' + r1(g.before) : '')) + '"><div class="pl" style="width:' + pc(p) + '"></div><div class="fill" style="width:' + pc(Math.min(d, max)) + '"></div>' +
        (g.before != null ? '<div class="was" style="left:calc(' + pc(g.before) + ' - 1px)"></div>' : '') + '</div><span class="val"' + ttl(tip + ' · planned ' + p + ' (plan)' + (g.before != null ? ' · was ' + g.before + ' (' + BL + ', block.volume)' : '')) + '>' + d + ' <small>/ ' + p + '</small>' + (g.before != null ? '<small class="vw">was ' + Math.round(g.before) + '</small>' : '') + '</span></div>';
    }).join('') + '</div>';
    h += '<div class="key vkey"><span class="k-d">Done</span><span class="k-p">Planned</span><span class="k-w">' + esc(BL) + '</span></div>';
    const w1 = V.weeks[0], w2 = V.weeks[1];
    h += '<p class="sub vnote">A hard set is a set with reps entered. A swap or typed-in lift counts for the group of the lift it replaces. Week 1 plans one set fewer on most exercises, never below two: <b>' + w1.tp + '</b> sets' + (w2 ? '; weeks 2–' + V.weeks.length + ' plan <b>' + w2.tp + '</b>' : '') + '.' +
      (V.off.length ? ' <span class="warn">Differs from the plan\'s volume table: ' + esc(V.off.join('; ')) + '.</span>' : (w2 ? ' That matches the plan\'s volume table.' : '')) + '</p>';
    return h;
  }

  function consHtml(b, C) {
    const cur = P.program.week();
    return '<div class="cons">' + C.map((wk) => {
      const future = wk.w.n > cur && !wk.done;
      return '<div class="cw"><p class="cwh"><b>Week ' + wk.w.n + '</b> <span>' + esc(wk.w.d) + '</span> <span class="cwn"' + ttl('Sessions with at least one set with reps, from the log') + '>' + (future ? 'not started' : wk.done + ' of ' + wk.target + (wk.short ? ' · ' + wk.short + ' short' : '')) + '</span></p><div class="csr">' +
        wk.s.map((c) => '<span class="cs' + (c.done ? ' on' : '') + (c.short ? ' sh' : '') + '"' + ttl((c.done ? c.ids.join(', ') + (c.short ? ' · short day: only ' + (c.s.short || []).join(', ') : '') : c.s.name + ': not logged') + (c.extra ? ' · not in this week\'s plan, logged anyway' : '')) + '>' + esc(c.s.name) + (c.short ? '<small>short</small>' : '') + '</span>').join('') + '</div></div>';
    }).join('') + '</div>';
  }

  function dayFood(key) {
    let kcal = 0, p = 0, n = 0, got = false;
    if (P.food && typeof P.food.totals === 'function') {
      try { const t = P.food.totals(key); if (t && typeof t === 'object') { kcal = +t.kcal || 0; p = +t.p || 0; n = t.n != null ? +t.n || 0 : -1; got = true; } } catch (e) { got = false; }
    }
    const f = P.store.get(P.dayPath(key));
    const items = f && Array.isArray(f.food) ? f.food : [];
    if (!got) { items.forEach((x) => { kcal += +(x && x.kcal) || 0; p += +(x && x.p) || 0; }); n = items.length; }
    if (n < 0) n = items.length || (kcal > 0 ? 1 : 0);
    return { kcal: kcal, p: p, logged: n > 0 };
  }
  function bodyFood() {
    const keys = P.store.list('days/').map((p) => (/(\d{4}-\d{2}-\d{2})\.json$/.exec(p) || [])[1]).filter(Boolean).sort();
    // bodyweight, 7-day average
    const bw = [];
    keys.forEach((k) => { const f = P.store.get(P.dayPath(k)); const v = num(f && f.bw); if (v > 0) bw.push({ day: k, t: parseDay(k).getTime(), v: v }); });
    const avg = bw.map((p) => { const from = p.t - 6 * DAY; const win = bw.filter((q) => q.t >= from && q.t <= p.t); return { day: p.day, t: p.t, v: win.reduce((a, q) => a + q.v, 0) / win.length, n: win.length }; });
    let h = '<div class="two"><div><h3>Bodyweight, 7-day average</h3>';
    if (bw.length) {
      bw.forEach((p) => { p.tip = dm(p.day) + ': ' + r1(p.v) + ' kg (day ' + p.day + ')'; });
      avg.forEach((p) => { p.tip = dm(p.day) + ': 7-day average ' + r1(p.v) + ' kg over ' + p.n + (p.n === 1 ? ' weigh-in' : ' weigh-ins') + ' (estimate from days ' + keyAdd(p.day, -6) + ' to ' + p.day + ')'; });
      const la = avg[avg.length - 1];
      h += chart({ pts: bw, line: avg, aria: 'Bodyweight: ' + bw.length + ' weigh-ins from ' + dm(bw[0].day) + ' to ' + dm(la.day) + '; 7-day average now ' + r1(la.v) + ' kg.', lastLabel: r1(la.v) + ' kg' }) +
        '<p class="pt" aria-live="polite">Tap the chart for a day. Dots are single weigh-ins; the line is the 7-day average.</p>';
    } else h += '<p class="sub">No bodyweight logged yet.</p>';
    // waist: single readings, a line through them (Today, about weekly)
    const wa = [];
    keys.forEach((k) => { const f = P.store.get(P.dayPath(k)); const v = num(f && f.waist); if (v > 0) wa.push({ day: k, t: parseDay(k).getTime(), v: v, tip: dm(k) + ': waist ' + r1(v) + ' cm (day ' + k + ')' }); });
    h += '<h3 class="wst">Waist</h3>';
    if (wa.length) {
      const lw = wa[wa.length - 1];
      h += chart({ pts: wa, aria: 'Waist: ' + wa.length + (wa.length === 1 ? ' measurement' : ' measurements') + ' from ' + dm(wa[0].day) + ' to ' + dm(lw.day) + '; latest ' + r1(lw.v) + ' cm.', lastLabel: r1(lw.v) + ' cm' }) +
        '<p class="pt" aria-live="polite">Tap a point for its day.</p><p class="sub small">Trust a change of more than about 1 cm that holds for 2–3 weeks.</p>';
    } else h += '<p class="sub">No waist measurements yet.</p>';
    h += '</div><div><h3>Food, weekly average</h3>';
    const weeks = {};
    keys.forEach((k) => { const f = dayFood(k); if (!f.logged) return; const m = monday(k); (weeks[m] = weeks[m] || []).push({ k: k, f: f }); });
    const wk = Object.keys(weeks).sort().slice(-6).reverse();
    if (wk.length) {
      const tg = (k) => { if (!(P.food && typeof P.food.targets === 'function')) return null; try { return P.food.targets(k) || null; } catch (e) { return null; } };
      h += '<div class="scroll"><table class="stack fdt"><thead><tr><th>Week of</th><th class="num">Days logged</th><th class="num">kcal a day</th><th class="num">Protein a day</th></tr></thead><tbody>' + wk.map((m) => {
        const ds = weeks[m];
        const kc = ds.reduce((a, d) => a + d.f.kcal, 0) / ds.length, pr = ds.reduce((a, d) => a + d.f.p, 0) / ds.length;
        const ts = ds.map((d) => tg(d.k)).filter(Boolean);
        // a week is judged against base: the weekly carry-over moves single days, not the week's budget
        const tk = ts.length ? ts.reduce((a, t) => a + (+(t.base != null ? t.base : t.kcal) || 0), 0) / ts.length : null;
        const tp = ts.length ? ts.reduce((a, t) => a + (+t.prot || 0), 0) / ts.length : null;
        const src = 'Average over the days with food logged: ' + ds.map((d) => d.k).join(', ') + '; days without food are left out';
        return '<tr><td data-l="Week of">' + esc(dm(m)) + '</td><td class="num" data-l="Days logged"' + ttl(src) + '>' + ds.length + ' of 7</td>' +
          '<td class="num" data-l="kcal a day"' + ttl(src + (tk ? ' · target from Food' : '')) + '>' + Math.round(kc).toLocaleString('en-GB') + (tk ? ' <small>/ ' + Math.round(tk).toLocaleString('en-GB') + '</small>' : '') + '</td>' +
          '<td class="num" data-l="Protein a day"' + ttl(src + (tp ? ' · target from Food' : '')) + '>' + Math.round(pr) + ' g' + (tp ? ' <small>/ ' + Math.round(tp) + ' g</small>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="sub small">Averages over the days with food logged; a day with nothing logged is left out, not counted as zero.' + (P.food && typeof P.food.targets === 'function' ? ' Targets after the slash, from Food.' : '') + '</p>';
    } else h += '<p class="sub">No food logged yet.</p>';
    return h + '</div></div>';
  }


  /* ---------------- recovery: watch data (P.health) and typed sleep ----------------
     Plain numbers against the user's own recent average: no judgement words, no good/bad colours, no score. */
  const RDAYS = 28;
  // the research card (Training's research/cards/2026-12-13-adaptive-maintenance.md): wrist estimates, not a food input
  const AE_NOTE = 'Active energy is the watch\'s estimate from a wrist sensor and can be 30% or more out. It isn\'t used for food targets.';
  const CHD = []; // per day chart: [{x, tip}] for tap-to-source
  function dayChart(o) {
    const W = 340, H = 132, L = 34, R = 50, T = 14, B = 22;
    const n = o.days.length, sw = (W - L - R) / n;
    const xs = (i) => L + sw * (i + 0.5);
    const vals = o.vals.filter((v) => v != null);
    const tk = o.bar ? ticks(0, Math.max.apply(null, vals), o.int) : ticks(Math.min.apply(null, vals), Math.max.apply(null, vals), o.int);
    const y = (v) => T + (1 - (v - tk.a) / (tk.b - tk.a)) * (H - T - B);
    const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
    const id = CHD.push(o.days.map((k, i) => ({ x: xs(i), tip: o.tips[i] }))) - 1;
    let s = '<svg class="ch dch" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.aria) + '" data-dch="' + id + '" preserveAspectRatio="xMidYMid meet">';
    for (let i = 0; i <= tk.n; i++) {
      const v = tk.a + i * tk.st;
      s += '<line class="g" x1="' + L + '" x2="' + (W - R + 4) + '" y1="' + f1(y(v)) + '" y2="' + f1(y(v)) + '"/><text class="yt" x="' + (L - 5) + '" y="' + f1(y(v) + 3.5) + '" text-anchor="end">' + tickTxt(v, tk.st) + '</text>';
    }
    for (let i = n - 1; i >= 0; i -= 7) {
      s += '<line class="xt" x1="' + f1(xs(i)) + '" x2="' + f1(xs(i)) + '" y1="' + (H - B) + '" y2="' + (H - B + 4) + '"/><text class="mt" x="' + f1(xs(i)) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(dm(o.days[i])) + '</text>';
    }
    s += '<line class="ax" x1="' + L + '" x2="' + (W - R + 4) + '" y1="' + (H - B) + '" y2="' + (H - B) + '"/>';
    if (o.bar) {
      const bw = Math.max(2, sw * 0.68);
      o.vals.forEach((v, i) => {
        if (v == null) return;
        const top = y(v), base = y(tk.a);
        s += '<rect class="' + (o.cls ? o.cls[i] : 'bt') + '" x="' + f1(xs(i) - bw / 2) + '" y="' + f1(top) + '" width="' + f1(bw) + '" height="' + f1(Math.max(0.5, base - top)) + '"><title>' + esc(o.tips[i]) + '</title></rect>';
      });
    } else {
      let prev = -1;
      o.vals.forEach((v, i) => {
        if (v == null) return;
        if (prev === i - 1 && prev >= 0) s += '<line class="ln" x1="' + f1(xs(prev)) + '" y1="' + f1(y(o.vals[prev])) + '" x2="' + f1(xs(i)) + '" y2="' + f1(y(v)) + '"/>';
        s += '<circle class="pb" cx="' + f1(xs(i)) + '" cy="' + f1(y(v)) + '" r="2.6"><title>' + esc(o.tips[i]) + '</title></circle>';
        prev = i;
      });
    }
    let li = -1;
    o.vals.forEach((v, i) => { if (v != null) li = i; });
    if (li >= 0) s += '<text class="dv" x="' + f1(Math.min(xs(li) + 6, W - R + 8)) + '" y="' + f1(Math.max(10, Math.min(H - B - 2, y(o.vals[li]) + 3.5))) + '">' + esc(o.fmt(o.vals[li])) + '</text>';
    return s + '</svg>';
  }
  function avgOf(rows, f, n, skipToday) {
    const r = rows.slice(-n).filter((x) => !(skipToday && x.k === P.dayKey())).map(f).filter((v) => v != null);
    return r.length ? { v: r.reduce((a, v) => a + v, 0) / r.length, n: r.length } : null;
  }
  function recovery() {
    if (!P.health || !P.health.has()) return '<p class="sub">No watch data yet. Set up the shortcut: Settings (the gear, top right) → Watch data.</p>';
    const today = P.dayKey();
    const rows = [];
    for (let i = RDAYS - 1; i >= 0; i--) {
      const k = keyAdd(today, -i);
      const f = P.store.get(P.dayPath(k));
      const ts = f && f.sleep && typeof f.sleep === 'object' ? f.sleep : null;
      const th = ts && ts.h != null && ts.h !== '' && isFinite(num(ts.h)) ? num(ts.h) : null;
      const n = P.health.night(k), d = P.health.day(k) || {};
      rows.push({ k: k, sleep: th != null ? th : n && n.h != null ? n.h : null, typed: th != null, night: n, rhr: d.rhr, hrv: d.hrv, energy: d.energy, workouts: d.workouts || [] });
    }
    const span = dm(rows[0].k) + ' to ' + dm(today);
    const count = (f) => rows.filter((r) => f(r) != null).length;
    const charts = [
      { title: 'Sleep, hours', bar: true, f: (r) => r.sleep, fmt: (v) => r1(v) + ' h', cls: rows.map((r) => (r.typed ? 'bt' : 'bw')),
        tip: (r) => dm(r.k) + ': ' + (r.sleep == null ? 'no sleep recorded' : r1(r.sleep) + ' h ' + (r.typed ? '(typed on Today, ' + r.k + ')' : '(watch' + (r.night && r.night.wakes != null ? ', ' + r.night.wakes + (r.night.wakes === 1 ? ' wake-up' : ' wake-ups') + ' of ' + Math.round(P.health.WAKE_MIN_MS / 60000) + '+ min' : '') + ')')),
        note: '<span class="rk"><i class="k-bt"></i>Typed on Today</span><span class="rk"><i class="k-bw"></i>From the watch</span>' },
      { title: 'Resting heart rate, bpm', f: (r) => r.rhr, fmt: (v) => String(Math.round(v)), int: true, tip: (r) => dm(r.k) + ': ' + (r.rhr == null ? 'no reading' : r.rhr + ' bpm (watch, daily mean)') },
      { title: 'HRV, ms (daily mean)', f: (r) => r.hrv, fmt: (v) => String(Math.round(v)), int: true, tip: (r) => dm(r.k) + ': ' + (r.hrv == null ? 'no reading' : r.hrv + ' ms (watch, mean of the day\'s readings)') },
      { title: 'Active energy, kcal', bar: true, after: AE_NOTE, f: (r) => r.energy, fmt: (v) => String(Math.round(v)), int: true, cls: rows.map(() => 'bt'), tip: (r) => dm(r.k) + ': ' + (r.energy == null ? 'no reading' : r.energy + ' kcal (watch' + (r.k === today ? ', today so far' : '') + ')') },
    ];
    let h = '<div class="rec">';
    charts.forEach((c) => {
      const vals = rows.map(c.f);
      h += '<div class="rec-c"><h3>' + esc(c.title) + '</h3>';
      if (!vals.some((v) => v != null)) { h += '<p class="sub">None in the last ' + RDAYS + ' days.</p></div>'; return; }
      h += dayChart({ days: rows.map((r) => r.k), vals: vals, bar: !!c.bar, int: !!c.int, cls: c.cls, fmt: c.fmt, tips: rows.map(c.tip),
        aria: c.title + ', ' + span + ': ' + count(c.f) + ' days with a value; latest ' + c.fmt(vals.filter((v) => v != null).slice(-1)[0]) + '.' }) +
        (c.note ? '<p class="rkey">' + c.note + '</p>' : '') + '<p class="pt" aria-live="polite">Tap a day for its value and source.</p>' + (c.after ? '<p class="sub small">' + esc(c.after) + '</p>' : '') + '</div>';
    });
    h += '</div>';
    // 7-day vs 28-day averages, plain numbers
    const line = (label, f, unit, dec, skip) => {
      const a7 = avgOf(rows, f, 7, skip), a28 = avgOf(rows, f, RDAYS, skip);
      const fm = (a) => (a ? (dec ? r1(a.v) : String(Math.round(a.v))) + ' ' + unit + '<small>' + a.n + (a.n === 1 ? ' day' : ' days') + '</small>' : '–');
      return '<tr><th scope="row">' + esc(label) + '</th><td class="num">' + fm(a7) + '</td><td class="num">' + fm(a28) + '</td></tr>';
    };
    h += '<h3>Averages</h3><table class="rect"><thead><tr><th></th><th class="num">Last 7 days</th><th class="num">Last 28 days</th></tr></thead><tbody>' +
      line('Sleep', (r) => r.sleep, 'h', true) + line('Resting heart rate', (r) => r.rhr, 'bpm') + line('HRV', (r) => r.hrv, 'ms') + line('Active energy', (r) => r.energy, 'kcal', false, true) +
      '</tbody></table><p class="sub small">Means over the days that have a value; days without one are left out. Sleep is what you typed on Today where you typed it, the watch otherwise. Active energy leaves today out while it is still adding up.</p>';
    // workouts, last 14 days
    const ws = [];
    rows.slice(-14).forEach((r) => r.workouts.forEach((w) => ws.push(w)));
    ws.sort((a, c) => c.start - a.start);
    /* the ready-made shortcut sends no workouts (Shortcuts can't read them): no table and no line unless some arrive */
    if (ws.length) h += '<h3>Watch workouts, last 14 days</h3>' + ('<div class="scroll"><table class="stack rwt"><thead><tr><th>Date</th><th>Type</th><th class="num">Minutes</th><th class="num">kcal</th></tr></thead><tbody>' + ws.map((w) =>
        '<tr><td data-l="Date">' + esc(dm(P.dayKey(new Date(w.start)))) + ' ' + esc(P.hhmm ? P.hhmm(w.start) : '') + '</td><td data-l="Type">' + esc(w.type) + '</td><td class="num" data-l="Minutes">' + w.min + '</td><td class="num" data-l="kcal">' + (w.kcal == null ? '–' : w.kcal) + '</td></tr>').join('') + '</tbody></table></div>');
    const last = P.health.last();
    if (last) h += '<p class="src">From the watch via the Plateful health shortcut; newest data ' + esc(dm(P.dayKey(last))) + ' ' + esc(P.hhmm ? P.hhmm(last.getTime()) : '') + '.</p>';
    return h;
  }

  function render() {
    if (!root) return;
    dirty = false;
    CH.length = 0;
    CHD.length = 0;
    const b = blk();
    if (!b) {
      root.innerHTML = '<div class="band"><div class="in">' + P.noProgram('sub') + '</div></div>';
      return;
    }
    const notes = notesOf(b);
    const cur = P.program.week();
    if (!volWeek) volWeek = cur;
    const C = consistency(b, notes);
    const V = volume(b, notes);
    const cards = buildCards(b, notes);
    const F = flags(b, notes, cards);
    const wkNow = C[cur - 1], vNow = V.weeks[cur - 1];
    let h = '<div class="band top pgtop"><div class="in"><h2>Progress</h2><p class="lede">Week <b>' + cur + '</b> of ' + b.weeks.length + ' · <b' + ttl('Sessions with a set logged this week') + '>' + (wkNow ? wkNow.done : 0) + ' of ' + (wkNow ? wkNow.target : b.sessions.length) + '</b> sessions this week · <b' + ttl('Sets with reps entered this week, from the log') + '>' + (vNow ? vNow.td : 0) + '</b> of ' + (vNow ? vNow.tp : 0) + ' planned hard sets.</p></div></div>';
    // flags
    h += '<section class="band pgflags" aria-labelledby="pg-fl"><div class="in"><h2 id="pg-fl">Flags</h2>' +
      (F.length ? '<ul class="flags">' + F.map((f) => '<li class="' + (f.note ? 'fn' : '') + '"' + ttl(f.src) + '><span class="tag' + (f.note ? '' : ' n') + '">' + esc(f.k) + '</span> ' + f.t + ' <small class="fsrc">' + esc(f.src) + '</small></li>').join('') + '</ul>'
        : '<p class="sub">Nothing flagged: no stalled lift, no lift with two sets under its range, no note mentioning pain.</p>') + '</div></section>';
    // consistency
    h += '<section class="band alt"><div class="in"><h2>Sessions each week</h2><p class="sub">Target ' + esc(targetText(C)) + (/week/.test(targetText(C)) ? '' : ' a week') + '. A session counts once a set has reps; "short" means only its red-numbered lifts were logged.</p>' + consHtml(b, C) + '</div></section>';
    // hand-back
    const pr = b.prose && b.prose.handback ? b.prose.handback : {};
    h += '<section class="band"><div class="in"><h2>' + P.esc(pr.title || 'Numbers to hand back to the trainer') + '</h2><p class="sub">' + (P.prose ? P.prose(pr.sub || '') : esc(pr.sub || '')) + '</p>' +
      '<div class="scroll"><table class="stack hbt"><thead><tr><th>Lift</th><th class="num">Last logged</th><th class="num">Week 1</th><th class="num">Aim by week 4</th><th class="num">Best logged</th></tr></thead><tbody>' +
      handback(b, notes).map((r) => {
        const bm = r.best.main, ba = r.best.alt;
        const best = bm ? '<span' + ttl(bm.id + ' (estimated max picks it)') + '>' + esc(bm.t) + '</span>' + (ba ? '<small class="hbs"' + ttl(ba.id) + '>Swap: ' + esc(ba.t) + '</small>' : '') : ba ? '<span' + ttl(ba.id + ' (a swap; the planned lift has no sets yet)') + '>' + esc(ba.t) + '</span>' : 'Not yet';
        return '<tr><td data-l="Lift"><strong>' + esc(r.lift) + '</strong></td><td class="num" data-l="Last logged"' + ttl('Old log (the plan\'s table)') + '>' + esc(r.last) + '</td><td class="num" data-l="Week 1"' + ttl('The plan\'s week 1 load') + '>' + esc(r.wk1) + '</td><td class="num" data-l="Aim by week 4"' + ttl('The plan\'s aim') + '><b>' + esc(r.aim) + '</b></td><td class="num" data-l="Best logged"><span class="hbb">' + best + '</span></td></tr>';
      }).join('') + '</tbody></table></div><p class="src">' + esc(pr.source || '') + '</p></div></section>';
    // lifts
    h += '<section class="band alt"><div class="in"><h2>Lifts</h2><p class="sub">Each lift\'s best set per day, as an estimated one-rep max (weight × (1 + reps ÷ 30)) in its own unit; bodyweight lifts show best reps. Hollow points are the old log, whose units were guessed. Swaps keep their own name.</p><div class="lcs">' +
      cards.main.map((c, i) => liftCard(b, c, i)).join('') + '</div>';
    if (cards.other.length) {
      h += '<details class="lc-more"' + (moreOpen ? ' open' : '') + '><summary>Other lifts from the old log and swaps (' + cards.other.length + ')</summary><div class="lcs">' + cards.other.map((c, i) => liftCard(b, c, 'o' + i)).join('') + '</div></details>';
    }
    h += '</div></section>';
    // volume
    h += '<section class="band"><div class="in"><h2>Weekly volume</h2><p class="sub">Hard sets done by muscle group, against the plan, week by week.</p><div id="pg-vol">' + volHtml(b, V, Math.min(V.weeks.length, Math.max(1, volWeek)) - 1) + '</div></div></section>';
    // body and food
    h += '<section class="band alt"><div class="in"><h2>Body and food</h2>' + bodyFood() + '</div></section>';
    // recovery
    h += '<section class="band"><div class="in"><h2>Recovery</h2><p class="sub">The last ' + RDAYS + ' days from your watch, and the sleep you typed on Today.</p>' + recovery() + '</div></section>';
    root.innerHTML = '<div class="pg">' + h + '</div>';
    state.V = V; state.b = b;
  }
  function schedule() {
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(() => { if (P.currentTab() === 'progress') render(); }, 250);
  }

  function mount(el) {
    root = el;
    el.addEventListener('click', (e) => {
      const vb = e.target.closest('[data-vw]');
      if (vb && state.V) { volWeek = +vb.dataset.vw + 1; P.$('#pg-vol', el).innerHTML = volHtml(state.b, state.V, volWeek - 1); const f = P.$('[data-vw="' + (volWeek - 1) + '"]', el); if (f) f.focus(); return; }
      const dsv = e.target.closest('svg.dch');
      if (dsv) {
        const pts = CHD[+dsv.dataset.dch], out = dsv.parentNode.querySelector('.pt');
        if (!pts || !out) return;
        const r = dsv.getBoundingClientRect(), vx = (e.clientX - r.left) / r.width * 340;
        let best = null, bd = Infinity;
        pts.forEach((p) => { const d = Math.abs(p.x - vx); if (d < bd) { bd = d; best = p; } });
        if (best) out.textContent = best.tip;
        return;
      }
      const svg = e.target.closest('svg.ch');
      if (svg) {
        const pts = CH[+svg.dataset.ch];
        const out = svg.nextElementSibling;
        if (!pts || !pts.length || !out || !out.classList.contains('pt')) return;
        const r = svg.getBoundingClientRect();
        const vx = (e.clientX - r.left) / r.width * 340;
        // nearest point by x in viewBox units (same scale as the chart)
        const circles = [...svg.querySelectorAll('circle')].filter((c) => c.querySelector('title') || c.classList.contains('fd'));
        let best = null, bd = Infinity;
        circles.forEach((c, i) => { const d = Math.abs(+c.getAttribute('cx') - vx); if (d < bd) { bd = d; best = i; } });
        const withTitle = circles.map((c) => (c.querySelector('title') ? c.querySelector('title').textContent : null));
        let txt = best != null ? withTitle[best] : null;
        if (!txt && best != null) { const p = pts[best]; txt = p && p.tip; }
        if (txt) out.textContent = txt;
      }
    });
    el.addEventListener('toggle', (e) => { if (e.target.classList && e.target.classList.contains('lc-more')) moreOpen = e.target.open; }, true);
    P.store.on('log/', schedule);
    P.store.on('days/', schedule);
    P.store.on('health/', schedule);
    P.store.on('program/', schedule);
    P.store.ready.then(schedule);
  }

  P.tab('progress', {
    title: 'Progress',
    mount: mount,
    show() { if (dirty || !root.firstChild) render(); },
  });

  P.progress = {
    notes: () => notesOf(blk()),
    bestFor: (sid, n) => { const b = blk(); return b ? bestFor(b, notesOf(b), sid, n) : null; },
    handback: () => { const b = blk(); return b ? handback(b, notesOf(b)) : []; },
    logLines: () => { const b = blk(); return b ? logLines(b, notesOf(b)) : []; },
    logText: () => { const b = blk(); return b ? logText(b, notesOf(b)) : ''; },
    csv: () => { const b = blk(); return b ? csv(b, notesOf(b)) : ''; },
    summary: () => { const b = blk(); return b ? summary(b, notesOf(b)) : ''; },
    volume: () => { const b = blk(); return b ? volume(b, notesOf(b)) : null; },
    consistency: () => { const b = blk(); return b ? consistency(b, notesOf(b)) : []; },
    cards: () => { const b = blk(); return b ? buildCards(b, notesOf(b)) : null; },
    flags: () => { const b = blk(); if (!b) return []; const n = notesOf(b); return flags(b, n, buildCards(b, n)); },
    chart: chart,
    planned: planned,
  };
})();
