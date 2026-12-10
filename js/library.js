/* Library: exercise lookup, search, exercise sheet and the browse view.
   Reads P.LIBRARY (data/library.js) and library/custom.json from the store. No network except the
   pinned image URLs already in the data. Classic script, registers P.library. */
(function () {
  'use strict';
  var P = window.P = window.P || {};

  var GROUPS = [
    ['', 'All'], ['back', 'Back'], ['chest', 'Chest'], ['quads', 'Quads'], ['hams', 'Hamstrings & glutes'],
    ['shoulders', 'Shoulders'], ['arms', 'Arms'], ['calves', 'Calves'], ['trunk', 'Trunk'],
    ['stretch', 'Stretches'], ['roll', 'Foam rolling']
  ];
  var GROUP_LABEL = { cardio: 'Cardio', other: 'Other' };
  GROUPS.forEach(function (g) { if (g[0]) GROUP_LABEL[g[0]] = g[1]; });

  /* ---------- helpers ---------- */

  function esc(s) {
    if (typeof P.esc === 'function') return P.esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var WORD = { db: 'dumbbell', bb: 'barbell', dumbell: 'dumbbell', flye: 'fly' };

  function singular(w) {
    if (w.length <= 3) return w;
    if (/(ss|us|is)$/.test(w)) return w;
    if (/ies$/.test(w) && w.length > 4) return w.slice(0, -3) + 'y';
    if (/(sses|xes|ches|shes)$/.test(w)) return w.slice(0, -2);
    if (/s$/.test(w)) return w.slice(0, -1);
    return w;
  }

  // Lowercase, drop "(...)" (unless keepParens), punctuation to spaces, plural -> singular, db/bb expanded.
  function normalise(s, keepParens) {
    s = String(s == null ? '' : s).toLowerCase();
    if (s.normalize) s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (!keepParens) s = s.replace(/\([^)]*\)/g, ' ');
    return s.replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).map(function (w) {
      w = singular(w);
      return WORD[w] || w;
    }).join(' ');
  }
  function fold(s) { return normalise(s, true); }

  function lib() { return Array.isArray(P.LIBRARY) ? P.LIBRARY : []; }

  function slug(s) { return normalise(s, true).replace(/ /g, '-'); }

  /* ---------- index (built on first use) ---------- */

  var IDX = null;          // library index
  var CUS = { ref: undefined, items: [], exact: new Map(), lower: new Map(), norm: new Map() };

  function put(map, k, e) { if (k && !map.has(k)) map.set(k, e); }

  function searchRow(e) {
    var keys = [fold(e.name)];
    (e.aliases || []).forEach(function (a) { var k = fold(a); if (k && keys.indexOf(k) < 0) keys.push(k); });
    return { e: e, keys: keys, lc: String(e.name || '').toLowerCase(), plan: (e.aliases || []).length > 0 };
  }

  function index() {
    if (IDX) return IDX;
    var exact = new Map(), alias = new Map(), lower = new Map(), norm = new Map(), rows = [];
    var all = lib();
    all.forEach(function (e) {
      put(exact, e.name, e);
      put(lower, String(e.name || '').trim().toLowerCase(), e);
      put(norm, normalise(e.name), e);
    });
    all.forEach(function (e) {
      (e.aliases || []).forEach(function (a) {
        put(alias, a, e);
        put(lower, String(a).trim().toLowerCase(), e);
        put(norm, normalise(a), e);
      });
      rows.push(searchRow(e));
    });
    IDX = { exact: exact, alias: alias, lower: lower, norm: norm, rows: rows };
    return IDX;
  }

  // library/custom.json -> {name, group, src:'custom'} entries; rebuilt whenever the store hands back a new object.
  function custom() {
    var data = null;
    try { data = P.store && typeof P.store.get === 'function' ? P.store.get('library/custom.json') : null; } catch (err) { data = null; }
    if (data === CUS.ref) return CUS;
    var items = [], exact = new Map(), lower = new Map(), norm = new Map();
    ((data && Array.isArray(data.items)) ? data.items : []).forEach(function (it) {
      if (!it || !it.name) return;
      var e = {
        id: 'custom-' + slug(it.name), name: String(it.name), group: it.group || null, src: 'custom',
        muscle: null, equipment: null, level: null, imgs: [], aliases: []
      };
      items.push(searchRow(e));
      put(exact, e.name, e);
      put(lower, e.name.trim().toLowerCase(), e);
      put(norm, normalise(e.name), e);
    });
    CUS = { ref: data, items: items, exact: exact, lower: lower, norm: norm };
    return CUS;
  }

  /* ---------- API ---------- */

  function find(name) {
    if (name == null || name === '') return null;
    var s = String(name), lc = s.trim().toLowerCase(), n = normalise(s);
    var x = index(), c = custom();
    return x.exact.get(s) || x.alias.get(s) || x.lower.get(lc) || x.norm.get(n) ||
      c.exact.get(s) || c.lower.get(lc) || c.norm.get(n) || null;
  }

  function score(q, qWords, k) {
    if (k === q) return 0;
    if (k.indexOf(q) === 0) return 1;
    if ((' ' + k).indexOf(' ' + q) >= 0) return 2;
    if (k.indexOf(q) >= 0) return 3;
    if (qWords.length > 1 && qWords.every(function (w) { return k.indexOf(w) >= 0; })) return 4;
    return -1;
  }

  function byName(a, b) { return a.lc < b.lc ? -1 : a.lc > b.lc ? 1 : 0; }

  function search(q, opts) {
    opts = opts || {};
    var limit = opts.limit == null ? 25 : opts.limit;
    var group = opts.group || '';
    var rows = index().rows.concat(custom().items);
    if (group) rows = rows.filter(function (r) { return r.e.group === group; });
    var fq = fold(q);
    if (!fq) return rows.slice().sort(byName).slice(0, limit).map(function (r) { return r.e; });
    var qWords = fq.split(' ');
    var hits = [];
    rows.forEach(function (r) {
      var best = -1;
      for (var i = 0; i < r.keys.length; i++) {
        var sc = score(fq, qWords, r.keys[i]);
        if (sc >= 0 && (best < 0 || sc < best)) best = sc;
        if (best === 0) break;
      }
      if (best >= 0) hits.push({ s: best, r: r });
    });
    hits.sort(function (a, b) {
      return (a.s - b.s) || ((b.r.plan ? 1 : 0) - (a.r.plan ? 1 : 0)) || byName(a.r, b.r);
    });
    return hits.slice(0, limit).map(function (h) { return h.r.e; });
  }

  function names() {
    var seen = new Set();
    lib().forEach(function (e) {
      if (e.name) seen.add(e.name);
      (e.aliases || []).forEach(function (a) { if (a) seen.add(a); });
    });
    custom().items.forEach(function (r) { seen.add(r.e.name); });
    return Array.from(seen).sort(function (a, b) { return a.localeCompare(b, 'en', { sensitivity: 'base' }); });
  }

  function groupOf(name) { var e = find(name); return e && e.group ? e.group : null; }

  // Remove a broken photo's figure; drop the photo row when both are gone. Error events don't bubble: capture.
  function onImgError(root) {
    root.addEventListener('error', function (ev) {
      var img = ev.target;
      if (!img || img.tagName !== 'IMG') return;
      var fig = img.closest('figure');
      if (fig) {
        var row = fig.parentNode;
        fig.remove();
        if (row && row.classList && row.classList.contains('lib-ph') && !row.querySelector('figure')) row.remove();
      } else {
        img.remove();
      }
    }, true);
  }

  // Step-by-step instructions (free-exercise-db), {<library id>: [step, ...]}: fetched on the first sheet open and
  // kept in memory; the service worker precaches the file for the gym. A failed fetch leaves the sheet without
  // steps and is tried again on the next open.
  var steps = null, stepsP = null;
  function loadSteps() {
    if (steps) return Promise.resolve(steps);
    if (!stepsP) {
      stepsP = fetch('data/instructions.json').then(function (r) {
        if (!r.ok) throw new Error('instructions ' + r.status);
        return r.json();
      }).then(function (j) {
        steps = j && typeof j === 'object' && !Array.isArray(j) ? j : {};
        return steps;
      }).catch(function (err) {
        stepsP = null;
        console.warn('[library] exercise steps not loaded', err && err.message);
        return null;
      });
    }
    return stepsP;
  }
  var STEPS_OPEN = 4; // longer lists start folded behind "Show steps"
  // Shown above the steps, folded or not: the dataset's steps are generic and sometimes disagree with the plan.
  var STEPS_NOTE = 'General steps from a public exercise library.';
  var STEPS_NOTE_PLAN = 'General steps from a public exercise library. Where they differ from the plan\'s cue, sets or reps, follow the plan.';
  function stepsHtml(list, hasCue) {
    list = Array.isArray(list) ? list.filter(function (s) { return typeof s === 'string' && s.trim(); }) : [];
    if (!list.length) return '';
    var ol = '<ol class="lib-steps">' + list.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
    return '<p class="lib-how-note">' + (hasCue ? STEPS_NOTE_PLAN : STEPS_NOTE) + '</p><details class="lib-how"' + (list.length <= STEPS_OPEN ? ' open' : '') + '><summary><span class="lib-how-h">How to do it</span>' +
      '<span class="lib-how-n">' + list.length + ' steps</span></summary>' + ol + '</details>';
  }
  function fillSteps(box, id, hasCue) {
    function put(all) {
      var html = all && Object.prototype.hasOwnProperty.call(all, id) ? stepsHtml(all[id], hasCue) : '';
      var slot = box.querySelector('.lib-how-slot');
      if (!slot) return;
      if (html) slot.outerHTML = html; else slot.remove();
    }
    if (steps) put(steps); else loadSteps().then(put);
  }

  function sheet(name, plan) {
    plan = plan || {};
    if (typeof P.sheet !== 'function') { console.warn('P.library.sheet: P.sheet is missing'); return; }
    var e = find(name);
    var planName = name == null ? '' : String(name);
    var html = '';
    if (e) {
      if (planName && planName.trim().toLowerCase() !== String(e.name).toLowerCase()) {
        html += '<p class="lib-plan">In the plan as <b>' + esc(planName) + '</b></p>';
      }
      var imgs = (e.imgs || []).slice(0, 2);
      if (imgs.length) {
        var caps = ['Start', 'Finish'];
        html += '<div class="lib-ph">' + imgs.map(function (u, i) {
          return '<figure><img src="' + esc(u) + '" crossorigin="anonymous" loading="lazy" decoding="async" alt="' +
            esc(e.name + ', ' + caps[i].toLowerCase()) + '"><figcaption>' + caps[i] + '</figcaption></figure>';
        }).join('') + '</div>';
      }
      var chips = [e.muscle, e.equipment, e.level].filter(Boolean);
      if (!chips.length && e.group) chips.push(GROUP_LABEL[e.group] || e.group);
      if (e.src === 'custom') chips.push('Your exercise');
      if (chips.length) {
        html += '<p class="lib-tags">' + chips.map(function (c) { return '<span class="tag">' + esc(c) + '</span>'; }).join('') + '</p>';
      }
    } else {
      html += '<p class="lib-none">Not in the exercise library</p>';
    }
    var lines = [['Cue', plan.cue], ['Why', plan.why], ['Rest', plan.rest]].filter(function (l) {
      return l[1] != null && String(l[1]).trim() !== '';
    });
    if (lines.length) {
      html += '<dl class="lib-lines">' + lines.map(function (l) {
        return '<div><dt>' + l[0] + '</dt><dd>' + esc(l[1]) + '</dd></div>';
      }).join('') + '</dl>';
    }
    if (e && e.id) html += '<div class="lib-how-slot"></div>';
    var box = document.createElement('div');
    box.className = 'lib-sheet';
    box.innerHTML = html;
    onImgError(box);
    if (e && e.id) fillSteps(box, e.id, plan.cue != null && String(plan.cue).trim() !== '');
    return P.sheet(box, { title: e ? e.name : (planName || 'Exercise') });
  }

  function browse(el) {
    if (!el) return null;
    var st = { q: '', group: '' }, timer = 0, LIMIT = 60;
    el.innerHTML =
      '<div class="lib-browse">' +
        '<label class="lib-q"><span>Search exercises</span>' +
          '<input type="search" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" placeholder="e.g. incline press"></label>' +
        '<div class="lib-chips" role="group" aria-label="Muscle group">' + GROUPS.map(function (g) {
          return '<button type="button" data-g="' + esc(g[0]) + '" aria-pressed="' + (g[0] === '' ? 'true' : 'false') + '">' + esc(g[1]) + '</button>';
        }).join('') + '</div>' +
        '<p class="lib-count" aria-live="polite"></p>' +
        '<ul class="lib-list"></ul>' +
      '</div>';
    var root = el.querySelector('.lib-browse');
    var input = root.querySelector('input');
    var list = root.querySelector('.lib-list');
    var count = root.querySelector('.lib-count');
    var shown = [];
    onImgError(list);

    function render() {
      var all = search(st.q, { group: st.group, limit: Infinity });
      shown = all.slice(0, LIMIT);
      var gl = st.group ? (GROUP_LABEL[st.group] || st.group) : '';
      count.textContent = all.length
        ? (all.length > LIMIT ? 'First ' + LIMIT + ' of ' + all.length : all.length + (all.length === 1 ? ' exercise' : ' exercises')) + (gl ? ' · ' + gl : '')
        : 'No matches' + (gl ? ' in ' + gl : '') + '.';
      list.innerHTML = shown.map(function (e, i) {
        var img = (e.imgs && e.imgs[0])
          ? '<img src="' + esc(e.imgs[0]) + '" crossorigin="anonymous" loading="lazy" decoding="async" alt="" width="56" height="56">'
          : '';
        var sub = e.muscle || GROUP_LABEL[e.group] || '';
        if (e.src === 'custom') sub = (sub ? sub + ' · ' : '') + 'your exercise';
        return '<li><button type="button" class="lib-row" data-i="' + i + '">' +
          '<span class="lib-th">' + img + '</span>' +
          '<span class="lib-tx"><b>' + esc(e.name) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>' +
          '</button></li>';
      }).join('');
    }

    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () { st.q = input.value; render(); }, 150);
    });
    input.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); input.blur(); } });
    root.querySelector('.lib-chips').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-g]');
      if (!b) return;
      st.group = b.getAttribute('data-g');
      root.querySelectorAll('.lib-chips button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      clearTimeout(timer);
      st.q = input.value;
      render();
    });
    list.addEventListener('click', function (ev) {
      var b = ev.target.closest('.lib-row');
      if (!b) return;
      var e = shown[+b.getAttribute('data-i')];
      if (e) sheet(e.name);
    });

    render();
    return { refresh: render };
  }

  P.library = {
    find: find,
    search: search,
    names: names,
    groupOf: groupOf,
    sheet: sheet,
    browse: browse,
    groups: GROUPS.slice(1).map(function (g) { return { key: g[0], label: g[1] }; }),
    normalise: normalise
  };
})();
