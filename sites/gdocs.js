// Google Docs pack. Docs draws text on a canvas and takes input through a
// hidden iframe, so these tools work the way a fast human does: paste whole
// formatted sections, find text to select it, use Docs' own shortcuts and menu
// search, and read the document back from its HTML export.

const MAC = /Mac/i.test(navigator.userAgentData?.platform || navigator.platform);
const M = MAC ? 'Meta' : 'Control';
const DOC_RE = /^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/[\w-]+/;
// Replaced by the panel's sleep on each call, which ends at once when the run is stopped.
let sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clip = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');
const fn = (name, description, properties = {}, required = []) => ({
  type: 'function', function: { name, description, parameters: { type: 'object', properties, required } },
});
const occurrence = { type: 'integer', description: 'Which match, default 1' };

// ── Page-side helpers (run in the tab through chrome.scripting) ──
function pageFocusDoc() {
  const f = document.querySelector('.docs-texteventtarget-iframe');
  const d = f?.contentDocument;
  const ed = d?.querySelector('[contenteditable="true"]') || d?.body;
  if (!ed) return false;
  if (document.activeElement !== f || d.activeElement !== ed) { f.contentWindow.focus(); ed.focus(); }
  return true;
}
// Where keyboard focus is: the document, a text field (find bar, comment box, link box), or elsewhere.
function pageFocus() {
  let a = document.activeElement;
  if (a?.classList?.contains('docs-texteventtarget-iframe')) return 'doc';
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  if (!a || a === document.body) return 'none';
  return a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable ? 'field' : 'other';
}
// "3 of 7" next to the focused find box.
function pageFindCount() {
  const a = document.activeElement;
  if (!a || a.tagName !== 'INPUT') return null;
  let box = a;
  for (let i = 0; i < 5 && box.parentElement; i++) box = box.parentElement;
  for (const e of box.querySelectorAll('*')) {
    if (e.children.length || !e.getClientRects().length) continue;
    const m = (e.textContent || '').trim().match(/^(\d+)\s*(?:of|\/)\s*(\d+)$/i);
    if (m) return { cur: +m[1], total: +m[2] };
  }
  return { cur: 0, total: -1 };
}
function pageState() {
  const q = (s) => document.querySelector(s);
  const st = q('[aria-label^="Document status"], .docs-title-save-label-text, #docs-save-indicator-badge');
  const status = (st?.getAttribute('aria-label') || st?.textContent || '').replace(/\s+/g, ' ').trim();
  const md = q('#docs-toolbar-mode-switcher');
  const mode = (md?.innerText || md?.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
  const threads = [...document.querySelectorAll('.docos-anchoreddocoview')]
    .filter((t) => t.getClientRects().length).slice(0, 30)
    .map((t) => t.innerText.replace(/\s+/g, ' ').trim().slice(0, 400));
  return { title: document.title.replace(/ - Google Docs$/, ''), status, mode, threads, saving: /saving/i.test(status) };
}
// An open menu (left by an earlier click) eats Escape and the next keystrokes.
function pageMenuOpen() {
  return [...document.querySelectorAll('[role=menu], .goog-menu')].some((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
}
// What a toolbar control shows right now, e.g. "Styles" → "Title", "Font" → "Roboto".
function pageToolbar(label) {
  const el = [...document.querySelectorAll(`[aria-label="${label}"]`)].find((e) => e.getClientRects().length);
  return el ? (el.innerText || el.value || '').replace(/\s+/g, ' ').trim() : null;
}
// The toolbar's font size input. focus: focus and select it without a click
// (a click opens the size dropdown, and Enter then picks its highlighted size).
function pageFontSize(focus) {
  const el = [...document.querySelectorAll('input[aria-label="Font size"]')].find((e) => e.getClientRects().length);
  if (!el) return null;
  if (focus) { el.focus(); el.select(); }
  return el.value;
}
// A color palette swatch by its name ("yellow", "dark cornflower blue 2").
function pageSwatch(name) {
  for (const e of document.querySelectorAll('[title], [aria-label]')) {
    const n = (e.getAttribute('aria-label') || e.getAttribute('title') || '').trim().toLowerCase();
    if (n !== name) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 4 || r.width > 48 || r.height < 4 || r.height > 48 || getComputedStyle(e).visibility === 'hidden') continue;
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }
  return null;
}
// Docs collapses formatting buttons into a "More" overflow toolbar on narrow viewports (e.g. side panel).
function pageMoreToolbar() {
  const el = document.getElementById('moreButton')
    || document.getElementById('docs-toolbar-more-button')
    || [...document.querySelectorAll('.docs-toolbar-more-button, [role=toolbar] [role=button][aria-label="More"]')].find((e) => e.getClientRects().length);
  if (!el || !el.getClientRects().length || el.getAttribute('aria-disabled') === 'true') return null;
  const r = el.getBoundingClientRect();
  return {
    x: r.x + r.width / 2, y: r.y + r.height / 2,
    expanded: el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-expanded') === 'true',
  };
}
// Error/warning banner Docs shows (e.g. broken image URL fetch).
function pageToast() {
  const els = document.querySelectorAll('.jfk-butterBar-shown, .docs-butterbar-container [role=alert], [role=alert].jfk-butterBar, [role=alert], .docs-butterbar-container div');
  for (const el of els) {
    if (!el.getClientRects().length) continue;
    const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!t || t.length > 300) continue;
    if (el.matches('.jfk-butterBar-shown, [role=alert]') && /problem|error|unable|failed|could not|invalid/i.test(t)) return t.slice(0, 200);
    if (/problem retrieving|unable to load|could not (?:load|fetch|retrieve)|failed to (?:load|insert)/i.test(t)) return t.slice(0, 200);
  }
  return '';
}
// Open comment composer (unposted draft), so gdocs_comment clicks Post and verifies it submitted.
function pageCommentDraft() {
  const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const at = (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const post = [...document.querySelectorAll('[aria-label="Post Comment"], .docos-input-post, .docos-anchoreddocoview [role=button], .docos-anchoreddocoview button')]
    .find((b) => vis(b) && !b.closest('.docos-replyview-input') && (b.getAttribute('aria-label') === 'Post Comment' || b.classList.contains('docos-input-post') || /^(?:post )?comment$/i.test((b.innerText || '').trim())));
  const box = [...document.querySelectorAll('[aria-label="Comment draft"], .docos-anchoreddocoview .docos-input-textarea')]
    .find((b) => vis(b) && !b.closest('.docos-replyview-input'));
  if (!post && !box) return { open: false };
  return {
    open: true,
    post: post ? at(post) : null,
    postDisabled: post ? (post.disabled || post.getAttribute('aria-disabled') === 'true') : true,
    boxText: (box?.innerText || box?.value || '').replace(/\s+/g, ' ').trim(),
  };
}
// A comment card whose text contains `text`: where to click it, its reply box,
// reply and resolve buttons (0×0 = hidden), and its text. Skips unposted drafts.
function pageCard(text) {
  const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
  const want = norm(text);
  // A posted @mention becomes a chip (shown as a name, or just "@"), so match the
  // words around mentions rather than the raw typed text.
  const parts = want.split(/@\S*/).map((s) => s.trim()).filter((s) => s.length >= 4);
  const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  // A posted card's Reply composer (.docos-replyview-input) also uses .docos-input-post;
  // only top-level composer controls outside .docos-replyview-input mean an unposted draft.
  const isDraft = (c) => !c.querySelector('[aria-label^="Mark as resolved"], .docos-docoview-rootreplyview')
    && !![...c.querySelectorAll('[aria-label="Post Comment"], .docos-input-post, [aria-label="Comment draft"]')].find((b) => vis(b) && !b.closest('.docos-replyview-input'));
  const cards = [...document.querySelectorAll('.docos-anchoreddocoview')].filter((c) => c.getClientRects().length);
  const posted = cards.filter((c) => !isDraft(c));
  const match = (c) => {
    const t = norm(c.innerText);
    return t.includes(want) || (parts.length > 0 && parts.every((p) => t.includes(p)));
  };
  const card = posted.find(match);
  if (!card) {
    if (cards.find((c) => isDraft(c) && match(c))) return { err: `That comment is still an unposted draft — post it before replying or resolving.` };
    return { err: `No comment card on screen contains "${String(text).slice(0, 60)}". Cards: ${posted.map((c) => `"${c.innerText.replace(/\s+/g, ' ').slice(0, 70)}"`).join(' | ') || 'none'}` };
  }
  card.scrollIntoView({ block: 'center' });
  const at = (e) => { const r = e?.getBoundingClientRect(); return r && r.width && r.height ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; };
  const r = card.getBoundingClientRect();
  const box = card.querySelector('[role=combobox][aria-label="Reply"], [aria-label="Reply"], .docos-replyview-input .docos-input-textarea, .docos-input-textarea');
  return {
    head: { x: r.x + Math.min(r.width / 2, 80), y: r.y + 14 },
    box: at(box), boxText: (box?.innerText || '').trim(),
    send: at(card.querySelector('[aria-label="Reply to comment"]')),
    resolve: at(card.querySelector('[aria-label^="Mark as resolved"]')),
    text: card.innerText.replace(/\s+/g, ' ').trim().slice(0, 1500),
  };
}
// The @mention suggestion for `q` (an email or name) in the comment box's people picker.
function pageMentionOption(q) {
  const want = String(q).replace(/^@/, '').toLowerCase();
  for (const o of document.querySelectorAll('[role=option], .docos-mention-autocomplete-item, .kix-mention-autocomplete-item')) {
    const r = o.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(o).visibility === 'hidden' || o.closest('[role=toolbar], #docs-toolbar')) continue;
    if (!(o.innerText || o.textContent || '').toLowerCase().includes(want)) continue;
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }
  return null;
}
// Text of an open dialog (e.g. Docs asking to share with a mentioned person).
function pageDialogText() {
  const d = [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].find((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && (e.innerText || '').trim());
  return d ? d.innerText.replace(/\s+/g, ' ').trim().slice(0, 240) : '';
}
function pageTitleBox() {
  const el = [...document.querySelectorAll('input.docs-title-input, input[aria-label="Rename"]')].find((e) => e.getClientRects().length);
  const r = el?.getBoundingClientRect();
  return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
}
// Open insert/edit-link popover: on an existing link Docs focuses "Anchor Text" instead of "Link".
function pageLinkDialog() {
  const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const at = (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const link = [...document.querySelectorAll('input[aria-label="Link"], [role=combobox][aria-label="Link"], input.docs-link-urlinput-url')].find(vis);
  if (!link) return { open: false };
  const apply = [...document.querySelectorAll('button, [role=button]')].find((b) => vis(b) && /^apply$/i.test((b.getAttribute('aria-label') || b.innerText || '').trim()));
  return {
    open: true,
    link: at(link),
    linkFocused: document.activeElement === link,
    apply: apply ? at(apply) : null,
    applyDisabled: apply ? (apply.disabled || apply.getAttribute('aria-disabled') === 'true') : false,
  };
}
function pagePressed(label) {
  const ids = { 'Numbered list': 'addNumberedBulletButton', 'Bulleted list': 'addBulletButton', 'Checklist': 'addChecklistButton' };
  const b = document.getElementById(ids[label] || label.toLowerCase() + 'Button') || document.querySelector(`[role=button][aria-label^="${label}"]`);
  return b ? b.getAttribute('aria-pressed') === 'true' : null;
}
async function pageExport(fmt) {
  const m = location.pathname.match(/^(.*?\/d\/[^/]+)/);
  if (!m) return { err: 'not a document URL' };
  const url = location.origin + m[1] + '/export?format=' + fmt;
  try {
    const r = await fetch(url, { credentials: 'include' });
    return r.ok ? { body: await r.text() } : { err: 'HTTP ' + r.status, url };
  } catch (e) { return { err: String(e?.message || e), url }; }
}

// ── Export → compact structured summary ──
// List text as both exports write it, for matching an HTML <li> to a Markdown line.
export const listKey = (s) => String(s).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\\(.)/g, '$1').replace(/~~|\*\*|__|[*_`]/g, '')
  .replace(/\s+/g, ' ').trim().toLowerCase();
// Checklist items from Docs' Markdown export ("- [ ] item" / "- [x] item"): the HTML export
// writes them exactly like bullets. Map of listKey(text) → checked.
export function markdownChecks(md) {
  const out = new Map();
  for (const line of String(md || '').split('\n')) {
    const m = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(?:\\?\[([ xX])\\?\]|([☐☑☒]))\s*(.*)$/);
    if (m) out.set(listKey(m[3]), m[1] ? m[1] !== ' ' : m[2] !== '☐');
  }
  return out;
}
export function summarize(html, st = {}, { full = false, max = 16000, checks = null } = {}) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const css = new Map();
  const listMarker = new Map();
  for (const s of doc.querySelectorAll('style')) {
    for (const m of s.textContent.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      for (const rawSel of m[1].split(',')) {
        const sel = rawSel.trim();
        css.set(sel, (css.get(sel) || '') + ';' + m[2]);
        const lm = sel.match(/(lst-kix_[\w-]+-\d+)/);
        if (lm && /:before\b/i.test(sel)) {
          const cm = m[2].match(/content\s*:\s*["']([^"']*)["']/i);
          if (cm) listMarker.set(lm[1], cm[1]);
        }
      }
    }
  }
  // Docs exports a checklist as a plain <ul> whose levels all use the same literal marker ("●  "),
  // while a bulleted list cycles ● ○ ■ written as CSS escapes ("\0025cf  ", "\0025cb  ", …).
  const checklistIds = new Set();
  {
    const byList = new Map();
    for (const [k, v] of listMarker) {
      const [, base, lvl] = k.match(/^(.*)-(\d+)$/) || [];
      if (base) (byList.get(base) || byList.set(base, new Map()).get(base)).set(+lvl, v);
    }
    for (const [base, lv] of byList) {
      const m = [...lv.values()];
      if (m.length >= 2 && !/\\|counter\(/.test(m.join('')) && m.every((x) => x === m[0])) checklistIds.add(base);
    }
  }
  const styleOf = (el) => [...el.classList].map((c) => css.get('.' + c) || '').join(';') + ';' + (el.getAttribute('style') || '');
  const prop = (el, p) => {
    const all = [...styleOf(el).matchAll(new RegExp(`(?:^|;)\\s*${p}\\s*:\\s*([^;]+)`, 'g'))];
    return all.length ? all[all.length - 1][1].trim() : '';
  };
  const pt = (v) => parseFloat(v) || 0;
  const inch = (v) => +(pt(v) / 72).toFixed(2);
  const isRef = (n) => n.nodeType === 1 && n.matches('a[href^="#cmnt"], a[href^="#ftnt"]');
  const textOf = (el) => {
    let s = '';
    const walk = (n) => {
      if (n.nodeType === 3) { s += n.nodeValue; return; }
      if (n.nodeType !== 1 || isRef(n)) return;
      if (n.tagName === 'BR') s += '\n';
      for (const c of n.childNodes) walk(c);
    };
    walk(el);
    return s.replace(/[ \t ]+/g, ' ').trim();
  };
  const realUrl = (h) => {
    try { const u = new URL(h); if (u.hostname.endsWith('google.com') && u.pathname === '/url') return u.searchParams.get('q') || h; } catch {}
    return h;
  };
  const color = (v) => (v && !/^(#000000|#000|black|transparent|inherit|initial)$/i.test(v) ? v : '');
  const quoted = (arr) => arr.slice(0, 4).map((t) => `"${clip(t, 40)}"`).join(', ') + (arr.length > 4 ? ` +${arr.length - 4}` : '');
  const cap = full ? 1e9 : 200;

  // Inline formatting summary for a paragraph or cell.
  function inlineInfo(el, total) {
    const runs = { bold: [], italic: [], underline: [], strike: [], color: [], highlight: [] };
    const len = { bold: 0, italic: 0, underline: 0, strike: 0 };
    const sizes = new Map(), fonts = new Map(), sizeRuns = new Map(), fontRuns = new Map();
    const add = (m, k, t) => (m.get(k) || m.set(k, []).get(k)).push(t);
    for (const sp of el.querySelectorAll('span')) {
      if (sp.querySelector('span')) continue;
      const t = textOf(sp);
      if (!t) continue;
      const fw = prop(sp, 'font-weight'), deco = prop(sp, 'text-decoration');
      const flags = { bold: fw === 'bold' || +fw >= 600, italic: prop(sp, 'font-style') === 'italic', underline: /underline/.test(deco), strike: /line-through/.test(deco) };
      for (const k in flags) if (flags[k]) { runs[k].push(t); len[k] += t.length; }
      const c = color(prop(sp, 'color'));
      if (c) runs.color.push(`${c} "${clip(t, 30)}"`);
      const bg = color(prop(sp, 'background-color'));
      if (bg) runs.highlight.push(`${bg} "${clip(t, 30)}"`);
      const fs = prop(sp, 'font-size'); if (fs) { sizes.set(fs, (sizes.get(fs) || 0) + t.length); add(sizeRuns, fs, t); }
      const ff = prop(sp, 'font-family').replace(/["']/g, '').split(',')[0].trim(); if (ff) { fonts.set(ff, (fonts.get(ff) || 0) + t.length); add(fontRuns, ff, t); }
    }
    const out = [];
    for (const k of ['bold', 'italic', 'underline', 'strike']) {
      if (!runs[k].length) continue;
      out.push(len[k] >= total * 0.95 ? k : `${k}: ${quoted(runs[k])}`);
    }
    if (runs.color.length) out.push(`color ${runs.color.slice(0, 3).join(', ')}`);
    if (runs.highlight.length) out.push(`highlight ${runs.highlight.slice(0, 3).join(', ')}`);
    const top = (m) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0];
    const size = top(sizes), font = top(fonts);
    // The main size/font, then every other run: a phrase in another font must show up.
    if (size && pt(size) !== 11) out.push(size);
    for (const [s, ts] of sizeRuns) if (s !== size) out.push(`${s}: ${quoted(ts)}`);
    if (font && font !== 'Arial') out.push(font);
    for (const [f, ts] of fontRuns) if (f !== font) out.push(`${f}: ${quoted(ts)}`);
    for (const a of el.querySelectorAll('a[href]')) {
      if (isRef(a) || !textOf(a)) continue;
      const h = a.getAttribute('href');
      out.push(`link "${clip(textOf(a), 40)}" → ${h.startsWith('#') ? `#${h.slice(1)} (in-doc)` : clip(realUrl(h), 90)}`);
    }
    for (const a of el.querySelectorAll('a[id^="id."]')) out.push(`bookmark ${a.id}`);
    for (const img of el.querySelectorAll('img')) {
      const box = img.closest('span') || img;
      const w = Math.round(pt(prop(img, 'width') || prop(box, 'width') || img.getAttribute('width') || ''));
      const h = Math.round(pt(prop(img, 'height') || prop(box, 'height') || img.getAttribute('height') || ''));
      let positioned = false;
      for (let p = img.parentElement; p && p !== el; p = p.parentElement) if (/position|float/.test(styleOf(p))) positioned = true;
      const dim = w || h ? `${w}×${h}px` : '(no dimensions in export — equation or unloaded image)';
      out.push(`image ${dim}${img.alt ? ` alt="${clip(img.alt, 60)}"` : ''}${img.title ? ` title="${clip(img.title, 60)}"` : ''}${positioned ? ' (positioned/wrapped)' : ''}`);
    }
    return out;
  }

  const lines = [];
  const anchors = new Map();
  const replyOf = new Map();
  let pn = 0, empties = 0, words = 0, tables = 0, images = doc.querySelectorAll('img').length, seenContent = false;
  const header = [], footer = [], comments = [], notes = [];
  const listCount = [];

  function collectAnchors(el, where) {
    let prevSup = null, prevId = null;
    for (const a of el.querySelectorAll('a[id^="cmnt_ref"]')) {
      const sup = a.closest('sup') || a;
      const id = (a.getAttribute('href') || '').slice(1);
      if (!id) continue;
      // Docs HTML export renders each reply as an adjacent <sup><a id="cmnt_ref..."></sup>
      // immediately after the parent comment ref, with no text between them.
      let adj = false;
      if (prevSup) {
        let n = prevSup.nextSibling;
        while (n && n.nodeType === 3 && !n.nodeValue.trim()) n = n.nextSibling;
        if (n === sup) adj = true;
      }
      if (adj && prevId) {
        replyOf.set(id, replyOf.get(prevId) || prevId);
      } else {
        let ctx = '';
        try {
          const r = doc.createRange();
          r.setStart(el, 0); r.setEndBefore(sup);
          ctx = r.toString().replace(/\s+/g, ' ').slice(-60);
        } catch { ctx = textOf(el).slice(-60); }
        anchors.set(id, { where, ctx });
      }
      prevSup = sup;
      prevId = id;
    }
  }

  const ALIGN = { center: 'center', right: 'right', justify: 'justified' };
  function paragraph(el, kind) {
    for (const hr of el.querySelectorAll('hr')) if (/page-break/.test(hr.getAttribute('style') || '')) lines.push('— page break —');
    const t = textOf(el);
    if (!t && !el.querySelector('img')) { empties++; return; }
    seenContent = true;
    pn++;
    words += t.split(/\s+/).filter(Boolean).length;
    collectAnchors(el, `¶${pn}`);
    const al = ALIGN[prop(el, 'text-align')];
    const extra = inlineInfo(el, t.length);
    lines.push(`¶${pn} ${kind}${al ? ', ' + al : ''}${el.id ? ` #${el.id}` : ''}: ${clip(t.replace(/\n/g, ' ⏎ '), cap)}${extra.length ? `  [${extra.join('; ')}]` : ''}`);
  }

  function list(el) {
    const ordered = el.tagName === 'OL';
    for (const li of el.children) {
      if (li.tagName !== 'LI') continue;
      const cls = (li.className.match(/lst-kix_[\w-]+-\d+/) || el.className.match(/lst-kix_[\w-]+-\d+/) || [])[0] || '';
      const lvl = +(cls.split('-').pop() || 0);
      listCount.length = lvl + 1;
      listCount[lvl] = (listCount[lvl] || 0) + 1;
      const t = textOf(li);
      seenContent = true;
      words += t.split(/\s+/).filter(Boolean).length;
      collectAnchors(li, 'list');
      const extra = inlineInfo(li, t.length);
      const mk = cls ? (listMarker.get(cls) || '') : '';
      const md = checks?.get(listKey(t));
      const isCheck = md != null || (!ordered && (/\\0*261[012]|\\0*25a1|\\0*271[34]|☐|☑|□|✓/i.test(mk) || li.getAttribute('aria-checked') != null || checklistIds.has(cls.replace(/-\d+$/, ''))));
      const checked = md != null ? md : isCheck && (/\\0*261[12]|\\0*271[34]|☑|✓/.test(mk) || li.getAttribute('aria-checked') === 'true' || extra.includes('strike') || /line-through/.test(prop(li, 'text-decoration')));
      const bullet = ordered ? listCount[lvl] + '.' : isCheck ? (checked ? '☑' : '☐') : '•';
      lines.push(`${'  '.repeat(lvl + 1)}${bullet} ${clip(t, cap)}${extra.length ? `  [${extra.join('; ')}]` : ''}`);
    }
  }

  function table(el) {
    tables++;
    seenContent = true;
    const rows = [...el.querySelectorAll('tr')].filter((tr) => tr.closest('table') === el);
    const cols = Math.max(0, ...rows.map((tr) => [...tr.children].reduce((n, td) => n + (+td.getAttribute('colspan') || 1), 0)));
    // Docs exports each cell's width (pt); sum a row to show how much of the text width it uses.
    const rowW = rows.map((tr) => [...tr.children].reduce((n, td) => n + pt(prop(td, 'width')), 0));
    const tw = Math.max(0, ...rowW), textW = pt(prop(doc.body, 'max-width'));
    const wNote = tw ? `, ${inch(tw + 'pt')}in wide${textW ? ` of ${inch(textW + 'pt')}in text width${tw < textW * 0.9 ? ' — narrower than the page' : ''}` : ''}` : '';
    lines.push(`Table ${tables} (${rows.length}×${cols}${wNote}):`);
    rows.forEach((tr, i) => {
      const tds = [...tr.children];
      const bgs = tds.map((td) => color(prop(td, 'background-color')));
      const sameBg = bgs.every((b) => b && b === bgs[0]);
      const cells = tds.map((td, k) => {
        const t = textOf(td);
        words += t.split(/\s+/).filter(Boolean).length;
        collectAnchors(td, `Table ${tables} r${i + 1}`);
        const cs = +td.getAttribute('colspan') || 1, rs = +td.getAttribute('rowspan') || 1;
        const ex = inlineInfo(td, t.length);
        if (!sameBg && bgs[k]) ex.push(`bg ${bgs[k]}`);
        return `${clip(t, full ? 1e9 : 60) || '∅'}${cs > 1 ? ` ⟨colspan ${cs}⟩` : ''}${rs > 1 ? ` ⟨rowspan ${rs}⟩` : ''}${ex.length ? ` [${ex.join('; ')}]` : ''}`;
      });
      lines.push(`  r${i + 1}: ${cells.join(' | ')}${sameBg ? `  (row bg ${bgs[0]})` : ''}`);
    });
  }

  for (const el of doc.body.children) {
    const t = el.tagName;
    if (t === 'P') paragraph(el, el.classList.contains('title') ? 'Title' : el.classList.contains('subtitle') ? 'Subtitle' : 'Normal');
    else if (/^H[1-6]$/.test(t)) paragraph(el, 'Heading ' + t[1]);
    else if (t === 'UL' || t === 'OL') list(el);
    else if (t === 'TABLE') table(el);
    else if (t === 'HR') lines.push(/page-break/.test(el.getAttribute('style') || '') ? '— page break —' : '— horizontal line —');
    else if (t === 'DIV') {
      if (el.querySelector('a[id^="cmnt"]:not([id^="cmnt_ref"])')) {
        const ps = [...el.querySelectorAll('p')].map(textOf).filter(Boolean);
        const id = el.querySelector('a[id^="cmnt"]').id;
        comments.push({ id, label: el.querySelector('a[id^="cmnt"]').textContent.trim() || id, text: ps });
      } else if (el.querySelector('a[id^="ftnt"]')) notes.push(textOf(el));
      else {
        const txt = [...el.querySelectorAll('p')].map(textOf).filter(Boolean).join(' / ') + (el.querySelector('img') ? ' [image]' : '');
        if (txt) (seenContent ? footer : header).push(txt);
        else if (seenContent && el.querySelector('p')) footer.push('(present; dynamic fields such as page numbers are blank in HTML export)');
      }
    }
  }

  const body = doc.body;
  const pad = prop(body, 'padding').split(/\s+/).map(inch);
  const [mt, mr = mt, mb = mt, ml = mr] = pad;
  const width = +(inch(prop(body, 'max-width')) + (mr || 0) + (ml || 0)).toFixed(2);
  const paper = { 8.5: 'Letter portrait', 11: 'Letter landscape', 8.27: 'A4 portrait', 11.69: 'A4 landscape' }[width] || '';
  const head = [
    `"${st.title || doc.title || 'Untitled'}"${st.status ? ' — ' + st.status : ''}${st.mode ? ' · mode: ' + st.mode : ''}`,
    width ? `Page: ${width}in wide${paper ? ` (${paper})` : ''}, margins ${[mt, mr, mb, ml].map((x) => x ?? '?').join('/')}in (top/right/bottom/left)` : '',
    `${pn} paragraphs, ${tables} tables, ${images} images, ~${words} words${empties ? `, ${empties} empty paragraphs` : ''}`,
    header.length ? `Header: ${header.map((h) => `"${clip(h, 120)}"`).join(' | ')}` : '',
    footer.length ? `Footer: ${footer.map((h) => `"${clip(h, 120)}"`).join(' | ')}` : '',
  ].filter(Boolean);
  const tail = [];
  const grouped = [];
  const byId = new Map();
  for (const c of comments) {
    const parentId = replyOf.get(c.id);
    const parent = parentId && byId.get(parentId);
    if (parent) parent.text.push(...c.text);
    else { const item = { ...c, text: [...c.text] }; grouped.push(item); byId.set(c.id, item); }
  }
  if (grouped.length) {
    const hdr = comments.length > grouped.length
      ? `Comments in the export (${grouped.length} unresolved thread${grouped.length === 1 ? '' : 's'}, ${comments.length} messages):`
      : `Comments in the export (${grouped.length}, unresolved only):`;
    tail.push('', hdr);
    for (const c of grouped) {
      const a = anchors.get(c.id);
      tail.push(`  ${c.label} on ${a ? `${a.where} …"${a.ctx}"` : '?'}: ${c.text.map((x, i) => (i ? ' ↳ ' : '') + `"${clip(x, 160)}"`).join('')}`);
    }
  }
  if (notes.length) tail.push('', 'Footnotes:', ...notes.map((n) => '  ' + clip(n, 160)));
  if (st.threads?.length) {
    tail.push('', `Comment/suggestion cards on screen (${st.threads.length}):`, ...st.threads.map((t, i) => `  ${i + 1}. ${t}`));
    if (st.threads.some((t) => /\b(?:Add|Delete|Replace|Format):/.test(t))) {
      tail.push('  (The paragraphs above come from the export, which shows the text without pending suggestions. Check suggested text in these cards, not in the paragraphs.)');
    }
  }
  let out = head.join('\n') + '\n\n' + lines.join('\n') + tail.join('\n');
  if (out.length > max) out = out.slice(0, max) + '\n… (truncated)';
  return out;
}

// ── Tool helpers ──
// ── Tables (gdocs_table) ──
// The body as Docs' find sees it: text blocks in document order (paragraphs,
// list items, and each table cell's paragraphs), with each table's cell grid.
const norm = (t) => String(t ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
export function docBlocks(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const blocks = [], tables = [];
  const paras = (el) => { const ps = [...el.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li')]; return ps.length ? ps.map((p) => norm(p.textContent)) : [norm(el.textContent)]; };
  const walk = (el) => {
    for (const ch of el.children) {
      if (ch.tagName === 'TABLE') {
        const t = tables.length + 1, rows = [];
        [...ch.querySelectorAll('tr')].filter((tr) => tr.closest('table') === ch).forEach((tr, r) => {
          rows.push([...tr.children].map((td, c) => {
            const cell = { paras: paras(td), span: (+td.getAttribute('colspan') || 1) * (+td.getAttribute('rowspan') || 1), nested: !!td.querySelector('table') };
            cell.paras.forEach((text) => blocks.push({ text, table: t, r, c }));
            return cell;
          }));
        });
        tables.push(rows);
      } else if (/^(P|H[1-6]|LI)$/.test(ch.tagName)) blocks.push({ text: norm(ch.textContent) });
      else walk(ch);
    }
  };
  walk(doc.body);
  return { blocks, tables };
}
// How many matches of q (case-insensitive, within one block) come before block i, plus one.
export function occurrenceOf(blocks, q, i) {
  const needle = q.toLowerCase();
  let n = 0;
  for (let k = 0; k < i; k++) {
    const hay = blocks[k].text.toLowerCase();
    for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + needle.length)) n++;
  }
  return n + 1;
}
// How to put the caret in a cell: find its own text (select it, so typing
// replaces it), or find a neighbour cell's text in the same table and Tab over.
// Returns { find, occurrence, tabs, select } or throws (nothing changed yet).
export function cellRoute({ blocks, tables }, table, row, col) {
  const grid = tables[table - 1];
  if (!grid) throw new Error(`There is no table ${table} (the document has ${tables.length}). gdocs_read lists them.`);
  const cell = grid[row - 1]?.[col - 1];
  if (!cell) throw new Error(`Table ${table} has no cell r${row} c${col} (it is ${grid.length}×${Math.max(0, ...grid.map((r) => r.length))}).`);
  if (cell.nested) throw new Error(`Cell r${row} c${col} of table ${table} holds a table; edit it with gdocs_select and type.`);
  const at = (r, c) => blocks.findIndex((b) => b.table === table && b.r === r && b.c === c);
  const usable = (c) => c.paras.length === 1 && c.paras[0].length >= 1 && c.paras[0].length <= 120;
  if (usable(cell)) {
    const i = at(row - 1, col - 1);
    return { find: cell.paras[0], occurrence: occurrenceOf(blocks, cell.paras[0], i), tabs: 0, select: true };
  }
  if (cell.paras.some(Boolean)) throw new Error(`Cell r${row} c${col} of table ${table} has ${cell.paras.length} paragraphs or long text; replace its text with gdocs_write replace instead.`);
  // An empty cell: Tab from the nearest cell with findable text, in reading order.
  if (grid.some((r) => r.some((c) => c.span > 1))) throw new Error(`Table ${table} has merged cells, so its empty cell r${row} c${col} can't be reached by Tab. Click into it, then type.`);
  const flat = grid.flatMap((r, ri) => r.map((c, ci) => ({ c, ri, ci })));
  const target = flat.findIndex((x) => x.ri === row - 1 && x.ci === col - 1);
  let best = null;
  flat.forEach((x, k) => { if (usable(x.c) && (!best || Math.abs(k - target) < Math.abs(best.k - target) || (Math.abs(k - target) === Math.abs(best.k - target) && k < best.k))) best = { ...x, k }; });
  if (!best) throw new Error(`Table ${table} has no cell with text to find it by. Click into cell r${row} c${col}, then type.`);
  const i = at(best.ri, best.ci);
  return { find: best.c.paras[0], occurrence: occurrenceOf(blocks, best.c.paras[0], i), tabs: target - best.k, select: false };
}
const TABLE_COMMANDS = {
  insert_row_above: 'Insert row above', insert_row_below: 'Insert row below',
  insert_column_left: 'Insert column left', insert_column_right: 'Insert column right',
  delete_row: 'Delete row', delete_column: 'Delete column', delete_table: 'Delete table',
};

let lastEdit = 0;
// Whether the current tool call has sent anything that can change the document
// (set by the api wrapper in exec), so a failure can say what state it left.
let edited = false;
let finding = false;
async function until(api, id, func, want, ms = 1500, args = []) {
  const end = performance.now() + ms;
  for (;;) {
    const v = await api.page(id, func, args);
    if (want(v)) return v;
    if (performance.now() > end) return null;
    await sleep(40);
  }
}
// Export the document, backing off briefly on HTTP 429 instead of immediately
// firing a second request from the sidepanel (which makes Docs rate-limiting worse).
async function exportDoc(api, id, fmt) {
  let r;
  for (let attempt = 0; attempt < 3; attempt++) {
    r = await api.page(id, pageExport, [fmt]);
    if (r?.body) return r;
    if (r?.err === 'HTTP 429') {
      if (attempt < 2) { await sleep((attempt + 1) * 1500); continue; }
      return r;
    }
    if (r?.url) {
      // The panel can fetch it too (host permission), e.g. if the export redirects cross-origin.
      try { const x = await fetch(r.url, { credentials: 'include' }); if (x.ok) return { body: await x.text() }; } catch {}
    }
    return r;
  }
  return r;
}
// Export the doc and summarize it, after recent edits reach Drive: a short beat for
// "Saving…" to show up, then wait it out.
async function readDoc(api, id, opts = false) {
  const { full = false, checks: wantChecks = true } = typeof opts === 'object' && opts ? opts : { full: !!opts };
  const wait = 400 - (Date.now() - lastEdit);
  if (wait > 0) await sleep(wait);
  let st = null;
  for (let t = 0; t < 40; t++) { st = await api.page(id, pageState); if (!st?.saving) break; await sleep(120); }
  const r = await exportDoc(api, id, 'html');
  if (!r?.body) throw new Error(`Could not export the document (${r?.err || 'no response'}).`);
  // Lists present: the Markdown export tells checklists from bullets (the HTML one can't).
  let checks = null, mdErr = '';
  if (wantChecks && /<ul[\s>]/i.test(r.body)) {
    const m = await exportDoc(api, id, 'md').catch(() => null);
    if (m?.body && !/^\s*</.test(m.body)) checks = markdownChecks(m.body);
    else mdErr = m?.err || 'unavailable';
  }
  let text = summarize(r.body, st || {}, { full, checks });
  if (mdErr) text = text.replace(/\n\n/, `\nNote: Markdown export failed (${mdErr}), so checklists may appear as • bullets below.\n\n`);
  return { text, st };
}
async function focusDoc(api, id) {
  if (!(await api.page(id, pageFocusDoc))) throw new Error('Could not find the Docs editor — is the document fully loaded?');
}
async function fieldOpened(api, id, what) {
  if (!(await until(api, id, pageFocus, (v) => v === 'field'))) throw new Error(`${what} did not open — click into the document text and retry.`);
}
async function closeMenus(api, id) {
  for (let i = 0; i < 3 && (await api.page(id, pageMenuOpen)); i++) { await api.keys(id, 'Escape'); await sleep(60); }
}
// Select a match with Docs' find bar; leaves the selection (or caret) on it.
async function select(api, id, text, n = 1, cursor = 'select') {
  finding = true;
  try { return await selectMatch(api, id, text, n, cursor); } finally { finding = false; }
}
async function selectMatch(api, id, text, n, cursor) {
  await closeMenus(api, id);
  await focusDoc(api, id);
  await api.keys(id, `${M}+f`);
  await fieldOpened(api, id, 'The find bar');
  // Empty the box first: otherwise the "1 of 1" read below can be the previous
  // search's count, and the selection stays on the previous match.
  await api.keys(id, `${M}+a Backspace`);
  await until(api, id, pageFindCount, (c) => !c || c.cur <= 0, 400);
  await api.insertText(id, String(text));
  let c = null;
  for (let t = 0; t < 30; t++) {
    await sleep(50);
    c = await api.page(id, pageFindCount);
    // "0 of 0" can linger from the empty box for a moment, so trust it only after a beat.
    if (c && (c.cur > 0 || (c.total === 0 && t >= 5) || (c.total < 0 && t > 8))) break;
  }
  if (c?.total === 0) { await api.keys(id, 'Escape'); throw new Error(`"${clip(text, 60)}" is not in the document.`); }
  n = Math.max(1, +n || 1);
  if (c?.total > 0) {
    if (n > c.total) {
      await api.keys(id, 'Escape');
      throw new Error(`Only ${c.total} match${c.total === 1 ? '' : 'es'} for "${clip(text, 60)}" (requested occurrence ${n}).`);
    }
    // Docs starts searching from the current cursor position, not the top of the doc,
    // so step modularly from c.cur to the exact requested occurrence n.
    for (let tries = 0; tries < 3 && c?.cur > 0 && c.cur !== n; tries++) {
      const steps = (n - c.cur + c.total) % c.total;
      await api.keys(id, steps === 1 ? 'Enter' : `Enter*${steps}`);
      c = (await until(api, id, pageFindCount, (v) => v && v.cur === n, 600)) || (await api.page(id, pageFindCount));
    }
  } else if (n > 1) {
    await api.keys(id, `Enter*${n - 1}`);
    await sleep(60);
    c = await api.page(id, pageFindCount);
  }
  // Escape closes the find bar and selects the match. If something else took it, press again.
  await api.keys(id, 'Escape');
  if (!(await until(api, id, pageFocus, (v) => v !== 'field', 300))) {
    await api.keys(id, 'Escape');
    await until(api, id, pageFocus, (v) => v !== 'field', 300);
  }
  if (cursor === 'start') await api.keys(id, 'ArrowLeft');
  else if (cursor === 'end') await api.keys(id, 'ArrowRight');
  return c?.total > 0 ? `match ${c.cur} of ${c.total}` : 'match';
}
async function clickFound(api, id, p) {
  await api.mouseEv(id, 'mouseMoved', p.x, p.y, {});
  await api.click(id, p.x, p.y);
}
// A visible control by label (menuFind scoring), polling while it renders. null if absent.
async function findLabel(api, id, label, roles, { wait = 0, exact = false, offscreen = false } = {}) {
  const end = performance.now() + wait;
  for (;;) {
    const p = await api.cs(id, 'menuFind', { label, roles, offscreen }).catch(() => null);
    if (p && (!exact || p.exact)) return p;
    if (performance.now() >= end) return null;
    await sleep(60);
  }
}
async function clickLabel(api, id, label, roles, opts) {
  const p = await findLabel(api, id, label, roles, { wait: 400, ...opts });
  if (!p) throw new Error(`Could not find "${label}" on screen.`);
  await clickFound(api, id, p);
  await api.cs(id, 'settle', 60, 500);
  return p;
}
// Like clickLabel, but expands Docs' "More" toolbar overflow first when a button is hidden on narrow viewports.
async function openToolbarOverflow(api, id) {
  const more = await api.page(id, pageMoreToolbar);
  if (!more || more.expanded) return false;
  await clickFound(api, id, more);
  await api.cs(id, 'settle', 60, 450);
  return true;
}
async function clickToolbar(api, id, label, roles, opts) {
  let p = await findLabel(api, id, label, roles, { wait: 350, ...opts });
  if (!p && (await openToolbarOverflow(api, id))) {
    p = await findLabel(api, id, label, roles, { wait: 600, ...opts });
  }
  if (!p) throw new Error(`Could not find "${label}" on screen.`);
  await clickFound(api, id, p);
  await api.cs(id, 'settle', 60, 500);
  return p;
}
const normName = (s) => String(s || '').toLowerCase().replace(/[‘’'"“”►]/g, '').replace(/\s+/g, ' ').trim();
const toolbarIs = (api, id, label, want) => until(api, id, pageToolbar, (v) => v != null && [normName(want), normName(want) + ' text'].includes(normName(v)), 500, [label])
  .then((v) => v != null);

async function paragraphStyle(api, id, name) {
  let err = null;
  for (const path of [['Format', 'Paragraph styles', name, `Apply '${name}'`], ['Styles', name]]) {
    try { await api.exec('menu', { path, tab_id: id }); }
    catch (e) { err ||= e; await closeMenus(api, id); continue; }
    await closeMenus(api, id);
    const shown = await api.page(id, pageToolbar, ['Styles']);
    // No readable toolbar: trust the menu. Otherwise it must show the new style.
    if (shown == null || (await toolbarIs(api, id, 'Styles', name))) return;
    err = new Error(`the Styles box shows "${shown}"`);
  }
  throw new Error(`Could not apply ${name}: ${err?.message}`);
}

const ITEM_ROLES = ['menuitemcheckbox', 'menuitem', 'menuitemradio', 'option'];
// Any Google font: pick it from the toolbar's font menu, or add it from More fonts first.
async function setFont(api, id, font) {
  font = String(font).trim();
  const fromMenu = async () => {
    await clickToolbar(api, id, 'Font', ['listbox', 'combobox', 'button']);
    const p = await findLabel(api, id, font, ITEM_ROLES, { wait: 300, exact: true, offscreen: true });
    if (!p) return false;
    await clickFound(api, id, p);
    await api.cs(id, 'settle', 60, 500);
    return true;
  };
  if (await fromMenu()) return 'font';
  await clickLabel(api, id, 'More fonts', ITEM_ROLES);
  const box = await findLabel(api, id, 'Search', ['textbox', 'searchbox', 'combobox'], { wait: 3000 });
  if (!box) { await api.keys(id, 'Escape'); throw new Error('The More fonts dialog did not open.'); }
  await clickFound(api, id, box);
  await api.keys(id, `${M}+a`);
  await api.insertText(id, font);
  const opt = await findLabel(api, id, font, ['option', 'menuitemcheckbox', 'checkbox', 'menuitem'], { wait: 2500, exact: true, offscreen: true });
  if (!opt) { await api.keys(id, 'Escape'); throw new Error(`"${font}" is not in Docs' font library.`); }
  if (!opt.checked) await clickFound(api, id, opt);
  const ok = (await findLabel(api, id, 'OK', ['button'], { wait: 600, exact: true })) || (await findLabel(api, id, 'Done', ['button'], { wait: 300, exact: true }));
  if (!ok) { await api.keys(id, 'Escape'); throw new Error('Could not confirm the More fonts dialog.'); }
  await clickFound(api, id, ok);
  await api.cs(id, 'settle', 80, 700);
  await focusDoc(api, id);
  if (await toolbarIs(api, id, 'Font', font)) return 'font (added from More fonts)';
  if (await fromMenu()) return 'font (added from More fonts)';
  await closeMenus(api, id);
  throw new Error(`Added "${font}" but could not pick it from the font menu.`);
}

// Focus the size box without clicking it, type, Enter, then check the box shows
// the new size once the selection is back in the document. One retry by click.
async function setSize(api, id, size) {
  const want = String(+size);
  const shows = async () => { await focusDoc(api, id); return until(api, id, pageFontSize, (v) => v === want, 600, [false]); };
  if ((await api.page(id, pageFontSize, [true])) != null) {
    await api.insertText(id, want);
    await api.keys(id, 'Enter');
    await api.cs(id, 'settle', 60, 400);
    await closeMenus(api, id);
    if (await shows()) return;
  }
  let box = await findLabel(api, id, 'Font size', ['textbox', 'combobox', 'spinbutton'], { wait: 400 });
  if (!box && (await openToolbarOverflow(api, id))) {
    box = await findLabel(api, id, 'Font size', ['textbox', 'combobox', 'spinbutton'], { wait: 600 });
  }
  if (!box) throw new Error('Could not find the Font size box.');
  await clickFound(api, id, box);
  await api.keys(id, `${M}+a`);
  await api.insertText(id, want);
  await api.keys(id, 'Enter');
  await api.cs(id, 'settle', 60, 400);
  await closeMenus(api, id);
  if (!(await shows())) throw new Error(`Size ${want} did not stick (the size box shows ${(await api.page(id, pageFontSize, [false])) ?? '?'}).`);
}

// Real keystrokes, one character at a time, for widgets that ignore inserted
// text (equation editor, title box). gap: pause between keys.
async function typeKeys(api, id, s, gap = 0) {
  for (const ch of String(s)) {
    await api.keys(id, ch === ' ' ? 'Space' : ch);
    if (gap) await sleep(/[\^_\\]/.test(ch) ? gap * 2 : gap);
  }
}

// "#15c", "1155cc", "blue", "rgb(…)" → "#1155cc".
export function toHex(c) {
  const s = String(c).trim();
  const h = s.replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(h)) return '#' + h.toLowerCase();
  if (/^[0-9a-f]{3}$/i.test(h)) return '#' + [...h].map((x) => x + x).join('').toLowerCase();
  const ctx = new OffscreenCanvas(1, 1).getContext('2d');
  ctx.fillStyle = '#010203';
  ctx.fillStyle = s;
  if (ctx.fillStyle === '#010203') throw new Error(`Unknown color "${c}" — use a hex value like #1155cc.`);
  return ctx.fillStyle;
}
// Docs palette names for common colors: clicking a swatch is faster and surer than the hex box.
const SWATCH = {
  '#000000': 'black', '#434343': 'dark gray 4', '#666666': 'dark gray 3', '#999999': 'dark gray 2', '#cccccc': 'gray', '#ffffff': 'white',
  '#980000': 'red berry', '#ff0000': 'red', '#ff9900': 'orange', '#ffff00': 'yellow', '#00ff00': 'green', '#00ffff': 'cyan',
  '#4a86e8': 'cornflower blue', '#0000ff': 'blue', '#9900ff': 'purple', '#ff00ff': 'magenta', '#1155cc': 'dark cornflower blue 2',
};
// Text or highlight color: a palette swatch when one matches, else the Custom… hex box.
async function setColor(api, id, button, value) {
  const none = /^(none|clear|transparent|off)$/i.test(String(value).trim());
  const hex = none ? null : toHex(value);
  await clickToolbar(api, id, button, ['button', 'listbox', 'combobox']);
  if (none) {
    await clickLabel(api, id, 'None', ['button', 'menuitem', 'option'], { exact: true });
    return 'none';
  }
  const sw = SWATCH[hex] && (await until(api, id, pageSwatch, Boolean, 400, [SWATCH[hex]]));
  if (sw) {
    await clickFound(api, id, sw);
    await api.cs(id, 'settle', 60, 400);
    await focusDoc(api, id);
    return `${hex} (${SWATCH[hex]})`;
  }
  await clickLabel(api, id, 'Custom', ['button', 'menuitem'], { exact: true });
  const box = await findLabel(api, id, 'Hex color', ['textbox'], { wait: 1500 });
  if (!box) { await api.keys(id, 'Escape'); throw new Error('The custom color box did not open.'); }
  await clickFound(api, id, box);
  await api.keys(id, `${M}+a`);
  await api.insertText(id, hex);
  await clickLabel(api, id, 'OK', ['button'], { exact: true });
  await focusDoc(api, id);
  return hex;
}

// Pasted raw <table>s come out borderless and shrink-wrapped to their content in Docs.
// Default them to crisp borders and full page width unless the HTML says otherwise.
export function ensureTableBorders(html) {
  return String(html).replace(/<table\b([^>]*)>/gi, (m, attrs) => {
    const style = attrs.match(/\bstyle\s*=\s*"([^"]*)"/i)?.[1] ?? '';
    const add = [];
    let extra = '';
    if (!/\bborder\s*=/i.test(attrs) && !/\bborder(?:-collapse|-width|-style)?\s*:/i.test(style)) { extra += ' border="1"'; add.push('border-collapse:collapse'); }
    if (!/\bwidth\s*=/i.test(attrs) && !/(?:^|;)\s*width\s*:/i.test(style)) { extra += ' width="100%"'; add.push('width:100%'); }
    if (!add.length) return m;
    const css = add.join(';');
    const rest = /\bstyle\s*=/i.test(attrs) ? attrs.replace(/\bstyle\s*=\s*"([^"]*)"/i, (_, s) => `style="${css};${s}"`) : `${attrs} style="${css}"`;
    return `<table${extra}${rest}>`;
  });
}

// Docs sizes a pasted <img> from inline style width AND height (as its own clipboard
// HTML does) and ignores width/height attributes, so the image lands at its natural size.
// Turn the requested size into both style values, getting the missing one from the
// image's natural aspect ratio. natural(src) → { w, h } or null. Returns the new HTML
// and the sizes asked for (px), in document order.
const LEN = { px: 1, pt: 96 / 72, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 };
const toPx = (v) => { const m = String(v ?? '').trim().match(/^([\d.]+)\s*(px|pt|in|cm|mm)?$/i); return m ? +m[1] * LEN[(m[2] || 'px').toLowerCase()] : 0; };
export async function sizeImages(html, natural) {
  const tags = [...String(html).matchAll(/<img\b[^>]*>/gi)];
  const wanted = [];
  const broken = [];
  let out = '', at = 0;
  for (const t of tags) {
    const tag = t[0];
    const attr = (n) => tag.match(new RegExp(`\\b${n}\\s*=\\s*["']?([^"'\\s>]+)`, 'i'))?.[1];
    const style = tag.match(/\bstyle\s*=\s*"([^"]*)"/i)?.[1] || '';
    const css = (n) => style.match(new RegExp(`(?:^|;)\\s*${n}\\s*:\\s*([^;]+)`, 'i'))?.[1];
    let w = toPx(css('width') || attr('width')), h = toPx(css('height') || attr('height'));
    let next = tag;
    const src = attr('src')?.replace(/&amp;/g, '&');
    let failed = false;
    if (w || h) {
      if (!w || !h) {
        const n = await natural(src).catch(() => null);
        if (n?.err) { broken.push({ src, err: n.err }); failed = true; }
        else if (n?.w && n?.h) { if (!h) h = (w * n.h) / n.w; else w = (h * n.w) / n.h; }
      }
      if (w && h) {
        w = Math.round(w); h = Math.round(h);
        const rest = style.replace(/(?:^|;)\s*(?:width|height)\s*:[^;]*/gi, '').replace(/^;+/, '');
        const st = `width:${w}px;height:${h}px${rest ? ';' + rest : ''}`;
        next = /\bstyle\s*=/i.test(tag) ? tag.replace(/\bstyle\s*=\s*"[^"]*"/i, `style="${st}"`) : tag.replace(/^<img\b/i, `<img style="${st}"`);
        next = next.replace(/\b(width|height)\s*=\s*["']?[^"'\s>]+["']?/gi, (m, k) => `${k}="${k === 'width' ? w : h}"`);
        if (!/\bwidth\s*=/i.test(next)) next = next.replace(/^<img\b/i, `<img width="${w}" height="${h}"`);
      }
      wanted.push(failed ? null : { w: Math.round(w), h: Math.round(h) });
    } else {
      if (src && /^https?:/i.test(src)) {
        const n = await natural(src).catch(() => null);
        if (n?.err) broken.push({ src, err: n.err });
      }
      wanted.push(null);
    }
    out += html.slice(at, t.index) + next;
    at = t.index + tag.length;
  }
  return { html: out + String(html).slice(at), wanted, broken };
}
async function naturalSize(src) {
  if (!src || !/^(https?:|data:)/i.test(src)) return null;
  let r;
  try { r = await fetch(src); } catch (e) { return { err: String(e?.message || 'fetch failed') }; }
  if (!r.ok) return { err: `HTTP ${r.status}` };
  try {
    const b = await createImageBitmap(await r.blob());
    const n = { w: b.width, h: b.height };
    b.close?.();
    return n;
  } catch { return { err: 'unreadable image' }; }
}

const STYLE_HINT = 'title, subtitle, normal, heading1…heading6';
const LIST_SPEC = {
  numbered: ['7', 'Numbered list'], number: ['7', 'Numbered list'], ordered: ['7', 'Numbered list'],
  bulleted: ['8', 'Bulleted list'], bullet: ['8', 'Bulleted list'], bullets: ['8', 'Bulleted list'],
  checklist: ['9', 'Checklist'], check: ['9', 'Checklist'],
};

async function run(name, a, api) {
  const id = await api.resolveTab(a);
  const tab = await chrome.tabs.get(id);
  if (!DOC_RE.test(tab.url || '')) throw new Error(api.agent.lockedTabId != null ? 'The locked tab is not a Google Doc.' : 'The current tab is not a Google Doc. Switch to it (tab_switch) first.');
  switch (name) {
    case 'gdocs_read': {
      const { text, st } = await readDoc(api, id, !!a.full);
      return { text, label: `Read “${clip(st?.title || 'document', 40)}”` };
    }

    case 'gdocs_header': {
      if (a.header == null && a.footer == null && !a.page_numbers) throw new Error('gdocs_header needs header, footer and/or page_numbers.');
      const out = [];
      const written = [];
      const headerLine = (s, which) => (s.match(new RegExp(`^${which}: (.*)$`, 'm')) || [])[1] || '';
      for (const which of ['Header', 'Footer']) {
        const text = a[which.toLowerCase()];
        if (text == null || text === '') continue;
        await closeMenus(api, id);
        await focusDoc(api, id);
        await api.exec('menu', { path: ['Insert', 'Page elements', which, which], tab_id: id });
        await api.cs(id, 'settle', 60, 500);
        // Inserting/re-opening a header/footer puts the caret in it; select all first so retries overwrite rather than append.
        await focusDoc(api, id);
        await api.keys(id, `${M}+a Backspace`);
        await api.insertText(id, String(text));
        await sleep(120);
        await api.keys(id, 'Escape');
        lastEdit = Date.now();
        written.push([which, String(text)]);
      }
      let pageNumWhere = null;
      if (a.page_numbers) {
        pageNumWhere = /head/i.test(a.page_numbers) ? 'header' : 'footer';
        await closeMenus(api, id);
        await focusDoc(api, id);
        await api.exec('menu', { path: ['Insert', 'Page elements', 'Page numbers'], tab_id: id });
        const pick = await findLabel(api, id, `Page number in ${pageNumWhere} starting on the first page`, ['menuitem', 'menuitemradio', 'option', 'button'], { wait: 1200 });
        if (!pick) { await closeMenus(api, id); throw new Error(`The page-number choices did not show (Insert › Page elements › Page numbers).${written.length ? ' Typed: ' + written.map(([w]) => w.toLowerCase()).join(', ') : ''}`); }
        await clickFound(api, id, pick);
        await api.cs(id, 'settle', 60, 600);
        await api.keys(id, 'Escape');
        lastEdit = Date.now();
      }
      // Verify header, footer and page numbers in ONE HTML-only export (avoids Docs' /export 429 limit).
      const { text: doc } = await readDoc(api, id, { checks: false });
      for (const [which, text] of written) {
        const line = headerLine(doc, which);
        if (!line.toLowerCase().includes(text.toLowerCase().slice(0, 40))) {
          const body = doc.split('\n\n').slice(1).join('\n');
          const inBody = body.includes(text.slice(0, 40));
          if (inBody && written.length === 1 && !pageNumWhere) await api.keys(id, `${M}+z`);
          throw new Error(`The ${which.toLowerCase()} does not show "${clip(text, 40)}" (${which}: ${line || 'none'})${inBody && written.length === 1 && !pageNumWhere ? '; the text landed in the body and was undone' : ''}. Click inside the ${which.toLowerCase()} area, then type the text.${out.length ? ' Already done: ' + out.join(', ') : ''}`);
        }
        out.push(`${which.toLowerCase()} "${clip(text, 40)}" (checked)`);
      }
      if (pageNumWhere) {
        if (pageNumWhere === 'footer' && !/^Footer: /m.test(doc)) throw new Error(`Clicked the footer page-number option but the export shows no footer.${out.length ? ' Already done: ' + out.join(', ') : ''}`);
        out.push(`page numbers in the ${pageNumWhere}${pageNumWhere === 'footer' ? ' (footer present in export)' : ''}`);
      }
      return { text: `Done: ${out.join(', ')}.`, label: 'Header/footer' };
    }

    case 'gdocs_image': {
      const out = [];
      // Select the image: an inline image is one character, so step onto it with the keyboard
      // from the start of the paragraph right after it (e.g. its caption).
      if (a.before) {
        await select(api, id, a.before, a.occurrence, 'start');
        await api.keys(id, 'ArrowLeft');
        await api.keys(id, 'Shift+ArrowLeft');
        await api.cs(id, 'settle', 60, 400);
      }
      const opts = await findLabel(api, id, 'Image options', ['button'], { wait: 600, exact: true });
      if (!opts) throw new Error(a.before ? `No image got selected right before "${clip(a.before, 40)}" (it may not be inline). Click the image once, then call gdocs_image without before.` : 'No image is selected. Click the image once (or pass before = the text right after it), then call gdocs_image.');
      if (a.width) {
        const widthBox = () => findLabel(api, id, 'Width', ['spinbutton', 'textbox'], { wait: 500, exact: true });
        await clickFound(api, id, opts);
        await api.cs(id, 'settle', 60, 600);
        let box = await widthBox();
        if (!box) { await clickLabel(api, id, 'Size & rotation', ['button', 'tab', 'heading']); box = await widthBox(); }
        if (!box) throw new Error('The Width box did not show in Image options › Size & rotation.');
        await clickFound(api, id, box);
        await api.keys(id, `${M}+a`);
        await api.insertText(id, String(+a.width));
        await api.keys(id, 'Enter');
        await api.cs(id, 'settle', 60, 500);
        const shown = ((await widthBox())?.desc || '').match(/value="([^"]*)"/)?.[1];
        const close = await findLabel(api, id, 'Close side sheet', ['button'], { wait: 300 });
        if (close) { await clickFound(api, id, close); await api.cs(id, 'settle', 60, 400); }
        out.push(`width ${a.width}in${shown ? ` (box shows ${shown})` : ''}`);
      }
      if (a.wrap) {
        const label = { inline: 'In line', wrap: 'Wrap text', break: 'Break text', behind: 'Behind text', front: 'In front of text' }[String(a.wrap).toLowerCase()];
        if (!label) throw new Error('wrap: inline, wrap, break, behind or front');
        const btn = await findLabel(api, id, 'Wrap text options', ['button'], { wait: 600, exact: true });
        if (!btn) throw new Error(`The image is no longer selected (no "Wrap text options" button). Click it and call gdocs_image again with only wrap.${out.length ? ' Already done: ' + out.join(', ') : ''}`);
        await clickFound(api, id, btn);
        const item = await findLabel(api, id, label, ['menuitemradio', 'menuitem', 'option'], { wait: 800, exact: true });
        if (!item) { await closeMenus(api, id); throw new Error(`No "${label}" option in the wrap menu.`); }
        await clickFound(api, id, item);
        await api.cs(id, 'settle', 60, 500);
        // Confirm by reopening the menu: the chosen mode is the checked one.
        await clickFound(api, id, btn);
        const again = await findLabel(api, id, label, ['menuitemradio', 'menuitem', 'option'], { wait: 600, exact: true });
        await closeMenus(api, id);
        if (again && !again.checked) throw new Error(`"${label}" is not checked after clicking it.${out.length ? ' Already done: ' + out.join(', ') : ''}`);
        out.push(`wrap "${label}"${again ? ' (checked)' : ''}`);
      }
      lastEdit = Date.now();
      return { text: `Image: ${out.join(', ') || 'selected'}.`, label: 'Image options' };
    }

    case 'gdocs_write': {
      let where = 'at the cursor';
      if (a.replace) where = `replacing “${clip(a.replace, 30)}” (${await select(api, id, a.replace, a.occurrence)})`;
      else if (a.after) where = `after “${clip(a.after, 30)}” (${await select(api, id, a.after, a.occurrence, 'end')})`;
      else if (a.before) where = `before “${clip(a.before, 30)}” (${await select(api, id, a.before, a.occurrence, 'start')})`;
      else {
        await focusDoc(api, id);
        if (a.at === 'end') { await api.keys(id, MAC ? 'Meta+ArrowDown' : 'Control+End'); where = 'at the end'; }
        else if (a.at === 'start') { await api.keys(id, MAC ? 'Meta+ArrowUp' : 'Control+Home'); where = 'at the start'; }
      }
      let html = a.html != null ? ensureTableBorders(String(a.html)) : a.markdown != null ? ensureTableBorders(api.mdToHtml(a.markdown)) : null;
      let wanted = [], broken = [];
      if (html != null && /<img\b/i.test(html)) ({ html, wanted, broken } = await sizeImages(html, api.naturalSize || naturalSize));
      if (html == null && a.text == null) throw new Error('gdocs_write needs markdown, html or text');
      const chunks = html != null ? html.split(/<!--\s*pagebreak\s*-->/i) : String(a.text).split(/^\s*\\pagebreak\s*$/m);
      let last = '';
      for (let i = 0; i < chunks.length; i++) {
        if (i) await api.keys(id, `${M}+Enter`);
        // Only HTML gets trimmed: plain text keeps a leading/trailing space (e.g. " Next sentence." after "end.").
        const c = html != null ? chunks[i].trim() : chunks[i].replace(/^\n+|\n+$/g, '');
        if (!c.trim()) continue;
        if (html != null) { last = await api.paste(id, { html: `<html><body>${c}</body></html>`, clipboard: a.clipboard }); continue; }
        // Plain text is typed in (as the type tool does), with Enter between lines. A synthetic
        // paste of plain text over a selection in Suggesting mode left only "Delete … Add space".
        const parts = c.split('\n');
        for (let k = 0; k < parts.length; k++) {
          if (k) await api.keys(id, 'Enter');
          if (parts[k]) await api.insertText(id, parts[k]);
        }
      }
      lastEdit = Date.now();
      const count = (re) => (html?.match(re) || []).length;
      const imgCount = count(/<img\s/gi);
      let warn = '';
      if (imgCount) {
        await sleep(450);
        const toast = await api.page(id, pageToast);
        if (toast) warn = ` Warning: Docs showed "${toast}" — try a different public image URL.`;
        else if (broken.length) warn = ` Warning: image URL failed to load (${broken.map((b) => `${clip(b.src, 80)} → ${b.err}`).join(', ')}) — Docs will not display it; replace it with a working public image URL.`;
        // Sizes asked for: check the export (HTML only), since Docs may still keep the natural size.
        if (!toast && !broken.length && wanted.some(Boolean)) {
          try {
            await sleep(600);
            const { text } = await readDoc(api, id, { checks: false });
            const got = [...text.matchAll(/\[image (\d+)×(\d+)px/g)].map((m) => +m[1]);
            const off = wanted.map((w) => w?.w).filter(Boolean).filter((w) => !got.some((g) => Math.abs(g - w) <= Math.max(4, w * 0.05)));
            warn += !got.length
              ? ` Warning: pasted image has no dimensions in the export (Docs likely could not fetch the URL) — replace it with a working public image URL.`
              : off.length
                ? ` Image size did not take (asked ${off.map((w) => w + 'px').join(', ')}; export shows ${got.map((g) => g + 'px').join(', ')} wide) — fix it with gdocs_image width.`
                : ` Image size checked (${wanted.filter(Boolean).map((w) => `${w.w}×${w.h}px`).join(', ')}).`;
          } catch {}
        }
      }
      const parts = [count(/<h[1-6][\s>]/gi) && `${count(/<h[1-6][\s>]/gi)} headings`, count(/<table[\s>]/gi) && `${count(/<table[\s>]/gi)} tables`,
        imgCount && `${imgCount} images`, chunks.length > 1 && `${chunks.length - 1} page breaks`].filter(Boolean);
      const via = /clipboard/.test(last) ? ' via clipboard' : '';
      const verb = html != null ? 'Pasted' : 'Typed';
      return { text: `${verb} ${where}${parts.length ? ': ' + parts.join(', ') : ''}${via}.${warn}`, label: `Wrote ${where}` };
    }

    case 'gdocs_select': {
      if (a.cursor === 'doc_start' || a.cursor === 'doc_end') {
        await closeMenus(api, id);
        await focusDoc(api, id);
        const start = a.cursor === 'doc_start';
        await api.keys(id, start ? (MAC ? 'Meta+ArrowUp' : 'Control+Home') : (MAC ? 'Meta+ArrowDown' : 'Control+End'));
        return { text: `Cursor at the ${start ? 'start' : 'end'} of the document.`, label: `Cursor at document ${start ? 'start' : 'end'}` };
      }
      if (!a.text) throw new Error('gdocs_select needs text (or cursor "doc_start" / "doc_end").');
      const m = await select(api, id, a.text, a.occurrence, a.cursor || 'select');
      const style = await api.page(id, pageToolbar, ['Styles']).catch(() => null);
      const what = a.cursor === 'start' ? 'Cursor before' : a.cursor === 'end' ? 'Cursor after' : 'Selected';
      return { text: `${what} “${clip(a.text, 60)}” (${m}${style ? `, style: ${style}` : ''}).`, label: `${what} “${clip(a.text, 30)}”` };
    }

    case 'gdocs_format': {
      const done = [];
      if (a.text) done.push(`selected “${clip(a.text, 30)}” (${await select(api, id, a.text, a.occurrence)})`);
      else await focusDoc(api, id);
      if (a.clear_formatting) { await api.keys(id, `${M}+\\`); done.push('cleared formatting'); }
      if (a.style) {
        const s = String(a.style).toLowerCase().replace(/[\s_-]+/g, '');
        const h = s.match(/^(?:heading|h)([1-6])$/);
        if (s === 'title' || s === 'subtitle') { await paragraphStyle(api, id, s === 'title' ? 'Title' : 'Subtitle'); await focusDoc(api, id); }
        else {
          const name = h ? `Heading ${h[1]}` : s === 'normal' || s === 'normaltext' ? 'Normal text' : null;
          if (!name) throw new Error(`Unknown style "${a.style}" (${STYLE_HINT})`);
          await api.keys(id, `${M}+Alt+${h ? h[1] : 0}`);
          if (!(await toolbarIs(api, id, 'Styles', name)) && (await api.page(id, pageToolbar, ['Styles'])) != null) await paragraphStyle(api, id, name);
          await focusDoc(api, id);
        }
        done.push(`style ${a.style}`);
      }
      if (a.list) {
        const spec = LIST_SPEC[String(a.list).toLowerCase()];
        if (!spec) throw new Error('list: numbered, bulleted or checklist');
        const [k, label] = spec;
        const on = await api.page(id, pagePressed, [label]);
        if (on !== true) await api.keys(id, `${M}+Shift+${k}`);
        if (on != null && !(await until(api, id, pagePressed, (v) => v === true, 400, [label]))) {
          throw new Error(`${label} did not turn on.${done.length ? ` Already done: ${done.join(', ')}.` : ''}`);
        }
        done.push(`${a.list} list`);
      }
      if (a.checked != null) {
        await api.keys(id, `${M}+Alt+Enter`);
        done.push(a.checked ? 'checked off' : 'unchecked');
      }
      for (const [k, key, label] of [['bold', 'b', 'Bold'], ['italic', 'i', 'Italic'], ['underline', 'u', 'Underline']]) {
        if (a[k] == null) continue;
        const on = await api.page(id, pagePressed, [label]);
        if (on !== !!a[k]) await api.keys(id, `${M}+${key}`);
        if (on != null && !(await until(api, id, pagePressed, (v) => v === !!a[k], 400, [label]))) {
          throw new Error(`${label} did not turn ${a[k] ? 'on' : 'off'}.${done.length ? ` Already done: ${done.join(', ')}.` : ''}`);
        }
        done.push(`${a[k] ? '' : 'not '}${k}${on == null ? ' (toggled; state unknown)' : ''}`);
      }
      if (a.strikethrough != null) { await api.keys(id, MAC ? 'Meta+Shift+x' : 'Alt+Shift+5'); done.push('toggled strikethrough'); }
      if (a.align) {
        const k = { left: 'l', center: 'e', right: 'r', justify: 'j', justified: 'j' }[String(a.align).toLowerCase()];
        if (!k) throw new Error('align: left, center, right or justify');
        await api.keys(id, `${M}+Shift+${k}`);
        done.push(`align ${a.align}`);
      }
      if (a.link) {
        await api.keys(id, `${M}+k`);
        await fieldOpened(api, id, 'The link box');
        const dlg = await until(api, id, pageLinkDialog, (d) => d?.open, 500);
        if (dlg?.open) {
          // Editing an existing link focuses "Anchor Text" instead of "Link"; move to the Link box and clear it.
          if (!dlg.linkFocused) { await api.click(id, dlg.link.x, dlg.link.y); await sleep(60); }
          await api.keys(id, `${M}+a Backspace`);
        }
        await api.insertText(id, String(a.link));
        await api.keys(id, 'Enter');
        if (dlg?.open) {
          let closed = await until(api, id, pageLinkDialog, (d) => !d?.open, 500);
          if (!closed) {
            const d = await api.page(id, pageLinkDialog);
            if (d?.open && d.apply && !d.applyDisabled) {
              await clickFound(api, id, d.apply);
              closed = await until(api, id, pageLinkDialog, (d2) => !d2?.open, 800);
            }
          }
          if (!closed) {
            await api.keys(id, 'Escape');
            throw new Error(`The link dialog did not apply "${clip(a.link, 60)}".${done.length ? ` Already done: ${done.join(', ')}.` : ''}`);
          }
        }
        done.push(`link → ${clip(a.link, 60)}`);
      }
      // Toolbar settings last: keyboard shortcuts above need the caret in the document.
      // A failure here keeps what already worked in the message.
      const step = async (f) => {
        try { done.push(await f()); }
        catch (e) { lastEdit = Date.now(); await closeMenus(api, id).catch(() => {}); throw new Error(`${e.message}${done.length ? ` Already done: ${done.join(', ')}.` : ''}`); }
      };
      if (a.font) await step(async () => `${await setFont(api, id, a.font)} ${a.font}`);
      if (a.size) await step(async () => { await setSize(api, id, a.size); return `size ${a.size}`; });
      if (a.color) await step(async () => `color ${await setColor(api, id, 'Text color', a.color)}`);
      if (a.highlight) await step(async () => `highlight ${await setColor(api, id, 'Highlight color', a.highlight)}`);
      // Hand the keyboard back to the document for whatever runs next.
      if (a.font || a.size || a.color || a.highlight) await focusDoc(api, id);
      lastEdit = Date.now();
      // Check the toolbar against what was asked, so the result can be trusted without a re-read.
      if (a.font) {
        const shown = await api.page(id, pageToolbar, ['Font']);
        if (shown && !(await toolbarIs(api, id, 'Font', a.font))) throw new Error(`The font box shows "${shown}", not ${a.font}. Already done: ${done.join(', ')}.`);
      }
      return { text: `Done: ${done.join(', ') || 'nothing to change'}. Style, bold/italic/underline, font and size were checked against the toolbar.`, label: `Formatted${a.text ? ` “${clip(a.text, 30)}”` : ''}` };
    }

    case 'gdocs_comment': {
      const out = [];
      if (a.comment) {
        if (!a.text) throw new Error('A new comment needs text (the passage to anchor it to).');
        const m = await select(api, id, a.text, a.occurrence);
        await api.keys(id, `${M}+Alt+m`);
        await fieldOpened(api, id, 'The comment box');
        // An @mention opens a people picker that covers the Post button; pick the person
        // from it so the mention becomes a real chip (and the picker closes).
        const mentions = [];
        for (const part of String(a.comment).split(/(@[^\s@]+(?:@[^\s,;:!?)]+)?)/)) {
          if (!part) continue;
          if (!part.startsWith('@')) { await api.insertText(id, part); continue; }
          const who = part.replace(/[.,;:!?)]+$/, '');
          await api.insertText(id, who);
          await api.keys(id, 'Space Backspace');
          const opt = await until(api, id, pageMentionOption, Boolean, 1500, [who]);
          if (opt) { await clickFound(api, id, opt); await sleep(150); mentions.push(who); }
          if (part.length > who.length) await api.insertText(id, part.slice(who.length));
        }
        // Docs enables the "Post Comment" button on key events, which inserted text doesn't send.
        await api.keys(id, 'Space Backspace');
        await sleep(100);
        let draft = await api.page(id, pageCommentDraft);
        if (draft?.post && !draft.postDisabled) await clickFound(api, id, draft.post);
        else await api.keys(id, `${M}+Enter`);
        let closed = await until(api, id, pageCommentDraft, (d) => !d?.open, 2500);
        if (!closed) {
          // Something may cover the button (a picker, a tooltip): post from the keyboard instead.
          if ((await api.page(id, pageFocus)) === 'field') await api.keys(id, `${M}+Enter`);
          closed = await until(api, id, pageCommentDraft, (d) => !d?.open, 1200);
        }
        if (!closed) {
          draft = await api.page(id, pageCommentDraft);
          if (draft?.post && !draft.postDisabled) {
            await clickFound(api, id, draft.post);
            closed = await until(api, id, pageCommentDraft, (d) => !d?.open, 1500);
          }
        }
        if (!closed) {
          draft = await api.page(id, pageCommentDraft);
          const dlg = await api.page(id, pageDialogText);
          throw new Error(`The comment did not post (still open in draft: "${clip(draft?.boxText || a.comment, 60)}")${dlg ? `. A dialog is open: "${dlg}"` : ''}.`);
        }
        await sleep(150);
        const dlg = await api.page(id, pageDialogText);
        out.push(`Commented on “${clip(a.text, 40)}” (${m}): "${clip(a.comment, 80)}"${mentions.length ? ` — ${mentions.join(', ')} picked from the people list (mention chip)` : ''}.${dlg ? ` A dialog opened after posting: "${dlg}" — answer it.` : ''}`);
      }
      if (a.reply || a.resolve) {
        // The thread: one named by its comment text, else the comment just added.
        const thread = a.thread || a.comment;
        if (!thread) throw new Error('reply/resolve need thread (words from that comment).');
        await closeMenus(api, id);
        const card = async () => { const c = await api.page(id, pageCard, [thread]); if (c?.err) throw new Error(c.err); return c; };
        // Docs only draws cards near the visible page: go to the anchored passage first when given.
        if (!a.comment && a.text) { await select(api, id, a.text, a.occurrence); await api.cs(id, 'settle', 60, 400); }
        let c = (a.comment ? await until(api, id, pageCard, (v) => v && !v.err, 1500, [thread]) : null) || await api.page(id, pageCard, [thread]);
        if (c?.err) {
          if (/^No comment card/.test(c.err) && !a.text) throw new Error(`${c.err} Cards are drawn only near the visible part of the document: pass text = the passage the comment is on, so the tool goes there first.`);
          throw new Error(c.err);
        }
        // Clicking the card makes it the active thread, which shows its reply box and buttons.
        await clickFound(api, id, c.head);
        await api.cs(id, 'settle', 60, 400);
        if (a.reply) {
          c = await card();
          if (!c.box) throw new Error(`The reply box did not show on the card "${clip(c.text, 60)}".`);
          await api.click(id, c.box.x, c.box.y);
          await sleep(80);
          await api.insertText(id, String(a.reply));
          // Docs enables the Reply button on key events, which inserted text doesn't send.
          await api.keys(id, 'Space Backspace');
          c = await card();
          if (c.send) await clickFound(api, id, c.send); else await api.keys(id, `${M}+Enter`);
          const posted = await until(api, id, pageCard, (v) => v && !v.err && !v.boxText && v.text.includes(String(a.reply).replace(/\s+/g, ' ').trim().slice(0, 40)), 2500, [thread]);
          if (!posted) throw new Error(`The reply did not post (the reply box still holds "${clip((await card()).boxText, 60)}").${out.length ? ' ' + out.join(' ') : ''}`);
          out.push(`Replied "${clip(a.reply, 60)}".`);
        }
        if (a.resolve) {
          c = await card();
          if (!c.resolve) { await api.mouseEv(id, 'mouseMoved', c.head.x, c.head.y, {}); await sleep(150); c = await card(); }
          if (!c.resolve) throw new Error(`No "Mark as resolved" button on the card "${clip(c.text, 60)}".${out.length ? ' ' + out.join(' ') : ''}`);
          await clickFound(api, id, c.resolve);
          const gone = await until(api, id, pageCard, (v) => v?.err, 2000, [thread]);
          if (!gone) throw new Error(`The thread is still open after clicking resolve.${out.length ? ' ' + out.join(' ') : ''}`);
          out.push('Resolved the thread.');
        }
      }
      if (!out.length) throw new Error('Nothing to do: give comment (new), reply, or resolve.');
      lastEdit = Date.now();
      return { text: out.join(' '), label: a.comment ? `Commented on “${clip(a.text, 30)}”` : a.resolve ? 'Resolved comment' : 'Replied to comment' };
    }

    case 'gdocs_rename': {
      const box = await api.page(id, pageTitleBox);
      if (!box) throw new Error('Could not find the title box.');
      await api.click(id, box.x, box.y);
      await sleep(80);
      await api.keys(id, `${M}+a`);
      await typeKeys(api, id, a.title);
      await api.keys(id, 'Enter');
      await focusDoc(api, id);
      const want = String(a.title).trim();
      const ok = await until(api, id, pageState, (s) => s?.title === want, 2500);
      if (!ok) throw new Error(`Docs did not keep the title (it shows "${(await api.page(id, pageState))?.title}"). Rename it from Drive instead: ${api.agent.lockedTabId != null ? 'navigate' : 'tab_open'} https://drive.google.com/file/d/${(tab.url.match(/\/d\/([\w-]+)/) || [])[1]}/view, click "Rename", type, OK.`);
      return { text: `Renamed the document to “${want}” (checked).`, label: `Renamed to “${clip(want, 30)}”` };
    }

    case 'gdocs_equation': {
      if (a.after) await select(api, id, a.after, a.occurrence, 'end');
      else { await closeMenus(api, id); await focusDoc(api, id); }
      // The equation toolbar's "New equation" button inserts one at the cursor.
      let btn = await findLabel(api, id, 'New equation', ['button']);
      if (!btn) {
        await api.keys(id, 'Alt+/');
        await fieldOpened(api, id, 'The menu search');
        await api.insertText(id, 'equation');
        const show = await findLabel(api, id, 'Show equation toolbar', ITEM_ROLES, { wait: 800 });
        if (show) await clickFound(api, id, show); else await api.keys(id, 'Escape');
        btn = await findLabel(api, id, 'New equation', ['button'], { wait: 800 });
      }
      if (!btn) throw new Error('Could not open the equation toolbar (View › Show equation toolbar).');
      await clickFound(api, id, btn);
      await sleep(250);
      // The equation box drops keys sent too fast, so type with gaps. ^ and _ start a
      // super/subscript; \\name followed by a space inserts a symbol (\\alpha, \\sum).
      await typeKeys(api, id, a.equation, 90);
      await sleep(200);
      await api.keys(id, 'Escape');
      lastEdit = Date.now();
      return { text: `Inserted an equation and typed “${clip(a.equation, 60)}”${a.after ? ` after “${clip(a.after, 30)}”` : ''}. gdocs_read can't show equation contents; one screenshot confirms it.`, label: 'Inserted equation' };
    }

    case 'gdocs_mode': {
      const k = { editing: 'z', suggesting: 'x', viewing: 'c' }[String(a.mode).toLowerCase()];
      if (!k) throw new Error('mode: editing, suggesting or viewing');
      await focusDoc(api, id);
      await api.keys(id, `${M}+Alt+Shift+${k}`);
      await sleep(250);
      const st = await api.page(id, pageState);
      return { text: `Switched to ${a.mode} mode${st?.mode ? ` (toolbar shows "${st.mode}")` : ''}.`, label: `${a.mode[0].toUpperCase()}${a.mode.slice(1)} mode` };
    }

    case 'gdocs_table': {
      const t = Math.max(1, Math.round(+a.table || 1));
      const action = a.action || (a.cells ? 'set' : '');
      const cells = Array.isArray(a.cells) ? a.cells : [];
      const exported = async () => {
        const r = await exportDoc(api, id, 'html');
        if (!r?.body) throw new Error(`Could not export the document (${r?.err || 'no response'}).`);
        return docBlocks(r.body);
      };
      // Put the caret in a cell (its text selected when it has some).
      const goTo = async (model, row, col) => {
        const route = cellRoute(model, t, row, col);
        await select(api, id, route.find, route.occurrence, route.select ? 'select' : 'start');
        if (route.tabs) await api.keys(id, `${route.tabs > 0 ? 'Tab' : 'Shift+Tab'}${Math.abs(route.tabs) > 1 ? `*${Math.abs(route.tabs)}` : ''}`);
        return route;
      };
      const wait = 400 - (Date.now() - lastEdit);
      if (wait > 0) await sleep(wait);
      let model = await exported();
      if (action === 'set') {
        if (!cells.length) throw new Error('set needs cells: [{row, col, text}]. Nothing was changed.');
        // Check every address before typing anything.
        for (const c of cells) cellRoute(model, t, +c.row, +c.col);
        const done = [];
        for (const c of cells) {
          const route = await goTo(model, +c.row, +c.col);
          const lines = String(c.text ?? '').split('\n');
          if (!lines.join('') && route.select) await api.keys(id, 'Backspace');
          for (let k = 0; k < lines.length; k++) {
            if (k) await api.keys(id, 'Enter');
            if (lines[k]) await api.insertText(id, lines[k]);
          }
          lastEdit = Date.now();
          // Later cells are found by text, so keep the model in step with the edit.
          const cell = model.tables[t - 1][+c.row - 1][+c.col - 1];
          cell.paras = lines.map(norm);
          model = { tables: model.tables, blocks: model.blocks.filter((b) => !(b.table === t && b.r === +c.row - 1 && b.c === +c.col - 1)) };
          const after = model.blocks.findIndex((b) => b.table === t && (b.r > +c.row - 1 || (b.r === +c.row - 1 && b.c > +c.col - 1)));
          model.blocks.splice(after < 0 ? model.blocks.length : after, 0, ...cell.paras.map((text) => ({ text, table: t, r: +c.row - 1, c: +c.col - 1 })));
          done.push(`r${c.row}c${c.col}`);
        }
        // Read it back from a fresh export.
        await sleep(400);
        const check = await exported();
        const grid = check.tables[t - 1] || [];
        const wrong = cells.filter((c) => norm((grid[+c.row - 1]?.[+c.col - 1]?.paras || []).join(' ')) !== norm(String(c.text ?? '').replace(/\n/g, ' ')))
          .map((c) => `r${c.row}c${c.col} shows “${clip((grid[+c.row - 1]?.[+c.col - 1]?.paras || []).join(' / '), 60)}”`);
        if (wrong.length) throw new Error(`Typed into ${done.join(', ')} of table ${t}, but the export shows: ${wrong.join('; ')}.`);
        return { text: `Set ${cells.length} cell${cells.length === 1 ? '' : 's'} of table ${t} (${done.join(', ')}); checked against the export.`, label: `Edited table ${t}` };
      }
      const command = TABLE_COMMANDS[action];
      if (!command) throw new Error(`Unknown table action "${action}". Use set, ${Object.keys(TABLE_COMMANDS).join(', ')}. Nothing was changed.`);
      const row = Math.max(1, Math.round(+a.row || 1)), col = Math.max(1, Math.round(+a.col || 1));
      const before = model.tables[t - 1];
      cellRoute(model, t, row, col);
      await goTo(model, row, col);
      const ran = await run('gdocs_command', { query: command }, api);
      await sleep(400);
      const now = (await exported()).tables;
      const size = (g) => (g ? `${g.length}×${Math.max(0, ...g.map((r) => r.length))}` : 'gone');
      const want = { insert_row_above: [1, 0], insert_row_below: [1, 0], insert_column_left: [0, 1], insert_column_right: [0, 1], delete_row: [-1, 0], delete_column: [0, -1] }[action];
      const g = action === 'delete_table' ? null : now[t - 1];
      const ok = action === 'delete_table' ? now.length === model.tables.length - 1
        : g && g.length === before.length + want[0] && Math.max(...g.map((r) => r.length)) === Math.max(...before.map((r) => r.length)) + want[1];
      if (!ok) throw new Error(`${ran.text}, but table ${t} went from ${size(before)} to ${size(action === 'delete_table' ? now[t - 1] : g)} instead.`);
      return { text: `${command} at r${row}c${col} of table ${t}: ${size(before)} → ${action === 'delete_table' ? 'deleted' : size(g)}.`, label: `${command} (table ${t})` };
    }

    case 'gdocs_command': {
      await closeMenus(api, id);
      await focusDoc(api, id);
      await api.keys(id, 'Alt+/');
      await fieldOpened(api, id, 'The menu search');
      await api.insertText(id, String(a.query));
      await sleep(350);
      let text;
      try {
        // Exact label first: a loose match once ran "Move to previous bookmark" for "Bookmark".
        const p = await api.cs(id, 'menuFind', { label: a.pick || a.query, roles: ['menuitem', 'menuitemcheckbox', 'menuitemradio', 'option'], strict: true });
        await clickFound(api, id, p);
        text = `Ran ${p.desc}`;
      } catch (e) {
        // Nothing listed at all (results not rendered as menu items): Enter runs the top one.
        if (a.pick || !/^No visible menu item/.test(e.message) || / Open menu has:/.test(e.message)) {
          await api.keys(id, 'Escape');
          throw new Error(`${e.message}${a.pick ? '' : ' Give pick = the exact result label.'}`);
        }
        await api.keys(id, 'Enter');
        text = `Ran the top menu-search result for "${a.query}" (no result was listed to check it against)`;
      }
      text += (await api.cs(id, 'settle', 80, 700)) || '';
      lastEdit = Date.now();
      return { text, label: `Ran “${clip(a.pick || a.query, 40)}”` };
    }
  }
  throw new Error(`Unknown tool ${name}`);
}

