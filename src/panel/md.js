// Small, safe markdown renderer: escapes first, then formats.

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Images: raster base64 data URIs show as they are (never svg or javascript:).
// An http(s) image is a request to a server the answer names, and an answer can
// be steered by a page into putting the user's data in that URL, so it shows as
// a placeholder naming the host and loads only when the user clicks it (the
// panel's .md-img-ask handler). Nothing here may make the panel fetch anything.
const DATA_IMG_URL = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const REMOTE_IMG_URL = /^https?:\/\/[^\s<>")]+$/i;
const hostOf = (url) => { try { return new URL(url).hostname; } catch { return ''; } };
export function imageHtml(url, alt = '') {
  if (DATA_IMG_URL.test(url)) return `<img class="md-img" src="${esc(url)}" alt="${esc(alt)}" loading="lazy" referrerpolicy="no-referrer">`;
  const host = REMOTE_IMG_URL.test(url) && hostOf(url);
  if (!host) return '';
  return `<button type="button" class="md-img-ask" data-src="${esc(url)}" data-alt="${esc(alt)}" title="Load this image from ${esc(host)}">` +
    `<svg aria-hidden="true"><use href="#i-image"/></svg><span>Image from <b>${esc(host)}</b>${alt ? ` · ${esc(alt)}` : ''}</span><span class="md-img-go">Load</span></button>`;
}

// ── Small dependency-free TeX math renderer (always HTML-escaped) ──
const MATH_SYMS = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε',
  zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ', rho: 'ρ',
  sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'ϕ',
  chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
  Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  infty: '∞', pm: '±', mp: '∓', times: '×', div: '÷', cdot: '·', ast: '∗',
  star: '⋆', circ: '∘', bullet: '•', oplus: '⊕', otimes: '⊗',
  le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
  approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', cong: '≅', propto: '∝',
  ll: '≪', gg: '≫', to: '→', rightarrow: '→', leftarrow: '←',
  leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔',
  iff: '⇔', implies: '⇒', mapsto: '↦', uparrow: '↑', downarrow: '↓',
  in: '∈', notin: '∉', ni: '∋', subset: '⊂', supset: '⊃',
  subseteq: '⊆', supseteq: '⊇', cup: '∪', cap: '∩', setminus: '∖',
  emptyset: '∅', varnothing: '∅', forall: '∀', exists: '∃', neg: '¬',
  lnot: '¬', land: '∧', lor: '∨', wedge: '∧', vee: '∨',
  nabla: '∇', partial: '∂', sum: '∑', prod: '∏', int: '∫', iint: '∬', oint: '∮',
  ldots: '…', dots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱',
  degree: '°', prime: '′', perp: '⊥', parallel: '∥', angle: '∠',
  langle: '⟨', rangle: '⟩', lceil: '⌈', rceil: '⌉', lfloor: '⌊', rfloor: '⌋',
  aleph: 'ℵ', hbar: 'ℏ', ell: 'ℓ', Re: 'ℜ', Im: 'ℑ',
  '%': '%', '{': '{', '}': '}', '_': '_', '#': '#', '$': '$', '&': '&',
  ',': '\u2009', ';': '\u2005', ':': '\u2005', ' ': '\u00a0', quad: '\u2001', qquad: '\u2001\u2001', '!': '',
};
const MATH_OPS = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan',
  'sinh', 'cosh', 'tanh', 'log', 'ln', 'exp', 'lim', 'limsup', 'liminf',
  'max', 'min', 'sup', 'inf', 'det', 'dim', 'ker', 'gcd', 'lcm', 'arg', 'mod', 'Pr',
]);

function readGroup(src, i) {
  while (i < src.length && src[i] === ' ') i++;
  if (i >= src.length) return { text: '', next: i };
  if (src[i] === '{') {
    let depth = 0, start = i + 1;
    while (i < src.length) {
      if (src[i] === '\\' && i + 1 < src.length) { i += 2; continue; }
      if (src[i] === '{') depth++;
      else if (src[i] === '}') { depth--; if (depth === 0) return { text: src.slice(start, i), next: i + 1 }; }
      i++;
    }
    return { text: src.slice(start), next: src.length };
  }
  if (src[i] === '\\') {
    const m = /^\\(?:[A-Za-z]+|.)/.exec(src.slice(i));
    if (m) return { text: m[0], next: i + m[0].length };
  }
  return { text: src[i], next: i + 1 };
}

