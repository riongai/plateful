/* P.health: Apple Watch data that the iPhone Shortcut "Plateful health" writes to the data repo
   (recipe: help/watch-shortcut.md; the parser below must match it).

   Each run of the Shortcut adds one read-only file health/YYYY-MM/YYYY-MM-DD-HHmmss.txt (the run's local time):
     plateful-health 1
     sleep|<start ISO>|<end ISO>|<value: Core, Deep, REM, Awake, In Bed, Asleep, "Asleep Core"…>
     hrv|<start ISO>|<value, "42" or "42 ms">
     rhr|<start ISO>|<value, "58" or "58 count/min">
     energy|<day start ISO>|<value>|<unit: kcal, kJ or empty>     (one per day; today's grows across runs)
     workout|<start ISO>|<end ISO>|<type>|<energy, optional, may carry a unit>
   Tolerant: blank, unknown and malformed lines are skipped, the header is optional, lines come in any order,
   an empty file is fine. Numbers are the first number in a field ("1,234" is a thousand; "42,5" a decimal);
   kJ → kcal ÷ 4.184.

   Runs overlap (each covers the last 2–3 days), so records are deduplicated across files by key
   (sleep: start|end|value; hrv, rhr: kind|start; energy: its local day; workout: start); the newest file (by
   name) wins, except energy, where the day's highest value stays. */
