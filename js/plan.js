/* Plan tab: This block (the plan page's sections, from block.prose and the data), Coach (weekly reviews and
   research cards, rendered with P.md), Proposals (the Coach's next block, side by side with the current one,
   with Approve / Not yet / comments written to program/proposals/<id>.review.json, the tab's only write),
   Library (P.library.browse) and Share (trainer summary, the log as text and CSV, a backup of every file).
   Routes: #/plan/block, #/plan/coach[/cards|reviews/<file>], #/plan/proposals[/<id>], #/plan/library, #/plan/share. */
(function () {
  'use strict';
  const P = window.P;
  const esc = P.esc;
  const SUBS = [['block', 'This block'], ['coach', 'Coach'], ['proposals', 'Proposals'], ['library', 'Library'], ['share', 'Share']];
  const KIND = { swap: 'Swap', sets: 'Sets', add: 'Added', drop: 'Dropped', order: 'Order', load: 'Load', other: 'Other' };
  const FILE = /^[A-Za-z0-9._-]+\.md$/;
  const PID = /^[a-z0-9-]+$/;
  const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
  const prose = (s) => (P.prose ? P.prose(str(s)) : esc(s));
  const parseDay = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const dmy = (s) => { const d = parseDay(s); return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : str(s); };
  const when = (ms) => { const d = new Date(+ms); return isFinite(d) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ', ' + P.hhmm(+ms) : ''; };

  let root = null, sub = 'block', args = [], libDone = false;
  const dirty = { block: true, coach: true, proposals: true, share: true };
  let draft = { text: '', ref: '' };
  let flash = { st: '', c: '' }; // the last answer/comment message, kept across re-renders of the same proposal
  const $ = (id) => document.getElementById(id);

  /* ================= This block ================= */
  function renderBlock(el) {
    const b = P.program && P.program.block;
    if (!b) { el.innerHTML = empty(); return; }
    const pr = b.prose || {};
    const cur = P.program.week();
    const nx = P.program.next();
    /* every session in any week's queue, with the weeks it belongs to (weeks can have their own queue) */
    const qs = b.weeks.map((w) => P.program.queue(w.n));
    const order = [];
    qs.forEach((q) => q.forEach((sid) => { if (!order.includes(sid)) order.push(sid); }));
    const nowQ = qs[cur - 1] || [];
    const span = (ns) => { const r = []; ns.forEach((n) => { const l = r[r.length - 1]; if (l && l[1] === n - 1) l[1] = n; else r.push([n, n]); }); return (ns.length > 1 ? 'Weeks ' : 'Week ') + r.map((x) => (x[0] === x[1] ? x[0] : x[0] + '–' + x[1])).join(', '); };
    const q = order.map((sid) => {
      const s = b.sessions.find((x) => x.id === sid);
      if (!s) return '';
      const ws = b.weeks.filter((w, i) => qs[i].includes(sid)).map((w) => w.n);
      const all = ws.length === b.weeks.length;
      const href = '#/train/' + esc(sid) + (nowQ.includes(sid) ? '' : '?w=' + ws[0]);
      return '<li' + (sid === nx ? ' class="nx"' : '') + '><a href="' + href + '"><b>' + esc(s.name) + '</b> <span>' + esc(s.tag) + (all ? '' : ' · ' + esc(span(ws))) + (s.time ? ' · ' + esc(s.time) : '') + '</span>' + (sid === nx ? '<i>next up</i>' : '') + '</a></li>';
    }).join('');
    const weekDays = (w) => { const q = P.program.queue(w.n), d = P.program.days(w.n); return q.map((sid, i) => { const s = b.sessions.find((x) => x.id === sid); return (d[i] ? d[i] + ' ' : '') + (s ? s.name : sid); }).join(' · '); };
    let h = '<header class="band top"><div class="in"><h2 class="pt1">' + prose(pr.title || b.name) + '</h2>' +
      '<p class="lede">' + prose(pr.lede || '') + '</p>' +
      '<p class="bl pdates">' + esc(b.name || '') + ' · ' + esc(dmy(b.start)) + ' – ' + esc(dmy(b.end)) + ' · now week ' + cur + ' of ' + b.weeks.length + '</p>' +
      '<ol class="pq" aria-label="The queue">' + q + '</ol><p class="cap">' + prose(pr.queue || '') + '</p></div></header>';
    // how the weeks build
    const bd = pr.build || {};
    h += '<section class="band alt"><div class="in"><h2>' + prose(bd.title || 'How the weeks build') + '</h2><p class="sub">' + prose(bd.sub || '') + '</p><div class="ramp">' +
      b.weeks.map((w) => '<div class="wk' + (w.n === cur ? ' now' : '') + '"><h3>Week ' + esc(w.n) + ': ' + esc(w.t) + '</h3><div class="d">' + esc(w.d) + ' · heavy lifts ' + esc(w.h) + ', the rest ' + esc(w.r) + (w.n === cur ? ' · <b>this week</b>' : '') + '</div><p class="wdays">' + esc(weekDays(w)) + '</p><p>' + prose(w.p) + '</p></div>').join('') + '</div></div></section>';
    // no spotter; bad nights + why shorter
    const ns = pr.noSpotter || {}, bn = pr.badNights || {};
    h += '<section class="band"><div class="in two"><div><h2>' + prose(ns.title || 'Training without a spotter') + '</h2><ul class="rules">' + (ns.rules || []).map((r) => '<li>' + prose(r) + '</li>').join('') + '</ul></div>' +
      '<div><h2>' + prose(bn.title || 'Bad nights and missed days') + '</h2><ul class="rules">' + (bn.rules || []).map((r) => '<li>' + prose(r) + '</li>').join('') + '</ul>' +
      (bn.shorter ? '<div class="box"><h3>' + prose(bn.shorterTitle || '') + '</h3><p>' + prose(bn.shorter) + '</p></div>' : '') + '</div></div></section>';
    // volume and what the log showed
    const pv = pr.volume || {}, fd = pr.findings || {};
    const vol = b.volume || [];
    const mx = Math.max(28, ...vol.map((v) => +v.plan || 0));
    const BL = String(pv.beforeLabel || 'Before this block');
    h += '<section class="band alt"><div class="in two"><div><h2>' + prose(pv.title || 'Volume') + '</h2><p class="sub">' + prose(pv.sub || '') + '</p><div class="rows">' +
      vol.map((v) => '<div class="row' + (v.hi ? ' bk' : '') + '"><span>' + esc(v.muscle) + '</span><div class="trk" role="img" aria-label="' + esc(v.muscle + ': ' + v.plan + ' sets a week planned, ' + v.before + ' before') + '"><div class="fill" style="width:' + (v.plan / mx * 100).toFixed(1) + '%"></div><div class="was" style="left:calc(' + (v.before / mx * 100).toFixed(1) + '% - 1px)"></div></div><span class="val" title="Plan: sets a week, weeks 2–' + b.weeks.length + '; was: ' + esc(BL) + ' (block.volume)">' + esc(v.plan) + ' <small>was ' + Math.round(v.before) + '</small></span></div>').join('') +
      '</div><div class="key"><span>This plan, weeks 2–' + b.weeks.length + '</span><span>' + esc(BL) + '</span></div><p class="sub" style="margin-top:14px">' + prose(pv.note || '') + '</p><p class="sub"><a href="#/progress">Sets done each week are on Progress.</a></p></div>' +
      '<div><h2>' + prose(fd.title || 'What the log showed') + '</h2><ol class="find">' + (fd.items || []).map((x) => '<li>' + prose(x) + '</li>').join('') + '</ol>' + (fd.why ? '<p class="sub" style="margin-top:16px">' + prose(fd.why) + '</p>' : '') + '</div></div></section>';
    // morning routine and what changed from the routine before it
    const mo = pr.morning || {};
    h += '<section class="band"><div class="in two"><div><h2>' + prose(mo.title || 'Every morning') + '</h2><p class="sub">' + prose(mo.sub || '') + '</p><ol class="mr">' +
      (b.morning || []).map((m) => { const p = str(m.dose).split('|'); return '<li><span class="h">' + esc(p[0]) + (p[1] ? '<small>' + esc(p[1]) + '</small>' : '') + '</span><div><strong>' + esc(m.name) + '</strong>' + (m.target ? '<span class="tag n">' + esc(m.target) + '</span>' : '') + '<div class="cue">' + prose(m.how) + '</div></div></li>'; }).join('') +
      '</ol><ul class="rules">' + (mo.rules || []).map((r) => '<li>' + prose(r) + '</li>').join('') + '</ul></div>' +
      '<div><h2>' + prose(mo.changesTitle || 'What changed') + '</h2><p class="sub">' + prose(mo.changesSub || '') + '</p><div class="scroll"><table class="stack"><thead><tr><th>' + esc(mo.changesWas || 'Before') + '</th><th>' + esc(mo.changesNow || 'Now') + '</th><th>Why</th></tr></thead><tbody>' +
      (b.morningChanges || []).map((r) => '<tr><td data-l="' + esc(mo.changesWas || 'Before') + '" class="mut">' + prose(r.was) + '</td><td data-l="' + esc(mo.changesNow || 'Now') + '"><strong>' + prose(r.now) + '</strong></td><td data-l="Why">' + prose(r.why) + '</td></tr>').join('') + '</tbody></table></div></div></div></section>';
    el.innerHTML = h;
  }
  function empty() {
    return '<div class="band"><div class="in">' + P.noProgram('sub') + '</div></div>';
  }

  /* ================= Coach ================= */
  function index(path) {
    const x = P.store.get(path);
    return (Array.isArray(x) ? x : []).filter((e) => e && FILE.test(str(e.file))).slice().sort((a, c) => str(c.date).localeCompare(str(a.date)));
  }
  function renderCoach(el) {
    const kind = args[0] === 'cards' || args[0] === 'reviews' ? args[0] : '';
    const file = kind ? str(args[1]) : '';
    if (kind && FILE.test(file)) {
      const text = P.store.get(kind + '/' + file);
      const meta = index(kind + '/index.json').find((e) => e.file === file);
      el.innerHTML = '<div class="band"><div class="in md-wrap"><p><a class="nb back" href="#/plan/coach">← Coach</a></p>' +
        (typeof text === 'string' ? '<p class="bl mdk">' + (kind === 'cards' ? 'Research card' : 'Weekly review') + (meta && meta.date ? ' · ' + esc(dmy(meta.date)) : '') + '</p><article class="md">' + P.md(text) + '</article>'
          : '<h2>Not on this phone yet</h2><p class="sub">' + esc(file) + ' hasn\'t synced to this phone. It comes with the next sync from the data repo.</p>') + '</div></div>';
      return;
    }
    const rv = index('reviews/index.json');
    const cd = index('cards/index.json');
    const row = (k, e) => '<li><a class="crow" href="#/plan/coach/' + k + '/' + encodeURIComponent(e.file) + '"><b>' + esc(e.title || e.file) + '</b><small>' + esc(dmy(e.date)) + (P.store.get(k + '/' + e.file) == null ? ' · not on this phone yet' : '') + '</small></a></li>';
    el.innerHTML = '<div class="band"><div class="in"><h2>Weekly reviews</h2><p class="sub">The Coach\'s review of each week\'s log, newest first.</p>' +
      (rv.length ? '<ul class="clist">' + rv.slice(0, 6).map((e) => row('reviews', e)).join('') + '</ul>' + (rv.length > 6 ? '<details class="cmore"><summary>Older reviews (' + (rv.length - 6) + ')</summary><ul class="clist">' + rv.slice(6).map((e) => row('reviews', e)).join('') + '</ul></details>' : '') : '<p class="sub">No weekly review yet. The first lands here after week 1.</p>') +
      '</div></div><div class="band alt"><div class="in"><h2>Research cards</h2><p class="sub">One card per question researched: the claim, the evidence, how it applies to you.</p>' +
      (cd.length ? '<ul class="clist">' + cd.map((e) => row('cards', e)).join('') + '</ul>' : '<p class="sub">No research cards yet.</p>') + '</div></div>';
  }

  /* ================= Proposals ================= */
  function proposals() {
    return P.store.list('program/proposals/').filter((p) => /\/[^/]+\.json$/.test(p) && !/\.review\.json$/.test(p)).map((p) => {
      const d = P.store.get(p);
      if (!d || typeof d !== 'object') return null;
      const id = p.replace(/^.*\//, '').replace(/\.json$/, '');
      return Object.assign({}, d, { id: id, path: p });
    }).filter(Boolean).sort((a, c) => str(c.start).localeCompare(str(a.start)) || c.id.localeCompare(a.id));
  }
  const revPath = (id) => 'program/proposals/' + id + '.review.json';
  function review(id) {
    const r = P.store.get(revPath(id));
    return {
      status: r && (r.status === 'approved' || r.status === 'not-yet') ? r.status : null,
      comments: r && Array.isArray(r.comments) ? r.comments.filter((c) => c && typeof c === 'object') : [],
      at: r && r.at ? r.at : null,
    };
  }
  /* a comment's ref: '<sid>/<n>', '<sid>' for a whole session, 'block' for a change to the whole block */
  const refOf = (c) => (str(c.sid) ? str(c.sid) + (c.n ? '/' + str(c.n) : '') : 'block');
  function exLine(e, wk) {
    if (!e) return '';
    const sets = wk === 1 && P.progress ? P.progress.planned(e, 1) : e.sets;
    return '<span class="no">' + esc(e.n) + '</span><b>' + esc(e.name) + '</b> <small>' + esc(sets) + ' × ' + esc(e.reps) + '</small>';
  }
  function exDiff(c, p) {
    const d = [];
    if (str(c.name) !== str(p.name)) d.push('was ' + c.name);
    if (+c.sets !== +p.sets) d.push(c.sets + ' → ' + p.sets + ' sets');
    if (str(c.reps) !== str(p.reps)) d.push('reps ' + c.reps + ' → ' + p.reps);
    if (str(c.rest) !== str(p.rest)) d.push('rest ' + c.rest + ' → ' + p.rest);
    if (str(c.start) !== str(p.start)) d.push('start ' + c.start + ' → ' + p.start);
    return d;
  }
  /* rows paired by exercise number n: added, dropped, changed, moved, same */
  function compare(cs, ps) {
    const ce = cs ? cs.ex : [], pe = ps ? ps.ex : [];
    const cm = new Map(ce.map((e) => [e.n, e])), pm = new Map(pe.map((e) => [e.n, e]));
    const commonC = ce.filter((e) => pm.has(e.n)).map((e) => e.n), commonP = pe.filter((e) => cm.has(e.n)).map((e) => e.n);
    const rows = pe.map((p) => {
      const c = cm.get(p.n);
      if (!c) return { k: 'add', p: p };
      const d = exDiff(c, p);
      if (d.length) return { k: 'chg', c: c, p: p, d: d };
      return { k: commonC.indexOf(p.n) !== commonP.indexOf(p.n) ? 'mov' : 'same', c: c, p: p, d: [] };
    });
    ce.forEach((c, i) => {
      if (pm.has(c.n)) return;
      // after the row of the previous current exercise that survives
      let at = 0;
      for (let j = i - 1; j >= 0; j--) { const k = rows.findIndex((r) => (r.c && r.c.n === ce[j].n) || (r.k === 'drop' && r.c.n === ce[j].n)); if (k >= 0) { at = k + 1; break; } }
      rows.splice(at, 0, { k: 'drop', c: c });
    });
    return rows;
  }
  const TAG = { add: 'added', drop: 'dropped', chg: 'changed', mov: 'moved' };
  function renderProposals(el) {
    const all = proposals();
    if (!all.length) {
      el.innerHTML = '<div class="band"><div class="in"><h2>Proposals</h2><p class="sub pnone">No proposal yet. When the Coach has one for the next block, it lands here for you to approve or comment on.</p></div></div>';
      return;
    }
    const pp = all.find((x) => x.id === args[0]) || all[0];
    const cur = P.program && P.program.block;
    const nb = pp.block && Array.isArray(pp.block.sessions) ? pp.block : null;
    const rv = review(pp.id);
    const changes = (Array.isArray(pp.changes) ? pp.changes : []).filter((c) => c && typeof c === 'object');
    const sName = (sid) => { const s = (nb && nb.sessions.find((x) => x.id === sid)) || (cur && cur.sessions.find((x) => x.id === sid)); return s ? s.name : ''; };
    // session order: proposed, then current ones not in it
    const sids = [];
    (nb ? nb.sessions : []).forEach((s) => { if (!sids.includes(s.id)) sids.push(s.id); });
    (cur ? cur.sessions : []).forEach((s) => { if (!sids.includes(s.id)) sids.push(s.id); });
    const status = rv.status === 'approved' ? 'You approved this' + (rv.at ? ' on ' + when(rv.at) : '') + '.' : rv.status === 'not-yet' ? 'You said not yet' + (rv.at ? ' on ' + when(rv.at) : '') + '.' : 'No answer yet.';
    let h = '<header class="band top"><div class="in">' +
      (all.length > 1 ? '<nav class="pchips dark" aria-label="Proposals">' + all.map((x) => '<a href="#/plan/proposals/' + esc(x.id) + '"' + (x.id === pp.id ? ' aria-current="page"' : '') + '>' + esc(x.title || x.id) + '</a>').join('') + '</nav>' : '') +
      '<p class="bl">Proposal from the Coach</p><h2 class="pt1">' + esc(pp.title || pp.id) + '</h2><p class="lede">' + (pp.start ? 'Would start <b>' + esc(dmy(pp.start)) + '</b>. ' : '') + esc(changes.length) + (changes.length === 1 ? ' change' : ' changes') + '. <span id="pp-hst">' + esc(status) + '</span></p></div></header>';
    h += '<section class="band"><div class="in"><div class="md psum">' + P.md(str(pp.summary)) + '</div>';
    // changes grouped by session
    const groups = [];
    const gi = {};
    changes.forEach((c, i) => { const k = sids.includes(str(c.sid)) ? str(c.sid) : ''; if (!(k in gi)) { gi[k] = groups.length; groups.push({ sid: k, items: [] }); } groups[gi[k]].items.push({ c: c, i: i }); });
    groups.sort((a, c) => (a.sid === '' ? 99 : sids.indexOf(a.sid)) - (c.sid === '' ? 99 : sids.indexOf(c.sid)));
    h += '<h2 class="ph2">What changes</h2>' + (groups.length ? groups.map((g) => '<h3 class="ph3">' + esc(g.sid ? sName(g.sid) || g.sid : 'Whole block') + '</h3><ul class="pchg">' + g.items.map(({ c, i }) => {
      const card = str(c.card).replace(/^cards\//, '');
      const cardOk = FILE.test(card);
      return '<li id="pc-' + i + '"><p><span class="tag' + (c.kind === 'drop' ? '' : ' n') + '">' + esc(KIND[c.kind] || 'Other') + '</span>' + (c.n ? '<span class="no">' + esc(c.n) + '</span>' : '') + '<b>' + esc(c.what) + '</b></p>' +
        (c.why ? '<p class="why">' + esc(c.why) + '</p>' : '') +
        '<p class="cact">' + (cardOk ? '<a class="nb" href="#/plan/coach/cards/' + encodeURIComponent(card) + '">Research card</a>' : '') + '<button type="button" class="nb" data-ref="' + esc(refOf(c)) + '">Comment on this</button></p></li>';
    }).join('') + '</ul>').join('') : '<p class="sub">No changes listed.</p>');
    // side by side
    if (nb) {
      h += '<h2 class="ph2">Session by session</h2><p class="sub">Now on the left, proposed on the right, matched by exercise number; sets are weeks 2 onward.</p>';
      sids.forEach((sid) => {
        const cs = cur ? cur.sessions.find((s) => s.id === sid) : null, ps = nb.sessions.find((s) => s.id === sid);
        const rows = compare(cs, ps);
        const n = rows.filter((r) => r.k !== 'same').length;
        h += '<div class="cmpw"><h3 class="ph3">' + esc(sName(sid) || sid) + (ps ? ' <small>' + esc(ps.tag || '') + '</small>' : ' <small>dropped</small>') + (cs ? '' : ' <span class="tag">New session</span>') + ' <small class="cmpn">' + (n ? n + (n === 1 ? ' difference' : ' differences') : 'no change') + '</small></h3>' +
          '<div class="cmp" role="table" aria-label="' + esc((sName(sid) || sid) + ': now and proposed') + '"><div class="cmr cmh" role="row"><span role="columnheader">Now</span><span role="columnheader">Proposed</span></div>' +
          rows.map((r) => '<div class="cmr ' + r.k + '" role="row"><span role="cell">' + (r.c ? exLine(r.c) : '<i class="none">—</i>') + (r.k === 'drop' ? '<em class="ck">dropped</em>' : '') + '</span><span role="cell">' + (r.p ? exLine(r.p) : '<i class="none">—</i>') + (TAG[r.k] && r.k !== 'drop' ? '<em class="ck">' + TAG[r.k] + '</em>' : '') + (r.d && r.d.length ? '<small class="dx">' + esc(r.d.join(' · ')) + '</small>' : '') + '</span></div>').join('') + '</div></div>';
      });
    } else h += '<p class="sub">This proposal has no full block to compare.</p>';
    h += '</div></section>';
    // the answer
    const canWrite = PID.test(pp.id) && P.store.writable(revPath(pp.id));
    const refs = changes.map((c) => ({ v: refOf(c), t: (sName(str(c.sid)) || 'Whole block') + (c.n ? ' ' + c.n : '') + ' · ' + (KIND[c.kind] || 'Other') + ': ' + str(c.what) }));
    const refT = (v) => { const r = refs.find((x) => x.v === v); return r ? r.t : v; };
    h += '<section class="band alt" id="pp-review"><div class="in"><h2>Your answer</h2>' +
      (canWrite ? '' : '<p class="sub warn">This proposal\'s file name can\'t take an answer (lower-case letters, digits and dashes only). Tell the Coach.</p>') +
      '<div class="weeks pans" role="group" aria-label="Your answer"><button type="button" data-st="approved" aria-pressed="' + (rv.status === 'approved') + '"' + (canWrite ? '' : ' disabled') + '>Approve<span>Start it on ' + esc(pp.start ? dmy(pp.start) : 'the date above') + '</span></button><button type="button" data-st="not-yet" aria-pressed="' + (rv.status === 'not-yet') + '"' + (canWrite ? '' : ' disabled') + '>Not yet<span>Tell the Coach what to change</span></button>' +
      (rv.status ? '<button type="button" data-st="" class="pclr"' + (canWrite ? '' : ' disabled') + '>Clear my answer<span>Back to no answer</span></button>' : '') + '</div>' +
      '<p class="sub" id="pp-st" role="status">' + esc(flash.st || status) + '</p>' +
      '<label class="f" for="pp-ref">About<select id="pp-ref" class="psel"' + (canWrite ? '' : ' disabled') + '><option value="">The whole proposal</option>' + refs.map((r) => '<option value="' + esc(r.v) + '"' + (draft.ref && draft.ref === r.v ? ' selected' : '') + '>' + esc(r.t) + '</option>').join('') + '</select></label>' +
      '<label class="f pcom" for="pp-c">Comment<textarea id="pp-c" maxlength="1000" rows="3" placeholder="What you\'d change, or a question for the Coach"' + (canWrite ? '' : ' disabled') + '>' + esc(draft.text) + '</textarea></label>' +
      '<p class="foot pfoot"><button type="button" class="done" id="pp-add"' + (canWrite ? '' : ' disabled') + '>Add comment</button><span class="ss" id="pp-cst" role="status">' + esc(flash.c) + '</span></p>' +
      '<h3 class="ph3">Comments</h3>' + (rv.comments.length ? '<ol class="nlog">' + rv.comments.map((c) => '<li><strong>' + esc(c.ref ? refT(c.ref) : 'The whole proposal') + '</strong><span class="lt">' + esc(c.at ? when(c.at) : '') + '</span><div>' + esc(c.text) + '</div></li>').join('') + '</ol>' : '<p class="sub">None yet.</p>') +
      '<p class="src">Your answer and comments are saved on this phone, then synced to the data repo, where the Coach reads them.</p></div></section>';
    el.innerHTML = h;
    el.dataset.pid = pp.id;
  }
  function writeReview(id, fn, msg) {
    const path = revPath(id);
    if (!PID.test(id) || !P.store.writable(path)) return Promise.reject(new Error('not writable'));
    const r = review(id);
    fn(r);
    r.at = Date.now();
    return P.store.put(path, { status: r.status, comments: r.comments, at: r.at }, msg);
  }

  /* ================= Share ================= */
  function files() {
    const out = {};
    P.store.list('').forEach((p) => { const d = P.store.get(p); if (d !== null && d !== undefined) out[p] = d; });
    return out;
  }
  const SHARE = {};
  function renderShare(el) {
    const b = P.program && P.program.block;
    if (!b || !P.progress) { el.innerHTML = empty(); return; }
    const sum = P.progress.summary(), txt = P.progress.logText(), csv = P.progress.csv();
    const base = (b.id || 'block');
    SHARE.summary = { title: (b.name || 'Training') + ': summary for the trainer', text: sum, name: base + '-summary.txt', type: 'text/plain' };
    SHARE.log = { title: (b.name || 'Training') + ': the log', text: txt, name: base + '-log.txt', type: 'text/plain' };
    SHARE.csv = { title: (b.name || 'Training') + ': the log (CSV)', text: csv, name: base + '-log.csv', type: 'text/csv' };
    const n = Math.max(0, csv.split('\r\n').length - 2);
    const canShare = typeof navigator.share === 'function';
    const btns = (k) => '<p class="foot sbtn">' + (canShare ? '<button type="button" class="done" data-sh="' + k + '">Share</button>' : '') + '<button type="button" class="nb" data-cp="' + k + '">Copy</button><button type="button" class="nb" data-dl="' + k + '">Download</button><span class="ss" id="sh-' + k + '" role="status"></span></p>';
    const nf = Object.keys(files()).length;
    el.innerHTML = '<div class="band"><div class="in"><h2>Trainer summary</h2><p class="sub">The block, sessions per week, the hand-back numbers with your best logged, and each lift\'s best and last set. Plain text.</p>' +
      '<pre class="shr" tabindex="0" aria-label="Trainer summary">' + esc(sum) + '</pre>' + btns('summary') + '</div></div>' +
      '<div class="band alt"><div class="in"><h2>Full log as text</h2><p class="sub">Every set and note, in week and session order.</p>' +
      (txt ? '<pre class="shr" tabindex="0" aria-label="Full log">' + esc(txt) + '</pre>' : '<p class="sub">Nothing logged yet.</p>') + btns('log') + '</div></div>' +
      '<div class="band"><div class="in"><h2>Full log as CSV</h2><p class="sub">One row per set (' + n + (n === 1 ? ' row' : ' rows') + '): date, week, session, n, exercise, variant, unit, set, weight, reps, note. For a spreadsheet.</p>' +
      '<pre class="shr small" tabindex="0" aria-label="CSV preview">' + esc(csv.split('\r\n').slice(0, 6).join('\n') + (n > 5 ? '\n…' : '')) + '</pre>' + btns('csv') + '</div></div>' +
      '<div class="band alt"><div class="in"><h2>Backup</h2><p class="sub">Every file on this phone (' + nf + '), as one JSON file: the log, days, food, the program. There is no restore here; to restore, ask the Coach.</p>' +
      '<p class="foot sbtn"><button type="button" class="done" id="sh-backup">Download backup</button><span class="ss" id="sh-bst" role="status"></span></p></div></div>';
  }
  function download(name, type, body) {
    const url = URL.createObjectURL(new Blob([body], { type: type + ';charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = name; a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function shareIt(o) {
    try {
      if (typeof File === 'function' && navigator.canShare) {
        const f = new File([o.text], o.name, { type: o.type });
        if (navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: o.title }); return 'shared'; }
      }
      await navigator.share({ title: o.title, text: o.text });
      return 'shared';
    } catch (e) {
      return e && e.name === 'AbortError' ? 'cancelled' : 'failed';
    }
  }
  async function copyIt(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { return false; }
  }
  function backup() {
    return { exportedAt: new Date().toISOString(), files: files() };
  }

  /* ================= frame ================= */
  function renderSub(name) {
    const el = $('pl-' + name);
    if (!el) return;
    try {
      if (name === 'block') renderBlock(el);
      else if (name === 'coach') renderCoach(el);
      else if (name === 'proposals') renderProposals(el);
      else if (name === 'share') renderShare(el);
      else if (name === 'library') {
        if (!libDone) {
          libDone = true;
          el.innerHTML = '<div class="band"><div class="in"><h2>Exercise library</h2><p class="sub">Every exercise with photos, plus the ones you added. Tap one for its sheet.</p><div id="pl-lib"></div></div></div>';
          if (P.library && P.library.browse) P.library.browse($('pl-lib')); else $('pl-lib').innerHTML = '<p class="sub">The library isn\'t loaded.</p>';
        }
      }
    } catch (e) {
      console.error(e);
      el.innerHTML = '<div class="band"><div class="in"><p class="sub">This part couldn\'t be shown. The data may be in an unexpected shape.</p></div></div>';
    }
    dirty[name] = false;
  }
  const typing = () => { const a = document.activeElement; return !!(a && root && root.contains(a) && /^(TEXTAREA|INPUT|SELECT)$/.test(a.tagName)); };
  let timer = 0;
  function changed() {
    Object.keys(dirty).forEach((k) => { dirty[k] = true; });
    clearTimeout(timer);
    timer = setTimeout(() => { if (P.currentTab() === 'plan' && !typing() && sub !== 'library') renderSub(sub); }, 250);
  }

  function mount(el) {
    root = el;
    el.innerHTML = '<nav class="pchips band" aria-label="Plan">' + SUBS.map((s) => '<a href="#/plan/' + s[0] + '" data-sub="' + s[0] + '">' + s[1] + '</a>').join('') + '</nav>' +
      SUBS.map((s) => '<div class="psub" id="pl-' + s[0] + '" hidden></div>').join('');
    el.addEventListener('click', onClick);
    el.addEventListener('input', (e) => { if (e.target.id === 'pp-c') draft.text = e.target.value; });
    el.addEventListener('change', (e) => { if (e.target.id === 'pp-ref') draft.ref = e.target.value; });
    el.addEventListener('focusout', () => { setTimeout(() => { if (!typing() && dirty[sub] && sub === 'proposals' && P.currentTab() === 'plan') renderSub(sub); }, 0); });
    P.store.on('program/', changed);
    P.store.on('cards/', changed);
    P.store.on('reviews/', changed);
    P.store.on('log/', () => { dirty.share = true; dirty.block = true; if (sub === 'share' || sub === 'block') changed(); });
    P.store.ready.then(changed);
  }
  /* our own write: render now and drop the re-render the store change scheduled, so focus and the message stay */
  function rerenderNow() { renderSub('proposals'); clearTimeout(timer); }
  async function onClick(e) {
    const t = e.target;
    const st = t.closest('[data-st]');
    if (st && !st.disabled) {
      const id = $('pl-proposals').dataset.pid;
      const v = st.dataset.st || null;
      try {
        await writeReview(id, (r) => { r.status = v; }, 'review ' + id + ' ' + (v || 'cleared'));
        flash = { st: (v === 'approved' ? 'Approved. ' : v === 'not-yet' ? 'Marked not yet. ' : 'Answer cleared. ') + 'Saved on this phone; it syncs to the Coach.', c: '' };
        rerenderNow();
        const f = P.$('#pl-proposals [data-st="' + (v || 'approved') + '"]'); if (f) f.focus();
      } catch (err) {
        /* the store keeps a refused write in memory and still syncs it: say so instead of asking for a retry */
        flash = { st: review(id).status === v ? 'Not saved on this phone (storage problem). The app is holding it and syncs it when it can; the header shows the state.' : 'Couldn\'t save on this phone. Try again.', c: '' };
        rerenderNow();
      }
      return;
    }
    if (t.closest('#pp-add')) {
      const ta = $('pp-c'), ref = $('pp-ref'), out = $('pp-cst');
      const text = ta.value.trim();
      if (!text) { out.textContent = 'Type a comment first.'; ta.focus(); return; }
      const id = $('pl-proposals').dataset.pid;
      const at = Date.now();
      const c = { id: 'c' + at.toString(36) + Math.random().toString(36).slice(2, 6), at: at, text: text.slice(0, 1000) };
      if (ref.value) c.ref = ref.value;
      try {
        await writeReview(id, (r) => { r.comments = r.comments.concat([c]); }, 'review ' + id + ' comment');
        draft = { text: '', ref: '' };
        flash = { st: '', c: 'Comment saved on this phone; it syncs to the Coach.' };
        rerenderNow();
        const b2 = $('pp-add'); if (b2) b2.focus();
      } catch (err) {
        const held = review(id).comments.some((x) => x.id === c.id);
        if (held) draft = { text: '', ref: '' }; else draft.text = text;
        flash = { st: '', c: held ? 'Not saved on this phone (storage problem). The app is holding it and syncs it when it can; the header shows the state.' : 'Couldn\'t save on this phone. What you typed is still here; try again.' };
        rerenderNow();
      }
      return;
    }
    const rb = t.closest('[data-ref]');
    if (rb) {
      const sel = $('pp-ref');
      if (sel) { sel.value = rb.dataset.ref; draft.ref = sel.value; }
      const ta = $('pp-c');
      if (ta) { ta.scrollIntoView({ block: 'center' }); ta.focus(); }
      return;
    }
    const k = (t.closest('[data-sh]') || {}).dataset;
    if (k && k.sh && SHARE[k.sh]) {
      const o = SHARE[k.sh], out = $('sh-' + k.sh);
      const r = await shareIt(o);
      if (r === 'failed') { const ok = await copyIt(o.text); out.textContent = ok ? 'Sharing isn\'t available here; copied instead.' : 'Sharing isn\'t available here. Use Download.'; } else out.textContent = r === 'shared' ? 'Shared.' : '';
      return;
    }
    const cp = (t.closest('[data-cp]') || {}).dataset;
    if (cp && cp.cp && SHARE[cp.cp]) {
      const ok = await copyIt(SHARE[cp.cp].text);
      $('sh-' + cp.cp).textContent = ok ? 'Copied.' : 'Copy was blocked here. Use Download, or select the text above.';
      return;
    }
    const dl = (t.closest('[data-dl]') || {}).dataset;
    if (dl && dl.dl && SHARE[dl.dl]) {
      const o = SHARE[dl.dl];
      download(o.name, o.type, o.text);
      $('sh-' + dl.dl).textContent = 'Downloaded ' + o.name + '.';
      return;
    }
    if (t.closest('#sh-backup')) {
      const data = backup();
      download('plateful-backup-' + P.dayKey() + '.json', 'application/json', JSON.stringify(data, null, 1));
      $('sh-bst').textContent = 'Downloaded ' + Object.keys(data.files).length + ' files. To restore, ask the Coach.';
    }
  }

  P.tab('plan', {
    title: 'Plan',
    mount: mount,
    show(el, a) {
      const p = (a && a.path) || [];
      const name = SUBS.some((s) => s[0] === p[0]) ? p[0] : 'block';
      if (p[0] !== name) P.go('#/plan/' + name, { replace: true });
      const nargs = p.slice(1);
      const same = name === sub && nargs.join('/') === args.join('/');
      sub = name; args = nargs;
      P.$$('.pchips[aria-label="Plan"] a', el).forEach((x) => { if (x.dataset.sub === name) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
      SUBS.forEach((s) => { const v = $('pl-' + s[0]); if (v) v.hidden = s[0] !== name; });
      if (!same || dirty[name] || ($('pl-' + name) && !$('pl-' + name).firstChild)) renderSub(name);
      if (!same) { window.scrollTo(0, 0); flash = { st: '', c: '' }; }
    },
  });

  /* for tests */
  P.plan = { backup: backup, proposals: proposals, review: review, compare: compare, share: () => SHARE };
})();
