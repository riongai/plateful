/* Train: the plan page's session sheet (page/index.html), ported.
   The functions and their logic are the page's; only the data source (P.program.block) and the database
   (P.notes, over P.store) changed. Additions: exercise sheet on name tap, library names for "Something else",
   rest timer, cross-block "last time", short-day banner. */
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
  const LB = 2.20462, IDS = 'abcdefgh';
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
  /* sets as logged; u is the row's unit */
  function advice(e, sets, need, u) {
    if (!e || e.fx) return '';
    const R = rng(e); if (!R) return '';
    const rs = sets.map((s) => parseInt(s.r, 10)).filter((x) => isFinite(x)); if (!rs.length) return '';
    const lw = rs.filter((r) => r < R.lo).length;
    if (rs.length >= need && rs.every((r) => r >= R.hi)) {
      const i = inc(e), ls = sets.filter((s) => s.kg && s.r).slice(-1)[0], v = num(ls && ls.kg), ok = typeof i === 'number' && isFinite(v) && !isBW(sets[0].kg);
      const step = typeof i === 'number' ? (u === 'lb' ? (i < 5 ? 5 : 10) : i) : 0, nx = ok ? fmt(v + step) : '';
      const t = ok ? 'go to ' + nx + ' ' + u : typeof i === 'number' ? 'add ' + step + ' ' + u : ({ db: 'go up to the next dumbbell', kb: 'go up to the next kettlebell', bw: 'add 2.5 kg on a belt', plate: 'hold a plate, or a heavier one', bandA: 'use a thinner band', band: 'use a stronger band, or stand further back', body: 'raise your feet higher, or slow the lowering', gen: 'add a little weight next time' })[i] || 'go up one step on the machine';
      return { c: 'up', t: 'Every set hit ' + R.hi + ': ' + t + '.', kg: nx };
    }
    if (lw >= 2) return { c: 'down', t: lw + ' sets fell below ' + R.lo + ': drop the weight 5–10%.' };
    if (lw === 1) return { c: 'hold', t: 'One set fell below ' + R.lo + ': stay at this weight.' };
    if (rs.length < need) return { c: 'hold', t: 'Only ' + rs.length + ' of ' + need + ' sets logged: stay at this weight.' };
    return { c: 'hold', t: 'In range: same weight, aim for more reps.' };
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
  /* latest earlier week of the same lift done the same way, with reps logged */
  function prevFor(m, v, name) {
    /* only a session that some earlier week didn't have (Full C) takes over other sessions' lifts; the rest keep
       the page's rule exactly */
    let fresh = false; for (let w = 1; w < m.wk; w++) if (!inQ(w, m.sid)) fresh = true;
    for (let w = m.wk - 1; w >= 1; w--) {
      if (!inQ(w, m.sid)) { const d = byNameIn(w, (x) => low(docName(x)) === low(name) && setsOf(x).some((s) => s.r)); if (d) return { w: w, d: d, other: d.sid !== m.sid }; continue; }
      const d = notes[nkey(w, m.sid, m.n)]; if (d && vOf(d) === v && (v !== 'x' || low(d.name) === low(name)) && setsOf(d).some((s) => s.r)) return { w: w, d: d };
      /* not in its own slot that week, but logged by name in a session outside that week's queue (Full C's lifts
         logged on the page's Upper C / Lower C rows) */
      if (!d && fresh) { const o = byNameIn(w, (x) => !inQ(w, x.sid) && low(docName(x)) === low(name) && setsOf(x).some((s) => s.r)); if (o) return { w: w, d: o, other: true }; }
    }
    return null;
  }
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
  function startKg(e) { if (isBW(e.start)) return 'BW'; const v = num(e.start); return isFinite(v) ? fmt(v) : ''; }
  function nstat(t) { const el = $('nstat'); if (el) el.textContent = t; }
  function setStat(k, t) { const el = document.getElementById('s-' + k); if (el) el.textContent = t; }

  /* App addition (d): no earlier week in this block → the newest other entry from P.history, labelled */
  function histFor(k, m, name) {
    if (!P.history || !name) return null;
    const own = notes[k];
    const bid = B && B.id;
    return P.history.last(name, own && +own.at ? +own.at : null, (e) => e.id !== k && !(e.block === bid && +e.wk > m.wk));
  }
  function histLabel(h, name) {
    const dt = h.at ? new Date(h.at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : h.date;
    let where;
    if (h.block === 'old') where = 'Old log, ' + dt;
    else if (B && h.block === B.id) { const s = S.find((x) => x.id === h.sid); where = (s ? s.name : h.sid) + ', week ' + h.wk + ', ' + dt; }
    else where = h.block + ', ' + dt;
    return where + (low(h.name) !== low(name) ? ', as ' + h.name : '');
  }

  function logRow(k, x, count, vv, u) {
    const R = rng(x), rph = R ? (R.lo === R.hi ? String(R.hi) : R.lo + '–' + R.hi) : '';
    let cells = '';
    for (let i = 0; i < count; i++) cells += '<div class="set"><span>Set ' + (i + 1) + '</span><input id="k-' + k + '-' + i + '" data-i="' + i + '" data-f="kg" inputmode="decimal" maxlength="8" autocomplete="off" aria-label="Set ' + (i + 1) + ' weight in ' + u + '" disabled><span>×</span><input id="p-' + k + '-' + i + '" data-i="' + i + '" data-f="r" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="' + rph + '" aria-label="Set ' + (i + 1) + ' reps" disabled></div>';
    const us = '<span class="us" role="group" aria-label="Weight unit">' + ['kg', 'lb'].map((x) => '<button type="button" data-k="' + k + '" data-u="' + x + '" aria-pressed="' + (x === u) + '">' + x + '</button>').join('') + '</span>';
    return '<tr class="lg' + (SHORT && !S[cur].short.includes(meta[k].n) ? ' dim' : '') + '" data-k="' + k + '" data-v="' + vv.v + '" data-u="' + u + '"><td colspan="6" class="lgc" data-l=""><div class="last" id="l-' + k + '"></div><div class="sh"><span>Weight</span>' + us + '<span>× reps' + (x.fx ? ' (or seconds, metres)' : '') + '</span></div><div class="sets">' + cells + '</div>' +
      '<div class="lgf"><button type="button" class="nb" data-k="' + k + '" disabled>Add note</button><span class="ss" id="s-' + k + '" role="status"></span></div>' +
      '<label class="f nf" for="t-' + k + '" id="nf-' + k + '" hidden>Note<textarea id="t-' + k + '" maxlength="500" rows="2" placeholder="Failed a rep, changed the weight, something felt off" disabled></textarea></label></td></tr>';
  }
  function rowFocused(k) { return [...document.querySelectorAll('#rows tr[data-k="' + k + '"]')].some((tr) => tr.contains(document.activeElement)); }
  /* fresh: the row was just rebuilt, so fill it from what's pending or saved */
  function refreshRow(k, fresh) {
    const tr = document.querySelector('#rows tr.lg[data-k="' + k + '"]'); if (!tr) return;
    const m = meta[k], v = tr.dataset.v, u = tr.dataset.u, xn = document.querySelector('#rows .xn[data-k="' + k + '"]');
    const x = eff(exOf(m), v, xn ? xn.value : varOf(k).name), prev = prevFor(m, v, x.name), off = dbState !== 'on' || ro || !loaded;
    const up = prev ? advice(x, setsOf(prev.d), planned(prev.other ? exOf(prev.d) : x, prev.w), u) : '';
    const L = $('l-' + k);
    const ps0 = prev && prev.other ? S.find((z) => z.id === prev.d.sid) : null;
    if (prev) L.innerHTML = '<b>Week ' + prev.w + (ps0 ? '</b> <span class="hsrc">(' + esc(ps0.name) + '):</span> ' : ':</b> ') + esc(setsText(setsOf(prev.d), uOf(prev.d))) + (up ? '<span class="adv ' + up.c + '">' + esc(up.t) + '</span>' : '') + (str(prev.d.text) ? '<span class="pn">' + esc(str(prev.d.text)) + '</span>' : '');
    else {
      const h = histFor(k, m, x.name);
      if (h) L.innerHTML = '<b>Last time</b> <span class="hsrc">(' + esc(histLabel(h, x.name)) + '):</span> ' + esc(setsText(h.sets.map((s) => ({ kg: s.w, r: s.r })), (h.sets[0] && h.sets[0].u) || 'kg')) + (h.text ? '<span class="pn">' + esc(h.text) + '</span>' : '');
      else L.textContent = '';
    }
    const ps = prev ? setsOf(prev.d) : [], n = tr.querySelectorAll('.set').length, sk = startKg(x);
    const keep = !fresh && !!(pend[k] || busy[k] || rowFocused(k)), src = pend[k] || notes[k], sets = setsOf(src);
    for (let i = 0; i < n; i++) {
      const ki = $('k-' + k + '-' + i), ri = $('p-' + k + '-' + i), p = ps[i] || ps[ps.length - 1];
      ki.placeholder = (up && up.kg) || (p && p.kg) || sk;
      if (p && p.r && ps[i]) ri.placeholder = p.r;
      ki.disabled = ri.disabled = off;
      if (!keep) { ki.value = sets[i] ? sets[i].kg : ''; ri.value = sets[i] ? sets[i].r : ''; delete ki.dataset.auto; }
    }
    const t = $('t-' + k), nf = $('nf-' + k), b = tr.querySelector('.nb'), sel = document.querySelector('#rows .vsel[data-k="' + k + '"]');
    t.disabled = off; b.disabled = off; if (sel) sel.disabled = swapOff(); if (xn) xn.disabled = swapOff();
    if (!keep) { t.value = str(src && src.text); if (t.value) nf.hidden = false; }
    b.textContent = nf.hidden ? (t.value ? 'Show note' : 'Add note') : 'Hide note';
  }
  function exRows(e) {
    const s = S[cur], w = W[wk - 1], k = nkey(wk, s.id, e.n);
    meta[k] = { wk: wk, sid: s.id, n: e.n };
    const vv = varOf(k), x = eff(e, vv.v, vv.name), u = rowU(k), sets = planned(e, wk), ef = x.fx || (x.hv ? (SHORT ? 'RIR 3' : w.h) : w.r);
    const test = wk === 4 && e.hb ? '<span class="t4">Last set: reps-out, 1 in reserve</span>' : '';
    const dis = swapOff() ? ' disabled' : '', op = (val, t) => '<option value="' + val + '"' + (vv.v === val ? ' selected' : '') + '>' + t + '</option>';
    const sel = '<label class="vs"><span>Swap</span><select class="vsel" data-k="' + k + '"' + dis + '>' + op('main', esc(e.name) + ' (planned)') + (e.alts || []).map((a, i) => op(IDS[i], esc(a.name) + (a.why ? ' · ' + esc(a.why) : ''))).join('') + op('x', 'Something else (type it in)') + '</select></label>' +
      (vv.v === 'x' ? '<label class="xl">What you did instead<input class="xn" data-k="' + k + '" maxlength="60" autocomplete="off" list="tr-libnames" value="' + esc(vv.name) + '" placeholder="Exercise name"' + dis + '></label>' : '');
    if (vv.v === 'x') libNames();
    const title = vv.v === 'x' ? esc(vv.name) || 'Something else' : esc(x.name);
    const dim = SHORT && !s.short.includes(e.n) ? ' dim' : '';
    return '<tr class="ex' + (s.short.includes(e.n) ? ' short' : '') + dim + '" data-k="' + k + '"><td class="nm" data-l=""><span class="no">' + esc(e.n) + '</span><button type="button" class="exn" data-k="' + k + '"><strong>' + title + '</strong></button>' + (e.back ? '<span class="tag">Back</span>' : '') + (vv.v !== 'main' ? '<span class="tag n">Swapped</span>' : '') + (x.cue ? '<div class="cue">' + esc(x.cue) + '</div>' : '') + sel + '</td><td data-l="Sets × reps"><span class="sx">' + sets + ' × ' + esc(x.reps) + '</span></td><td data-l="Effort"><span class="nw">' + esc(ef) + '</span>' + test + '</td><td data-l="Rest" class="nw">' + esc(x.rest) + '</td><td data-l="Start (wk 1)" class="nw">' + (x.start ? esc(relU(x.start, u)) : 'Find it') + '</td><td data-l="Last logged">' + esc(x.last) + '</td></tr>' + logRow(k, x, sets, vv, u);
  }
  function swapRows(k, focus) {
    const ex = document.querySelector('#rows tr.ex[data-k="' + k + '"]'), lg = document.querySelector('#rows tr.lg[data-k="' + k + '"]');
    if (!ex) return;
    ex.insertAdjacentHTML('beforebegin', exRows(exOf(meta[k]))); ex.remove(); if (lg) lg.remove();
    refreshRow(k, true);
    if (focus) { const f = document.querySelector('#rows tr[data-k="' + k + '"] ' + focus); if (f) f.focus(); }
  }
  /* best set of a row by estimated max (kept from the page for the hand-back table, which moves to Progress) */
  function bestFor(sid, n) {
    let bm = null, ba = null;
    Object.keys(notes).forEach((k) => {
      const d = notes[k]; if (d.sid !== sid || d.n !== n) return; const u = uOf(d), alt = vOf(d) !== 'main';
      setsOf(d).forEach((s) => {
        const r = parseInt(s.r, 10); if (!isFinite(r)) return; const v = num(s.kg), bw = isBW(s.kg) || !isFinite(v);
        const c = { sc: bw ? r / 1000 : (u === 'lb' ? v / LB : v) * (1 + r / 30), t: (alt ? (str(d.name) || 'Something else') + ': ' : '') + (bw ? (s.kg || 'BW') : s.kg + ' ' + u) + ' × ' + r + ' (wk ' + (+d.wk || '?') + ')' };
        if (alt) { if (!ba || c.sc > ba.sc) ba = c; } else if (!bm || c.sc > bm.sc) bm = c;
      });
    });
    return (bm || ba || {}).t || '';
  }
  /* rows whose exercise or unit changed elsewhere are rebuilt, unless you're in them */
  function refresh() {
    if (!S.length || !$('rows')) return;
    const nn = nextIdx(); if (nn !== next) { next = nn; plates(); doneLabel(); }
    else if (visKey !== wk + ':' + visible().join(',')) plates();
    document.querySelectorAll('#rows tr.lg').forEach((tr) => {
      const k = tr.dataset.k;
      if (!(pend[k] || busy[k] || rowFocused(k)) && (varOf(k).v !== tr.dataset.v || rowU(k) !== tr.dataset.u)) swapRows(k);
      else refreshRow(k);
    });
    $('done').disabled = !loaded;
  }
  function capture(k) {
    const tr = document.querySelector('#rows tr.lg[data-k="' + k + '"]'); if (!tr) return;
    const n = tr.querySelectorAll('.set').length, sets = [], xn = document.querySelector('#rows .xn[data-k="' + k + '"]');
    for (let i = 0; i < n; i++) sets.push({ kg: $('k-' + k + '-' + i).value.trim(), r: $('p-' + k + '-' + i).value.trim() });
    while (sets.length && !sets[sets.length - 1].kg && !sets[sets.length - 1].r) sets.pop();
    pend[k] = { sets: sets, text: $('t-' + k).value.trim(), v: tr.dataset.v, name: tr.dataset.v === 'x' && xn ? xn.value.trim() : '', u: tr.dataset.u, b: B ? B.id : undefined };
  }
  function schedule(k, ms) { clearTimeout(tm[k]); tm[k] = setTimeout(() => flush(k), ms); }
  const norm = (x) => { const s = setsOf(x), v = vOf(x); return JSON.stringify({ s: s.map((z) => [z.kg, z.r]), t: str(x && x.text), v: v, nm: v === 'x' ? str(x.name).trim() : '', u: s.length ? uOf(x) : '' }); };
  function flush(k) {
    clearTimeout(tm[k]); delete tm[k];
    const d = pend[k]; if (!d || !db || ro || !loaded) return;
    if (busy[k]) { again[k] = true; return; }
    const c = notes[k], m = meta[k], iv = inheritedV(m);
    const empty = !d.sets.length && !d.text && d.v === iv.v && (d.v !== 'x' || d.name === iv.name.trim());
    /* App: the shortcut only holds if that file is really on the phone. If IndexedDB refused it, the mirror (and so
       notes[k]) already shows what was typed, but nothing is saved: write it again. */
    const onPhone = !db.isSaved || db.isSaved(k, d.b);
    if (onPhone && (c ? norm(c) === norm(d) : empty)) { const was = failed[k]; delete pend[k]; delete failed[k]; setStat(k, c ? 'Saved on phone' : was ? 'Cleared' : ''); return; }
    busy[k] = true; if (!failed[k]) setStat(k, 'Saving…');
    const x = eff(exOf(m), d.v, d.name), ref = db.doc('notes/' + k, d.b);
    (empty ? ref.delete() : ref.set({ wk: m.wk, sid: m.sid, n: m.n, name: d.v === 'x' ? d.name : x.name, v: d.v, alt: d.v !== 'main', u: d.u, sets: d.sets, text: d.text, at: Date.now() }))
      .then(() => { busy[k] = false; tries[k] = 0; delete failed[k]; if (pend[k] === d) delete pend[k]; setStat(k, empty ? 'Cleared' : 'Saved on phone'); if (again[k]) { again[k] = false; flush(k); } })
      .catch((e) => {
        busy[k] = false; const code = e && e.code; failed[k] = { b: d.b, clear: empty };
        if (code === 'invalid_argument') { ro = true; setStat(k, 'Read-only: only the page owner can log.'); refresh(); return; }
        if (code === 'quota_exceeded') { setStat(k, 'This phone\'s storage is full. What you typed is still here.'); return; }
        if (code === 'revoked' || code === 'not_granted' || code === 'capability_disabled' || code === 'capability_removed') { dbState = 'off'; setStat(k, 'Logging is unavailable right now. What you typed is still here.'); return; }
        tries[k] = (tries[k] || 0) + 1;
        if (tries[k] > 3) { setStat(k, 'Couldn\'t save on the phone yet. What you typed is kept here and retried automatically.'); tries[k] = 0; setTimeout(() => { if (pend[k] === d && !busy[k]) flush(k); }, 15000); return; }
        setStat(k, 'Couldn\'t save, retrying…'); setTimeout(() => flush(k), 1200 + Math.random() * 1200);
      });
  }
  function flushAll() { Object.keys(tm).forEach(flush); }
  /* rows whose save the phone refused keep saying so until the store gets that file onto the phone */
  const failed = {};
  function savedAgain() {
    Object.keys(failed).forEach((k) => {
      const f = failed[k];
      if (busy[k] || !(db && db.isSaved && db.isSaved(k, f.b))) return;
      if (pend[k]) flush(k); else { delete failed[k]; setStat(k, f.clear ? 'Cleared' : 'Saved on phone'); }
    });
  }

  /* ---- plates, weeks, the sheet ---- */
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
  let visKey = '';
  function plate(i) {
    const s = S[i], d = inWeek(i) ? dayOf(i) : 'logged'; // not in this week's queue: shown because it has sets that week
    return '<button class="plate" type="button" data-i="' + i + '" aria-pressed="' + (i === cur) + '"><b>' + esc(s.name) + '</b><small>' + esc(s.tag) + '</small><i class="' + (i === next ? 'nx' : '') + '">' + esc(d) + (i === next ? (d ? ' · ' : '') + 'next up' : '') + '</i></button>';
  }
  function plates() {
    const idx = visible();
    visKey = wk + ':' + idx.join(',');
    const grp = (i) => (/^upper(-|$)/.test(S[i].id) ? 'u' : /^lower(-|$)/.test(S[i].id) ? 'l' : 'f');
    const fill = (id, g) => { const h = idx.filter((i) => grp(i) === g).map(plate).join(''); $(id).innerHTML = h; $(id).parentNode.hidden = !h; };
    fill('pu', 'u'); fill('pl', 'l'); fill('pf', 'f');
    const fs = idx.filter((i) => grp(i) === 'f');
    $('pf-l').textContent = fs.length && fs.every((i) => /full/i.test(S[i].tag || '')) ? 'Full-body day' : 'Other days';
  }
  function weeks() {
    $('weeks').innerHTML = W.map((w) => '<button type="button" data-w="' + w.n + '" aria-pressed="' + (w.n === wk) + '">Week ' + esc(w.n) + ' · ' + esc(w.t) + '<span>' + esc(w.d) + '</span></button>').join('');
  }
  /* after this one, in the selected week's queue (its first if this session isn't in it) */
  function afterCur() { const q = P.program.queue(wk), j = q.indexOf(S[cur].id), id = q[j < 0 ? 0 : (j + 1) % q.length]; const i = S.findIndex((s) => s.id === id); return i < 0 ? (cur + 1) % S.length : i; }
  function doneLabel() { const b = $('done'); if (b && S.length) b.textContent = 'Done: next up is ' + S[afterCur()].name; }
  function shortBanner() {
    const el = $('shortday'); if (!el) return;
    el.hidden = !SHORT;
    el.innerHTML = SHORT ? '<b>Short day.</b> Last night was under 5 hours or 3+ wake-ups. Do the red-numbered lifts (about 30 minutes), heavy lifts at RIR 3, then go home. The rest are dimmed; log them if you do them.' : '';
  }
  function sheet() {
    flushAll();
    const s = S[cur], w = W[wk - 1], sh = s.short;
    SHORT = wk === P.program.week() && P.program.shortDay(P.dayKey());
    $('sname').textContent = s.name + ': ' + s.tag;
    const dy = inWeek(cur) ? dayOf(cur) : 'not in week ' + wk + '\'s plan, shown because it has sets logged';
    $('smeta').innerHTML = '<b>' + esc(s.time) + '</b> · short day: ' + esc(sh.join(', ')) + ' (about 30 min) · ' + (dy ? esc(dy) + ' · ' : '') + 'week ' + wk + ', ' + esc(w.d);
    $('swarm').textContent = s.warm;
    shortBanner();
    $('rows').innerHTML = s.ex.map(exRows).join('');
    document.querySelectorAll('#rows tr.lg').forEach((tr) => refreshRow(tr.dataset.k, true));
    doneLabel();
    $('done').disabled = !loaded;
  }
  function render() { if (!S.length) return; fitCur(); plates(); weeks(); sheet(); }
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
    const foot = ((b.prose && b.prose.howToLog) || '').replace('it saves to this page', 'it saves on this phone first, then syncs');
    $('tr-foot').innerHTML = P.prose ? P.prose(foot) : esc(foot);
    built = true;
    return true;
  }
  function empty() {
    if (!root) return;
    $('tr-main').hidden = true; $('tr-empty').hidden = false;
    $('tr-empty').innerHTML = P.noProgram('sub');
    P.store.ready.then(() => {
      if (S.length) return;
      $('tr-empty').innerHTML = P.noProgram('sub');
    });
  }

  /* ---- App addition (c): rest timer ---- */
  const rest = { end: 0, iv: null, lock: null, label: '', hide: null };
  function restSecs(t) {
    const s = String(t || '').trim().toLowerCase();
    if (/^none\b/.test(s)) return 0;
    const m = s.match(/^(\d+(?:[.,]\d+)?)\s*(s|sec|secs|seconds|min|mins|minutes)\b/);
    if (!m) return 0;
    const v = parseFloat(m[1].replace(',', '.'));
    return Math.round(/^m/.test(m[2]) ? v * 60 : v);
  }
  function restEl() {
    let el = $('rest');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'rest';
    el.className = 'rest';
    el.hidden = true;
    el.innerHTML = '<span class="rest-l">Rest</span><b class="rest-t" id="rest-t" role="timer" aria-live="off">0:00</b><span class="rest-n" id="rest-n"></span><button type="button" class="rest-add" data-s="30">+30 s</button><button type="button" class="rest-x" aria-label="Dismiss the rest timer">✕</button>';
    document.body.appendChild(el);
    el.querySelector('.rest-x').addEventListener('click', stopRest);
    el.querySelector('.rest-add').addEventListener('click', () => { if (rest.end) { rest.end = Math.max(rest.end, Date.now()) + 30000; el.classList.remove('over'); lockOn(); tick(); } });
    return el;
  }
  async function lockOn() {
    try { if (!rest.lock && navigator.wakeLock && document.visibilityState === 'visible') { rest.lock = await navigator.wakeLock.request('screen'); rest.lock.addEventListener('release', () => { rest.lock = null; }); } } catch (e) { rest.lock = null; }
  }
  function lockOff() { try { if (rest.lock) rest.lock.release(); } catch (e) {} rest.lock = null; }
  function tick() {
    const el = restEl(), left = Math.ceil((rest.end - Date.now()) / 1000);
    const t = $('rest-t');
    if (left > 0) { t.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0'); return; }
    t.textContent = 'Go';
    if (!el.classList.contains('over')) {
      el.classList.add('over');
      try { if (navigator.vibrate) navigator.vibrate([180, 80, 180]); } catch (e) {}
      lockOff();
      clearInterval(rest.iv); rest.iv = null;
      clearTimeout(rest.hide); rest.hide = setTimeout(stopRest, 20000);
    }
  }
  function startRest(secs, label) {
    if (!secs) return;
    const el = restEl();
    rest.end = Date.now() + secs * 1000;
    clearTimeout(rest.hide);
    el.classList.remove('over');
    $('rest-n').textContent = label || '';
    el.hidden = false;
    document.body.classList.add('resting');
    clearInterval(rest.iv); rest.iv = setInterval(tick, 250);
    tick();
    lockOn();
  }
  function stopRest() {
    const el = $('rest'); if (el) el.hidden = true;
    document.body.classList.remove('resting');
    clearInterval(rest.iv); rest.iv = null; clearTimeout(rest.hide); rest.end = 0;
    lockOff();
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && rest.iv) lockOn(); });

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
    const tr = document.querySelector('#rows tr.lg[data-k="' + k + '"]'); if (!tr) return;
    const xn = document.querySelector('#rows .xn[data-k="' + k + '"]');
    const x = eff(exOf(meta[k]), tr.dataset.v, xn ? xn.value : varOf(k).name);
    if (!x || !x.name) return;
    const info = { cue: x.cue || '', why: x.why || '', rest: x.rest || '' };
    if (P.library && P.library.sheet) { try { P.library.sheet(x.name, info); return; } catch (e) { console.error(e); } }
    P.sheet('<div class="exs">' + (info.cue ? '<p>' + esc(info.cue) + '</p>' : '') + (info.why ? '<p class="sub">Swap: ' + esc(info.why) + '</p>' : '') + (info.rest ? '<p class="sub">Rest: ' + esc(info.rest) + '</p>' : '') + '<p class="sub">The exercise library isn\'t loaded yet.</p></div>', { title: x.name });
  }

  /* ---- mount: the page's markup and handlers ---- */
  function mount(el) {
    root = el;
    el.innerHTML =
      '<div id="tr-empty" class="band"><div class="in"><h2>Loading the program…</h2></div></div>' +
      '<div id="tr-main" hidden>' +
      '<div class="band top trtop"><div class="in"><div class="bars" id="plates"><div><p class="bl">Upper days</p><nav class="bar" id="pu" aria-label="Upper sessions"></nav></div><div><p class="bl">Lower days</p><nav class="bar" id="pl" aria-label="Lower sessions"></nav></div><div hidden><p class="bl" id="pf-l">Full-body day</p><nav class="bar" id="pf" aria-label="Other sessions"></nav></div></div></div></div>' +
      '<section class="band" id="sheet"><div class="in">' +
      '<div class="weeks" id="weeks" aria-label="Week"></div>' +
      '<p class="shortday" id="shortday" role="status" hidden></p>' +
      '<div class="shead"><h2 id="sname"></h2><p class="meta" id="smeta"></p></div>' +
      '<p class="warm" id="swarm"></p>' +
      '<p class="nstat" id="nstat" role="status"></p>' +
      '<div class="scroll"><table class="stack"><thead><tr><th>Exercise</th><th>Sets × reps</th><th>Effort</th><th>Rest</th><th>Start (wk 1)</th><th>Last logged</th></tr></thead><tbody id="rows"></tbody></table></div>' +
      '<div class="foot"><button class="done" id="done" type="button" disabled></button><p id="tr-foot"></p></div>' +
      '</div></section></div><datalist id="tr-libnames"></datalist>';

    $('plates').addEventListener('click', (e) => { const b = e.target.closest('.plate'); if (!b) return; cur = +b.dataset.i; setRoute(); render(); });
    $('weeks').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; wk = +b.dataset.w; fitCur(); setRoute(); render(); });
    $('done').addEventListener('click', onDone);
    $('rows').addEventListener('click', (e) => {
      const xb = e.target.closest('.exn'); if (xb) { openExercise(xb.dataset.k); return; }
      const ub = e.target.closest('.us button');
      if (ub) {
        const k = ub.dataset.k, u = ub.dataset.u, tr = document.querySelector('#rows tr.lg[data-k="' + k + '"]'); if (!tr || tr.dataset.u === u) return;
        const vv = varOf(k), xn = document.querySelector('#rows .xn[data-k="' + k + '"]'), x = eff(exOf(meta[k]), vv.v, xn ? xn.value : vv.name);
        setPref(x.name, u);
        /* relabel what's typed or saved; nothing is converted */
        const has = [...tr.querySelectorAll('input')].some((i) => i.value.trim()) || $('t-' + k).value.trim() || (notes[k] && setsOf(notes[k]).length);
        if (has && !ro && dbState === 'on' && loaded) { capture(k); pend[k].u = u; }
        tr.dataset.u = u; swapRows(k, '.us button[data-u="' + u + '"]');
        if (pend[k]) flush(k);
        refresh();
        return;
      }
      const nb = e.target.closest('.nb'); if (!nb) return;
      const k = nb.dataset.k, nf = $('nf-' + k); nf.hidden = !nf.hidden;
      if (nf.hidden && tm[k]) flush(k);
      nb.textContent = nf.hidden ? ($('t-' + k).value ? 'Show note' : 'Add note') : 'Hide note';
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
      const t = e.target, tr = t.closest('tr[data-k]'); if (!tr || ro) return;
      const k = tr.dataset.k;
      if (t.classList.contains('xn')) { capture(k); const st = tr.querySelector('strong'); if (st) st.textContent = t.value.trim() || 'Something else'; setStat(k, '…'); schedule(k, 900); return; }
      if (!tr.classList.contains('lg')) return;
      delete t.dataset.auto;
      if (t.dataset.f === 'kg') { let j = +t.dataset.i + 1, el2; while ((el2 = document.getElementById('k-' + k + '-' + j))) { if (el2.value === '' || el2.dataset.auto === '1') { el2.value = t.value; el2.dataset.auto = '1'; } j++; } }
      capture(k); setStat(k, '…'); schedule(k, 900);
      if (t.dataset.f === 'r' && t.value.trim()) {
        const xn = document.querySelector('#rows .xn[data-k="' + k + '"]');
        const x = eff(exOf(meta[k]), tr.dataset.v, xn ? xn.value : varOf(k).name);
        startRest(restSecs(x.rest), x.name + ', set ' + (+t.dataset.i + 1));
      }
    });
    $('rows').addEventListener('focusout', (e) => { const tr = e.target.closest('tr[data-k]'); if (tr && tm[tr.dataset.k]) flush(tr.dataset.k); });
    $('rows').addEventListener('focusin', (e) => { if (e.target.classList.contains('xn')) libNames(); });

    const away = () => { flushAll(); P.store.flush(); };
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
    try { await P.program.done(wk, s.id); } catch (e) { b.disabled = false; P.toast('Couldn\'t save Done on this phone. Try again.'); return; }
    P.store.flush();
    const after = afterCur();
    next = nextIdx(); cur = visible().includes(next) ? next : after;
    setRoute(); render();
    const sh = $('sheet'); if (sh) sh.scrollIntoView({ behavior: 'smooth', block: 'start' });
    P.toast(s.name + ' done. Next up: ' + S[cur].name + '.');
  }

  P.tab('train', {
    title: 'Train',
    mount: mount,
    show(el, args) {
      const had = S.length > 0;
      if (!useBlock()) return;
      let changed = !had;
      const sid = args && args.path && args.path[0];
      const qw = parseInt(args && args.query && args.query.w, 10);
      if (sid) { const i = S.findIndex((s) => s.id === sid); if (i >= 0 && i !== cur) { cur = i; changed = true; } }
      if (qw >= 1 && qw <= W.length && qw !== wk) { wk = qw; changed = true; }
      if (changed) { const was = cur; fitCur(); if (cur !== was) setRoute(); render(); }
    },
    hide() { flushAll(); },
  });

  /* for tests and later tabs */
  P.train = { bestFor: (sid, n) => bestFor(sid, n), restSecs: restSecs, state: () => ({ wk: wk, cur: S[cur] && S[cur].id, next: S[next] && S[next].id, loaded: loaded, short: SHORT }) };
})();
