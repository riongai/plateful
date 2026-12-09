/* Plateful core: the P namespace, helpers, prefs, theme, tab router, sheet, toast, boot.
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
    document.body.classList.add('sheet-open');
    const before = document.activeElement;
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      back.remove();
      if (!document.querySelector('.sheet-back')) document.body.classList.remove('sheet-open');
      if (opts.onClose) try { opts.onClose(); } catch (e) { console.error(e); }
      if (before && before.focus && document.contains(before)) before.focus();
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    box.querySelector('.sheet-x').addEventListener('click', close);
    requestAnimationFrame(() => { back.classList.add('on'); const f = box.querySelector('.sheet-x'); if (f) f.focus(); });
    return close;
  };

  /* ---- tabs and routes: #/<tab>/<path…>?<query> ---- */
  const TABS = {};
  const ORDER = ['today', 'train', 'food', 'progress', 'plan'];
  let current = null;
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
    if (location.hash === route) show(); else location.hash = route;
  };
  function markTab(name) {
    P.$$('#tabbar a').forEach((a) => { if (a.dataset.tab === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  }
  function show() {
    const r = P.route();
    const name = TABS[r.tab] ? r.tab : 'today';
    if (!TABS[r.tab]) { history.replaceState(null, '', '#/' + name); }
    const t = TABS[name];
    if (current && current !== name) {
      const prev = TABS[current];
      if (prev && prev.hide) try { prev.hide(document.getElementById('view-' + current)); } catch (e) { console.error(e); }
    }
    ORDER.concat(Object.keys(TABS)).forEach((n) => { const v = document.getElementById('view-' + n); if (v) v.hidden = n !== name; });
    const el = document.getElementById('view-' + name);
    if (!t.mounted) { t.mounted = true; if (t.mount) try { t.mount(el); } catch (e) { console.error(e); } }
    const changed = current !== name;
    current = name;
    markTab(name);
    if (t.show) try { t.show(el, { path: r.path, query: r.query }); } catch (e) { console.error(e); }
    if (changed) window.scrollTo(0, 0);
  }
  P.currentTab = () => current;

  /* ---- status chip ---- */
  P.statusText = (s) => {
    if (!s) return '';
    const n = s.pending ? ' (' + s.pending + ')' : '';
    if (s.phoneError) return 'Not saved on phone · storage problem';
    if (s.saving && s.state !== 'loading') return 'Saving…';
    if (s.fresh) return 'Checking for your data…';
    switch (s.state) {
      case 'synced': return 'Saved on phone · ' + (s.lastSync ? 'synced ' + P.hhmm(s.lastSync) : 'synced');
      case 'pending': return 'Saved on phone · syncing' + n;
      case 'offline': return 'Saved on phone · waiting for signal' + n;
      case 'auth': return 'Saved on phone · sign-in needed';
      case 'local': return 'On this phone only';
      case 'error': return 'Saved on phone · sync problem' + n;
      case 'loading': return 'Opening…';
      case 'checking': return 'Saved on phone · checking for changes' + n;
      default: return '';
    }
  };
  /* ---- "no program" text, shared by every tab; refreshed here when the status or the program changes ---- */
  function noProg() {
    const s = P.store ? P.store.status() : { state: 'local' };
    if (P.program && P.program.problem() === 'refused') return [P.program.REFUSED_TITLE, P.program.REFUSED_TEXT];
    if (s.fresh || s.state === 'loading') return ['Checking for your data…', 'With weak signal this can take a while. Your status is in the header.'];
    if (s.state === 'local') return ['No program on this phone yet', 'Connect to the data repo in Settings and it loads from there.'];
    return ['No program on this phone yet', 'It loads from the data repo once there is signal. Your status is in the header.'];
  }
  /* cls: class of the text line under the heading */
  P.noProgram = (cls) => { const t = noProg(); return '<div data-noprog="' + P.esc(cls || 'sub') + '"><h2>' + P.esc(t[0]) + '</h2><p class="' + P.esc(cls || 'sub') + '">' + P.esc(t[1]) + '</p></div>'; };
  function refreshNoProg() {
    document.querySelectorAll('[data-noprog]').forEach((el) => { el.outerHTML = P.noProgram(el.dataset.noprog); });
  }
  function renderChip(s) {
    refreshNoProg();
    const c = document.getElementById('chip');
    if (!c) return;
    c.textContent = P.statusText(s);
    c.dataset.state = s.state;
    c.title = s.error || '';
  }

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
    show();
    const swOn = !T || P.query().get('sw') === '1';
    if (swOn && 'serviceWorker' in navigator && location.protocol !== 'file:') {
      window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch((e) => console.warn('service worker not registered', e && e.name)));
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else setTimeout(boot, 0);
})();
