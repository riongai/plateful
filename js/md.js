/* P.md(text) → safe HTML, for research cards, weekly reviews and proposal summaries.
   Everything is escaped first; markup is then built only from the escaped text. Supported: headings (# → h2,
   ## → h3, ###+ → h4), paragraphs, **bold** / __bold__, *italic* / _italic_, `inline code`, fenced code,
   [links](http…) (http and https only, new tab, rel=noopener), ul/ol with one nesting level, pipe tables
   (stacked on phones like the page's tables) and > blockquotes. Raw HTML in the source is shown as text. */
(function () {
  'use strict';
  const P = window.P;
  const esc = P.esc;

  /* ---- inline: code spans and links become placeholders so emphasis can't reach inside them ---- */
  function inline(src) {
    const keep = [];
    const hold = (html) => '\u0000' + (keep.push(html) - 1) + '\u0000';
    let s = String(src == null ? '' : src);
    // code spans, on the raw text so their content is shown verbatim
    s = s.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (m, ticks, code) => hold('<code>' + esc(code.trim()) + '</code>'));
    // split around placeholders, escape the rest
    s = s.split(/(\u0000\d+\u0000)/).map((part) => (/^\u0000\d+\u0000$/.test(part) ? part : esc(part))).join('');
    // links: [text](url) on escaped text; only http(s)
    s = s.replace(/\[([^\]\u0000]+)\]\(\s*([^()\s]+)\s*\)/g, (m, text, url) => {
      if (!/^https?:\/\//i.test(url)) return text; // other schemes: keep the words, drop the link
      return hold('<a href="' + url + '" target="_blank" rel="noopener">' + emph(text) + '</a>');
    });
    s = emph(s);
    return s.replace(/\u0000(\d+)\u0000/g, (m, i) => keep[+i]);
  }
  function emph(s) {
    return s
      .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<b>$1</b>')
      .replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?!\w)/g, '$1<b>$2</b>')
      .replace(/(^|[^*\w])\*(?=[^\s*])([^*]*?[^\s*])\*(?!\*)/g, '$1<i>$2</i>')
      .replace(/(^|[^\w])_(?=[^\s_])([^_]*?[^\s_])_(?!\w)/g, '$1<i>$2</i>');
  }

  /* ---- blocks ---- */
  const RE = {
    blank: /^\s*$/,
    head: /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/,
    fence: /^\s{0,3}(```|~~~)/,
    quote: /^\s{0,3}>\s?(.*)$/,
    item: /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/,
    hr: /^\s{0,3}([-*_])(\s*\1){2,}\s*$/,
    sep: /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/,
  };
  const isRow = (l) => l.indexOf('|') >= 0;
  function cells(l) {
    let t = l.trim();
    if (t.charAt(0) === '|') t = t.slice(1);
    if (t.charAt(t.length - 1) === '|' && t.charAt(t.length - 2) !== '\\') t = t.slice(0, -1);
    // split on | that isn't escaped as \| (no look-behind: older iOS Safari lacks it)
    const out = [];
    let c = '';
    for (let j = 0; j < t.length; j++) {
      if (t[j] === '\\' && t[j + 1] === '|') { c += '|'; j++; } else if (t[j] === '|') { out.push(c.trim()); c = ''; } else c += t[j];
    }
    out.push(c.trim());
    return out;
  }

  function list(lines, i) {
    // one list (ordered or not) starting at lines[i]; one nesting level; indented continuation lines join the item
    const first = RE.item.exec(lines[i]);
    const ordered = /\d/.test(first[2]);
    const base = first[1].length;
    const items = [];
    let cur = null;
    let sub = null; // {ordered, items: [text]}
    for (; i < lines.length; i++) {
      const l = lines[i];
      if (RE.blank.test(l)) {
        // a blank line ends the list unless the next line is another item of it
        const nx = lines[i + 1];
        const m2 = nx != null ? RE.item.exec(nx) : null;
        if (m2 && m2[1].length >= base) continue;
        break;
      }
      const m = RE.item.exec(l);
      if (m && m[1].length <= base + 1) {
        if (/\d/.test(m[2]) !== ordered && m[1].length <= base) break; // a different kind of list starts
        cur = { text: m[3], sub: null };
        items.push(cur);
        sub = null;
        continue;
      }
      if (m && cur && m[1].length >= base + 2) {
        if (!sub) { sub = { ordered: /\d/.test(m[2]), items: [] }; cur.sub = sub; }
        sub.items.push(m[3]);
        continue;
      }
      if (cur && /^\s+\S/.test(l)) {
        // continuation of the item (or of its last sub-item)
        if (sub && sub.items.length) sub.items[sub.items.length - 1] += ' ' + l.trim(); else cur.text += ' ' + l.trim();
        continue;
      }
      if (cur && !RE.head.test(l) && !RE.quote.test(l) && !RE.fence.test(l) && !(isRow(l) && RE.sep.test(lines[i + 1] || ''))) {
        // lazy continuation (no indent)
        if (sub && sub.items.length) sub.items[sub.items.length - 1] += ' ' + l.trim(); else cur.text += ' ' + l.trim();
        continue;
      }
      break;
    }
    const tag = ordered ? 'ol' : 'ul';
    const html = '<' + tag + '>' + items.map((it) => '<li>' + inline(it.text) +
      (it.sub ? '<' + (it.sub.ordered ? 'ol' : 'ul') + '>' + it.sub.items.map((t) => '<li>' + inline(t) + '</li>').join('') + '</' + (it.sub.ordered ? 'ol' : 'ul') + '>' : '') +
      '</li>').join('') + '</' + tag + '>';
    return { html: html, next: i };
  }

  function table(lines, i) {
    const head = cells(lines[i]);
    const align = cells(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : ''));
    i += 2;
    const rows = [];
    for (; i < lines.length && isRow(lines[i]) && !RE.blank.test(lines[i]); i++) rows.push(cells(lines[i]));
    const al = (j) => (align[j] ? ' style="text-align:' + align[j] + '"' : '');
    const html = '<div class="scroll"><table class="stack md-t"><thead><tr>' + head.map((h, j) => '<th' + al(j) + '>' + inline(h) + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map((r) => '<tr>' + head.map((h, j) => '<td data-l="' + esc(h.replace(/[*_`]/g, '')) + '"' + al(j) + '>' + inline(r[j] || '') + '</td>').join('') + '</tr>').join('') +
      '</tbody></table></div>';
    return { html: html, next: i };
  }

  function blocks(lines, depth) {
    const out = [];
    let para = [];
    const endPara = () => { if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } };
    let i = 0;
    while (i < lines.length) {
      const l = lines[i];
      if (RE.blank.test(l)) { endPara(); i++; continue; }
      let m;
      if ((m = RE.fence.exec(l))) {
        endPara();
        const close = m[1];
        const code = [];
        i++;
        while (i < lines.length && !new RegExp('^\\s{0,3}' + close.replace(/[`~]/g, '\\$&')).test(lines[i])) code.push(lines[i++]);
        i++;
        out.push('<pre><code>' + esc(code.join('\n')) + '</code></pre>');
        continue;
      }
      if ((m = RE.head.exec(l))) {
        endPara();
        const lv = Math.min(4, m[1].length + 1);
        out.push('<h' + lv + '>' + inline(m[2]) + '</h' + lv + '>');
        i++;
        continue;
      }
      if (RE.hr.test(l) && !para.length) { out.push('<hr>'); i++; continue; }
      if (RE.quote.test(l)) {
        endPara();
        const q = [];
        while (i < lines.length && (m = RE.quote.exec(lines[i]))) { q.push(m[1]); i++; }
        out.push('<blockquote>' + (depth < 2 ? blocks(q, depth + 1) : '<p>' + inline(q.join(' ')) + '</p>') + '</blockquote>');
        continue;
      }
      if (RE.item.test(l) && !(para.length && /^\s*\d/.test(l) && !/^\s*1[.)]/.test(l))) {
        endPara();
        const r = list(lines, i);
        out.push(r.html);
        i = r.next;
        continue;
      }
      if (isRow(l) && i + 1 < lines.length && RE.sep.test(lines[i + 1]) && isRow(lines[i + 1])) {
        endPara();
        const r = table(lines, i);
        out.push(r.html);
        i = r.next;
        continue;
      }
      para.push(l.trim());
      i++;
    }
    endPara();
    return out.join('');
  }

  P.md = function (text) {
    const lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').replace(/\u0000/g, '').split('\n');
    return blocks(lines, 0);
  };
  /* the block's prose fields: only <b> and <i> survive, everything else is escaped */
  P.prose = function (s) {
    return esc(s).replace(/&lt;(\/?)(b|i)&gt;/g, '<$1$2>');
  };
})();