(function () {
  'use strict';
  const P = window.P;

  const WAKE_MIN_MS = 10 * 60 * 1000;     // a gap between sleeps shorter than this is a blip, not a wake-up (the watch
                                          // records short awakenings; "woken 3+ times" means ones the user remembers)
  const WAKE_MAX_MS = 3 * 60 * 60 * 1000; // longer than this is two separate sleeps, not a wake-up
  const NIGHT_FROM_H = 18;                // the night of day D: asleep intervals starting in [D-1 18:00, D 12:00)
  const NIGHT_TO_H = 12;
  const KJ_PER_KCAL = 4.184;
  const FILE = /^health\/\d{4}-\d{2}\/(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(\d{2})\.txt$/;
  const ASLEEP = (v) => /core|deep|rem|asleep|light/i.test(v) && !/awake|in ?bed/i.test(v);
  const INBED = (v) => /in ?bed/i.test(v);
  const AWAKE = (v) => /awake/i.test(v);

  /* ISO 8601 as Shortcuts writes it; also "+0800" offsets and a space instead of the T */
  function time(s) {
    s = String(s == null ? '' : s).trim();
    if (!s) return NaN;
    let t = Date.parse(s);
    if (isFinite(t)) return t;
    const n = s.replace(/^(\d{4}-\d{2}-\d{2})[ T]/, '$1T').replace(/([+-]\d{2})(\d{2})$/, '$1:$2').replace(/\s*Z$/i, 'Z');
    t = Date.parse(n);
    return isFinite(t) ? t : NaN;
  }
  /* the first number in a field. A comma between a digit and exactly three digits is a thousands separator
     ("1,234", "12,345.6"); any other comma is a decimal point ("42,5") */
  function num(s) {
    const t = String(s == null ? '' : s).replace(/,(?=\d{3}(?!\d))/g, (c, i, str) => (/\d/.test(str[i - 1] || '') ? '' : c));
    const m = /-?\d+(?:[.,]\d+)?/.exec(t);
    return m ? parseFloat(m[0].replace(',', '.')) : NaN;
  }
  const kcalOf = (v, unit) => (/kj/i.test(String(unit || '')) ? v / KJ_PER_KCAL : v);

  function parse(text) {
    const out = [];
    String(text == null ? '' : text).split(/\r\n|\r|\n/).forEach((line) => {
      const f = line.split('|').map((x) => x.trim());
      const kind = (f[0] || '').toLowerCase();
      if (kind === 'sleep') {
        const a = time(f[1]), b = time(f[2]), v = f[3] || '';
        if (isFinite(a) && isFinite(b) && b > a && v) out.push({ kind: kind, start: a, end: b, value: v, key: 'sleep|' + a + '|' + b + '|' + v.toLowerCase() });
      } else if (kind === 'hrv' || kind === 'rhr') {
        const a = time(f[1]), v = num(f[2]);
        if (isFinite(a) && v > 0) out.push({ kind: kind, start: a, value: v, key: kind + '|' + a });
      } else if (kind === 'energy') {
        const a = time(f[1]), v = num(f[2]);
        /* keyed by the local day of its start: a grouped sample may start at the run's window start, not midnight */
        if (isFinite(a) && v >= 0) out.push({ kind: kind, start: a, value: kcalOf(v, f[3] || f[2]), key: 'energy|' + P.dayKey(new Date(a)) });
      } else if (kind === 'workout') {
        const a = time(f[1]), b = time(f[2]);
        if (!isFinite(a) || !isFinite(b) || b < a) return;
        const e = num(f[4]);
        out.push({ kind: kind, start: a, end: b, type: f[3] || 'Workout', kcal: isFinite(e) && e >= 0 ? kcalOf(e, f[4]) : null, key: 'workout|' + a });
      }
    });
    return out;
  }

  /* every health file, oldest name first, merged by key: a newer file replaces a record, except energy, where the
     highest value for the day stays (a day's active energy only grows; a run's oldest day is often partial) */
  let cache = null, cacheKey = '';
  function files() { return (P.store ? P.store.list('health/') : []).filter((p) => FILE.test(p)).sort(); }
  function all() {
    const fs = files();
    const key = fs.map((p) => { const d = P.store.get(p); return p + ':' + (typeof d === 'string' ? d.length : 0); }).join(',');
    if (cache && key === cacheKey) return cache;
    const map = new Map();
    fs.forEach((p) => { const d = P.store.get(p); if (typeof d === 'string') parse(d).forEach((r) => {
      const o = map.get(r.key);
      if (r.kind === 'energy' && o && o.value >= r.value) return;
      map.set(r.key, r);
    }); });
    const recs = [...map.values()].sort((a, b) => a.start - b.start);
    cache = { recs: recs, files: fs };
    cacheKey = key;
    return cache;
  }

  const parseDay = (k) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(k || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const r1 = (x) => Math.round(x * 10) / 10;
  /* union of [start, end) intervals: sorted, overlapping or touching ones joined */
  function union(iv) {
    const s = iv.map((x) => [x.start, x.end]).sort((a, b) => a[0] - b[0]);
    const out = [];
    s.forEach((x) => { const l = out[out.length - 1]; if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]); else out.push(x.slice()); });
    return out;
  }
  const len = (u) => u.reduce((a, x) => a + x[1] - x[0], 0);

  /* last night for day D: {h, wakes, deep, rem, core, awakeMin, inBed, from: 'watch'}, or null */
  function night(dayKey) {
    const d = parseDay(dayKey || P.dayKey());
    if (!d) return null;
    const from = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, NIGHT_FROM_H).getTime();
    const to = new Date(d.getFullYear(), d.getMonth(), d.getDate(), NIGHT_TO_H).getTime();
    const recs = all().recs.filter((r) => r.kind === 'sleep' && r.start >= from && r.start < to);
    if (!recs.length) return null;
    const asleep = recs.filter((r) => ASLEEP(r.value));
    const inBedU = union(recs.filter((r) => INBED(r.value)));
    const mins = (re) => Math.round(recs.filter((r) => re.test(r.value) && ASLEEP(r.value)).reduce((a, r) => a + r.end - r.start, 0) / 60000);
    const out = {
      h: null, wakes: null,
      deep: mins(/deep/i), rem: mins(/rem/i), core: mins(/core|light/i),
      awakeMin: Math.round(recs.filter((r) => AWAKE(r.value)).reduce((a, r) => a + r.end - r.start, 0) / 60000),
      inBed: inBedU.length ? r1(len(inBedU) / 3600000) : null,
      from: 'watch',
    };
    if (!asleep.length) return out.inBed != null ? out : null;
    const u = union(asleep);
    out.h = r1(len(u) / 3600000);
    let w = 0;
    for (let i = 1; i < u.length; i++) { const g = u[i][0] - u[i - 1][1]; if (g >= WAKE_MIN_MS && g <= WAKE_MAX_MS) w++; }
    out.wakes = w;
    return out;
  }

  /* one day: HRV (mean, ms), resting HR (mean), active energy (kcal), workouts */
  function day(dayKey) {
    const d = parseDay(dayKey);
    if (!d) return null;
    const a = d.getTime(), b = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
    const recs = all().recs.filter((r) => r.start >= a && r.start < b);
    const mean = (k) => { const v = recs.filter((r) => r.kind === k).map((r) => r.value); return v.length ? r1(v.reduce((s, x) => s + x, 0) / v.length) : null; };
    const en = recs.filter((r) => r.kind === 'energy');
    return {
      hrv: mean('hrv'),
      rhr: mean('rhr'),
      energy: en.length ? Math.round(Math.max.apply(null, en.map((r) => r.value))) : null, // one record per day
      workouts: recs.filter((r) => r.kind === 'workout').map((r) => ({ start: r.start, end: r.end, type: r.type, min: Math.round((r.end - r.start) / 60000), kcal: r.kcal == null ? null : Math.round(r.kcal) })),
    };
  }

  /* the days that have a watch night with hours asleep, oldest first */
  function nights() {
    const ks = new Set();
    all().recs.forEach((r) => {
      if (r.kind !== 'sleep' || !ASLEEP(r.value)) return;
      const t = new Date(r.start), h = t.getHours();
      if (h >= NIGHT_TO_H && h < NIGHT_FROM_H) return; // a nap
      ks.add(P.dayKey(h >= NIGHT_FROM_H ? new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1) : t));
    });
    return [...ks].sort().filter((k) => { const n = night(k); return n && n.h != null; });
  }

  /* the newest file's time, from its name (the Shortcut's run time). An empty run (phone locked, Health refused)
     doesn't count: "Watch data from 21:00" would claim data that never came */
  function last() {
    const fs = files();
    for (let i = fs.length - 1; i >= 0; i--) {
      const d = P.store.get(fs[i]);
      if (typeof d !== 'string' || !parse(d).length) continue;
      const m = FILE.exec(fs[i]);
      return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    }
    return null;
  }
  const has = () => all().recs.length > 0;

  /* "Get watch data" opens Shortcuts; when the app is visible again, pull soon (the run takes a few seconds) */
  const SHORTCUT_URL = 'shortcuts://run-shortcut?name=Plateful%20health';
  let asked = 0, soon = [];
  function requested() { asked = Date.now(); }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !asked || Date.now() - asked > 10 * 60 * 1000 || !P.store) return;
    soon.forEach(clearTimeout);
    soon = [1500, 8000].map((ms) => setTimeout(() => P.store.pull(), ms));
  });

  P.health = {
    night: night,
    day: day,
    nights: nights,
    last: last,
    has: has,
    records: () => all().recs.slice(),
    parse: parse,
    on: (fn) => (P.store ? P.store.on('health/', fn) : () => {}),
    requested: requested,
    SHORTCUT_URL: SHORTCUT_URL,
    WAKE_MIN_MS: WAKE_MIN_MS,
    WAKE_MAX_MS: WAKE_MAX_MS,
  };
})();
