// Markdown → plain HTML for pasting into rich editors (Google Docs, Notion,
// Gmail). Unlike md.js (the panel renderer) it keeps raw HTML lines (formatting
// tags only, see safeTag), so
// styled tables or aligned paragraphs can be mixed in. Extras: "||" (no space)
// merges a table cell into the one before it, ![alt](url =300x200) sizes an
// image, a line "\pagebreak" becomes <!--pagebreak--> for callers to split on, and
// each line is its own paragraph (no soft wrap).

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// HTML mixed into the markdown passes through only as the tags a rich editor
// keeps (what the gdocs prompt promises: b i u s, links, headings, lists, tables,
// images, styled spans and paragraphs) with harmless attributes. Anything else in
// angle brackets is text: Vec<String>, "a<b and c>d", "<name>" used to vanish as
// unknown HTML. <https://…> and <me@x.com> are autolinks.
const PAIRED = new Set('a abbr b big cite code del em font i ins kbd mark q s small span strike strong sub sup u'.split(' '));
const VOID = new Set(['br', 'hr', 'img', 'wbr', 'col']);
const BLOCKS = new Set('blockquote caption center colgroup div h1 h2 h3 h4 h5 h6 li ol p pre table tbody td tfoot th thead tr ul'.split(' '));
const KEEP_ATTR = new Set('align alt bgcolor border cellpadding cellspacing color colspan dir face height href lang reversed rowspan size span src start style title type valign value width'.split(' '));
// Real attributes we drop (scripts, ids, classes); any other word makes the "tag" text.
const DROP_ATTR = /^(?:on[a-z]+|data-[\w-]+|aria-[\w-]+|id|class|name|role|target|rel|tabindex|hidden|contenteditable|draggable|srcset|sizes|loading|decoding|referrerpolicy|crossorigin|nowrap|scope|headers|summary|frame|rules|char|charoff|abbr|axis|cite|datetime|translate|spellcheck|accesskey)$/i;
// Past the last character there is (&#x110000;) fromCodePoint throws.
const charOf = (n) => String.fromCodePoint(n > 0 && n <= 0x10FFFF ? n : 32);
const decodeEnt = (v) => v.replace(/&#x([0-9a-f]+);?/gi, (_, h) => charOf(parseInt(h, 16)))
  .replace(/&#(\d+);?/g, (_, d) => charOf(+d))
  .replace(/&(colon|tab|newline|amp|lpar|rpar);/gi, (_, n) => ({ colon: ':', tab: '\t', newline: '\n', amp: '&', lpar: '(', rpar: ')' })[n.toLowerCase()]);
// A link or image address with a scheme must be a web, mail or phone one (images: web or raster data).
export function safeUrl(v, img = false) {
  const plain = decodeEnt(String(v ?? '')).replace(/[\u0000- \u007f-\u009f]/g, '');
  if (!/^[a-z][\w+.-]*:/i.test(plain)) return true;
  return img ? /^(?:https?:|data:image\/(?:png|jpe?g|gif|webp|bmp);)/i.test(plain) : /^(?:https?|mailto|tel):/i.test(plain);
}
const safeStyle = (v) => !/expression\s*\(|url\s*\(|javascript:|vbscript:|behavior\s*:|-moz-binding|@import|[<>]/i.test(decodeEnt(v).replace(/\\/g, ''));
const attrVal = (v) => v.replace(/&(?!#?\w+;)/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ATTR = /\s*([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/y;

// One "<…>" token → { name, close, html } when it is a tag we keep, else null.
export function safeTag(t) {
  const m = /^<(\/?)([a-z][a-z0-9]*)((?:\s[^<>]*?)?)\s*(\/?)>$/i.exec(t);
  if (!m) return null;
  const close = !!m[1], name = m[2].toLowerCase();
  if (!PAIRED.has(name) && !VOID.has(name) && !BLOCKS.has(name)) return null;
  if (close) return m[3].trim() || m[4] ? null : { name, close, html: `</${name}>` };
  const src = m[3];
  const kept = [];
  ATTR.lastIndex = 0;
  while (ATTR.lastIndex < src.length) {
    const at = ATTR.lastIndex;
    const a = ATTR.exec(src);
    if (!a || ATTR.lastIndex === at) { if (/^\s*$/.test(src.slice(at))) break; return null; }
    const key = a[1].toLowerCase(), val = a[2] ?? a[3] ?? a[4];
    if (DROP_ATTR.test(key)) continue;
    if (!KEEP_ATTR.has(key)) return null; // "a<b and c>d" is prose, not a bold tag
    if (val == null) { if (key === 'reversed') kept.push(key); continue; }
    if ((key === 'href' || key === 'src') && !safeUrl(val, key === 'src')) continue;
    if (key === 'style' && !safeStyle(val)) continue;
    kept.push(`${key}="${attrVal(val)}"`);
  }
  return { name, close, html: `<${name}${kept.length ? ' ' + kept.join(' ') : ''}>` };
}
const SAFE_COMMENT = /^<!--(?!-?>)[^<>]*?-->$/;
const TOKEN = /<!--[\s\S]*?-->|<\/?[a-z][^<>]*>/gi;
const AUTOLINK = /<((?:https?|mailto|tel):[^\s<>]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)>/gi;

// Kept tags in a raw HTML block, everything else escaped. Inline (paired) needs
// every kept opening tag to have its closing tag in the same text: "Box<B>" is a type.
function cleanHtml(s, paired, stash = (h) => h) {
  const toks = [];
  for (const m of s.matchAll(TOKEN)) {
    const t = m[0];
    const tag = t.startsWith('<!--') ? (SAFE_COMMENT.test(t) ? { name: '!', html: t } : null) : safeTag(t);
    toks.push({ at: m.index, end: m.index + t.length, tag });
  }
  if (paired) {
    const open = {};
    for (const k of toks) {
      const g = k.tag;
      if (!g || g.name === '!' || VOID.has(g.name)) continue;
      if (!g.close) { (open[g.name] ||= []).push(k); k.tag = null; k.wait = g; continue; }
      const o = open[g.name]?.pop();
      if (o) o.tag = o.wait; else k.tag = null;
    }
  }
  let out = '', last = 0;
  const text = (x) => (paired ? x : x.replace(/</g, '&lt;').replace(/>/g, '&gt;'));
  for (const k of toks) {
    out += text(s.slice(last, k.at)) + (k.tag ? stash(k.tag.html) : text(s.slice(k.at, k.end)));
    last = k.end;
  }
  return out + text(s.slice(last));
}

function inline(s) {
  const keep = [];
  const stash = (h) => `\u0000${keep.push(h) - 1}\u0000`;
  s = s.replace(/`([^`\n]+)`/g, (_, c) => stash(`<code>${esc(c)}</code>`));
  s = s.replace(AUTOLINK, (_, u) => {
    const href = /^[a-z][\w+.-]*:/i.test(u) ? u : `mailto:${u}`;
    return stash(`<a href="${esc(href)}">`) + stash(esc(u)) + stash('</a>');
  });
  s = cleanHtml(s, true, stash);
  s = s.replace(/!\[([^\]]*)\]\((\S+?)(?:\s+"([^"]*)")?(?:\s+=(\d*)x(\d*))?\)/g, (_, alt, src, title, w, h) => (!safeUrl(src, true) ? alt :
    stash(`<img src="${esc(src)}" alt="${esc(alt)}"${title ? ` title="${esc(title)}"` : ''}${w ? ` width="${w}"` : ''}${h ? ` height="${h}"` : ''}>`)));
  s = s.replace(/\[([^\]]+)\]\((\S+?)\)/g, (_, t, u) => (safeUrl(u) ? stash(`<a href="${esc(u)}">`) + t + stash('</a>') : t));
  s = esc(s)
    .replace(/\*\*\*([^*]+)\*\*\*/g, '<b><i>$1</i></b>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/__([^_]+)__/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<i>$2</i>')
    .replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, '$1<i>$2</i>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>')
    .replace(/==([^=]+)==/g, '<mark>$1</mark>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i]);
}

// A line that opens with a tag we keep (or a comment) starts a raw HTML block.
const rawStart = (l) => {
  const m = /^\s*(<!--[\s\S]*?-->|<\/?[a-z][^<>]*>)/i.exec(l);
  return !!m && (m[1].startsWith('<!--') ? SAFE_COMMENT.test(m[1]) : !!safeTag(m[1]));
};

// "| a || b |" → [{ text: 'a', span: 2 }, { text: 'b', span: 1 }]
function cells(row) {
  let r = row.trim();
  if (r.startsWith('|')) r = r.slice(1);
  if (r.endsWith('|') && !r.endsWith('\\|')) r = r.slice(0, -1);
  const out = [];
  for (const part of r.split(/(?<!\\)\|/)) {
    if (part === '' && out.length) { out[out.length - 1].span++; continue; }
    out.push({ text: part.trim().replace(/\\\|/g, '|'), span: 1 });
  }
  return out;
}

const isTableSep = (l) => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(l) && l.includes('|');
const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

export function mdToHtml(src) {
  const lines = String(src ?? '').replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    if (/^\s*\\pagebreak\s*$/.test(l)) { out.push('<!--pagebreak-->'); i++; continue; }
    const fence = l.match(/^\s*```/);
    if (fence) {
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }
    // Raw HTML block: through the next blank line.
    if (rawStart(l)) {
      const buf = [];
      while (i < lines.length && lines[i].trim()) buf.push(lines[i++]);
      out.push(cleanHtml(buf.join('\n'), false));
      continue;
    }
    const h = l.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) { out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(l)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${mdToHtml(buf.join('\n'))}</blockquote>`);
      continue;
    }
    if (l.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const align = cells(lines[i + 1]).map((c) => (/^:-+:$/.test(c.text) ? 'center' : /-:$/.test(c.text) ? 'right' : ''));
      const row = (r, tagName) => {
        let col = 0;
        return '<tr>' + cells(r).map((c) => {
          const a = align[col];
          col += c.span;
          const attrs = (c.span > 1 ? ` colspan="${c.span}"` : '') + (a ? ` style="text-align:${a}"` : '');
          return `<${tagName}${attrs}>${tagName === 'th' ? `<b>${inline(c.text)}</b>` : inline(c.text)}</${tagName}>`;
        }).join('') + '</tr>';
      };
      const body = [row(l, 'th')];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) body.push(row(lines[i++], 'td'));
      out.push(`<table border="1" width="100%" style="border-collapse:collapse;width:100%">${body.join('')}</table>`);
      continue;
    }
    if (LIST.test(l)) {
      // Nested lists by indentation.
      const stack = [];
      let html = '';
      while (i < lines.length && (LIST.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && stack.length))) {
        const m = lines[i].match(LIST);
        if (!m) { html += ' ' + inline(lines[i].trim()); i++; continue; }
        const ind = m[1].replace(/\t/g, '    ').length;
        const kind = /\d/.test(m[2]) ? 'ol' : 'ul';
        while (stack.length && ind < stack[stack.length - 1].ind) html += `</li></${stack.pop().kind}>`;
        let top = stack[stack.length - 1];
        // Same level, other list type ("- a" then "1. b"): start a new list.
        if (top && ind === top.ind && kind !== top.kind) { html += `</li></${stack.pop().kind}>`; top = stack[stack.length - 1]; }
        if (!top || ind > top.ind) { html += `<${kind}>`; stack.push({ ind, kind }); }
        else html += '</li>';
        const task = m[3].match(/^\[([ xX])\]\s+(.*)$/);
        html += `<li>${task ? (task[1] === ' ' ? '☐ ' : '☑ ') + inline(task[2]) : inline(m[3])}`;
        i++;
      }
      while (stack.length) html += `</li></${stack.pop().kind}>`;
      out.push(html);
      continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*```|\s*>)/.test(lines[i]) && !rawStart(lines[i]) && !LIST.test(lines[i]) &&
      !/^\s*\\pagebreak\s*$/.test(lines[i]) && !(lines[i].includes('|') && isTableSep(lines[i + 1] || ''))) buf.push(lines[i++]);
    // Each line is a paragraph of its own: what writes markdown for a document means a
    // new line by a newline, not a soft wrap. Two wishlist entries on consecutive lines
    // were pasted as one paragraph, and the agent spent three rounds splitting them.
    // A line ending in two spaces or a backslash still breaks inside the paragraph.
    let para = [];
    for (const b of buf) {
      para.push(inline(b.trim().replace(/\\$/, '')));
      if (!/ {2}$|\\$/.test(b)) { out.push(`<p>${para.join('<br>')}</p>`); para = []; }
    }
    if (para.length) out.push(`<p>${para.join('<br>')}</p>`);
  }
  return out.join('\n');
}

const BLOCK = /^(P|DIV|H[1-6]|LI|TR|TABLE|UL|OL|PRE|BLOCKQUOTE|HR|SECTION|ARTICLE|HEADER|FOOTER)$/;
// Plain-text flavor of an HTML fragment, for the clipboard's text/plain.
export function htmlToText(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  let s = '';
  const walk = (n) => {
    if (n.nodeType === 3) { s += n.nodeValue.replace(/\s+/g, ' '); return; }
    if (n.nodeType !== 1) return;
    const t = n.tagName;
    if (t === 'BR') { s += '\n'; return; }
    if (t === 'IMG') { s += n.getAttribute('alt') ? `[${n.getAttribute('alt')}]` : ''; return; }
    if (t === 'LI') s += (s && !s.endsWith('\n') ? '\n' : '') + '• ';
    for (const c of n.childNodes) walk(c);
    if (t === 'TD' || t === 'TH') s += '\t';
    else if (BLOCK.test(t)) s += '\n';
  };
  walk(doc.body);
  return s.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
