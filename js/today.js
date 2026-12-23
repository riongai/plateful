/* Today: the next session, last night's sleep (which decides the short day), the morning routine,
   food left today and bodyweight. Writes only its own keys of today's day file
   (days/YYYY-MM/YYYY-MM-DD.json: sleep {h, wakes}, morning [names], bw); Food writes the same file. */
(function () {
  'use strict';
  const P = window.P;
  const esc = P.esc;
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const $ = (id) => document.getElementById(id);
  /* replace a section only when it changed: the store emits on every sync, and rebuilding under a thumb loses the tap */
  const setH = (el, html) => { if (el.__h !== html) { el.__h = html; el.innerHTML = html; } };
  let root = null;
  let rough = false;
  let roughDay = '';

  /* ---------------- data ---------------- */
  function dayFile(k) { const d = P.store.get(P.dayPath(k)); return isObj(d) ? d : null; }
  function saveFailed(e) {
    console.error('[today] save failed', e && e.name);
    P.toast('Couldn\'t save on this phone' + (e && e.name ? ' (' + e.name + ')' : '') + '. What you typed is still here.');
    return false;
  }
  /* read today's file again, change only our key, keep the rest */
  function putDay(k, fn, msg) {
    const d = dayFile(k) || {};
    if (fn(d) === false) return Promise.resolve(true);
    let p;
    try { p = P.store.put(P.dayPath(k), d, msg); } catch (e) { return Promise.resolve(saveFailed(e)); }
    return p.then(() => true, saveFailed);
  }
  const shift = (k, n) => { const a = k.split('-').map(Number); return P.dayKey(new Date(a[0], a[1] - 1, a[2] + n)); };
  const parseNum = (s) => { const v = parseFloat(String(s == null ? '' : s).replace(',', '.')); return isFinite(v) ? v : NaN; };
  const fmt1 = (x) => String(Math.round(x * 10) / 10);
  const focused = (id) => document.activeElement && document.activeElement.id === id;

  /* sessions with logged reps this week: distinct sids of docs whose wk is this week */
  function doneThisWeek(b, wk) {
    const sids = new Set();
    P.store.list('log/' + b.id + '/w' + wk + '-').forEach((p) => {
      const f = P.store.get(p);
      const docs = f && isObj(f.docs) ? f.docs : {};
      Object.keys(docs).forEach((id) => {
        const d = docs[id];
        if (isObj(d) && +d.wk === wk && typeof d.sid === 'string' && Array.isArray(d.sets) && d.sets.some((s) => isObj(s) && String(s.r == null ? '' : s.r).trim())) sids.add(d.sid);
      });
    });
    return sids.size;
  }

  /* ---------------- next session ---------------- */
  function renderNext() {
    const el = $('td-next');
    const b = P.program.block;
    if (!b) {
      setH(el, P.noProgram('mut'));
      $('td-short').hidden = true;
      return;
    }
    const sid = P.program.next();
    const s = P.program.session(sid);
    if (!s) { setH(el, '<h2>No session found</h2>'); return; }
    const wk = P.program.week();
    const w = b.weeks[wk - 1] || {};
    const short = P.program.shortDay(P.dayKey());
    const q = P.program.queue(wk); // the week's own queue: five sessions from week 2
    const total = q.length || (b.queue && b.queue.length) || 6;
    const done = doneThisWeek(b, wk);
    const day = P.program.days(wk)[q.indexOf(s.id)] || '';
    const route = '#/train/' + encodeURIComponent(s.id) + '?w=' + wk;
    const meta = [s.tag, short ? '~30 min' : s.time, short ? 'RIR 3' : w.h, done + ' of ' + total + ' this week'].filter(Boolean).join(' · ');
    setH(el,
      '<div class="td-nx"><div><p class="mut">Next up' + (day ? ' · ' + esc(day) : '') + '</p><h2>' + esc(s.name) + '</h2></div>' +
      '<a class="done td-go" href="' + route + '" aria-label="Start ' + esc(s.name) + '">Start</a></div>' +
      '<p class="mut">' + esc(meta) + '</p>');
    $('td-short').hidden = !short;
  }

  /* ---------------- last night ---------------- */
  let wakes = 0;
  let sleepTimer = null;
  /* typed sleep always wins. Without it, a watch night pre-fills the inputs (not saved); typing or +/− saves it
     as typed, like any entry */
  function renderSleep() {
    const k = P.dayKey();
    const d = dayFile(k);
    const s = d && isObj(d.sleep) ? d.sleep : null;
    const n = !s && P.health ? P.health.night(k) : null;
    const w = n && n.h != null ? n : null;
    if (!focused('td-h') && !sleepTimer) $('td-h').value = s ? (s.h != null && isFinite(parseNum(s.h)) ? String(parseNum(s.h)) : '') : w ? String(w.h) : '';
    if (!sleepTimer) wakes = s ? (isFinite(parseInt(s.wakes, 10)) ? Math.max(0, parseInt(s.wakes, 10)) : 0) : w ? w.wakes : 0;
    $('td-w').textContent = String(wakes);
    $('td-wm').disabled = wakes <= 0;
    $('td-watch').hidden = !w;
    const last = P.health ? P.health.last() : null;
    $('td-getw').textContent = last ? 'Watch ' + watchTime(last) : 'Get watch data';
    $('td-getw').setAttribute('aria-label', 'Get watch data' + (last ? ', newest ' + watchTime(last) : ''));
  }
  function watchTime(t) {
    const hm = String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
    const k = P.dayKey(t), today = P.dayKey();
    return k === today ? hm : k === shift(today, -1) ? 'yesterday ' + hm : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + hm;
  }
  function saveSleep() {
    clearTimeout(sleepTimer); sleepTimer = null;
    const k = P.dayKey();
    const raw = $('td-h').value.trim();
    const h = raw === '' ? null : parseNum(raw);
    const st = $('td-sls');
    if (raw !== '' && !(h >= 0 && h <= 24)) { st.textContent = 'Hours: a number from 0 to 24.'; return; }
    st.textContent = '';
    putDay(k, (d) => {
      const cur = isObj(d.sleep) ? d.sleep : null;
      if (h === null && !wakes) { if (!cur) return false; delete d.sleep; return; }
      if (cur && cur.h === h && cur.wakes === wakes) return false;
      d.sleep = { h: h, wakes: wakes };
    }, 'sleep ' + k).then((ok) => { if (ok) st.textContent = 'Saved on phone'; });
    renderNext();
  }

  /* ---------------- morning ---------------- */
  const tm = { i: -1, round: 0, rounds: 0, phase: '', end: 0, iv: null, lock: null, secs: 0 };
  const SWITCH = 5;
  function holdOf(m) {
    const dose = String(m.dose || '');
    const x = /(\d+)\s*s\b/.exec(dose.split('|')[0]);
    return x ? { secs: +x[1], sides: /each side/i.test(dose) ? 2 : 1 } : null;
  }
  function doseText(m) {
    const parts = String(m.dose || '').split('|');
    let a = parts[0];
    if (rough && holdOf(m)) a = a.replace(/^\s*\d+\s*×/, '1 ×');
    return { a: a, b: parts[1] || '' };
  }
  function renderMorning() {
    const b = P.program.block;
    const box = $('td-morn');
    /* an item on hold is listed greyed, without a tick or timer, and isn't counted; i is its index in block.morning */
    const M = (b && Array.isArray(b.morning) ? b.morning : []).map((m, i) => ({ m: m, i: i })).filter((x) => x.m);
    const live = M.filter((x) => !x.m.hold);
    if (tm.i >= 0 && !live.some((x) => x.i === tm.i)) stopTimer(); // put on hold while its timer ran
    box.hidden = !M.length;
    if (!M.length) return;
    const k = P.dayKey();
    if (roughDay !== k) { rough = false; roughDay = k; }
    const d = dayFile(k);
    const done = new Set(d && Array.isArray(d.morning) ? d.morning.map(String) : []);
    $('td-rough').setAttribute('aria-pressed', String(rough));
    $('td-mcount').textContent = live.length ? live.filter((x) => done.has(String(x.m.name))).length + ' of ' + live.length : '';
    setH($('td-ml'), M.map(({ m, i }) => {
      const on = done.has(String(m.name));
      const h = holdOf(m), ds = doseText(m);
      const text = '<span class="td-mn"><strong>' + esc(m.name) + '</strong><small>' + esc(ds.a) + (ds.b ? ', ' + esc(ds.b) : '') + '</small></span>';
      const info = m.how ? '<button type="button" class="td-info" data-i="' + i + '" aria-label="How to do ' + esc(m.name) + '">i</button>' : '';
      if (m.hold) return '<li class="td-mi hold" data-i="' + i + '"><div class="td-held">' + text + '</div><span class="td-hold">On hold</span>' + info + '</li>';
      return '<li class="td-mi' + (on ? ' on' : '') + '" data-i="' + i + '">' +
        '<button type="button" class="td-chk" data-i="' + i + '" aria-pressed="' + on + '"><span class="td-box" aria-hidden="true"></span>' +
        text + '</button>' + info +
        (h ? '<button type="button" class="td-tm" data-i="' + i + '" aria-label="' + esc(h.secs + ' second timer' + (h.sides > 1 ? ', each side' : '') + ' for ' + m.name) + '">' + timerLabel(i, h) + '</button>' : '') +
        '<p class="td-cue" id="td-cue-' + i + '" role="status"></p>' +
        '</li>';
    }).join(''));
    if (tm.i >= 0) tick();
  }
  function toggleMorning(i) {
    const b = P.program.block; const m = b && b.morning && b.morning[i]; if (!m || m.hold) return;
    const k = P.dayKey(), name = String(m.name);
    putDay(k, (d) => {
      const list = Array.isArray(d.morning) ? d.morning.map(String) : [];
      const j = list.indexOf(name);
      if (j >= 0) list.splice(j, 1); else list.push(name);
      d.morning = list;
    }, 'morning ' + k);
    renderMorning();
  }
  function timerLabel(i, h) {
    return tm.i !== i ? h.secs + ' s' : '';
  }
  async function lockOn() {
    try { if (!tm.lock && navigator.wakeLock && document.visibilityState === 'visible') { tm.lock = await navigator.wakeLock.request('screen'); tm.lock.addEventListener('release', () => { tm.lock = null; }); } } catch (e) { tm.lock = null; }
  }
  function lockOff() { try { if (tm.lock) tm.lock.release(); } catch (e) {} tm.lock = null; }
  const buzz = (p) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} };
  function startTimer(i) {
    const b = P.program.block; const m = b && b.morning && b.morning[i]; const h = m && !m.hold && holdOf(m); if (!h) return;
    stopTimer();
    Object.assign(tm, { i: i, round: 1, rounds: h.sides, phase: 'hold', secs: h.secs, end: Date.now() + h.secs * 1000 });
    tm.iv = setInterval(tick, 250);
    lockOn();
    tick();
  }
  function stopTimer() {
    const prev = tm.i;
    clearInterval(tm.iv); tm.iv = null;
    tm.i = -1; tm.phase = '';
    lockOff();
    if (prev >= 0) {
      const btn = root && root.querySelector('.td-tm[data-i="' + prev + '"]');
      const b = P.program.block; const h = b && b.morning && b.morning[prev] && holdOf(b.morning[prev]);
      if (btn && h) { btn.textContent = timerLabel(prev, h); btn.classList.remove('run', 'sw'); }
    }
  }
  function tick() {
    if (tm.i < 0) return;
    const btn = root && root.querySelector('.td-tm[data-i="' + tm.i + '"]');
    const cue = $('td-cue-' + tm.i);
    const left = Math.ceil((tm.end - Date.now()) / 1000);
    if (left <= 0) {
      if (tm.phase === 'hold' && tm.round < tm.rounds) {
        tm.phase = 'switch'; tm.end = Date.now() + SWITCH * 1000; buzz([180, 80, 180]);
      } else if (tm.phase === 'switch') {
        tm.phase = 'hold'; tm.round++; tm.end = Date.now() + tm.secs * 1000; buzz(120);
      } else {
        buzz([300, 100, 300]);
        const i = tm.i;
        if (cue) cue.textContent = 'Done';
        stopTimer();
        setTimeout(() => { const c = $('td-cue-' + i); if (c && tm.i !== i) c.textContent = ''; }, 6000);
        return;
      }
    }
    const l2 = Math.max(0, Math.ceil((tm.end - Date.now()) / 1000));
    const clock = Math.floor(l2 / 60) + ':' + String(l2 % 60).padStart(2, '0');
    if (btn) {
      btn.classList.add('run'); btn.classList.toggle('sw', tm.phase === 'switch');
      btn.textContent = tm.phase === 'switch' ? String(l2) : clock;
    }
    if (cue) cue.textContent = tm.phase === 'switch' ? 'Switch sides' : tm.rounds > 1 ? 'Side ' + tm.round + ' of 2' : 'Hold';
  }

  /* ---------------- food ---------------- */
  function renderFood() {
    const el = $('td-food');
    const k = P.dayKey();
    const T = P.food && P.food.targets ? P.food.targets(k) : null;
    const t = P.food && P.food.totals ? P.food.totals(k) : { kcal: 0, p: 0, n: 0 };
    if (!T) { setH(el, '<a class="nb" href="#/food">Set your targets</a>'); return; }
    const g = (n) => Math.abs(Math.round(n)).toLocaleString('en-GB');
    const cell = (v, of, unit) => '<div class="td-fc' + (Math.round(v) < 0 ? ' over' : '') + '"><b>' + g(v) + '</b><span>' + unit + (Math.round(v) < 0 ? ' over' : ' left') + ' <small>of ' + g(of) + '</small></span></div>';
    setH(el, '<div class="td-fg">' + cell(T.kcal - t.kcal, T.kcal, 'kcal') + cell(T.prot - t.p, T.prot, 'g protein') + '</div><a class="nb" href="#/food">Log food</a>');
  }

  /* ---------------- bodyweight ---------------- */
  let bwTimer = null;
  function renderBw() {
    const k = P.dayKey();
    const d = dayFile(k);
    if (!focused('td-bw') && !bwTimer) { const v = d ? parseNum(d.bw) : NaN; $('td-bw').value = v > 0 ? String(v) : ''; }
    const vals = [];
    for (let i = 0; i < 7; i++) { const f = dayFile(shift(k, -i)); const v = f ? parseNum(f.bw) : NaN; if (v > 0) vals.push(v); }
    setH($('td-bwavg'), '<b>' + (vals.length >= 3 ? fmt1(vals.reduce((a, x) => a + x, 0) / vals.length) + ' kg' : '–') + '</b><span>7-day average</span>');
  }
  function saveBw() {
    clearTimeout(bwTimer); bwTimer = null;
    const k = P.dayKey();
    const raw = $('td-bw').value.trim();
    const v = raw === '' ? null : parseNum(raw);
    const st = $('td-bws');
    if (raw !== '' && !(v > 20 && v < 400)) { st.textContent = 'Weight in kg, e.g. 74.5.'; return; }
    st.textContent = '';
    putDay(k, (d) => {
      if (v === null) { if (!('bw' in d)) return false; delete d.bw; return; }
      if (d.bw === v) return false;
      d.bw = v;
    }, 'bw ' + k).then((ok) => { if (ok) st.textContent = 'Saved on phone'; });
    renderBw();
  }
  /* ---------------- mount ---------------- */
  function render() {
    if (!root) return;
    renderNext();
    renderSleep();
    renderMorning();
    renderFood();
    renderBw();
  }
  function mount(el) {
    root = el;
    el.innerHTML =
      '<div class="page">' +
      '<section class="card td-next" id="td-next"><h2>Loading the program…</h2></section>' +
      '<p class="shortday" id="td-short" role="status" hidden>Short day: the red lifts only, RIR 3.</p>' +
      '<section class="card"><div class="card-h"><h3>Last night</h3><span class="mut" id="td-watch" hidden>Watch</span>' +
      '<a class="qb" id="td-getw" href="' + P.esc(P.health ? P.health.SHORTCUT_URL : '#') + '">Get watch data</a></div>' +
      '<div class="td-sl"><label class="f">Hours slept<input id="td-h" type="number" inputmode="decimal" step="0.5" min="0" max="24"></label>' +
      '<div class="f"><span id="td-wl">Times woken</span><div class="td-step" role="group" aria-labelledby="td-wl"><button type="button" id="td-wm" aria-label="One fewer">−</button><output id="td-w" aria-live="polite">0</output><button type="button" id="td-wp" aria-label="One more">+</button></div></div></div>' +
      '<p class="ss td-st" id="td-sls" role="status"></p></section>' +
      '<section class="card" id="td-morn" hidden><div class="card-h"><h3>Morning</h3><span class="mut" id="td-mcount"></span>' +
      '<button type="button" class="qb" id="td-rough" aria-pressed="false">Short version</button></div>' +
      '<ol class="td-ml" id="td-ml"></ol></section>' +
      '<section class="card"><div class="card-h"><h3>Food today</h3></div><div id="td-food"></div></section>' +
      '<section class="card"><div class="card-h"><h3>Bodyweight</h3></div><div class="td-bwr"><label class="f">Today, kg<input id="td-bw" type="text" inputmode="decimal" maxlength="6" autocomplete="off"></label><p class="td-bwavg" id="td-bwavg"></p></div>' +
      '<p class="ss td-st" id="td-bws" role="status"></p></section>' +
      '</div>';

    $('td-h').addEventListener('input', () => { clearTimeout(sleepTimer); sleepTimer = setTimeout(saveSleep, 700); $('td-sls').textContent = '…'; });
    $('td-h').addEventListener('change', saveSleep);
    $('td-wm').addEventListener('click', () => { if (wakes > 0) { wakes--; $('td-w').textContent = String(wakes); $('td-wm').disabled = wakes <= 0; saveSleep(); } });
    $('td-wp').addEventListener('click', () => { if (wakes < 20) { wakes++; $('td-w').textContent = String(wakes); $('td-wm').disabled = false; saveSleep(); } });
    $('td-bw').addEventListener('input', () => { clearTimeout(bwTimer); bwTimer = setTimeout(saveBw, 1000); $('td-bws').textContent = '…'; });
    $('td-bw').addEventListener('change', saveBw);
    $('td-rough').addEventListener('click', () => { rough = !rough; roughDay = P.dayKey(); renderMorning(); });
    $('td-ml').addEventListener('click', (e) => {
      const t = e.target.closest('.td-tm');
      if (t) { const i = +t.dataset.i; if (tm.i === i) { stopTimer(); const c = $('td-cue-' + i); if (c) c.textContent = ''; } else startTimer(i); return; }
      const q = e.target.closest('.td-info'), b = P.program.block, m = q && b && b.morning[+q.dataset.i];
      if (m) { P.library.sheet(m.name, { how: m.how, video: m.video }); return; }
      const c = e.target.closest('.td-chk');
      if (c) toggleMorning(+c.dataset.i);
    });

    const later = () => { if (P.currentTab() === 'today') render(); };
    P.store.on('days/', later);
    P.store.on('health/', later);
    $('td-getw').addEventListener('click', () => { if (P.health) P.health.requested(); });
    P.store.on('log/', () => { if (P.currentTab() === 'today') renderNext(); });
    P.store.on('profile.json', () => { if (P.currentTab() === 'today') renderFood(); });
    P.program.onChange(later);
    P.store.ready.then(later);
    /* on hidden too: a phone closes the app from the background without a pagehide, or before a save made there lands */
    const away = () => { if (sleepTimer) saveSleep(); if (bwTimer) saveBw(); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') later(); else { away(); if (tm.i >= 0) lockOff(); } });
    window.addEventListener('pagehide', away);
  }

  P.tab('today', {
    title: 'Today',
    mount: mount,
    show() { render(); },
    hide() { if (sleepTimer) saveSleep(); if (bwTimer) saveBw(); },
  });
})();
