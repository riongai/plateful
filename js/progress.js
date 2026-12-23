/* Progress tab: flags, sessions per week, lift trends (the old log plus the block), weekly volume by muscle group,
   body and food, recovery. Charts are hand-made inline SVG, no libraries; tap a point for its day and set.
   Units are labels: never converted, except lb ÷ 2.20462 when an estimated max has to be compared across units. */
(function () {
  'use strict';
  const P = window.P;
  const esc = P.esc;
  const LB = 2.20462;
  const IDS = 'abcdefgh';
  const DAY = 864e5;
  const PAIN = /\b(pain|hurt|hurts|sore|pinch|pinches|pinching|numb|tingl\w*|sharp|twinge|tweak\w*)\b/i;
  const PHYSIO = 'see the physio';
  const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
  const num = (v) => { const m = String(v || '').replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
  const isBW = (v) => /bw|body/i.test(String(v || ''));
  const low = (s) => str(s).trim().toLowerCase();
  const r1 = (x) => String(Math.round(x * 10) / 10);
  const planned = (e, w) => (w === 1 ? Math.max(e.min || 2, e.sets - 1) : e.sets);
  const vOf = (d) => (!d ? 'main' : typeof d.v === 'string' ? d.v : d.alt === true ? 'a' : 'main');
  const parseDay = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const dm = (key) => { const d = parseDay(key); return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : str(key); };
  const keyAdd = (key, n) => { const d = parseDay(key); d.setDate(d.getDate() + n); return P.dayKey(d); };
  const monday = (key) => { const d = parseDay(key); return keyAdd(key, -((d.getDay() + 6) % 7)); };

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
  function setsOf(d) { return Array.isArray(d && d.sets) ? d.sets.filter((s) => s && typeof s === 'object').map((s) => ({ kg: str(s.kg), r: str(s.r) })) : []; }
  function setsText(sets, u) {
    const g = [];
    sets.forEach((s) => { if (!s.r) return; const last = g[g.length - 1]; if (last && last.kg === s.kg) last.r.push(s.r); else g.push({ kg: s.kg, r: [s.r] }); });
    return g.map((x) => (x.kg ? (/[a-z]/i.test(x.kg) || isNaN(num(x.kg)) ? x.kg : x.kg + ' ' + u) + ' × ' : '') + x.r.join(', ')).join(', then ');
  }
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

  /* the week's queue (P.program.queue), as session objects */
  function queueOf(b, wn) {
    const q = P.program && P.program.queue ? P.program.queue(wn) : (b.queue || b.sessions.map((s) => s.id));
    return q.map((id) => sessOf(b, id)).filter(Boolean);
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

  /* ---------------- lifts: history matching, points, cards ---------------- */
  function libOf(name) { try { const f = P.library && P.library.find && P.library.find(name); return f ? (typeof f === 'string' ? f : f.id || '') : ''; } catch (e) { return ''; } }
  function matcher(name) { const k = low(name), lib = libOf(name); return (e) => (k && low(e.name) === k) || !!(lib && e.lib === lib); }
  const dayOf = (e) => (e.block === 'old' ? e.date : e.at ? P.dayKey(e.at) : e.date);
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
      if (us.size > 1) { pts.forEach((p) => { if (p.u === 'lb') p.v = p.v / LB; }); }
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
    if (olds.length) s += '<text class="rl" x="' + f1(x(olds[0].t)) + '" y="11">old log</text>';
    const blkPts = pts.filter((p) => !p.old);
    if (olds.length && blkPts.length) {
      const bx = x(blkPts[0].t), rx = x(olds[0].t);
      if (bx - rx > 112) s += '<text class="rl" x="' + f1(Math.min(bx, W - R - 46)) + '" y="11">this block</text>';
    }
    return s + '</svg>';
  }

  /* ---------------- render ---------------- */
  let root = null, dirty = true, volWeek = 0, timer = 0;
  const state = { open: new Set() }; // open: the folded rows left open, by their data-f

  const setTxt = (q) => (isBW(q.w) || !(num(q.w) > 0) ? 'BW' : q.w + ' ' + q.u) + ' × ' + q.r;
  /* a timed hold (side plank) logs seconds in the reps column */
  const repWord = (c) => (c.fx && /\d\s*s\b/.test(str(c.ex && c.ex.reps)) ? ' s' : ' reps');
  const figTxt = (c, p) => (c.bw ? p.r + repWord(c) : r1(p.v) + ' ' + c.unit);
  /* a lift's row: its name, the latest day's best (estimated max, best reps, or the weight of a carry) and the
     change from the day before. The chart is drawn when it opens (liftBody) */
  function liftRow(c, key) {
    const n = c.pts.length, a = c.pts[n - 1], q = c.pts[n - 2], d = a && q ? Math.round((a.v - q.v) * 10) / 10 : 0, on = state.open.has(key);
    return '<details class="lc" data-f="' + esc(key) + '" data-lift="' + esc(key) + '"' + (on ? ' open' : '') + '><summary><span class="lc-n">' + esc(c.name) + '</span>' +
      '<b>' + (a ? esc(figTxt(c, a)) : '–') + '</b><small>' + (d ? (d > 0 ? '+' : '−') + r1(Math.abs(d)) : '') + '</small></summary><div class="lc-b">' + (on ? liftBody(state.b, c) : '') + '</div></details>';
  }
  function liftBody(b, c) {
    const pts = c.pts;
    const unitWord = c.bw ? (repWord(c) === ' s' ? 'longest hold, s' : 'best reps') : c.fx ? 'heaviest weight, ' + c.unit : 'estimated max, ' + c.unit;
    const aim = c.hb ? parseAim(c.hb.aim) : null;
    let aimV = null;
    if (aim) {
      if (c.bw && aim.bw) aimV = { v: aim.r, label: aim.r + ' reps' };
      else if (!c.bw && !aim.bw && c.unit === 'kg') aimV = { v: c.fx ? aim.w : aim.w * (1 + aim.r / 30), label: r1(c.fx ? aim.w : aim.w * (1 + aim.r / 30)), short: String(Math.round(c.fx ? aim.w : aim.w * (1 + aim.r / 30))) };
    }
    const fmtV = (p) => figTxt(c, p);
    pts.forEach((p) => {
      p.tip = dm(p.day) + ' · ' + setTxt(p) + (low(p.e.name) !== low(c.name) ? ' · ' + p.e.name : '') + (c.bw || c.fx ? '' : ' · est. max ' + r1(p.v) + ' ' + c.unit);
    });
    let svg = '';
    if (pts.length) {
      const first = pts[0], lastP = pts[pts.length - 1];
      const best = pts.reduce((a, p) => (p.cmp > a.cmp ? p : a), pts[0]);
      const aria = c.name + ', ' + unitWord + ': ' + pts.length + (pts.length === 1 ? ' day' : ' days') + ' logged from ' + dm(first.day) + ' to ' + dm(lastP.day) +
        (pts.some((p) => p.old) ? ' (' + pts.filter((p) => p.old).length + ' from the old log)' : '') +
        '. Best ' + fmtV(best) + ' on ' + dm(best.day) + '; latest ' + fmtV(lastP) + ' on ' + dm(lastP.day) + (aimV ? '; aim ' + aimV.label + (c.bw ? '' : ' ' + c.unit) : '') + '.';
      svg = chart({ pts: pts, aim: aimV, unit: c.unit, aria: aria, int: c.bw, lastLabel: c.bw ? lastP.r + repWord(c) : r1(lastP.v) + ' ' + c.unit });
    }
    // best set and last 3 sessions
    const bestP = pts.length ? pts.reduce((a, p) => (p.cmp > a.cmp ? p : a), pts[0]) : null;
    const days = [];
    const seen = {};
    for (let k = c.ents.length - 1; k >= 0 && days.length < 3; k--) {
      const e = c.ents[k];
      if (!e.sets.some((x) => /[1-9]/.test(str(x.r)))) continue; // 0 × 0: skipped
      const d = dayOf(e);
      if (seen[d]) { seen[d].push(e); continue; }
      seen[d] = [e];
      days.push(d);
    }
    let h = '<p class="mut">' + esc(unitWord.charAt(0).toUpperCase() + unitWord.slice(1)) + (bestP ? ' · best ' + esc(setTxt(bestP)) + ', ' + esc(dm(bestP.day)) : '') + '</p>';
    h += svg ? svg + '<p class="pt" aria-live="polite"></p>' : '<p class="mut">Nothing to chart yet.</p>';
    const line = (d, e) => '<li><span>' + esc(d) + '</span><span>' + esc(setLine(e)) + (low(e.name) !== low(c.name) ? ' <small>' + esc(e.name || 'Something else') + '</small>' : '') + '</span></li>';
    const items = days.map((d) => seen[d].map((e) => line(dm(d), e)).join('')).join('') + (c.instead || []).slice(-3).map((e) => line(dm(dayOf(e)), e)).join('');
    return h + (items ? '<ul class="lc-l">' + items + '</ul>' : '');
  }

  function flags(b, notes, cards) {
    const out = [];
    // 1. no estimated-max gain across the last 3 exposures in the block
    cards.main.forEach((c) => {
      const bp = c.pts.filter((p) => !p.old && p.e.block === b.id);
      if (bp.length < 3) return;
      const l3 = bp.slice(-3);
      if (Math.max(l3[1].cmp, l3[2].cmp) <= l3[0].cmp) {
        out.push({ t: '<b>' + esc(c.name) + '</b> · no gain in 3 sessions' });
      }
    });
    // 2. two or more sets below the rep range, on each slot's latest doc
    const latest = {};
    Object.keys(notes).forEach((k) => { const d = notes[k], key = d.sid + '|' + d.n; if (!latest[key] || (+d.wk || 0) > (+latest[key].d.wk || 0) || ((+d.wk || 0) === (+latest[key].d.wk || 0) && (+d.at || 0) > (+latest[key].d.at || 0))) latest[key] = { k: k, d: d }; });
    Object.keys(latest).forEach((key) => {
      const { d } = latest[key];
      const x = eff(exOf(b, d.sid, d.n), vOf(d), d.name);
      if (!x || x.fx) return;
      const R = rng(x.reps); if (!R) return;
      const lw = setsOf(d).map((s) => parseInt(s.r, 10)).filter((r) => isFinite(r) && r < R.lo).length;
      if (lw >= 2) {
        out.push({ t: '<b>' + esc(str(d.name) || x.name) + '</b> · ' + lw + ' sets under ' + R.lo + (isBW(x.start) ? '' : ', lower the weight') });
      }
    });
    // 3. notes that mention pain: the note, and the physio line. Nothing else.
    Object.keys(notes).forEach((k) => {
      const d = notes[k], t = str(d.text);
      if (!PAIN.test(t)) return;
      out.push({ t: '<b>' + esc(str(d.name) || 'Something else') + '</b> · “' + esc(t) + '” · ' + PHYSIO });
    });
    P.store.list('days/').forEach((p) => {
      const m = /(\d{4}-\d{2}-\d{2})\.json$/.exec(p);
      if (!m || (b.start && m[1] < b.start)) return;
      const f = P.store.get(p), t = f && str(f.note);
      if (t && PAIN.test(t)) out.push({ t: '<b>' + esc(dm(m[1])) + '</b> · “' + esc(t) + '” · ' + PHYSIO });
    });
    return out;
  }

  function volume(b, notes) {
    const groups = (b.volume || []).map((v) => ({ key: v.key, muscle: v.muscle, hi: !!v.hi }));
    const gOf = {};
    groups.forEach((g) => { gOf[g.key] = g; });
    b.sessions.forEach((s) => s.ex.forEach((e) => { if (e.vg && !gOf[e.vg]) { gOf[e.vg] = { key: e.vg, muscle: e.vg }; groups.push(gOf[e.vg]); } }));
    const weeks = b.weeks.map((w) => {
      const plan = {}, done = {};
      groups.forEach((g) => { plan[g.key] = 0; done[g.key] = 0; });
      queueOf(b, w.n).forEach((s) => s.ex.forEach((e) => { if (e.vg) plan[e.vg] += planned(e, w.n); }));
      return { w: w, plan: plan, done: done, tp: Object.values(plan).reduce((a, c) => a + c, 0), td: 0 };
    });
    Object.keys(notes).forEach((k) => {
      const d = notes[k], wk = weeks[(+d.wk || 0) - 1], e = exOf(b, d.sid, d.n);
      if (!wk || !e || !e.vg) return;
      const n = hardSets(d);
      wk.done[e.vg] += n; wk.td += n;
    });
    return { groups: groups, weeks: weeks };
  }

  function volHtml(b, V, wi) {
    const wk = V.weeks[wi];
    const max = Math.max(1, ...V.weeks.map((x) => Math.max(...Object.values(x.plan), ...Object.values(x.done))));
    const pc = (v) => (v / max * 100).toFixed(1) + '%';
    return '<div class="seg" role="group" aria-label="Week">' + V.weeks.map((x, i) => '<button type="button" data-vw="' + i + '" aria-pressed="' + (i === wi) + '" aria-label="Week ' + x.w.n + '"><span>Wk ' + x.w.n + '</span></button>').join('') + '</div>' +
      '<div class="vrows">' + V.groups.map((g) => {
        const d = wk.done[g.key], q = wk.plan[g.key];
        return '<div class="vr"><span>' + esc(String(g.muscle).split(':')[0]) + '</span><b>' + d + ' <small>/ ' + q + '</small></b><div class="trk" role="img" aria-label="' + esc(g.muscle + ': ' + d + ' of ' + q + ' sets') + '"><div class="pl" style="width:' + pc(q) + '"></div><div class="fill" style="width:' + pc(d) + '"></div></div></div>';
      }).join('') + '</div>';
  }

  /* one slim row per week: a mark per session, and the count */
  function consHtml(b, C) {
    const cur = P.program.week();
    return '<div class="cons">' + C.map((wk) => '<div class="cw' + (wk.w.n > cur && !wk.done ? ' next' : '') + '"><span>Wk ' + wk.w.n + '</span><span class="csr" role="img" aria-label="' + esc(wk.s.filter((c) => c.done).map((c) => c.s.name + (c.short ? ' (short)' : '')).join(', ') || 'none yet') + '">' +
      wk.s.map((c) => '<i class="' + (c.done ? 'on' : '') + (c.short ? ' sh' : '') + '"></i>').join('') + '</span><b>' + wk.done + ' <small>/ ' + wk.target + '</small></b></div>').join('') + '</div>';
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
    let h = '<h4>Bodyweight, 7-day average</h4>';
    if (bw.length) {
      bw.forEach((p) => { p.tip = dm(p.day) + ': ' + r1(p.v) + ' kg'; });
      avg.forEach((p) => { p.tip = dm(p.day) + ': 7-day average ' + r1(p.v) + ' kg'; });
      const la = avg[avg.length - 1];
      h += chart({ pts: bw, line: avg, aria: 'Bodyweight: ' + bw.length + ' weigh-ins from ' + dm(bw[0].day) + ' to ' + dm(la.day) + '; 7-day average now ' + r1(la.v) + ' kg.', lastLabel: r1(la.v) + ' kg' }) +
        '<p class="pt" aria-live="polite"></p>';
    } else h += '<p class="mut">None yet.</p>';
    // waist: single readings, a line through them (Today, about weekly)
    const wa = [];
    keys.forEach((k) => { const f = P.store.get(P.dayPath(k)); const v = num(f && f.waist); if (v > 0) wa.push({ day: k, t: parseDay(k).getTime(), v: v, tip: dm(k) + ': waist ' + r1(v) + ' cm' }); });
    if (wa.length) {
      h += '<h4>Waist</h4>';
      const lw = wa[wa.length - 1];
      h += chart({ pts: wa, aria: 'Waist: ' + wa.length + (wa.length === 1 ? ' measurement' : ' measurements') + ' from ' + dm(wa[0].day) + ' to ' + dm(lw.day) + '; latest ' + r1(lw.v) + ' cm.', lastLabel: r1(lw.v) + ' cm' }) +
        '<p class="pt" aria-live="polite"></p>';
    }
    h += '<h4>Food, daily average</h4>';
    const weeks = {};
    keys.forEach((k) => { const f = dayFood(k); if (!f.logged) return; const m = monday(k); (weeks[m] = weeks[m] || []).push({ k: k, f: f }); });
    const wk = Object.keys(weeks).sort().slice(-6).reverse();
    if (wk.length) {
      const tg = (k) => { if (!(P.food && typeof P.food.targets === 'function')) return null; try { return P.food.targets(k) || null; } catch (e) { return null; } };
      h += '<table class="tb"><thead><tr><th>Week of</th><th>Days</th><th>kcal</th><th>Protein</th></tr></thead><tbody>' + wk.map((m) => {
        const ds = weeks[m];
        const kc = ds.reduce((a, d) => a + d.f.kcal, 0) / ds.length, pr = ds.reduce((a, d) => a + d.f.p, 0) / ds.length;
        const ts = ds.map((d) => tg(d.k)).filter(Boolean);
        // a week is judged against base: the weekly carry-over moves single days, not the week's budget
        const tk = ts.length ? ts.reduce((a, t) => a + (+(t.base != null ? t.base : t.kcal) || 0), 0) / ts.length : null;
        const tp = ts.length ? ts.reduce((a, t) => a + (+t.prot || 0), 0) / ts.length : null;
        return '<tr><td>' + esc(dm(m)) + '</td><td>' + ds.length + '</td><td>' + Math.round(kc).toLocaleString('en-GB') + (tk ? ' <small>/ ' + Math.round(tk).toLocaleString('en-GB') + '</small>' : '') + '</td><td>' + Math.round(pr) + (tp ? ' <small>/ ' + Math.round(tp) + '</small>' : '') + ' g</td></tr>';
      }).join('') + '</tbody></table>';
    } else h += '<p class="mut">None yet.</p>';
    return h;
  }

  /* ---------------- recovery: watch data (P.health) and typed sleep ----------------
     Plain numbers against the user's own recent average: no judgement words, no good/bad colours, no score. */
  const RDAYS = 28;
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
    if (!P.health || !P.health.has()) return '<p class="mut">No watch data yet.</p>';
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
        tip: (r) => dm(r.k) + ': ' + (r.sleep == null ? 'no sleep recorded' : r1(r.sleep) + ' h ' + (r.typed ? '(typed)' : '(watch' + (r.night && r.night.wakes != null ? ', ' + r.night.wakes + (r.night.wakes === 1 ? ' wake-up' : ' wake-ups') : '') + ')')) // solid bars: typed; outlined: the watch
      },
      { title: 'Resting heart rate, bpm', f: (r) => r.rhr, fmt: (v) => String(Math.round(v)), int: true, tip: (r) => dm(r.k) + ': ' + (r.rhr == null ? 'no reading' : r.rhr + ' bpm') },
      { title: 'HRV, ms', f: (r) => r.hrv, fmt: (v) => String(Math.round(v)), int: true, tip: (r) => dm(r.k) + ': ' + (r.hrv == null ? 'no reading' : r.hrv + ' ms') },
      { title: 'Active energy, kcal', bar: true, f: (r) => r.energy, fmt: (v) => String(Math.round(v)), int: true, cls: rows.map(() => 'bt'), tip: (r) => dm(r.k) + ': ' + (r.energy == null ? 'no reading' : r.energy + ' kcal' + (r.k === today ? ' so far' : '')) },
    ];
    let h = '<div class="rec">';
    charts.forEach((c) => {
      const vals = rows.map(c.f);
      h += '<div class="rec-c"><h4>' + esc(c.title) + '</h4>';
      if (!vals.some((v) => v != null)) { h += '<p class="mut">None yet.</p></div>'; return; }
      h += dayChart({ days: rows.map((r) => r.k), vals: vals, bar: !!c.bar, int: !!c.int, cls: c.cls, fmt: c.fmt, tips: rows.map(c.tip),
        aria: c.title + ', ' + span + ': ' + count(c.f) + ' days with a value; latest ' + c.fmt(vals.filter((v) => v != null).slice(-1)[0]) + '.' }) +
        '<p class="pt" aria-live="polite"></p></div>';
    });
    h += '</div>';
    // 7-day vs 28-day averages, plain numbers
    const line = (label, f, unit, dec, skip) => {
      const a7 = avgOf(rows, f, 7, skip), a28 = avgOf(rows, f, RDAYS, skip);
      const fm = (a) => (a ? (dec ? r1(a.v) : String(Math.round(a.v))) + ' <small>' + unit + '</small>' : '–');
      return '<tr><th scope="row">' + esc(label) + '</th><td>' + fm(a7) + '</td><td>' + fm(a28) + '</td></tr>';
    };
    h += '<table class="tb"><thead><tr><th>Average</th><th>7 days</th><th>28 days</th></tr></thead><tbody>' +
      line('Sleep', (r) => r.sleep, 'h', true) + line('Resting heart rate', (r) => r.rhr, 'bpm') + line('HRV', (r) => r.hrv, 'ms') + line('Active energy', (r) => r.energy, 'kcal', false, true) +
      '</tbody></table>';
    // workouts, last 14 days
    const ws = [];
    rows.slice(-14).forEach((r) => r.workouts.forEach((w) => ws.push(w)));
    ws.sort((a, c) => c.start - a.start);
    /* the ready-made shortcut sends no workouts (Shortcuts can't read them): no table and no line unless some arrive */
    if (ws.length) h += '<h4>Workouts</h4><table class="tb"><thead><tr><th>Day</th><th class="w">Type</th><th>Min</th><th>kcal</th></tr></thead><tbody>' + ws.map((w) =>
      '<tr><td>' + esc(dm(P.dayKey(new Date(w.start)))) + '</td><td class="w">' + esc(w.type) + '</td><td>' + w.min + '</td><td>' + (w.kcal == null ? '–' : w.kcal) + '</td></tr>').join('') + '</tbody></table>';
    return h;
  }

  function render() {
    if (!root) return;
    dirty = false;
    CH.length = 0;
    CHD.length = 0;
    const b = blk();
    if (!b) {
      root.innerHTML = '<div class="page">' + P.noProgram('mut') + '</div>';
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
    state.V = V; state.b = b; state.lifts = {};
    const lift = (c, i) => { state.lifts['l:' + i] = c; return liftRow(c, 'l:' + i); };
    const card = (title, body, note) => '<section class="card"><div class="card-h"><h3>' + title + '</h3>' + (note ? '<span class="mut">' + note + '</span>' : '') + '</div>' + body + '</section>';
    root.innerHTML = '<div class="page pg">' +
      '<p class="pg-h"><b>Week ' + cur + '</b> of ' + b.weeks.length + ' · <b>' + (wkNow ? wkNow.done : 0) + '</b> of ' + (wkNow ? wkNow.target : b.sessions.length) + ' sessions · <b>' + (vNow ? vNow.td : 0) + '</b> of ' + (vNow ? vNow.tp : 0) + ' sets</p>' +
      card('Flags', F.length ? '<ul class="flags">' + F.map((f) => '<li>' + f.t + '</li>').join('') + '</ul>' : '<p class="mut">None.</p>') +
      card('Sessions', consHtml(b, C)) +
      card('Lifts', '<div class="lcs">' + cards.main.map((c) => lift(c, c.name)).join('') + '</div>' +
        (cards.other.length ? '<details class="fold" data-f="other"' + (state.open.has('other') ? ' open' : '') + '><summary>Other lifts (' + cards.other.length + ')</summary><div class="lcs">' + cards.other.map((c) => lift(c, 'other:' + c.name)).join('') + '</div></details>' : ''), 'Estimated max') +
      card('Volume', '<div id="pg-vol">' + volHtml(b, V, Math.min(V.weeks.length, Math.max(1, volWeek)) - 1) + '</div>') +
      card('Body and food', bodyFood()) +
      card('Recovery', recovery()) +
      '</div>';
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
    el.addEventListener('toggle', (e) => {
      const d = e.target, key = d.dataset && d.dataset.f; if (!key) return;
      if (d.open) state.open.add(key); else state.open.delete(key);
      const c = d.dataset.lift && state.lifts[d.dataset.lift], box = c && d.querySelector('.lc-b');
      if (d.open && box && !box.firstChild) box.innerHTML = liftBody(state.b, c);
    }, true);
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

  /* for tests */
  P.progress = {
    notes: () => notesOf(blk()),
    volume: () => { const b = blk(); return b ? volume(b, notesOf(b)) : null; },
    consistency: () => { const b = blk(); return b ? consistency(b, notesOf(b)) : []; },
    cards: () => { const b = blk(); return b ? buildCards(b, notesOf(b)) : null; },
    flags: () => { const b = blk(); if (!b) return []; const n = notesOf(b); return flags(b, n, buildCards(b, n)); },
  };
})();
