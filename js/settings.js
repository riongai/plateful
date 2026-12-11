/* Settings: the GitHub connection and the theme, in a bottom sheet opened from the header.
   The token is a password field; it is stored only in P.pref('gh') on this phone, never shown back,
   never put in a URL, a log line or a message. */
(function () {
  'use strict';
  const P = window.P;
  const esc = P.esc;

  function open() {
    const gh = Object.assign({ owner: 'riongai', repo: 'plateful-data', branch: 'main', token: '' }, P.pref('gh', {}) || {});
    const theme = P.pref('theme', 'system');
    const has = !!gh.token;
    const st = P.store ? P.store.status() : { state: 'local' };
    const html =
      '<form class="set-form" id="gh-form" autocomplete="off" novalidate>' +
      '<h4>Sync with GitHub</h4>' +
      '<p class="sub">Your log is saved on this phone first, then copied to your private data repo when there is signal.</p>' +
      '<p class="set-st" id="set-st">' + esc(P.statusText(st)) + (st.error ? ' · ' + esc(st.error) : '') + '</p>' +
      '<div class="set-grid">' +
      '<label class="f">Owner<input id="gh-owner" value="' + esc(gh.owner) + '" autocapitalize="off" spellcheck="false"></label>' +
      '<label class="f">Repo<input id="gh-repo" value="' + esc(gh.repo) + '" autocapitalize="off" spellcheck="false"></label>' +
      '<label class="f">Branch<input id="gh-branch" value="' + esc(gh.branch) + '" autocapitalize="off" spellcheck="false"></label>' +
      '</div>' +
      '<label class="f">Token<input id="gh-token" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="' + (has ? 'Saved on this phone (type to replace)' : 'Fine-grained token, Contents read and write') + '"></label>' +
      '<p class="sub small">A fine-grained token with access to this one repo only, Contents: read and write. It stays on this phone.</p>' +
      '<div class="set-btns"><button type="submit" class="done" id="gh-save">Save and connect</button><button type="button" class="nb" id="gh-test">Test</button><button type="button" class="nb" id="gh-sync"' + (has ? '' : ' disabled') + '>Sync now</button><button type="button" class="nb" id="gh-off"' + (has ? '' : ' disabled') + '>Disconnect</button></div>' +
      '<p class="set-msg" id="gh-msg" role="status"></p>' +
      '</form>' +
      '<h4>Watch data</h4>' + watchHtml() +
      '<h4>Theme</h4>' +
      '<div class="weeks set-theme" role="group" aria-label="Theme">' + ['system', 'light', 'dark'].map((t) => '<button type="button" data-t="' + t + '" aria-pressed="' + (t === theme) + '">' + t.charAt(0).toUpperCase() + t.slice(1) + '</button>').join('') + '</div>';
    const close = P.sheet(html, { title: 'Settings' });
    const box = document.querySelector('.sheet-back:last-of-type .sheet');
    const q = (id) => box.querySelector('#' + id);
    const msg = (t) => { q('gh-msg').textContent = t; };
    const form = () => {
      const tok = q('gh-token').value.trim();
      return { owner: q('gh-owner').value.trim(), repo: q('gh-repo').value.trim(), branch: q('gh-branch').value.trim() || 'main', token: tok || gh.token || '' };
    };
    const off = P.store ? P.store.onStatus((s) => { const el = q('set-st'); if (el) el.textContent = P.statusText(s) + (s.error ? ' · ' + s.error : ''); }) : null;
    const obs = new MutationObserver(() => { if (!document.contains(box)) { if (off) off(); obs.disconnect(); } });
    obs.observe(document.body, { childList: true });

    q('gh-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const c = form();
      if (!c.owner || !c.repo) { msg('Enter the owner and the repo name.'); return; }
      if (!c.token) { msg('Enter a token first.'); return; }
      P.setPref('gh', c);
      gh.token = c.token;
      q('gh-token').value = '';
      q('gh-token').placeholder = 'Saved on this phone (type to replace)';
      q('gh-off').disabled = false; q('gh-sync').disabled = false;
      msg(P.test ? 'Saved. (Test build: syncing uses the in-memory repo.)' : 'Saved. Syncing…');
      if (P.store) P.store.reconnect();
    });
    q('gh-test').addEventListener('click', async () => {
      const D = P.drivers && P.drivers.github;
      if (!D) { msg('The GitHub driver is missing.'); return; }
      msg('Testing…');
      const r = await D.test(form());
      msg(r.text);
    });
    q('gh-sync').addEventListener('click', () => { if (P.store) { msg('Syncing…'); P.store.sync().then(() => msg(P.statusText(P.store.status()))); } });
    q('gh-off').addEventListener('click', () => {
      const c = Object.assign({}, P.pref('gh', {}) || {});
      delete c.token;
      P.setPref('gh', c);
      gh.token = '';
      q('gh-token').value = '';
      q('gh-token').placeholder = 'Fine-grained token, Contents read and write';
      q('gh-off').disabled = true; q('gh-sync').disabled = true;
      msg('Disconnected. The token is removed from this phone; your log stays here and syncs when you connect again.');
      if (P.store) P.store.reconnect();
    });
    q('w-get').addEventListener('click', () => { if (P.health) P.health.requested(); });
    q('w-help').addEventListener('click', openHelp);
    box.querySelector('.set-theme').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-t]'); if (!b) return;
      P.setPref('theme', b.dataset.t);
      P.applyTheme(b.dataset.t);
      box.querySelectorAll('.set-theme button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
    return close;
  }

  /* Apple Watch data from the "Plateful health" shortcut (P.health) */
  function watchHtml() {
    const last = P.health ? P.health.last() : null;
    const n = P.health ? P.health.nights().length : 0;
    const when = last ? last.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + P.hhmm(last.getTime()) : '';
    return '<p class="sub">An iPhone shortcut reads sleep, HRV, resting heart rate and active energy from Apple Health and sends them to your data repo. Today uses last night\'s sleep when you haven\'t typed it; Progress shows the rest.</p>' +
      '<p class="set-st" id="w-st">' + (last ? 'Newest watch data: ' + esc(when) + ' · ' + n + (n === 1 ? ' night' : ' nights') + ' of sleep on this phone' : 'No watch data yet.') + '</p>' +
      '<div class="set-btns"><a class="nb" id="w-guide" href="help/watch-shortcut.html">Setup steps</a><a class="nb" id="w-get" href="' + esc(P.health ? P.health.SHORTCUT_URL : '#') + '">Get watch data</a></div>' +
      '<p class="set-hand"><button type="button" id="w-help">Build it by hand</button> if the ready-made shortcut won\'t open.</p>';
  }
  /* Setup steps is the picture guide help/watch-shortcut.html, a page of its own (its "Back to Plateful" link returns
     to Today). The by-hand recipe, help/watch-shortcut.md, opens here in a sheet (both precached by the service worker) */
  let helpText = null;
  async function openHelp() {
    const box = document.createElement('div');
    box.className = 'md set-help';
    box.innerHTML = '<p class="sub">Loading…</p>';
    P.sheet(box, { title: 'Watch data: build it by hand' });
    try {
      if (helpText == null) {
        const r = await fetch('help/watch-shortcut.md');
        if (!r.ok) throw new Error('help ' + r.status);
        helpText = await r.text();
      }
      box.innerHTML = P.md ? P.md(helpText) : '<pre>' + esc(helpText) + '</pre>';
    } catch (e) {
      box.innerHTML = '<p class="sub">The setup steps couldn\'t be loaded. Open the app once with signal, then try again.</p>';
    }
  }

  P.settings = { open: open };
})();
