/* Train: the session sheet. The log logic (what a row is, capture, flush, units, swaps) is the plan page's
   (page/index.html), ported; the data source is P.program.block and the database P.notes, over P.store.
   The app's own: today's recommended weight (recommend), one card per exercise, the rest timer that carries on to
   the next set, the exercise sheet on name tap, library names for "Something else", the short day. */
(function () {
  'use strict';
  const P = window.P;

  /* block data: the page's S and W (DAYS is now per week: P.program.days(wk)), from app-data/program/blocks/<id>.json */
  let B = null, S = [], W = [], SHORT = false;
  let root = null, built = false;
  const $ = (id) => document.getElementById(id);
  let wk = 1, next = 0, cur = -1;

  /* ---- set log: one db document per week + session + exercise ----
     v: which exercise was done ('main', 'a'.. for the listed alternatives, 'x' for one typed in)
     u: the unit the weights were typed in. Weights are kept as typed: the switch labels them, it doesn't convert. */
  let db = null, dbState = 'loading', ro = false, loaded = false, notes = {};
  const meta = {}, pend = {}, busy = {}, again = {}, tries = {}, tm = {};
  const IDS = 'abcdefgh';
  const esc = P.esc;
  const nkey = (w, sid, n) => 'w' + w + '-' + sid + '-' + n;
  const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
  const num = (v) => { const m = String(v || '').replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
  const fmt = (x) => String(Math.round(x * 100) / 100);
  const isBW = (v) => /bw|body/i.test(String(v || ''));
  const low = (s) => str(s).trim().toLowerCase();
  const planned = (e, w) => (w === 1 ? Math.max(e.min || 2, e.sets - 1) : e.sets);
  const exOf = (m) => { const s = m && S.find((x) => x.id === m.sid); return s ? s.ex.find((e) => e.n === m.n) : null; };
  const altOf = (e, v) => (e && e.alts && v && v.length === 1 ? e.alts[IDS.indexOf(v)] || null : null);
  /* older records: alt true meant the first alternative; no field meant the planned lift */
  const vOf = (d) => (!d ? 'main' : typeof d.v === 'string' ? d.v : d.alt === true ? 'a' : 'main');
  /* the exercise as done: planned, a listed alternative, or a typed-in one */
  function eff(e, v, name) {
    if (!e || !v || v === 'main') return e;
    if (v === 'x') return Object.assign({}, e, { name: str(name), start: '', last: 'Not logged', cue: '', u: 'kg', isX: 1 });
    const a = altOf(e, v); return a ? Object.assign({}, e, { u: 'kg', cue: '', start: 'Find it', last: 'Not logged' }, a) : e;
  }
  const relU = (s, u) => String(s).replace(/\b(kg|lb)\b/g, u);
  /* records saved before units existed take the exercise's default unit */
  function uOf(d) { if (d && (d.u === 'kg' || d.u === 'lb')) return d.u; const e = exOf(d), x = eff(e, vOf(d), d && d.name); return x && x.u === 'lb' ? 'lb' : 'kg'; }
  /* this device's kg/lb choices, by exercise name (P.pref 'units' = localStorage plateful.units) */
  let prefs = {}; { const p = P.pref('units', {}); if (p && typeof p === 'object') prefs = p; }
  function setPref(name, u) { const k = low(name); if (!k) return; prefs[k] = { u: u, at: Date.now() }; P.setPref('units', prefs); }
  /* newest of: this device's choice, the newest record of that exercise with a unit */
  function unitFor(name, def) {
    const k = low(name); if (!k) return def;
    let best = null;
    Object.keys(notes).forEach((id) => { const d = notes[id]; if ((d.u === 'kg' || d.u === 'lb') && low(d.name) === k && setsOf(d).length && (!best || (+d.at || 0) > (+best.at || 0))) best = d; });
    const p = prefs[k];
    if (p && (p.u === 'kg' || p.u === 'lb') && (!best || (+p.at || 0) >= (+best.at || 0))) return p.u;
    return best ? best.u : def;
  }
  function setsOf(d) { return Array.isArray(d && d.sets) ? d.sets.filter((s) => s && typeof s === 'object').map((s) => ({ kg: str(s.kg), r: str(s.r) })) : []; }
  function setsText(sets, u) {
    const g = [];
    sets.forEach((s) => { if (!s.r) return; const last = g[g.length - 1]; if (last && last.kg === s.kg) last.r.push(s.r); else g.push({ kg: s.kg, r: [s.r] }); });
    return g.map((x) => (x.kg ? (/[a-z]/i.test(x.kg) || isNaN(num(x.kg)) ? x.kg : x.kg + ' ' + u) + ' × ' : '') + x.r.join(', ')).join(', then ');
  }
  function rng(e) { const m = String(e.reps).match(/\d+/g) || []; return m.length ? { lo: +m[0], hi: +(m[1] || m[0]) } : null; }
  const INC = { 'Pull-up': 'bw', 'Barbell bench press': 2.5, 'Barbell row': 2.5, 'Smith machine incline press': 2.5, 'Smith machine bench press': 2.5, 'Smith machine shoulder press': 2.5, 'Front squat': 2.5, 'Back squat': 5, 'Deadlift': 5, 'Romanian deadlift': 5, 'Sumo deadlift': 5, 'Rack pull': 5, 'Barbell hip thrust': 5, 'Smith machine squat': 5, 'Smith machine Romanian deadlift': 5, '45° back extension': 'plate', 'Kettlebell swing': 'kb', 'Band-assisted pull-up': 'bandA', 'Band pull-apart': 'band', 'Band Pallof press': 'band', 'Decline push-up': 'body' };
  function inc(e) { if (e.isX) return 'gen'; if (e.name in INC) return INC[e.name]; if (/cable|machine|pulldown|pec deck|leg press|leg curl|leg extension|iso row/i.test(e.name)) return 'pin'; if (/dumbbell|curl|lateral raise|kickback|lunge|split squat|rear-delt|goblet|romanian/i.test(e.name)) return 'db'; return 'pin'; }
  /* one step in the row's unit (a machine's pin moves 10 lb) */
  const STEP = { bw: [2.5, 5], pin: [2.5, 10], db: [2.5, 5], kb: [4, 10], plate: [5, 10], gen: [2.5, 5] };
  const stepOf = (i, u) => (typeof i === 'number' ? (u === 'lb' ? (i < 5 ? 5 : 10) : i) : STEP[i] ? STEP[i][u === 'lb' ? 1 : 0] : 0);
  const UP_TEXT = { bandA: 'Thinner band', band: 'Stronger band', body: 'Feet higher' };
  /* a set counts as done with reps above 0 (0 × 0 is how a skipped lift is typed); text reps count too */
  const didRep = (r) => { const n = parseInt(r, 10); return isFinite(n) ? n > 0 : !!str(r).trim(); };
  /* last time's sets against the rep range: up (every planned set at the top), down (two or more under it), hold */
  function decide(e, sets, need) {
    if (!e || e.fx) return '';
    const R = rng(e); if (!R) return '';
    const rs = sets.map((s) => parseInt(s.r, 10)).filter((x) => isFinite(x)); if (!rs.length) return '';
    if (rs.length >= need && rs.every((r) => r >= R.hi)) return 'up';
    return rs.filter((r) => r < R.lo).length >= 2 ? 'down' : 'hold';
  }
  /* the weight most sets were done at; a tie goes to the later set */
  function mostUsed(sets) {
    const c = {};
    sets.forEach((s, i) => { const v = num(s.kg); c[v] = { v: v, n: (c[v] ? c[v].n : 0) + 1, i: i }; });
    return Object.keys(c).map((k) => c[k]).reduce((a, b) => (b.n > a.n || (b.n === a.n && b.i > a.i) ? b : a)).v;
  }
  /* Today's weight for one exercise. o: {x: the exercise as done, u: the row's unit, last: last time's sets [{kg, r}]
     or null, need: the sets planned that time, was: the exercise as done that time, if not x (another rep range then
     says nothing about this one: same weight), set: the week's own load for it (weeks[].loads)}.
     → {dir, text, n?, u?, d?, ph}: text is what shows; n a number in u; d the change from last time; ph the weight
     input's placeholder. Units are labels: nothing is converted. */
  function recommend(o) {
    const x = o.x, u = o.u === 'lb' ? 'lb' : 'kg';
    const asNum = (v, dir, d) => Object.assign({ dir: dir, text: fmt(v) + ' ' + u, n: +fmt(v), u: u, ph: fmt(v) }, d ? { d: +fmt(d) } : {});
    if (o.set != null && str(o.set).trim()) {
      /* the load keeps its own unit (none given: the exercise's default), and is only offered in a row in that unit */
      const t = str(o.set).trim(), v = num(t), own = (t.match(/(kg|lb)s?\b/i) || [])[1], lu = own ? own.toLowerCase() : x.u === 'lb' ? 'lb' : 'kg';
      if (isBW(t)) return { dir: 'set', text: t, ph: 'BW' };
      return { dir: 'set', text: own || !isFinite(v) ? t : t + ' ' + lu, ph: isFinite(v) && lu === u ? fmt(v) : '' };
    }
    const start = str(x.start), bwStart = isBW(start);
    const base = () => {
      if (!start || /^find it$/i.test(start)) return { dir: 'start', text: 'Find a weight', ph: '' };
      const v = num(start), r = { dir: 'start', text: relU(start, u), ph: bwStart ? 'BW' : isFinite(v) ? fmt(v) : '' };
      return !bwStart && isFinite(v) ? Object.assign(r, { n: v, u: u }) : r;
    };
    const done = (o.last || []).filter((s) => didRep(s.r));
    if (!done.length) return base();
    const nums = done.filter((s) => !isBW(s.kg) && isFinite(num(s.kg)) && num(s.kg) > 0), lastS = done[done.length - 1];
    if (x.fx) return nums.length && !bwStart ? asNum(num(nums[nums.length - 1].kg), 'hold') : base();
    const R = rng(x), W0 = o.was ? rng(o.was) : R, same = !!R && !!W0 && R.lo === W0.lo && R.hi === W0.hi;
    const dir = (same && decide(x, o.last, o.need)) || 'hold', i = inc(x), step = stepOf(i, u);
    if (UP_TEXT[i]) {
      const b = base();
      return { dir: dir === 'up' ? 'up' : 'hold', text: dir === 'up' ? UP_TEXT[i] : b.text, ph: nums.length ? fmt(num(nums[nums.length - 1].kg)) : b.ph };
    }
    if (!nums.length) { // bodyweight, or a weight typed as words
      if (!isBW(lastS.kg) && lastS.kg) return { dir: 'hold', text: lastS.kg, ph: lastS.kg };
      if (!isBW(lastS.kg) && !bwStart) return base();
      const add = (num(lastS.kg) || 0) + (dir === 'up' && (i === 'bw' || i === 'plate') ? step : 0);
      return Object.assign({ dir: dir === 'up' ? 'up' : 'hold', text: add > 0 ? 'BW + ' + fmt(add) + ' ' + u : 'Bodyweight', ph: 'BW' });
    }
    const usual = mostUsed(nums);
    if (dir === 'up') return asNum(usual + step, 'up', step);
    if (dir === 'down' && !bwStart) {
      const lim = usual * 0.95 + 1e-9; // at least 5% lower, on a weight that can be set
      let v = usual - step;
      if (typeof i === 'number') { const g = u === 'lb' ? 5 : 2.5; v = Math.floor(lim / g) * g; } else while (step && v > lim) v -= step;
      if (v > 0) return asNum(v, 'down', v - usual);
    }
    return asNum(usual, 'hold');
  }
  /* App: weeks can have their own queue (five sessions from week 2). In an earlier week whose queue had this
     session, the page's rule: the same slot. In one that didn't (Full C in week 2 looking at week 1), the same
     exercise by name, from whichever session it was logged in that week. */
  const inQ = (w, sid) => P.program.queue(w).includes(sid);
  const docName = (d) => { if (vOf(d) === 'x' || str(d.name)) return str(d.name); const x = eff(exOf(d), vOf(d), ''); return x ? x.name : ''; };
  function byNameIn(w, keep) {
    let best = null;
    Object.keys(notes).forEach((id) => { const d = notes[id]; if (+d.wk === w && exOf(d) && keep(d) && (!best || (+d.at || 0) > (+best.at || 0))) best = d; });
    return best;
  }
  /* latest earlier week of the same lift done the same way, with reps above 0 (a week typed as 0 × 0 was skipped) */
  function prevFor(m, v, name) {
    /* only a session that some earlier week didn't have (Full C) takes over other sessions' lifts; the rest keep
       the page's rule exactly */
    let fresh = false; for (let w = 1; w < m.wk; w++) if (!inQ(w, m.sid)) fresh = true;
    for (let w = m.wk - 1; w >= 1; w--) {
      if (!inQ(w, m.sid)) { const d = byNameIn(w, (x) => low(docName(x)) === low(name) && setsOf(x).some((s) => didRep(s.r))); if (d) return { w: w, d: d, other: d.sid !== m.sid }; continue; }
      const d = notes[nkey(w, m.sid, m.n)]; if (d && vOf(d) === v && (v !== 'x' || low(d.name) === low(name)) && setsOf(d).some((s) => didRep(s.r))) return { w: w, d: d };
      /* not in its own slot that week, but logged by name in a session outside that week's queue (Full C's lifts
         logged on the page's Upper C / Lower C rows) */
      if (!d && fresh) { const o = byNameIn(w, (x) => !inQ(w, x.sid) && low(docName(x)) === low(name) && setsOf(x).some((s) => didRep(s.r))); if (o) return { w: w, d: o, other: true }; }
    }
    return null;
  }
  /* no such week: the newest other session of this block with the same exercise by name, logged before this row (the
     old log doesn't count here). For display and the recommendation only. */
  function lastTime(k, m, v, name) {
    const p = prevFor(m, v, name); if (p || !low(name)) return p;
    const own = notes[k], lim = own && +own.at ? +own.at : Infinity;
    let best = null;
    Object.keys(notes).forEach((id) => { const d = notes[id], w = +d.wk; if (id !== k && w >= 1 && w <= m.wk && (+d.at || 0) < lim && exOf(d) && low(docName(d)) === low(name) && setsOf(d).some((s) => didRep(s.r)) && (!best || (+d.at || 0) > (+best.at || 0))) best = d; });
    return best ? { w: +best.wk, d: best, other: best.sid !== m.sid } : null;
  }
  /* the week's own load for a lift: weeks[i].loads, by the name of the exercise as done */
  function loadFor(w, name) {
    const l = W[w - 1] && W[w - 1].loads; if (!l || typeof l !== 'object') return null;
    const key = Object.keys(l).find((x) => low(x) === low(name)); return key == null ? null : l[key];
  }
  function recFor(k, x, u, prev) {
    const m = meta[k], pe = prev && exOf(prev.d);
    const rec = (q) => recommend({ x: x, u: q, set: loadFor(m.wk, x.name), last: prev ? setsOf(prev.d) : null, need: pe ? planned(pe, prev.w) : 0, was: pe ? eff(pe, vOf(prev.d), prev.d.name) : null });
    const lu = prev ? uOf(prev.d) : u; if (lu === u) return rec(u);
    /* the row was switched to the other unit since: last time's number belongs to last time's unit, so it is shown
       with that unit and not offered as a placeholder (a lb figure must never turn into kg) */
    const r = rec(lu);
    return r.dir === 'set' || r.dir === 'start' ? rec(u) : Object.assign(r, { ph: '' });
  }
  /* the open row's recommendation */
  function rowRec(k) { const c = card(k); if (!c) return null; const x = doneAs(k); return recFor(k, x, c.dataset.u, lastTime(k, meta[k], c.dataset.v, x.name)); }
  /* a swap carries forward: the latest earlier week decides (in a week without this session: the same planned
     exercise, with the same swap list, wherever it sat that week) */
  function inheritedV(m) {
    const e = exOf(m), alts = JSON.stringify((e && e.alts) || []);
    for (let w = m.wk - 1; w >= 1; w--) {
      const d = inQ(w, m.sid) ? notes[nkey(w, m.sid, m.n)] : e && byNameIn(w, (x) => { const xe = exOf(x); return xe.name === e.name && JSON.stringify(xe.alts || []) === alts; });
      if (d) return { v: vOf(d), name: str(d.name) };
    }
    return { v: 'main', name: '' };
  }
  function varOf(k) {
    const m = meta[k], e = exOf(m); if (!e) return { v: 'main', name: '' };
    const p = pend[k], d = notes[k];
    const r = p && p.v ? { v: p.v, name: str(p.name) } : d ? { v: vOf(d), name: str(d.name) } : inheritedV(m);
    return r.v === 'main' || r.v === 'x' || altOf(e, r.v) ? r : { v: 'main', name: '' };
  }
  function rowU(k) {
    const p = pend[k]; if (p && p.u) return p.u;
    const vv = varOf(k), x = eff(exOf(meta[k]), vv.v, vv.name), d = notes[k];
    if (d && (d.u === 'kg' || d.u === 'lb') && vOf(d) === vv.v && setsOf(d).length) return d.u;
    return unitFor(x.name, x.u === 'lb' ? 'lb' : 'kg');
  }
  const swapOff = () => dbState === 'loading' || (dbState === 'on' && !loaded && !ro);
  function nstat(t) { const el = $('nstat'); if (el) el.textContent = t; }
  function setStat(k, t) { const el = document.getElementById('s-' + k); if (el) el.textContent = t; }

  /* the sets a row shows: the plan's, or as many as its saved doc (or what's being typed) holds, so none is hidden */
  const setCount = (k, need) => Math.max(need, setsOf(pend[k] || notes[k]).length);
  function setCells(k, x, u, from, to) {
    const R = rng(x), rph = R ? (R.lo === R.hi ? String(R.hi) : R.lo + '–' + R.hi) : '';
    let h = '';
    for (let i = from; i < to; i++) h += '<div class="set"><span>' + (i + 1) + '</span><input id="k-' + k + '-' + i + '" data-i="' + i + '" data-f="kg" inputmode="decimal" maxlength="8" autocomplete="off" aria-label="Set ' + (i + 1) + ' weight in ' + u + '" disabled><span>×</span><input id="p-' + k + '-' + i + '" data-i="' + i + '" data-f="r" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="' + rph + '" aria-label="Set ' + (i + 1) + ' reps" disabled></div>';
    return h;
  }
  const card = (k) => document.querySelector('#rows .ex[data-k="' + k + '"]');
  function rowFocused(k) { const c = card(k); return !!c && c.contains(document.activeElement); }
  const sign = (d) => (d > 0 ? '+' : '−') + fmt(Math.abs(d));
  /* the note: one line of its text while the field is closed. The field always holds the text, open or not */
  function noteLine(k) {
    const t = $('t-' + k), nf = $('nf-' + k), nt = $('nt-' + k), b = card(k).querySelector('.nb');
    nt.textContent = t.value.trim(); nt.hidden = !nf.hidden || !nt.textContent;
    b.textContent = !nf.hidden ? 'Hide note' : nt.textContent ? 'Edit note' : 'Add note';
    b.setAttribute('aria-expanded', String(!nf.hidden));
  }
  /* the row has focus but nothing in it, and nothing on its way: a doc that syncs in now may fill it */
  function idle(k) {
    if (pend[k] || busy[k] || !notes[k] || !rowFocused(k)) return false;
    return ![...card(k).querySelectorAll('.set input, textarea, .xn')].some((i) => i.value.trim());
  }
  /* an input filled while it has focus: its text is selected, so the next key replaces it as it would have in the
     empty field; and it no longer counts as an empty set for the rest timer */
  function filledUnder(a) {
    if (!a || a !== document.activeElement || !a.value) return;
    emptyAt = null;
    try { a.setSelectionRange(0, a.value.length, 'backward'); } catch (e) {}
  }
  /* fresh: the row was just rebuilt, so fill it from what's pending or saved */
  function refreshRow(k, fresh) {
    const tr = card(k); if (!tr) return;
    const m = meta[k], v = tr.dataset.v, u = tr.dataset.u, xn = tr.querySelector('.xn');
    const x = eff(exOf(m), v, xn ? xn.value : varOf(k).name), prev = lastTime(k, m, v, x.name), off = dbState !== 'on' || ro || !loaded;
    const rec = recFor(k, x, u, prev);
    $('r-' + k).innerHTML = '<b' + (rec.n == null ? ' class="tx"' : '') + '>' + esc(rec.text) + '</b>' + (rec.d ? '<small>' + sign(rec.d) + '</small>' : '');
    const L = $('l-' + k); L.hidden = !prev;
    if (prev) {
      const ps0 = prev.other ? S.find((z) => z.id === prev.d.sid) : null, ago = m.wk - prev.w;
      L.innerHTML = '<span class="fl">' + (ago === 1 ? 'Last week' : ago === 0 ? 'This week' : 'Week ' + prev.w) + (ps0 ? ' · ' + esc(ps0.name) : '') + '</span><span class="fw">' + esc(setsText(setsOf(prev.d), uOf(prev.d))) + '</span>';
    }
    const pn = $('pn-' + k); pn.textContent = prev ? str(prev.d.text) : ''; pn.hidden = !pn.textContent;
    const ps = prev ? setsOf(prev.d) : [], had = tr.querySelectorAll('.set').length, n = Math.max(had, setCount(k, 0));
    /* the saved doc holds more sets than the row shows: add them, without touching the inputs already there */
    if (n > had) tr.querySelector('.sets').insertAdjacentHTML('beforeend', setCells(k, x, u, had, n));
    const fill = !fresh && idle(k), keep = !fresh && !fill && !!(pend[k] || busy[k] || rowFocused(k)), src = pend[k] || notes[k], sets = setsOf(src);
    for (let i = 0; i < n; i++) {
      const ki = $('k-' + k + '-' + i), ri = $('p-' + k + '-' + i);
      ki.placeholder = rec.ph;
      if (ps[i] && didRep(ps[i].r)) ri.placeholder = ps[i].r;
      ki.disabled = ri.disabled = off;
      if (!keep || i >= had) { ki.value = sets[i] ? sets[i].kg : ''; ri.value = sets[i] ? sets[i].r : ''; delete ki.dataset.auto; }
    }
    const t = $('t-' + k), b = tr.querySelector('.nb'), sel = tr.querySelector('.vsel');
    t.disabled = off; b.disabled = off; if (sel) sel.disabled = swapOff(); if (xn) xn.disabled = swapOff();
    if (!keep) t.value = str(src && src.text);
    if (fill) filledUnder(document.activeElement);
    noteLine(k);
  }
  const restText = (r) => { const t = str(r).trim(); return !t ? '' : /^none\b/i.test(t) ? t.replace(/^none\b/i, 'No rest') : 'Rest ' + t; };
  function exCard(e) {
    const s = S[cur], w = W[wk - 1], k = nkey(wk, s.id, e.n);
    meta[k] = { wk: wk, sid: s.id, n: e.n };
    const vv = varOf(k), x = eff(e, vv.v, vv.name), u = rowU(k), sets = planned(e, wk), ef = x.fx || (x.hv ? (SHORT ? 'RIR 3' : w.h) : w.r);
    const dis = swapOff() ? ' disabled' : '', op = (val, t) => '<option value="' + val + '"' + (vv.v === val ? ' selected' : '') + '>' + t + '</option>';
    /* the select lies invisibly over the word "Swap": the phone's own picker, a full-size tap */
    const sel = '<label class="vs"><select class="vsel" data-k="' + k + '" aria-label="Swap ' + esc(e.name) + '"' + dis + '>' + op('main', esc(e.name) + ' (planned)') + (e.alts || []).map((a, i) => op(IDS[i], esc(a.name) + (a.why ? ' · ' + esc(a.why) : ''))).join('') + op('x', 'Something else (type it in)') + '</select><span aria-hidden="true">' + (vv.v !== 'main' ? 'Swapped' : 'Swap') + '</span></label>';
    if (vv.v === 'x') libNames();
    const title = vv.v === 'x' ? esc(vv.name) || 'Something else' : esc(x.name), short = SHORT && s.short.includes(e.n);
    const us = '<span class="us" role="group" aria-label="Weight unit">' + ['kg', 'lb'].map((q) => '<button type="button" data-k="' + k + '" data-u="' + q + '" aria-pressed="' + (q === u) + '"><span>' + q + '</span></button>').join('') + '</span>';
    return '<article class="ex' + (short ? ' short' : SHORT ? ' dim' : '') + '" data-k="' + k + '" data-v="' + vv.v + '" data-u="' + u + '">' +
      '<div class="ex-h"><button type="button" class="exn" data-k="' + k + '"><span class="no">' + esc(e.n) + '</span><strong>' + title + '</strong></button>' + sel + '</div>' +
      (vv.v === 'x' ? '<label class="f xl">What you did instead<input class="xn" data-k="' + k + '" maxlength="60" autocomplete="off" list="tr-libnames" value="' + esc(vv.name) + '" placeholder="Exercise name"' + dis + '></label>' : '') +
      '<p class="ex-i">' + [sets + ' × ' + str(x.reps), ef, restText(x.rest)].filter(Boolean).map((t) => '<span>' + esc(t) + '</span>').join(' · ') + '</p>' +
      (wk === 4 && e.hb ? '<p class="t4">Last set: max clean reps, leave 1</p>' : '') +
      '<div class="figs"><div class="fig"><span class="fl">Today</span><span class="fv" id="r-' + k + '"></span></div><div class="fig" id="l-' + k + '" hidden></div></div>' +
      '<p class="pn" id="pn-' + k + '" hidden></p>' +
      '<div class="sets">' + setCells(k, x, u, 0, setCount(k, sets)) + '</div>' +
      '<div class="lgf"><button type="button" class="nb" data-k="' + k + '" disabled>Add note</button><span class="ss" id="s-' + k + '" role="status"></span>' + us + '</div>' +
      '<p class="nt" id="nt-' + k + '" hidden></p>' +
      '<label class="f nf" for="t-' + k + '" id="nf-' + k + '" hidden><span class="sr">Note</span><textarea id="t-' + k + '" maxlength="500" rows="2" placeholder="Note" disabled></textarea></label></article>';
  }
  function swapRows(k, focus) {
    const ex = card(k); if (!ex) return;
    ex.insertAdjacentHTML('beforebegin', exCard(exOf(meta[k]))); ex.remove();
    refreshRow(k, true); restNext();
    if (focus) { const f = card(k).querySelector(focus); if (f) f.focus({ preventScroll: true }); }
  }
  /* rows whose exercise or unit changed elsewhere are rebuilt, unless you're in them */
  function refresh() {
    if (!S.length || !$('rows')) return;
    const nn = nextIdx(); if (nn !== next) { next = nn; sessions(); }
    else if (visKey !== sessKey()) sessions();
    document.querySelectorAll('#rows .ex').forEach((tr) => {
      const k = tr.dataset.k, other = varOf(k).v !== tr.dataset.v || rowU(k) !== tr.dataset.u;
      if (other && idle(k)) { // the same field again, in the rebuilt row
        const a = document.activeElement; swapRows(k, a.id ? '#' + a.id : a.classList.contains('vsel') ? '.vsel' : '.nb'); filledUnder(document.activeElement);
      } else if (other && !(pend[k] || busy[k] || rowFocused(k))) swapRows(k);
      else refreshRow(k);
    });
    $('done').disabled = !loaded;
    restNext();
  }
  function capture(k) {
    const tr = card(k); if (!tr) return;
    const n = tr.querySelectorAll('.set').length, sets = [], xn = tr.querySelector('.xn');
    for (let i = 0; i < n; i++) sets.push({ kg: $('k-' + k + '-' + i).value.trim(), r: $('p-' + k + '-' + i).value.trim() });
    while (sets.length && !sets[sets.length - 1].kg && !sets[sets.length - 1].r) sets.pop();
    pend[k] = { sets: sets, text: $('t-' + k).value.trim(), v: tr.dataset.v, name: tr.dataset.v === 'x' && xn ? xn.value.trim() : '', u: tr.dataset.u, b: B ? B.id : undefined };
  }
  /* the wait after the last key before a set or a note is saved. Short, because WebKit (iPhones) doesn't finish a save that
     only starts when the page closes; the store's own 4 s wait still makes it one push. A typed-in name waits 900 */
  const SAVE_WAIT = 300;
  function schedule(k, ms) { clearTimeout(tm[k]); tm[k] = setTimeout(() => flush(k), ms); }
  const norm = (x) => { const s = setsOf(x), v = vOf(x); return JSON.stringify({ s: s.map((z) => [z.kg, z.r]), t: str(x && x.text), v: v, nm: v === 'x' ? str(x.name).trim() : '', u: s.length ? uOf(x) : '' }); };
  /* now: the page is going away, so don't wait for this row's save that is still out: the newest one is written behind it */
  function flush(k, now) {
    clearTimeout(tm[k]); delete tm[k];
    const d = pend[k]; if (!d || !db || ro || !loaded) return;
    if (busy[k] && !now) { again[k] = true; return; }
    const c = notes[k], m = meta[k], iv = inheritedV(m);
    const empty = !d.sets.length && !d.text && d.v === iv.v && (d.v !== 'x' || d.name === iv.name.trim());
    /* App: the shortcut only holds if that file is really on the phone. If IndexedDB refused it, the mirror (and so
       notes[k]) already shows what was typed, but nothing is saved: write it again.
       Nor does it hold while a save is out: notes[k] can still be from before it. */
    const onPhone = !db.isSaved || db.isSaved(k, d.b);
    if (!busy[k] && onPhone && (c ? norm(c) === norm(d) : empty)) { const was = failed[k]; delete pend[k]; delete failed[k]; setStat(k, c ? 'Saved on phone' : was ? 'Cleared' : ''); return; }
    const mine = busy[k] = {}; again[k] = false; if (!failed[k]) setStat(k, 'Saving…');
    const x = eff(exOf(m), d.v, d.name), ref = db.doc('notes/' + k, d.b);
    (empty ? ref.delete() : ref.set({ wk: m.wk, sid: m.sid, n: m.n, name: d.v === 'x' ? d.name : x.name, v: d.v, alt: d.v !== 'main', u: d.u, sets: d.sets, text: d.text, at: Date.now() }))
      .then(() => { if (busy[k] !== mine) return; busy[k] = false; tries[k] = 0; delete failed[k]; if (pend[k] === d) delete pend[k]; setStat(k, empty ? 'Cleared' : 'Saved on phone'); if (again[k]) { again[k] = false; flush(k); } })
      .catch((e) => {
        if (busy[k] !== mine) return; // a newer save of this row is out: that one reports
        busy[k] = false; const code = e && e.code; failed[k] = { b: d.b, clear: empty };
        if (code === 'invalid_argument') { ro = true; setStat(k, 'Read-only: only the page owner can log.'); refresh(); return; }
        if (code === 'quota_exceeded') { setStat(k, 'This phone\'s storage is full. What you typed is still here.'); return; }
        if (code === 'revoked' || code === 'not_granted' || code === 'capability_disabled' || code === 'capability_removed') { dbState = 'off'; setStat(k, 'Logging is unavailable right now. What you typed is still here.'); return; }
        tries[k] = (tries[k] || 0) + 1;
        if (tries[k] > 3) { setStat(k, 'Couldn\'t save on the phone yet. What you typed is kept here and retried automatically.'); tries[k] = 0; setTimeout(() => { if (pend[k] === d && !busy[k]) flush(k); }, 15000); return; }
        setStat(k, 'Couldn\'t save, retrying…'); setTimeout(() => flush(k), 1200 + Math.random() * 1200);
      });
  }
  function flushAll() { Object.keys(tm).forEach((k) => flush(k)); }
  /* rows whose save the phone refused keep saying so until the store gets that file onto the phone */
  const failed = {};
  function savedAgain() {
    Object.keys(failed).forEach((k) => {
      const f = failed[k];
      if (busy[k] || !(db && db.isSaved && db.isSaved(k, f.b))) return;
      if (pend[k]) flush(k); else { delete failed[k]; setStat(k, f.clear ? 'Cleared' : 'Saved on phone'); }
    });
  }

  /* ---- sessions, weeks, the sheet ---- */
  function nextIdx() { const id = P.program.next(); const i = S.findIndex((s) => s.id === id); return i < 0 ? 0 : i; }
  /* App: the selected week's sessions: its queue, then any other session with sets logged that week (the
     fallback of logging Full C on the page's Upper C / Lower C rows), so nothing logged is ever hidden */
  function visible(w) {
    const q = P.program.queue(w || wk), out = [];
    q.forEach((id) => { const i = S.findIndex((s) => s.id === id); if (i >= 0 && !out.includes(i)) out.push(i); });
    const logged = new Set(); Object.keys(notes).forEach((id) => { const d = notes[id]; if (d && +d.wk === (w || wk)) logged.add(d.sid); });
    S.forEach((s, i) => { if (!out.includes(i) && logged.has(s.id)) out.push(i); });
    return out;
  }
  const inWeek = (i) => P.program.queue(wk).includes(S[i] && S[i].id);
  function dayOf(i) { const q = P.program.queue(wk), j = q.indexOf(S[i] && S[i].id); return j < 0 ? '' : P.program.days(wk)[j] || ''; }
  /* keep the open session one the selected week shows: else the next session, else the week's first */
  function fitCur() { if (!loaded) return; const v = visible(); if (!v.includes(cur)) cur = v.includes(next) ? next : v[0] != null ? v[0] : 0; }
  /* finished that week: Done was tapped, or every planned set has reps */
  function finished(i) {
    const s = S[i], f = B && P.store.get('log/' + B.id + '/w' + wk + '-' + s.id + '.json');
    if (f && f.done) return true;
    return s.ex.every((e) => { const k = nkey(wk, s.id, e.n); return setsOf(pend[k] || notes[k]).filter((x) => x.r.trim()).length >= planned(e, wk); });
  }
  let visKey = '';
  const sessKey = () => wk + ':' + visible().map((i) => i + (finished(i) ? 'd' : '')).join(',');
  function sessions() {
    const idx = visible(), nx = wk === P.program.week() ? next : -1; // "next" is this week's
    visKey = sessKey();
    const el = $('sessions');
    el.classList.toggle('many', idx.length > 6);
    el.innerHTML = idx.map((i) => {
      const s = S[i], d = inWeek(i) ? dayOf(i) : 'Extra', fin = finished(i); // Extra: not in this week's queue, shown because it has sets that week
      return '<button type="button" class="ses" data-i="' + i + '" aria-pressed="' + (i === cur) + '" aria-label="' + esc([s.name, d, fin ? 'finished' : '', i === nx ? 'next up' : ''].filter(Boolean).join(', ')) + '"><b>' + esc(s.name) + '</b><span>' + (fin ? '<i class="ok"></i>' : i === nx ? '<i class="nx"></i>' : '') + esc(d) + '</span></button>';
    }).join('');
    if (idx.length > 6) { const on = el.querySelector('[aria-pressed="true"]'); if (on) el.scrollLeft = on.offsetLeft - 60; }
  }
  function weeks() {
    $('weeks').innerHTML = W.map((w) => '<button type="button" data-w="' + w.n + '" aria-pressed="' + (w.n === wk) + '" aria-label="Week ' + w.n + ', ' + esc(w.d) + '"><span>Wk ' + w.n + '</span></button>').join('');
  }
  /* after this one, in the selected week's queue (its first if this session isn't in it) */
  function afterCur() { const q = P.program.queue(wk), j = q.indexOf(S[cur].id), id = q[j < 0 ? 0 : (j + 1) % q.length]; const i = S.findIndex((s) => s.id === id); return i < 0 ? (cur + 1) % S.length : i; }
  /* the warm-up: warmup's items one per line (one on hold is greyed), then each ramp's lift with its sets. Items that
     aren't text are skipped; without a usable warmup list, the older warm paragraph */
  function warmHtml(s) {
    const t = (v) => (typeof v === 'string' ? v.trim() : ''), arr = (v) => (Array.isArray(v) ? v : []);
    const ul = (h) => (h ? '<ul class="tr-wl">' + h + '</ul>' : '');
    let h = '';
    if (Array.isArray(s.warmup)) {
      h = ul(s.warmup.map((q) => {
        const o = q && typeof q === 'object' ? q : null, x = t(o ? o.t : q);
        return !x ? '' : o && o.hold ? '<li class="hold"><span>' + esc(x) + '</span><span class="tr-wo">On hold</span></li>' : '<li>' + esc(x) + '</li>';
      }).join(''));
      h += arr(s.ramp).map((r) => {
        const lift = t(r && r.lift), sets = arr(r && r.sets).map(t).filter(Boolean);
        return lift && sets.length ? '<h3>' + esc(lift) + '</h3>' + ul(sets.map((q) => '<li>' + esc(q) + '</li>').join('')) : '';
      }).join('');
    }
    return h || (t(s.warm) ? '<p>' + esc(t(s.warm)) + '</p>' : '');
  }
  function shortBanner() {
    const el = $('shortday'), sh = S[cur].short; el.hidden = !SHORT;
    el.textContent = SHORT ? 'Short day: ' + (sh.length > 1 ? sh.slice(0, -1).join(', ') + ' and ' + sh[sh.length - 1] : sh.join('')) + ' only, heavy lifts at RIR 3.' : '';
  }
  function sheet() {
    flushAll();
    const s = S[cur], M = $('tr-main');
    SHORT = wk === P.program.week() && P.program.shortDay(P.dayKey());
    M.dataset.sid = s.id; M.dataset.wk = wk; M.dataset.dates = W[wk - 1].d; // what is open, for tests and tools/smoke_app.py
    $('sname').textContent = s.name;
    $('smeta').textContent = [s.tag, s.time, inWeek(cur) ? dayOf(cur) : 'Extra'].filter(Boolean).join(' · ');
    const warm = warmHtml(s), sw = $('swarm');
    if (sw.__h !== warm) { sw.__h = warm; sw.innerHTML = warm; } // the fold itself is left as it is, open or closed
    $('tr-warm').hidden = !warm;
    shortBanner();
    $('rows').innerHTML = s.ex.map(exCard).join('');
    document.querySelectorAll('#rows .ex').forEach((tr) => refreshRow(tr.dataset.k, true));
    $('done').disabled = !loaded;
    restNext();
  }
  function render() { if (!S.length) return; fitCur(); sessions(); weeks(); sheet(); }
  const wkQ = () => (wk !== P.program.week() ? '?w=' + wk : '');
  const setRoute = () => P.go('#/train/' + S[cur].id + wkQ(), { replace: true });

  /* ---- the block: load, or say why there isn't one ---- */
  function useBlock() {
    const b = P.program.block;
    if (b === B && S.length) return true;
    flushAll();
    B = b;
    if (!b) { S = []; W = []; empty(); return false; }
    S = b.sessions; W = b.weeks;
    wk = Math.min(Math.max(1, wk || 1), W.length);
    if (!built) wk = P.program.week();
    next = nextIdx();
    if (cur < 0 || cur >= S.length) {
      const r = P.route();
      const i = r.tab === 'train' && r.path[0] ? S.findIndex((x) => x.id === r.path[0]) : -1;
      cur = i >= 0 ? i : next;
      const qw = r.tab === 'train' ? parseInt(r.query.w, 10) : NaN;
      if (qw >= 1 && qw <= W.length) wk = qw;
    }
    $('tr-empty').hidden = true; $('tr-main').hidden = false;
    built = true;
    return true;
  }
  function empty() {
    if (!root) return;
    $('tr-main').hidden = true; $('tr-empty').hidden = false;
    $('tr-empty').innerHTML = P.noProgram('mut');
    P.store.ready.then(() => {
      if (S.length) return;
      $('tr-empty').innerHTML = P.noProgram('mut');
    });
  }

  /* ---- the rest timer ----
     One bar that carries on through the session. Typing reps into an empty set works out the next set (below) and
     counts down the rest of the lift just done; at zero "Go" for 20 s, then it counts up quietly, until the next set
     is logged, ✕, or 10 minutes. Everything runs from the end time, so it is right after the phone was locked. */
  const GO_MS = 20000, OVER_MS = 600000;
  let emptyAt = null; // the reps input that was empty when it got focus: only that starts a rest, not a correction
  const rest = { on: false, end: 0, phase: '', iv: null, lock: null, from: null, next: null, label: '' };
  function restSecs(t) {
    const s = String(t || '').trim().toLowerCase();
    if (/^none\b/.test(s)) return 0;
    const m = s.match(/^(\d+(?:[.,]\d+)?)\s*(s|sec|secs|seconds|min|mins|minutes)\b/);
    if (!m) return 0;
    const v = parseFloat(m[1].replace(',', '.'));
    return Math.round(/^m/.test(m[2]) ? v * 60 : v);
  }
  /* "3a" and "3b" are one group */
  const grpOf = (n) => String(n).replace(/[a-z]+$/i, '');
  /* what comes after set i of row k in the open session: the group's next member with an empty set, cycling; alone,
     the same lift's next empty set; then the first empty set of the lifts after it, then of the ones before it. On a
     short day only the short lifts are moved on to. "Empty" = no reps in the inputs now. */
  function nextSet(k, i) {
    const s = S[cur], at = s.ex.findIndex((e) => nkey(wk, s.id, e.n) === k); if (at < 0) return null;
    const empties = (e) => [...(card(nkey(wk, s.id, e.n)) || { querySelectorAll: () => [] }).querySelectorAll('.set input[data-f="r"]')].filter((q) => !q.value.trim()).map((q) => +q.dataset.i);
    const pick = (e, after) => { const q = empties(e); if (!q.length) return null; const j = q.find((n) => n > after); return { k: nkey(wk, s.id, e.n), i: j == null ? q[0] : j, same: true }; };
    const grp = s.ex.filter((e) => grpOf(e.n) === grpOf(s.ex[at].n)), g = grp.indexOf(s.ex[at]);
    for (let j = 1; j <= grp.length; j++) { const e = grp[(g + j) % grp.length], r = pick(e, e === s.ex[at] ? i : -1); if (r) return r; }
    const rest2 = s.ex.slice(at + 1).concat(s.ex.slice(0, at)).filter((e) => !grp.includes(e) && !(SHORT && !s.short.includes(e.n)));
    for (const e of rest2) { const r = pick(e, -1); if (r) return Object.assign(r, { same: false }); }
    return null;
  }
  const doneAs = (k) => { const c = card(k), xn = c && c.querySelector('.xn'); return eff(exOf(meta[k]), c ? c.dataset.v : 'main', xn ? xn.value : varOf(k).name); };
  /* the rest after row k, with nx still to do. "none, then 3b" with 3b's set to do: no rest. When the pair's
     other lift is finished: that lift's rest, so a pair always ends in one */
  function restAfter(k, nx) {
    const x = doneAs(k), v = restSecs(x.rest); if (v) return v;
    if (nx.same && nx.k !== k) return 0;
    const s = S[cur], n = meta[k].n;
    return s.ex.filter((e) => grpOf(e.n) === grpOf(n) && e.n !== n).map((e) => restSecs(doneAs(nkey(wk, s.id, e.n)).rest)).find((q) => q) || 0;
  }
  function restEl() {
    let el = $('rest');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'rest';
    el.className = 'rest';
    el.hidden = true;
    el.innerHTML = '<b class="rest-t" id="rest-t" role="timer" aria-live="off">0:00</b><button type="button" class="rest-n" id="rest-n"></button><button type="button" class="rest-add" data-s="30">+30 s</button><button type="button" class="rest-x" aria-label="Dismiss the rest timer">✕</button>';
    document.body.insertBefore(el, $('tabbar'));
    el.querySelector('.rest-x').addEventListener('click', stopRest);
    el.querySelector('.rest-add').addEventListener('click', () => { if (rest.on) { rest.end = Math.max(rest.end, Date.now()) + 30000; rest.phase = 'count'; lockOn(); tick(); } });
    $('rest-n').addEventListener('click', () => {
      const n = rest.next; if (!n) return;
      goTo = n.k;
      P.go('#/train/' + n.sid + '?w=' + n.wk);
    });
    return el;
  }
  async function lockOn() {
    try { if (!rest.lock && navigator.wakeLock && document.visibilityState === 'visible') { rest.lock = await navigator.wakeLock.request('screen'); rest.lock.addEventListener('release', () => { rest.lock = null; }); if (rest.phase !== 'count') lockOff(); } } catch (e) { rest.lock = null; }
  }
  function lockOff() { try { if (rest.lock) rest.lock.release(); } catch (e) {} rest.lock = null; }
  const clock = (q) => Math.floor(q / 60) + ':' + String(q % 60).padStart(2, '0');
  function tick() {
    if (!rest.on) return;
    const el = restEl(), t = $('rest-t'), ms = rest.end - Date.now();
    if (ms <= -OVER_MS) { stopRest(); return; }
    if (ms <= 0 && rest.phase === 'count') {
      rest.phase = 'over'; lockOff();
      if (ms > -GO_MS) try { if (navigator.vibrate) navigator.vibrate([180, 80, 180]); } catch (e) {}
    }
    el.classList.toggle('over', ms <= 0 && ms > -GO_MS);
    t.textContent = ms > 0 ? clock(Math.ceil(ms / 1000)) : ms > -GO_MS ? 'Go' : '+' + clock(Math.floor(-ms / 1000));
  }
  /* reps typed into an empty set: start again from here, or stop when nothing is left to do */
  function restFrom(k, i) {
    const nx = nextSet(k, i);
    if (!nx) { stopRest(); return; }
    const secs = restAfter(k, nx);
    Object.assign(rest, { on: true, end: Date.now() + secs * 1000, phase: secs ? 'count' : 'over', from: { wk: wk, sid: S[cur].id, k: k, i: i } });
    restNext();
    restEl().hidden = false;
    clearInterval(rest.iv); rest.iv = setInterval(tick, 250);
    tick();
    if (secs) lockOn(); else lockOff();
  }
  /* keep the Next label right while its session is on screen (a weight typed, a unit switched, a set filled in) */
  function restNext() {
    const f = rest.from;
    if (!rest.on || !f || !S[cur] || f.wk !== wk || f.sid !== S[cur].id || !card(f.k)) return;
    const nx = nextSet(f.k, f.i); if (!nx) { stopRest(); return; }
    /* the weight typed, else today's recommendation as the card shows it (with its own unit) */
    const c = card(nx.k), w = $('k-' + nx.k + '-' + nx.i).value.trim(), r = rowRec(nx.k);
    const wt = w ? (/[a-z]/i.test(w) ? w : w + ' ' + c.dataset.u) : /\d/.test(r.text) ? r.text : /\d/.test(r.ph) ? r.ph + ' ' + c.dataset.u : '';
    const name = doneAs(nx.k).name || 'Something else', at = 'set ' + (nx.i + 1) + (wt ? ' · ' + wt : '');
    rest.next = { k: nx.k, i: nx.i, wk: wk, sid: S[cur].id };
    const b = (restEl(), $('rest-n'));
    b.innerHTML = '<span>Next: ' + esc(name) + '</span> <span>' + esc(at) + '</span>';
    b.setAttribute('aria-label', 'Next: ' + name + ', ' + at + '. Show it');
  }
  function stopRest() {
    const el = $('rest'); if (el) el.hidden = true;
    clearInterval(rest.iv);
    Object.assign(rest, { on: false, end: 0, phase: '', iv: null, from: null, next: null });
    lockOff();
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && rest.on) { tick(); if (rest.phase === 'count') lockOn(); } });
  /* the Next label was tapped: Train opens that session, then brings the exercise into view */
  let goTo = '';
  function goneTo() { const c = card(goTo); goTo = ''; if (c) P.reveal(c, 'start'); }

  /* ---- App addition (b): library names for "Something else" ---- */
  let libDone = false;
  function libNames() {
    if (libDone || !root || !(P.library && P.library.names)) return;
    let names = [];
    try { names = P.library.names() || []; } catch (e) { return; }
    const dl = $('tr-libnames'); if (!dl) return;
    dl.innerHTML = names.map((n) => '<option value="' + esc(n) + '"></option>').join('');
    libDone = true;
  }

  /* ---- App addition (a): exercise sheet on name tap ---- */
  function openExercise(k) {
    if (!card(k)) return;
    const x = doneAs(k);
    if (!x || !x.name) return;
    const info = { cue: x.cue || '', why: x.why || '', rest: x.rest || '' };
    if (P.library && P.library.sheet) { try { P.library.sheet(x.name, info); return; } catch (e) { console.error(e); } }
    P.sheet('<div>' + (info.cue ? '<p>' + esc(info.cue) + '</p>' : '') + (info.why ? '<p class="mut">Swap: ' + esc(info.why) + '</p>' : '') + (info.rest ? '<p class="mut">Rest: ' + esc(info.rest) + '</p>' : '') + '</div>', { title: x.name });
  }

  /* ---- mount: the page's markup and handlers ---- */
  function mount(el) {
    root = el;
    el.innerHTML =
      '<div id="tr-empty" class="page"><h2>Loading the program…</h2></div>' +
      '<div id="tr-main" class="page tr" hidden>' +
      '<div class="seg" id="weeks" role="group" aria-label="Week"></div>' +
      '<div class="sess" id="sessions" role="group" aria-label="Session"></div>' +
      '<div class="tr-h"><h2 id="sname"></h2><p class="mut" id="smeta"></p></div>' +
      '<details class="tr-warm" id="tr-warm"><summary>Warm-up</summary><div id="swarm"></div></details>' +
      '<p class="shortday" id="shortday" role="status" hidden></p>' +
      '<p class="mut" id="nstat" role="status"></p>' +
      '<div id="rows"></div>' +
      '<button class="done" id="done" type="button" disabled>Done</button>' +
      '</div><datalist id="tr-libnames"></datalist>';

    $('sessions').addEventListener('click', (e) => { const b = e.target.closest('.ses'); if (!b) return; cur = +b.dataset.i; setRoute(); render(); });
    $('weeks').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; wk = +b.dataset.w; fitCur(); setRoute(); render(); });
    $('done').addEventListener('click', onDone);
    $('rows').addEventListener('click', (e) => {
      const xb = e.target.closest('.exn'); if (xb) { openExercise(xb.dataset.k); return; }
      const ub = e.target.closest('.us button');
      if (ub) {
        const k = ub.dataset.k, u = ub.dataset.u, tr = card(k); if (!tr || tr.dataset.u === u) return;
        const vv = varOf(k), xn = tr.querySelector('.xn'), x = eff(exOf(meta[k]), vv.v, xn ? xn.value : vv.name);
        setPref(x.name, u);
        /* relabel what's typed or saved; nothing is converted */
        const has = [...tr.querySelectorAll('.set input')].some((i) => i.value.trim()) || $('t-' + k).value.trim() || (notes[k] && setsOf(notes[k]).length);
        if (has && !ro && dbState === 'on' && loaded) { capture(k); pend[k].u = u; }
        tr.dataset.u = u; swapRows(k, '.us button[data-u="' + u + '"]');
        if (pend[k]) flush(k);
        refresh();
        return;
      }
      const nb = e.target.closest('.nb'); if (!nb) return;
      const k = nb.dataset.k, nf = $('nf-' + k); nf.hidden = !nf.hidden;
      if (nf.hidden && tm[k]) flush(k);
      noteLine(k);
      if (!nf.hidden) $('t-' + k).focus();
    });
    $('rows').addEventListener('change', (e) => {
      const s = e.target.closest('.vsel'); if (!s || s.disabled) return;
      const k = s.dataset.k, m = meta[k], e0 = exOf(m); if (!e0) return;
      capture(k); const p = pend[k], had = p.sets.length > 0;
      p.v = s.value === 'x' || altOf(e0, s.value) ? s.value : 'main';
      if (p.v === 'x') { const iv = inheritedV(m), d = notes[k]; p.name = d && vOf(d) === 'x' ? str(d.name) : iv.v === 'x' ? iv.name : ''; } else p.name = '';
      /* typed weights keep the unit they were typed in; an empty row takes the new exercise's unit */
      if (!had) { const x = eff(e0, p.v, p.name); p.u = unitFor(x.name, x.u === 'lb' ? 'lb' : 'kg'); }
      swapRows(k, p.v === 'x' ? '.xn' : '.vsel'); flush(k);
    });
    $('rows').addEventListener('input', (e) => {
      const t = e.target, tr = t.closest('.ex'); if (!tr || ro) return;
      const k = tr.dataset.k;
      if (t.classList.contains('xn')) { capture(k); const st = tr.querySelector('strong'); if (st) st.textContent = t.value.trim() || 'Something else'; setStat(k, '…'); schedule(k, 900); return; }
      if (t.classList.contains('vsel')) return; // the swap list saves on change
      delete t.dataset.auto;
      if (t.dataset.f === 'kg') { let j = +t.dataset.i + 1, el2; while ((el2 = document.getElementById('k-' + k + '-' + j))) { if (el2.value === '' || el2.dataset.auto === '1') { el2.value = t.value; el2.dataset.auto = '1'; } j++; } }
      capture(k); setStat(k, '…'); schedule(k, SAVE_WAIT);
      if (t.dataset.f === 'r' && t.value.trim() && emptyAt === t) { emptyAt = null; restFrom(k, +t.dataset.i); } else restNext();
    });
    $('rows').addEventListener('focusout', (e) => { const tr = e.target.closest('.ex'); if (tr && tm[tr.dataset.k]) flush(tr.dataset.k); });
    $('rows').addEventListener('focusin', (e) => { const t = e.target; emptyAt = t.dataset.f === 'r' && !t.value.trim() ? t : null; if (t.classList.contains('xn')) libNames(); });

    const away = () => { new Set(Object.keys(tm).concat(Object.keys(again).filter((k) => again[k]))).forEach((k) => flush(k, true)); P.store.flush(); };
    window.addEventListener('pagehide', away);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') away(); });

    const typing = () => !!(document.activeElement && document.activeElement.closest && document.activeElement.closest('#rows'));
    db = P.notes || null;
    if (P.store.onSaved) P.store.onSaved(() => setTimeout(savedAgain, 0));
    if (!db) { dbState = 'off'; return; }
    dbState = 'on';
    nstat('Loading your log…');
    db.collection('notes').onSnapshot((snap) => {
      if (!snap.metadata.fromCache) nstat('');
      const n = {}; snap.docs.forEach((d) => { const v = d.data(); if (v && typeof v === 'object') n[d.id] = v; });
      const first = !loaded;
      notes = n; loaded = true;
      if (B !== P.program.block && !(S.length && typing())) { if (useBlock()) render(); }
      else if (first && S.length && !visible().includes(cur)) render(); // the week's sessions are known now
      else refresh();
    }, (e) => { nstat(e && e.code === 'revoked' ? 'The log is unavailable right now.' : 'The log stopped updating. What\'s shown may be out of date.'); });
    /* a new block from the Coach: rebuild, but never under someone typing; wait until they leave the rows */
    let blockWait = false;
    const blockChanged = () => { if (typing()) { blockWait = true; return; } blockWait = false; if (useBlock()) render(); };
    P.program.onChange(blockChanged);
    $('rows').addEventListener('focusout', () => { if (blockWait) setTimeout(() => { if (blockWait && !typing()) blockChanged(); }, 0); });
    /* the short day follows today's sleep entry, or the watch night without one; rebuild only when nobody is typing */
    const sleepChanged = () => {
      if (!S.length) return;
      const sd = wk === P.program.week() && P.program.shortDay(P.dayKey());
      if (sd !== SHORT && !(document.activeElement && document.activeElement.closest('#rows'))) sheet();
    };
    P.store.on('days/', sleepChanged);
    P.store.on('health/', sleepChanged);
  }

  async function onDone() {
    const b = $('done'); if (b.disabled || !S.length) return;
    b.disabled = true;
    flushAll();
    const s = S[cur];
    stopRest();
    try { await P.program.done(wk, s.id); } catch (e) { b.disabled = false; P.toast('Couldn\'t save Done on this phone. Try again.'); return; }
    P.store.flush();
    const after = afterCur();
    next = nextIdx(); cur = visible().includes(next) ? next : after;
    setRoute(); render();
    P.scrollTop(true);
    P.toast(s.name + ' done. Next: ' + S[cur].name + '.');
  }

  P.tab('train', {
    title: 'Train',
    mount: mount,
    show(el, args) {
      const had = S.length > 0;
      if (!useBlock()) return undefined;
      let changed = !had;
      const sid = args && args.path && args.path[0];
      const qw = parseInt(args && args.query && args.query.w, 10);
      if (sid) { const i = S.findIndex((s) => s.id === sid); if (i >= 0 && i !== cur) { cur = i; changed = true; } }
      if (qw >= 1 && qw <= W.length && qw !== wk) { wk = qw; changed = true; }
      if (changed) { const was = cur; fitCur(); if (cur !== was) setRoute(); render(); }
      return goTo ? goneTo : undefined;
    },
    hide() { flushAll(); },
  });

  /* for tests */
  P.train = {
    restSecs: restSecs,
    recommend: recommend,
    recFor: rowRec,
    rest: () => ({ on: rest.on, phase: rest.phase, end: rest.end, next: rest.next }),
    state: () => ({ wk: wk, cur: S[cur] && S[cur].id, next: S[next] && S[next].id, loaded: loaded, short: SHORT }),
  };
})();