export default {
  id: 'gdocs',
  title: 'Google Docs',
  match: (url) => DOC_RE.test(url),
  prompt: `Google Docs tools (gdocs_*) are on. Docs draws text on a canvas: never type it key by key, format it by clicking through menus and toolbars, search document text with find or scroll(find), or read it from screenshots.
- Order of operations: (1) gdocs_rename + the whole body in ONE gdocs_write; (2) all gdocs_format fix-ups in ONE response; (3) gdocs_image, gdocs_header, comments, suggestions, table of contents, bookmark, equation and other inserts — batching independent calls per response; (4) one gdocs_read, fix only what is actually off; (5) the summary. Don't interleave reading with writing.
- Fastest path: put as much styling as possible into the ONE initial gdocs_write (HTML). Inline CSS carries over directly: font-family (any Google font, e.g. Roboto, Merriweather, 'Roboto Mono'), font-size in pt, color, background-color (highlight), <b> <i> <u> <s>, <a href>, <h1>–<h6>, <ul>/<ol>, <hr>, tables (default borders added automatically; use colspan/rowspan for merged cells, <td style="background-color:…"><b> header cells), <img src width height alt>, and <!--pagebreak-->. You rarely need manual table cell merging or separate color/italic/underline fix-ups if you write them in HTML up front.
- Fix-ups: gdocs_format on a text match. One call sets style, font, size, color, highlight, bold/italic/underline, list (numbered/bulleted/checklist), checked (checks off a checklist item), align and link together — and opens the toolbar "More" overflow automatically on narrow viewports. Fonts not in the menu are added from More fonts for you. Title/Subtitle exist only as gdocs_format style; a style resets the paragraph's font, so give style and font in the same call.
- Put independent fix-ups in ONE response (several gdocs_format calls); they run in order and each re-finds its text. Same for comments (multiple gdocs_comment calls, or comment + reply/resolve in one call) and suggestions (gdocs_mode suggesting + all gdocs_write after/before/replace calls + gdocs_mode editing in ONE response).
- gdocs tools check their own work (toolbar state, title, posted comment cards) and return an error when something didn't take. A result without an error is done: don't screenshot, re-read or redo it.
- gdocs_read lists page size/margins (check before opening Page setup — Letter, 1-inch, portrait is already the default), every font and size run per paragraph, checklists (☐/☑), grouped comment threads, and header/footer. Call it once after the body and fix-ups, and once at the end; not after each edit, and never screenshots to read text.
- Rename: gdocs_rename. Equation: gdocs_equation (e.g. "E=mc^2"). Comments: gdocs_comment posts, replies to (reply + thread) and resolves (resolve + thread) — no clicking on comment cards. To resolve or reply to the comment you are adding, do it in the SAME call (text + comment + resolve). For a later reply/resolve, also pass text = the passage it is on (cards are only drawn near the visible page). @mentions in comment text are picked from the people list automatically.
- Inserts happen at the cursor: place it first with gdocs_select (cursor start/end; occurrence is 1-based from the top of the document). Fast exact commands (gdocs_command) and menus (batch predictable follow-up steps in one response):
  Header / footer / page numbers: ONE gdocs_header call (header:"…", footer:"…", page_numbers:"footer") — it inserts, types, and checks the export. Don't use menus or clicks for these.
  Table of contents: insert AFTER page breaks so page numbers are right (gdocs_select cursor end on subtitle/title, then gdocs_command query:"Table of contents" pick:"Insert table of contents with page numbers"). Note: a TOC adds a 1st occurrence of every heading.
  Bookmark: gdocs_select cursor end on the target heading (check its reported style is Heading 1, not Normal text) + gdocs_command query:"Bookmark" pick:"Insert bookmark" + key Escape (in one response). Link to it: gdocs_format link = this document's URL + "#bookmark=<id>" or "#heading=<id>" (ids are in gdocs_read).
  Named version: gdocs_command "Name current version", then type name + click Save + click Close.
  Page setup: gdocs_command "Page setup" (skip if gdocs_read already shows the required paper size/margins).
  Image: put <img src width alt> in gdocs_write (width in px, 96px = 1in; height is worked out from the image) with a caption paragraph right after it (if Docs warns it couldn't fetch the URL, switch URL). The result says whether the size took. For wrapping (or a size that didn't take): ONE gdocs_image call, before = the caption's first words, width (inches), wrap ("wrap"). It selects the image itself, no screenshots or clicks. Alt text from the HTML alt carries over (gdocs_read shows alt=).
  Sharing: Share button › "Restricted change general access" › "Anyone with the link", then role › "Commenter" + Done.
  Suggestions: gdocs_mode suggesting, gdocs_write (after/before/replace), gdocs_mode editing — all in one response. gdocs_read's paragraphs leave out pending suggestions; its suggestion cards show them.
  Existing tables: gdocs_table (table number from gdocs_read; set cells by row/col, insert or delete rows and columns), not select-and-type per cell.
  Table narrower than the page (gdocs_read prints each table's width): Distribute columns only evens out the columns and does not widen the table. Put the cursor in a cell and run gdocs_command "Table options" (side panel: column width / table size), or delete the table (Format › Table › Delete table) and write it again with gdocs_write: pasted tables are full width with header styles kept. Comments on a deleted table are lost, so add them after.
- Shortcuts: page break ${M}+Enter, check off checklist item ${M}+Alt+Enter (or gdocs_format checked:true), undo ${M}+z, find and replace ${M}+Shift+h (type Find + type Replace with + click "Replace all" + click Close in one response).`,
  // Read automatically before the run ends, so the final answer is checked against the document.
  finalCheck: 'gdocs_read',
  icon(name, a) {
    switch (name) {
      case 'gdocs_read': return 'file-magnifying-glass';
      case 'gdocs_write': return a.replace ? 'pen-to-square' : 'pen-nib';
      case 'gdocs_select': return a.cursor && a.cursor !== 'select' ? 'i-cursor' : 'highlighter-line';
      case 'gdocs_format':
        if (a.list) return { numbered: 'list-ol', bulleted: 'list-ul', checklist: 'list-check' }[a.list] || 'list';
        if (a.style) return 'heading';
        if (a.clear_formatting) return 'text-slash';
        if (a.link) return 'link';
        if (a.align) return `align-${a.align}`;
        if (a.highlight) return 'highlighter';
        if (a.color) return 'palette';
        if (a.bold != null) return 'bold';
        if (a.italic != null) return 'italic';
        if (a.underline != null) return 'underline';
        if (a.strikethrough != null) return 'strikethrough';
        if (a.size) return 'text-size';
        return 'font';
      case 'gdocs_comment': return a.resolve ? 'comment-check' : a.reply ? 'reply' : 'comment';
      case 'gdocs_rename': return 'tag';
      case 'gdocs_equation': return 'square-root-variable';
      case 'gdocs_mode': return { editing: 'pen', suggesting: 'comment-pen', viewing: 'eye' }[a.mode] || 'eye';
      case 'gdocs_command': return 'terminal';
      case 'gdocs_header': return 'heading';
      case 'gdocs_image': return 'image';
      case 'gdocs_table': return 'table';
    }
  },
  tools: [
    fn('gdocs_read', 'Structured state of the open Google Doc (from its export): page size and margins, each paragraph with style (Title/Heading…), alignment and inline formatting, tables as rows with merged cells and colors, images (size, alt, wrap), links, bookmarks, page breaks, header/footer, comments, on-screen comment/suggestion cards, save status, mode.', {
      full: { type: 'boolean', description: 'Full paragraph text (default clipped)' },
    }),
    fn('gdocs_write', 'Insert content into the Doc in one paste. markdown or html: headings, bold/italic, links, lists, tables ("||" merges a cell into the previous one; or HTML colspan/rowspan, cell background-color), images by public URL (![alt](url =300x200)). Inline CSS keeps font-family, font-size, color and background-color. A "\\pagebreak" line (or <!--pagebreak-->) inserts a page break. Position: cursor (default), at start/end, after/before a text match, or replace a match.', {
      markdown: { type: 'string' }, html: { type: 'string' }, text: { type: 'string', description: 'Plain text' },
      at: { type: 'string', enum: ['cursor', 'start', 'end'] }, after: { type: 'string' }, before: { type: 'string' }, replace: { type: 'string' }, occurrence,
      clipboard: { type: 'boolean', description: 'Paste through the real clipboard (if a normal paste did nothing)' },
    }),
    fn('gdocs_table', 'Edit an existing table, addressed by its number in gdocs_read ("Table 2") and 1-based row/col: set cell text (cells:[{row,col,text}], each found and replaced, then checked against the export), or insert/delete a row or column at a cell, or delete the table.', {
      table: { type: 'integer', description: 'Table number from gdocs_read' },
      action: { type: 'string', enum: ['set', ...Object.keys(TABLE_COMMANDS)] },
      cells: { type: 'array', items: { type: 'object', properties: { row: { type: 'integer' }, col: { type: 'integer' }, text: { type: 'string' } }, required: ['row', 'col', 'text'] } },
      row: { type: 'integer' }, col: { type: 'integer' },
    }, ['table']),
    fn('gdocs_select', 'Select a text match in the Doc (case-insensitive find), or put the cursor at its start/end; cursor "doc_start"/"doc_end" (no text) puts it at the start or end of the whole document. Later key/type/paste calls act there.', {
      text: { type: 'string' }, occurrence, cursor: { type: 'string', enum: ['select', 'start', 'end', 'doc_start', 'doc_end'] },
    }),
    fn('gdocs_format', 'Format a text match (or the current selection) in one call: paragraph style, list, checked (check/uncheck a checklist item), bold/italic/underline (true/false: set, not toggled), strikethrough (toggles), font family (any Google font), size, text color, highlight, align, link URL, clear_formatting. Styles and lists act on whole paragraphs. Order applied: style, list, checked, B/I/U, align, link, then font, size, color, highlight.', {
      text: { type: 'string' }, occurrence, style: { type: 'string', description: STYLE_HINT },
      list: { type: 'string', enum: ['numbered', 'bulleted', 'checklist'] },
      checked: { type: 'boolean', description: 'Check or uncheck a checklist item (toggles via shortcut)' },
      font: { type: 'string', description: 'e.g. "Playfair Display", "Roboto Mono"' }, size: { type: 'number', description: 'Points' },
      color: { type: 'string', description: 'Text color: hex (#1155cc) or CSS name' }, highlight: { type: 'string', description: 'Hex, CSS name, or "none"' },
      bold: { type: 'boolean' }, italic: { type: 'boolean' }, underline: { type: 'boolean' }, strikethrough: { type: 'boolean' },
      align: { type: 'string', enum: ['left', 'center', 'right', 'justify'] }, link: { type: 'string' }, clear_formatting: { type: 'boolean' },
    }),
    fn('gdocs_comment', 'Comments in one call: add one (text = passage to anchor it to, comment = its text), reply to a thread, and/or resolve a thread. thread = words from the thread\'s comment (defaults to the comment added in this call). Each step is checked on the comment card.', {
      text: { type: 'string' }, comment: { type: 'string' }, occurrence,
      thread: { type: 'string' }, reply: { type: 'string' }, resolve: { type: 'boolean' },
    }),
    fn('gdocs_header', 'Header text, footer text and/or page numbers in one call; each is checked against the export.', {
      header: { type: 'string', description: 'Text for the page header' }, footer: { type: 'string', description: 'Text for the page footer' },
      page_numbers: { type: 'string', enum: ['footer', 'header'], description: 'Add page numbers there, starting on the first page' },
    }),
    fn('gdocs_image', 'Resize and/or set text wrapping of an image. before = text that starts the paragraph right after an inline image (e.g. its caption) so the tool selects the image; omit it to act on an image already selected by a click. Width before wrap: wrapped images can no longer be selected from the keyboard.', {
      before: { type: 'string' }, occurrence,
      width: { type: 'number', description: 'Inches; height follows (aspect ratio kept)' },
      wrap: { type: 'string', enum: ['inline', 'wrap', 'break', 'behind', 'front'] },
    }),
    fn('gdocs_rename', 'Rename the document (checked against the title).', { title: { type: 'string' } }, ['title']),
    fn('gdocs_equation', 'Insert an equation at the cursor, or after a text match, and type it: "E=mc^2", "x_1+x_2", "\\alpha r^2".', {
      equation: { type: 'string' }, after: { type: 'string' }, occurrence,
    }, ['equation']),
    fn('gdocs_mode', 'Switch to editing, suggesting (edits become suggestions) or viewing mode.', {
      mode: { type: 'string', enum: ['editing', 'suggesting', 'viewing'] },
    }, ['mode']),
    fn('gdocs_command', 'Run a Docs menu command by name through the menu search, e.g. "Page setup", "Page numbers", "Name current version", "Merge cells", or query:"Bookmark" pick:"Insert bookmark", query:"Table of contents" pick:"Insert table of contents with page numbers", query:"Alt text" pick:"Alt text". The result labeled exactly like query (or pick) runs; if none is, the error lists the results — then give pick = the exact label.', {
      query: { type: 'string' }, pick: { type: 'string' },
    }, ['query']),
  ],
  preLabel(name, a = {}) {
    const q = (s) => `“${clip(String(s ?? ''), 36)}”`;
    switch (name) {
      case 'gdocs_read': return 'Reading document';
      case 'gdocs_write': return a.replace ? `Replacing ${q(a.replace)}` : 'Writing to document';
      case 'gdocs_select': return a.text ? `Selecting ${q(a.text)}` : `Cursor to document ${a.cursor === 'doc_end' ? 'end' : 'start'}`;
      case 'gdocs_format': return a.text ? `Formatting ${q(a.text)}` : 'Formatting selection';
      case 'gdocs_comment': return a.comment ? `Commenting on ${q(a.text)}` : a.resolve ? 'Resolving comment' : 'Replying to comment';
      case 'gdocs_rename': return `Renaming to ${q(a.title)}`;
      case 'gdocs_equation': return `Inserting equation ${q(a.equation)}`;
      case 'gdocs_mode': return `Switching to ${a.mode || ''} mode`;
      case 'gdocs_command': return `Running ${q(a.pick || a.query)}`;
      case 'gdocs_header': return 'Setting header/footer';
      case 'gdocs_image': return 'Setting image options';
      case 'gdocs_table': return a.action && a.action !== 'set' ? `${TABLE_COMMANDS[a.action] || 'Editing table'} (table ${a.table || 1})` : `Editing table ${a.table || 1}`;
    }
    return name;
  },
  // Docs ignores synthetic input, so these tools always use trusted (DevTools) input.
  // Every failure says what it left: nothing changed, or possibly a partial edit.
  async exec(name, a, api) {
    if (api.sleep) sleep = api.sleep;
    const prev = api.agent.trusted;
    api.agent.trusted = true;
    edited = false;
    const EDIT_KEYS = /(?:^|\s)(?:Enter|Backspace|Delete|Tab|Shift\+Tab)(?:\*\d+)?(?:\s|$)|(?:Meta|Control)\+(?:Shift\+|Alt\+)?(?:[biuxvzy]|\d)\b/i;
    const tracked = {
      ...api,
      // Core tools the pack drives (menus, clicks, typing); reading and navigating change nothing.
      exec: (n, ...x) => { if (!/^(read_page|get_text|find|screenshot|navigate|wait)$/.test(n)) edited = true; return api.exec(n, ...x); },
      paste: (...x) => { edited = true; return api.paste(...x); },
      click: (...x) => { edited = true; return api.click(...x); },
      insertText: (...x) => { if (!finding) edited = true; return api.insertText(...x); },
      keys: (...x) => { if (!finding && EDIT_KEYS.test(String(x[1]))) edited = true; return api.keys(...x); },
    };
    try { return await run(name, a, tracked); }
    catch (e) {
      if (!/Nothing was changed|may be partly edited/.test(e.message)) {
        e.message += edited ? ' The document may be partly edited: gdocs_read it, then fix forward rather than redoing everything.' : ' Nothing was changed in the document.';
      }
      throw e;
    } finally { api.agent.trusted = prev; }
  },
};
