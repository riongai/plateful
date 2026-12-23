/* Library: exercise lookup, the names list and the exercise sheet.
   Reads P.LIBRARY (data/library.js) and library/custom.json from the store. No network except the
   pinned image URLs already in the data. Classic script, registers P.library. */
(function () {
  'use strict';
  var P = window.P = window.P || {};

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

  function lib() { return Array.isArray(P.LIBRARY) ? P.LIBRARY : []; }

  function slug(s) { return normalise(s, true).replace(/ /g, '-'); }

  /* ---------- index (built on first use) ---------- */

  var IDX = null;          // library index
  var CUS = { ref: undefined, items: [], exact: new Map(), lower: new Map(), norm: new Map() };

  function put(map, k, e) { if (k && !map.has(k)) map.set(k, e); }

  function index() {
    if (IDX) return IDX;
    var exact = new Map(), alias = new Map(), lower = new Map(), norm = new Map();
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
    });
    IDX = { exact: exact, alias: alias, lower: lower, norm: norm };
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
      items.push(e);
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

  function names() {
    var seen = new Set();
    lib().forEach(function (e) {
      if (e.name) seen.add(e.name);
      (e.aliases || []).forEach(function (a) { if (a) seen.add(a); });
    });
    custom().items.forEach(function (e) { seen.add(e.name); });
    return Array.from(seen).sort(function (a, b) { return a.localeCompare(b, 'en', { sensitivity: 'base' }); });
  }

  // Remove a broken photo's figure; drop the photo row when both are gone. Error events don't bubble: capture.
  function onImgError(root) {
    root.addEventListener('error', function (ev) {
      var fig = ev.target && ev.target.tagName === 'IMG' ? ev.target.closest('figure') : null;
      if (!fig) return;
      var row = fig.parentNode;
      fig.remove();
      if (row && !row.querySelector('figure')) row.remove();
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
  function stepsHtml(list) {
    list = Array.isArray(list) ? list.filter(function (s) { return typeof s === 'string' && s.trim(); }) : [];
    if (!list.length) return '';
    return '<details class="fold lib-how"><summary>Steps</summary><ol class="lib-steps">' + list.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></details>';
  }
  function fillSteps(box, id) {
    function put(all) {
      var html = all && Object.prototype.hasOwnProperty.call(all, id) ? stepsHtml(all[id]) : '';
      var slot = box.querySelector('.lib-how-slot');
      if (!slot) return;
      if (html) slot.outerHTML = html; else slot.remove();
    }
    if (steps) put(steps); else loadSteps().then(put);
  }

  // The only links a sheet may carry: a YouTube video page, opened outside the app. Nothing is loaded from it here.
  var VIDEO = /^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/;

  // plan: Train passes {cue, why, rest}; Today's morning items {how, video}. With how, the generic steps are left
  // out: they can contradict the plan's own dose.
  function sheet(name, plan) {
    plan = plan || {};
    if (typeof P.sheet !== 'function') { console.warn('P.library.sheet: P.sheet is missing'); return; }
    var e = find(name);
    var planName = name == null ? '' : String(name);
    var how = plan.how == null ? '' : String(plan.how).trim();
    var video = typeof plan.video === 'string' && VIDEO.test(plan.video) ? plan.video : '';
    var html = '';
    if (e) {
      var imgs = (e.imgs || []).slice(0, 2);
      if (imgs.length) {
        var own = Array.isArray(e.caps) ? e.caps : [];
        var caps = ['Start', 'Finish'].map(function (c, i) { return own[i] ? String(own[i]) : c; });
        html += '<div class="lib-ph">' + imgs.map(function (u, i) {
          return '<figure><img' + (e.flip === true ? ' class="lib-flip"' : '') + ' src="' + esc(u) + '" crossorigin="anonymous" loading="lazy" decoding="async" alt="' +
            esc(e.name + ', ' + caps[i].toLowerCase()) + '"><figcaption>' + esc(caps[i]) + '</figcaption></figure>';
        }).join('') + '</div>';
      }
    }
    var lines = [['Cue', plan.cue], ['Swap', plan.why], ['Rest', plan.rest]].filter(function (l) {
      return l[1] != null && String(l[1]).trim() !== '';
    });
    if (lines.length) {
      html += '<dl class="lib-lines">' + lines.map(function (l) {
        return '<div><dt>' + l[0] + '</dt><dd>' + esc(l[1]) + '</dd></div>';
      }).join('') + '</dl>';
    }
    if (how) html += '<p class="lib-text">' + esc(how) + '</p>';
    if (video) html += '<a class="nb" href="' + esc(video) + '" target="_blank" rel="noopener noreferrer">Video</a>';
    var generic = !!(e && e.id && !how);
    if (generic) html += '<div class="lib-how-slot"></div>';
    var box = document.createElement('div');
    box.className = 'lib-sheet';
    box.innerHTML = html;
    onImgError(box);
    if (generic) fillSteps(box, e.id);
    if (!box.firstChild) box.innerHTML = '<p class="mut">Nothing on this one.</p>';
    return P.sheet(box, { title: planName || (e ? e.name : 'Exercise') });
  }

  P.library = {
    find: find,
    names: names,
    sheet: sheet,
    normalise: normalise
  };
})();
