/* Food: Macro Ledger (~/Downloads/macro-ledger-site/macro-ledger.html), ported.
   targets(), totals(), the headline, gauges, search, pick, manual entry, log, week strip and the profile
   settings are Macro Ledger's logic; the data lives in the data repo instead of localStorage:
     days/YYYY-MM/YYYY-MM-DD.json  {food: [{id, name, qty, kcal, p, c, f, s, at}], drinking?, …other tabs' keys}
     profile.json                  {sex, age, height, weight, act, goal, prot, fat, drinkKcal, drinkFat, configured}
     foods/custom.json, foods/recent.json   {items: [...]}
   Left out: pregnancy. Fixed: a recent chip now keeps sugar; choosing "Maintain" (0) now sticks.
   Every write reads the file again and changes only its own keys (Today writes the same day files). */
(function () {
  'use strict';
  const P = window.P;
  const esc = P.esc;
  const r0 = (n) => Math.round(n);
  const r1 = (n) => Math.round(n * 10) / 10;
  const num = (v) => +v || 0;
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
  /* import: each day write is a GitHub commit and GitHub limits bursts. Writes go out 1.3 s apart so the pushes,
     which follow each write on the store's own 4 s timer with a little jitter, stay at least 1.2 s apart. */
  const GAP_MS = 1300;

  /* Macro Ledger's neutral placeholders (DEFAULT_STATE.profile, minus pregnancy). No real person's numbers.
     adapt: 1 = measured maintenance once there's enough data, 0 = formula only (a number: normProfile skips booleans). */
  const DEFAULTS = { sex: 'male', age: 30, weight: 75, height: 175, act: 1.40, goal: -20, prot: 2.0, fat: 0.8, drinkKcal: 200, drinkFat: 0.65, adapt: 1 };
  const PKEYS = Object.keys(DEFAULTS);

  /* P.FOODS rows (tools/build_foods.py): [name, unit, basis, kcal, p, c, f, s|null, cuisine, serve|null, src, group|null,
     est 0|1, how|null]. Old 10-field rows still load: src 0, no group, est 0. s null = the source publishes no sugar.
     g = serve: grams (ml for drinks) of one serving for "ea" rows, a normal portion in the row's unit for "g"/"ml". */
  const LIB = (P.FOODS || []).map((f, i) => ({ id: 'L' + i, name: String(f[0] == null ? '' : f[0]), unit: f[1], basis: f[2], kcal: f[3], p: f[4], c: f[5], f: f[6],
    s: f[7] == null ? null : f[7], cui: f[8], g: f[9] || null, src: Number.isInteger(f[10]) ? f[10] : 0, grp: f[11] || null, est: f[12] ? 1 : 0, how: f[13] || null }));
  const CUISINES = P.CUISINES || [];
  const FOOD_SRC = Array.isArray(P.FOOD_SRC) ? P.FOOD_SRC : [];
  const GROUP_BREAK = ['Western', 'Drinks']; // dishes | cheat day | ingredients
  const BROWSE_MAX = 150, SEARCH_MAX = 40;

  /* ---------------- search keys ---------------- */
  /* lower case, accents off; "join" drops every apostrophe and punctuation mark ("McDonald's" → "mcdonalds",
     "6-inch" → "6inch"), "space" turns punctuation other than apostrophes into spaces ("6 inch"). A food's key holds
     both forms of name + cuisine + group, so a query word matches either way. */
  const fold = (s) => String(s == null ? '' : s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const normJoin = (s) => fold(s).replace(/[^\p{L}\p{N}\s]+/gu, '').replace(/\s+/g, ' ').trim();
  const normSpace = (s) => fold(s).replace(/['‘’`]+/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const keys = new WeakMap();
  function keyOf(f) {
    let k = keys.get(f);
    if (!k) {
      const all = f.name + ' ' + (f.cui || '') + ' ' + (f.grp || '');
      const nj = normJoin(f.name), ns = normSpace(f.name);
      k = { hay: normJoin(all) + ' | ' + normSpace(all), name: nj, words: (nj + ' ' + ns).split(' ').filter(Boolean) };
      keys.set(f, k);
    }
    return k;
  }

  /* ---------------- dates ---------------- */
  const keyToDate = (k) => { const a = k.split('-').map(Number); return new Date(a[0], a[1] - 1, a[2]); };
  const shiftDay = (k, n) => { const d = keyToDate(k); d.setDate(d.getDate() + n); return P.dayKey(d); };

  /* ---------------- data ---------------- */
  function dayFile(k) { const d = P.store.get(P.dayPath(k)); return isObj(d) ? d : null; }
  function entriesOf(k) { const d = dayFile(k); return d && Array.isArray(d.food) ? d.food.filter(isObj) : []; }
  function isDrinking(k) { const d = dayFile(k); return !!(d && d.drinking); }
  function profileFile() { const p = P.store.get('profile.json'); return isObj(p) ? p : null; }
  function itemsOf(path) { const f = P.store.get(path); return f && Array.isArray(f.items) ? f.items.filter(isObj) : []; }
  /* the profile as numbers, any missing or broken field from the placeholders */
  function normProfile(p) {
    const o = Object.assign({}, DEFAULTS);
    if (!isObj(p)) return o;
    PKEYS.forEach((k) => {
      if (k === 'sex') { if (p.sex === 'male' || p.sex === 'female') o.sex = p.sex; return; }
      if (p[k] === null || p[k] === '' || p[k] === undefined || typeof p[k] === 'boolean') return;
      const v = Number(p[k]);
      if (isFinite(v)) o[k] = v;
    });
    return o;
  }

  /* ---------------- maths: Macro Ledger's targets(), pregnancy removed ---------------- */
  const bmrOf = (p) => 10 * p.weight + 6.25 * p.height - 5 * p.age + (p.sex === 'male' ? 5 : -161);
  const formulaOf = (p) => bmrOf(p) * p.act;
  /* maint: optional maintenance (kcal) replacing BMR × activity. bmrFloor: the week's maintenance comes from the
     measured chain, so the base never goes below the Mifflin-St Jeor BMR (with the formula, the macro floor only). */
  function calc(p, drinking, maint, bmrFloor) {
    drinking = !!drinking;
    const bmr = bmrOf(p);
    const tdee = maint != null && isFinite(maint) ? maint : bmr * p.act;
    const goal = p.goal;
    let kcal = tdee * (1 + goal / 100);
    const prot = Math.round(p.prot * p.weight);
    // Fat is the only macro worth moving for a drink: protein is load-bearing and carbohydrate fuels the session.
    const fat = Math.round((drinking ? p.drinkFat : p.fat) * p.weight);
    // Alcohol's calories belong to no macro: held back before carbohydrate takes the remainder. The reserve is part
    // of the floor, so a steep deficit can't squeeze it.
    const want = drinking ? Math.max(0, Math.round(p.drinkKcal)) : 0;
    const macroFloor = prot * 4 + fat * 9 + 40 + want;
    const floor = bmrFloor ? Math.max(macroFloor, bmr) : macroFloor;
    const atBmr = !!bmrFloor && kcal < floor && bmr > macroFloor;
    kcal = Math.max(kcal, floor);
    const reserve = drinking ? Math.min(want, Math.max(0, kcal - prot * 4 - fat * 9)) : 0;
    let carb = Math.max(0, Math.round((kcal - reserve - prot * 4 - fat * 9) / 4));
    // reserve stays inside base: the day's calorie ceiling does not move, only how the macros under it split.
    let base = Math.round((prot * 4 + fat * 9 + carb * 4 + reserve) / 5) * 5;
    // rounding to 5 must not take a measured base under BMR
    while (bmrFloor && base < bmr) { carb++; base = Math.round((prot * 4 + fat * 9 + carb * 4 + reserve) / 5) * 5; }
    // WHO caps free sugars at 10% of energy, so the reference line moves with the calorie target.
    const sugar = Math.round(base * 0.10 / 4);
    return { bmr: Math.round(bmr), tdee: Math.round(tdee), kcal: base, base: base,
      prot: prot, carb: carb, fat: fat, sugar: sugar, fibre: Math.round(base / 1000 * 14),
      drinking: drinking, reserve: reserve, atBmr: atBmr };
  }

  /* ---------------- measured maintenance (adaptive) ----------------
     Maintenance U for day k is set once per Monday–Sunday week, from data up to the Sunday before k's Monday, so
     every day of a week shares it (the carry-over stays consistent) and today's data never moves today's target.
     - F = BMR × activity (the formula).
     - Window: the MAINT_WINDOW days ending that Sunday, starting no earlier than the first day with any food entry
       or weigh-in (days before the user started aren't missing days). N = days in it.
     - Complete food day: food logged and total ≥ half of that day's formula base (calc on F, drinking respected:
       no circularity). Empty and under-half days are left out of the intake mean I; weigh-ins on them still count.
     - r: least-squares slope of bw (kg > 0) against day number over the window's weigh-ins, kg/day.
     - Measured Mm = I − r × KCAL_PER_KG; ± RANGE_SE standard errors of r, × KCAL_PER_KG, is the shown range.
     - Ready: N ≥ MAINT_MIN_DAYS, complete food days ≥ ceil(MAINT_FOOD_SHARE × N), weigh-ins ≥
       ceil(MAINT_WEIGHINS + (N − MAINT_MIN_DAYS) × MAINT_WEIGHINS_WEEK / 7), and ≥ MAINT_END_WEIGHINS weigh-ins in
       both the first and the last MAINT_END_DAYS days of the window.
     - V = F + w × (Mm − F), w = min(MAINT_BLEND_MAX, complete food days ÷ MAINT_BLEND_DAYS); not ready: V = F.
     - U moves at most MAINT_STEP from last week's U, then stays within MAINT_LO–MAINT_HI × F. Recomp guard: with
       ≥ 2 waist readings ≥ GUARD_WAIST_SPAN days apart, a waist slope ≤ 0 and weight flat (|r × 7| ≤ GUARD_FLAT),
       U doesn't go below last week's U.
     - The chain starts at the first week with any day file (U = F before it) and is worked out week by week,
       memoised until a day file or the profile changes. There's no profile history: after a profile change the
       whole chain is recalculated on the new profile, like the carry-over.
     - While maintenance comes from the measured chain (in use, or a not-ready week easing back to the formula),
       base and target never go below BMR.
     - Not built: the card's "hold for 7 days after a change of more than 150 kcal" needs profile history.
     Watch active energy is never used here. */
  // Every number below is from Training's research card research/cards/2026-12-13-adaptive-maintenance.md and is a
  // judgement there unless a note says otherwise. Change the values here; the logic doesn't need touching.
  const KCAL_PER_KG = 7000;        // kcal per kg of weight change; also the "daily gap" projection. Judgement (Hall 2008 and CALERIE put lean people below 7,700)
  const MAINT_WINDOW = 28;         // days in the window, ending the Sunday before the week. Judgement
  const MAINT_MIN_DAYS = 21;       // the window needs at least this many days since the first data. Judgement
  const MAINT_FOOD_SHARE = 0.75;   // complete food days needed: ceil(share × days). Judgement
  const MAINT_WEIGHINS = 10;       // weigh-ins needed at MAINT_MIN_DAYS days… Judgement
  const MAINT_WEIGHINS_WEEK = 2;   // …plus this many for each further 7 days (12 at 28). Judgement
  const MAINT_END_DAYS = 7;        // the window's first and last this-many days… Judgement
  const MAINT_END_WEIGHINS = 3;    // …each need this many weigh-ins. Judgement
  const MAINT_BLEND_DAYS = 28;     // w = complete food days ÷ this… Judgement
  const MAINT_BLEND_MAX = 0.7;     // …capped here: never all measured. Judgement
  const MAINT_STEP = 100;          // kcal: the most U moves in a week. Judgement
  const MAINT_LO = 0.85;           // U stays at or above this × the formula… Judgement
  const MAINT_HI = 1.25;           // …and at or below this × the formula. Judgement
  const GUARD_FLAT = 0.1;          // kg a week: weight this flat counts as flat for the recomp guard. Judgement
  const GUARD_WAIST_SPAN = 14;     // days from the first to the last waist reading the guard needs. Judgement
  const RANGE_SE = 2;              // the shown range is ± this many standard errors of the weight slope. Judgement
  const round10 = (n) => Math.round(n / 10) * 10;
  const posNum = (v) => { if (v === null || v === '' || typeof v === 'boolean') return NaN; const n = Number(v); return isFinite(n) && n > 0 ? n : NaN; };
  /* least squares of [x, y] pairs: slope b and its standard error (null under 3 points) */
  function lsq(pts) {
    const n = pts.length;
    if (n < 2) return null;
    let mx = 0, my = 0;
    pts.forEach((q) => { mx += q[0]; my += q[1]; });
    mx /= n; my /= n;
    let sxx = 0, sxy = 0;
    pts.forEach((q) => { sxx += (q[0] - mx) * (q[0] - mx); sxy += (q[0] - mx) * (q[1] - my); });
    if (!(sxx > 0)) return null;
    const b = sxy / sxx, a = my - b * mx;
    let se = null;
    if (n >= 3) { let ssr = 0; pts.forEach((q) => { const e = q[1] - a - b * q[0]; ssr += e * e; }); se = Math.sqrt(ssr / (n - 2) / sxx); }
    return { b: b, a: a, se: se };
  }
  /* memo: dropped whenever a day file or the profile changes (store events, plus this module's own writes, which
     change the mirror before the store emits) */
  let gen = 0;
  const bump = () => { gen++; };
  P.store.on('days/', bump);
  P.store.on('profile.json', bump);
  let memo = { gen: -1 };
  function memoNow() {
    if (memo.gen === gen) return memo;
    const keys = P.store.list('days/').map((p) => (/(\d{4}-\d{2}-\d{2})\.json$/.exec(p) || [])[1]).filter(Boolean).sort();
    let firstData = null;
    for (let i = 0; i < keys.length && !firstData; i++) {
      const f = dayFile(keys[i]);
      if (f && ((Array.isArray(f.food) && f.food.some(isObj)) || posNum(f.bw) > 0)) firstData = keys[i];
    }
    memo = { gen: gen, byP: new Map(), firstWeek: keys.length ? weekStart(keys[0]) : null, firstData: firstData };
    return memo;
  }
  /* one week's figures; prevU = last week's used maintenance */
  function weekMaint(p, F, mon, prevU, adaptOn, firstData) {
    const to = shiftDay(mon, -1);
    let from = shiftDay(mon, -MAINT_WINDOW);
    if (firstData && firstData > from) from = firstData;
    const days = [];
    if (firstData) for (let d = from; d <= to; d = shiftDay(d, 1)) days.push(d);
    const N = days.length;
    let n = 0, sum = 0;
    const pts = [], wpts = [];
    days.forEach((d, i) => {
      const t = totals(d);
      if (t.n && t.kcal >= calc(p, isDrinking(d)).base / 2) { n++; sum += t.kcal; }
      const f = dayFile(d);
      const bw = f ? posNum(f.bw) : NaN, wa = f ? posNum(f.waist) : NaN;
      if (bw > 0) pts.push([i, bw]);
      if (wa > 0) wpts.push([i, wa]);
    });
    const Nn = Math.max(N, MAINT_MIN_DAYS);
    const need = { days: MAINT_MIN_DAYS, foodDays: Math.ceil(MAINT_FOOD_SHARE * Nn - 1e-9),
      weighIns: Math.ceil(MAINT_WEIGHINS + (Nn - MAINT_MIN_DAYS) * MAINT_WEIGHINS_WEEK / 7 - 1e-9), ends: MAINT_END_WEIGHINS, endDays: MAINT_END_DAYS };
    const firstWk = pts.filter((q) => q[0] < MAINT_END_DAYS).length, lastWk = pts.filter((q) => q[0] >= N - MAINT_END_DAYS).length;
    const fit = lsq(pts);
    const span = pts.length ? pts[pts.length - 1][0] - pts[0][0] : 0;
    const ready = N >= MAINT_MIN_DAYS && n >= need.foodDays && pts.length >= need.weighIns && firstWk >= MAINT_END_WEIGHINS && lastWk >= MAINT_END_WEIGHINS && !!fit;
    const I = n ? sum / n : null;
    const Mm = ready ? I - fit.b * KCAL_PER_KG : null;
    const w = Math.min(MAINT_BLEND_MAX, n / MAINT_BLEND_DAYS);
    const V = ready ? F + w * (Mm - F) : F;
    const wfit = wpts.length >= 2 && wpts[wpts.length - 1][0] - wpts[0][0] >= GUARD_WAIST_SPAN ? lsq(wpts) : null;
    const guardOn = ready && !!wfit && wfit.b <= 0 && Math.abs(fit.b * 7) <= GUARD_FLAT;
    let U = F, stepped = false, bounded = false, guard = false;
    if (adaptOn) {
      const s = Math.min(Math.max(V, prevU - MAINT_STEP), prevU + MAINT_STEP);
      stepped = s !== V;
      U = Math.min(Math.max(s, F * MAINT_LO), F * MAINT_HI);
      bounded = U !== s;
      // the scale may under-read fat loss in a recomp: don't lower maintenance this week
      if (guardOn && U < prevU) { U = prevU; guard = true; stepped = bounded = false; }
    }
    const inUse = adaptOn && ready;
    /* the BMR floor holds whenever the week's maintenance comes from the measured chain: in use, or easing back to
       the formula after measured weeks. With the formula (U = F) the floors are exactly the old ones. */
    const bmrFloor = inUse || U !== F;
    return { U: U, F: F, inUse: inUse, bmrFloor: bmrFloor, api: {
      used: r0(U), formula: r0(F), measured: ready ? r0(Mm) : null,
      range: ready && fit.se != null ? round10(RANGE_SE * fit.se * KCAL_PER_KG) : null,
      ready: ready, adapt: adaptOn ? 1 : 0, inUse: inUse, blend: ready ? Math.round(w * 1000) / 1000 : null,
      days: N, foodDays: n, weighIns: pts.length, firstWeek: firstWk, lastWeek: lastWk, spanDays: span,
      intake: I == null ? null : r0(I), rateKgWk: fit ? Math.round(fit.b * 7 * 1000) / 1000 : null,
      weight: fit ? r1(fit.a + fit.b * (N - 1)) : pts.length ? r1(pts[0][1]) : null,
      waistCmWk: wfit ? Math.round(wfit.b * 7 * 100) / 100 : null,
      stepped: stepped, bounded: bounded, guard: guard, bmrFloor: bmrFloor, from: N ? from : null, to: to, need: need } };
  }
  /* the maintenance for k's week: {U (exact), F, inUse, bmrFloor, api (rounded, for display and other tabs)} */
  function maintFor(p, k) {
    const M = memoNow();
    const pk = JSON.stringify(p);
    let weeks = M.byP.get(pk);
    if (!weeks) { weeks = new Map(); M.byP.set(pk, weeks); }
    const mon = weekStart(k);
    if (weeks.has(mon)) return weeks.get(mon);
    const F = formulaOf(p), adaptOn = p.adapt !== 0;
    if (!adaptOn) { const r = weekMaint(p, F, mon, F, false, M.firstData); weeks.set(mon, r); return r; }
    const first = M.firstWeek;
    let w = first && first < mon ? first : mon, prevU = F;
    if (first) for (let x = shiftDay(mon, -7); x >= first; x = shiftDay(x, -7)) if (weeks.has(x)) { w = shiftDay(x, 7); prevU = weeks.get(x).U; break; }
    let r = null;
    for (; w <= mon; w = shiftDay(w, 7)) { r = weekMaint(p, F, w, prevU, true, M.firstData); weeks.set(w, r); prevU = r.U; }
    return r;
  }
  /* ---------------- weekly carry-over (directive 21) ----------------
     Calories carry over inside a Monday–Sunday week. Each finished day of k's week (Monday up to the day before k)
     adds base(d) − eaten(d) to the carry (+ = under). A day with nothing logged, or under half of base(d) logged,
     adds 0: it counts as on target, so a day logged only in part doesn't read as a big deficit. A day whose file
     isn't on the phone counts as unlogged. k's own intake never moves k's target.
     adj = carry ÷ days left (k to Sunday), rounded to 5 and limited to ±CARRY_MAX. What the limit holds back stays
     in the week's balance for the later days (they see the same carry, less what was eaten against base since) and
     drops at Monday's reset. Protein and fat don't move; carbs take the difference; sugar cap and fibre stay on base. */
  // ESTIMATE: the most one day's target moves either way (directive 21). ±300 kcal a day is a judgement in the
  // research card (Training's research/cards/2026-12-13-calorie-carry-over.md), not a finding from a study.
  const CARRY_MAX = 300;
  const round5 = (n) => { const v = Math.sign(n) * Math.round(Math.abs(n) / 5) * 5; return v || 0; };
  /* Monday of k's week, and how many days are left in it counting k (Monday 7 … Sunday 1) */
  function weekStart(k) { return shiftDay(k, -((keyToDate(k).getDay() + 6) % 7)); }
  function daysLeftOf(k) { return 7 - (keyToDate(k).getDay() + 6) % 7; }
  /* a day's base on its week's maintenance (the formula, or the measured chain's U) */
  function baseCalc(p, d, M) { M = M || maintFor(p, d); return calc(p, isDrinking(d), M.U, M.bmrFloor); }
  /* a day with something logged but under half of its base: counted as on target, and flagged as such */
  function isPartial(p, d) { const t = totals(d); return t.n > 0 && t.kcal < baseCalc(p, d).base / 2; }
  /* the finished days of k's week share k's maintenance M */
  function carryFor(p, k, M) {
    let carry = 0, partial = 0;
    for (let d = weekStart(k); d < k; d = shiftDay(d, 1)) {
      const b = baseCalc(p, d, M).base, t = totals(d);
      if (!t.n) continue;
      if (t.kcal < b / 2) { partial++; continue; }
      carry += b - t.kcal;
    }
    return { carry: carry, partial: partial };
  }
  function adjusted(p, k) {
    const M = maintFor(p, k);
    const T = calc(p, isDrinking(k), M.U, M.bmrFloor);
    const daysLeft = daysLeftOf(k);
    const cf = carryFor(p, k, M), carry = r0(cf.carry);
    const raw = round5(carry / daysLeft);
    const want = Math.max(-CARRY_MAX, Math.min(CARRY_MAX, raw));
    const more = { carry: carry, daysLeft: daysLeft, partial: cf.partial, limited: raw !== want, tdeeFormula: r0(M.F), maint: M.api };
    // nothing to carry: calc's own figures, as they are (re-deriving carbs from the rounded base can be 1 g off)
    if (!want) return Object.assign(T, more, { adj: 0, floored: false, floorBy: null });
    const bmr = bmrOf(p);
    const macroFloor = T.prot * 4 + T.fat * 9 + 40 + T.reserve; // the reserve is inside the floor: it always fits
    const floor = M.bmrFloor ? Math.max(macroFloor, bmr) : macroFloor;
    let kcal = Math.max(T.base + want, floor);
    const reserve = T.drinking ? Math.min(T.reserve, Math.max(0, kcal - T.prot * 4 - T.fat * 9)) : 0;
    let carb = Math.max(0, Math.round((kcal - reserve - T.prot * 4 - T.fat * 9) / 4));
    kcal = Math.round((T.prot * 4 + T.fat * 9 + carb * 4 + reserve) / 5) * 5;
    while (M.bmrFloor && kcal < bmr) { carb++; kcal = Math.round((T.prot * 4 + T.fat * 9 + carb * 4 + reserve) / 5) * 5; }
    const floored = T.base + want < floor;
    return Object.assign(T, more, { kcal: kcal, carb: carb, reserve: reserve, adj: kcal - T.base,
      floored: floored, floorBy: floored ? (M.bmrFloor && bmr > macroFloor ? 'bmr' : 'macros') : null });
  }
  /* API: null until there is a profile.json. kcal is the day's adjusted target; base the unadjusted one. */
  function targets(k) { const p = profileFile(); return p ? adjusted(normProfile(p), k) : null; }
  /* what the Food tab shows: the placeholders until there is a profile, as Macro Ledger does */
  function shown(k) { return adjusted(normProfile(profileFile()), k); }
  // entries logged before sugar tracking existed have no s: treated as 0
  function totals(k) {
    return entriesOf(k).reduce((a, e) => ({ kcal: a.kcal + num(e.kcal), p: a.p + num(e.p), c: a.c + num(e.c), f: a.f + num(e.f), s: a.s + num(e.s), n: a.n + 1 }),
      { kcal: 0, p: 0, c: 0, f: 0, s: 0, n: 0 });
  }
  function week(endKey) {
    const end = KEY_RE.test(String(endKey || '')) ? endKey : P.dayKey();
    const out = [];
    for (let i = 6; i >= 0; i--) { const k = shiftDay(end, -i), t = totals(k); out.push({ key: k, kcal: t.kcal, p: t.p, n: t.n }); }
    return out;
  }

  /* ---------------- writes ---------------- */
  const newId = () => 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function saveFailed(e) {
    console.error('[food] save failed', e && e.name);
    P.toast('Couldn\'t save on this phone' + (e && e.name ? ' (' + e.name + ')' : '') + '. Try again.');
    return false;
  }
  /* read the day file again, change only what fn changes, keep every other key */
  function putDay(k, fn, msg) {
    const d = dayFile(k) || {};
    if (fn(d) === false) return Promise.resolve(true);
    let p;
    try { p = P.store.put(P.dayPath(k), d, msg); } catch (e) { return Promise.resolve(saveFailed(e)); }
    bump(); // measured maintenance reads day files: drop its memo now, not when the store's event arrives
    return p.then(() => true, saveFailed);
  }
  function putFile(path, fn, msg) {
    const cur = P.store.get(path);
    const f = isObj(cur) ? cur : {};
    if (!Array.isArray(f.items)) f.items = [];
    fn(f);
    let p;
    try { p = P.store.put(path, f, msg); } catch (e) { return Promise.resolve(saveFailed(e)); }
    return p.then(() => true, saveFailed);
  }

  /* ---------------- the tab ---------------- */
  let root = null;
  let day = P.dayKey();
  let cuisine = null;
  let group = null; // null = "All" within the chosen cuisine
  let picked = null;
  const $ = (id) => document.getElementById(id);
  /* replace a section only when it changed: the store emits on every sync, and rebuilding under a thumb loses the tap */
  const setH = (el, html) => { if (el.__h !== html) { el.__h = html; el.innerHTML = html; } };

  /* the user's own foods, with cui and grp as trimmed text ('' when missing, blank or not a string). Copies: the
     file itself is never changed by this. */
  const labelText = (v) => (typeof v === 'string' ? v.trim() : '');
  function customFoods() { return itemsOf('foods/custom.json').map((f) => Object.assign({}, f, { cui: labelText(f.cui), grp: labelText(f.grp) })); }
  function allFoods() { return customFoods().concat(LIB); }

  function addEntry(e) {
    const k = day;
    const en = { id: newId(), name: String(e.name || 'Manual entry').slice(0, 120), qty: e.qty == null ? null : String(e.qty),
      kcal: +e.kcal || 0, p: +e.p || 0, c: +e.c || 0, f: +e.f || 0, s: +e.s || 0, at: Date.now() };
    if (en.s > en.c) en.s = en.c; // sugar is part of carbohydrate
    const done = putDay(k, (d) => { d.food = Array.isArray(d.food) ? d.food : []; d.food.push(en); }, 'food ' + k);
    putFile('foods/recent.json', (f) => {
      f.items = [{ name: en.name, qty: en.qty, kcal: en.kcal, p: en.p, c: en.c, f: en.f, s: en.s }]
        .concat(f.items.filter((r) => isObj(r) && !(r.name === en.name && r.qty === en.qty))).slice(0, 12);
    }, 'food recent');
    render();
    return done;
  }
  function removeEntry(id, idx) {
    const k = day;
    putDay(k, (d) => {
      if (!Array.isArray(d.food)) return false;
      const i = id ? d.food.findIndex((x) => isObj(x) && String(x.id) === id) : idx;
      if (i < 0 || i >= d.food.length) return false;
      d.food.splice(i, 1);
    }, 'food ' + k);
    render();
  }

  /* ---- render: Macro Ledger's render(), in pieces ---- */
  function render() {
    if (!root) return;
    const today = P.dayKey();
    if (day > today) day = today;
    const T = shown(day), t = totals(day);
    renderStart();
    renderProfileLine(T);
    renderDate(today);
    renderDayType(T);
    renderHeadline(T, t);
    renderGauges(T, t);
    renderLog(t, today);
    renderWeek(today);
    renderReadout(T);
    renderMaint(T);
    renderRecent();
  }
  /* the first-run card waits for the first pull, so a profile still on its way doesn't flash it */
  let ready = false;
  P.store.ready.then(() => { ready = true; if (root) renderStart(); });
  function renderStart() {
    const el = $('fd-start'); if (!el) return;
    el.hidden = !ready || !!profileFile();
  }
  function renderProfileLine(T) {
    const pf = profileFile(), p = normProfile(pf);
    const goalTxt = p.goal < 0 ? (Math.abs(p.goal) + '% deficit') : p.goal > 0 ? ('+' + p.goal + '% surplus') : 'maintenance';
    $('fd-pline').textContent = p.weight + ' kg · ' + p.height + ' cm · ' + p.age + ' yrs · ' + T.base + ' kcal ' + goalTxt + (pf ? '' : ' · placeholder');
  }
  function renderDate(today) {
    const d = keyToDate(day), isToday = day === today;
    setH($('fd-dl'), '<small>' + (isToday ? 'Today' : DOW[d.getDay()]) + '</small>' + DOW[d.getDay()] + ' ' + d.getDate() + ' ' + MON[d.getMonth()]);
    $('fd-next').disabled = day >= today;
    $('fd-logh').textContent = isToday ? 'Today\'s log' : 'Log, ' + DOW[d.getDay()] + ' ' + d.getDate() + ' ' + MON[d.getMonth()];
  }
  function renderDayType(T) {
    const on = T.drinking;
    $('fd-dry').setAttribute('aria-pressed', String(!on));
    $('fd-drink').setAttribute('aria-pressed', String(on));
    $('fd-dtnote').textContent = on ? T.reserve + ' kcal held back · fat ' + T.fat + ' g · carbs ' + T.carb + ' g' : '';
  }
  function renderHeadline(T, t) {
    const left = T.kcal - t.kcal;
    let state = 'under', lab = 'Calories remaining', big, cap;
    if (left < 0) {
      state = 'over'; lab = 'Over target';
      big = '+' + r0(-left);
      cap = fmtK(t.kcal) + ' eaten against a ' + fmtK(T.kcal) + ' kcal target.';
    } else if (left <= T.kcal * 0.06) {
      state = 'close';
      big = r0(left);
      cap = 'On target: ' + fmtK(t.kcal) + ' of ' + fmtK(T.kcal) + ' kcal logged.';
    } else {
      big = r0(left);
      cap = fmtK(t.kcal) + ' of ' + fmtK(T.kcal) + ' kcal logged.';
    }
    $('fd-head').dataset.state = state;
    $('fd-hl').textContent = lab;
    $('fd-hb').textContent = big;
    $('fd-hc').textContent = cap;
    $('fd-hadj').textContent = carryText(T);
  }
  const fmtK = (n) => Math.round(n).toLocaleString('en-GB');
  /* the headline's carry line, in plain words; empty when the target isn't moved and no day was counted as on target */
  function carryText(T) {
    const part = T.partial ? T.partial + (T.partial === 1 ? ' day' : ' days') + ' this week counted as on target (under half logged).' : '';
    if (!T.adj) return part;
    let s = 'Target ' + fmtK(T.kcal) + ': ' + fmtK(Math.abs(T.adj)) + (T.adj < 0 ? ' less' : ' more') + ', carried from earlier this week.';
    if (T.floored) s += T.floorBy === 'bmr' ? ' Held at your BMR (' + fmtK(T.bmr) + '): a target set from your logged maintenance never goes below it.' : ' Held at the lowest target that still fits your protein and fat.';
    else if (T.limited) {
      const bal = fmtK(Math.abs(T.carry)) + ' kcal ' + (T.carry < 0 ? 'over' : 'under');
      s += ' Limited to ' + CARRY_MAX + ' a day: the week is ' + bal + ' so far, ' +
        (T.daysLeft > 1 ? 'and the rest carries to the later days.' : 'and the rest drops when the week resets on Monday.');
    }
    return part ? s + ' ' + part : s;
  }
  /* isLimit flips the meaning: a ceiling you stay under, not a total you chase */
  function gauge(name, val, target, unit, isLimit) {
    const pct = target > 0 ? (val / target) * 100 : 0;
    const over = val > target * 1.02;
    const close = !over && pct >= 92;
    const state = over ? 'over' : close ? 'close' : 'under';
    const c = isLimit ? (over ? 'var(--red)' : close ? 'var(--fd-warn)' : 'var(--fd-good)')
      : (over ? 'var(--red)' : close ? 'var(--fd-good)' : 'var(--ink)');
    const left = target - val;
    const foot = over ? '<b>' + r0(-left) + ' ' + unit + '</b> over' : '<b>' + r0(left) + ' ' + unit + '</b> ' + (isLimit ? 'under the cap' : 'to go');
    return '<div class="fd-g' + (isLimit ? ' fd-lim' : '') + '" data-state="' + state + '"><div class="fd-gt"><span class="fd-gn">' + name + (isLimit ? ' <small>cap</small>' : '') + '</span>' +
      '<span class="fd-gf">' + r1(val) + '<span class="of"> / ' + r0(target) + ' ' + unit + '</span></span></div>' +
      '<div class="fd-track"><div class="fd-fill" style="--pct:' + Math.min(100, pct).toFixed(1) + '%;--c:' + c + '"></div></div>' +
      '<div class="fd-gfoot"><span>' + foot + '</span><span>' + Math.round(pct) + '%</span></div></div>';
  }
  function renderGauges(T, t) {
    $('fd-gauges').innerHTML =
      gauge('Calories', t.kcal, T.kcal, 'kcal') +
      gauge('Protein', t.p, T.prot, 'g') +
      gauge('Carbs', t.c, T.carb, 'g') +
      gauge('Fat', t.f, T.fat, 'g') +
      gauge('Sugar', t.s, T.sugar, 'g', true);
  }
  function renderLog(t) {
    const list = entriesOf(day);
    $('fd-count').textContent = list.length ? list.length + ' item' + (list.length > 1 ? 's' : '') : '';
    const el = $('fd-log');
    if (!list.length) setH(el, '<p class="fd-empty">Nothing logged for this day yet.</p>');
    else {
      setH(el, list.map((e, i) => '<div class="fd-entry"><div class="fd-grow"><div class="fd-en">' + esc(e.name) + '</div><div class="fd-qt">' + (e.qty ? esc(e.qty) : 'manual entry') + '</div></div>' +
        '<div class="fd-mac"><b>' + r0(num(e.kcal)) + '</b>P ' + r1(num(e.p)) + ' · C ' + r1(num(e.c)) + ' · F ' + r1(num(e.f)) + '<br>sugar ' + r1(num(e.s)) + ' g</div>' +
        '<button type="button" class="fd-del" data-id="' + esc(e.id == null ? '' : e.id) + '" data-i="' + i + '" aria-label="Remove ' + esc(e.name) + '">×</button></div>').join(''));
    }
    setH($('fd-totals'), [['Kcal', r0(t.kcal)], ['Protein', r1(t.p) + ' g'], ['Carbs', r1(t.c) + ' g'], ['Fat', r1(t.f) + ' g'], ['Sugar', r1(t.s) + ' g']]
      .map((x) => '<div><b>' + x[1] + '</b><span>' + x[0] + '</span></div>').join(''));
    // Alcohol is 7 kcal/g and lands in none of the three macros
    const gap = t.kcal - (t.p * 4 + t.c * 4 + t.f * 9);
    const un = $('fd-un');
    un.hidden = gap < 80;
    setH(un, gap >= 80 ? '<b>' + r0(gap) + ' kcal</b> of this day\'s total sits outside protein, carbs and fat: that is what alcohol contributes. It counts against your calories but does nothing for training.' : '');
  }
  const PART_TXT = 'counted as on target: under half logged';
  function renderWeek(today) {
    const cells = [];
    const pf = normProfile(profileFile());
    let flagged = 0;
    week(day).forEach((row) => {
      const k = row.key, d = keyToDate(k), T = shown(k);
      // a finished day with something logged but under half of base counted as on target in the carry: flag it
      const part = k < today && isPartial(pf, k);
      if (part) flagged++;
      const ratio = row.kcal / T.kcal;
      const max = Math.max(1.35, ratio);
      const h = Math.min(100, (ratio / max) * 100);
      const line = (1 / max) * 100;
      const c = row.kcal === 0 ? 'var(--line)' : ratio > 1.02 ? 'var(--red)' : ratio >= 0.92 ? 'var(--fd-good)' : 'var(--ink)';
      cells.push('<div class="fd-day"' + (k === today ? ' data-today="1"' : '') + (k === day ? ' data-cur="1"' : '') + '><div class="fd-dv">' + (row.kcal ? r0(row.kcal) : '–') + '</div>' +
        '<div class="fd-wbar" title="' + k + ': ' + r0(row.kcal) + ' kcal of ' + T.kcal + (part ? ' · ' + PART_TXT : '') + '"><u style="--target:' + line.toFixed(1) + '%"></u><i style="--h:' + h.toFixed(1) + '%;--c:' + c + '"></i></div>' +
        '<div class="fd-dlb">' + DOW[d.getDay()].slice(0, 2) + (part ? '<span class="fd-part" title="' + PART_TXT + '" aria-label="' + PART_TXT + '">½</span>' : '') + '</div></div>');
    });
    setH($('fd-week'), cells.join(''));
    const wn = $('fd-wnote');
    wn.hidden = !flagged;
    wn.textContent = flagged ? '½ = ' + PART_TXT + '.' : '';
  }
  /* which maintenance the readout shows: measured (in use), the formula, or on its way back to the formula after
     measured weeks (not ready this week, so it steps back by at most MAINT_STEP a week) */
  function maintLabel(M) {
    if (M.inUse) return 'Maintenance (measured)';
    return M.used === M.formula ? 'Maintenance (formula)' : 'Maintenance (easing to formula)';
  }
  function renderReadout(T) {
    setH($('fd-readout'), [['BMR', T.bmr + ' kcal'], [maintLabel(T.maint), T.tdee + ' kcal'], ['Base', T.base + ' kcal'], ['Target', T.kcal + ' kcal'], ['Protein', T.prot + ' g'], ['Carbs', T.carb + ' g'], ['Fat', T.fat + ' g'], ['Sugar cap', T.sugar + ' g'], ['Fibre aim', T.fibre + ' g']]
      .map((x) => '<div><b>' + esc(x[1]) + '</b><span>' + esc(x[0]) + '</span></div>').join(''));
    const p = normProfile(profileFile());
    // the plan's gap is on base: the week's carry-over moves single days, not the week
    const rate = p.goal < 0 ? (T.tdee - T.base) * 7 / KCAL_PER_KG : (T.base - T.tdee) * 7 / KCAL_PER_KG;
    const dir = p.goal < 0 ? 'loss' : 'gain';
    setH($('fd-math'), p.goal === 0
      ? 'Eating at maintenance: ' + T.tdee + ' kcal. Weight should hold steady.'
      : 'A ' + Math.abs(T.tdee - T.base) + ' kcal daily gap projects to roughly <b>' + r1(Math.abs(rate)) + ' kg of ' + dir + ' a week</b>. Weigh in at the same time each morning and judge it on the weekly average, not one reading.');
    const fatG = Math.round(p.drinkFat * p.weight), dryFatG = Math.round(p.fat * p.weight);
    setH($('fd-drinknote'), 'Mark a day <b>Drinking</b> and ' + Math.round(p.drinkKcal) + ' kcal are held back before carbohydrate takes the remainder, with fat dropping from ' + dryFatG + ' g to ' + fatG + ' g. Alcohol is neither protein, carbohydrate nor fat, so its calories come out of no macro: leave them in and the carb target keeps its old figure while quietly becoming unreachable. <b>Log the drink as an entry as normal</b>; this reserves the room, it does not record it.');
  }
  const pctTxt = (x) => Math.round(x * 100) + '%';
  /* the note under the readout: which maintenance is used and why; every figure from T.maint (escaped) */
  function maintText(T) {
    const M = T.maint, p = normProfile(profileFile());
    if (!M.adapt) {
      return { main: 'Maintenance is the formula\'s ' + fmtK(M.formula) + ' (Mifflin-St Jeor × ' + p.act.toFixed(2) + '). Measured maintenance is off in the profile above.' };
    }
    if (!M.ready) {
      const nd = M.need;
      const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
      // the rule in words, from the constants
      const wks = MAINT_MIN_DAYS % 7 ? MAINT_MIN_DAYS + ' days' : MAINT_MIN_DAYS / 7 + ' weeks';
      const share = Number.isInteger(MAINT_FOOD_SHARE * 4) ? MAINT_FOOD_SHARE * 4 + ' days in 4' : pctTxt(MAINT_FOOD_SHARE) + ' of days';
      const wr = MAINT_WEIGHINS / MAINT_MIN_DAYS;
      const wtxt = wr >= 0.4 && wr <= 0.6 ? 'a weigh-in on about half the days' : MAINT_WEIGHINS + ' weigh-ins in ' + MAINT_MIN_DAYS + ' days';
      let s = 'Maintenance is the formula\'s ' + fmtK(M.formula) + ' until there\'s enough of your own data. It needs at least ' + wks +
        ' of it: food fully logged on ' + share + ', and ' + wtxt + ', including ' + MAINT_END_WEIGHINS + ' in the first and the last week. ';
      // the counts run to last Sunday; with a full window the needs are final, before that only the rule is
      if (M.days >= MAINT_WINDOW) {
        s += 'In the ' + M.days + ' days to last Sunday: ' + plural(M.foodDays, 'complete food day', 'complete food days') + ' (' + nd.foodDays + ' needed) and ' +
          plural(M.weighIns, 'weigh-in', 'weigh-ins') + ' (' + nd.weighIns + ' needed), ' + M.firstWeek + ' in the first week and ' + M.lastWeek + ' in the last.';
      } else {
        s += 'So far, up to last Sunday: ' + plural(M.foodDays, 'complete food day', 'complete food days') + ' and ' + plural(M.weighIns, 'weigh-in', 'weigh-ins') +
          ' over ' + plural(M.days, 'day', 'days') + (M.days >= MAINT_MIN_DAYS ? ' (' + M.firstWeek + ' in the first week, ' + M.lastWeek + ' in the last)' : '') + '.';
      }
      s += ' It updates each Monday. Log food on most days and weigh in each morning.';
      if (M.used !== M.formula) s += ' This week it is still ' + fmtK(M.used) + ', moving back to the formula by at most ' + MAINT_STEP + ' kcal a week.';
      if (T.atBmr) s += ' Base held at your BMR (' + fmtK(T.bmr) + ') while it does.';
      return { main: s };
    }
    const r = M.rateKgWk;
    const wt = Math.abs(r) < 0.005 ? 'weight steady' : 'weight ' + (r < 0 ? 'down ' : 'up ') + Math.abs(r).toFixed(2) + ' kg a week';
    let s = 'Maintenance ' + fmtK(M.used) + ': measured ' + fmtK(round10(M.measured)) + (M.range != null ? ' ± ' + fmtK(M.range) : '') +
      ' from your log (' + M.foodDays + ' complete food days averaging ' + fmtK(M.intake) + ' kcal; ' + wt + ' over ' + M.spanDays + ' days, ' +
      M.weighIns + ' weigh-ins), ' + Math.round(M.blend * 100) + '% measured, ' + (100 - Math.round(M.blend * 100)) + '% formula (' + fmtK(M.formula) + '). It updates each Monday.';
    if (M.stepped) s += ' Moved the most it can in a week (' + MAINT_STEP + ' kcal).';
    if (M.bounded) s += ' Held between ' + pctTxt(MAINT_LO) + ' and ' + pctTxt(MAINT_HI) + ' of the formula.';
    if (M.guard) s += ' The scale may be under-reading fat loss (waist holding or shrinking while weight is flat), so maintenance isn\'t lowered this week.';
    if (T.atBmr) s += ' Base held at your BMR (' + fmtK(T.bmr) + '): a target set from your logged maintenance never goes below it.';
    return { main: s, sub: 'In a recomp the scale understates fat loss, so this figure can read low. If your waist is shrinking while weight holds steady, trust the waist.' };
  }
  function renderMaint(T) {
    const m = maintText(T);
    setH($('fd-maint'), '<p class="fd-note">' + esc(m.main) + '</p>' + (m.sub ? '<p class="fd-src">' + esc(m.sub) + '</p>' : ''));
    // the foot follows the switch: with formula only, it doesn't say maintenance is measured
    $('fd-foot').textContent = (T.maint.adapt
      ? 'Maintenance is measured from your logged food and weight trend once there\'s enough (at least ' + MAINT_MIN_DAYS + ' days), and is Mifflin-St Jeor BMR × activity until then; the target is maintenance adjusted for goal.'
      : 'Mifflin-St Jeor BMR × activity, adjusted for goal (measured maintenance is off).') +
      ' Protein and fat set per kg bodyweight; carbs take the remainder. Calories over or under on earlier days of the week (Monday to Sunday) move the rest of the week\'s targets, at most ' + CARRY_MAX + ' kcal a day. Estimates, not medical advice.';
  }
  function renderRecent() {
    const items = itemsOf('foods/recent.json').slice(0, 6);
    $('fd-recentw').hidden = !items.length;
    setH($('fd-recent'), items.map((r, i) => '<button type="button" class="fd-chip" data-i="' + i + '">' + esc(r.name) + '</button>').join(''));
  }

  /* ---- search & add ---- */
  /* kitchens only the user's own foods have, in order of first appearance */
  function ownCuisines() {
    const out = [];
    customFoods().forEach((f) => { if (f.cui && !CUISINES.includes(f.cui) && !out.includes(f.cui)) out.push(f.cui); });
    return out;
  }
  /* sync: called because the food files changed, not by a tap, so the rows and the page stay where they're scrolled */
  function renderCuisines(sync) {
    const box = $('fd-cuis');
    const own = ownCuisines();
    if (cuisine && !own.includes(cuisine) && !CUISINES.includes(cuisine)) { cuisine = null; group = null; } // its last food is gone
    const chip = (c) => '<button type="button" class="fd-chip" data-c="' + esc(c) + '" aria-pressed="' + (c === cuisine) + '">' + esc(c) + '</button>';
    const sep = '<span class="fd-sep"></span>';
    setH(box, (own.length ? own.map(chip).join('') + sep : '') + CUISINES.map((c) => chip(c) + (GROUP_BREAK.includes(c) ? sep : '')).join(''));
    const on = box.querySelector('.fd-chip[aria-pressed="true"]');
    if (on && !sync) { try { on.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) {} }
    renderGroups(sync);
  }
  /* the chosen cuisine's groups (Chains: brands), the user's own foods first, in order of first appearance */
  function groupsOf(c) {
    const out = [];
    if (c) allFoods().forEach((f) => { if (f.cui === c && f.grp && !out.includes(f.grp)) out.push(f.grp); });
    return out;
  }
  function renderGroups(sync) {
    const box = $('fd-grps');
    const gs = groupsOf(cuisine);
    if (group != null && !gs.includes(group)) group = null;
    box.hidden = !gs.length;
    box.setAttribute('aria-label', gs.length ? 'Groups in ' + cuisine : 'Groups');
    setH(box, gs.length ? '<button type="button" class="fd-chip" data-g="" aria-pressed="' + (group == null) + '">All</button>' +
      gs.map((g) => '<button type="button" class="fd-chip" data-g="' + esc(g) + '" aria-pressed="' + (g === group) + '">' + esc(g) + '</button>').join('') : '');
    if (sync) return;
    const on = box.querySelector('.fd-chip[aria-pressed="true"]');
    if (on && group != null) { try { on.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) {} }
    else box.scrollLeft = 0;
  }
  /* the unit of an "ea" row's serving weight. The food table doesn't record it, so this guesses: ml for the Drinks,
     Coffee & tea and Juice bar kitchens, a Drinks group, or "375 ml" in the name; never for a 3-in-1 mix, a name
     giving grams ("(20 g)"), or a serving (the part after the last comma, "1 sachet") that is a sachet or powder:
     "Kopi (… 1 sachet creamer), 1 cup" is still a cup; nor for bowls, frozen yoghurt or a spoonful. Grams otherwise. Chain drinks (Starbucks, Coffee Bean…) stay
     in grams for now: the proper fix is recording the serving unit in tools/build_foods.py, a later change. */
  const DRINK_CUI = ['Drinks', 'Coffee & tea', 'Juice bar'];
  // also not drinks, though in those kitchens: bowls, frozen yoghurt, a teaspoon of sugar
  const NOT_ML_NAME = /3 dalam 1|3-in-1|\d\s*g\b|\bbowl\b|frozen yoghurt/i, NOT_ML_SERVE = /sachet|powder|teaspoon|tablespoon|\btsp\b|\btbsp\b/i;
  const serveUnit = (f) => {
    if (f.unit === 'ml') return 'ml';
    if (NOT_ML_NAME.test(f.name) || NOT_ML_SERVE.test(f.name.split(',').pop())) return 'g';
    return DRINK_CUI.includes(f.cui) || f.grp === 'Drinks' || /\d\s*ml\b/i.test(f.name) ? 'ml' : 'g';
  };
  function basisLabel(f) {
    return f.unit === 'ea' ? (f.g ? 'per serve (' + f.g + ' ' + serveUnit(f) + ')' : 'per serve') : 'per ' + f.basis + ' ' + f.unit;
  }
  /* every query word must be in name + cuisine + group; rank: name starts with the whole query, then a name word
     starts with the first query word, then the rest; list order inside each rank */
  function search(list, q) {
    const qj = normJoin(q);
    const need = qj.split(' ').filter(Boolean);
    const first = need[0] || '';
    const hits = [];
    list.forEach((f, i) => {
      const k = keyOf(f);
      if (!need.every((w) => k.hay.includes(w))) return;
      const rank = k.name.startsWith(qj) ? 0 : k.words.some((w) => w.startsWith(first)) ? 1 : 2;
      hits.push({ f: f, i: i, rank: rank });
    });
    return hits.sort((a, b) => a.rank - b.rank || a.i - b.i).map((h) => h.f);
  }
  function renderResults(q) {
    const el = $('fd-results');
    $('fd-catnote').innerHTML = cuisine === 'Chains'
      ? '<p class="fd-note">Each chain\'s own published figures where it publishes them. Tap an item to see its source. Recipes and portions change, so the label in the store wins.</p>'
      : '';
    q = String(q || '').trim();
    if (!normJoin(q) && !cuisine) { setH(el, ''); el.hidden = true; return; }
    el.hidden = false;
    let hits = allFoods();
    if (cuisine) hits = hits.filter((f) => f.cui === cuisine);
    if (cuisine && group != null) hits = hits.filter((f) => f.grp === group);
    let more = '';
    if (normJoin(q)) hits = search(hits, q).slice(0, SEARCH_MAX);
    else if (group == null && hits.length > BROWSE_MAX) {
      more = '<p class="fd-more" role="status">Showing ' + BROWSE_MAX + ' of ' + hits.length + '. Pick a chip or search.</p>';
      hits = hits.slice(0, BROWSE_MAX);
    }
    if (!hits.length) { setH(el, '<p class="fd-none">No match: use "Enter manually".</p>'); return; }
    const label = (f) => {
      if (!cuisine) return f.cui ? f.cui + (f.grp ? ' · ' + f.grp : '') : 'My foods';
      return group == null ? f.grp || '' : '';
    };
    setH(el, more + hits.map((f) => {
      const lab = label(f);
      return '<button type="button" data-id="' + esc(f.id) + '"><span class="fd-grow"><span class="fd-rn">' + esc(f.name) + '</span>' +
        (lab ? '<span class="fd-cui">' + esc(lab) + '</span>' : '') + '</span><span class="fd-k">' + r0(num(f.kcal)) + ' kcal<br>' + esc(basisLabel(f)) + '</span></button>';
    }).join(''));
  }
  const isLib = (f) => String(f.id).startsWith('L');
  const noSugar = (f) => isLib(f) && f.s == null; // a library row whose source publishes no sugar
  const httpsUrl = (u) => typeof u === 'string' && u.startsWith('https://') ? u : null;
  const stop = (t) => { t = String(t).trim(); return /[.!?]$/.test(t) ? t : t + '.'; }; // a note ends with a full stop
  /* the small line under the preview: where the figures come from */
  function sourceLine(f) {
    const parts = [];
    if (!isLib(f)) parts.push('Your own figures (My foods).');
    else if (!f.src) parts.push('Old Macro Ledger figure: source not recorded, treat as an estimate.');
    else {
      const s = Array.isArray(FOOD_SRC[f.src]) ? FOOD_SRC[f.src] : null;
      if (!s) parts.push('Source not recorded.');
      else {
        const url = httpsUrl(s[1]);
        const lab = url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(s[0]) + '</a>' : esc(s[0]);
        const meta = [s[2], s[4] ? 'read ' + s[4] : null].filter((x) => x != null && x !== '').map(esc).join(', ');
        parts.push('Source: ' + lab + (meta ? ' (' + meta + ')' : '') + '.');
      }
      if (f.est) parts.push(f.how ? 'Estimate: ' + esc(stop(f.how)) : 'Estimate.');
    }
    if (f.how && (!f.est || !f.src)) parts.push((f.est ? 'Estimate: ' : 'Note: ') + esc(stop(f.how)));
    if (noSugar(f)) parts.push('No sugar figure.');
    return parts.join(' ');
  }
  function pick(id) {
    picked = allFoods().find((f) => String(f.id) === id) || null;
    const box = $('fd-picked');
    if (!picked) { box.hidden = true; return; }
    const f = picked, basis = num(f.basis) || 1;
    const ea = f.unit === 'ea', serve = num(f.g) > 0 ? num(f.g) : 0, su = serveUnit(f);
    const start = !ea && serve ? serve : basis;
    box.hidden = false;
    box.innerHTML = '<div class="fd-ph"><b>' + esc(f.name) + '</b><button type="button" class="fd-btn ghost" id="fd-pcancel">Cancel</button></div>' +
      '<label class="f">Amount (' + (ea ? 'servings' : esc(f.unit)) + ')<input id="fd-pqty" type="number" inputmode="decimal" step="any" min="0" value="' + esc(start) + '"></label>' +
      '<div class="fd-pg"><span>' + (ea && serve ? 'One serving is about <b>' + esc(serve) + ' ' + su + '</b>' : !ea && serve ? 'A normal serve is about <b>' + esc(serve) + ' ' + esc(f.unit) + '</b>' : '') + '</span><span id="fd-pgrams"></span></div>' +
      '<div class="fd-prev" id="fd-pprev"></div>' +
      '<p class="fd-src">' + sourceLine(f) + '</p>' +
      '<button type="button" class="done fd-add" id="fd-padd">Add to log</button>';
    const qty = $('fd-pqty');
    const upd = () => {
      const n = parseFloat(qty.value) || 0, k = n / basis;
      $('fd-pprev').innerHTML = [['kcal', r0(num(f.kcal) * k)], ['P', r1(num(f.p) * k)], ['C', r1(num(f.c) * k)], ['F', r1(num(f.f) * k)], ['sugar', noSugar(f) ? '–' : r1(num(f.s) * k)]]
        .map((x) => '<div><b>' + x[1] + '</b><span>' + x[0] + '</span></div>').join('');
      $('fd-pgrams').innerHTML = ea && serve ? '<b>' + r0(n * serve) + ' ' + su + '</b> total' : '';
    };
    qty.addEventListener('input', upd);
    upd();
    try { qty.focus({ preventScroll: true }); qty.select(); } catch (e) {}
    try { box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {}
    $('fd-pcancel').addEventListener('click', () => { picked = null; box.hidden = true; });
    $('fd-padd').addEventListener('click', () => {
      const n = parseFloat(qty.value) || 0;
      if (n <= 0) { qty.focus(); return; }
      const k = n / basis;
      addEntry({
        name: f.name,
        qty: ea ? r1(n) + ' × serving' + (serve ? ' · ' + r0(n * serve) + ' ' + su : '') : r1(n) + ' ' + f.unit,
        kcal: num(f.kcal) * k, p: num(f.p) * k, c: num(f.c) * k, f: num(f.f) * k, s: num(f.s) * k, // no sugar figure → 0
      });
      P.toast('Added ' + f.name + '.');
      box.hidden = true; picked = null;
      $('fd-search').value = ''; renderResults('');
    });
  }
  function switchPane(lib) {
    $('fd-tablib').setAttribute('aria-selected', String(lib));
    $('fd-tabman').setAttribute('aria-selected', String(!lib));
    $('fd-panelib').hidden = !lib;
    $('fd-paneman').hidden = lib;
  }
  function addManual() {
    const v = (id) => $(id).value;
    const name = v('fd-cname').trim() || 'Manual entry';
    const p = +v('fd-cp') || 0, c = +v('fd-cc') || 0, f = +v('fd-cf') || 0;
    const s = Math.min(+v('fd-cs') || 0, c);
    const kcal = v('fd-ckcal') === '' ? (p * 4 + c * 4 + f * 9) : (+v('fd-ckcal') || 0);
    const msg = $('fd-cmsg');
    if (!kcal && !p && !c && !f) { msg.textContent = 'Enter calories or at least one macro.'; return; }
    msg.textContent = '';
    if ($('fd-csave').checked) {
      putFile('foods/custom.json', (fl) => { fl.items.unshift({ id: 'C' + Date.now(), name: name, unit: 'ea', basis: 1, kcal: kcal, p: p, c: c, f: f, s: s }); }, 'food custom');
    }
    addEntry({ name: name, qty: null, kcal: kcal, p: p, c: c, f: f, s: s });
    P.toast('Added ' + name + '.');
    ['fd-cname', 'fd-ckcal', 'fd-cp', 'fd-cc', 'fd-cf', 'fd-cs'].forEach((id) => { $(id).value = ''; });
    $('fd-csave').checked = false;
    switchPane(true);
  }

  function setDayType(kind) {
    const k = day;
    putDay(k, (d) => {
      if (kind === 'drinking') { if (d.drinking === true) return false; d.drinking = true; }
      else { if (!('drinking' in d)) return false; delete d.drinking; } // dry is the absence of a mark
    }, (kind === 'drinking' ? 'drinking ' : 'dry ') + k);
    render();
  }
  function goDay(k) {
    const today = P.dayKey();
    day = k > today ? today : k;
    P.go(day === today ? '#/food' : '#/food/' + day, { replace: true });
    render();
  }

  /* ---- profile ---- */
  const FIELDS = { 'fd-pw': 'weight', 'fd-ph': 'height', 'fd-pa': 'age', 'fd-psex': 'sex', 'fd-pact': 'act', 'fd-padapt': 'adapt', 'fd-pgoal': 'goal', 'fd-pprot': 'prot', 'fd-pfat': 'fat', 'fd-pdk': 'drinkKcal', 'fd-pdf': 'drinkFat' };
  /* sane ranges: a slip of the thumb (7582 kg) is refused and the field goes back to what was saved */
  const RANGE = { weight: [25, 400, 'Weight: 25–400 kg.'], height: [100, 250, 'Height: 100–250 cm.'], age: [10, 110, 'Age: 10–110.'], act: [1, 2.5, 'Activity: 1.0–2.5.'],
    goal: [-50, 50, 'Goal: −50 to +50%.'], prot: [0, 5, 'Protein: 0–5 g/kg.'], fat: [0, 3, 'Fat: 0–3 g/kg.'], drinkKcal: [0, 3000, 'Drink allowance: 0–3000 kcal.'], drinkFat: [0, 3, 'Fat on drinking days: 0–3 g/kg.'], adapt: [0, 1, 'Maintenance: measured or formula.'] };
  function ensureOption(sel, val, label) {
    if (![...sel.options].some((o) => o.value === val)) { const o = document.createElement('option'); o.value = val; o.textContent = label; sel.appendChild(o); }
    sel.value = val;
  }
  function syncProfileInputs(force) {
    const p = normProfile(profileFile());
    Object.keys(FIELDS).forEach((id) => {
      const el = $(id); if (!el || (!force && document.activeElement === el)) return;
      const key = FIELDS[id];
      if (key === 'act') ensureOption(el, p.act.toFixed(2), p.act.toFixed(2) + ' (your own)');
      else if (key === 'goal') ensureOption(el, String(p.goal), (p.goal > 0 ? '+' : '') + p.goal + '%');
      else if (key === 'adapt') el.value = p.adapt === 0 ? '0' : '1'; // anything but 0 means measured
      else el.value = String(p[key]);
    });
  }
  function onProfileChange(id) {
    const el = $(id), key = FIELDS[id];
    const cur = profileFile();
    const np = Object.assign({}, cur || {}, normProfile(cur));
    if (key === 'sex') np.sex = el.value === 'female' ? 'female' : 'male';
    else {
      const v = parseFloat(String(el.value).replace(',', '.'));
      const rg = RANGE[key];
      if (!isFinite(v) || (rg && (v < rg[0] || v > rg[1]))) { $('fd-pmsg').textContent = rg ? rg[2] + ' Not saved.' : 'Not a number. Not saved.'; syncProfileInputs(true); return; }
      $('fd-pmsg').textContent = '';
      np[key] = key === 'adapt' ? (v === 0 ? 0 : 1) : v; // Macro Ledger used parseFloat(v)||old, which made "Maintain" (0) impossible to pick
    }
    np.configured = true;
    let pr;
    try { pr = P.store.put('profile.json', np, 'profile'); } catch (e) { saveFailed(e); return; }
    bump(); // the mirror changed now; the store's own event comes after the phone has it
    pr.catch(saveFailed);
    render();
  }

  /* ---------------- Bring in Macro Ledger ---------------- */
  let mlData = null;
  let importing = false;
  function mlLocal() { try { return localStorage.getItem('macroLedger.v1'); } catch (e) { return null; } }
  function parseBackup(raw) {
    let o;
    try { o = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { throw new Error('That isn\'t a Macro Ledger backup: it doesn\'t read as JSON. Use "Copy backup" and paste all of it.'); }
    if (!isObj(o) || !('profile' in o)) throw new Error('That isn\'t a Macro Ledger backup: it has no profile. Use "Copy backup" and paste all of it.');
    const log = isObj(o.log) ? o.log : {};
    const days = {};
    let entries = 0;
    Object.keys(log).filter((k) => KEY_RE.test(k) && Array.isArray(log[k])).sort().forEach((k) => {
      const list = log[k].filter(isObj).map((e, i) => {
        const en = { id: 'ml-' + k + '-' + i, name: String(e.name == null ? 'Manual entry' : e.name).slice(0, 120), qty: e.qty == null || e.qty === '' ? null : String(e.qty),
          kcal: num(e.kcal), p: num(e.p), c: num(e.c), f: num(e.f), s: num(e.s), at: keyToDate(k).getTime() + 12 * 3600000 };
        return en;
      });
      if (list.length) { days[k] = list; entries += list.length; }
    });
    const custom = (Array.isArray(o.custom) ? o.custom : []).filter((c) => isObj(c) && String(c.name || '').trim()).map((c) => ({
      id: String(c.id || ('C' + Date.now())), name: String(c.name).trim().slice(0, 120), unit: c.unit === 'g' || c.unit === 'ml' ? c.unit : 'ea',
      basis: num(c.basis) || 1, kcal: num(c.kcal), p: num(c.p), c: num(c.c), f: num(c.f), s: num(c.s),
    }));
    const dt = isObj(o.dayType) ? o.dayType : {};
    const drink = Object.keys(dt).filter((k) => KEY_RE.test(k) && dt[k] === 'drinking').sort();
    return { profile: isObj(o.profile) ? o.profile : null, configured: !!(isObj(o.profile) && o.profile.configured), days: days, entries: entries, custom: custom, drink: drink };
  }
  function showPreview(B) {
    mlData = B;
    const box = $('fd-mlprev');
    const hasProf = !!profileFile();
    const p = normProfile(B.profile);
    const dayKeys = Object.keys(B.days);
    const skip = dayKeys.filter((k) => entriesOf(k).length > 0).length;
    const have = new Set(itemsOf('foods/custom.json').map((c) => String(c.name || '').trim().toLowerCase()));
    const newCustom = B.custom.filter((c) => !have.has(c.name.toLowerCase())).length;
    const span = dayKeys.length ? dayKeys[0] + ' to ' + dayKeys[dayKeys.length - 1] : '';
    const goalTxt = p.goal < 0 ? (Math.abs(p.goal) + '% deficit') : p.goal > 0 ? ('+' + p.goal + '% surplus') : 'maintenance';
    box.innerHTML = '<h4>What the backup holds</h4>' +
      '<dl class="fd-ml">' +
      '<div><dt>Profile</dt><dd>' + (B.profile ? esc(p.sex) + ', ' + esc(p.age) + ' yrs, ' + esc(p.height) + ' cm, ' + esc(p.weight) + ' kg · activity ×' + esc(p.act) + ' · ' + esc(goalTxt) + ' · protein ' + esc(p.prot) + ' g/kg, fat ' + esc(p.fat) + ' g/kg · drinking days ' + esc(p.drinkKcal) + ' kcal held back, fat ' + esc(p.drinkFat) + ' g/kg' + (B.configured ? '' : ' <b>(Macro Ledger\'s placeholders: never set)</b>') : 'none') + '</dd></div>' +
      '<div><dt>Food log</dt><dd>' + dayKeys.length + ' days, ' + B.entries + ' entries' + (span ? ' (' + span + ')' : '') + (skip ? ' · <b>' + skip + (skip === 1 ? ' of those days already has' : ' of those days already have') + ' food in the app and will be skipped</b>' : '') + '</dd></div>' +
      '<div><dt>Custom foods</dt><dd>' + B.custom.length + (B.custom.length ? ' (' + newCustom + ' new, ' + (B.custom.length - newCustom) + ' already here by name)' : '') + '</dd></div>' +
      '<div><dt>Drinking days</dt><dd>' + B.drink.length + '</dd></div>' +
      '</dl>' +
      '<fieldset class="fd-ticks"><legend>Bring in</legend>' +
      '<label><input type="checkbox" id="fd-mlp"' + (B.profile ? '' : ' disabled') + (B.profile && !hasProf ? ' checked' : '') + '> Profile' + (hasProf ? ' <small>(replaces the one in the app)</small>' : '') + '</label>' +
      '<label><input type="checkbox" id="fd-mlf"' + (dayKeys.length ? ' checked' : ' disabled') + '> Food log</label>' +
      '<label><input type="checkbox" id="fd-mlc"' + (B.custom.length ? ' checked' : ' disabled') + '> Custom foods</label>' +
      '<label><input type="checkbox" id="fd-mld"' + (B.drink.length ? ' checked' : ' disabled') + '> Drinking marks</label>' +
      '</fieldset>' +
      '<div class="set-btns"><button type="button" class="done" id="fd-mlgo">Import</button><button type="button" class="nb" id="fd-mlx">Cancel</button></div>' +
      '<p class="fd-mlstat" id="fd-mlstat" role="status"></p>';
    box.hidden = false;
    $('fd-mlgo').addEventListener('click', runImport);
    $('fd-mlx').addEventListener('click', () => { if (importing) return; mlData = null; box.hidden = true; box.innerHTML = ''; });
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function runImport() {
    if (importing || !mlData) return;
    const B = mlData;
    const opt = { profile: $('fd-mlp').checked, food: $('fd-mlf').checked, custom: $('fd-mlc').checked, drink: $('fd-mld').checked };
    if (!opt.profile && !opt.food && !opt.custom && !opt.drink) { $('fd-mlstat').textContent = 'Tick at least one box.'; return; }
    importing = true;
    ['fd-mlgo', 'fd-mlx', 'fd-mlp', 'fd-mlf', 'fd-mlc', 'fd-mld', 'fd-mlread', 'fd-mlphone'].forEach((id) => { const el = $(id); if (el) el.disabled = true; });
    const stat = (t) => { const el = $('fd-mlstat'); if (el) el.textContent = t; };
    const res = { days: 0, entries: 0, skipped: 0, drink: 0, custom: 0, profile: false, failed: 0 };
    let last = 0;
    const gap = async () => { const w = last + GAP_MS - Date.now(); if (last && w > 0) await wait(w); };
    const done = async (pr) => { last = Date.now(); const ok = await pr; if (!ok) res.failed++; return ok; };
    try {
      await P.store.ready;
      if (opt.profile && B.profile) {
        stat('Importing the profile…');
        const cur = profileFile();
        const np = Object.assign({}, cur || {}, normProfile(B.profile), { configured: true });
        // Macro Ledger has no maintenance switch: keep the one already chosen here
        if (!(isObj(B.profile) && 'adapt' in B.profile) && cur && 'adapt' in cur) np.adapt = normProfile(cur).adapt;
        let pr;
        try { pr = P.store.put('profile.json', np, 'profile (from Macro Ledger)').then(() => true, saveFailed); } catch (e) { pr = Promise.resolve(saveFailed(e)); }
        bump();
        res.profile = await done(pr);
      }
      if (opt.custom && B.custom.length) {
        const have = new Set(itemsOf('foods/custom.json').map((c) => String(c.name || '').trim().toLowerCase()));
        const ids = new Set(itemsOf('foods/custom.json').map((c) => String(c.id)));
        const add = B.custom.filter((c) => !have.has(c.name.toLowerCase()));
        if (add.length) {
          await gap();
          stat('Importing custom foods…');
          add.forEach((c, i) => { if (ids.has(c.id)) c.id = 'C' + Date.now() + '-' + i; ids.add(c.id); });
          const ok = await done(putFile('foods/custom.json', (f) => { f.items = f.items.concat(add); }, 'food custom (from Macro Ledger)'));
          if (ok) res.custom = add.length;
        }
      }
      const drinkSet = new Set(opt.drink ? B.drink : []);
      const keys = [...new Set((opt.food ? Object.keys(B.days) : []).concat(opt.drink ? B.drink : []))].sort();
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        stat('Importing ' + (i + 1) + ' of ' + keys.length + ' days. Keep the app open until it finishes; it\'s safe to leave it on this screen.');
        const d = dayFile(k) || {};
        let ch = false, n = 0;
        if (opt.food && B.days[k]) {
          if (Array.isArray(d.food) && d.food.filter(isObj).length) res.skipped++;
          else { d.food = B.days[k].map((e) => Object.assign({}, e)); n = d.food.length; ch = true; }
        }
        let dm = false;
        if (drinkSet.has(k) && d.drinking !== true) { d.drinking = true; ch = true; dm = true; res.drink++; }
        if (!ch) continue;
        await gap();
        let pr;
        try { pr = P.store.put(P.dayPath(k), d, (n ? 'food ' : 'drinking ') + k + (n && dm ? ', drinking' : '') + ' (from Macro Ledger)').then(() => true, saveFailed); } catch (e) { pr = Promise.resolve(saveFailed(e)); }
        bump();
        const ok = await done(pr);
        if (ok && n) { res.days++; res.entries += n; }
        if (!ok) break; // the phone refused a write: stop, a re-run picks up from here
      }
      const parts = [];
      if (res.profile) parts.push('profile');
      parts.push(res.days + ' days (' + res.entries + ' entries)');
      if (res.skipped) parts.push(res.skipped + (res.skipped === 1 ? ' day' : ' days') + ' skipped because ' + (res.skipped === 1 ? 'it' : 'they') + ' already had food in the app');
      if (opt.drink) parts.push(res.drink + ' drinking marks');
      if (opt.custom) parts.push(res.custom + ' custom foods');
      stat((res.failed ? 'Stopped: this phone refused a write. Run it again; days already in are skipped. So far: ' : 'Done. Imported ') + parts.join(', ') + '. It syncs to your data repo in the background; the header shows its progress.');
    } catch (e) {
      console.error('[food] import failed', e);
      stat('The import stopped. Run it again; days already in are skipped.');
    } finally {
      importing = false;
      ['fd-mlread', 'fd-mlphone', 'fd-mlx'].forEach((id) => { const el = $(id); if (el) el.disabled = false; });
      const go = $('fd-mlgo'); if (go) go.hidden = true;
      render();
      syncProfileInputs(true);
    }
  }
  function readBackup(raw) {
    const msg = $('fd-mlmsg');
    msg.textContent = '';
    try { showPreview(parseBackup(raw)); } catch (e) { msg.textContent = e.message; $('fd-mlprev').hidden = true; }
  }

  /* ---------------- mount ---------------- */
  function opt(v, t) { return '<option value="' + v + '">' + t + '</option>'; }
  function mount(el) {
    root = el;
    el.innerHTML =
      '<div class="band top fd-top"><div class="in fd-in">' +
      '<div class="fd-date"><button type="button" class="fd-nav" id="fd-prev" aria-label="Previous day">‹</button><p class="fd-dl" id="fd-dl" aria-live="polite"></p><button type="button" class="fd-nav" id="fd-next" aria-label="Next day">›</button></div>' +
      '<div class="fd-dt" role="group" aria-label="Day type"><button type="button" id="fd-dry" aria-pressed="true">Dry</button><button type="button" id="fd-drink" aria-pressed="false">Drinking</button><span id="fd-dtnote"></span></div>' +
      '<section class="fd-head" id="fd-head" data-state="under" aria-live="polite"><p class="fd-hl" id="fd-hl">Calories remaining</p><p class="fd-big" id="fd-hb">0</p><p class="fd-hc" id="fd-hc"></p><p class="fd-hadj" id="fd-hadj"></p></section>' +
      '<p class="fd-pline" id="fd-pline"></p>' +
      '</div></div>' +
      '<div class="band fd-body"><div class="in fd-in">' +
      '<section class="fd-card fd-start" id="fd-start" hidden><h3>Start here</h3><p>Every target on this tab is a placeholder (75 kg, 175 cm, 30 years) until you enter your own weight, height, age and goal. They\'re saved to your private data repo with the rest of your log.</p><button type="button" class="done" id="fd-setupbtn">Set my stats</button></section>' +
      '<section class="fd-gauges" id="fd-gauges" aria-label="Today against targets"></section>' +
      '<section class="fd-card"><h3>Log food</h3>' +
      '<div class="fd-tabs" role="tablist"><button type="button" role="tab" id="fd-tablib" aria-selected="true">Search foods</button><button type="button" role="tab" id="fd-tabman" aria-selected="false">Enter manually</button></div>' +
      '<div id="fd-panelib" class="fd-pane">' +
      '<input type="search" id="fd-search" class="fd-in-search" placeholder="Search pho, katsu, dumplings, oats…" autocomplete="off" aria-label="Search foods">' +
      '<div id="fd-recentw" hidden><p class="fd-lab">Recent</p><div class="fd-chips" id="fd-recent"></div></div>' +
      '<div><p class="fd-lab">Browse: kitchens · takeaway &amp; drinks · ingredients</p><div class="fd-chips fd-scroller" id="fd-cuis"></div><div class="fd-chips fd-scroller fd-grps" id="fd-grps" role="group" hidden></div></div>' +
      '<div id="fd-catnote"></div><div class="fd-results" id="fd-results" hidden></div><div class="fd-picked" id="fd-picked" hidden></div>' +
      '</div>' +
      '<div id="fd-paneman" class="fd-pane" hidden>' +
      '<label class="f">What was it<input id="fd-cname" maxlength="120" placeholder="e.g. Thai green curry, takeaway"></label>' +
      '<div class="fd-grid5">' +
      '<label class="f">Kcal<input id="fd-ckcal" type="number" inputmode="numeric" min="0"></label>' +
      '<label class="f">Protein<input id="fd-cp" type="number" inputmode="decimal" min="0"></label>' +
      '<label class="f">Carbs<input id="fd-cc" type="number" inputmode="decimal" min="0"></label>' +
      '<label class="f">Fat<input id="fd-cf" type="number" inputmode="decimal" min="0"></label>' +
      '<label class="f">Sugar<input id="fd-cs" type="number" inputmode="decimal" min="0"></label>' +
      '</div>' +
      '<label class="fd-check"><input type="checkbox" id="fd-csave"> Save to my foods for next time</label>' +
      '<button type="button" class="done fd-add" id="fd-cadd">Add to log</button><p class="fd-cmsg" id="fd-cmsg" role="status"></p>' +
      '<p class="fd-note">Leave kcal blank and it fills itself in from the macros (4/4/9).</p>' +
      '</div></section>' +
      '<section class="fd-card"><div class="fd-hrow"><h3 id="fd-logh">Today\'s log</h3><span class="fd-lab" id="fd-count"></span></div>' +
      '<div id="fd-log"></div><div class="fd-totals" id="fd-totals"></div><p class="fd-note warn" id="fd-un" hidden></p></section>' +
      '<section class="fd-card"><div class="fd-hrow"><h3>Last 7 days</h3><span class="fd-lab">Line = target</span></div><div class="fd-week" id="fd-week"></div><p class="fd-note" id="fd-wnote" hidden></p></section>' +
      '<details class="fd-det" id="fd-setup"><summary>Body, activity &amp; targets</summary><div class="fd-dbody">' +
      '<div class="fd-grid2">' +
      '<label class="f">Weight (kg)<input id="fd-pw" type="number" inputmode="decimal" step="0.1"></label>' +
      '<label class="f">Height (cm)<input id="fd-ph" type="number" inputmode="numeric"></label>' +
      '<label class="f">Age<input id="fd-pa" type="number" inputmode="numeric"></label>' +
      '<label class="f">Sex<select id="fd-psex">' + opt('male', 'Male') + opt('female', 'Female') + '</select></label>' +
      '</div>' +
      '<label class="f">Weekly activity<select id="fd-pact">' + opt('1.30', 'Desk job, little walking, 0–2 sessions') + opt('1.40', 'Desk job + 3–4 hard sessions') + opt('1.50', 'Active job, or 5–6 sessions') + opt('1.65', 'Physical job + daily training') + '</select></label>' +
      '<label class="f">Maintenance<select id="fd-padapt">' + opt('1', 'Measured from my log (once there\'s enough)') + opt('0', 'Formula only') + '</select></label>' +
      '<label class="f">Goal<select id="fd-pgoal">' + opt('-25', 'Aggressive fat loss (−25%)') + opt('-20', 'Fat loss (−20%)') + opt('-10', 'Slow fat loss (−10%)') + opt('0', 'Maintain') + opt('10', 'Lean gain (+10%)') + '</select></label>' +
      '<div class="fd-grid2">' +
      '<label class="f">Protein g/kg<input id="fd-pprot" type="number" inputmode="decimal" step="0.1"></label>' +
      '<label class="f">Fat g/kg<input id="fd-pfat" type="number" inputmode="decimal" step="0.1"></label>' +
      '<label class="f">Drink allowance (kcal)<input id="fd-pdk" type="number" inputmode="numeric" step="10"></label>' +
      '<label class="f">Fat g/kg, drinking days<input id="fd-pdf" type="number" inputmode="decimal" step="0.01"></label>' +
      '</div>' +
      '<p class="fd-cmsg" id="fd-pmsg" role="status"></p>' +
      '<p class="fd-note" id="fd-drinknote"></p>' +
      '<div class="fd-readout" id="fd-readout"></div>' +
      '<div class="fd-maint" id="fd-maint"></div>' +
      '<p class="fd-note" id="fd-math"></p>' +
      '<p class="fd-note warn"><b>About the sugar figure.</b> It counts <b>total</b> sugars: the sugar in fruit and milk as well as anything added. The 10%-of-calories cap it is measured against comes from the WHO guideline on <b>added</b> sugars, so fruit and milk push you toward a line they were never meant to count against. Read a day of whole fruit and yoghurt differently from the same number reached through soft drink. Whole foods use published composition data; restaurant dishes are estimated from what carries the sugar in them, because no chain publishes it.</p>' +
      '<div class="fd-ml-box"><h4>Bring in Macro Ledger</h4>' +
      '<p class="sub">Copies your Macro Ledger profile, food log, custom foods and drinking days into this app. Macro Ledger itself is not changed.</p>' +
      '<div class="set-btns" id="fd-mlphonew" hidden><button type="button" class="nb" id="fd-mlphone">Read from this phone</button><span class="fd-lab">Macro Ledger has data in this browser</span></div>' +
      '<label class="f">Or paste a backup (Macro Ledger → Backup &amp; data → Copy backup)<textarea id="fd-mlpaste" rows="3" spellcheck="false" autocomplete="off"></textarea></label>' +
      '<div class="set-btns"><button type="button" class="nb" id="fd-mlread">Read backup</button></div>' +
      '<p class="fd-cmsg" id="fd-mlmsg" role="status"></p>' +
      '<div id="fd-mlprev" class="fd-mlprev" hidden></div>' +
      '</div>' +
      '</div></details>' +
      '<p class="fd-foot" id="fd-foot"></p>' +
      '</div></div>';

    $('fd-prev').addEventListener('click', () => goDay(shiftDay(day, -1)));
    $('fd-next').addEventListener('click', () => { if (day < P.dayKey()) goDay(shiftDay(day, 1)); });
    $('fd-dry').addEventListener('click', () => setDayType('dry'));
    $('fd-drink').addEventListener('click', () => setDayType('drinking'));
    $('fd-search').addEventListener('input', (e) => {
      // typing is the stronger intent: drop the kitchen filter so a search looks across the whole library
      if (e.target.value.trim() && cuisine) { cuisine = null; group = null; renderCuisines(); }
      renderResults(e.target.value);
    });
    $('fd-cuis').addEventListener('click', (e) => {
      const b = e.target.closest('.fd-chip'); if (!b) return;
      cuisine = cuisine === b.dataset.c ? null : b.dataset.c;
      group = null; // a new cuisine starts on "All"
      renderCuisines(); renderResults($('fd-search').value); $('fd-results').scrollTop = 0; // a new list starts at its top
    });
    $('fd-grps').addEventListener('click', (e) => {
      const b = e.target.closest('.fd-chip'); if (!b || !cuisine) return;
      group = b.dataset.g ? b.dataset.g : null;
      renderGroups(); renderResults($('fd-search').value); $('fd-results').scrollTop = 0;
    });
    $('fd-results').addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (b) pick(b.dataset.id); });
    $('fd-recent').addEventListener('click', (e) => {
      const b = e.target.closest('.fd-chip'); if (!b) return;
      const r = itemsOf('foods/recent.json')[+b.dataset.i]; if (!r) return;
      // Macro Ledger dropped s here (macro-ledger.html l.1418); sugar is kept
      addEntry({ name: r.name, qty: r.qty, kcal: r.kcal, p: r.p, c: r.c, f: r.f, s: r.s });
      P.toast('Added ' + r.name + '.');
    });
    $('fd-log').addEventListener('click', (e) => { const b = e.target.closest('.fd-del'); if (b) removeEntry(b.dataset.id, +b.dataset.i); });
    $('fd-tablib').addEventListener('click', () => switchPane(true));
    $('fd-tabman').addEventListener('click', () => switchPane(false));
    $('fd-cadd').addEventListener('click', addManual);
    Object.keys(FIELDS).forEach((id) => $(id).addEventListener('change', () => onProfileChange(id)));
    $('fd-setupbtn').addEventListener('click', () => {
      const d = $('fd-setup'); d.open = true;
      try { d.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) {}
      $('fd-pw').focus({ preventScroll: true });
    });
    $('fd-mlread').addEventListener('click', () => readBackup($('fd-mlpaste').value));
    $('fd-mlphone').addEventListener('click', () => { const raw = mlLocal(); if (raw) readBackup(raw); else $('fd-mlmsg').textContent = 'Macro Ledger has no data in this browser.'; });
    $('fd-mlphonew').hidden = !mlLocal();

    P.store.ready.then(() => { if (!profileFile()) $('fd-setup').open = true; });
    P.store.on('days/', () => render());
    P.store.on('profile.json', () => { render(); syncProfileInputs(); });
    // setH leaves whatever didn't change in place; when the user's own foods do change, the results follow them
    P.store.on('foods/', () => { renderRecent(); renderCuisines(true); renderResults($('fd-search').value); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && P.currentTab() === 'food') render(); });

    renderCuisines();
    renderResults('');
    syncProfileInputs(true);
    switchPane(true);
  }

  P.tab('food', {
    title: 'Food',
    mount: mount,
    show(el, args) {
      const k = args && args.path && args.path[0];
      const today = P.dayKey();
      day = k && KEY_RE.test(k) && !isNaN(keyToDate(k).getTime()) ? (k > today ? today : k) : today;
      if (k && k !== day) P.go(day === today ? '#/food' : '#/food/' + day, { replace: true });
      render();
    },
  });

  /* API for the other tabs */
  P.food = {
    targets: targets,
    totals: totals,
    week: week,
    calc: (profile, drinking, maint, bmrFloor) => calc(normProfile(profile), drinking, maint, bmrFloor), // pure, for tests
    CARRY_MAX: CARRY_MAX,
    KCAL_PER_KG: KCAL_PER_KG,
    MAINT: { WINDOW: MAINT_WINDOW, MIN_DAYS: MAINT_MIN_DAYS, FOOD_SHARE: MAINT_FOOD_SHARE, WEIGHINS: MAINT_WEIGHINS, WEIGHINS_WEEK: MAINT_WEIGHINS_WEEK,
      END_DAYS: MAINT_END_DAYS, END_WEIGHINS: MAINT_END_WEIGHINS, BLEND_DAYS: MAINT_BLEND_DAYS, BLEND_MAX: MAINT_BLEND_MAX, STEP: MAINT_STEP,
      LO: MAINT_LO, HI: MAINT_HI, GUARD_FLAT: GUARD_FLAT, GUARD_WAIST_SPAN: GUARD_WAIST_SPAN, RANGE_SE: RANGE_SE },
    count: LIB.length,
  };
})();
