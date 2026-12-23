/* Plateful core: the P namespace, helpers, prefs, theme, the shell's scrolling, tab router, sheet, toast, boot.
   Classic script, loaded first. See CLAUDE.md for the contract. */
(function () {
  'use strict';
  const P = window.P = window.P || {};
  const T = window.__TEST__ || null;
  P.test = T;

  /* ---- helpers ---- */
  P.esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  P.$ = (sel, root) => (root || document).querySelector(sel);
  P.$$ = (sel, root) => [...(root || document).querySelectorAll(sel)];
  P.h = (html) => { const t = document.createElement('template'); t.innerHTML = html; return t.content; };
  P.clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
  const pad = (n) => String(n).padStart(2, '0');
  P.dayKey = (date) => { const d = date ? new Date(date) : new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  P.dayPath = (key) => 'days/' + String(key).slice(0, 7) + '/' + key + '.json';
  P.hhmm = (ms) => { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  P.query = () => new URLSearchParams(location.search);

  /* ---- device prefs: localStorage under plateful.* (plateful-test.* in tests), never log data ---- */
  const PFX = T ? 'plateful-test.' : 'plateful.';
  function lsKeys() { try { return Object.keys(localStorage); } catch (e) { return []; } }
  if (T && P.query().get('keep') !== '1') lsKeys().forEach((k) => { if (k.startsWith(PFX)) { try { localStorage.removeItem(k); } catch (e) {} } });
  P.pref = (key, def) => {
    try { const v = localStorage.getItem(PFX + key); return v === null ? def : JSON.parse(v); } catch (e) { return def; }
  };
  P.setPref = (key, value) => {
    try {
      if (value === undefined || value === null) localStorage.removeItem(PFX + key);
      else localStorage.setItem(PFX + key, JSON.stringify(value));
    } catch (e) {}
  };

  /* ---- theme: system / light / dark, as the page's data-theme ---- */
  P.applyTheme = (t) => {
    const r = document.documentElement;
    if (t === 'light' || t === 'dark') r.dataset.theme = t; else delete r.dataset.theme;
  };
  P.applyTheme(P.pref('theme', 'system'));

  /* ---- toast ---- */
  let toastTimer = null;
  P.toast = (msg, ms) => {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('on'), ms || 2600);
  };

  /* ---- bottom sheet ---- */
  P.sheet = (content, opts) => {
    opts = opts || {};
    const back = document.createElement('div');
    back.className = 'sheet-back';
    const box = document.createElement('div');
    box.className = 'sheet';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const title = opts.title || '';
    box.setAttribute('aria-label', title || 'Sheet');
    box.innerHTML = '<div class="sheet-h"><h3>' + P.esc(title) + '</h3><button type="button" class="sheet-x" aria-label="Close">Close</button></div><div class="sheet-b"></div>';
    const body = box.querySelector('.sheet-b');
    if (typeof content === 'string') body.innerHTML = content; else if (content) body.appendChild(content);
    back.appendChild(box);
    document.body.appendChild(back);
    const before = document.activeElement;
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      back.remove();
      if (opts.onClose) try { opts.onClose(); } catch (e) { console.error(e); }
      if (before && before.focus && document.contains(before)) before.focus({ preventScroll: true });
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    box.querySelector('.sheet-x').addEventListener('click', close);
    requestAnimationFrame(() => { back.classList.add('on'); const f = box.querySelector('.sheet-x'); if (f) f.focus({ preventScroll: true }); });
    return close;
  };

  /* ---- the shell's scrolling ----
     The document never scrolls: #views is the only scroller, between the header and the bars, so nothing is drawn
     position:fixed over a moving page (iOS left the tab bar hanging mid-screen that way). The keyboard can still
     pan the page on iOS; once no text field has focus, put it back. body is overflow:hidden, but a browser (or
     scrollIntoView) can still scroll it if anything overflows it, and that lifts the bars: it is put back at once.
     So: never scrollIntoView, use P.reveal. */
  const scroller = () => document.getElementById('views');
  P.scrollTop = (smooth) => {
    const el = scroller(); if (!el) return;
    const calm = !smooth || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (calm) el.scrollTop = 0; else el.scrollTo({ top: 0, behavior: 'smooth' });
  };
  /* bring el into view by moving #views alone: 'start' puts it at the top, 'nearest' moves only if it isn't all in
     view (an el taller than the view goes to the top) */
  P.reveal = (el, how, smooth) => {
    const v = scroller(); if (!v || !el || !v.contains(el)) return;
    const a = el.getBoundingClientRect(), b = v.getBoundingClientRect(), gap = 12;
    const up = a.top - b.top - gap, down = a.bottom - (b.top + v.clientHeight) + gap;
    if (how === 'nearest' && up >= 0 && down <= 0) return;
    const by = how === 'nearest' && up > 0 ? Math.min(up, down) : up;
    const calm = !smooth || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (calm) v.scrollTop += by; else v.scrollTo({ top: v.scrollTop + by, behavior: 'smooth' });
  };
  const NOT_TEXT = /^(button|checkbox|radio|range|color|file|image|reset|submit)$/;
  function typing() {
    const a = document.activeElement;
    return !!a && (a.tagName === 'TEXTAREA' || a.isContentEditable || (a.tagName === 'INPUT' && !NOT_TEXT.test(a.type)));
  }
  /* body itself never scrolls, typing or not (the keyboard's pan is the visual viewport's, not body's) */
  function level() { const b = document.body; if (b.scrollTop) b.scrollTop = 0; if (b.scrollLeft) b.scrollLeft = 0; }
  /* the keyboard covers the end of #views (iOS doesn't shrink the page): room below the last card, so it can be
     scrolled clear. It is empty space after the content, so adding it moves nothing. It goes when the keyboard does. */
  let kb = 0;
  function keyboard() {
    const vv = window.visualViewport, v = scroller(); if (!vv || !v || vv.scale > 1.01) return;
    const over = Math.round(window.innerHeight - vv.height), h = over > 120 && (kb || typing()) ? over : 0;
    if (h !== kb) { kb = h; if (h) v.style.setProperty('--kb', h + 'px'); else v.style.removeProperty('--kb'); }
  }
  /* ---- fit: icons installed with the old status bar meta (black-translucent) ----
     There iOS 27 gives a page that stops short of the screen's bottom by the top inset, yet still reports the home
     bar's inset (already cleared by that strip), and blurs about 30 px below the status bar. Only the page's height
     and the insets show it. An icon added since the meta went has no top inset, so it never counts as short.
     Pure, so it can be tested without an iPhone: P.fit(sizes) → {short, bottom: the inset to use, head: px the
     header's content moves down}. */
  const FIT_SLACK = 8, HEAD_DROP = 22;
  P.fit = (o) => {
    const gap = o.screenH - o.innerH;
    const short = !!o.standalone && !!o.portrait && o.top > 0 && gap > 0 && Math.abs(gap - o.top) <= FIT_SLACK;
    return { short: short, bottom: short ? Math.max(0, o.bottom - gap) : o.bottom, head: short ? HEAD_DROP : 0 };
  };
  const media = (q) => !!window.matchMedia && window.matchMedia(q).matches;
  let fitNow = 'none'; // what is applied; nothing is written unless it changes
  function fitShell() {
    const vv = window.visualViewport, st = document.documentElement.style;
    if (typing() || (vv && vv.scale > 1.01)) return; // keyboard or zoom: keep what is applied
    const css = getComputedStyle(document.documentElement), px = (n) => parseFloat(css.getPropertyValue(n)) || 0;
    const o = { standalone: navigator.standalone === true || media('(display-mode: standalone)'), portrait: media('(orientation: portrait)'),
      screenH: window.screen.height, innerH: window.innerHeight, top: px('--env-t'), bottom: px('--env-b') };
    if (o.portrait && o.screenH - o.innerH > o.top + 120) return; // the keyboard is still closing
    const f = P.fit(o), next = f.short ? f.bottom + '/' + f.head : 'none';
    if (next === fitNow) return;
    fitNow = next;
    if (f.short) { st.setProperty('--safe-b', f.bottom + 'px'); st.setProperty('--head-drop', f.head + 'px'); }
    else { st.removeProperty('--safe-b'); st.removeProperty('--head-drop'); }
  }
  fitShell(); // before the first tab is drawn

  function settle() {
    level(); keyboard();
    if (typing()) return;
    fitShell();
    const vv = window.visualViewport, d = document.documentElement;
    if (vv && vv.scale > 1.01) return; // zoomed in on purpose
    if (window.scrollY || d.scrollTop || d.scrollLeft || (vv && vv.offsetTop > 0.5)) { d.scrollTop = 0; d.scrollLeft = 0; window.scrollTo(0, 0); }
  }
  /* now, and again when the keyboard has finished closing */
  function settleSoon() { setTimeout(settle, 0); setTimeout(settle, 350); }

  /* ---- tabs and routes: #/<tab>/<path…>?<query> ---- */
  const TABS = {};
  const ORDER = ['today', 'train', 'food', 'progress'];
  const scrolls = {}; // where each tab was left
  let current = null;
  let viaBar = false; // this navigation is a tap on the tab bar
  P.tab = (name, def) => { TABS[name] = Object.assign({ name: name, mounted: false }, def); };
  P.route = () => {
    const h = location.hash.replace(/^#\/?/, '');
    const qi = h.indexOf('?');
    const path = (qi < 0 ? h : h.slice(0, qi)).split('/').filter(Boolean).map(decodeURIComponent);
    const query = Object.fromEntries(new URLSearchParams(qi < 0 ? '' : h.slice(qi + 1)));
    return { tab: path[0] || '', path: path.slice(1), query: query };
  };
  /* go(route): navigate. {replace:true} rewrites the address without re-showing the tab. */
  P.go = (route, opts) => {
    route = route.charAt(0) === '#' ? route : '#' + route;
    if (opts && opts.replace) { history.replaceState(null, '', route); markTab(P.route().tab); return; }
    /* shown here and now: a hashchange event comes later, so two quick taps would both show the second route, the
       second time from its top. hashchange is left for back, forward and plain links. */
    if (location.hash !== route) history.pushState(null, '', route);
    show();
  };
  function markTab(name) {
    P.$$('#tabbar a').forEach((a) => { if (a.dataset.tab === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  }
  /* A tap on the bar brings a tab back where it was left (on the open tab: to the top); any other route starts at
     the top. A tab's show() may return a function that sets the scroll itself. */
  function show() {
    const bar = viaBar;
    viaBar = false;
    const r = P.route();
    const name = TABS[r.tab] ? r.tab : 'today';
    if (!TABS[r.tab]) { history.replaceState(null, '', '#/' + name); }
    const t = TABS[name];
    const same = current === name;
    if (current && !same) {
      const old = document.getElementById('view-' + current), a = document.activeElement;
      // leave the field first: its change/focusout saves what was typed, and the keyboard closes on a visible field
      if (a && a !== document.body && old && old.contains(a)) a.blur();
      scrolls[current] = scroller().scrollTop;
      const prev = TABS[current];
      if (prev && prev.hide) try { prev.hide(old); } catch (e) { console.error(e); }
    }
    ORDER.forEach((n) => { const v = document.getElementById('view-' + n); if (v) v.hidden = n !== name; });
    const el = document.getElementById('view-' + name);
    if (!t.mounted) { t.mounted = true; if (t.mount) try { t.mount(el); } catch (e) { console.error(e); } }
    current = name;
    markTab(name);
    let own = null;
    if (t.show) try { own = t.show(el, { path: r.path, query: r.query }); } catch (e) { console.error(e); }
    if (typeof own === 'function') own();
    else if (bar && !same) scroller().scrollTop = scrolls[name] || 0;
    else P.scrollTop(bar);
    if (!same) settleSoon();
  }
  P.currentTab = () => current;

  /* ---- status chip ---- */
  /* never says "saved" or "synced" while something isn't on the phone */
  P.statusText = (s) => {
    if (!s) return '';
    const n = s.pending ? ' (' + s.pending + ')' : '';
    if (s.phoneError) return 'Not saved on phone';
    if (s.saving && s.state !== 'loading') return 'Saving…';
    if (s.fresh) return 'Loading data…';
    switch (s.state) {
      case 'synced': return s.lastSync ? 'Synced ' + P.hhmm(s.lastSync) : 'Synced';
      case 'pending': return 'Syncing' + n;
      case 'offline': return 'Saved · no signal' + n;
      case 'auth': return 'Sign-in needed' + n;
      case 'local': return 'On this phone only';
      case 'error': return 'Sync problem' + n;
      case 'loading': return 'Opening…';
      case 'checking': return 'Checking…' + n;
      default: return '';
    }
  };
  /* ---- "no program" text, shared by every tab; refreshed here when the status or the program changes ---- */
  function noProg() {
    const s = P.store ? P.store.status() : { state: 'local' };
    if (P.program && P.program.problem() === 'refused') return [P.program.REFUSED_TITLE, P.program.REFUSED_TEXT];
    if (s.fresh || s.state === 'loading') return ['Loading data…', 'This can take a while on weak signal.'];
    if (s.state === 'local') return ['No program on this phone yet', 'Connect in Settings.'];
    return ['No program on this phone yet', 'It loads once there is signal.'];
  }
  /* cls: class of the text line under the heading */
  P.noProgram = (cls) => { const t = noProg(); return '<div data-noprog="' + P.esc(cls || 'mut') + '"><h2>' + P.esc(t[0]) + '</h2><p class="' + P.esc(cls || 'mut') + '">' + P.esc(t[1]) + '</p></div>'; };
  function refreshNoProg() {
    document.querySelectorAll('[data-noprog]').forEach((el) => { el.outerHTML = P.noProgram(el.dataset.noprog); });
  }
  function renderChip(s) {
    refreshNoProg();
    const c = document.getElementById('chip');
    if (!c) return;
    c.textContent = P.statusText(s);
    c.dataset.state = s.phoneError ? 'phone' : s.saving && s.state !== 'loading' ? 'saving' : s.state;
    c.title = s.error || '';
  }

  /* ---- a frozen copy of this page came back (back/forward cache) ----
     Nothing in the app leads out of its page, so this is only a net. The copy's data is old, and WebKit empties its
     autocomplete="off" fields just after this event, which the next tap would save over logged sets. So it takes no
     more taps, saves nothing, and loads again. Capture phase, registered before boot: ahead of everything else here. */
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    document.documentElement.inert = true;
    if (P.store) P.store.retire();
    location.reload();
  }, true);

  /* ---- boot ---- */
  function boot() {
    if (P.store) {
      renderChip(P.store.status());
      P.store.onStatus(renderChip);
      P.store.start();
    }
    const chip = document.getElementById('chip');
    const gear = document.getElementById('gear');
    const openSettings = () => { if (P.settings) P.settings.open(); };
    if (chip) chip.addEventListener('click', openSettings);
    if (gear) gear.addEventListener('click', openSettings);
    window.addEventListener('hashchange', show);
    document.getElementById('tabbar').addEventListener('click', (e) => {
      const a = e.target.closest('a[data-tab]');
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      viaBar = true;
      P.go(a.getAttribute('href'));
    });
    document.body.addEventListener('scroll', level);
    document.addEventListener('focusin', settleSoon);
    document.addEventListener('focusout', settleSoon);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') settleSoon(); });
    ['resize', 'orientationchange', 'pageshow'].forEach((ev) => window.addEventListener(ev, () => { fitShell(); settleSoon(); }));
    if (window.visualViewport) ['resize', 'scroll'].forEach((ev) => window.visualViewport.addEventListener(ev, settle));
    show();
    const swOn = !T || P.query().get('sw') === '1';
    if (swOn && 'serviceWorker' in navigator && location.protocol !== 'file:') {
      window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch((e) => console.warn('service worker not registered', e && e.name)));
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else setTimeout(boot, 0);
})();