export function renderMath(tex, display = false, depth = 0) {
  const src = String(tex ?? '').trim();
  if (!src) return '';
  if (depth > 8) return esc(src);
  let out = '', i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      if (src[i + 1] === '\\') { out += display ? '<br>' : ' '; i += 2; continue; }
      const m = /^\\([A-Za-z]+|[^A-Za-z\s])/.exec(src.slice(i));
      if (!m) { out += esc(ch); i++; continue; }
      const cmd = m[1];
      i += m[0].length;
      if (cmd === 'left' || cmd === 'right' || cmd === 'big' || cmd === 'Big' || cmd === 'bigg' || cmd === 'Bigg') {
        if (src[i] === '.') i++;
        continue;
      }
      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
        const num = readGroup(src, i);
        const den = readGroup(src, num.next);
        i = den.next;
        out += `<span class="m-frac"><span class="m-num">${renderMath(num.text, false, depth + 1)}</span><span class="m-den">${renderMath(den.text, false, depth + 1)}</span></span>`;
        continue;
      }
      if (cmd === 'sqrt') {
        let root = '';
        while (i < src.length && src[i] === ' ') i++;
        if (src[i] === '[') {
          const end = src.indexOf(']', i + 1);
          if (end > i) { root = `<sup class="m-root">${renderMath(src.slice(i + 1, end), false, depth + 1)}</sup>`; i = end + 1; }
        }
        const rad = readGroup(src, i);
        i = rad.next;
        out += `<span class="m-sqrt">${root}<span class="m-rad-sign">√</span><span class="m-rad">${renderMath(rad.text, false, depth + 1)}</span></span>`;
        continue;
      }
      if (cmd === 'text' || cmd === 'textrm' || cmd === 'mathrm' || cmd === 'operatorname') {
        const g = readGroup(src, i); i = g.next;
        out += `<span class="m-rm">${esc(g.text)}</span>`;
        continue;
      }
      if (cmd === 'mathbf' || cmd === 'textbf' || cmd === 'boldsymbol' || cmd === 'mathbb') {
        const g = readGroup(src, i); i = g.next;
        out += `<strong class="m-bf">${renderMath(g.text, false, depth + 1)}</strong>`;
        continue;
      }
      if (cmd === 'mathit' || cmd === 'textit') {
        const g = readGroup(src, i); i = g.next;
        out += `<em>${renderMath(g.text, false, depth + 1)}</em>`;
        continue;
      }
      if (cmd === 'overline' || cmd === 'bar') {
        const g = readGroup(src, i); i = g.next;
        out += `<span class="m-over">${renderMath(g.text, false, depth + 1)}</span>`;
        continue;
      }
      if (cmd === 'hat') {
        const g = readGroup(src, i); i = g.next;
        out += `${renderMath(g.text, false, depth + 1)}\u0302`;
        continue;
      }
      if (cmd === 'vec') {
        const g = readGroup(src, i); i = g.next;
        out += `${renderMath(g.text, false, depth + 1)}\u20d7`;
        continue;
      }
      if (MATH_OPS.has(cmd)) { out += `<span class="m-op">${cmd}</span>`; continue; }
      if (Object.hasOwn(MATH_SYMS, cmd)) { out += esc(MATH_SYMS[cmd]); continue; }
      out += esc(cmd);
      continue;
    }
    if (ch === '^' || ch === '_') {
      const g = readGroup(src, i + 1);
      i = g.next;
      const tag = ch === '^' ? 'sup' : 'sub';
      out += `<${tag}>${renderMath(g.text, false, depth + 1)}</${tag}>`;
      continue;
    }
    if (ch === '{') {
      const g = readGroup(src, i);
      i = g.next;
      out += renderMath(g.text, false, depth + 1);
      continue;
    }
    if (ch === '}') { i++; continue; }
    if (ch === '-') { out += '−'; i++; continue; }
    if (ch === '\n') { out += ' '; i++; continue; }
    out += esc(ch);
    i++;
  }
  return out;
}

// Inline math matcher: $...$ (currency-safe: no space after opening $, no space
// before closing $, not preceded by \ or word char, not followed by a digit) and \(...\).
function extractInlineMath(s, stash) {
  s = s.replace(/\\\(([^()\n]*(?:\([^()\n]*\)[^()\n]*)*?)\\\)/g, (_, tex) => {
    const t = tex.trim();
    return t ? stash(`<span class="math" data-tex="${esc(t)}">${renderMath(t, false)}</span>`) : _;
  });
  return s.replace(/(^|[^\\$\w])\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g, (m, pre, tex) => {
    // Reject obvious currency ranges/sentences that slipped past the space checks.
    if (/^\d+(?:[.,]\d+)?(?:\s|$)/.test(tex) && !/[\\^_=<>+\-*/()α-ωΑ-Ω]/.test(tex)) return m;
    return `${pre}${stash(`<span class="math" data-tex="${esc(tex)}">${renderMath(tex, false)}</span>`)}`;
  });
}

// Link URLs may hold balanced parentheses (Wikipedia's Mercury_(planet)); a
// bare URL doesn't take its closing punctuation or an unmatched ")".
const URL_CH = String.raw`(?:[^\s()<>]|\([^\s()<>]*\))`;
const LINK = new RegExp(String.raw`\[([^\]]+)\]\((https?:\/\/${URL_CH}+)\)`, 'g');
const BARE = new RegExp(String.raw`(^|[\s(])(https?:\/\/${URL_CH}*(?:[^\s()<>.,;:!?]|\([^\s()<>]*\)))`, 'g');
const emphasis = (s) => s
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>')
  .replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>')
  .replace(/~~([^~]+)~~/g, '<del>$1</del>');

function inline(s) {
  const slots = [];
  // Placeholders are NUL-delimited, so the text itself may carry none.
  s = s.replace(/\u0000/g, '');
  const stash = (html) => `\u0000${slots.push(html) - 1}\u0000`;
  s = s.replace(/`([^`\n]+)`/g, (_, c) => stash(`<code>${esc(c)}</code>`));
  s = s.replace(/!\[([^\]]*)\]\(([^\s)]+)\)/g, (m, alt, url) => {
    const html = imageHtml(url, alt);
    return html ? stash(html) : m;
  });
  s = extractInlineMath(s, stash);
  // Links are stashed before emphasis, so an underscore or star in a URL, or in
  // target="_blank", can't pair with one later in the line.
  s = esc(s)
    .replace(LINK, (_, label, url) => stash(`<a href="${url}" target="_blank" rel="noopener">${emphasis(label)}</a>`))
    .replace(BARE, (_, pre, url) => pre + stash(`<a href="${url}" target="_blank" rel="noopener">${url}</a>`));
  s = emphasis(s);
  // A slot can hold earlier ones (code in a link's text); each holds only lower numbers.
  const unstash = (t) => t.replace(/\u0000(\d+)\u0000/g, (_, i) => unstash(slots[i] ?? ''));
  return unstash(s);
}

const LI = /^(\s*)([-*+]|\d+[.)])\s+(.*)/;
// Leading whitespace width, a tab counting as four spaces.
const indentOf = (s) => s.match(/^\s*/)[0].replace(/\t/g, '    ').length;
const task = (t) => t.replace(/^\[( |x)\]\s*/i, (m, x) => (x === ' ' ? '☐ ' : '☑ '));

// A list starting at lines[i]: its items are the lines indented like the first
// one; an item indented further (2+ spaces past it) and the lines under it
// belong to the item above and are parsed as blocks of their own, so nested
// lists nest. Ends at a blank line or a line that is neither (as before, so a
// streamed list is decided by its own lines only). An ordered list keeps its
// first number. Returns { html, i } with i the first line after it.
function list(lines, i) {
  const first = lines[i].match(LI);
  const base = indentOf(lines[i]);
  const ordered = /\d/.test(first[2]);
  const items = []; // { text, sub: [lines] }
  while (i < lines.length) {
    const line = lines[i];
    const m = line.match(LI);
    const ind = indentOf(line);
    if (m && ind < base + 2) {
      if (ind < base && items.length) break;
      items.push({ text: m[3], sub: [] });
    } else if (items.length && line.trim() && ind >= base + 2) {
      const it = items[items.length - 1];
      if (m || it.sub.length) it.sub.push(line);
      else it.text += ' ' + line.trim();
    } else break;
    i++;
  }
  const tag = ordered ? 'ol' : 'ul';
  const start = ordered ? parseInt(first[2], 10) : 1;
  const html = items.map(({ text, sub }) => {
    let inner = '';
    if (sub.length) {
      const cut = Math.min(...sub.map(indentOf));
      const nested = [];
      blocksFrom(sub.map((s) => s.replace(/\t/g, '    ').slice(cut)), 0, nested, null);
      inner = nested.join('');
    }
    return `<li>${inline(task(text))}${inner}</li>`;
  }).join('');
  return { html: `<${tag}${ordered && start !== 1 ? ` start="${start}"` : ''}>${html}</${tag}>`, i };
}

// The fenced code block: a language label and a copy button over the code.
// The panel handles .code-copy clicks (one listener for every answer).
function codeBlock(lang, text) {
  const label = lang ? `<span class="code-lang">${esc(lang)}</span>` : '<span class="code-lang"></span>';
  return `<div class="code">${label}<button type="button" class="code-copy" title="Copy code" aria-label="Copy code"><svg aria-hidden="true"><use href="#i-copy"/></svg></button><pre><code${lang ? ` data-lang="${esc(lang)}"` : ''}>${esc(text)}</code></pre></div>`;
}

// Parses lines[i…] into blocks: one HTML string per block, each a single
// top-level element. ends (when given) gets the line each block stopped at.
function blocksFrom(lines, i, out, ends) {
  const n = out.length;
  while (i < lines.length) {
    // Each pass below reads one block and pushes it; note where the last one ended.
    if (ends && out.length > ends.length) ends.push(i);
    const l = lines[i];
    const fence = l.match(/^\s*```(\w*)/);
    if (fence) {
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(codeBlock(fence[1], buf.join('\n')));
      continue;
    }
    const mathLine = l.match(/^\s*\$\$(.+?)\$\$\s*$/) || l.match(/^\s*\\\[(.+?)\\\]\s*$/);
    if (mathLine) {
      const tex = mathLine[1].trim();
      out.push(`<div class="math-block" data-tex="${esc(tex)}">${renderMath(tex, true)}</div>`);
      i++;
      continue;
    }
    const mathFence = /^\s*\$\$\s*$/.test(l) ? '$$' : /^\s*\\\[\s*$/.test(l) ? '\\]' : '';
    if (mathFence) {
      const closeRe = mathFence === '$$' ? /^\s*\$\$\s*$/ : /^\s*\\\]\s*$/;
      const buf = [];
      i++;
      while (i < lines.length && !closeRe.test(lines[i])) buf.push(lines[i++]);
      i++;
      const tex = buf.join('\n').trim();
      out.push(`<div class="math-block" data-tex="${esc(tex)}">${renderMath(tex, true)}</div>`);
      continue;
    }
    const h = l.match(/^(#{1,4})\s+(.*)/);
    if (h) { out.push(`<h${h[1].length + 2}>${inline(h[2])}</h${h[1].length + 2}>`); i++; continue; }
    if (/^\s*([-*_])\1{2,}\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(l)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${md(buf.join('\n'))}</blockquote>`);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || '')) {
      const row = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = row(l);
      i += 2;
      const body = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) body.push(row(lines[i++]));
      out.push(`<div class="table"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${
        body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (LI.test(l)) {
      const r = list(lines, i);
      out.push(r.html);
      i = r.i;
      continue;
    }
    if (!l.trim()) { i++; continue; }
    const buf = [l];
    i++;
    while (i < lines.length && lines[i].trim() && !/^\s*(```|\$\$|\\\[|#{1,4}\s|>|[-*+]\s|\d+[.)]\s|\|)/.test(lines[i])) buf.push(lines[i++]);
    out.push(`<p>${buf.map(inline).join('<br>')}</p>`);
  }
  if (ends && out.length > ends.length) ends.push(i);
  return out.length - n;
}

const linesOf = (src) => String(src).replace(/\r/g, '').split('\n');
// The blocks of a document; md() is these joined.
export function mdBlocks(src) {
  const out = [];
  blocksFrom(linesOf(src), 0, out, null);
  return out;
}
export function md(src) { return mdBlocks(src).join(''); }

// A reply as it streams. update() takes the whole text so far and returns its
// blocks, like mdBlocks, but parses only from where the text can still change.
// A block is settled once the line that ended it is itself complete (not the
// last line, which may still grow): everything it was decided on is final, and
// the parser carries nothing from one block to the next. Blocks that didn't
// change come back as the same strings, so a caller can tell them by identity.
export class MdStream {
  constructor() { this.src = ''; this.lines = 0; this.blocks = []; this.ends = []; }
  update(src) {
    src = String(src);
    const lines = linesOf(src);
    let keep = 0;
    if (this.src && src.startsWith(this.src)) while (keep < this.ends.length && this.ends[keep] <= this.lines - 2) keep++;
    this.blocks.length = this.ends.length = keep;
    blocksFrom(lines, keep ? this.ends[keep - 1] : 0, this.blocks, this.ends);
    this.src = src; this.lines = lines.length;
    return this.blocks;
  }
}

// Brings an element that shows the blocks `shown` to show `blocks`, leaving the
// leading ones that are the same where they are (a block is one child element).
// Returns what it now shows. The result is the same DOM as innerHTML = blocks.join('').
export function mdPatch(el, shown, blocks) {
  let keep = 0;
  const n = el.children.length === shown.length ? Math.min(shown.length, blocks.length) : 0;
  while (keep < n && shown[keep] === blocks[keep]) keep++;
  if (!keep) el.innerHTML = blocks.join('');
  else {
    while (el.children.length > keep) el.lastElementChild.remove();
    if (keep < blocks.length) el.insertAdjacentHTML('beforeend', blocks.slice(keep).join(''));
  }
  return blocks.slice();
}

// Sets an element's text, adding only the new tail when the text grew (a
// stream of reasoning): the page then lays out the new part, not all of it again.
export function growText(el, text) {
  const node = el.firstChild;
  if (node && node === el.lastChild && node.nodeType === 3 && text.length > node.length && text.startsWith(node.data)) node.appendData(text.slice(node.length));
  else if (!node || node !== el.lastChild || node.nodeType !== 3 || node.data !== text) el.textContent = text;
}
