// Google Docs pack. Docs draws text on a canvas and takes input through a
// hidden iframe, so these tools work the way a fast human does: paste whole
// formatted sections, find text to select it, use Docs' own shortcuts and menu
// search, and read the document back from its HTML export.

import { CAN_DEBUG } from '../src/panel/compat.js';
import { cleanExpect, validateExpect, evaluateExpect, formatExpectReport, expectSchemaFor } from '../src/agent/expect.js';
import { openPdf } from '../src/formats/pdftext.js';
import { shareFile, shareTool } from './gshare.js';
import { pageDocModel, readDocModel, suggestionLine } from './gdocmodel.js';

const MAC = /Mac/i.test(navigator.userAgentData?.platform || navigator.platform);
// WebKit (Tuff): Option+/ reaches Docs as a typed "/", which replaces what is selected.
const ALT_TYPES = /AppleWebKit\//.test(navigator.userAgent) && !/Chrome\//.test(navigator.userAgent);
const M = MAC ? 'Meta' : 'Control';
const DOC_RE = /^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/[\w-]+/;
// The panel's sleep ends at once when a run stops; tests can supply a virtual clock.
let sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let now = () => performance.now();
const clip = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');
const fn = (name, description, properties = {}, required = []) => ({
  type: 'function', function: { name, description, parameters: { type: 'object', properties, required } },
});
const occurrence = { type: 'integer', description: 'Which match, default 1' };
// For text that is in the document more than once: the match in that kind of paragraph.
const where = { type: 'string', enum: ['heading', 'body', 'list', 'table', 'contents'], description: 'Only a match in this kind of paragraph' };

// ── Page-side helpers (run in the tab through chrome.scripting) ──
function pageFocusDoc() {
  // The document's scroll area has no name of its own, so the scroll tool called it after
  // the first comment card in it, and the model took it for the comment list (16 of 17
  // scrolls in two runs). Name it.
  const sc = document.querySelector('.kix-appview-editor');
  if (sc && !sc.hasAttribute('aria-label')) sc.setAttribute('aria-label', 'Document pages');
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
  if (a.tagName === 'IFRAME') return 'frame'; // a dialog that is a page of its own (More fonts)
  return a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable ? 'field' : 'other';
}
// Is the cursor in a page header or footer? Its bar ("Header … Different first page, Options")
// shows only then.
function pageInHeader() {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  return [...document.querySelectorAll('[class*="HeaderFooterSurface"], label')].some((e) => vis(e) && /^(?:header|footer|(?:first page )?(?:header|footer)|different first page)$/i.test((e.textContent || '').trim()));
}
// Visibility of the focused find input / Docs' find bar (which can get stuck at visibility:hidden).
function pageFindBarState() {
  const isVis = (e) => {
    if (!e) return false;
    const r = e.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    for (let p = e; p && p !== document.documentElement; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') return false;
    }
    return true;
  };
  let a = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  const focused = !!(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable));
  const visible = focused && isVis(a);
  const inDialog = !!(visible && a.closest('[role=dialog], .modal-dialog, .docs-findandreplacedialog-container'));
  const barInputs = [...document.querySelectorAll('.docs-findinput-input, input[aria-label="Find in document"], .docs-findinput-container input')];
  const hiddenBar = !visible && barInputs.length > 0 && barInputs.every((e) => !isVis(e));
  return { focused, visible, hiddenBar, inDialog };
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
  const sc = q('.kix-appview-editor');
  if (sc && !sc.hasAttribute('aria-label')) sc.setAttribute('aria-label', 'Document pages');
  const st = q('[aria-label^="Document status"], .docs-title-save-label-text, #docs-save-indicator-badge');
  const status = (st?.getAttribute('aria-label') || st?.textContent || '').replace(/\s+/g, ' ').trim();
  const md = q('#docs-toolbar-mode-switcher');
  const mode = (md?.innerText || md?.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
  const threads = [...document.querySelectorAll('.docos-anchoreddocoview')]
    .filter((t) => t.getClientRects().length).slice(0, 30)
    .map((t) => t.innerText.replace(/\s+/g, ' ').trim().slice(0, 400));
  // How many times Docs has begun saving since the first look, whoever made the edit
  // (the agent or the user typing): the same count means the same document. Read off
  // the status text in the title bar as it changes; null when that text can't be found.
  const bar = q('#docs-chrome') || q('#docs-header') || q('.docs-titlebar-container');
  let w = globalThis.__tuffDocSaves;
  if (bar && w?.bar !== bar) {
    w?.seen?.disconnect();
    const says = () => { const e = q('[aria-label^="Document status"], .docs-title-save-label-text, #docs-save-indicator-badge'); return /saving/i.test(e?.getAttribute('aria-label') || e?.textContent || ''); };
    // A title bar that was replaced may have hidden a save: the count moves on.
    w = globalThis.__tuffDocSaves = { bar, n: w ? w.n + 1 : 0, on: says() };
    const me = w;
    w.seen = new MutationObserver(() => { const on = says(); if (on && !me.on) me.n++; me.on = on; });
    w.seen.observe(bar, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-label'] });
  }
  return { title: document.title.replace(/ - Google Docs$/, ''), status, mode, threads, saving: /saving/i.test(status), saves: bar && status ? w.n : null };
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
// A color palette swatch by its name ("yellow", "dark cornflower blue 2"), by the hex
// newer palettes end their names with ("Whitish azure #cfe2f3"), or by its rendered RGB color.
export function pageSwatch(name, hex) {
  const rgb = hex && /^#[0-9a-f]{6}$/i.test(hex)
    ? `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`
    : '';
  for (const e of document.querySelectorAll('[title], [aria-label], [data-color], [role=gridcell], .docs-material-colorpalette-cell')) {
    const r = e.getBoundingClientRect();
    if (r.width < 4 || r.width > 48 || r.height < 4 || r.height > 48 || getComputedStyle(e).visibility === 'hidden') continue;
    const n = (e.getAttribute('aria-label') || e.getAttribute('title') || '').trim().toLowerCase();
    const inToolbar = !!e.closest('[role=toolbar], #docs-toolbar');
    const byName = !!name && n === name;
    const byHex = !inToolbar && hex && ((n.endsWith(' ' + hex) && n.split(/\s+/).length <= 5) || (e.getAttribute('data-color') || '').trim().toLowerCase() === hex);
    let byRgb = false;
    if (!inToolbar && rgb && !byName && !byHex) {
      const bg = getComputedStyle(e).backgroundColor;
      const inner = !bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent' ? e.querySelector('div, span') : null;
      byRgb = bg === rgb || (!!inner && getComputedStyle(inner).backgroundColor === rgb);
    }
    if (!byName && !byHex && !byRgb) continue;
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }
  return null;
}
// The "+" / "Add a custom color" / "Custom" button inside an open Docs color palette.
export function pageCustomColorBtn() {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const at = (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const els = [...document.querySelectorAll('button, [role=button], [role=menuitem], [role=option], [role=gridcell], [data-tooltip], [aria-label], .docs-material-colorpalette-custom-button, .goog-menuitem')]
    .filter((e) => vis(e) && !e.closest('[role=toolbar], #docs-toolbar') && e.getAttribute('aria-disabled') !== 'true');
  const labelOf = (e) => [e.getAttribute('aria-label'), e.getAttribute('data-tooltip'), e.getAttribute('title'), e.innerText].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  const hit = els.find((e) => /\badd a? custom color\b/i.test(labelOf(e)))
    || els.find((e) => /\bcustom color\b/i.test(labelOf(e)) && !/^\s*custom\s*$/i.test(labelOf(e)))
    || els.find((e) => /^custom\.{0,3}$/i.test(labelOf(e)) && e.matches('button, [role=button], [role=menuitem], [role=option]'));
  return hit ? { ...at(hit), desc: labelOf(hit).slice(0, 60) } : null;
}
// What the Custom color dialog has taken from its Hex box: its R, G and B. null without them.
export function pageRgb() {
  const v = ['red', 'green', 'blue'].map((c) => {
    const e = [...document.querySelectorAll(`input[class*="rgba-${c}"]`)].find((x) => x.getBoundingClientRect().width > 0);
    return e && e.value !== '' ? +e.value : NaN;
  });
  return v.every((n) => n >= 0 && n <= 255) ? v : null;
}
// The dialog takes the box's text on a key press, and inserted text makes none: OK then set the
// colour it opened with (white cells, reported as #d9e2f3). True once it shows this colour.
export async function hexTaken(api, id, hex) {
  const want = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join();
  for (const key of ['ArrowRight', 'Tab']) {
    await api.keys(id, key);
    for (let k = 0; k < 5; k++) {
      const got = await api.page(id, pageRgb);
      if (!got || got.join() === want) return true;
      await api.sleep(60);
    }
  }
  return false;
}
// The Hex color input inside Docs' Custom color dialog.
export function pageHexBox() {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none'; };
  const at = (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, maxLength: e.maxLength || 0, value: e.value || '' };
  };
  const named = (i) => [i.getAttribute('aria-label'), i.getAttribute('placeholder'), i.getAttribute('title'), i.name, i.id,
    ...[...(i.labels || [])].map((l) => l.innerText),
    (i.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((x) => document.getElementById(x)?.innerText || '').join(' ')].filter(Boolean).join(' ');
  const pickFrom = (inputs) => {
    const byName = inputs.find((i) => /\bhex\b|color code/i.test(named(i)));
    if (byName) return byName;
    const byClass = inputs.find((i) => /hsv-color-picker|hex/i.test(String(i.className || '')));
    if (byClass) return byClass;
    const byNear = inputs.find((i) => {
      const t = (i.parentElement?.innerText || i.previousElementSibling?.innerText || '').replace(/\s+/g, ' ').trim();
      return t.length < 80 && (/\bhex\b/i.test(t) || t === '#');
    });
    if (byNear) return byNear;
    const byVal = inputs.find((i) => /^#?[0-9a-f]{3,6}$/i.test((i.value || '').trim()) && !/^\d{3,4}$/.test((i.value || '').trim()));
    if (byVal) return byVal;
    return null;
  };
  const okInput = (i) => vis(i) && i.type !== 'hidden' && i.type !== 'checkbox' && i.type !== 'radio' && !i.closest('[role=toolbar], #docs-toolbar, .docs-texteventtarget-iframe');
  const roots = [...document.querySelectorAll('[role=dialog], .modal-dialog, .docs-material-hsv-color-picker, .docs-material-colorpalette-dialog, .goog-modalpopup')].filter(vis);
  let box = null;
  if (roots.length) {
    const inRoots = roots.flatMap((r) => [...r.querySelectorAll('input')]).filter(okInput);
    box = pickFrom(inRoots) || (inRoots.length === 1 ? inRoots[0] : null);
  }
  if (!box) {
    const all = [...document.querySelectorAll('input')].filter(okInput);
    box = pickFrom(all);
  }
  if (!box && document.activeElement?.tagName === 'INPUT' && okInput(document.activeElement)) {
    const a = document.activeElement;
    if (a.closest('[role=dialog], .modal-dialog, .docs-material-hsv-color-picker, .goog-modalpopup')) box = a;
  }
  return box ? at(box) : null;
}
// Direct lookup of a Docs toolbar or side-sheet control by known ID or exact aria-label/tooltip.
function pageToolbarButton(label) {
  const ids = {
    'Text color': ['textColorButton'],
    'Highlight color': ['highlightColorButton'],
    'Font': ['docs-font-family'],
    'Font size': ['fontSizeSelect'],
  };
  const vis = (e) => {
    if (!e || e.getAttribute('aria-disabled') === 'true') return false;
    const r = e.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none';
  };
  const at = (e) => {
    const r = e.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const r2 = e.getBoundingClientRect();
    return { x: r2.x + r2.width / 2, y: r2.y + r2.height / 2 };
  };
  for (const id of ids[label] || []) {
    const el = document.getElementById(id);
    if (vis(el)) return at(el);
  }
  const want = String(label || '').trim().toLowerCase();
  if (!want) return null;
  for (const el of document.querySelectorAll('[aria-label], [data-tooltip], [title]')) {
    if (!vis(el)) continue;
    const lbl = (el.getAttribute('aria-label') || el.getAttribute('data-tooltip') || el.getAttribute('title') || '').trim().toLowerCase();
    if (lbl === want) return at(el);
  }
  return null;
}
// Docs collapses formatting buttons into a "More" overflow toolbar on narrow viewports (e.g. side panel).
function pageMoreToolbar() {
  const el = document.getElementById('moreButton')
    || document.getElementById('docs-toolbar-more-button')
    || [...document.querySelectorAll('.docs-toolbar-more-button, [role=toolbar] [role=button][aria-label="More"], [role=toolbar] [role=button][data-tooltip="More"], [role=toolbar] [role=button][aria-label^="More "]')].find((e) => e.getClientRects().length);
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
// Close a banner Docs left up, so the next check reads only what the next paste brings.
function pageCloseToast() {
  let closed = false;
  for (const bar of document.querySelectorAll('.jfk-butterBar-shown, .docs-butterbar-container [role=alert]')) {
    if (!bar.getClientRects().length) continue;
    const x = [...bar.querySelectorAll('[role=button], button, a, span')]
      .find((e) => /^(?:close|dismiss)$/i.test((e.getAttribute('aria-label') || e.innerText || '').trim()));
    if (x) { for (const t of ['mousedown', 'mouseup', 'click']) x.dispatchEvent(new MouseEvent(t, { bubbles: true })); closed = true; }
  }
  return closed;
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
  // A card next to a passage low on the page has its Post button below the window: a click
  // at its centre then hits nothing ("did not post (still open in draft)", 1.25.0).
  if (post) {
    const r = post.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) post.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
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
// Units per inch in Image options' Width box, which holds the account's own unit ("cm").
function pageWidthPerInch() {
  const said = (e, at) => (e.getAttribute(at) || '').split(/\s+/).filter(Boolean).map((x) => document.getElementById(x)?.innerText || '').join(' ').trim();
  const box = [...document.querySelectorAll('input')].find((e) => e.getClientRects().length && /^width$/i.test(said(e, 'aria-labelledby') || e.getAttribute('aria-label') || ''));
  return box && /^(?:cm|cent)/i.test(said(box, 'aria-describedby')) ? 2.54 : 1;
}
// Open "Name current version" modal dialog (File › Version history › Name current version).
function pageNameVersionDialog() {
  const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none'; };
  const at = (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const dlg = [...document.querySelectorAll('[role=dialog], .modal-dialog, .goog-modalpopup')]
    .find((d) => vis(d) && /name current version|name this version/i.test(d.innerText || d.getAttribute('aria-label') || ''));
  if (!dlg) return { open: false };
  const input = [...dlg.querySelectorAll('input[type="text"], input:not([type]), textarea')].find(vis);
  const btn = (re) => [...dlg.querySelectorAll('button, [role=button]')].find((b) => vis(b) && re.test((b.getAttribute('aria-label') || b.innerText || '').trim()));
  const save = btn(/^save$/i);
  const cancel = btn(/^cancel$/i);
  return {
    open: true,
    title: (dlg.querySelector('[role=heading], h1, h2, .modal-dialog-title-text')?.innerText || 'Name current version').replace(/\s+/g, ' ').trim(),
    input: input ? { ...at(input), value: (input.value || '').trim(), label: (input.getAttribute('aria-label') || input.placeholder || '').trim() } : null,
    save: save ? at(save) : null,
    cancel: cancel ? at(cancel) : null,
  };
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
    // Something else is under the middle of the button: the box is still being laid out.
    applyCovered: apply ? !apply.contains(document.elementFromPoint(at(apply).x, at(apply).y)) : false,
    applyDisabled: apply ? (apply.disabled || apply.getAttribute('aria-disabled') === 'true') : false,
  };
}
// The link box once the part `of` picks has stopped moving ({ …, still: true }), or as it is
// after 4 s. The box slides in, and moves again as its suggestions load: a click on where a
// part was closed the box (and left the keyboard in the document) or linked a suggestion.
async function linkBoxStill(api, id, of) {
  let at = null, same = 0;
  for (const end = now() + 4000; ; await sleep(60)) {
    const d = await api.page(id, pageLinkDialog), p = d?.open ? of(d) : null;
    const here = p ? `${Math.round(p.x)},${Math.round(p.y)}` : null;
    same = here && here === at ? same + 1 : 0;
    at = here;
    if (!d?.open || same >= 3) return { ...d, still: same >= 3 };
    if (now() > end) return d;
  }
}
// Open Page setup dialog: reads orientation radios, paper size selector, margins, and OK button.
function pageSetupDialog() {
  const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const at = (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const dlg = [...document.querySelectorAll('[role=dialog], .modal-dialog')].find((d) => vis(d) && /page setup/i.test(d.innerText || ''));
  if (!dlg) return { open: false };
  // The margin boxes are named by aria-labelledby or a <label for>, not aria-label:
  // one run got "Could not find the top margin input" with Top/Bottom/Left/Right on screen.
  const named = (i) => [
    i.getAttribute('aria-label'),
    (i.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((x) => document.getElementById(x)?.innerText || '').join(' '),
    [...(i.labels || [])].map((l) => l.innerText).join(' '),
    i.closest('label')?.innerText, i.name, i.id,
  ].filter(Boolean).join(' ').trim();
  const findInput = (re) => [...dlg.querySelectorAll('input')].find((i) => vis(i) && re.test(named(i)));
  const radio = (re) => [...dlg.querySelectorAll('input[type="radio"], [role="radio"]')].find((r) => {
    if (!vis(r)) return false;
    const lbl = (r.getAttribute('aria-label') || r.closest('label')?.innerText || r.innerText || '').trim();
    return re.test(lbl);
  }) || [...dlg.querySelectorAll('div, span, label')].find((e) => vis(e) && re.test((e.innerText || '').trim()) && (e.innerText || '').trim().length < 12);
  const checked = (el) => !!(el && (el.checked || el.getAttribute('aria-checked') === 'true'));
  const portrait = radio(/portrait/i);
  const landscape = radio(/landscape/i);
  // The Paper size dropdown by name: the dialog also has an "Apply to" dropdown first,
  // which a run took for it ("Letter was not found" on a Letter page).
  const drops = [...dlg.querySelectorAll('[role=listbox], [role=combobox], select, [aria-label*="Paper size" i]')].filter(vis);
  const paper = drops.find((e) => /paper/i.test(e.getAttribute('aria-label') || ''))
    || drops.find((e) => /letter|legal|tabloid|statement|executive|folio|\bA[3-5]\b|\bB[45]\b/i.test(e.innerText || e.value || ''));
  const margins = {};
  for (const side of ['top', 'bottom', 'left', 'right']) {
    const el = findInput(new RegExp(`\\b${side}\\b`, 'i'));
    if (el) margins[side] = { value: el.value, ...at(el) };
  }
  const ok = [...dlg.querySelectorAll('button, [role=button]')].find((b) => vis(b) && /^ok$/i.test((b.getAttribute('aria-label') || b.innerText || '').trim()));
  const cancel = [...dlg.querySelectorAll('button, [role=button]')].find((b) => vis(b) && /^cancel$/i.test((b.getAttribute('aria-label') || b.innerText || '').trim()));
  return {
    open: true,
    orientation: checked(landscape) ? 'landscape' : checked(portrait) ? 'portrait' : '',
    portrait: portrait ? at(portrait) : null,
    landscape: landscape ? at(landscape) : null,
    paperText: paper ? (paper.innerText || paper.value || '').replace(/\s+/g, ' ').trim() : '',
    paper: paper ? at(paper) : null,
    margins,
    // Accounts outside the US work in centimetres: "Margins (centimeters)".
    perInch: /margins?\s*\(\s*cent/i.test(dlg.innerText || '') ? 2.54 : 1,
    ok: ok ? at(ok) : null,
    cancel: cancel ? at(cancel) : null,
  };
}
function pagePressed(label) {
  const ids = { 'Numbered list': 'addNumberedBulletButton', 'Bulleted list': 'addBulletButton', 'Checklist': 'addChecklistButton' };
  const b = document.getElementById(ids[label] || label.toLowerCase() + 'Button') || document.querySelector(`[role=button][aria-label^="${label}"]`);
  return b ? b.getAttribute('aria-pressed') === 'true' : null;
}
async function pageExport(fmt, tab) {
  const m = location.pathname.match(/^(.*?\/d\/[^/]+)/);
  if (!m) return { err: 'not a document URL' };
  const url = location.origin + m[1] + '/export?format=' + fmt + (tab ? '&tab=' + encodeURIComponent(tab) : '');
  try {
    const r = await fetch(url, { credentials: 'same-origin' });
    return r.ok ? { body: await r.text() } : { err: 'HTTP ' + r.status, url };
  } catch (e) { return { err: String(e?.message || e), url }; }
}
// The same export as bytes (base64), for the PDF: same origin, with the user's cookies.
async function pageExportBytes(fmt, tab) {
  const m = location.pathname.match(/^(.*?\/d\/[^/]+)/);
  if (!m) return { err: 'not a document URL' };
  const url = location.origin + m[1] + '/export?format=' + fmt + (tab ? '&tab=' + encodeURIComponent(tab) : '');
  try {
    const r = await fetch(url, { credentials: 'same-origin' });
    if (!r.ok) return { err: 'HTTP ' + r.status, url };
    const b = new Uint8Array(await r.arrayBuffer());
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return { b64: btoa(s) };
  } catch (e) { return { err: String(e?.message || e), url }; }
}
// The document's tabs as the page shows them: [{ title, id, active }] (id null
// when the page doesn't say it). Docs' tab list markup is not documented, so this
// looks for tab ids ("t.abc123") on links and attributes, then for tree items in a
// list labelled as tabs; an empty list means "could not tell", not "no tabs".
function pageDocTabs() {
  const cur = /[?&#]tab=(t\.[\w-]+)/.exec(location.href)?.[1] || null;
  const out = [];
  const seen = new Set();
  const titleOf = (el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const add = (title, id, el) => {
    if (!title || seen.has(id || title)) return;
    seen.add(id || title);
    const active = id ? id === cur : el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-current') === 'true';
    out.push({ title, id, active });
  };
  for (const el of document.querySelectorAll('a[href*="tab=t."], [data-tab-id^="t."], [data-id^="t."], [id*="t."]')) {
    const raw = el.getAttribute('href') || el.getAttribute('data-tab-id') || el.getAttribute('data-id') || el.id || '';
    const m = /(?:^|[^\w])(t\.[a-z0-9]{1,20})(?![\w.])/i.exec(raw);
    if (!m || !el.closest('[role="tree"], [role="navigation"], [aria-label*="tab" i], [class*="chapter" i], [class*="tab" i]')) continue;
    add(titleOf(el), m[1], el);
  }
  if (!out.length) {
    for (const tree of document.querySelectorAll('[role="tree"][aria-label*="tab" i], [aria-label*="document tabs" i] [role="tree"]')) {
      for (const el of tree.querySelectorAll('[role="treeitem"]')) add(titleOf(el), null, el);
    }
  }
  return { current: cur, tabs: out };
}
// Docs' mobile view of the document (server-drawn HTML): what a viewer can read
// when the export is off for the file. Same origin, with the user's cookies.
async function pageMobileView(tab) {
  const m = location.pathname.match(/^(.*?\/d\/[^/]+)/);
  if (!m) return { err: 'not a document URL' };
  const url = location.origin + m[1] + '/mobilebasic' + (tab ? '?tab=' + encodeURIComponent(tab) : '');
  try {
    const r = await fetch(url, { credentials: 'same-origin' });
    if (!r.ok) return { err: 'HTTP ' + r.status };
    if (/accounts\.google\.com|ServiceLogin/.test(r.url)) return { err: 'a sign-in page came back' };
    return { body: await r.text() };
  } catch (e) { return { err: String(e?.message || e) }; }
}
// The document text the page itself holds: Docs' accessible text (the old line DOM,
// or the labels on the canvas's paragraphs). Only pages drawn so far are in it.
function pageScreenText() {
  const lines = [];
  for (const el of document.querySelectorAll('.kix-lineview-text-block')) lines.push(el.textContent);
  if (!lines.length) {
    for (const el of document.querySelectorAll('.kix-canvas-tile-content [aria-label]')) {
      if (el.parentElement?.closest('.kix-canvas-tile-content [aria-label]')) continue;
      lines.push(el.getAttribute('aria-label') || '');
    }
  }
  const text = lines.map((l) => l.replace(/[\u200b\u200c]/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  return { text, pages: document.querySelectorAll('.kix-page-paginated, .kix-page').length };
}
// Scroll the document's own scroll area to the top, the bottom, or page n (its top edge).
// The cursor does not move. Pages are .kix-page-paginated boxes; the ones not drawn yet
// are placed by the distance between two that are.
function pageGoTo(target) {
  let sc = document.querySelector('.kix-appview-editor');
  if (!sc) {
    for (let e = document.querySelector('.kix-page-paginated'); e; e = e.parentElement) {
      if (e.scrollHeight > e.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)) { sc = e; break; }
    }
  }
  if (!sc) return { err: 'no editor' };
  if (!sc.hasAttribute('aria-label')) sc.setAttribute('aria-label', 'Document pages');
  const max = Math.max(0, sc.scrollHeight - sc.clientHeight);
  const top0 = sc.getBoundingClientRect().top;
  const tops = [...new Set([...sc.querySelectorAll('.kix-page-paginated')]
    .filter((p) => p.getBoundingClientRect().height > 50)
    .map((p) => Math.round(p.getBoundingClientRect().top - top0 + sc.scrollTop)))].sort((a, b) => a - b);
  let pitch = 0;
  for (let i = 1; i < tops.length; i++) { const d = tops[i] - tops[i - 1]; if (d > 50 && (!pitch || d < pitch)) pitch = d; }
  const count = pitch ? Math.max(1, Math.round((sc.scrollHeight - (tops[0] % pitch)) / pitch)) : tops.length;
  let y, n = null;
  if (target === 'top') y = 0;
  else if (target === 'bottom') y = max;
  else {
    n = Math.max(1, Math.floor(+target || 1));
    if (!tops.length) return { err: 'pageless' };
    if (count && n > count) return { err: 'past', count };
    const idx = (top) => (pitch ? Math.floor((top + pitch / 2) / pitch) : tops.indexOf(top));
    const near = tops.reduce((b, t) => (Math.abs(idx(t) - (n - 1)) < Math.abs(idx(b) - (n - 1)) ? t : b), tops[0]);
    y = pitch ? near + (n - 1 - idx(near)) * pitch : tops[n - 1];
    if (y == null) return { err: 'past', count };
    y = Math.max(0, y - 12);
  }
  sc.scrollTop = Math.min(max, y);
  sc.dispatchEvent(new Event('scroll'));
  return { y: Math.round(sc.scrollTop), max: Math.round(max), n, count };
}
// After Insert bookmark: Docs puts the new bookmark's id in the address (#bookmark=id.…)
// and/or shows its card (Bookmark · Copy link · Remove).
function pageBookmarkState() {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const words = (e) => `${e.innerText || ''} ${[...e.querySelectorAll('[aria-label]')].map((x) => x.getAttribute('aria-label')).join(' ')}`;
  const card = [...document.querySelectorAll('[class*="BookmarkToolbar"], [class*="bookmark-bubble"], [role=toolbar], [role=dialog]')]
    .some((e) => vis(e) && /copy link/i.test(words(e)) && /remove/i.test(words(e)) && (/bookmark/i.test(e.className || '') || /bookmark/i.test(words(e))));
  return { id: (location.hash.match(/bookmark=(id\.[\w-]+)/) || [])[1] || null, card };
}
// The option the focused menu-search box has active (aria-activedescendant).
function pageMenuSearchActive() {
  const a = document.activeElement;
  const ref = a?.getAttribute?.('aria-activedescendant');
  const el = ref && document.getElementById(ref);
  return el ? (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim() : null;
}
// The toolbar's "Search the menus" button, or its box when the toolbar has room for one.
function pageMenuSearchButton() {
  for (const q of ['.assisted-actions-omnibox-button', '#docs-omnibox-toolbar [aria-label^="Search the menus"]', '.docs-omnibox-input']) {
    const e = document.querySelector(q), r = e?.getBoundingClientRect();
    if (r && r.width > 4 && r.height > 4 && getComputedStyle(e).visibility !== 'hidden') return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }
  return null;
}
// Open "Find and replace" dialog (⌘⇧H / Ctrl+H): reads Find/Replace inputs, match count, Match case, Replace all, Close.
function pageFindReplaceDialog() {
  const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none'; };
  const at = (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const dlg = [...document.querySelectorAll('.docs-findandreplacedialog-container, [role=dialog], .modal-dialog, .goog-modalpopup')]
    .find((d) => vis(d) && /find and replace|replace with/i.test(d.innerText || d.getAttribute('aria-label') || ''));
  if (!dlg) return { open: false };
  const named = (e) => [e.getAttribute('aria-label'), e.getAttribute('placeholder'), e.getAttribute('title'),
    ...[...(e.labels || [])].map((l) => l.innerText),
    (e.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((x) => document.getElementById(x)?.innerText || '').join(' ')].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  const inputs = [...dlg.querySelectorAll('input[type="text"], input:not([type]), textarea')].filter((i) => vis(i) && i.type !== 'checkbox' && i.type !== 'radio');
  const findEl = inputs.find((i) => /^find\b/i.test(named(i))) || inputs[0] || null;
  const replaceEl = inputs.find((i) => /replace with/i.test(named(i))) || (inputs.length > 1 ? inputs[1] : null);
  const mc = [...dlg.querySelectorAll('input[type="checkbox"], [role="checkbox"]')].find((c) => vis(c) && /match case/i.test(named(c) || c.closest('label')?.innerText || c.parentElement?.innerText || ''));
  const btns = [...dlg.querySelectorAll('button, [role=button]')].filter(vis);
  const btn = (re) => btns.find((b) => re.test((b.getAttribute('aria-label') || b.innerText || b.getAttribute('title') || '').replace(/\s+/g, ' ').trim()));
  const replaceAll = btn(/^replace all$/i);
  const replaceOne = btn(/^replace$/i);
  const close = btn(/^close$/i) || dlg.querySelector('.modal-dialog-title-close, [aria-label="Close"]');
  let count = null;
  for (const e of dlg.querySelectorAll('*')) {
    if (e.children.length || !vis(e)) continue;
    const m = (e.textContent || '').trim().match(/^(\d+)\s*(?:of|\/)\s*(\d+)$/i);
    if (m) { count = { cur: +m[1], total: +m[2] }; break; }
  }
  const disabled = (b) => !!(b && (b.disabled || b.getAttribute('aria-disabled') === 'true'));
  return {
    open: true,
    find: findEl ? { ...at(findEl), value: findEl.value || '' } : null,
    replace: replaceEl ? { ...at(replaceEl), value: replaceEl.value || '' } : null,
    matchCase: mc ? { ...at(mc), checked: !!(mc.checked || mc.getAttribute('aria-checked') === 'true') } : null,
    replaceAll: replaceAll ? { ...at(replaceAll), disabled: disabled(replaceAll) } : null,
    replaceOne: replaceOne ? { ...at(replaceOne), disabled: disabled(replaceOne) } : null,
    close: close && vis(close) ? at(close) : null,
    count,
  };
}
// The alt text box: the Alt text dialog's Description, or the Image options side sheet's field.
function pageAltBox() {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const named = (e) => [e.getAttribute('aria-label'), e.getAttribute('placeholder'), e.getAttribute('title'),
    ...[...(e.labels || [])].map((l) => l.innerText),
    (e.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((x) => document.getElementById(x)?.innerText || '').join(' ')].filter(Boolean).join(' ');
  const fields = [...document.querySelectorAll('textarea, input[type=text], input:not([type]), [contenteditable=true], [role=textbox]')]
    .filter((e) => vis(e) && !e.closest('.docs-texteventtarget-iframe, #docs-toolbar, [role=toolbar]'));
  const direct = fields.filter((e) => /\balt\b|alt text|description/i.test(named(e)));
  let box = direct.find((e) => /description|alt text/i.test(named(e))) || direct[0];
  if (!box) {
    // Fallback: a textarea/textbox inside an open Alt text dialog or expanded Alt text side-sheet section.
    const scope = [...document.querySelectorAll('[role=dialog], .modal-dialog, [role=complementary], .docs-sidebar-container, .kix-sidebar')]
      .find((c) => vis(c) && /\balt text\b/i.test(c.innerText || ''));
    if (scope) {
      const inScope = fields.filter((e) => scope.contains(e));
      box = inScope.find((e) => e.tagName === 'TEXTAREA') || inScope[inScope.length - 1] || null;
    }
  }
  if (!box) return null;
  box.scrollIntoView({ block: 'nearest' });
  const r = box.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, name: named(box).replace(/\s+/g, ' ').trim().slice(0, 60), value: box.value ?? box.innerText ?? '' };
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
// Whether the checklist item with this text is checked; null when there is none, or several that differ.
export function checkState(md, text) {
  const want = listKey(text), seen = new Set();
  for (const line of String(md || '').split('\n')) {
    const [[key, on] = []] = markdownChecks(line);
    if (key != null && key === want) seen.add(on);
  }
  return seen.size === 1 ? [...seen][0] : null;
}
// Text as gdocs_read prints it: comment and footnote markers ("[a]", "[1]") left out.
const isRef = (n) => n.nodeType === 1 && n.matches('a[href^="#cmnt"], a[href^="#ftnt"]');
const rawTextOf = (el) => {
  let s = '';
  const walk = (n) => {
    if (n.nodeType === 3) { s += n.nodeValue; return; }
    if (n.nodeType !== 1 || isRef(n)) return;
    if (n.tagName === 'BR') s += '\n';
    for (const c of n.childNodes) walk(c);
  };
  walk(el);
  return s;
};
const textOf = (el) => rawTextOf(el).replace(/[ \t ]+/g, ' ').trim();
// A table-of-contents line: all of its text sits in links to headings ("Section One" + its page number).
const isContents = (el) => {
  const links = [...el.querySelectorAll('a[href^="#h."]')];
  return links.length > 0 && links.map(textOf).join('').replace(/\s+/g, '') === textOf(el).replace(/\s+/g, '');
};
// A paragraph's kind, as gdocs_read labels it.
const kindOf = (el) => (/^H[1-6]$/.test(el.tagName) ? 'Heading ' + el.tagName[1]
  : el.classList.contains('title') ? 'Title' : el.classList.contains('subtitle') ? 'Subtitle' : isContents(el) ? 'Contents entry' : 'Normal');
const isPageBreak = (hr) => /page-break/.test(hr.getAttribute('style') || '');
// Parse <style> blocks and provide inherited CSS property lookup for Docs HTML exports.
function parseDocCss(doc) {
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
  const styleOf = (el) => {
    if (!el || el.nodeType !== 1) return '';
    const tag = el.tagName.toLowerCase();
    const byTag = css.get(tag) || '';
    const byClass = [...(el.classList || [])].map((c) => (css.get('.' + c) || '') + ';' + (css.get(`${tag}.${c}`) || '')).join(';');
    return `${byTag};${byClass};${el.getAttribute('style') || ''}`;
  };
  const prop = (el, p) => {
    const all = [...styleOf(el).matchAll(new RegExp(`(?:^|;)\\s*${p}\\s*:\\s*([^;]+)`, 'g'))];
    return all.length ? all[all.length - 1][1].trim() : '';
  };
  const inheritedProp = (el, p, stopAt = doc.body) => {
    for (let cur = el; cur && cur.nodeType === 1; cur = cur.parentElement) {
      const v = prop(cur, p);
      if (v && !/^inherit$/i.test(v)) return v;
      if (cur === stopAt) break;
    }
    return '';
  };
  return { css, listMarker, styleOf, prop, inheritedProp };
}
// Normalize CSS color strings (#rgb, #rrggbb, rgb(r,g,b)) to lowercase #rrggbb where possible.
function normCssColor(v) {
  const s = String(v || '').trim().toLowerCase();
  if (!s) return '';
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
  const rgb = s.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/);
  if (rgb) return '#' + [rgb[1], rgb[2], rgb[3]].map((x) => Math.max(0, Math.min(255, +x)).toString(16).padStart(2, '0')).join('');
  return s;
}
const cellDisplayText = (td) => {
  const ps = [...td.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li')].filter((p) => p.closest('td,th') === td);
  if (ps.length > 1) return ps.map(textOf).filter(Boolean).join(' ⏎ ');
  return textOf(td);
};
export function summarize(html, st = {}, { full = false, max = 16000, checks = null } = {}) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const { listMarker, styleOf, prop, inheritedProp } = parseDocCss(doc);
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
  const pt = (v) => parseFloat(v) || 0;
  const inch = (v) => +(pt(v) / 72).toFixed(2);
  const realUrl = (h) => {
    try { const u = new URL(h); if (u.hostname.endsWith('google.com') && u.pathname === '/url') return u.searchParams.get('q') || h; } catch {}
    return h;
  };
  const color = (v) => (v && !/^(#000000|#000|black|transparent|inherit|initial)$/i.test(v) ? v : '');
  const quoted = (arr) => arr.slice(0, 4).map((t) => `"${clip(t, 40)}"`).join(', ') + (arr.length > 4 ? ` +${arr.length - 4}` : '');
  const cap = full ? 1e9 : 200;

  // Where each heading and bookmark sits (id → "¶9 Heading 1"), so an in-doc link and a
  // contents entry can say what they point at: a bookmark put on the wrong "Section Two"
  // (its contents entry, or the sentence that links to it) reads the same otherwise.
  // minPage: 1 + the page breaks before a heading, the lowest page it can be on.
  // flags: what in the export is very likely not what was meant, said once at the top, where
  // a final check can't read past it (a link to a bookmark in the link's own paragraph, …).
  const targets = new Map(), minPage = new Map(), stray = [], flags = [];
  {
    let n = 0, tb = 0, breaks = 0, waiting = [], tocBlocks = 0, inToc = false;
    const seenTocIds = new Set();
    let dupToc = false;
    const marks = (el) => [...el.querySelectorAll('a[id^="id."]')].map((a) => a.id);
    // A bookmark in an empty paragraph, or between blocks, is on no line gdocs_read prints.
    const land = (label) => { for (const [id, how] of waiting) { targets.set(id, `bookmark ${how} ${label}`); stray.push(id); } waiting = []; };
    for (const el of doc.body.children) {
      const tag = el.tagName;
      if (tag === 'HR') { inToc = false; if (isPageBreak(el)) breaks++; continue; }
      if (tag === 'A' && /^id\./.test(el.id || '')) { waiting.push([el.id, 'just before']); continue; }
      let label = '';
      if (tag === 'P' || /^H[1-6]$/.test(tag)) {
        breaks += [...el.querySelectorAll('hr')].filter(isPageBreak).length;
        if (!textOf(el) && !el.querySelector('img')) { waiting.push(...marks(el).map((id) => [id, 'in an empty paragraph before'])); continue; }
        const kind = kindOf(el);
        label = `¶${++n} ${kind}`;
        if (kind === 'Contents entry') {
          if (!inToc) { tocBlocks++; inToc = true; }
          const tid = (el.querySelector('a[href^="#h."]')?.getAttribute('href') || '').slice(1);
          if (tid) { if (seenTocIds.has(tid)) dupToc = true; else seenTocIds.add(tid); }
        } else inToc = false;
        if (el.id) { targets.set(el.id, label); minPage.set(el.id, 1 + breaks); }
        for (const id of marks(el)) {
          targets.set(id, `bookmark in ${label}`);
          if (label.endsWith('Contents entry')) flags.push(`bookmark ${id} is on a contents entry (¶${n}), not on the heading that entry lists`);
        }
      } else if (tag === 'UL' || tag === 'OL') {
        inToc = false;
        label = 'the list';
        for (const id of marks(el)) targets.set(id, 'bookmark in a list item');
      } else if (tag === 'TABLE') {
        inToc = false;
        label = `Table ${++tb}`;
        for (const id of marks(el)) targets.set(id, `bookmark in ${label}`);
      } else continue;
      land(label);
    }
    if (tocBlocks > 1 || dupToc) flags.push(`the document appears to have duplicate table-of-contents entries (${tocBlocks > 1 ? `${tocBlocks} separate contents blocks` : 'headings listed more than once'})`);
    for (const [id] of waiting) { targets.set(id, 'bookmark at the very end, on no text'); stray.push(id); }
  }

  // Track fonts and heading formatting across paragraphs to flag font drift,
  // inconsistent same-level headings, and fragmented non-body font runs.
  const bodyFontChars = new Map();
  let normalParaCount = 0;
  const fontParas = new Map(); // font → Set of ¶N
  const paraFontRuns = []; // { pn, kind, segs: [{ font, text }] }
  const headingFormats = []; // { pn, kind, font, size, bold, italic }
  const noteFontPara = (f, label) => {
    if (!f || !label) return;
    (fontParas.get(f) || fontParas.set(f, new Set()).get(f)).add(label);
  };

  // Inline formatting summary for a paragraph or cell. self: the paragraph's own label.
  function inlineInfo(el, total, self = '') {
    const runs = { bold: [], italic: [], underline: [], strike: [], color: [], highlight: [] };
    const len = { bold: 0, italic: 0, underline: 0, strike: 0 };
    const sizes = new Map(), fonts = new Map(), sizeRuns = new Map(), fontRuns = new Map();
    const fontSegs = [];
    const add = (m, k, t) => (m.get(k) || m.set(k, []).get(k)).push(t);
    for (const sp of el.querySelectorAll('span')) {
      if (sp.querySelector('span')) continue;
      const t = textOf(sp);
      if (!t) continue;
      const fw = inheritedProp(sp, 'font-weight', el), deco = inheritedProp(sp, 'text-decoration', el);
      const flags = { bold: fw === 'bold' || +fw >= 600, italic: inheritedProp(sp, 'font-style', el) === 'italic', underline: /underline/.test(deco), strike: /line-through/.test(deco) };
      for (const k in flags) if (flags[k]) { runs[k].push(t); len[k] += t.length; }
      const c = color(inheritedProp(sp, 'color', el));
      if (c) runs.color.push(`${c} "${clip(t, 30)}"`);
      const bgRaw = inheritedProp(sp, 'background-color', el);
      const bg = bgRaw && !/^(#ffffff|#fff|white)$/i.test(bgRaw) ? color(bgRaw) : '';
      if (bg) runs.highlight.push(`${bg} "${clip(t, 30)}"`);
      const fs = inheritedProp(sp, 'font-size', doc.body); if (fs) { sizes.set(fs, (sizes.get(fs) || 0) + t.length); add(sizeRuns, fs, t); }
      const ff = inheritedProp(sp, 'font-family', doc.body).replace(/["']/g, '').split(',')[0].trim(); if (ff) { fonts.set(ff, (fonts.get(ff) || 0) + t.length); add(fontRuns, ff, t); }
      const segFont = ff || '__default__';
      const prevSeg = fontSegs[fontSegs.length - 1];
      if (prevSeg && prevSeg.font === segFont) prevSeg.text += ' ' + t;
      else fontSegs.push({ font: segFont, text: t });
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
    if (self) {
      const pTag = self.split(' ')[0];
      const pKind = self.slice(pTag.length + 1);
      if (pKind === 'Normal') normalParaCount++;
      for (const [f, chars] of fonts) {
        noteFontPara(f, pTag);
        if (pKind === 'Normal') bodyFontChars.set(f, (bodyFontChars.get(f) || 0) + chars);
      }
      if (fontSegs.length > 1) paraFontRuns.push({ pTag, pKind, segs: fontSegs });
      if (/^Heading [1-6]$/.test(pKind)) {
        headingFormats.push({
          pTag, kind: pKind, font: font || '', size: size || '',
          bold: total > 0 && len.bold >= total * 0.95,
          italic: total > 0 && len.italic >= total * 0.95,
        });
      }
    }
    // The main size/font, then every other run: a phrase in another font must show up.
    if (size && (pt(size) !== 11 || (font && font !== 'Arial'))) out.push(size);
    for (const [s, ts] of sizeRuns) if (s !== size) out.push(`${s}: ${quoted(ts)}`);
    if (font && font !== 'Arial') out.push(font);
    for (const [f, ts] of fontRuns) if (f !== font) out.push(`${f}: ${quoted(ts)}`);
    for (const a of el.querySelectorAll('a[href]')) {
      if (isRef(a) || !textOf(a)) continue;
      const h = a.getAttribute('href');
      const to = h.startsWith('#') ? targets.get(h.slice(1)) : '';
      const here = to && self && to.endsWith(self) ? ', this same paragraph' : '';
      if (here) flags.push(`link "${clip(textOf(a), 40)}" in ${self.split(' ')[0]} points at a bookmark in that same paragraph, not somewhere else`);
      else if (h.startsWith('#') && !to) flags.push(`link "${clip(textOf(a), 40)}" points at #${h.slice(1)}, which is not in the document`);
      out.push(`link "${clip(textOf(a), 40)}" → ${h.startsWith('#') ? `#${h.slice(1)} (${to ? to + here : 'in-doc; no such heading or bookmark in the export'})` : clip(realUrl(h), 90)}`);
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
  let pn = 0, empties = 0, words = 0, tables = 0, images = 0, noDimImages = 0, seenContent = false;
  const emptyStyled = [];
  let prevPara = null;
  for (const img of doc.querySelectorAll('img')) {
    const box = img.closest?.('span') || img;
    const w = Math.round(pt(prop(img, 'width') || prop(box, 'width') || img.getAttribute('width') || ''));
    const h = Math.round(pt(prop(img, 'height') || prop(box, 'height') || img.getAttribute('height') || ''));
    if (w || h) images++; else noDimImages++;
  }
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
    if (!t && !el.querySelector('img')) {
      empties++;
      if (kind !== 'Normal' && kind !== 'Contents entry') emptyStyled.push(kind);
      return;
    }
    seenContent = true;
    pn++;
    words += t.split(/\s+/).filter(Boolean).length;
    collectAnchors(el, `¶${pn}`);
    if (kind === 'Contents entry') {
      prevPara = null;
      // One short line instead of two links' worth of formatting; "2" at the end is the page it lists.
      const id = (el.querySelector('a[href^="#h."]').getAttribute('href') || '').slice(1);
      // The page number is set off from the heading's text by a tab or a run of spaces; "Chapter 2" alone has none.
      const page = +((el.textContent || '').match(/(?:\t|[\u00a0 ]{2,})(\d+)\s*$/) || [])[1] || 0;
      const stale = page && minPage.get(id) > page ? ` — stale page number: that heading comes after a page break. Put the cursor in the contents and click "Update table of contents"` : '';
      const marks = [...el.querySelectorAll('a[id^="id."]')].map((a) => `; bookmark ${a.id}`).join('');
      lines.push(`¶${pn} Contents entry: ${clip(t.replace(/\n/g, ' '), cap)}  [→ ${targets.get(id) || 'a heading that is gone'}${marks}]${stale}`);
      if (stale && !flags.some((f) => f.startsWith('the contents'))) flags.push('the contents list a page number that the page breaks rule out (see "stale" below)');
      return;
    }
    if (t && prevPara && prevPara.text.toLowerCase() === t.toLowerCase()) {
      flags.push(`duplicate consecutive paragraphs: ¶${prevPara.pn} (${prevPara.kind}) and ¶${pn} (${kind}) both read "${clip(t, 50)}"`);
    }
    prevPara = t ? { pn, kind, text: t } : null;
    const al = ALIGN[prop(el, 'text-align')];
    const extra = inlineInfo(el, t.length, `¶${pn} ${kind}`);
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
        const t = cellDisplayText(td);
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
    if (t === 'P' || /^H[1-6]$/.test(t)) paragraph(el, kindOf(el));
    else if (t === 'UL' || t === 'OL') { prevPara = null; list(el); }
    else if (t === 'TABLE') { prevPara = null; table(el); }
    else if (t === 'HR') { prevPara = null; lines.push(/page-break/.test(el.getAttribute('style') || '') ? '— page break —' : '— horizontal line —'); }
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

  // Document-level font summary + automatic consistency / fragmented-run flags.
  const bodyFont = [...bodyFontChars].sort((a, b) => b[1] - a[1])[0]?.[0] || 'Arial';
  let fontLine = '';
  const distinctFonts = [...fontParas.keys()];
  if (distinctFonts.some((f) => f !== 'Arial') || distinctFonts.length > 1) {
    const others = distinctFonts
      .filter((f) => f !== bodyFont)
      .map((f) => {
        const ps = [...fontParas.get(f)];
        return `${f} (${ps.slice(0, 4).join(', ')}${ps.length > 4 ? ` +${ps.length - 4}` : ''})`;
      });
    fontLine = `Fonts: body ${bodyFont}${others.length ? `; other: ${others.join('; ')}` : ''}`;
  }
  // Flag same-level headings that disagree in font, size, bold, or italic.
  const byLevel = new Map();
  for (const h of headingFormats) (byLevel.get(h.kind) || byLevel.set(h.kind, []).get(h.kind)).push(h);
  for (const [lvl, list] of byLevel) {
    if (list.length < 2) continue;
    const buckets = new Map();
    for (const h of list) {
      const sig = [h.font || 'default', h.size, h.bold ? 'bold' : '', h.italic ? 'italic' : ''].filter(Boolean).join(', ') || 'default';
      (buckets.get(sig) || buckets.set(sig, []).get(sig)).push(h.pTag);
    }
    if (buckets.size > 1) {
      const desc = [...buckets].map(([sig, pTags]) => `${pTags.join(', ')} (${sig})`).join(' vs ');
      flags.push(`${lvl} paragraphs have inconsistent formatting: ${desc}`);
    }
  }
  // Flag non-body prose fonts split into non-contiguous runs inside one paragraph.
  for (const { pTag, segs } of paraFontRuns) {
    const byFont = new Map();
    for (const s of segs) {
      if (s.font === '__default__' || s.font === bodyFont || /mono|courier|consolas/i.test(s.font)) continue;
      // In a 1-paragraph doc, a long highlighted middle sentence can out-char its own
      // surrounding body font; don't flag the outer [A, B, A] bookends as fragmented.
      if (normalParaCount <= 1 && segs.length === 3 && segs[0].font === s.font && segs[2].font === s.font) continue;
      (byFont.get(s.font) || byFont.set(s.font, []).get(s.font)).push(s.text);
    }
    for (const [f, pieces] of byFont) {
      if (pieces.length >= 2 && pieces.join('').length >= 12) {
        flags.push(`font "${f}" is split across ${pieces.length} non-contiguous runs in ${pTag} (${quoted(pieces)}) — another font sits between them`);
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
    `${pn} paragraphs, ${tables} tables, ${images} image${images === 1 ? '' : 's'}${noDimImages ? ` (+ ${noDimImages} equation/unloaded img)` : ''}, ~${words} words${empties ? `, ${empties} empty paragraphs` : ''}`,
    fontLine,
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
  if (stray.length) tail.push('', `Bookmarks on no text: ${stray.map((id) => `${id} (${targets.get(id).replace(/^bookmark /, '')})`).join(', ')}`);
  const suggests = (t) => /\b(?:Add|Delete|Replace|Format):/.test(t);
  const pending = st.model?.suggestions || null, cards = (st.threads || []).filter((t) => !pending || !suggests(t));
  if (pending?.length) tail.push('', `Pending suggestions (${pending.length}; the paragraphs above show the text without them):`, ...pending.slice(0, 40).map((q, i) => `  ${i + 1}. ${suggestionLine(q)}`));
  if (cards.length) {
    tail.push('', `Comment${pending ? '' : '/suggestion'} cards on screen (${cards.length}):`, ...cards.map((t, i) => `  ${i + 1}. ${t}`));
    if (cards.some(suggests)) tail.push('  (The paragraphs above come from the export, which shows the text without pending suggestions. Check suggested text in these cards, not in the paragraphs.)');
  }
  const suggCount = pending ? 0 : cards.filter(suggests).length, resolved = st.model ? Math.max(0, st.model.threads.length - grouped.length) : 0;
  const activityParts = [];
  if (grouped.length) activityParts.push(`${grouped.length} unresolved comment thread${grouped.length === 1 ? '' : 's'} in export${comments.length > grouped.length ? ` (${comments.length} messages)` : ''}`);
  if (resolved) activityParts.push(`${resolved} resolved comment thread${resolved === 1 ? '' : 's'} (${st.model.threads.length} in all)`);
  if (pending?.length) activityParts.push(`${pending.length} pending suggestion${pending.length === 1 ? '' : 's'}`);
  else if (suggCount) activityParts.push(`${suggCount} pending suggestion card${suggCount === 1 ? '' : 's'} visible on screen`);
  else if (cards.length && !grouped.length) activityParts.push(`${cards.length} comment/suggestion card${cards.length === 1 ? '' : 's'} visible on screen`);
  if (activityParts.length) head.push(`Comments & suggestions: ${activityParts.join('; ')}`);
  if (emptyStyled.length) {
    const counts = new Map();
    for (const k of emptyStyled) counts.set(k, (counts.get(k) || 0) + 1);
    const desc = [...counts].map(([k, n]) => `${n} ${k}`).join(', ');
    flags.push(`${emptyStyled.length} empty paragraph${emptyStyled.length === 1 ? '' : 's'} still carry heading/title style (${desc}) — normalize to Normal text or delete`);
  }
  if (flags.length) head.push('Worth checking:', ...flags.map((f) => '  ! ' + f));
  const headText = head.join('\n');
  const midText = lines.join('\n');
  const tailText = tail.join('\n');
  let out = headText + '\n\n' + midText + tailText;
  if (out.length > max) {
    const marker = '\n… (middle truncated; pass max_chars or offset for full outline)\n';
    const avail = max - headText.length - 2 - tailText.length - marker.length;
    out = avail >= 200
      ? headText + '\n\n' + midText.slice(0, avail) + marker + tailText
      : out.slice(0, max) + '\n… (truncated)';
  }
  return out;
}

const ATTR_WORDS = /^\s*(?:(?:not\s+)?(?:bold|italic|underline|strike(?:through)?|(?:un)?checked|absent|present|highlight|bg|link|title|subtitle|normal|heading\s*[1-6]|h[1-6]|left|center|right|justif(?:y|ied)|font(?:[-_ ]?(?:family|size))?|size|colou?r|style|align(?:ment)?)\b|#[0-9a-f]{3,6}\b|\d+(?:\.\d+)?\s*(?:pt)?(?:[\s,;]|$))/i;
function claimColon(s) {
  const cand = [];
  for (let i = s.indexOf(':'); i >= 0; i = s.indexOf(':', i + 1)) {
    if (s.startsWith('//', i + 1) || /\b(?:https?|mailto|tel|ftp)$/i.test(s.slice(0, i)) || (/\d$/.test(s.slice(0, i)) && /^\d/.test(s.slice(i + 1)))) continue;
    cand.push(i);
  }
  for (let k = cand.length - 1; k >= 0; k--) if (ATTR_WORDS.test(s.slice(cand[k] + 1))) return cand[k];
  return cand.length ? cand[cand.length - 1] : -1;
}

// Parse shorthand verification claim strings (e.g. "Bold: bold", "Blue:#1155cc",
// "Merged:r4c1-c2", "TOClinks:3", "Suggestions:3", "Comments:2 (1 resolved, 1 open+reply)")
// into structured claim objects for verifyDocClaims.
export function parseClaimString(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const idx = s.indexOf(':');
  if (idx < 0) return { text: s, present: true, _raw: s };
  let key = s.slice(0, idx).trim();
  let val = s.slice(idx + 1).trim();
  const kl = key.toLowerCase().replace(/[\s_-]+/g, '');
  if (kl === 'merged' || kl === 'merge') return { merged: val, _raw: s };
  if (kl === 'toclinks' || kl === 'toc') return { toc_links: Math.max(0, parseInt(val, 10) || 0), _raw: s };
  if (kl === 'suggestions' || kl === 'suggestion') return { suggestions: Math.max(0, parseInt(val, 10) || 0), _raw: s };
  if (kl === 'comments' || kl === 'comment') {
    const out = { _raw: s };
    const openM = val.match(/(\d+)\s*open/i);
    const totalM = val.match(/^(\d+)/);
    out.comments = openM ? +openM[1] : (totalM ? +totalM[1] : 1);
    if (/\brepl(?:y|ies)\b/i.test(val)) out.replies = +(val.match(/(\d+)\s*repl/i)?.[1] || 1);
    if (/\bresolved\b/i.test(val)) { out.note_resolved = true; const n = val.match(/(\d+)\s*(?:are |is )?resolved/i); if (n) out.resolved_count = +n[1]; }
    if (openM) out.open_count = +openM[1];
    return out;
  }
  if (kl === 'header') return { header: val, _raw: s };
  if (kl === 'footer') return { footer: val, _raw: s };
  if (kl === 'pagenumbers' || kl === 'pagenumber') return { page_numbers: !/^(?:false|none|no|0)$/i.test(val), _raw: s };
  if (kl === 'images' || kl === 'image') return { images: Math.max(0, parseInt(val, 10) || 0), _raw: s };
  if (kl === 'bookmarks' || kl === 'bookmark') return { bookmarks: Math.max(0, parseInt(val, 10) || 0), _raw: s };
  if (kl === 'pagebreaks' || kl === 'pagebreak') return { page_breaks: Math.max(0, parseInt(val, 10) || 0), _raw: s };
  if (kl === 'checked' || kl === 'unchecked') return { text: val, checked: kl === 'checked', _raw: s };
  // Text formatting claim: "<text>: <attributes>". The text may hold colons itself
  // ("Deadline: Friday: bold"), so split at the last colon followed by attribute
  // words (or, failing that, the last one), skipping colons in URLs and times.
  const cut = claimColon(s);
  if (cut > idx) { key = s.slice(0, cut).trim(); val = s.slice(cut + 1).trim(); }
  const c = { text: key, _raw: s };
  // key=value spellings ("font=Figtree", "size=12", "bold=false", "link=https://…"):
  // one run's "font=Figtree" was taken as a font named "font=Figtree" and failed.
  const urls = [];
  let rest = val.replace(/\b[a-z][\w+.-]*:\/\/\S+/gi, (u) => `\u0000${urls.push(u) - 1}\u0000`)
    .replace(/\b(bold|italic|underline)\s*[=:]\s*(?:false|no|off|0)\b/gi, 'not $1')
    .replace(/\b(bold|italic|underline|strike(?:through)?|checked|absent|present)\s*[=:]\s*(?:true|yes|on|1)\b/gi, '$1')
    .replace(/\b(link|highlight|bg)\s*[=:]\s*/gi, '$1 ')
    .replace(/\b(?:font(?:[-_ ]?family)?|size|font[-_ ]?size|colou?r|style|align(?:ment)?)\s*[=:]\s*/gi, ' ')
    .replace(/\u0000(\d+)\u0000/g, (_, i) => urls[i]);
  const take = (re, fn) => { rest = rest.replace(re, (...m) => { fn(...m); return ' '; }); };
  take(/\bnot\s+bold\b/i, () => { c.bold = false; });
  take(/\bbold\b/i, () => { c.bold = true; });
  take(/\bnot\s+italic\b/i, () => { c.italic = false; });
  take(/\bitalic\b/i, () => { c.italic = true; });
  take(/\bnot\s+underline\b/i, () => { c.underline = false; });
  take(/\bunderline\b/i, () => { c.underline = true; });
  take(/\bstrike(?:through)?\b/i, () => { c.strikethrough = true; });
  take(/\bunchecked\b/i, () => { c.checked = false; });
  take(/\bchecked\b/i, () => { c.checked = true; });
  take(/\babsent\b/i, () => { c.absent = true; });
  take(/\bpresent\b/i, () => { c.present = true; });
  take(/\b(?:highlight|bg)\s+(#[0-9a-f]{3,6}|[a-z]+)\b/i, (_, h) => { c.highlight = h; });
  take(/\blink(?:\s+(\S+))?/i, (_, u) => { c.link = u || true; });
  take(/\b(title|subtitle|normal(?:\s+text)?|heading\s*[1-6]|h[1-6])\b/i, (_, st) => { c.style = st; });
  take(/\b(left|center|right|justif(?:y|ied))\b/i, (_, al) => { c.align = al; });
  take(/(#[0-9a-f]{6}|#[0-9a-f]{3})\b/i, (_, hex) => { c.color = hex; });
  take(/\b(\d+(?:\.\d+)?)\s*pt\b/i, (_, n) => { c.size = +n; });
  take(/(?:^|\s)(\d{1,3}(?:\.\d+)?)(?=\s|$)/, (_, n) => { if (c.size == null) c.size = +n; });
  const font = rest.replace(/[,;]+/g, ' ').replace(/\s+/g, ' ').trim();
  // "Bold: Name" says it the other way round: the look first, then the text.
  const look = { bold: 'bold', italic: 'italic', underline: 'underline', underlined: 'underline' }[kl];
  if (font && look && Object.keys(c).length === 2) return { text: val, [look]: true, _raw: s };
  if (font) c.font = font;
  return c;
}

// The runs a piece of text overlaps, once per place it sits in the paragraph's
// joined runs (whitespace collapsed, case ignored). Runs that only add spaces to
// the match don't count, so a plain space between two bold words doesn't make it mixed.
export function runsCovering(runs, needle) {
  let flat = '';
  const owner = [];
  for (let i = 0; i < runs.length; i++) {
    for (const ch of String(runs[i].raw ?? runs[i].text ?? '').replace(/ /g, ' ').toLowerCase()) {
      const sp = /\s/.test(ch);
      if (sp && (flat.endsWith(' ') || !flat)) continue;
      flat += sp ? ' ' : ch;
      owner.push(sp ? -1 : i);
    }
  }
  const want = norm(needle).toLowerCase();
  const out = [];
  if (!want) return out;
  for (let at = flat.indexOf(want); at >= 0; at = flat.indexOf(want, at + 1)) {
    const idx = [...new Set(owner.slice(at, at + want.length).filter((i) => i >= 0))].sort((a, b) => a - b);
    if (idx.length) out.push(idx.map((i) => runs[i]));
  }
  return out;
}

// Verify a list of claims against the document's HTML export (+ optional Markdown checks,
// screen comment/suggestion cards, and PDF page report). Returns { passed, failed, text, results }.
export function verifyDocClaims(html, rawClaims, st = {}, { checks = null, pdfReport = '' } = {}) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const { prop, inheritedProp } = parseDocCss(doc);
  const pt = (v) => parseFloat(v) || 0;
  const realUrl = (h) => {
    try { const u = new URL(h); if (u.hostname.endsWith('google.com') && u.pathname === '/url') return u.searchParams.get('q') || h; } catch {}
    return h;
  };
  const normStyle = (s) => {
    const x = String(s || '').toLowerCase().replace(/[\s_-]+/g, '');
    const h = x.match(/^(?:heading|h)([1-6])$/);
    if (h) return 'heading' + h[1];
    if (x === 'normaltext') return 'normal';
    return x;
  };
  const { tables } = docBlocks(html);
  const outline = docOutline(html);

  // Collect structured blocks and leaf spans with resolved inherited styles.
  const paraBlocks = [];
  const headerTexts = [], footerTexts = [];
  let seenContent = false, imgCount = 0, bmCount = 0, breakCount = 0, hrCount = 0;
  const commentDivs = [], replyOf = new Map();
  for (const img of doc.querySelectorAll('img')) {
    const box = img.closest?.('span') || img;
    const w = Math.round(pt(prop(img, 'width') || prop(box, 'width') || img.getAttribute('width') || ''));
    const h = Math.round(pt(prop(img, 'height') || prop(box, 'height') || img.getAttribute('height') || ''));
    if (w || h) imgCount++;
  }
  bmCount = doc.querySelectorAll('a[id^="id."]').length;
  const collectRuns = (el) => {
    const spans = [...el.querySelectorAll('span')].filter((sp) => !sp.querySelector('span') && textOf(sp));
    const nodes = spans.length ? spans : [el];
    return nodes.map((sp) => {
      const t = textOf(sp);
      const fw = inheritedProp(sp, 'font-weight', el);
      const deco = inheritedProp(sp, 'text-decoration', el);
      const colRaw = inheritedProp(sp, 'color', el);
      const bgRaw = inheritedProp(sp, 'background-color', el);
      // Docs' export puts a link inside its span (<span><a href>text</a></span>), not around it.
      const aEl = sp.closest('a[href]') || sp.querySelector('a[href]');
      const href = aEl && !isRef(aEl) ? aEl.getAttribute('href') : '';
      return {
        text: t,
        raw: rawTextOf(sp), // untrimmed: "Hello " + "World" joins to "Hello World"
        bold: fw === 'bold' || +fw >= 600,
        italic: inheritedProp(sp, 'font-style', el) === 'italic',
        underline: /underline/.test(deco),
        strikethrough: /line-through/.test(deco),
        color: normCssColor(colRaw),
        highlight: bgRaw && !/^(transparent|inherit|initial|#ffffff|#fff|white)$/i.test(bgRaw) ? normCssColor(bgRaw) : '',
        font: inheritedProp(sp, 'font-family', doc.body).replace(/["']/g, '').split(',')[0].trim() || 'Arial',
        size: pt(inheritedProp(sp, 'font-size', doc.body)) || 11,
        link: href ? (href.startsWith('#') ? href : realUrl(href)) : '',
      };
    });
  };
  const trackReplies = (el) => {
    let prevSup = null, prevId = null;
    for (const a of el.querySelectorAll('a[id^="cmnt_ref"]')) {
      const sup = a.closest('sup') || a;
      const id = (a.getAttribute('href') || '').slice(1);
      if (!id) continue;
      let adj = false;
      if (prevSup) {
        let n = prevSup.nextSibling;
        while (n && n.nodeType === 3 && !n.nodeValue.trim()) n = n.nextSibling;
        if (n === sup) adj = true;
      }
      if (adj && prevId) replyOf.set(id, replyOf.get(prevId) || prevId);
      prevSup = sup;
      prevId = id;
    }
  };
  let pn = 0;
  for (const el of doc.body.children) {
    const tag = el.tagName;
    if (tag === 'P' || /^H[1-6]$/.test(tag)) {
      for (const hr of el.querySelectorAll('hr')) { if (isPageBreak(hr)) breakCount++; else hrCount++; }
      const t = textOf(el);
      if (!t && !el.querySelector('img')) continue;
      seenContent = true;
      pn++;
      trackReplies(el);
      const kind = kindOf(el);
      const matchKind = kind === 'Normal' ? 'body' : kind === 'Contents entry' ? 'contents' : 'heading';
      paraBlocks.push({ label: `¶${pn} ${kind}`, kind, matchKind, text: t, align: (prop(el, 'text-align') || 'left').toLowerCase(), runs: collectRuns(el) });
    } else if (tag === 'UL' || tag === 'OL') {
      seenContent = true;
      for (const li of el.children) {
        if (li.tagName !== 'LI') continue;
        const t = textOf(li);
        trackReplies(li);
        paraBlocks.push({ label: 'list item', kind: 'List', matchKind: 'list', text: t, align: (prop(li, 'text-align') || 'left').toLowerCase(), runs: collectRuns(li) });
      }
    } else if (tag === 'TABLE') {
      seenContent = true;
      let ri = 0;
      for (const tr of [...el.querySelectorAll('tr')].filter((r) => r.closest('table') === el)) {
        ri++;
        let ci = 0;
        for (const td of tr.children) {
          ci++;
          trackReplies(td);
          paraBlocks.push({ label: `Table r${ri}c${ci}`, kind: 'Table cell', matchKind: 'table', text: cellDisplayText(td), align: (prop(td, 'text-align') || 'left').toLowerCase(), runs: collectRuns(td) });
        }
      }
    } else if (tag === 'HR') {
      if (isPageBreak(el)) breakCount++; else hrCount++;
    } else if (tag === 'DIV') {
      if (el.querySelector('a[id^="cmnt"]:not([id^="cmnt_ref"])')) {
        const id = el.querySelector('a[id^="cmnt"]').id;
        const ps = [...el.querySelectorAll('p')].map(textOf).filter(Boolean);
        commentDivs.push({ id, text: ps });
      } else if (!el.querySelector('a[id^="ftnt"]')) {
        const txt = [...el.querySelectorAll('p')].map(textOf).filter(Boolean).join(' / ');
        if (txt) (seenContent ? footerTexts : headerTexts).push(txt);
      }
    }
  }
  const unresolvedThreads = [];
  const threadById = new Map();
  for (const c of commentDivs) {
    const pid = replyOf.get(c.id);
    const parent = pid && threadById.get(pid);
    if (parent) { parent.replies++; parent.text.push(...c.text); }
    else { const item = { id: c.id, replies: 0, text: [...c.text] }; unresolvedThreads.push(item); threadById.set(c.id, item); }
  }
  const suggCount = (st.threads || []).filter((t) => /\b(?:Add|Delete|Replace|Format):/.test(t)).length;

  const evalClaim = (raw) => {
    const c = typeof raw === 'string' ? parseClaimString(raw) : (raw && typeof raw === 'object' ? raw : null);
    if (!c) return { ok: false, title: String(raw), detail: 'empty or invalid claim' };
    const title = c._raw || (c.text != null ? `"${clip(c.text, 40)}"` : JSON.stringify(c));

    if (c.merged != null) {
      const m = String(c.merged).match(/(?:t(\d+)\s*)?r(\d+)c(\d+)\s*(?:-|\.\.)\s*(?:r(\d+))?c(\d+)/i);
      if (!m) return { ok: false, title, detail: `could not parse merge range "${c.merged}" (use e.g. r4c1-c2)` };
      const tIdx = c.table ? +c.table : (m[1] ? +m[1] : 1);
      const r1 = +m[2], c1 = +m[3], r2 = m[4] ? +m[4] : r1, c2 = +m[5];
      const grid = tables[tIdx - 1];
      if (!grid) return { ok: false, title, detail: `Table ${tIdx} does not exist (document has ${tables.length})` };
      const row = grid[r1 - 1] || [];
      const cell = row.find((x) => x.vcol === c1) || (row.every((x) => x.vcol == null) ? row[c1 - 1] : null);
      const wantC = c2 - c1 + 1, wantR = r2 - r1 + 1;
      const cellTxt = (cell?.paras || []).filter(Boolean).join(' ⏎ ');
      const ok = !!(cell && cell.colspan === wantC && cell.rowspan === wantR);
      return {
        ok,
        title: `Merged r${r1}c${c1}-r${r2}c${c2} (Table ${tIdx})`,
        detail: ok
          ? `colspan=${cell.colspan}, rowspan=${cell.rowspan}, text="${clip(cellTxt, 60)}"${(cell.paras || []).filter(Boolean).length > 1 ? ' (WARNING: multiple paragraphs inside merged cell)' : ''}`
          : cell ? `actual colspan=${cell.colspan}, rowspan=${cell.rowspan} (expected ${wantC}×${wantR}), text="${clip(cellTxt, 60)}"` : `no cell at r${r1}c${c1} (row has ${row.length} cell${row.length === 1 ? '' : 's'})`,
      };
    }
    if (c.table != null && c.row != null && c.col != null) {
      const grid = tables[+c.table - 1];
      const looks = cellLooks(html, +c.table);
      const row = grid?.[+c.row - 1] || [];
      const ci = row.findIndex((x) => x.vcol === +c.col);
      const idx = ci >= 0 ? ci : (row.every((x) => x.vcol == null) ? +c.col - 1 : -1);
      const cell = idx >= 0 ? row[idx] : null;
      const look = idx >= 0 ? looks?.[+c.row - 1]?.[idx] : null;
      if (!cell) return { ok: false, title: `Table ${c.table} r${c.row}c${c.col}`, detail: 'cell does not exist' };
      const actualTxt = (cell.paras || []).filter(Boolean).join(' ⏎ ');
      const errs = [];
      if (c.text != null && !actualTxt.toLowerCase().includes(norm(c.text).toLowerCase())) errs.push(`text="${actualTxt}" (expected "${c.text}")`);
      if (c.bold != null && look && look.bold !== !!c.bold) errs.push(`bold=${look.bold}`);
      if (c.italic != null && look && look.italic !== !!c.italic) errs.push(`italic=${look.italic}`);
      if (c.background != null && look && normCssColor(look.bg) !== normCssColor(c.background)) errs.push(`bg=${look.bg || 'none'} (expected ${c.background})`);
      return { ok: errs.length === 0, title: `Table ${c.table} r${c.row}c${c.col}`, detail: errs.length ? errs.join('; ') : `text="${clip(actualTxt, 60)}"${look?.bg ? `, bg=${look.bg}` : ''}${look?.bold ? ', bold' : ''}` };
    }
    if (c.toc_links != null) {
      const headIds = new Set(outline.heads.map((h) => h.id).filter(Boolean));
      const valid = outline.contents.filter((e) => e.id && headIds.has(e.id)).length;
      const ok = outline.contents.length === +c.toc_links && valid === outline.contents.length;
      return { ok, title: `TOC links (${c.toc_links})`, detail: `${outline.contents.length} contents entr${outline.contents.length === 1 ? 'y' : 'ies'} (${valid} linked to valid headings)` };
    }
    if (c.suggestions != null) {
      const all = st.model?.suggestions;
      if (all) return { ok: all.length === +c.suggestions, title: `Suggestions (${c.suggestions})`, detail: `${all.length} pending${all.length ? `: ${all.slice(0, 12).map(suggestionLine).join('; ')}` : ''}` };
      const ok = suggCount === +c.suggestions;
      return { ok, title: `Suggestions (${c.suggestions})`, detail: `${suggCount} pending suggestion card${suggCount === 1 ? '' : 's'} visible on screen` };
    }
    if (c.comments != null) {
      const totalReplies = unresolvedThreads.reduce((n, t) => n + t.replies, 0);
      // The page knows the resolved ones too: a number on its own may mean either count.
      const all = st.model?.threads.length, open = unresolvedThreads.length;
      if (all != null && all >= open) {
        const countOk = c.resolved_count != null ? all - open === c.resolved_count && (c.open_count == null || open === c.open_count) : +c.comments === all || +c.comments === open;
        return { ok: countOk && (c.replies == null || totalReplies >= +c.replies), title: 'Comments', detail: `${all} thread${all === 1 ? '' : 's'}: ${open} open (${totalReplies} repl${totalReplies === 1 ? 'y' : 'ies'}), ${all - open} resolved` };
      }
      const countOk = c.note_resolved ? unresolvedThreads.length >= 1 : unresolvedThreads.length === +c.comments;
      const replyOk = c.replies == null || totalReplies >= +c.replies;
      const ok = countOk && replyOk;
      const note = c.note_resolved ? ' (resolved comments are omitted by Google Docs HTML export; only open threads are verifiable here)' : '';
      return { ok, title: `Comments`, detail: `${unresolvedThreads.length} open thread${unresolvedThreads.length === 1 ? '' : 's'} in export, ${totalReplies} repl${totalReplies === 1 ? 'y' : 'ies'}${note}` };
    }
    if (c.header != null) {
      const joined = headerTexts.join(' | ');
      const ok = joined.toLowerCase().includes(String(c.header).toLowerCase());
      return { ok, title: `Header "${clip(c.header, 30)}"`, detail: joined ? `actual header: "${clip(joined, 80)}"` : 'no header in export' };
    }
    if (c.footer != null) {
      const joined = footerTexts.join(' | ');
      const ok = joined.toLowerCase().includes(String(c.footer).toLowerCase());
      return { ok, title: `Footer "${clip(c.footer, 30)}"`, detail: joined ? `actual footer: "${clip(joined, 80)}"` : 'no footer in export' };
    }
    if (c.page_numbers != null) {
      const hasNum = /Page numbers: on (?:every page|pages )/.test(pdfReport);
      const ok = pdfReport ? hasNum === !!c.page_numbers : footerTexts.length > 0;
      return { ok, title: 'Page numbers', detail: pdfReport ? (pdfReport.match(/Page numbers: [^.]+/)?.[0] || 'checked in PDF') : 'PDF unavailable; footer presence checked only' };
    }
    if (c.images != null) return { ok: imgCount === +c.images, title: `Images (${c.images})`, detail: `${imgCount} dimensioned image${imgCount === 1 ? '' : 's'} in export` };
    if (c.bookmarks != null) return { ok: bmCount === +c.bookmarks, title: `Bookmarks (${c.bookmarks})`, detail: `${bmCount} bookmark${bmCount === 1 ? '' : 's'} in export` };
    if (c.page_breaks != null) return { ok: breakCount === +c.page_breaks, title: `Page breaks (${c.page_breaks})`, detail: `${breakCount} page break${breakCount === 1 ? '' : 's'} in export` };
    if (c.text != null) {
      const needle = norm(c.text).toLowerCase();
      const wantWhere = c.in ? normWhere(c.in) : null;
      const candidates = paraBlocks.filter((b) => {
        if (!b.text.toLowerCase().includes(needle)) return false;
        if (wantWhere) return b.matchKind === wantWhere;
        return b.matchKind !== 'contents';
      });
      if (c.absent) {
        return { ok: candidates.length === 0, title, detail: candidates.length ? `still present in ${candidates.map((b) => b.label).join(', ')}` : 'absent from document' };
      }
      if (!candidates.length) {
        return { ok: false, title, detail: `text "${clip(c.text, 40)}" not found${wantWhere ? ` in ${wantWhere}` : ''}` };
      }
      // Evaluate each matching block and pick a passing one if any (preferring exact paragraph match).
      const sorted = [...candidates].sort((a, b) => Number(norm(b.text).toLowerCase() === needle) - Number(norm(a.text).toLowerCase() === needle));
      let bestFail = null;
      for (const blk of sorted) {
        // Each place the text sits in the joined runs, and exactly the runs it overlaps:
        // "Hello " bold + "World" bold italic is bold all through, not italic.
        const spans = runsCovering(blk.runs, needle);
        for (const runs of spans.length ? spans : [blk.runs]) {
          const errs = [];
          // One value when the runs agree, "mixed" when they don't.
          const one = (fn) => { const v = [...new Set(runs.map(fn))]; return v.length === 1 ? v[0] : 'mixed'; };
          const flag = (k) => {
            if (c[k] == null) return;
            const v = runs.length ? one((r) => !!r[k]) : false;
            if (v !== !!c[k]) errs.push(`${k}=${v}`);
          };
          const same = (k, want, show, eq = (a, b) => a === b) => {
            const vals = [...new Set(runs.map((r) => r[k]))];
            if (!runs.length || !runs.every((r) => eq(r[k], want))) errs.push(`${k}=${vals.length > 1 ? 'mixed ' : ''}${vals.map(show).join('/')} (expected ${show(want)})`);
          };
          if (c.style != null && normStyle(blk.kind) !== normStyle(c.style)) errs.push(`style=${blk.kind} (expected ${c.style})`);
          flag('bold'); flag('italic'); flag('underline'); flag('strikethrough');
          if (c.font != null) same('font', String(c.font).trim(), (x) => x, (a, b) => a.toLowerCase() === b.toLowerCase());
          if (c.size != null) same('size', +c.size, (x) => x + 'pt', (a, b) => Math.abs(a - b) < 0.5);
          if (c.color != null) same('color', normCssColor(c.color), (x) => x || '#000000');
          if (c.highlight != null) same('highlight', /^(none|clear|transparent|off)$/i.test(String(c.highlight)) ? '' : normCssColor(c.highlight), (x) => x || 'none');
          if (c.link != null) {
            const links = [...new Set(runs.map((r) => r.link))];
            const okLink = runs.length > 0 && runs.every((r) => r.link && (c.link === true || r.link.toLowerCase().includes(String(c.link).toLowerCase())));
            if (!okLink) errs.push(`link=${links.length > 1 ? 'mixed ' : ''}${links.map((u) => u || 'none').join(', ')} (expected ${c.link})`);
          }
          if (c.align != null) {
            const wantAl = String(c.align).toLowerCase().replace(/^justified$/, 'justify');
            if (blk.align.replace(/^justified$/, 'justify') !== wantAl) errs.push(`align=${blk.align} (expected ${wantAl})`);
          }
          if (c.checked != null) {
            const md = checks?.get(listKey(blk.text));
            if (md == null) errs.push('checked=unknown (Markdown export unavailable or not a checklist item)');
            else if (md !== !!c.checked) errs.push(`checked=${md} (expected ${!!c.checked})`);
          }
          const word = (k, w) => { const v = runs.length ? one((r) => !!r[k]) : false; return v === 'mixed' ? `${w} mixed` : v ? w : ''; };
          const actual = [
            blk.label,
            [...new Set(runs.map((r) => `${r.font} ${r.size}pt`))].join('/'),
            word('bold', 'bold'), word('italic', 'italic'), word('underline', 'underline'), word('strikethrough', 'strike'),
            runs.some((r) => r.color && r.color !== '#000000') ? `color ${[...new Set(runs.map((r) => r.color || '#000000'))].join('/')}` : '',
            runs.some((r) => r.highlight) ? `highlight ${[...new Set(runs.map((r) => r.highlight || 'none'))].join('/')}` : '',
            runs.some((r) => r.link) ? `link ${runs.find((r) => r.link).link}` : '',
          ].filter(Boolean).join(', ');
          if (!errs.length) return { ok: true, title, detail: actual };
          if (!bestFail || errs.length < bestFail.errs.length) bestFail = { errs, actual };
        }
      }
      return { ok: false, title, detail: `${bestFail.errs.join('; ')} — actual: ${bestFail.actual}` };
    }
    return { ok: false, title, detail: 'unsupported claim shape' };
  };

  const list = Array.isArray(rawClaims) ? rawClaims : [];
  const results = list.map(evalClaim);
  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  const lines = [`Verify “${st.title || doc.title || 'Untitled'}”: ${passed}/${results.length} passed${failed ? `, ${failed} failed` : ''}`];
  results.forEach((r, i) => lines.push(`  ${r.ok ? 'PASS' : 'FAIL'}  ${i + 1}. ${r.title} — ${r.detail}`));
  const health = [];
  for (const d of findDuplicateParagraphs(html)) {
    health.push(`duplicate consecutive paragraphs: ¶${d.first.pn} (${d.first.kind}) and ¶${d.second.pn} (${d.second.kind}) both read "${clip(d.first.text, 50)}"`);
  }
  const es = emptyStyledParagraphs(html);
  if (es.length) health.push(`${es.length} empty styled paragraph${es.length === 1 ? '' : 's'} (${es.join(', ')})`);
  lines.push(health.length ? `Health warnings:\n${health.map((h) => '  ! ' + h).join('\n')}` : 'Health: no duplicate paragraphs or empty styled headings.');
  return { passed, failed, results, text: lines.join('\n') };
}

// ── Tool helpers ──
// ── Tables (gdocs_table) ──
// The body as Docs' find sees it: text blocks in document order (paragraphs,
// list items, and each table cell's paragraphs), with each table's cell grid.
const norm = (t) => String(t ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
export function docBlocks(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const blocks = [], tables = [];
  const paras = (el) => { const ps = [...el.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li')]; return ps.length ? ps.map((p) => norm(textOf(p))) : [norm(textOf(el))]; };
  const walk = (el) => {
    for (const ch of el.children) {
      if (ch.tagName === 'TABLE') {
        const t = tables.length + 1, rows = [];
        const active = new Map(); // 1-based visual col -> remaining rows covered by an earlier rowspan
        [...ch.querySelectorAll('tr')].filter((tr) => tr.closest('table') === ch).forEach((tr, r) => {
          let vc = 1;
          const rowCells = [...tr.children].map((td, c) => {
            while ((active.get(vc) || 0) > 0) vc++;
            const colspan = +td.getAttribute('colspan') || 1;
            const rowspan = +td.getAttribute('rowspan') || 1;
            const vcol = vc;
            if (rowspan > 1) {
              for (let k = 0; k < colspan; k++) active.set(vc + k, rowspan);
            }
            vc += colspan;
            const cell = { paras: paras(td), colspan, rowspan, span: colspan * rowspan, vcol, nested: !!td.querySelector('table') };
            cell.paras.forEach((text) => blocks.push({ text, table: t, r, c }));
            return cell;
          });
          for (const [k, rem] of active) {
            if (rem <= 1) active.delete(k); else active.set(k, rem - 1);
          }
          rows.push(rowCells);
        });
        tables.push(rows);
      } else if (/^(P|H[1-6]|LI)$/.test(ch.tagName)) blocks.push({ text: norm(textOf(ch)) });
      else if (ch.tagName === 'DIV') {
        // Comments are not in Docs' find order; skip them so cell occurrence counts stay accurate.
        if (ch.querySelector('a[id^="cmnt"]:not([id^="cmnt_ref"])')) continue;
        walk(ch);
      } else walk(ch);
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
// Where each match of Docs' find bar for q sits, in document order and in gdocs_read's
// own labels: [{ n, kind, label, ctx }]. A heading's text is rarely unique (its contents
// entry repeats it, the intro mentions it), and "match 2 of 3" alone does not say which
// one was hit. null when the export can't stand in for the find bar: the text also
// matches in a header, footer or footnote, whose place in the find order is not known.
export const MATCH_KINDS = ['heading', 'body', 'list', 'table', 'contents'];
export function matchPlacesDetailed(html, q) {
  const needle = norm(q).toLowerCase();
  if (!needle) return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = [];
  let pn = 0, tb = 0, seenContent = false, headerHits = 0, footerHits = 0, footnoteHits = 0;
  const hits = (text) => { const hay = text.toLowerCase(), at = []; for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) at.push(i); return at; };
  const add = (text, kind, label) => {
    for (const i of hits(text)) {
      // Words around the match, when the block is more than the match itself.
      const a = Math.max(0, i - 18), b = Math.min(text.length, i + needle.length + 18);
      const ctx = text.length > needle.length + 6 ? `${a ? '…' : ''}${text.slice(a, b)}${b < text.length ? '…' : ''}` : '';
      // edge: the match opens or closes its paragraph, so a block pasted after or
      // before it can go in as a paragraph of its own (gdocs_write).
      out.push({ n: out.length + 1, kind, label, ctx, fullText: text, exact: text.length === needle.length, first: i === 0, last: i + needle.length >= text.length });
    }
  };
  for (const el of doc.body.children) {
    const tag = el.tagName;
    if (tag === 'P' || /^H[1-6]$/.test(tag)) {
      const t = norm(textOf(el));
      if (!t && !el.querySelector('img')) continue;
      seenContent = true;
      const k = kindOf(el);
      add(t, k === 'Normal' ? 'body' : k === 'Contents entry' ? 'contents' : 'heading', `¶${++pn} ${k === 'Contents entry' ? 'contents entry' : k}`);
    } else if (tag === 'UL' || tag === 'OL') {
      seenContent = true;
      for (const li of el.children) if (li.tagName === 'LI') add(norm(textOf(li)), 'list', 'list item');
    } else if (tag === 'TABLE') {
      seenContent = true;
      tb++;
      [...el.querySelectorAll('tr')].filter((tr) => tr.closest('table') === el).forEach((tr, r) => [...tr.children].forEach((td, c) => {
        const ps = [...td.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li')];
        for (const t of ps.length ? ps.map((x) => norm(textOf(x))) : [norm(textOf(td))]) add(t, 'table', `Table ${tb} r${r + 1}c${c + 1}`);
      }));
    } else if (tag === 'DIV') {
      // Comments are not searched; headers, footers and footnotes are tracked separately.
      if (el.querySelector('a[id^="cmnt"]:not([id^="cmnt_ref"])')) continue;
      const count = hits(norm(textOf(el))).length;
      if (!count) continue;
      if (el.querySelector('a[id^="ftnt"]')) footnoteHits += count;
      else if (!seenContent) headerHits += count;
      else footerHits += count;
    }
  }
  return { places: out, headerHits, footerHits, footnoteHits };
}
// Docs joins the first pasted paragraph onto the one the caret is in, and what
// follows the caret onto the last pasted one. So HTML that opens with a block,
// pasted right after a paragraph's last words, would land on the end of that line
// (one run's wishlist entry did, and took two more rounds to split off). The keys
// that first open an empty paragraph to paste into: Enter after the paragraph, or
// Enter and back up before it. None mid-paragraph, where the split is the caller's,
// and none in a list, where Enter would start another bullet.
const OPENS_WITH_BLOCK = /^(?:\s|<!--[\s\S]*?-->|<\/?(?:html|body|head)\b[^>]*>|<meta\b[^>]*>|<style\b[\s\S]*?<\/style>)*<(?:p|h[1-6]|ul|ol|li|blockquote|pre|div)\b/i;
export function ownParagraphKeys({ html, after = true, place = null } = {}) {
  if (!place || place.kind === 'list' || html == null || !OPENS_WITH_BLOCK.test(String(html))) return [];
  if (after) return place.last ? ['Enter'] : [];
  return place.first ? ['Enter', 'ArrowUp'] : [];
}
// Docs' HTML export wraps every link in a Google redirect whose q holds the real
// URL percent-encoded (?variant=1 shows as ?variant%3D1). Read raw, one run took the
// encoded form for a broken link, opened it, and re-linked both entries by hand.
// The real URL goes back in href; other attributes and in-doc links stay as they are.
export function unwrapDocLinks(html) {
  return String(html ?? '').replace(/href="https:\/\/www\.google\.com\/url\?q=([^"&]*)[^"]*"/g, (m, q) => {
    try { return `href="${decodeURIComponent(q).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`; } catch { return m; }
  });
}
export function matchPlaces(html, q) {
  const d = matchPlacesDetailed(html, q);
  if (!d) return null;
  return (d.headerHits || d.footerHits || d.footnoteHits) ? null : d.places;
}
// Consecutive non-empty paragraphs with identical text (excluding TOC entries),
// e.g. a duplicate title left behind by an initial paste.
export function findDuplicateParagraphs(html) {
  if (typeof DOMParser === 'undefined' || !html) return [];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const dups = [];
  let pn = 0, prev = null;
  for (const el of doc.body.children) {
    const tag = el.tagName;
    if (tag === 'P' || /^H[1-6]$/.test(tag)) {
      const t = norm(textOf(el));
      if (!t && !el.querySelector('img')) continue;
      pn++;
      const kind = kindOf(el);
      if (kind === 'Contents entry') { prev = null; continue; }
      if (t && prev && prev.text.toLowerCase() === t.toLowerCase()) {
        dups.push({ first: prev, second: { pn, kind, text: t } });
      }
      prev = t ? { pn, kind, text: t } : null;
    } else if (tag === 'TABLE' || tag === 'UL' || tag === 'OL' || tag === 'HR') {
      prev = null;
    }
  }
  return dups;
}
// The blocks of a paste (its paragraphs, items and cells) and which of them the
// exported document does not have. Only words are compared: Docs restyles the rest.
export function pastedBlocks(html, exported) {
  if (typeof DOMParser === 'undefined' || !html || !exported) return null;
  const BLOCK = 'p,h1,h2,h3,h4,h5,h6,li,td,th,pre,blockquote,div';
  const words = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const body = (h) => new DOMParser().parseFromString(h, 'text/html').body;
  const src = body(html);
  const leaves = [...src.querySelectorAll(BLOCK)].filter((e) => !e.querySelector(BLOCK));
  const want = (leaves.length ? leaves : [src]).map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter((t) => words(t));
  // Block by block with a space between: two short cells must not read as one word.
  const doc = body(exported), parts = [...doc.querySelectorAll(BLOCK)].filter((e) => !e.querySelector(BLOCK));
  const have = words((parts.length ? parts : [doc]).map((e) => e.textContent).join(' '));
  return { total: want.length, missing: want.filter((t) => !have.includes(words(t))) };
}
// Empty paragraphs that still carry Title, Subtitle, or Heading 1–6 style.
export function emptyStyledParagraphs(html) {
  if (typeof DOMParser === 'undefined' || !html) return [];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = [];
  for (const el of doc.body.children) {
    const tag = el.tagName;
    if (tag === 'P' || /^H[1-6]$/.test(tag)) {
      const t = norm(textOf(el));
      if (!t && !el.querySelector('img')) {
        const kind = kindOf(el);
        if (kind !== 'Normal' && kind !== 'Contents entry') out.push(kind);
      }
    }
  }
  return out;
}
const placeText = (p) => `${p.label}${p.ctx ? ` “${p.ctx}”` : ''}`;
const placeList = (places) => places.slice(0, 8).map((p) => `${p.n} ${placeText(p)}`).join(' · ') + (places.length > 8 ? ` · +${places.length - 8} more` : '');
// What a model writes for in ("Heading 1", "toc", "paragraph") → a MATCH_KINDS name, or the input.
export function normWhere(v) {
  const s = String(v ?? '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (/^(heading|headings|header ?\d?|h[1-6]|heading ?[1-6]|title|subtitle|section heading)$/.test(s)) return 'heading';
  if (/^(contents?|toc|table of contents|contents entry|contents entries)$/.test(s)) return 'contents';
  if (/^(body|normal|normal text|paragraph|paragraphs|text|body text|intro)$/.test(s)) return 'body';
  if (/^(list|lists|list item|bullet|bullets|bulleted|numbered|checklist)$/.test(s)) return 'list';
  if (/^(table|tables|cell|table cell)$/.test(s)) return 'table';
  return s;
}

const FORMAT_ATTRS = ['style', 'list', 'checked', 'bold', 'italic', 'underline', 'strikethrough', 'align', 'link', 'font', 'size', 'color', 'highlight', 'clear_formatting'];
const hasFormatAttr = (e) => !!e && typeof e === 'object' && FORMAT_ATTRS.some((k) => e[k] != null && (k !== 'clear_formatting' || e[k] === true));
const isHeadingStyle = (s) => /^(?:h(?:eading)?\s*[1-6]|title|subtitle)$/i.test(String(s || '').trim());

// Resolve unambiguous formatting targets when neither occurrence nor in is given:
// skip generated TOC entries, prefer headings/standalone paragraphs for heading styles,
// and prefer list items for checklist toggles. Never guesses when genuinely ambiguous.
export function autoDisambiguate(places, edit = {}) {
  if (!Array.isArray(places) || places.length <= 1) return null;
  const nonToc = places.filter((p) => p.kind !== 'contents');
  if (nonToc.length === 1 && nonToc.length < places.length) {
    return { place: nonToc[0], reason: 'skipped contents entry' };
  }
  const pool = nonToc.length ? nonToc : places;
  if (isHeadingStyle(edit?.style)) {
    const heads = pool.filter((p) => p.kind === 'heading');
    if (heads.length === 1) return { place: heads[0], reason: 'preferred heading match' };
    const exacts = pool.filter((p) => p.exact);
    if (exacts.length === 1) return { place: exacts[0], reason: 'preferred standalone paragraph match' };
  } else if (edit?.style != null) {
    const exacts = pool.filter((p) => p.exact);
    if (exacts.length === 1) return { place: exacts[0], reason: 'preferred standalone paragraph match' };
  }
  if (edit?.checked != null) {
    const lists = pool.filter((p) => p.kind === 'list');
    if (lists.length === 1) return { place: lists[0], reason: 'preferred list item match' };
  }
  if (edit?.list != null) {
    const exacts = pool.filter((p) => p.exact);
    if (exacts.length === 1) return { place: exacts[0], reason: 'preferred standalone paragraph match' };
  }
  return null;
}

// Pre-validate 1..N gdocs_format edits against the HTML export before mutating the document.
export function planFormatEdits(html, edits) {
  const items = [], issues = [];
  for (let i = 0; i < edits.length; i++) {
    const e = edits[i];
    const text = String(e?.text || '');
    const recordErr = (err, extra = {}) => {
      const it = { index: i, text, ok: false, err, ...extra };
      items.push(it);
      issues.push(it);
    };
    if (!text.trim()) { recordErr('needs non-empty text'); continue; }
    if (!hasFormatAttr(e)) { recordErr('needs at least one format attribute'); continue; }
    const where = e.in != null && String(e.in).trim() !== '' ? normWhere(e.in) : null;
    if (where && !MATCH_KINDS.includes(where)) {
      recordErr(`invalid in "${e.in}" (use ${MATCH_KINDS.join(', ')})`);
      continue;
    }
    const detailed = matchPlacesDetailed(html, text);
    const hasEdgeHits = !!(detailed && (detailed.headerHits || detailed.footerHits || detailed.footnoteHits));
    const places = detailed ? detailed.places : null;
    if (!places) {
      items.push({ index: i, text, ok: true, status: 'UNCHECKED (will resolve in find bar)' });
      continue;
    }
    if (!places.length && !hasEdgeHits) {
      recordErr('not found in the saved document', { missing: true });
      continue;
    }
    if (!places.length && hasEdgeHits) {
      items.push({ index: i, text, ok: true, status: 'UNCHECKED (only matches header/footer/footnote; will resolve in find bar)' });
      continue;
    }
    const named = e.occurrence != null && e.occurrence !== '';
    const last = /^(last|-1)$/i.test(String(e.occurrence ?? '').trim());
    const paraOps = [e.style && `style="${e.style}"`, e.list && `list="${e.list}"`].filter(Boolean);
    const checkPara = (chosen, auto) => {
      if (paraOps.length && !e.confirm_paragraph && chosen && !chosen.exact) {
        const others = places.filter((p) => p.n !== chosen.n);
        recordErr(`refused paragraph-level ${paraOps.join(', ')}: "${clip(text, 34)}" is only part of ${chosen.label} (“${clip(chosen.fullText || chosen.ctx, 100)}”), which would restyle the whole paragraph.${others.length ? ` Other matches: ${placeList(others)}.` : ''} Target the full paragraph/heading text, pass in:"heading", or pass confirm_paragraph:true`);
        return;
      }
      if (hasEdgeHits && detailed.headerHits > 0) {
        // Header match order depends on Docs' find bar: keep in/auto info without hardcoding occurrence.
        items.push({ index: i, text, ok: true, place: chosen, total: places.length, edgeHits: true, ...(auto ? { auto } : {}), status: `READY (also in header; will verify against find bar)` });
      } else {
        items.push({ index: i, text, ok: true, place: chosen, total: places.length, ...(auto ? { auto } : {}) });
      }
    };
    if (where) {
      const of = places.filter((p) => p.kind === where);
      const n = last ? of.length : Math.max(1, +e.occurrence || 1);
      if (!of.length || n > of.length) {
        recordErr(`${of.length ? `only ${of.length} match${of.length === 1 ? '' : 'es'}` : 'no match'} in a ${where} paragraph; matches: ${placeList(places)}`);
      } else if (of.length > 1 && !named) {
        const exacts = of.filter((p) => p.exact);
        if (exacts.length === 1) checkPara(exacts[0], `preferred exact ${where} match`);
        else recordErr(`matches ${of.length} ${where} paragraphs (${placeList(of)}) — specify occurrence (1–${of.length})`);
      } else {
        checkPara(of[n - 1], null);
      }
    } else if (places.length > 1 && !named) {
      const auto = autoDisambiguate(places, e);
      if (auto) {
        checkPara(auto.place, auto.reason);
      } else {
        const kinds = [...new Set(places.map((p) => p.kind))].join('", "');
        recordErr(`matches in ${places.length} places (${placeList(places)}) — specify occurrence (1–${places.length}) or in ("${kinds}")`);
      }
    } else {
      const n = last ? places.length : Math.max(1, +e.occurrence || 1);
      if (n > places.length) {
        recordErr(`only ${places.length} match${places.length === 1 ? '' : 'es'} (requested occurrence ${n}): ${placeList(places)}`);
      } else {
        checkPara(places[n - 1], null);
      }
    }
  }
  return { ok: issues.length === 0, items, issues };
}

// Convert Docs HTML export to clean plain text when /export?format=txt fails (e.g. Load failed).
export function htmlToPlainText(html, fallbackStrip = null) {
  if (typeof DOMParser === 'undefined') {
    if (fallbackStrip) return fallbackStrip(html);
    return String(html || '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const out = [];
  for (const el of doc.body.children) {
    const t = el.tagName;
    if (t === 'P' || /^H[1-6]$/.test(t)) {
      const s = textOf(el);
      if (s) out.push(s);
    } else if (t === 'UL' || t === 'OL') {
      for (const li of el.children) if (li.tagName === 'LI') { const s = textOf(li); if (s) out.push(s); }
    } else if (t === 'TABLE') {
      for (const tr of [...el.querySelectorAll('tr')].filter((r) => r.closest('table') === el)) {
        const row = [...tr.children].map((td) => textOf(td)).join('\t');
        if (row.trim()) out.push(row);
      }
    }
  }
  return out.join('\n\n');
}

// ── Pages (gdocs_read format "pages", from Docs' PDF export) ──
// Headings (Title, Subtitle, Heading 1–6) and contents entries in document order, from the HTML export.
export function docOutline(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const heads = [], contents = [];
  for (const el of doc.body.children) {
    if (!(el.tagName === 'P' || /^H[1-6]$/.test(el.tagName))) continue;
    const t = norm(textOf(el));
    if (!t) continue;
    const kind = kindOf(el);
    if (kind === 'Contents entry') {
      const raw = el.textContent || '';
      const m = raw.match(/(?:\t|[  ]{2,})(\d+)\s*$/);
      contents.push({ text: norm(m ? raw.slice(0, m.index) : raw), page: m ? +m[1] : 0, id: (el.querySelector('a[href^="#h."]')?.getAttribute('href') || '').slice(1) });
    } else if (kind !== 'Normal') heads.push({ kind, text: t, id: el.id || '' });
  }
  return { heads, contents };
}
// pages: [{ text, state, images }] (pdftext page objects, page 1 first). Says which page each
// heading is on, whether the contents' page numbers are right, what repeats as header/footer,
// and whether each page shows its number. page: one page's full text instead.
export function pageReport(pages, { heads = [], contents = [] } = {}, { page = 0, total = pages.length, max = 8000 } = {}) {
  const n = pages.length;
  const key = (s) => norm(s).toLowerCase();
  const rawLines = pages.map((p) => String(p.text || '').split('\n').map(norm).filter(Boolean));
  const lines = rawLines.map((ls) => ls.map(key));
  // Header/footer: the same line near the top or bottom of most pages (a page number stripped).
  // Only the page's own number is stripped: "Section Three 2" on the contents page is not "Section Three".
  const bare = (l, i) => l.replace(new RegExp(`^(?:page )?${i + 1}(?: of \\d+)?\\s+|\\s+(?:page )?${i + 1}(?: of \\d+)?$`, 'i'), '').trim();
  const count = new Map();
  const display = new Map();
  const edges = (ls) => ({ top: ls.slice(0, Math.min(3, Math.ceil(ls.length / 2))), bottom: ls.slice(-Math.min(3, Math.floor(ls.length / 2))) });
  if (n >= 2) {
    rawLines.forEach((rls, i) => {
      const { top, bottom } = edges(rls);
      for (const [side, part] of [['top', top], ['bottom', bottom]]) {
        const seen = new Set();
        for (const raw of part) {
          const disp = bare(raw, i);
          const k = key(disp);
          if (!k || /^\d+$/.test(k) || seen.has(k)) continue;
          seen.add(k);
          if (!display.has(k)) display.set(k, disp);
          count.set(`${side}\n${k}`, (count.get(`${side}\n${k}`) || 0) + 1);
        }
      }
    });
  }
  const need = Math.max(2, Math.ceil(n * 0.6));
  // A heading's own text near the top of every page (the contents on page 1, the heading on
  // page 2) is not a header unless some page has it twice (a header that repeats the Title).
  const named = new Set([...heads, ...contents].map((h) => key(h.text)));
  const twice = (t) => lines.some((ls) => ls.filter((l) => l === t).length > 1);
  const running = { top: new Set(), bottom: new Set() };
  for (const [k, c] of count) { const [side, t] = k.split('\n'); if (c >= need && (!named.has(t) || twice(t))) running[side].add(t); }
  // Page numbers: a line at the top or bottom that is, starts or ends with the page's number.
  const numAt = (ls, i) => {
    const num = String(i + 1), re = new RegExp(`^(?:page )?${num}(?: of \\d+)?$|^(?:page )?${num}(?: of \\d+)?\\s|\\s(?:page )?${num}(?: of \\d+)?$`);
    const { top, bottom } = edges(ls);
    return bottom.some((l) => re.test(l)) ? 'footer' : top.some((l) => re.test(l)) ? 'header' : '';
  };
  // Body lines: the page without its header, footer and page-number lines.
  const body = lines.map((ls, i) => {
    const out = ls.slice();
    const drop = (idx) => { out[idx] = null; };
    const used = { top: new Set(), bottom: new Set() };
    for (let k = 0; k < Math.min(3, out.length); k++) { const b = bare(out[k], i); if ((running.top.has(b) && !used.top.has(b)) || out[k] === String(i + 1)) { used.top.add(b); drop(k); } }
    for (let k = out.length - 1; k >= Math.max(0, out.length - 3); k--) { if (out[k] == null) continue; const b = bare(out[k], i); if ((running.bottom.has(b) && !used.bottom.has(b)) || out[k] === String(i + 1) || new RegExp(`^(?:page )?${i + 1} of \\d+$`).test(out[k])) { used.bottom.add(b); drop(k); } }
    return out.filter((l) => l != null);
  });
  // Each heading on the first page at or after the previous heading's where a line (or up to
  // three lines run together, for a heading that wraps) is exactly its text. A contents
  // entry without a page number is the same line, so then the second such line is the heading.
  const found = [];
  let from = 0;
  for (const h of heads) {
    const k = key(h.text);
    const tocCopy = contents.some((c) => !c.page && key(c.text) === k);
    const hits = [];
    for (let p = 0; p < n && hits.length < 2; p++) {
      const ls = lines[p];
      for (let i = 0; i < ls.length && hits.length < 2; i++) {
        let s = '';
        for (let j = i; j < Math.min(ls.length, i + 3); j++) {
          s = j > i ? `${s} ${ls[j]}` : ls[j];
          if (s === k) { hits.push({ p, first: body[p][0] === ls[i] }); break; }
          if (s.length >= k.length) break;
        }
      }
    }
    const later = hits.filter((x) => x.p >= from);
    const pick = (tocCopy && later.length > 1 ? later[1] : later[0]) || (tocCopy && hits.length > 1 ? hits[1] : hits[0]);
    found.push(pick ? { ...h, page: pick.p + 1, first: pick.first } : { ...h, page: 0 });
    if (pick && pick.p >= from) from = pick.p;
  }
  const quote = (s, k = 50) => `“${clip(s, k)}”`;
  if (page) {
    const p = pages[page - 1];
    if (!p) throw new Error(`The document has ${total} page${total === 1 ? '' : 's'}; there is no page ${page}.`);
    const on = found.filter((h) => h.page === page).map((h) => `${h.kind} ${quote(h.text)}`);
    const text = String(p.text || '').trim();
    return `Page ${page} of ${total} (Docs' PDF export, as printed)${on.length ? `. Headings: ${on.join(', ')}` : ''}${p.images ? `. ${p.images} image${p.images === 1 ? '' : 's'}` : ''}:\n\n${text ? clip(text, max) : p.state && p.state !== 'text' ? `(no text: ${p.state})` : '(blank page)'}`;
  }
  const out = [`Pages: ${total} (Docs' PDF export, as printed)${total > n ? `; the first ${n} read` : ''}.`];
  const side = (s) => [...running[s]].map((t) => quote(display.get(t) || t, 60)).join(', ');
  const ends = [];
  if (running.top.size) ends.push(`Header on every page: ${side('top')}.`);
  if (running.bottom.size) ends.push(`Footer on every page: ${side('bottom')}.`);
  const nums = lines.map((ls, i) => numAt(ls, i));
  if (n >= 1) {
    const where = [...new Set(nums.filter(Boolean))];
    const missing = nums.map((w, i) => (w ? 0 : i + 1)).filter(Boolean);
    if (!missing.length) ends.push(`Page numbers: on every page (${where.join(' and ')}).`);
    else if (missing.length < n) ends.push(`Page numbers: on pages ${nums.map((w, i) => (w ? i + 1 : 0)).filter(Boolean).join(', ')} (${where.join(' and ')}); none on ${missing.join(', ')}.`);
    else ends.push('Page numbers: none found at the top or bottom of the pages.');
  }
  if (ends.length) out.push(ends.join(' '));
  // Where the contents are: the page with most "entry … N" lines.
  let tocPage = 0;
  if (contents.length) {
    let best = 0;
    lines.forEach((ls, i) => {
      const hit = contents.filter((c) => ls.some((l) => l.startsWith(key(c.text)) && /^[\s.·…]*\d*$/.test(l.slice(key(c.text).length)))).length;
      if (hit > best) { best = hit; tocPage = i + 1; }
    });
  }
  for (let i = 0; i < n; i++) {
    const p = pages[i];
    const parts = found.filter((h) => h.page === i + 1).map((h) => `${h.kind} ${quote(h.text, 40)}${h.first ? ' (first line)' : ''}`);
    if (tocPage === i + 1) parts.push(`the contents (${contents.length} entr${contents.length === 1 ? 'y' : 'ies'})`);
    const words = body[i].join(' ').split(/\s+/).filter(Boolean).length;
    const facts = [`${words} words`];
    if (p.images) facts.push(`${p.images} image${p.images === 1 ? '' : 's'}`);
    if (p.state && p.state !== 'text' && p.state !== 'blank') facts.push(`no text layer (${p.state})`);
    const raw = String(p.text || '').split('\n').map(norm).filter(Boolean);
    const firstBody = raw.find((l) => key(l) === body[i][0]) || '';
    out.push(`Page ${i + 1}: ${parts.length ? parts.join(', ') + '; ' : ''}${facts.join(', ')}.${firstBody ? ` Starts ${quote(firstBody, 60)}.` : words ? '' : ' Empty apart from header/footer.'}`);
  }
  const checked = contents.filter((c) => c.page);
  if (checked.length) {
    const wrong = [];
    for (const c of checked) {
      const h = found.find((x) => x.id && x.id === c.id) || found.find((x) => key(x.text) === key(c.text));
      if (h?.page && h.page !== c.page) wrong.push(`${quote(c.text, 40)} says ${c.page}, is on ${h.page}`);
    }
    out.push(wrong.length
      ? `Contents page numbers WRONG: ${wrong.join('; ')}. Put the cursor in the contents and click "Update table of contents".`
      : `Contents page numbers: all ${checked.length} match the pages.`);
  } else if (contents.length) out.push('The contents have no page numbers.');
  const tocKeys = contents.map((c) => c.id || key(c.text));
  if (contents.length > 1 && new Set(tocKeys).size < contents.length) {
    out.push(`Warning: duplicate table-of-contents entries detected (${contents.length} entries for ${new Set(tocKeys).size} unique headings — possible second table of contents).`);
  }
  const lost = found.filter((h) => !h.page);
  if (lost.length) out.push(`Not found in the PDF text: ${lost.map((h) => `${h.kind} ${quote(h.text, 40)}`).join(', ')}.`);
  out.push('page: N gives one page\'s full text.');
  return out.join('\n');
}

// Per cell of table t (1-based, top-level tables in order): { text, bold, italic, underline, bg },
// where bold/italic/underline mean all of the cell's text. null when there is no such table.
export function cellLooks(html, t) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const css = new Map();
  for (const s of doc.querySelectorAll('style')) {
    for (const m of s.textContent.matchAll(/([^{}]+)\{([^}]*)\}/g)) for (const sel of m[1].split(',')) css.set(sel.trim(), (css.get(sel.trim()) || '') + ';' + m[2]);
  }
  const prop = (el, p) => {
    const st = [...el.classList].map((c) => css.get('.' + c) || '').join(';') + ';' + (el.getAttribute('style') || '');
    const all = [...st.matchAll(new RegExp(`(?:^|;)\\s*${p}\\s*:\\s*([^;]+)`, 'g'))];
    return all.length ? all[all.length - 1][1].trim().toLowerCase() : '';
  };
  const table = [...doc.body.querySelectorAll('table')].filter((x) => !x.parentElement?.closest('table'))[t - 1];
  if (!table) return null;
  return [...table.querySelectorAll('tr')].filter((tr) => tr.closest('table') === table).map((tr) => [...tr.children].map((td) => {
    const spans = [...td.querySelectorAll('span')].filter((sp) => !sp.querySelector('span') && textOf(sp));
    const all = (f) => spans.length > 0 && spans.every(f);
    const bg = prop(td, 'background-color');
    return {
      text: spans.length > 0,
      bold: all((sp) => { const w = prop(sp, 'font-weight'); return w === 'bold' || +w >= 600; }),
      italic: all((sp) => prop(sp, 'font-style') === 'italic'),
      underline: all((sp) => /underline/.test(prop(sp, 'text-decoration'))),
      bg: bg && !/^(transparent|inherit|initial|#ffffff|#fff|white)$/.test(bg) ? bg : '',
    };
  }));
}
// Which way a merge went wrong, from the cell grids (docBlocks tables) before and after.
export function mergeCheck(before, after, row, col, r2, c2) {
  const cells = (g) => (g || []).reduce((n, r) => n + r.length, 0);
  const wantCols = c2 - col + 1, wantRows = r2 - row + 1;
  const area = wantRows * wantCols;
  if (!after) return 'the table is gone';
  const beforeCount = cells(before), afterCount = cells(after);
  if (afterCount === beforeCount) return 'the table is unchanged';
  const afterRow = after?.[row - 1] || [];
  const got = afterRow.find((c) => c.vcol === col) || (afterRow.every((c) => c.vcol == null) ? afterRow[col - 1] : null);
  const dimOk = got && got.span === area
    && (got.colspan == null || got.colspan === wantCols)
    && (got.rowspan == null || got.rowspan === wantRows);
  if (dimOk && afterCount === beforeCount - (area - 1)) return '';
  if (!got) {
    const mergedCount = beforeCount - afterCount + 1;
    const rowDesc = afterRow.length
      ? `row ${row} now has ${afterRow.length} cell${afterRow.length === 1 ? '' : 's'} (${afterRow.map((c, idx) => `c${c.vcol ?? idx + 1} spans ${c.span}`).join(', ')})`
      : `row ${row} is missing`;
    return `r${row}c${col} was absorbed into another cell — ${rowDesc}, and the table went from ${beforeCount} to ${afterCount} cells (merged ${mergedCount} cells instead of ${area})`;
  }
  return `the cell at r${row}c${col} now spans ${got.span} cell${got.span === 1 ? '' : 's'} (wanted ${area}) and the table went from ${beforeCount} to ${afterCount} cells`;
}

// How to put the caret in a cell: find its own text (select it, so typing
// replaces it), or find a neighbour cell's text in the same table and Tab over.
// Returns { find, occurrence, tabs, select } or throws (nothing changed yet).
// anywhere: only to be in the cell (a merge, an unmerge), so one with several paragraphs will do.
export function cellRoute({ blocks, tables }, table, row, col, { anywhere = false } = {}) {
  const grid = tables[table - 1];
  if (!grid) throw new Error(`There is no table ${table} (the document has ${tables.length}). gdocs_read lists them.`);
  const rowCells = grid[row - 1];
  const vIdx = rowCells ? rowCells.findIndex((x) => x.vcol === col) : -1;
  const colIdx = vIdx >= 0 ? vIdx : (rowCells && rowCells.every((x) => x.vcol == null) ? col - 1 : -1);
  const cell = colIdx >= 0 ? rowCells?.[colIdx] : null;
  if (!cell) throw new Error(`Table ${table} has no cell r${row} c${col} (it is ${grid.length}×${Math.max(0, ...grid.map((r) => r.length))}).`);
  if (cell.nested) throw new Error(`Cell r${row} c${col} of table ${table} holds a table; edit it with gdocs_select and type.`);
  const at = (r, c) => blocks.findIndex((b) => b.table === table && b.r === r && b.c === c);
  const usable = (c) => c.paras.length === 1 && c.paras[0].length >= 1 && c.paras[0].length <= 120;
  if (usable(cell)) {
    const i = at(row - 1, colIdx);
    return { find: cell.paras[0], occurrence: occurrenceOf(blocks, cell.paras[0], i), tabs: 0, select: true };
  }
  if (!anywhere && cell.paras.some(Boolean)) throw new Error(`Cell r${row} c${col} of table ${table} has ${cell.paras.length} paragraphs or long text; replace its text with gdocs_write replace instead.`);
  // An empty cell: Tab from the nearest cell with findable text, in reading order. Tab goes over
  // the cells a merge covers, which the grid doesn't list either.
  const flat = grid.flatMap((r, ri) => r.map((c, ci) => ({ c, ri, ci })));
  const target = flat.findIndex((x) => x.ri === row - 1 && x.ci === colIdx);
  let best = null;
  flat.forEach((x, k) => { if (usable(x.c) && (!best || Math.abs(k - target) < Math.abs(best.k - target) || (Math.abs(k - target) === Math.abs(best.k - target) && k < best.k))) best = { ...x, k }; });
  if (!best) throw new Error(`Table ${table} has no cell with text to find it by. Click into cell r${row} c${col}, then type.`);
  const i = at(best.ri, best.ci);
  return { find: best.c.paras[0], occurrence: occurrenceOf(blocks, best.c.paras[0], i), tabs: target - best.k, select: false };
}
// A replacement narrowed to the words that change: [{ replace, text }] pieces,
// each found once in docText, or null to replace the whole passage. Retyping a
// whole sentence loses the formatting inside it: in one run a suggested rewrite
// of a sentence holding a Roboto Mono phrase came out all monospace, and the
// rewritten text could no longer be found to fix it (90 s of the run). The
// unchanged words stay as they are, and a suggestion shows only the real edits.
export function narrowEdit(oldText, newText, docText) {
  const O = String(oldText ?? ''), N = String(newText ?? '');
  if (!O.trim() || O === N || /\n/.test(O + N) || /\s$/.test(O) || /\s$/.test(N)) return null;
  // Docs' find ignores case, so uniqueness is judged the same way.
  const doc = String(docText ?? '').replace(/\u00a0/g, ' ').replace(/\r/g, '').toLowerCase();
  const count = (q) => { q = q.toLowerCase(); let n = 0; for (let i = doc.indexOf(q); i >= 0; i = doc.indexOf(q, i + 1)) n++; return n; };
  if (count(O) !== 1) return null;
  // Words with the space before them, so joining them gives the text back.
  const a = O.match(/\s*\S+/g) || [], b = N.match(/\s*\S+/g) || [];
  if (a.length > 300 || b.length > 300) return null;
  // Longest common subsequence of words.
  const L = Array.from({ length: a.length + 1 }, () => new Int16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const same = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { same.push([i, j]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  same.push([a.length, b.length]);
  const regions = [];
  let pi = 0, pj = 0;
  for (const [i, j] of same) {
    if (i > pi || j > pj) regions.push({ i0: pi, i1: i, j0: pj, j1: j });
    pi = i + 1; pj = j + 1;
  }
  if (!regions.length || regions.length > 6) return null;
  const changed = regions.reduce((n, r) => n + a.slice(r.i0, r.i1).join('').length, 0);
  if (changed > O.length * 0.8) return null;
  const pieces = [];
  for (let k = 0; k < regions.length; k++) {
    let { i0, i1, j0, j1 } = regions[k];
    const lo = k ? regions[k - 1].i1 : 0, hi = k + 1 < regions.length ? regions[k + 1].i0 : a.length;
    const make = () => {
      let o = a.slice(i0, i1).join(''), n = b.slice(j0, j1).join('');
      // A shared leading space stays put; a piece never starts with one.
      const ws = /^\s*/.exec(o)[0];
      if (ws && n.startsWith(ws)) { o = o.slice(ws.length); n = n.slice(ws.length); }
      return { o, n };
    };
    let p = make();
    // An insertion has nothing to find: take a word on one side along. So does a piece found elsewhere too.
    for (let grow = 0; !p.o.trim() || count(p.o) !== 1; grow++) {
      if (grow % 2 === 0 && i0 > lo) { i0--; j0--; } else if (i1 < hi) { i1++; j1++; } else if (i0 > lo) { i0--; j0--; } else return null;
      p = make();
    }
    pieces.push({ replace: p.o, text: p.n });
  }
  // Each piece is found after the ones before it are in: no earlier new text may hold it.
  for (let k = 1; k < pieces.length; k++) if (pieces.slice(0, k).some((q) => q.text.includes(pieces[k].replace))) return null;
  return pieces;
}

// From a found (selected) text to its start. ArrowLeft alone does that in a paragraph, but at the
// start of a table cell it goes on into the cell before: from the end back by the text's length
// is right in both. Long texts aren't cells' (and take a second), so those keep the one press.
export function toStart(text) {
  const s = String(text ?? '').trim();
  const n = typeof Intl !== 'undefined' && Intl.Segmenter ? [...new Intl.Segmenter().segment(s)].length : [...s].length;
  return n && n <= 120 ? `ArrowRight ArrowLeft${n > 1 ? `*${n}` : ''}` : 'ArrowLeft';
}

const TABLE_COMMANDS = {
  insert_row_above: 'Insert row above', insert_row_below: 'Insert row below',
  insert_column_left: 'Insert column left', insert_column_right: 'Insert column right',
  delete_row: 'Delete row', delete_column: 'Delete column', delete_table: 'Delete table',
};

let lastEdit = 0;
let editVer = 0, savedVer = 0;
// Revision-scoped export cache keyed per agent instance (WeakMap so test harnesses stay
// isolated). Cleared on every Docs edit (markEdited), whenever a core tool that could have
// changed the document bumps agent.editSeq, when Docs is actively saving, or after
// EXPORT_CACHE_TTL_MS. Past that an export is still good, for up to EXPORT_SAME_MS, while
// Docs hasn't begun a save since it was made (pageState's saves). Edits made by someone
// else in the document don't show as a save here, hence the limit.
const EXPORT_CACHE_TTL_MS = 30_000;
const EXPORT_SAME_MS = 3 * 60_000;
const exportCaches = new WeakMap();
const savesOf = async (api, id) => (await api.page(id, pageState).catch(() => null))?.saves ?? null;
async function cachedExport(api, id, key) {
  const hit = getExportCache(api)?.get(key);
  if (!hit || hit.editSeq !== (api?.agent?.editSeq || 0)) return null;
  const age = Date.now() - hit.at;
  if (age < EXPORT_CACHE_TTL_MS) return hit;
  return age < EXPORT_SAME_MS && hit.saves != null && hit.saves === await savesOf(api, id) ? hit : null;
}
const tabDocUrl = new Map();
// The document tab exports are cut to, per browser tab ('' = the whole document).
// The open tab comes from the URL (?tab=t.abc). The first tab (t.0) and a URL
// without one export as before this existed: the whole document. "&tab=" on the
// export URL is not documented by Google; when it fails, exportDoc falls back to
// the whole document and says so (wholeDoc).
const exportTab = new Map();
export const urlTabOf = (url) => /[?&#]tab=(t\.[\w-]+)/.exec(String(url || ''))?.[1] || '';
export const tabParam = (t) => (t && t !== 't.0' ? t : '');
const wholeDocUsed = new Set(); // browser tabs whose last read fell back to the whole document
// gdocs_read's tab: the open one, or one the model names by id ("t.abc") or title.
async function readTabSetup(api, id, a, url) {
  wholeDocUsed.delete(id);
  const open = urlTabOf(url);
  const t = (await api.page(id, pageDocTabs).catch(() => null)) || { tabs: [] };
  t.tabs = Array.isArray(t.tabs) ? t.tabs : [];
  if (a.tab == null || String(a.tab).trim() === '') return { id: tabParam(open), open, tabs: t.tabs, named: false };
  const want = String(a.tab).trim();
  const hit = /^t\.[\w-]+$/.test(want) ? { id: want, title: t.tabs.find((x) => x.id === want)?.title || null }
    : t.tabs.find((x) => x.title.toLowerCase() === want.toLowerCase()) || t.tabs.find((x) => x.title.toLowerCase().includes(want.toLowerCase()));
  if (!hit) {
    const names = t.tabs.map((x) => `"${x.title}"${x.id ? ` (${x.id})` : ''}`).join(', ');
    throw new Error(names ? `No document tab "${want}". Tabs: ${names}.` : `Could not find a document tab "${want}": the page did not list the tabs. Give the tab's id (the ?tab=t.… part of its URL) or open the tab and read again.`);
  }
  if (!hit.id) throw new Error(`Tab "${hit.title}" is listed, but the page doesn't show its id. Open it (click it in the tab list) and read again, or give its id (the ?tab=t.… part of its URL).`);
  // Named explicitly: cut to it, the first tab (t.0) included.
  exportTab.set(id, hit.id);
  return { id: hit.id, title: hit.title, open, tabs: t.tabs, named: true };
}
function withTabNote(res, ctx, id) {
  if (!res || !ctx) return res;
  const lines = [];
  const shown = ctx.named ? ctx.id : ctx.open;
  if (ctx.tabs?.length > 1) lines.push(`Document tabs: ${ctx.tabs.map((x) => `${(x.id ? x.id === shown : x.active) ? '*' : ''}${x.title}${x.id ? ` (${x.id})` : ''}`).join(', ')}`);
  if (wholeDocUsed.has(id)) lines.push(`Note: tab ${ctx.id} could not be exported alone, so this is the whole document (every tab).`);
  else if (ctx.id) lines.push(`Reading tab ${ctx.title ? `"${ctx.title}" ` : ''}(${ctx.id}).`);
  return lines.length ? { ...res, text: `${lines.join('\n')}\n${res.text}` } : res;
}
function getExportCache(api) {
  if (!api?.agent) return null;
  let c = exportCaches.get(api.agent);
  if (!c) { c = new Map(); exportCaches.set(api.agent, c); }
  return c;
}
function invalidateExportCache(api) {
  if (api?.agent) exportCaches.delete(api.agent);
}
function markEdited(api) {
  lastEdit = Date.now();
  editVer++;
  invalidateExportCache(api);
}
// Comments this panel posted: { tab, comment, text, occurrence }. A later reply or
// resolve that names the thread by its words finds the passage here when no text is
// given (cards are drawn only near the visible page; one run lost a round to that).
const postedComments = [];
const anchorOf = (tab, thread) => {
  const want = String(thread || '').toLowerCase().replace(/\s+/g, ' ').trim();
  return want ? postedComments.findLast((c) => c.tab === tab && c.comment.toLowerCase().replace(/\s+/g, ' ').includes(want)) : null;
};
// The passage a comment is on, from the HTML export (which holds every thread, drawn on
// screen or not): the last words before its marker, to find with. '' when it isn't there.
export function commentAnchor(html, thread) {
  if (typeof DOMParser === 'undefined' || !html) return '';
  const words = (t) => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const want = words(thread), doc = new DOMParser().parseFromString(html, 'text/html');
  if (!want) return '';
  for (const box of doc.querySelectorAll('div')) {
    const own = box.querySelector('a[id^="cmnt"]:not([id^="cmnt_ref"])');
    if (!own || !words(textOf(box)).includes(want)) continue;
    const ref = doc.getElementById((own.getAttribute('href') || '').slice(1));
    const para = ref?.closest('p,h1,h2,h3,h4,h5,h6,li');
    if (!para) continue;
    const r = doc.createRange();
    r.setStart(para, 0); r.setEndBefore(ref.closest('sup') || ref);
    // Markers of other comments in between are not in the document's own text.
    const before = r.cloneContents();
    for (const m of before.querySelectorAll('a[href^="#cmnt"], a[href^="#ftnt"]')) m.remove();
    const text = before.textContent.replace(/\s+/g, ' ').trim();
    return text.length > 80 ? text.slice(-80).replace(/^\S*\s/, '') : text;
  }
  return '';
}
// The comment this tool last typed into a draft, per tab: a draft that is still open is
// posted for a reply only when it is that one, never one the user is writing.
const typedDrafts = new Map();
// Click the open draft's Post button, or post from the keyboard. True once it has closed.
// Mentioning someone who can't open the document brings up "Someone needs access" (a frame from
// Drive) before the comment posts. Sharing the file with them is for the user to decide, so the
// comment goes in without it.
async function commentWithoutAccess(api, id) {
  const view = async () => (await api.exec('read_page', { mode: 'interactive', viewport_only: true, max_chars: 20000, tab_id: id }).catch(() => null))?.text || '';
  const ref = (text, what) => new RegExp(`^\\s*\\[((?:f\\d+)?e\\d+)\\] ${what}`, 'm').exec(text)?.[1];
  const seen = await view(), without = ref(seen, 'radio "Comment without updating access"');
  if (!without) return false;
  await api.exec('click', { ref: without, tab_id: id });
  await sleep(200);
  const go = ref(await view(), 'button "Comment"(?! disabled)');
  if (!go) return false;
  await api.exec('click', { ref: go, tab_id: id });
  noAccess = true;
  return !!(await until(api, id, pageCommentDraft, (d) => !d?.open, 5000));
}
let noAccess = false; // the last comment mentioned someone who can't open the document
async function postDraft(api, id) {
  noAccess = false;
  const gone = (ms) => until(api, id, pageCommentDraft, (d) => !d?.open, ms);
  const draft = await api.page(id, pageCommentDraft);
  if (draft?.post && !draft.postDisabled) await clickFound(api, id, draft.post);
  else await api.keys(id, `${M}+Enter`);
  if (await gone(1200)) return true;
  if (await commentWithoutAccess(api, id)) return true;
  if (await gone(1300)) return true;
  // Something may cover the button (a picker, a tooltip): post from the keyboard instead.
  if ((await api.page(id, pageFocus)) === 'field') await api.keys(id, `${M}+Enter`);
  if (await gone(1200)) return true;
  const still = await api.page(id, pageCommentDraft);
  if (still?.post && !still.postDisabled) {
    await clickFound(api, id, still.post);
    if (await gone(1500)) return true;
  }
  // By its name, scrolled into view first: in 1.25.0 a click on "Post Comment" by
  // name posted the draft this tool had left open.
  const btn = (await findLabel(api, id, 'Post Comment', ['button'], { wait: 300, exact: true }))
    || (await findLabel(api, id, 'Comment', ['button'], { wait: 200, exact: true }));
  if (!btn) return false;
  await clickFound(api, id, btn);
  return !!(await gone(1500));
}
// Whether the current tool call has sent anything that can change the document
// (set by the api wrapper in exec), so a failure can say what state it left.
let edited = false;
// Settles when the calls asked for so far have finished.
let before = Promise.resolve();
let finding = false;
// The paragraph place (matchPlacesDetailed) the last select landed on, when it was mapped.
let lastPlace = null;
async function until(api, id, func, want, ms = 1500, args = []) {
  const end = now() + ms;
  for (;;) {
    const v = await api.page(id, func, args);
    if (want(v)) return v;
    if (now() > end) return null;
    await sleep(40);
  }
}
const isTransientExportErr = (err) => /HTTP (?:429|5\d\d)|load failed|failed to fetch|networkerror|timeout|abort/i.test(String(err || ''));
// Export the document, reusing a clean cached export when nothing changed and backing off
// on HTTP 429 or transient network/server errors ("Load failed", 5xx).
async function exportDoc(api, id, fmt, tries = 3, { strictTab = false } = {}) {
  const docTab = exportTab.get(id) || '';
  const r = await exportDocAs(api, id, fmt, tries, docTab);
  if (!docTab || typeof r?.body === 'string' || strictTab || r?.err === 'HTTP 429') return r;
  // The one-tab export failed: today's whole-document export, marked as such.
  const whole = await exportDocAs(api, id, fmt, tries, '');
  if (typeof whole?.body !== 'string') return r;
  wholeDocUsed.add(id);
  return { ...whole, wholeDoc: true, tabErr: r?.err || 'no response' };
}
async function exportDocAs(api, id, fmt, tries, docTab) {
  if (editVer > savedVer) await saved(api, id, 25);
  const cacheKey = `${id}|${tabDocUrl.get(id) || ''}|${docTab}|${fmt}`;
  const hit = await cachedExport(api, id, cacheKey);
  if (hit) return hit.res;
  const cache = getExportCache(api);
  const editSeq = api?.agent?.editSeq || 0;
  // Counted before the export is asked for: a save that starts meanwhile must not look older than it.
  const saves = cache ? await savesOf(api, id) : null;
  let r;
  for (let attempt = 0; attempt < tries; attempt++) {
    r = await api.page(id, pageExport, docTab ? [fmt, docTab] : [fmt]);
    if (typeof r?.body === 'string' && !r?.err) {
      if (cache) cache.set(cacheKey, { res: r, at: Date.now(), editSeq, saves });
      return r;
    }
    if (r?.err === 'HTTP 429') {
      if (attempt < tries - 1) { await sleep((attempt + 1) * 1500); continue; }
      return r;
    }
    if (r?.url) {
      // The panel can fetch it too (host permission), e.g. if the export redirects cross-origin.
      try {
        const x = await fetch(r.url, { credentials: 'include' });
        if (x.ok) {
          const res = { body: await x.text() };
          if (cache) cache.set(cacheKey, { res, at: Date.now(), editSeq, saves });
          return res;
        }
      } catch {}
    }
    if (attempt < tries - 1 && isTransientExportErr(r?.err)) {
      await sleep((attempt + 1) * 800);
      continue;
    }
    return r;
  }
  return r;
}
// Recent edits reach Drive: a short beat for "Saving…" to show up, then wait it out.
async function saved(api, id, polls = 40) {
  const targetVer = editVer;
  const wait = 400 - (Date.now() - lastEdit);
  if (wait > 0) await sleep(wait);
  let st = null, sawSaving = false;
  for (let t = 0; t < polls; t++) {
    st = await api.page(id, pageState);
    if (!st?.saving) break;
    sawSaving = true;
    await sleep(120);
  }
  if (!st?.saving) savedVer = Math.max(savedVer, targetVer);
  if (sawSaving) invalidateExportCache(api);
  return st;
}
// Where the find bar's matches for text are (matchPlacesDetailed), from one export try:
// a 429 or a panel without a DOM just means no map, and the caller goes on without it.
async function placesDetailsOf(api, id, text) {
  if (typeof DOMParser === 'undefined') return null;
  try {
    await saved(api, id, 25);
    // Two tries: a 429 right after other exports cost a run "Use occurrence instead of in".
    const r = await exportDoc(api, id, 'html', 2);
    return r?.body ? matchPlacesDetailed(r.body, text) : null;
  } catch { return null; }
}
async function placesOf(api, id, text) {
  const d = await placesDetailsOf(api, id, text);
  if (!d) return null;
  return (d.headerHits || d.footerHits || d.footnoteHits) ? null : d.places;
}
// Docs' PDF export, read page by page (pdftext.js): [{ text, state, images }], and the page count.
const PAGES_MAX = 60;
async function readPdfPages(api, id, { only = 0 } = {}) {
  const cache = getExportCache(api);
  const editSeq = api?.agent?.editSeq || 0;
  let docTab = exportTab.get(id) || '';
  let cacheKey = `${id}|${tabDocUrl.get(id) || ''}|${docTab}|pdf`;
  let bytes = null, r = null, wholeDoc = false;
  const saves = cache ? await savesOf(api, id) : null;
  const hit = await cachedExport(api, id, cacheKey);
  if (hit) bytes = hit.bytes;
  if (!bytes) {
    for (let attempt = 0; attempt < 3; attempt++) {
      r = await api.page(id, pageExportBytes, docTab ? ['pdf', docTab] : ['pdf']);
      if (r?.b64) { bytes = Uint8Array.from(atob(r.b64), (c) => c.charCodeAt(0)); break; }
      if (docTab && r?.err && r.err !== 'HTTP 429' && !isTransientExportErr(r.err)) {
        // The one-tab export failed: the whole document, as before tabs were read.
        docTab = ''; wholeDoc = true; wholeDocUsed.add(id); cacheKey = `${id}|${tabDocUrl.get(id) || ''}||pdf`; attempt = -1;
        continue;
      }
      if (r?.err === 'HTTP 429') {
        if (attempt < 2) { await sleep((attempt + 1) * 1500); continue; }
        break;
      }
      if (r?.url) {
        try { const x = await fetch(r.url, { credentials: 'include' }); if (x.ok) { bytes = new Uint8Array(await x.arrayBuffer()); break; } } catch {}
      }
      if (attempt < 2 && isTransientExportErr(r?.err)) { await sleep((attempt + 1) * 800); continue; }
      break;
    }
    if (!bytes) throw new Error(`Could not export the document as PDF (${r?.err || 'no response'}).`);
    if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') throw new Error('The PDF export did not return a PDF (a sign-in or error page came back). Try again in a moment.');
    if (cache) cache.set(cacheKey, { bytes, at: Date.now(), editSeq, saves });
  }
  const pdf = await openPdf(bytes);
  if (only && only > pdf.pageCount) throw new Error(`The document has ${pdf.pageCount} page${pdf.pageCount === 1 ? '' : 's'}; there is no page ${only}.`);
  const pages = [];
  for (let i = 0; i < Math.min(pdf.pageCount, Math.max(PAGES_MAX, only)); i++) pages.push(await pdf.page(i));
  return { pages, total: pdf.pageCount, wholeDoc };
}
// Which way the page lies, from the export's page width ('' when unknown). Every
// common paper size but Tabloid/A3 is under 10in wide upright and over it on its side.
export function orientationOf(summary) {
  const m = /^Page: ([\d.]+)in wide/m.exec(String(summary || ''));
  return m ? (+m[1] < 10 ? 'portrait' : 'landscape') : '';
}
async function exportOrientation(api, id) {
  try { return orientationOf((await readDoc(api, id, { checks: false })).text); } catch { return ''; }
}
const clipTo = (t, n) => (t.length > n ? t.slice(0, n) + `\n… (${t.length - n} more chars)` : t);
// The mobile view's body as text: headings marked, list items bulleted, table rows " | ".
export function viewText(html) {
  if (typeof DOMParser === 'undefined') return String(html || '').replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, '').replace(/<\/(?:p|h[1-6]|li|tr|div)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n[\s]*/g, '\n').trim();
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const out = [];
  const walk = (el) => {
    for (const n of el.children) {
      const t = n.tagName;
      if (/^(SCRIPT|STYLE|NOSCRIPT|NAV|HEADER|FOOTER|BUTTON)$/.test(t)) continue;
      if (/^H[1-6]$/.test(t)) { const x = textOf(n); if (x) out.push(`${'#'.repeat(+t[1])} ${x}`); }
      else if (t === 'P') { const x = textOf(n); if (x) out.push(x); }
      else if (t === 'UL' || t === 'OL') { for (const li of n.querySelectorAll('li')) { const x = textOf(li); if (x) out.push(`• ${x}`); } }
      else if (t === 'TABLE') {
        for (const tr of n.querySelectorAll('tr')) { const row = [...tr.children].map((td) => textOf(td)).join(' | '); if (row.replace(/[\s|]/g, '')) out.push(row); }
      } else walk(n);
    }
  };
  walk(doc.body);
  return out.join('\n');
}
// When the export is refused (a viewer of a file with downloads turned off), read
// what the page offers instead: the mobile view, else the text drawn on screen.
// It is labelled partial and is never used to confirm an edit or a claim.
async function partialRead(api, id, why) {
  const docTab = exportTab.get(id) || '';
  const head = `PARTIAL READ: the document's export failed (${why || 'no response'}); downloading may be turned off for this file.`;
  const cant = 'Not in it: fonts, sizes, colours, comments, suggestions, header/footer, page setup and page breaks. It cannot confirm an edit.';
  let r = await api.page(id, pageMobileView, docTab ? [docTab] : []).catch(() => null);
  let whole = false;
  if (!r?.body && docTab) { r = await api.page(id, pageMobileView, []).catch(() => null); whole = !!r?.body; }
  const t = r?.body ? viewText(r.body) : '';
  if (t.trim()) return `${head}\nSource: Docs' mobile view${whole ? ' of the whole document (every tab)' : ''}: text, headings, lists and tables. ${cant}\n\n${t}`;
  const sc = await api.page(id, pageScreenText).catch(() => null);
  if (sc?.text?.trim()) return `${head}\nSource: the text on screen, without formatting; only the pages loaded so far (${sc.pages || '?'}), so later parts may be missing. ${cant}\n\n${sc.text}`;
  return null;
}
// Export the doc and summarize it, once recent edits are saved.
// The document as its page carries it (gdocmodel.js), or null: suggestions, resolved comments
// and ticks, which the exports lack. Only for the first tab, the one the page always has.
async function docModel(api, id) {
  if (!/^(?:t\.0)?$/.test(exportTab.get(id) || '')) return null;
  const r = await api.page(id, pageDocModel).catch(() => null);
  if (!Array.isArray(r?.cmds)) return null;
  try { return readDocModel(r.cmds); } catch { return null; }
}
// Which checklist items are ticked: Map(listKey → true/false), { err } when nothing could say.
async function docChecks(api, id, model) {
  if (model) return { checks: new Map([...model.checks].map(([k, on]) => [listKey(k), on])) };
  // The Markdown export tells checklists from bullets (the HTML one can't).
  const m = await exportDoc(api, id, 'md').catch(() => null);
  return m?.body && !/^\s*</.test(m.body) ? { checks: markdownChecks(m.body) } : { checks: null, err: m?.err || 'unavailable' };
}
async function readDoc(api, id, opts = false) {
  const { full = false, checks: wantChecks = true, max = 16000 } = typeof opts === 'object' && opts ? opts : { full: !!opts };
  const st = await saved(api, id);
  const [r, model] = await Promise.all([exportDoc(api, id, 'html'), docModel(api, id)]);
  if (!r?.body) throw new Error(`Could not export the document (${r?.err || 'no response'}).`);
  let checks = null, mdErr = '';
  if (wantChecks && /<ul[\s>]/i.test(r.body)) ({ checks, err: mdErr = '' } = await docChecks(api, id, model));
  let text = summarize(r.body, { ...st, model }, { full, checks, max });
  if (mdErr) text = text.replace(/\n\n/, `\nNote: Markdown export failed (${mdErr}), so checklists may appear as • bullets below.\n\n`);
  return { text, st };
}
async function focusDoc(api, id) {
  if (!(await api.page(id, pageFocusDoc))) throw new Error('Could not find the Docs editor — is the document fully loaded?');
}
async function fieldOpened(api, id, what) {
  if (await until(api, id, pageFocus, (v) => v === 'field')) return;
  // Usually a dialog left open takes the shortcut: name it, so it gets closed rather than clicked around.
  const dlg = await api.page(id, pageDialogText).catch(() => '');
  throw new Error(dlg
    ? `${what} did not open: a dialog is open ("${clip(dlg, 120)}"). Close it (its Cancel or Close button, or key Escape), then retry.`
    : `${what} did not open — press Escape to close any open popup/menu, or reload the tab (navigate url:"reload") if Docs' UI is wedged.`);
}
// Select what a box holds, to type over it (or erase it). Only once the box has the keyboard:
// with the cursor still in the document (or on a menu: Docs types from there too), the same
// keys select and delete all of it.
async function selectInBox(api, id, what, { erase = false } = {}) {
  const f = await until(api, id, pageFocus, (v) => v === 'field', 800) || await api.page(id, pageFocus);
  if (f !== 'field' && f !== 'frame') {
    throw new Error(`${what} did not take the keyboard, so nothing was typed in it. Press Escape to close any open popup, then retry.`);
  }
  await api.keys(id, `${M}+a${erase ? ' Backspace' : ''}`);
}
// Open the menu search, by its button: the shortcut is only for a toolbar without one, and
// never where it would type into the document.
async function openMenuSearch(api, id) {
  const btn = await api.page(id, pageMenuSearchButton).catch(() => null);
  if (btn) {
    await clickFound(api, id, btn);
    if (await until(api, id, pageFocus, (v) => v === 'field')) return;
  }
  if (!ALT_TYPES) await api.keys(id, 'Alt+/');
  await fieldOpened(api, id, 'The menu search');
}
async function findBarReady(api, id, ms = 1200) {
  const end = now() + ms;
  let lastBar = null;
  for (;;) {
    const f = await api.page(id, pageFocus);
    if (f === 'field') {
      const bar = await api.page(id, pageFindBarState).catch(() => null);
      if (bar == null || bar.visible) return { ok: true, inDialog: !!bar?.inDialog, hiddenBar: false };
      lastBar = bar;
    }
    if (now() > end) {
      const bar = lastBar || await api.page(id, pageFindBarState).catch(() => null);
      return { ok: false, inDialog: false, hiddenBar: !!bar?.hiddenBar };
    }
    await sleep(40);
  }
}
async function closeMenus(api, id) {
  for (let i = 0; i < 3 && (await api.page(id, pageMenuOpen)); i++) { await api.keys(id, 'Escape'); await sleep(60); }
}
// Select a match with Docs' find bar; leaves the selection (or caret) on it.
// opt.where: only matches in that kind of paragraph (MATCH_KINDS); n then counts among those.
// opt.strict: text that matches in several places, with neither n nor where given, is
//   refused with the places listed rather than acted on at its first match.
// opt.map: false skips looking up where the matches are (callers that computed n themselves).
async function select(api, id, text, n, cursor = 'select', opt = {}) {
  finding = true;
  lastPlace = null;
  try { return await selectMatch(api, id, text, n, cursor, opt); } finally { finding = false; }
}
async function selectMatch(api, id, text, n, cursor, { where = null, strict = false, map = true, disambiguate = null, paragraphOp = '', confirmParagraph = false } = {}) {
  const named = n != null && n !== '';
  // "last" (or -1): the last match, once the find bar says how many there are.
  let last = /^(last|-1)$/i.test(String(n ?? '').trim());
  n = last ? 1 : Math.max(1, +n || 1);
  const q = `"${clip(text, 60)}"`;
  let detailed = null, places = null, unmapped = false, autoNote = '', deferredWhere = null;
  const pickFromKind = (list, kind) => {
    const of = list.filter((p) => p.kind === kind);
    if (!of.length || (!last && n > of.length)) {
      throw new Error(`${q} has ${of.length ? `only ${of.length} match${of.length === 1 ? '' : 'es'}` : 'no match'} in a ${kind} paragraph${list.length ? `. It matches: ${placeList(list)}` : ' (it is not in the saved document at all)'}.`);
    }
    if (of.length > 1 && strict && !named) {
      const exacts = of.filter((p) => p.exact);
      if (exacts.length === 1) { autoNote = `preferred exact ${kind} match`; return exacts[0]; }
      throw new Error(`${q} matches ${of.length} ${kind} paragraphs: ${placeList(of)}. Pass occurrence (1–${of.length}) to choose among them.`);
    }
    return last ? of[of.length - 1] : of[n - 1];
  };
  if (where) {
    // Asked for by kind ("the heading"): work out which match that is before touching the find bar.
    where = normWhere(where);
    if (!MATCH_KINDS.includes(where)) throw new Error(`in: ${MATCH_KINDS.join(', ')}`);
    detailed = await placesDetailsOf(api, id, text);
    if (!detailed) {
      unmapped = true;
    } else if (!(detailed.headerHits || detailed.footerHits || detailed.footnoteHits)) {
      places = detailed.places;
      const chosen = pickFromKind(places, where);
      n = chosen.n;
      last = false;
    } else {
      // Text also appears in a header/footer/footnote: validate that a matching body/heading
      // candidate exists before opening the find bar, then reconcile with c.total below.
      const chosen = pickFromKind(detailed.places, where);
      deferredWhere = { chosen, detailed };
      last = false;
    }
  }
  if (api.agent?.gdocsSelectAllTab === id) api.agent.gdocsSelectAllTab = null;
  await closeMenus(api, id);
  await focusDoc(api, id);
  await api.keys(id, `${M}+f`);
  let findOpen = await findBarReady(api, id, 1200);
  if (!findOpen.ok) {
    // A dialog that is still closing takes the shortcut (seen right after Share › Done): once more.
    await focusDoc(api, id);
    await api.keys(id, `${M}+f`);
    findOpen = await findBarReady(api, id, 1000);
  }
  if (!findOpen.ok) {
    // Fallback when Docs' find bar is stuck at visibility:hidden: open Edit › Find and replace via menu.
    try {
      await api.exec('menu', { path: ['Edit', 'Find and replace'], tab_id: id });
      findOpen = await findBarReady(api, id, 1200);
    } catch {
      await closeMenus(api, id).catch(() => {});
    }
  }
  if (!findOpen.ok) {
    const dlg = await api.page(id, pageDialogText).catch(() => '');
    if (dlg) {
      throw new Error(`The find bar did not open: a dialog is open ("${clip(dlg, 120)}"). Close it (its Cancel or Close button, or key Escape), then retry.`);
    }
    if (findOpen.hiddenBar) {
      throw new Error(`The find bar is hidden (visibility: hidden) and did not open via ${M}+f or Edit › Find and replace — reload the tab (navigate url:"reload") to reset Docs' find UI.`);
    }
    throw new Error(`The find bar did not open (tried ${M}+f and Edit › Find and replace) — press Escape to close any open popup, or reload the tab (navigate url:"reload") to reset Docs' UI.`);
  }
  // Empty the box first: otherwise the "1 of 1" read below can be the previous
  // search's count, and the selection stays on the previous match.
  await selectInBox(api, id, 'The find bar', { erase: true });
  await until(api, id, pageFindCount, (c) => !c || c.cur <= 0, 400);
  await api.insertText(id, String(text));
  let c = null;
  for (let t = 0; t < 30; t++) {
    await sleep(50);
    c = await api.page(id, pageFindCount);
    // "0 of 0" can linger from the empty box for a moment, so trust it only after a beat.
    if (c && (c.cur > 0 || (c.total === 0 && t >= 5) || (c.total < 0 && t > 8))) break;
  }
  if (findOpen.inDialog && (!c || c.cur <= 0) && c?.total !== 0) {
    await api.keys(id, 'Enter');
    c = (await until(api, id, pageFindCount, (v) => v && (v.cur > 0 || v.total === 0), 600)) || (await api.page(id, pageFindCount));
  }
  if (c?.total === 0) { await api.keys(id, 'Escape'); throw new Error(`${q} is not in the document.`); }
  const unplaced = `Could not work out where ${q} matches (no export just now, or it also matches in a header or footer). Use occurrence instead of in`;
  if (where && !(c?.total > 0)) {
    // No count to hold the export against: stepping blind from wherever the bar started is a guess.
    await api.keys(id, 'Escape');
    throw new Error(unmapped ? `${unplaced}.` : `Docs' find bar showed no match count for ${q}, so in can't be checked. Use occurrence instead.`);
  }
  let headingShiftCheck = null;
  if (c?.total > 0 && last) n = c.total;
  if (c?.total > 0) {
    if (deferredWhere) {
      const { chosen, detailed: d } = deferredWhere;
      const bodyN = d.places.length;
      const tailN = d.footerHits + d.footnoteHits;
      if (c.total === bodyN || (d.headerHits === 0 && c.total === bodyN + tailN)) {
        places = d.places;
        n = chosen.n;
      } else if (where === 'heading' && d.headerHits > 0 && (c.total === bodyN + d.headerHits || c.total === bodyN + d.headerHits + tailN)) {
        // Header matches can appear before or after body in Docs' find order: test candidate A
        // and verify via the Styles toolbar whether the selection is a heading; retry candidate B if not.
        places = d.places;
        n = chosen.n;
        headingShiftCheck = { candA: chosen.n, candB: chosen.n + d.headerHits, chosen };
      } else {
        unmapped = true;
      }
    }
    if (unmapped) {
      // The model then asked for occurrence 3 of 2 (1.25.0): say how many there are.
      await api.keys(id, 'Escape');
      throw new Error(`${unplaced}: Docs finds it ${c.total} time${c.total === 1 ? '' : 's'}, so occurrence ${c.total === 1 ? '1' : `1–${c.total}`}, counted from the top of the document (a contents entry comes before the heading it lists).`);
    }
    if (where && places && !deferredWhere && c.total !== places.length) {
      await api.keys(id, 'Escape');
      throw new Error(`Docs finds ${q} ${c.total} time${c.total === 1 ? '' : 's'} but the saved document has it ${places.length} (a pending suggestion, or an edit not saved yet). Use occurrence instead of in.`);
    }
    if (n > c.total) {
      await api.keys(id, 'Escape');
      const at = map && c.total > 1 ? await placesOf(api, id, text) : null;
      const list = at && at.length === c.total ? `: ${placeList(at)}` : '';
      throw new Error(`Only ${c.total} match${c.total === 1 ? '' : 'es'} for ${q} (requested occurrence ${n}); occurrence counts from the top, ${c.total === 1 ? '1' : `1–${c.total}`}${list}.`);
    }
    if (map && !places && (c.total > 1 || (paragraphOp && !confirmParagraph))) {
      detailed ||= await placesDetailsOf(api, id, text);
      if (detailed) {
        const bodyN = detailed.places.length;
        const tailN = detailed.footerHits + detailed.footnoteHits;
        if (bodyN === c.total || (detailed.headerHits === 0 && bodyN + tailN === c.total)) {
          places = detailed.places;
        }
      }
    }
    if (c.total > 1 && strict && !named && !where && places) {
      const auto = disambiguate ? disambiguate(places) : null;
      if (auto) {
        n = auto.place.n;
        autoNote = auto.reason;
      } else {
        await api.keys(id, 'Escape');
        throw new Error(`${q} matches in ${c.total} places: ${placeList(places)}. Say which: occurrence (the number), or in ("${[...new Set(places.map((p) => p.kind))].join('", "')}").`);
      }
    }
    // Guard paragraph-level formatting (style/list) against silently restyling a whole paragraph
    // when the matched text is only a substring inside a longer paragraph.
    if (paragraphOp && !confirmParagraph && places) {
      const chosenPlace = deferredWhere ? deferredWhere.chosen : places[n - 1];
      if (chosenPlace && !chosenPlace.exact) {
        await api.keys(id, 'Escape');
        const others = places.filter((p) => p.n !== chosenPlace.n);
        throw new Error(`Refused paragraph-level formatting (${paragraphOp}): ${q} is only a substring inside ${chosenPlace.label} (“${clip(chosenPlace.fullText || chosenPlace.ctx, 140)}”), which would restyle the entire paragraph.${others.length ? ` Other matches: ${placeList(others)}.` : ''} Target the full paragraph/heading text, pass in:"heading", or pass confirm_paragraph:true to restyle that whole paragraph.`);
      }
    }
    // Docs starts searching from the current cursor position, not the top of the doc,
    // so step modularly from c.cur to the exact requested occurrence n.
    const stepTo = async (wantN) => {
      for (let tries = 0; tries < 3 && c?.cur > 0 && c.cur !== wantN; tries++) {
        const steps = (wantN - c.cur + c.total) % c.total;
        await api.keys(id, steps === 1 ? 'Enter' : `Enter*${steps}`);
        c = (await until(api, id, pageFindCount, (v) => v && v.cur === wantN, 600)) || (await api.page(id, pageFindCount));
      }
      if (c?.cur > 0 && c.cur !== wantN) {
        await api.keys(id, 'Escape');
        throw new Error(`Docs' find stayed on match ${c.cur} of ${c.total} for ${q} instead of ${wantN}.`);
      }
    };
    await stepTo(n);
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
  if (headingShiftCheck && headingShiftCheck.candB <= c.total) {
    const shownStyle = await api.page(id, pageToolbar, ['Styles']).catch(() => null);
    const isHead = shownStyle && /^(?:title|subtitle|heading\s*[1-6])$/i.test(shownStyle);
    if (!isHead) {
      // Candidate A landed on the header/normal text instead of the heading: switch to candidate B.
      await focusDoc(api, id);
      await api.keys(id, `${M}+f`);
      const reopened = await findBarReady(api, id, 800);
      if (reopened.ok) {
        c = await api.page(id, pageFindCount);
        for (let tries = 0; tries < 3 && c?.cur > 0 && c.cur !== headingShiftCheck.candB; tries++) {
          const steps = (headingShiftCheck.candB - c.cur + c.total) % c.total;
          await api.keys(id, steps === 1 ? 'Enter' : `Enter*${steps}`);
          c = (await until(api, id, pageFindCount, (v) => v && v.cur === headingShiftCheck.candB, 600)) || (await api.page(id, pageFindCount));
        }
        await api.keys(id, 'Escape');
        await until(api, id, pageFocus, (v) => v !== 'field', 300);
      }
    }
  }
  if (cursor === 'start') await api.keys(id, toStart(text));
  else if (cursor === 'end') await api.keys(id, 'ArrowRight');
  if (!(c?.total > 0)) return 'match';
  const at = headingShiftCheck ? headingShiftCheck.chosen : places?.[c.cur - 1];
  lastPlace = at || null;
  const rest = places ? places.filter((p) => p !== at && p.n !== c.cur) : [];
  return `match ${c.cur} of ${c.total}${autoNote ? ` (auto: ${autoNote})` : ''}${at ? ` — ${placeText(at)}${rest.length ? `; the other${rest.length === 1 ? '' : 's'}: ${placeList(rest)}` : ''}` : ''}`;
}
async function clickFound(api, id, p) {
  await api.mouseEv(id, 'mouseMoved', p.x, p.y, {});
  await api.click(id, p.x, p.y);
}
// A visible control by label (menuFind scoring), polling while it renders. null if absent.
async function findLabel(api, id, label, roles, { wait = 0, exact = false, offscreen = false } = {}) {
  const end = now() + wait;
  for (;;) {
    const p = await api.cs(id, 'menuFind', { label, roles, offscreen }).catch(() => null);
    if (p && (!exact || p.exact)) return p;
    if (now() >= end) return null;
    await sleep(60);
  }
}
async function clickLabel(api, id, label, roles, opts) {
  const p = await findLabel(api, id, label, roles, { wait: 400, ...opts });
  if (!p) throw new Error(`Could not find "${label}" on screen.`);
  await clickFound(api, id, p);
  await api.cs(id, 'quiet', 60, 500);
  return p;
}
// Like clickLabel, but expands Docs' "More" toolbar overflow first when a button is hidden on narrow viewports.
async function openToolbarOverflow(api, id) {
  const more = await api.page(id, pageMoreToolbar);
  if (more) {
    if (more.expanded) return false;
    await clickFound(api, id, more);
    await api.cs(id, 'quiet', 60, 450);
    return true;
  }
  const btn = await findLabel(api, id, 'More', ['button'], { wait: 150, exact: true });
  if (!btn || btn.checked) return false;
  await clickFound(api, id, btn);
  await api.cs(id, 'quiet', 60, 450);
  return true;
}
async function clickToolbar(api, id, label, roles, opts) {
  let p = (await findLabel(api, id, label, roles, { wait: 350, ...opts }))
    || (await api.page(id, pageToolbarButton, [label]));
  if (!p && (await openToolbarOverflow(api, id))) {
    p = (await findLabel(api, id, label, roles, { wait: 600, ...opts }))
      || (await api.page(id, pageToolbarButton, [label]));
  }
  if (!p) throw new Error(`Could not find "${label}" on screen.`);
  await clickFound(api, id, p);
  await api.cs(id, 'quiet', 60, 500);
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
    await api.cs(id, 'quiet', 60, 500);
    return true;
  };
  if (await fromMenu()) return 'font';
  await clickLabel(api, id, 'More fonts', ITEM_ROLES);
  const box = await findLabel(api, id, 'Search', ['textbox', 'searchbox', 'combobox'], { wait: 3000 });
  if (!box) { await api.keys(id, 'Escape'); throw new Error('The More fonts dialog did not open.'); }
  await clickFound(api, id, box);
  await selectInBox(api, id, 'The font search box');
  await api.insertText(id, font);
  const opt = await findLabel(api, id, font, ['option', 'menuitemcheckbox', 'checkbox', 'menuitem'], { wait: 2500, exact: true, offscreen: true });
  if (!opt) { await api.keys(id, 'Escape'); throw new Error(`"${font}" is not in Docs' font library.`); }
  if (!opt.checked) await clickFound(api, id, opt);
  const ok = (await findLabel(api, id, 'OK', ['button'], { wait: 600, exact: true })) || (await findLabel(api, id, 'Done', ['button'], { wait: 300, exact: true }));
  if (!ok) { await api.keys(id, 'Escape'); throw new Error('Could not confirm the More fonts dialog.'); }
  await clickFound(api, id, ok);
  await api.cs(id, 'quiet', 80, 700);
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
    await api.cs(id, 'quiet', 60, 400);
    await closeMenus(api, id);
    if (await shows()) return;
  }
  let box = await findLabel(api, id, 'Font size', ['textbox', 'combobox', 'spinbutton'], { wait: 400 });
  if (!box && (await openToolbarOverflow(api, id))) {
    box = await findLabel(api, id, 'Font size', ['textbox', 'combobox', 'spinbutton'], { wait: 600 });
  }
  if (!box) throw new Error('Could not find the Font size box.');
  await clickFound(api, id, box);
  await selectInBox(api, id, 'The Font size box');
  await api.insertText(id, want);
  await api.keys(id, 'Enter');
  await api.cs(id, 'quiet', 60, 400);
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
export const SWATCH = {
  '#000000': 'black', '#434343': 'dark gray 4', '#666666': 'dark gray 3', '#999999': 'dark gray 2', '#cccccc': 'gray', '#ffffff': 'white',
  '#980000': 'red berry', '#ff0000': 'red', '#ff9900': 'orange', '#ffff00': 'yellow', '#00ff00': 'green', '#00ffff': 'cyan',
  '#4a86e8': 'cornflower blue', '#0000ff': 'blue', '#9900ff': 'purple', '#ff00ff': 'magenta', '#1155cc': 'dark cornflower blue 2',
};
// Text, highlight, or cell background color: a palette swatch when one matches, else the Custom hex dialog.
async function setColor(api, id, button, value) {
  const none = /^(none|clear|transparent|off)$/i.test(String(value).trim());
  const hex = none ? null : toHex(value);
  await clickToolbar(api, id, button, ['button', 'listbox', 'combobox', 'menuitem']);
  if (none) {
    try {
      await clickLabel(api, id, 'None', ['button', 'menuitem', 'option'], { exact: true });
    } catch (e) {
      await closeMenus(api, id).catch(() => {});
      throw e;
    }
    return 'none';
  }
  const sw = await until(api, id, pageSwatch, Boolean, 400, [SWATCH[hex] || '', hex]);
  if (sw) {
    await clickFound(api, id, sw);
    await api.cs(id, 'quiet', 60, 400);
    await focusDoc(api, id);
    return SWATCH[hex] ? `${hex} (${SWATCH[hex]})` : hex;
  }
  const customBtn = (await findLabel(api, id, 'Add a custom color', ['button', 'menuitem', 'option'], { wait: 350, exact: true }))
    || (await findLabel(api, id, 'Add custom color', ['button', 'menuitem', 'option'], { wait: 150, exact: true }))
    || (await until(api, id, pageCustomColorBtn, Boolean, 250))
    || (await findLabel(api, id, 'Custom', ['button', 'menuitem', 'option'], { wait: 150, exact: true }));
  if (!customBtn) {
    await closeMenus(api, id).catch(() => {});
    throw new Error(`Could not find "Add a custom color" or "Custom" in the ${button} picker.`);
  }
  await clickFound(api, id, customBtn);
  await api.cs(id, 'quiet', 60, 500);
  const box = (await findLabel(api, id, 'Hex color', ['textbox'], { wait: 800 }))
    || (await findLabel(api, id, 'Hex', ['textbox'], { wait: 250 }))
    || (await until(api, id, pageHexBox, Boolean, 600));
  if (!box) {
    await api.keys(id, 'Escape').catch(() => {});
    await closeMenus(api, id).catch(() => {});
    throw new Error(`The custom color box did not open after clicking "${customBtn.desc || 'Custom'}".`);
  }
  await clickFound(api, id, box);
  await selectInBox(api, id, 'The Hex color box');
  // Some Docs hex inputs have an external "#" prefix and maxLength=6: omit "#" so it isn't truncated.
  const typedHex = box.maxLength === 6 || (box.value && !box.value.startsWith('#') && /^[0-9a-f]{6}$/i.test(box.value.trim())) ? hex.slice(1) : hex;
  await api.insertText(id, typedHex);
  if (!(await hexTaken(api, id, hex))) {
    await api.keys(id, 'Escape').catch(() => {});
    await closeMenus(api, id).catch(() => {});
    throw new Error(`The custom color dialog did not take ${hex}, so the color was not changed.`);
  }
  const confirm = (await findLabel(api, id, 'OK', ['button'], { wait: 400, exact: true }))
    || (await findLabel(api, id, 'Save', ['button'], { wait: 300, exact: true }));
  if (!confirm) {
    await api.keys(id, 'Escape').catch(() => {});
    await closeMenus(api, id).catch(() => {});
    throw new Error('Could not find OK or Save in the custom color dialog.');
  }
  await clickFound(api, id, confirm);
  await api.cs(id, 'quiet', 60, 500);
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
// image's natural aspect ratio. natural(src) → { w, h }, { err } or null. Returns the new HTML
// and the sizes asked for (px), in document order.
// An image whose URL answers with an HTTP error, or with something that is not an image,
// is left out of the HTML (dropped): Docs can't fetch it either, and pasted it stays in the
// document as a blank box that then has to be found and replaced by hand. A URL that only
// failed to connect is kept and reported (broken), since Docs fetches from elsewhere.
const LEN = { px: 1, pt: 96 / 72, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 };
const toPx = (v) => { const m = String(v ?? '').trim().match(/^([\d.]+)\s*(px|pt|in|cm|mm)?$/i); return m ? +m[1] * LEN[(m[2] || 'px').toLowerCase()] : 0; };
export async function sizeImages(html, natural) {
  const tags = [...String(html).matchAll(/<img\b[^>]*>/gi)];
  const wanted = [];
  const broken = [], dropped = [];
  const seen = new Map();
  const probe = (src) => { if (!seen.has(src)) seen.set(src, Promise.resolve().then(() => natural(src)).catch(() => null)); return seen.get(src); };
  const dead = (n) => /^HTTP \d|^unreadable image/.test(n?.err || '');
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
    // Every remote image is looked at once, also one given both sizes.
    const n = (src && /^https?:/i.test(src)) || ((w || h) && !(w && h)) ? await probe(src) : null;
    if (dead(n)) {
      dropped.push({ src, err: n.err });
      out += html.slice(at, t.index);
      at = t.index + tag.length;
      continue;
    }
    if (w || h) {
      if (n?.err) { broken.push({ src, err: n.err }); failed = true; }
      else if ((!w || !h) && n?.w && n?.h) { if (!h) h = (w * n.h) / n.w; else w = (h * n.w) / n.h; }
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
      if (n?.err) broken.push({ src, err: n.err });
      wanted.push(null);
    }
    out += html.slice(at, t.index) + next;
    at = t.index + tag.length;
  }
  return { html: out + String(html).slice(at), wanted, broken, dropped };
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

async function readToolbarState(api, id) {
  const [paragraph_style, font, sizeRaw, bold, italic, underline] = await Promise.all([
    api.page(id, pageToolbar, ['Styles']).catch(() => null),
    api.page(id, pageToolbar, ['Font']).catch(() => null),
    api.page(id, pageFontSize, [false]).catch(() => null),
    api.page(id, pagePressed, ['Bold']).catch(() => null),
    api.page(id, pagePressed, ['Italic']).catch(() => null),
    api.page(id, pagePressed, ['Underline']).catch(() => null),
  ]);
  const font_size = sizeRaw != null && Number.isFinite(+sizeRaw) ? Math.round(+sizeRaw) : null;
  return { paragraph_style, font, font_size, bold, italic, underline };
}

async function run(name, a, api) {
  const id = await api.resolveTab(a);
  const tab = await chrome.tabs.get(id);
  if (!DOC_RE.test(tab.url || '')) throw new Error(api.agent.lockedTabId != null ? 'The locked tab is not a Google Doc.' : 'The current tab is not a Google Doc. Switch to it (tab_switch) first.');
  tabDocUrl.set(id, (tab.url || '').replace(/[?#].*$/, ''));
  exportTab.set(id, tabParam(urlTabOf(tab.url)));
  const expSpec = a.expect != null ? (() => {
    const cleaned = cleanExpect(a.expect);
    return cleaned === undefined ? null : validateExpect(cleaned, name);
  })() : null;
  let beforeExport = null;
  if (expSpec?.export_contains != null) {
    beforeExport = (await exportDoc(api, id, 'txt', 3, { strictTab: true }).catch(() => null))?.body ?? null;
  }
  const attachExpect = async (res) => {
    if (!expSpec) return res;
    let afterExport = null, toolbarStyle = null;
    if (expSpec.export_contains != null) {
      await sleep(300);
      afterExport = (await exportDoc(api, id, 'txt', 3, { strictTab: true }).catch(() => null))?.body ?? null;
    }
    if (expSpec.toolbar_style) {
      toolbarStyle = await readToolbarState(api, id);
    }
    const ev = evaluateExpect(expSpec, { beforeExport, afterExport, toolbarStyle });
    return { ...res, text: (res.text || '') + formatExpectReport(ev) };
  };
  switch (name) {
    case 'gdocs_read': {
      const tabCtx = await readTabSetup(api, id, a, tab.url);
      const res = await (async () => {
        const fmt = String(a.format || (a.claims ? 'verify' : a.page != null ? 'pages' : 'outline')).toLowerCase();
        if (!['outline', 'text', 'html', 'pages', 'audit', 'verify'].includes(fmt)) throw new Error('gdocs_read format must be outline, text, html, pages, audit, or verify.');
        if (fmt === 'verify') {
          if (!Array.isArray(a.claims) || !a.claims.length) {
            throw new Error('gdocs_read format:"verify" requires a non-empty claims array (e.g. [{text:"Bold", bold:true}, "Blue:#1155cc", "Merged:r4c1-c2", "TOClinks:3", "Suggestions:3"]).');
          }
          const st = await saved(api, id);
          // Claims are checked against this tab only: never the whole document in its place.
          const h = await exportDoc(api, id, 'html', 3, { strictTab: true });
          if (!h?.body || typeof DOMParser === 'undefined') throw new Error(`Could not export the ${exportTab.get(id) ? 'document tab' : 'document'} for verification (${h?.err || 'unavailable'}), so no claim was checked. A partial read (gdocs_read format "text") can show the text, but it cannot confirm formatting or edits.`);
          const needsCheck = a.claims.some((c) => (typeof c === 'object' && c?.checked != null) || (typeof c === 'string' && /\b(?:un)?checked\b/i.test(c)));
          const model = await docModel(api, id);
          const checks = needsCheck && /<ul[\s>]/i.test(h.body) ? (await docChecks(api, id, model)).checks : null;
          const needsPdf = a.claims.some((c) => (typeof c === 'object' && c?.page_numbers != null) || (typeof c === 'string' && /^page\s*numbers?:/i.test(c.trim())));
          let pdfReport = '';
          if (needsPdf) {
            try {
              const { pages, total } = await readPdfPages(api, id);
              pdfReport = pageReport(pages, docOutline(h.body), { page: 0, total, max: 4000 });
            } catch {}
          }
          const res = verifyDocClaims(h.body, a.claims, { ...st, model }, { checks, pdfReport });
          return { text: res.text, label: `Verified ${res.passed}/${res.results.length} claims` };
        }
        if (fmt === 'audit') {
          const maxC = a.max_chars != null ? Math.max(200, Math.min(+a.max_chars, 100000)) : 28000;
          const off = Math.max(0, Math.floor(+a.offset || 0));
          await saved(api, id);
          const h = await exportDoc(api, id, 'html');
          if (!h?.body) {
            const p = await partialRead(api, id, h?.err);
            if (p) return { text: clipTo(p, maxC), label: 'Partial read (no export)' };
          }
          const outline = h?.body && typeof DOMParser !== 'undefined' ? docOutline(h.body) : { heads: [], contents: [] };
          let pagesText = '';
          try {
            const { pages, total } = await readPdfPages(api, id);
            pagesText = pageReport(pages, outline, { page: 0, total, max: 8000 });
          } catch (e) {
            pagesText = `(PDF page check unavailable: ${e.message})`;
          }
          const outlineBudget = !off ? Math.max(4000, maxC - pagesText.length - 400) : 100000;
          const { text: outlineText, st } = await readDoc(api, id, { full: !!a.full, max: outlineBudget });
          const combined = `=== Document structure & formatting ===\n${outlineText}\n\n=== Printed pages & pagination (PDF) ===\n${pagesText}\n\nNote: Share permissions and named version history are not in the export; check Share / Version history directly if required.`;
          const sliced = !off && combined.length <= maxC ? combined : combined.slice(off, off + maxC) + (off + maxC < combined.length ? `\n… (${combined.length - (off + maxC)} more chars)` : '');
          return { text: sliced, label: `Audit “${clip(st?.title || 'document', 34)}”` };
        }
        if (fmt === 'pages') {
          // As printed: which page each heading is on, the contents' page numbers, header,
          // footer and page numbers per page. One run spent 32 screenshots, 6 run_js exports
          // and 2 PDF tabs working this out.
          const st = await saved(api, id);
          const one = a.page != null ? Math.max(1, Math.floor(+a.page || 1)) : 0;
          const h = await exportDoc(api, id, 'html');
          const outline = h?.body && typeof DOMParser !== 'undefined' ? docOutline(h.body) : { heads: [], contents: [] };
          const { pages, total } = await readPdfPages(api, id, { only: one });
          const text = pageReport(pages, outline, { page: one, total, max: a.max_chars ? Math.max(200, Math.min(+a.max_chars, 30000)) : 8000 });
          return { text: h?.body ? text : `${text}\n(Headings unknown: the HTML export failed (${h?.err || 'no response'}).)`, label: one ? `Read page ${one} of “${clip(st?.title || 'document', 30)}”` : `Read the pages of “${clip(st?.title || 'document', 30)}”` };
        }
        const offset = Math.max(0, Math.floor(+a.offset || 0));
        const maxChars = a.max_chars != null ? Math.max(200, Math.min(+a.max_chars || 20000, 100000)) : fmt !== 'outline' ? 20000 : offset ? 16000 : null; // null: the outline cuts its own middle out
        const sliceText = (fullText, kindLabel) => {
          if (!offset && (maxChars == null || fullText.length <= maxChars)) return fullText;
          const total = fullText.length;
          const lim = maxChars ?? total;
          if (offset >= total && total > 0) return `(offset ${offset} is past end of ${kindLabel}; total ${total} chars)`;
          const slice = fullText.slice(offset, offset + lim);
          const rem = total - (offset + slice.length);
          const meta = offset > 0 ? `[${kindLabel} chars ${offset}–${offset + slice.length} of ${total}]\n` : '';
          const more = rem > 0 ? `\n… (${rem} more chars; pass offset:${offset + slice.length} or larger max_chars)` : '';
          return `${meta}${slice}${more}`;
        };
        if (fmt === 'text' || fmt === 'html') {
          const st = await saved(api, id);
          let r = await exportDoc(api, id, fmt === 'text' ? 'txt' : 'html');
          let body = typeof r?.body === 'string' && !r?.err ? r.body : null;
          if (body == null && fmt === 'text') {
            // /export?format=txt can fail cross-origin ("Load failed") while HTML export works: derive plain text from HTML.
            const h = await exportDoc(api, id, 'html');
            if (typeof h?.body === 'string' && !h?.err) body = htmlToPlainText(h.body, api.htmlToText);
          }
          if (body == null) {
            const p = await partialRead(api, id, r?.err);
            if (p) return { text: sliceText(p, 'partial text'), label: 'Partial read (no export)' };
            throw new Error(`Could not export document as ${fmt} (${r?.err || 'no response'}).`);
          }
          if (fmt === 'html') body = unwrapDocLinks(body);
          return { text: sliceText(body, fmt), label: `Read “${clip(st?.title || 'document', 34)}” (${fmt})` };
        }
        let out;
        try { out = await readDoc(api, id, { full: !!a.full, ...(offset || a.max_chars != null ? { max: Infinity } : {}) }); } catch (e) {
          const p = /^Could not export the document/.test(e.message) && await partialRead(api, id, /\((.*)\)\.?$/.exec(e.message)?.[1]);
          if (!p) throw e;
          return { text: sliceText(p, 'partial text'), label: 'Partial read (no export)' };
        }
        return { text: sliceText(out.text, 'outline'), label: `Read “${clip(out.st?.title || 'document', 40)}”` };
      })();
      return withTabNote(res, tabCtx, id);
    }

    case 'gdocs_page_setup': {
      const wantOrient = a.orientation ? String(a.orientation).toLowerCase() : null;
      if (wantOrient && !['portrait', 'landscape'].includes(wantOrient)) {
        throw new Error('gdocs_page_setup orientation must be "portrait" or "landscape". Nothing was changed.');
      }
      const wantPaper = a.paper_size ? String(a.paper_size).trim() : null;
      const rawMargins = a.margins && typeof a.margins === 'object' ? a.margins : {};
      const wantMargins = {};
      for (const side of ['top', 'bottom', 'left', 'right']) {
        const v = a[`margin_${side}`] ?? rawMargins[side];
        if (v != null) {
          const n = +v;
          if (!Number.isFinite(n) || n < 0 || n > 10) throw new Error(`margin_${side} must be a number between 0 and 10 inches. Nothing was changed.`);
          wantMargins[side] = n;
        }
      }
      if (!wantOrient && !wantPaper && !Object.keys(wantMargins).length) {
        throw new Error('gdocs_page_setup needs at least one of orientation, paper_size, or margin_top/margin_bottom/margin_left/margin_right. Nothing was changed.');
      }
      await closeMenus(api, id);
      await run('gdocs_command', { tab_id: id, query: 'Page setup', pick: 'Page setup', quiet: true }, api);
      let dlg = await until(api, id, pageSetupDialog, (d) => d?.open, 2000);
      if (!dlg?.open) throw new Error('The Page setup dialog did not open. Nothing was changed.');
      const changed = [], verified = [];
      // The boxes hold the account's own unit, and its own decimal mark.
      const inches = (box) => parseFloat(String(box?.value ?? '').replace(',', '.')) / (dlg.perInch || 1);
      const typed = (num) => {
        const v = String(+(num * (dlg.perInch || 1)).toFixed(2));
        return Object.values(dlg.margins).some((m) => /\d,\d/.test(m.value)) ? v.replace('.', ',') : v;
      };
      try {
        // A dialog whose orientation radios can't be read: the export's page width says
        // which way the page lies. One run failed here on a page that was already portrait.
        let orient = dlg.orientation;
        if (wantOrient && !orient) orient = await exportOrientation(api, id);
        if (wantOrient && orient !== wantOrient) {
          const pt = wantOrient === 'landscape' ? dlg.landscape : dlg.portrait;
          if (!pt) throw new Error(`Could not find the ${wantOrient} orientation control in Page setup.`);
          await clickFound(api, id, pt);
          await sleep(120);
          changed.push(`orientation=${wantOrient}`);
        } else if (wantOrient) {
          verified.push(`orientation=${wantOrient} (already set)`);
        }
        if (wantPaper && !dlg.paperText.toLowerCase().includes(wantPaper.toLowerCase())) {
          if (!dlg.paper) throw new Error('Could not find the Paper size dropdown in Page setup.');
          await clickFound(api, id, dlg.paper);
          const opt = await findLabel(api, id, wantPaper, ITEM_ROLES, { wait: 1200 });
          if (!opt) { await api.keys(id, 'Escape'); throw new Error(`Paper size "${wantPaper}" was not found in the Paper size dropdown.`); }
          await clickFound(api, id, opt);
          await sleep(120);
          changed.push(`paper_size="${wantPaper}"`);
        } else if (wantPaper) {
          verified.push(`paper_size="${wantPaper}" (already set)`);
        }
        for (const [side, num] of Object.entries(wantMargins)) {
          dlg = await api.page(id, pageSetupDialog);
          const cur = dlg?.margins?.[side];
          if (!cur) throw new Error(`Could not find the ${side} margin input in Page setup.`);
          if (Math.abs(inches(cur) - num) < 0.005) {
            verified.push(`margin_${side}=${num}in (already set)`);
            continue;
          }
          await clickFound(api, id, cur);
          await sleep(50);
          await selectInBox(api, id, `The ${side} margin box`, { erase: true });
          await api.insertText(id, typed(num));
          await sleep(80);
          changed.push(`margin_${side}=${num}in`);
        }
        // Verify all requested fields inside the dialog before clicking OK.
        const check = await api.page(id, pageSetupDialog);
        if (wantOrient && check?.orientation && check.orientation !== wantOrient) {
          throw new Error(`Orientation shows "${check.orientation}" instead of "${wantOrient}" before OK.`);
        }
        if (wantPaper && check?.paperText && !check.paperText.toLowerCase().includes(wantPaper.toLowerCase())) {
          throw new Error(`Paper size shows "${check.paperText}" instead of "${wantPaper}" before OK.`);
        }
        for (const [side, num] of Object.entries(wantMargins)) {
          const got = inches(check?.margins?.[side]);
          if (Number.isFinite(got) && Math.abs(got - num) >= 0.02) {
            throw new Error(`Margin ${side} shows ${got} instead of ${num} before OK.`);
          }
        }
        if (!changed.length) {
          if (check?.cancel) await clickFound(api, id, check.cancel); else await api.keys(id, 'Escape');
          return { text: `Page setup already matched (${verified.join(', ')}); nothing was changed.`, label: 'Page setup already matched' };
        }
        if (!check?.ok) throw new Error('Could not find the OK button in Page setup.');
        await clickFound(api, id, check.ok);
        const closed = await until(api, id, pageSetupDialog, (d) => !d?.open, 2000);
        if (!closed) throw new Error('Page setup dialog did not close after clicking OK.');
        markEdited(api);
        return {
          text: `Updated Page setup (${changed.join(', ')}${verified.length ? `; unchanged: ${verified.join(', ')}` : ''}); verified in dialog before OK.`,
          label: 'Updated page setup',
        };
      } catch (e) {
        // Leave no dialog behind: an open Page setup took the next tool's find shortcut.
        await api.keys(id, 'Escape').catch(() => {});
        const still = await api.page(id, pageSetupDialog).catch(() => null);
        if (still?.open) {
          if (still.cancel) await clickFound(api, id, still.cancel); else await api.keys(id, 'Escape');
          await until(api, id, pageSetupDialog, (d) => !d?.open, 1000);
        }
        throw e;
      }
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
        await api.cs(id, 'quiet', 60, 500);
        // Inserting/re-opening a header/footer puts the caret in it; select all first so retries overwrite rather than append.
        await focusDoc(api, id);
        // In the body, the same keys would delete the whole document.
        if (!(await until(api, id, pageInHeader, Boolean, 3000))) {
          throw new Error(`The ${which.toLowerCase()} did not open for typing, so it was not written.${written.length ? ` Already written: ${written.map(([w]) => w.toLowerCase()).join(', ')}.` : ''} Take a screenshot, close anything open, then retry.`);
        }
        await api.keys(id, `${M}+a Backspace`);
        await api.insertText(id, String(text));
        await sleep(120);
        await api.keys(id, 'Escape');
        if (await findLabel(api, id, 'Different first page', ['checkbox', 'button'], { wait: 100 })) {
          await api.keys(id, 'Escape');
          await focusDoc(api, id).catch(() => {});
        }
        markEdited(api);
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
        await api.cs(id, 'quiet', 60, 600);
        await api.keys(id, 'Escape');
        markEdited(api);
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
        const exactCase = line.includes(text.slice(0, 40));
        out.push(`${which.toLowerCase()} ${line || `"${clip(text, 40)}"`} (checked${exactCase ? '' : ' — note: case differs from requested'})`);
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
        await select(api, id, a.before, a.occurrence, 'start', { strict: true });
        await api.keys(id, 'ArrowLeft');
        await api.keys(id, 'Shift+ArrowLeft');
        await api.cs(id, 'quiet', 60, 400);
      }
      const opts = await findLabel(api, id, 'Image options', ['button'], { wait: 600, exact: true });
      if (!opts) throw new Error(a.before ? `No image got selected right before "${clip(a.before, 40)}" (it may not be inline). Click the image once, then call gdocs_image without before.` : 'No image is selected. Click the image once (or pass before = the text right after it), then call gdocs_image.');
      let sideSheetOpen = false;
      if (a.width) {
        const widthBox = () => findLabel(api, id, 'Width', ['spinbutton', 'textbox'], { wait: 500, exact: true });
        await clickFound(api, id, opts);
        await api.cs(id, 'quiet', 60, 600);
        sideSheetOpen = true;
        let box = await widthBox();
        if (!box) { await clickLabel(api, id, 'Size & rotation', ['button', 'tab', 'heading'], { offscreen: true }); box = await widthBox(); }
        if (!box) throw new Error('The Width box did not show in Image options › Size & rotation.');
        await clickFound(api, id, box);
        await selectInBox(api, id, 'The Width box');
        const perInch = (await api.page(id, pageWidthPerInch)) || 1;
        await api.insertText(id, String(+(a.width * perInch).toFixed(2)));
        await api.keys(id, 'Enter');
        await api.cs(id, 'quiet', 60, 500);
        const shown = ((await widthBox())?.desc || '').match(/value="([^"]*)"/)?.[1];
        const wantW = +a.width;
        const gotW = shown != null ? parseFloat(String(shown).replace(/,/g, '.')) / perInch : NaN;
        if (Number.isFinite(gotW) && Math.abs(gotW - wantW) > Math.max(0.05, wantW * 0.03)) {
          throw new Error(`Set image width to ${wantW}in, but the Width box still shows "${shown}".`);
        }
        // Keep the side sheet open when alt text runs next so we don't drop image selection or re-open it.
        if (a.alt == null) {
          const close = await findLabel(api, id, 'Close side sheet', ['button'], { wait: 300 });
          if (close) { await clickFound(api, id, close); await api.cs(id, 'quiet', 60, 400); sideSheetOpen = false; }
        }
        out.push(`width ${a.width}in${shown ? ` (box shows ${shown}${perInch === 1 ? '' : ' cm'})` : ''}`);
      }
      if (a.alt != null) {
        // Alt text: the Image options side sheet's Alt text section (scrolled into view via
        // offscreen:true when Size & rotation sits above it), Ctrl/⌘+Alt+Y, or Format › Alt text.
        const want = String(a.alt).replace(/\s+/g, ' ').trim();
        const boxNow = (ms = 0) => until(api, id, pageAltBox, Boolean, ms);
        let box = await boxNow();
        if (!box) {
          if (!sideSheetOpen) {
            const o = await findLabel(api, id, 'Image options', ['button'], { wait: 300, exact: true });
            if (o && !(await findLabel(api, id, 'Alt text', ['button', 'tab', 'heading'], { wait: 250, offscreen: true }))) {
              await clickFound(api, id, o);
              await api.cs(id, 'quiet', 60, 600);
              sideSheetOpen = true;
            }
          }
          box = await boxNow(250);
          const sec = !box && (await findLabel(api, id, 'Alt text', ['button', 'tab', 'heading'], { wait: 600, offscreen: true }));
          if (sec) { await clickFound(api, id, sec); await api.cs(id, 'quiet', 60, 500); box = await boxNow(1200); }
        }
        if (!box) {
          await focusDoc(api, id).catch(() => {});
          await api.keys(id, `${M}+Alt+y`);
          box = await boxNow(900);
        }
        if (!box) {
          try { await api.exec('menu', { path: ['Format', 'Alt text'], tab_id: id }); box = await boxNow(900); }
          catch { await closeMenus(api, id).catch(() => {}); }
        }
        if (!box) {
          if (sideSheetOpen) {
            const close = await findLabel(api, id, 'Close side sheet', ['button'], { wait: 250 }).catch(() => null);
            if (close) await clickFound(api, id, close).catch(() => {});
          }
          await closeMenus(api, id);
          throw new Error(`Could not find the alt text box (tried Image options › Alt text, ${M}+Alt+Y, and Format › Alt text).${out.length ? ' Already done: ' + out.join(', ') + '.' : ''}`);
        }
        await clickFound(api, id, box);
        // Select-all + Backspace in the document would delete the image: only in the box.
        if (!(await until(api, id, pageFocus, (v) => v === 'field', 600))) {
          throw new Error(`Clicked the alt text box ("${box.name}") but it did not take the keyboard.${out.length ? ' Already done: ' + out.join(', ') + '.' : ''}`);
        }
        await api.keys(id, `${M}+a Backspace`);
        if (want) await api.insertText(id, want);
        // Docs saves the field on a key event or when it loses focus; an old-style dialog has OK.
        await api.keys(id, 'Space Backspace');
        await api.keys(id, 'Tab');
        const ok = await findLabel(api, id, 'OK', ['button'], { wait: 250, exact: true });
        if (ok) await clickFound(api, id, ok);
        const close = await findLabel(api, id, 'Close side sheet', ['button'], { wait: 250 });
        if (close) { await clickFound(api, id, close); await api.cs(id, 'quiet', 60, 400); }
        markEdited(api);
        // Checked in the export: an <img alt="…"> (Docs writes the alt text's description there).
        await saved(api, id);
        const r = await exportDoc(api, id, 'html');
        const alts = r?.body ? [...r.body.matchAll(/<img\b[^>]*>/gi)].map((m) => (m[0].match(/\balt="([^"]*)"/i)?.[1] ?? '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()) : null;
        const titles = r?.body ? [...r.body.matchAll(/<img\b[^>]*\btitle="([^"]*)"/gi)].map((m) => m[1].trim()) : [];
        if (alts && !alts.includes(want) && !titles.includes(want)) {
          throw new Error(`Typed the alt text into "${box.name || 'the alt text box'}", but the export does not show it: image alt text is ${alts.length ? alts.map((x) => `"${clip(x, 40)}"`).join(', ') : 'missing (no images in the export)'}.${out.length ? ' Already done: ' + out.join(', ') + '.' : ''}`);
        }
        out.push(`alt text "${clip(want, 60)}"${alts ? ` (checked in the export${!alts.includes(want) ? ', as the title' : ''})` : ' (export unavailable, not checked)'}`);
        if (a.wrap) {
          // The image may have lost its selection to the side sheet: select it again the same way.
          if (a.before && !(await findLabel(api, id, 'Wrap text options', ['button'], { wait: 300, exact: true }))) {
            await select(api, id, a.before, a.occurrence, 'start', { strict: true });
            await api.keys(id, 'ArrowLeft');
            await api.keys(id, 'Shift+ArrowLeft');
            await api.cs(id, 'quiet', 60, 400);
          }
        }
      }
      if (a.wrap) {
        const label = { inline: 'In line', wrap: 'Wrap text', break: 'Break text', behind: 'Behind text', front: 'In front of text' }[String(a.wrap).toLowerCase()];
        if (!label) throw new Error('wrap: inline, wrap, break, behind or front');
        const done = () => (out.length ? ` Already done: ${out.join(', ')}.` : '');
        const wrapBtn = (wait = 600) => findLabel(api, id, 'Wrap text options', ['button'], { wait, exact: true });
        const wrapItem = (wait = 1200) => findLabel(api, id, label, ['menuitemradio', 'menuitem', 'option'], { wait, exact: true, offscreen: true });
        const openWrap = async () => {
          let btn = await wrapBtn(800);
          if (!btn) return { btn: null, item: null };
          if (btn.expanded !== 'true') await clickFound(api, id, btn);
          let item = await wrapItem(1200);
          if (!item) {
            // Floating image toolbar can shift after closing the Image options side sheet
            // or lag on the first click; re-locate and try opening once more.
            await api.cs(id, 'quiet', 60, 400);
            btn = await wrapBtn(600);
            if (btn && btn.expanded !== 'true') await clickFound(api, id, btn);
            item = btn ? await wrapItem(1200) : null;
          }
          return { btn, item };
        };
        const { btn, item } = await openWrap();
        if (!btn) throw new Error(`The image is no longer selected (no "Wrap text options" button). Click it and call gdocs_image again with only wrap.${done()}`);
        if (!item) { await closeMenus(api, id); throw new Error(`No "${label}" option in the wrap menu.${done()}`); }
        if (!item.checked) {
          await clickFound(api, id, item);
          await api.cs(id, 'quiet', 60, 500);
          // Re-locate Wrap text options before confirming: switching wrap mode moves the
          // image and adds margin/position buttons to the floating toolbar.
          const btn2 = await wrapBtn(800);
          let again = null;
          if (btn2) {
            if (btn2.expanded !== 'true') await clickFound(api, id, btn2);
            again = await wrapItem(800);
          }
          await closeMenus(api, id);
          if (again && !again.checked) throw new Error(`"${label}" is not checked after clicking it.${done()}`);
          out.push(`wrap "${label}"${again ? ' (checked)' : ''}`);
        } else {
          await closeMenus(api, id);
          out.push(`wrap "${label}" (already set)`);
        }
      }
      markEdited(api);
      return { text: `Image: ${out.join(', ') || 'selected'}.`, label: 'Image options' };
    }

    case 'gdocs_write': {
      // A plain-text replace goes through the edits path, where it can be narrowed.
      if (!Array.isArray(a.edits) && a.replace && a.text != null && a.html == null && a.markdown == null && !a.in && a.occurrence == null) {
        a = { ...a, edits: [{ replace: a.replace, text: a.text }] };
      }
      if (Array.isArray(a.edits)) {
        if (a.edits.length < 1 || a.edits.length > 200) {
          throw new Error('gdocs_write edits must contain 1–200 {replace, text} objects. Nothing was changed.');
        }
        // Validate every edit before touching the document.
        for (let i = 0; i < a.edits.length; i++) {
          const e = a.edits[i];
          if (!e || typeof e !== 'object' || !String(e.replace || '').trim() || e.text == null) {
            throw new Error(`edits[${i}] needs non-empty replace and text. Nothing was changed.`);
          }
        }
        // Only the words that change are replaced (narrowEdit), from one text export.
        let docText = null, narrowed = 0;
        const edits = [];
        for (const e of a.edits) {
          let pieces = null;
          if (e.occurrence == null && !/\n/.test(String(e.text)) && String(e.text) !== String(e.replace)) {
            if (docText == null) { await saved(api, id, 25); docText = (await exportDoc(api, id, 'txt', 2).catch(() => null))?.body || ''; }
            pieces = narrowEdit(e.replace, e.text, docText);
          }
          if (pieces) { narrowed++; edits.push(...pieces.map((p) => ({ ...p, of: e }))); } else edits.push({ ...e, of: e });
        }
        const applied = [];
        for (let i = 0; i < edits.length; i++) {
          const e = edits[i];
          try {
            const m = await select(api, id, e.replace, e.occurrence, 'select', { strict: true });
            const parts = String(e.text).split('\n');
            if (!parts.join('')) await api.keys(id, 'Backspace');
            for (let k = 0; k < parts.length; k++) {
              if (k) await api.keys(id, 'Enter');
              if (parts[k]) await api.insertText(id, parts[k]);
            }
            markEdited(api);
            applied.push(`${i + 1}. "${clip(e.replace, 28)}" → "${clip(String(e.text), 28)}" (${m})`);
          } catch (err) {
            const rem = edits.slice(i + 1).map((x, k) => `${i + 2 + k}. "${clip(x.replace, 24)}"`).slice(0, 6);
            const remNote = rem.length ? ` Unapplied after this: ${rem.join(', ')}${edits.length - (i + 1) > 6 ? ` (+${edits.length - (i + 1) - 6} more)` : ''}.` : '';
            throw new Error(`Multi-edit replace stopped at edit ${i + 1} of ${edits.length} ("${clip(e.replace, 32)}"): ${err.message} appliedCount=${applied.length}.${remNote}`);
          }
        }
        const narrowNote = narrowed ? `\n${narrowed} of ${a.edits.length} passage${a.edits.length === 1 ? ' was' : 's were'} edited word by word: only the changed words were replaced, so the rest keeps its formatting.` : '';
        return attachExpect({
          text: `Applied ${applied.length}/${edits.length} replacements (appliedCount=${applied.length}):\n${applied.slice(0, 20).join('\n')}${applied.length > 20 ? `\n… (${applied.length - 20} more)` : ''}${narrowNote}`,
          label: `Replaced ${applied.length} passage${applied.length === 1 ? '' : 's'}`,
        });
      }
      let where = 'at the cursor';
      if (a.replace) where = `replacing “${clip(a.replace, 30)}” (${await select(api, id, a.replace, a.occurrence, 'select', { strict: true, where: a.in })})`;
      else if (a.after) where = `after “${clip(a.after, 30)}” (${await select(api, id, a.after, a.occurrence, 'end', { strict: true, where: a.in })})`;
      else if (a.before) where = `before “${clip(a.before, 30)}” (${await select(api, id, a.before, a.occurrence, 'start', { strict: true, where: a.in })})`;
      else {
        await focusDoc(api, id);
        if (a.at === 'end') { await api.keys(id, MAC ? 'Meta+ArrowDown' : 'Control+End'); where = 'at the end'; }
        else if (a.at === 'start') { await api.keys(id, MAC ? 'Meta+ArrowUp' : 'Control+Home'); where = 'at the start'; }
      }
      let html = a.html != null ? ensureTableBorders(String(a.html)) : a.markdown != null ? ensureTableBorders(api.mdToHtml(a.markdown)) : null;
      let wanted = [], broken = [], dropped = [];
      if (html != null && /<img\b/i.test(html)) ({ html, wanted, broken, dropped } = await sizeImages(html, api.naturalSize || naturalSize));
      if (html == null && a.text == null) throw new Error('gdocs_write needs markdown, html or text');
      const lost = dropped.map((b) => `${clip(b.src, 80)} → ${b.err}`).join(', ');
      // Only the image was asked for: nothing is left to paste.
      if (dropped.length && !/<(?:img|hr|table)\b/i.test(html) && !html.replace(/<[^>]*>|&nbsp;/g, '').trim()) throw new Error(`The image URL did not load (${lost}), so nothing was pasted. Use a working public image URL.`);
      // Block HTML after a paragraph's last words (or before its first) goes in as
      // paragraphs of its own, not joined onto that paragraph (ownParagraphKeys).
      let ownNote = '';
      if (html != null && !a.replace && (a.after || a.before)) {
        let place = lastPlace;
        if (!place) { const ps = await placesOf(api, id, a.after || a.before); if (ps?.length === 1) place = ps[0]; }
        const ks = ownParagraphKeys({ html, after: !!a.after, place });
        for (const k of ks) await api.keys(id, k);
        if (ks.length) ownNote = ' as new paragraphs';
      }
      // Replacing with nothing is deleting: there is no text to type over the selection.
      if (html == null && a.replace && String(a.text) === '') await api.keys(id, 'Backspace');
      const chunks = html != null ? html.split(/<!--\s*pagebreak\s*-->/i) : String(a.text).split(/^\s*\\pagebreak\s*$/m);
      // A banner from an earlier paste stays up until closed; one run read an old
      // "problem retrieving the image" as the new image failing, tried again and
      // deleted the image that had worked. Close it, and remember any that stays.
      const hasImg = html != null && /<img\b/i.test(html);
      let toastBefore = '';
      if (hasImg && (await api.page(id, pageToast))) {
        await api.page(id, pageCloseToast);
        await sleep(150);
        toastBefore = await api.page(id, pageToast);
      }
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
      markEdited(api);
      const count = (re) => (html?.match(re) || []).length;
      const imgCount = count(/<img\s/gi);
      const blockCount = html != null ? count(/<(?:p|h[1-6]|li|tr|hr|blockquote|pre)\b/gi) : 0;
      let warn = dropped.length ? ` Left out ${dropped.length} image${dropped.length === 1 ? '' : 's'} whose URL did not load (${lost}): nothing was pasted in ${dropped.length === 1 ? 'its' : 'their'} place. Add ${dropped.length === 1 ? 'it' : 'them'} with another gdocs_write (before/after a text match) and a working public image URL.` : '';
      if (imgCount) {
        await sleep(450);
        const shown = await api.page(id, pageToast);
        const toast = shown && shown !== toastBefore ? shown : '';
        // Only images were pasted and Docs couldn't fetch them: undo the paste so no
        // empty image box is left behind, and say nothing is in the document.
        const onlyImages = chunks.length === 1 && !html.replace(/<img\b[^>]*>|<\/?(?:p|div|span|br|figure)\b[^>]*>|&nbsp;|\s/gi, '');
        if (toast && onlyImages && /retriev|load|fetch|insert/i.test(toast)) {
          await api.keys(id, `${M}+z`);
          await api.page(id, pageCloseToast);
          markEdited(api);
          throw new Error(`Docs could not fetch the image (it showed "${toast}"), so the paste was undone. Docs fetches the URL from Google's servers: use a direct public .jpg or .png link from another site (e.g. upload.wikimedia.org). Nothing was changed in the document.`);
        }
        if (toast) warn += ` Warning: Docs showed "${toast}" — try a different public image URL.`;
        else if (broken.length) warn += ` Warning: image URL failed to load (${broken.map((b) => `${clip(b.src, 80)} → ${b.err}`).join(', ')}) — Docs will not display it; replace it with a working public image URL.`;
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
      // On multi-block HTML pastes, one export answers what a read afterwards would: is all of
      // it there, and did a split empty paragraph or a repeated title (duplicate ¶1/¶2) come of it.
      let landed = '';
      if (html != null && blockCount >= 2 && typeof DOMParser !== 'undefined') {
        try {
          await saved(api, id, 15);
          const ex = await exportDoc(api, id, 'html', 1);
          if (ex?.body) {
            const there = pastedBlocks(html, ex.body);
            if (there?.total && !there.missing.length) landed = ` Read back: all ${there.total} blocks are in the document.`;
            else if (there?.missing.length && there.missing.length < there.total) warn += ` Warning: not in the document's export afterwards: ${there.missing.slice(0, 3).map((t) => `"${clip(t, 50)}"`).join(', ')}${there.missing.length > 3 ? ` (+${there.missing.length - 3} more)` : ''}. gdocs_read before going on.`;
            const dups = findDuplicateParagraphs(ex.body);
            if (dups.length) {
              const desc = dups.slice(0, 3).map((d) => `¶${d.first.pn} (${d.first.kind}) and ¶${d.second.pn} (${d.second.kind}) both read "${clip(d.first.text, 50)}"`).join('; ');
              warn += ` Warning: duplicate consecutive paragraph detected after paste (${desc}) — remove the extra copy before formatting.`;
            }
          }
        } catch {}
      }
      const parts = [count(/<h[1-6][\s>]/gi) && `${count(/<h[1-6][\s>]/gi)} headings`, count(/<table[\s>]/gi) && `${count(/<table[\s>]/gi)} tables`,
        imgCount && `${imgCount} images`, chunks.length > 1 && `${chunks.length - 1} page breaks`].filter(Boolean);
      const via = /clipboard/.test(last) ? ' via clipboard' : '';
      const verb = html != null ? 'Pasted' : 'Typed';
      const caretFont = html != null ? await api.page(id, pageToolbar, ['Font']).catch(() => null) : null;
      const fontNote = caretFont ? ` (font at caret: ${caretFont})` : '';
      const blockNote = html != null && blockCount >= 2 && !dropped.length ? ` (${blockCount} blocks)` : '';
      return attachExpect({ text: `${verb}${ownNote} ${where}${parts.length ? ': ' + parts.join(', ') : ''}${via}${fontNote}.${warn}${blockNote}${landed}`, label: `Wrote ${where}` });
    }

    case 'gdocs_select': {
      if (a.page != null && !a.text) {
        // Show a page: the view moves, the cursor stays.
        const p = String(a.page).trim().toLowerCase();
        const target = /^(top|first|start)$/.test(p) ? 'top' : /^(bottom|last|end)$/.test(p) ? 'bottom' : Math.floor(+p);
        if (target !== 'top' && target !== 'bottom' && !(target >= 1)) throw new Error('page: a page number (1 = the first), or "top" / "bottom".');
        await closeMenus(api, id);
        const r = await api.page(id, pageGoTo, [target]);
        if (!r || r.err === 'no editor') throw new Error('Could not find the document\'s scroll area. Nothing was changed.');
        if (r.err === 'pageless') throw new Error('This document is pageless (no pages to go to): use page "top" / "bottom", or gdocs_select text to go to a passage. Nothing was changed.');
        if (r.err === 'past') throw new Error(`The document has about ${r.count} page${r.count === 1 ? '' : 's'}; there is no page ${target}. Nothing was changed.`);
        await api.cs(id, 'quiet', 80, 600);
        const what = r.n ? `page ${r.n}${r.count ? ` of ~${r.count}` : ''}` : target === 'top' ? 'the top' : 'the bottom';
        return { text: `Scrolled the document to ${what} (scroll ${r.y}/${r.max}); the cursor did not move. A screenshot shows it; gdocs_read format "pages" reads what is on each page.`, label: `Showing ${what}` };
      }
      if (a.cursor === 'doc_start' || a.cursor === 'doc_end') {
        await closeMenus(api, id);
        await focusDoc(api, id);
        const start = a.cursor === 'doc_start';
        await api.keys(id, start ? (MAC ? 'Meta+ArrowUp' : 'Control+Home') : (MAC ? 'Meta+ArrowDown' : 'Control+End'));
        // Bring the view along too: in one run the caret moved and the page on screen did not.
        await api.page(id, pageGoTo, [start ? 'top' : 'bottom']).catch(() => null);
        return { text: `Cursor at the ${start ? 'start' : 'end'} of the document (scrolled there).`, label: `Cursor at document ${start ? 'start' : 'end'}` };
      }
      if (!a.text) throw new Error('gdocs_select needs text (or cursor "doc_start" / "doc_end").');
      const m = await select(api, id, a.text, a.occurrence, a.cursor || 'select', { strict: true, where: a.in });
      const style = await api.page(id, pageToolbar, ['Styles']).catch(() => null);
      const what = a.cursor === 'start' ? 'Cursor before' : a.cursor === 'end' ? 'Cursor after' : 'Selected';
      // The place, when known, already names the paragraph's style.
      return { text: `${what} “${clip(a.text, 60)}” (${m}${style && !m.includes(' — ') ? `, style: ${style}` : ''}).`, label: `${what} “${clip(a.text, 30)}”` };
    }

    case 'gdocs_format': {
      if (a.dry_run) {
        const list = Array.isArray(a.edits) ? a.edits : a.text ? [a] : [];
        if (!list.length) throw new Error('gdocs_format dry_run needs text or edits:[...]. Nothing was changed.');
        if (list.length > 50) throw new Error('gdocs_format edits must contain 1–50 format objects. Nothing was changed.');
        await saved(api, id, 25);
        const r = await exportDoc(api, id, 'html', 2);
        if (!r?.body || typeof DOMParser === 'undefined') throw new Error(`gdocs_format dry_run could not export the document (${r?.err || 'unavailable'}). Nothing was changed.`);
        const plan = planFormatEdits(r.body, list);
        const rows = plan.items.map((it, i) => `${i + 1}. "${clip(it.text, 34)}" — ${it.ok ? (it.status || `READY: match ${it.place.n} of ${it.total} (${placeText(it.place)})${it.auto ? ` [auto: ${it.auto}]` : ''}`) : `NEEDS FIX: ${it.err}`}`);
        const ready = plan.items.filter((x) => x.ok).length;
        return {
          text: `Dry run (nothing was changed): ${ready}/${list.length} ready${plan.issues.length ? `, ${plan.issues.length} need disambiguation/fixes` : ''}.\n${rows.join('\n')}`,
          label: `Dry-run format (${ready}/${list.length} ready)`,
        };
      }
      if (Array.isArray(a.edits)) {
        if (a.edits.length < 1 || a.edits.length > 50) {
          throw new Error('gdocs_format edits must contain 1–50 format objects. Nothing was changed.');
        }
        for (let i = 0; i < a.edits.length; i++) {
          const e = a.edits[i];
          if (!e || typeof e !== 'object' || !String(e.text || '').trim() || !hasFormatAttr(e)) {
            throw new Error(`gdocs_format edits[${i}] needs text and at least one format attribute. Nothing was changed.`);
          }
        }
        // Pre-validate all N targets against one HTML export: apply valid edits and report any
        // invalid ones instead of discarding the whole batch when 1 of N has a bad target.
        // If 0 edits are valid, fail cleanly with zero mutations.
        let plan = null;
        const skippedPre = [];
        if (typeof DOMParser !== 'undefined') {
          const st = await saved(api, id, 25);
          const r = await exportDoc(api, id, 'html', 2).catch(() => null);
          if (r?.body) {
            const hasSuggestions = !!st?.threads?.some((t) => /\b(?:Add|Delete|Replace|Format):/.test(t));
            plan = planFormatEdits(r.body, a.edits);
            for (const x of plan.issues) {
              if (!(hasSuggestions && x.missing)) skippedPre.push(x);
            }
            if (skippedPre.length === a.edits.length) {
              const lines = skippedPre.map((x) => `  - edits[${x.index}] ("${clip(x.text, 34)}"): ${x.err}`);
              throw new Error(`Multi-edit format pre-check found ${skippedPre.length} issue${skippedPre.length === 1 ? '' : 's'} — nothing was changed:\n${lines.join('\n')}\nFix occurrence / in / text and retry.`);
            }
          }
        }
        const skipSet = new Set(skippedPre.map((x) => x.index));
        const applied = [];
        for (let i = 0; i < a.edits.length; i++) {
          if (skipSet.has(i)) continue;
          const planned = plan?.items?.[i];
          const editArgs = planned?.auto && planned?.place && !planned?.edgeHits
            ? { ...a.edits[i], occurrence: planned.place.n, tab_id: id }
            : { ...a.edits[i], tab_id: id };
          try {
            const r = await run('gdocs_format', editArgs, api);
            applied.push(`${i + 1}. ${r.text}${planned?.auto ? ` (auto: ${planned.auto})` : ''}`);
          } catch (err) {
            const rem = a.edits.slice(i + 1).map((x, k) => (!skipSet.has(i + 1 + k) ? `${i + 2 + k}. "${clip(x.text, 24)}"` : null)).filter(Boolean).slice(0, 6);
            const remNote = rem.length ? ` Unapplied after this: ${rem.join(', ')}.` : '';
            const skipNote = skippedPre.length ? ` Skipped in pre-check: ${skippedPre.map((x) => `edits[${x.index}] ("${clip(x.text, 24)}"): ${x.err}`).join('; ')}.` : '';
            throw new Error(`Multi-edit format stopped at edit ${i + 1} of ${a.edits.length} ("${clip(a.edits[i].text, 30)}"): ${err.message} appliedCount=${applied.length}.${remNote}${skipNote}`);
          }
        }
        if (skippedPre.length) {
          const skipLines = skippedPre.map((x) => `  - edits[${x.index}] ("${clip(x.text, 34)}"): ${x.err}`);
          return attachExpect({
            text: `Applied ${applied.length}/${a.edits.length} format edits (appliedCount=${applied.length}); ${skippedPre.length} skipped in pre-check (fix and re-issue only the skipped item${skippedPre.length === 1 ? '' : 's'}):\n${applied.slice(0, 20).join('\n')}${applied.length > 20 ? `\n… (${applied.length - 20} more)` : ''}\nSkipped (did NOT run):\n${skipLines.join('\n')}`,
            label: `Formatted ${applied.length}/${a.edits.length} (${skippedPre.length} skipped)`,
          });
        }
        return attachExpect({
          text: `Applied ${applied.length}/${a.edits.length} format edits (appliedCount=${applied.length}):\n${applied.slice(0, 20).join('\n')}${applied.length > 20 ? `\n… (${applied.length - 20} more)` : ''}`,
          label: `Formatted ${applied.length} passage${applied.length === 1 ? '' : 's'}`,
        });
      }
      if (!a.text && !a.whole_document && api.agent?.gdocsSelectAllTab === id) {
        throw new Error('Refused whole-document gdocs_format: the whole document is selected (from Meta+a/Control+a), which would overwrite mixed fonts, sizes, and styles across every paragraph. Target specific matches with gdocs_format(text:"…") or edits:[...], use clear_formatting:true on a match, or pass whole_document:true if you genuinely want to overwrite every run in the entire document. Nothing was changed.');
      }
      const done = [];
      const paraOps = [a.style && `style="${a.style}"`, a.list && `list="${a.list}"`].filter(Boolean);
      if (a.text) done.push(`selected “${clip(a.text, 30)}” (${await select(api, id, a.text, a.occurrence, 'select', { strict: true, where: a.in, disambiguate: (places) => autoDisambiguate(places, a), paragraphOp: paraOps.join(', '), confirmParagraph: !!a.confirm_paragraph })})`);
      else {
        if (api.agent?.gdocsSelectAllTab === id) api.agent.gdocsSelectAllTab = null;
        await focusDoc(api, id);
      }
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
        // The shortcut only flips the box, so what it is now decides whether to press it.
        const item = a.text ? lastPlace?.fullText || a.text : '';
        const now = item ? checkState((await exportDoc(api, id, 'md', 2).catch(() => null))?.body, item) : null;
        if (now !== !!a.checked) await api.keys(id, `${M}+Alt+Enter`);
        done.push(`${a.checked ? 'checked off' : 'unchecked'}${now === !!a.checked ? ' (already was)' : now == null ? ' (toggled; what it was before is unknown)' : ''}`);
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
        let dlg = await until(api, id, pageLinkDialog, (d) => d?.open, 500);
        if (dlg?.open) {
          const cannot = async (why) => {
            await api.keys(id, 'Escape');
            throw new Error(`${why}, so the link was not set.${done.length ? ` Already done: ${done.join(', ')}.` : ''}`);
          };
          // Editing an existing link focuses "Anchor Text" instead of "Link", and the box moves
          // while it opens: go on only once the Link box itself has the keyboard.
          for (let t = 0; dlg?.open && !dlg.linkFocused && t < 3; t++) {
            dlg = await linkBoxStill(api, id, (d) => d.link);
            if (dlg?.open) await api.click(id, dlg.link.x, dlg.link.y);
            dlg = await until(api, id, pageLinkDialog, (d) => !d?.open || d.linkFocused, 400) || await api.page(id, pageLinkDialog);
          }
          if (!dlg?.linkFocused) await cannot('The Link box did not take the keyboard');
          await selectInBox(api, id, 'The Link box', { erase: true });
        }
        await api.insertText(id, String(a.link));
        if (!dlg?.open) await api.keys(id, 'Enter');
        else {
          // Apply, not Enter: while the box's own suggestions are up, Enter closes it with
          // nothing linked.
          const gone = (ms) => until(api, id, pageLinkDialog, (d) => !d?.open, ms);
          const d = await linkBoxStill(api, id, (v) => (v.applyDisabled || v.applyCovered ? null : v.apply));
          if (d?.still) await clickFound(api, id, d.apply);
          else if (d?.open) await api.keys(id, 'Enter');
          if (!(await gone(1500))) {
            await api.keys(id, 'Escape');
            throw new Error(`The link dialog did not apply "${clip(a.link, 60)}".${done.length ? ` Already done: ${done.join(', ')}.` : ''}`);
          }
          // Docs underlines what it links.
          if (a.underline !== false && (await api.page(id, pagePressed, ['Underline'])) != null && !(await until(api, id, pagePressed, (v) => v === true, 1200, ['Underline']))) {
            throw new Error(`The link box closed, but the text did not become a link to "${clip(a.link, 60)}".${done.length ? ` Already done: ${done.join(', ')}.` : ''}`);
          }
        }
        done.push(`link → ${clip(a.link, 60)}`);
      }
      // Toolbar settings last: keyboard shortcuts above need the caret in the document.
      // A failure here keeps what already worked in the message.
      const step = async (f) => {
        try { done.push(await f()); }
        catch (e) { markEdited(api); await closeMenus(api, id).catch(() => {}); throw new Error(`${e.message}${done.length ? ` Already done: ${done.join(', ')}.` : ''}`); }
      };
      if (a.font) await step(async () => `${await setFont(api, id, a.font)} ${a.font}`);
      if (a.size) await step(async () => { await setSize(api, id, a.size); return `size ${a.size}`; });
      if (a.color) await step(async () => `color ${await setColor(api, id, 'Text color', a.color)}`);
      if (a.highlight) await step(async () => `highlight ${await setColor(api, id, 'Highlight color', a.highlight)}`);
      // Hand the keyboard back to the document for whatever runs next.
      if (a.font || a.size || a.color || a.highlight) await focusDoc(api, id);
      markEdited(api);
      // Check the toolbar against what was asked, so the result can be trusted without a re-read.
      if (a.font) {
        const shown = await api.page(id, pageToolbar, ['Font']);
        if (shown && !(await toolbarIs(api, id, 'Font', a.font))) throw new Error(`The font box shows "${shown}", not ${a.font}. Already done: ${done.join(', ')}.`);
      }
      return attachExpect({ text: `Done: ${done.join(', ') || 'nothing to change'}. Style, bold/italic/underline, font and size were checked against the toolbar.`, label: `Formatted${a.text ? ` “${clip(a.text, 30)}”` : ''}` });
    }

    case 'gdocs_comment': {
      const out = [];
      if (a.comment) {
        if (!a.text) throw new Error('A new comment needs text (the passage to anchor it to).');
        const m = await select(api, id, a.text, a.occurrence, 'select', { strict: true, where: a.in });
        await api.keys(id, `${M}+Alt+m`);
        await fieldOpened(api, id, 'The comment box');
        // An @mention opens a people picker that covers the Post button; pick the person
        // from it so the mention becomes a real chip (and the picker closes).
        const mentions = [];
        const plainMentions = [];
        for (const part of String(a.comment).split(/(@[^\s@]+(?:@[^\s,;:!?)]+)?)/)) {
          if (!part) continue;
          if (!part.startsWith('@')) { await api.insertText(id, part); continue; }
          const who = part.replace(/[.,;:!?)]+$/, '');
          await api.insertText(id, who);
          await api.keys(id, 'Space Backspace');
          const opt = await until(api, id, pageMentionOption, Boolean, 1500, [who]);
          if (opt) { await clickFound(api, id, opt); await sleep(150); mentions.push(who); }
          else plainMentions.push(who);
          if (part.length > who.length) await api.insertText(id, part.slice(who.length));
        }
        // Docs enables the "Post Comment" button on key events, which inserted text doesn't send.
        await api.keys(id, 'Space Backspace');
        await sleep(100);
        typedDrafts.set(id, String(a.comment));
        const closed = await postDraft(api, id);
        if (!closed) {
          const draft = await api.page(id, pageCommentDraft);
          const dlg = await api.page(id, pageDialogText);
          throw new Error(`The comment did not post (still open in draft: "${clip(draft?.boxText || a.comment, 60)}")${dlg ? `. A dialog is open: "${dlg}"` : ''}.`);
        }
        await sleep(150);
        const dlg = await api.page(id, pageDialogText);
        postedComments.push({ tab: id, comment: String(a.comment), text: String(a.text), occurrence: a.occurrence });
        if (postedComments.length > 50) postedComments.shift();
        const mentionNote = [
          mentions.length ? `${mentions.join(', ')} picked from the people list (mention chip)` : '',
          plainMentions.length ? `${plainMentions.join(', ')} stayed plain text (no matching contact in people list)` : '',
          noAccess ? 'the person mentioned can’t open this document, and was not given access' : '',
        ].filter(Boolean).join('; ');
        out.push(`Commented on “${clip(a.text, 40)}” (${m}): "${clip(a.comment, 80)}"${mentionNote ? ` — ${mentionNote}` : ''}.${dlg ? ` A dialog opened after posting: "${dlg}" — answer it.` : ''}`);
      }
      if (a.reply || a.resolve) {
        // The thread: one named by its comment text, else the comment just added.
        const thread = a.thread || a.comment;
        if (!thread) throw new Error('reply/resolve need thread (words from that comment).');
        await closeMenus(api, id);
        const card = async () => { const c = await api.page(id, pageCard, [thread]); if (c?.err) throw new Error(c.err); return c; };
        // Docs only draws cards near the visible page: go to the anchored passage first when given.
        if (!a.comment && a.text) { await select(api, id, a.text, a.occurrence, 'select', { map: false }); await api.cs(id, 'quiet', 60, 400); }
        else if (!a.comment) {
          // A thread this panel started: its passage is known, so go there (the text may have changed since).
          const known = anchorOf(id, thread);
          if (known && !(await api.page(id, pageCard, [thread]))?.head) {
            try { await select(api, id, known.text, known.occurrence, 'select', { map: false }); await api.cs(id, 'quiet', 60, 400); } catch {}
          }
        }
        let c = (a.comment ? await until(api, id, pageCard, (v) => v && !v.err, 1500, [thread]) : null) || await api.page(id, pageCard, [thread]);
        // A draft this tool typed that never posted (a picker had covered the button): post it now.
        if (c?.err && /unposted draft/.test(c.err)) {
          const box = (await api.page(id, pageCommentDraft))?.boxText || '';
          // Around mentions, which the people picker turns into names.
          const w = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
          const typed = (typedDrafts.get(id) || '').split(/@\S*/).map(w).filter(Boolean);
          if (typed.length && typed.every((t) => w(box).includes(t)) && await postDraft(api, id)) {
            out.push('Posted the comment draft that was still open.');
            c = await until(api, id, pageCard, (v) => v && !v.err, 1500, [thread]) || await api.page(id, pageCard, [thread]);
          }
        }
        // Not drawn: the export says which passage the thread is on. Go there and look again.
        if (c?.err && /^No comment card/.test(c.err)) {
          const spot = commentAnchor((await exportDoc(api, id, 'html', 1).catch(() => null))?.body, thread);
          if (spot) {
            try { await select(api, id, spot, 1, 'select', { map: false }); await api.cs(id, 'quiet', 60, 400); } catch {}
            c = await until(api, id, pageCard, (v) => v && !v.err, 1200, [thread]) || c;
          }
        }
        if (c?.err) {
          if (/^No comment card/.test(c.err) && !a.text) throw new Error(`${c.err} Cards are drawn only near the visible part of the document: pass text = the passage the comment is on, so the tool goes there first.`);
          throw new Error(c.err);
        }
        // Clicking the card makes it the active thread, which shows its reply box and buttons.
        await clickFound(api, id, c.head);
        await api.cs(id, 'quiet', 60, 400);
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
      markEdited(api);
      return { text: out.join(' '), label: a.comment ? `Commented on “${clip(a.text, 30)}”` : a.resolve ? 'Resolved comment' : 'Replied to comment' };
    }

    case 'gdocs_rename': {
      const wantTitle = a.title != null && String(a.title).trim() !== '' ? String(a.title).trim() : null;
      const wantVersion = a.version_name != null && String(a.version_name).trim() !== '' ? String(a.version_name).trim() : null;
      if (!wantTitle && !wantVersion) throw new Error('gdocs_rename needs title and/or version_name.');
      const out = [];
      if (wantTitle) {
        const box = await api.page(id, pageTitleBox);
        if (!box) throw new Error('Could not find the title box.');
        if ((await api.page(id, pageState))?.title === wantTitle && !wantVersion) return { text: `The document is already named “${wantTitle}”.`, label: `Already “${clip(wantTitle, 40)}”` };
        await api.click(id, box.x, box.y);
        await sleep(80);
        await selectInBox(api, id, 'The title box');
        await typeKeys(api, id, wantTitle);
        await api.keys(id, 'Enter');
        await focusDoc(api, id);
        const ok = await until(api, id, pageState, (s) => s?.title === wantTitle, 2500);
        if (!ok) throw new Error(`Docs did not keep the title (it shows "${(await api.page(id, pageState))?.title}"). Rename it from Drive instead: ${api.agent.lockedTabId != null ? 'navigate' : 'tab_open'} https://drive.google.com/file/d/${(tab.url.match(/\/d\/([\w-]+)/) || [])[1]}/view, click "Rename", type, OK.`);
        out.push(`Renamed the document to “${wantTitle}” (checked)`);
      }
      if (wantVersion) {
        await closeMenus(api, id);
        await focusDoc(api, id);
        try {
          await api.exec('menu', { path: ['File', 'Version history', 'Name current version'], tab_id: id });
        } catch {
          await closeMenus(api, id).catch(() => {});
          await run('gdocs_command', { tab_id: id, query: 'Name current version', pick: 'Name current version', quiet: true }, api);
        }
        const dlg = await until(api, id, pageNameVersionDialog, (d) => d?.open, 2000);
        if (!dlg?.open || !dlg.input) {
          await closeMenus(api, id).catch(() => {});
          throw new Error(`The "Name current version" dialog did not open.${out.length ? ` Already done: ${out.join('; ')}.` : ''}`);
        }
        const prevName = dlg.input.value;
        await clickFound(api, id, dlg.input);
        await sleep(60);
        await selectInBox(api, id, 'The version name box', { erase: true });
        await api.insertText(id, wantVersion);
        await sleep(80);
        const dlg2 = await api.page(id, pageNameVersionDialog).catch(() => dlg);
        if (dlg2?.save) await clickFound(api, id, dlg2.save);
        else await api.keys(id, 'Enter');
        const closed = await until(api, id, pageNameVersionDialog, (d) => !d?.open, 2000);
        if (!closed) {
          await api.keys(id, 'Escape').catch(() => {});
          throw new Error(`The "Name current version" dialog did not close after saving "${clip(wantVersion, 40)}".${out.length ? ` Already done: ${out.join('; ')}.` : ''}`);
        }
        out.push(prevName && prevName !== wantVersion
          ? `Renamed current version from “${prevName}” to “${wantVersion}” (via "${dlg.title}" dialog, saved)`
          : `Named current version “${wantVersion}” (via "${dlg.title}" dialog, saved)`);
      }
      return {
        text: `${out.join('. ')}.`,
        label: wantVersion && !wantTitle ? `Named version “${clip(wantVersion, 30)}”` : `Renamed to “${clip(wantTitle || wantVersion, 30)}”`,
      };
    }

    case 'gdocs_equation': {
      if (a.after) await select(api, id, a.after, a.occurrence, 'end', { strict: true });
      else { await closeMenus(api, id); await focusDoc(api, id); }
      // The equation toolbar's "New equation" button inserts one at the cursor.
      let btn = await findLabel(api, id, 'New equation', ['button']);
      if (!btn) {
        // Insert › Equation adds an equation at the cursor and shows the toolbar (this
        // worked in a run where the menu search and the toolbar route both failed).
        try { await api.exec('menu', { path: ['Insert', 'Equation'], tab_id: id }); btn = { inserted: true }; }
        catch { await closeMenus(api, id); }
      }
      if (!btn) {
        await openMenuSearch(api, id);
        await api.insertText(id, 'equation');
        const show = await findLabel(api, id, 'Show equation toolbar', ITEM_ROLES, { wait: 1500 });
        if (show) {
          await clickFound(api, id, show);
          btn = await findLabel(api, id, 'New equation', ['button'], { wait: 1500 });
        } else {
          // No toolbar item listed (one run failed here, then worked a minute later):
          // Insert › Equation adds one at the cursor and opens the toolbar itself.
          const ins = await findLabel(api, id, 'Equation', ITEM_ROLES, { wait: 300, exact: true });
          if (ins) { await clickFound(api, id, ins); btn = { inserted: true }; } else await api.keys(id, 'Escape');
        }
      }
      if (!btn) throw new Error('Could not open the equation toolbar (View › Show equation toolbar).');
      if (!btn.inserted) await clickFound(api, id, btn);
      await sleep(250);
      // The equation box drops keys sent too fast, so type with gaps. ^ and _ start a
      // super/subscript; \\name followed by a space inserts a symbol (\\alpha, \\sum).
      await typeKeys(api, id, a.equation, 90);
      await sleep(200);
      await api.keys(id, 'Escape');
      markEdited(api);
      return { text: `Inserted an equation and typed “${clip(a.equation, 60)}”${a.after ? ` after “${clip(a.after, 30)}”` : ''}. gdocs_read format:"pages" (or "audit") reads the rendered equation from the PDF export.`, label: 'Inserted equation' };
    }

    case 'gdocs_mode': {
      const want = String(a.mode || '').toLowerCase();
      const k = { editing: 'z', suggesting: 'x', viewing: 'c' }[want];
      if (!k) throw new Error('mode: editing, suggesting or viewing');
      const matchesMode = (m) => !!m && String(m).toLowerCase().includes(want);
      await focusDoc(api, id);
      await api.keys(id, `${M}+Alt+Shift+${k}`);
      await sleep(250);
      let st = await api.page(id, pageState);
      if (st?.mode && !matchesMode(st.mode)) {
        await focusDoc(api, id);
        await api.keys(id, `${M}+Alt+Shift+${k}`);
        await sleep(300);
        st = await api.page(id, pageState);
      }
      if (st?.mode && !matchesMode(st.mode)) {
        throw new Error(`Tried to switch to ${want} mode, but the toolbar still shows "${st.mode}".`);
      }
      return { text: `Switched to ${a.mode} mode${st?.mode ? ` (toolbar shows "${st.mode}")` : ''}.`, label: `${a.mode[0].toUpperCase()}${a.mode.slice(1)} mode` };
    }

    case 'gdocs_table': {
      const t = Math.max(1, Math.round(+a.table || 1));
      const action = a.action || (a.cells ? 'set' : '');
      const cells = Array.isArray(a.cells) ? a.cells : [];
      let lastHtml = '';
      const cellAt = (grid, r, c) => {
        const rr = grid?.[r - 1] || [];
        const vIdx = rr.findIndex((x) => x.vcol === c);
        if (vIdx >= 0) return { cell: rr[vIdx], idx: vIdx };
        if (rr.every((x) => x.vcol == null) && rr[c - 1]) return { cell: rr[c - 1], idx: c - 1 };
        return { cell: null, idx: -1 };
      };
      const exported = async () => {
        const r = await exportDoc(api, id, 'html');
        if (!r?.body) throw new Error(`Could not export the document (${r?.err || 'no response'}).`);
        lastHtml = r.body;
        return docBlocks(r.body);
      };
      // Put the caret in a cell (its text selected when it has some).
      const goTo = async (model, row, col, how) => {
        const route = cellRoute(model, t, row, col, how);
        await select(api, id, route.find, route.occurrence, route.select ? 'select' : 'start', { map: false });
        if (route.tabs) await api.keys(id, `${route.tabs > 0 ? 'Tab' : 'Shift+Tab'}${Math.abs(route.tabs) > 1 ? `*${Math.abs(route.tabs)}` : ''}`);
        return route;
      };
      // Rewrite 1..N cells on the given table model, including multi-paragraph cells
      // (such as a newly merged cell combining two cells' paragraphs).
      const setCellsOnModel = async (curModel, targetCells) => {
        const canMulti = (m, r, c) => {
          const { cell } = cellAt(m.tables[t - 1], r, c);
          if (!cell || cell.nested) return false;
          const nonEmpty = (cell.paras || []).filter(Boolean);
          return nonEmpty.length > 1 && nonEmpty.every((p) => p.length <= 120);
        };
        for (const c of targetCells) {
          if (!canMulti(curModel, +c.row, +c.col)) cellRoute(curModel, t, +c.row, +c.col);
        }
        const done = [];
        for (const c of targetCells) {
          const r = +c.row, colN = +c.col;
          const { cell, idx: colIdx } = cellAt(curModel.tables[t - 1], r, colN);
          const lines = String(c.text ?? '').split('\n');
          if (cell && (cell.paras || []).length > 1) {
            // Delete trailing paragraphs bottom-up inside the cell, then replace paragraph 0.
            const cellBlocks = curModel.blocks.map((b, i) => ({ ...b, i })).filter((b) => b.table === t && b.r === r - 1 && b.c === colIdx);
            for (let pi = cellBlocks.length - 1; pi >= 1; pi--) {
              const b = cellBlocks[pi];
              if (b.text) {
                await select(api, id, b.text, occurrenceOf(curModel.blocks, b.text, b.i), 'select', { map: false });
                await api.keys(id, 'Backspace Backspace');
              }
            }
            const first = cellBlocks.find((b) => b.text);
            if (first) {
              await select(api, id, first.text, occurrenceOf(curModel.blocks, first.text, first.i), 'select', { map: false });
              if (!lines.join('')) await api.keys(id, 'Backspace');
            }
          } else {
            const route = await goTo(curModel, r, colN);
            if (!lines.join('') && route.select) await api.keys(id, 'Backspace');
          }
          for (let k = 0; k < lines.length; k++) {
            if (k) await api.keys(id, 'Enter');
            if (lines[k]) await api.insertText(id, lines[k]);
          }
          markEdited(api);
          if (cell) {
            cell.paras = lines.map(norm);
            curModel = { tables: curModel.tables, blocks: curModel.blocks.filter((b) => !(b.table === t && b.r === r - 1 && b.c === colIdx)) };
            const after = curModel.blocks.findIndex((b) => b.table === t && (b.r > r - 1 || (b.r === r - 1 && b.c > colIdx)));
            curModel.blocks.splice(after < 0 ? curModel.blocks.length : after, 0, ...cell.paras.map((text) => ({ text, table: t, r: r - 1, c: colIdx })));
          }
          done.push(`r${r}c${colN}`);
        }
        await sleep(400);
        const check = await exported();
        const grid = check.tables[t - 1] || [];
        const wrong = targetCells.filter((c) => {
          const got = cellAt(grid, +c.row, +c.col).cell;
          return norm((got?.paras || []).join(' ')) !== norm(String(c.text ?? '').replace(/\n/g, ' '));
        }).map((c) => {
          const got = cellAt(grid, +c.row, +c.col).cell;
          return `r${c.row}c${c.col} shows “${clip((got?.paras || []).join(' / '), 60)}”`;
        });
        if (wrong.length) throw new Error(`Typed into ${done.join(', ')} of table ${t}, but the export shows: ${wrong.join('; ')}.`);
        return { done, check };
      };
      const wait = 400 - (Date.now() - lastEdit);
      if (wait > 0) await sleep(wait);
      let model = await exported();
      if (action === 'set') {
        if (!cells.length || cells.length > 100) throw new Error('set needs cells: 1–100 [{col, row, text}] entries. Nothing was changed.');
        const { done } = await setCellsOnModel(model, cells);
        return attachExpect({ text: `Set ${cells.length} cell${cells.length === 1 ? '' : 's'} of table ${t} (${done.join(', ')}); checked against the export.`, label: `Edited table ${t}` });
      }
      const row = Math.max(1, Math.round(+a.row || 1)), col = Math.max(1, Math.round(+a.col || 1));
      const before = model.tables[t - 1];
      if (!before) throw new Error(`Table ${t} does not exist (document has ${model.tables.length}). Nothing was changed.`);
      const maxCols = Math.max(0, ...before.map((r) => r.length));

      // Select the cells (r1, c1) through (r2, c2). Find, and Tab into a cell, leave its text selected
      // with the moving end at the start, so go to the text's end first (an empty cell is there
      // already). Then one Shift+ArrowRight selects the cell itself, and each one more adds a column.
      // more: presses added after a try that took too few columns (or, negative, too many).
      const selectRange = async (r1, c1, r2, c2, more = 0) => {
        await goTo(model, r1, c1, { anywhere: true });
        const dr = Math.max(0, r2 - r1);
        const dc = Math.max(0, c2 - c1);
        if ((cellAt(model.tables[t - 1], r1, c1).cell?.paras || []).some(Boolean)) await api.keys(id, 'ArrowRight');
        const steps = (dc ? 1 + dc : 0) + more;
        if (steps > 0) await api.keys(id, `Shift+ArrowRight${steps > 1 ? `*${steps}` : ''}`);
        if (dr) await api.keys(id, `Shift+ArrowDown${dr > 1 ? `*${dr}` : ''}`);
        await sleep(120);
      };

      if (action === 'merge' || action === 'unmerge') {
        const r2 = a.end_row != null ? Math.max(row, Math.round(+a.end_row)) : row;
        const c2 = a.end_col != null ? Math.max(col, Math.round(+a.end_col)) : col;
        if (action === 'merge' && r2 === row && c2 === col) {
          throw new Error('merge needs end_row and/or end_col defining at least 2 cells. Nothing was changed.');
        }
        const cmd = action === 'merge' ? 'Merge cells' : 'Unmerge cells';
        const runTableCmd = async () => {
          try {
            await run('gdocs_command', { tab_id: id, query: cmd, pick: cmd, quiet: true }, api);
          } catch (cmdErr) {
            try {
              await api.exec('menu', { path: ['Format', 'Table', cmd], tab_id: id });
            } catch {
              throw cmdErr;
            }
          }
        };
        if (action === 'merge') {
          const postCells = cells.length ? cells : (a.text != null ? [{ row, col, text: String(a.text) }] : []);
          const wantCols = c2 - col + 1, wantRows = r2 - row + 1, area = wantRows * wantCols;
          const existing = cellAt(before, row, col).cell;
          const alreadyMerged = existing && existing.span === area
            && (existing.colspan == null || existing.colspan === wantCols)
            && (existing.rowspan == null || existing.rowspan === wantRows);
          if (alreadyMerged) {
            let rewriteNote = '';
            let finalCell = existing;
            if (postCells.length) {
              const { done, check } = await setCellsOnModel(model, postCells);
              finalCell = cellAt(check.tables[t - 1], row, col).cell || existing;
              rewriteNote = ` and set ${done.join(', ')}`;
            }
            const cellTxt = (finalCell?.paras || []).filter(Boolean).join(' ⏎ ');
            return attachExpect({
              text: `Table ${t} r${row}c${col}..r${r2}c${c2} is already merged (colspan ${wantCols}, rowspan ${wantRows})${rewriteNote}; checked in the export. Cell r${row}c${col} text: "${clip(cellTxt, 100)}".`,
              label: `${cmd} (table ${t}, already merged)`,
            });
          }
          await selectRange(row, col, r2, c2);
          await runTableCmd();
          markEdited(api);
          await saved(api, id);
          let exportErr = '';
          const readAfter = async () => {
            try { return await exported(); }
            catch (e) {
              exportErr = e.message;
              await sleep(1000);
              try { return await exported(); } catch (e2) { exportErr = e2.message; return null; }
            }
          };
          let afterModel = await readAfter();
          let now = afterModel?.tables?.[t - 1];
          if (now === undefined) {
            return {
              text: `${cmd} on table ${t} (r${row}c${col}..r${r2}c${c2}); outcome not verified (export unavailable: ${exportErr || 'no response'} — left in place, gdocs_read to check).`,
              label: `${cmd} (table ${t})`,
            };
          }
          let bad = mergeCheck(before, now, row, col, r2, c2);
          // The export can be a moment behind the document.
          const settled = async () => {
            for (let k = 0; k < 2 && bad === 'the table is unchanged'; k++) {
              await sleep(900);
              invalidateExportCache(api);
              afterModel = await readAfter();
              now = afterModel?.tables?.[t - 1];
              bad = now === undefined ? '' : mergeCheck(before, now, row, col, r2, c2);
            }
          };
          await settled();
          // Too few or too many columns taken: undone, then selected again by what the last try got.
          for (let more = 0, tries = 0; bad && tries < 2; tries++) {
            const got = cellAt(now, row, col).cell;
            if (bad !== 'the table is unchanged') {
              await focusDoc(api, id);
              await api.keys(id, `${M}+z`);
              markEdited(api);
              await saved(api, id);
            }
            const off = wantCols - (got?.colspan ?? 1);
            if (!got || !off) break;
            more += off;
            await selectRange(row, col, r2, c2, more);
            await runTableCmd();
            markEdited(api);
            await saved(api, id);
            afterModel = await readAfter();
            now = afterModel?.tables?.[t - 1];
            bad = now === undefined ? '' : mergeCheck(before, now, row, col, r2, c2);
            await settled();
          }
          if (bad) {
            const changed = bad !== 'the table is unchanged';
            if (changed) { await focusDoc(api, id); await api.keys(id, `${M}+z`); markEdited(api); }
            throw new Error(`${cmd} on table ${t} r${row}c${col}..r${r2}c${c2} did not merge that range: ${bad}.${changed ? ` Undone (${M}+Z).` : ''} gdocs_read to check the table, then try once more.`);
          }
          let rewriteNote = '';
          let finalGrid = now;
          if (postCells.length && afterModel) {
            const { done, check } = await setCellsOnModel(afterModel, postCells);
            finalGrid = check.tables[t - 1] || now;
            rewriteNote = ` and set ${done.join(', ')}`;
          }
          const mergedCell = cellAt(finalGrid, row, col).cell;
          const mergedParas = (mergedCell?.paras || []).filter(Boolean);
          const mergedTxt = mergedParas.join(' ⏎ ');
          const multiWarn = !postCells.length && mergedParas.length > 1
            ? ` (contains ${mergedParas.length} combined paragraphs — pass cells:[{row:${row},col:${col},text:"…"}] or text:"…" to rewrite cleanly)`
            : '';
          return attachExpect({
            text: `${cmd} on table ${t} (r${row}c${col}..r${r2}c${c2})${rewriteNote}; checked in the export. Cell r${row}c${col} text: "${clip(mergedTxt, 100)}"${multiWarn}.`,
            label: `${cmd} (table ${t})`,
          });
        }
        await goTo(model, row, col, { anywhere: true });
        await runTableCmd();
        markEdited(api);
        await saved(api, id);
        const now = (await exported().catch(() => null))?.tables?.[t - 1];
        let check = '';
        if (now) {
          const spanOf = (g) => {
            const rr = g?.[row - 1] || [];
            const cell = rr.find((c) => c.vcol === col) || (rr.every((c) => c.vcol == null) ? rr[col - 1] : null);
            return cell?.span ?? 1;
          };
          if (spanOf(now) >= spanOf(before) && spanOf(before) > 1) throw new Error(`Unmerge cells ran, but r${row}c${col} of table ${t} still spans ${spanOf(now)} cells.`);
          check = '; checked in the export';
        }
        return {
          text: `${cmd} on table ${t} (r${row}c${col})${check}.`,
          label: `${cmd} (table ${t})`,
        };
      }

      if (action === 'format') {
        const scope = String(a.scope || 'cell').toLowerCase();
        if (!['cell', 'row', 'column', 'table'].includes(scope)) {
          throw new Error('gdocs_table format scope must be cell, row, column, or table. Nothing was changed.');
        }
        const r1 = scope === 'column' || scope === 'table' ? 1 : row;
        const c1 = scope === 'row' || scope === 'table' ? 1 : col;
        const r2 = scope === 'column' || scope === 'table' ? before.length : (a.end_row ? Math.round(+a.end_row) : row);
        const c2 = scope === 'row' || scope === 'table' ? maxCols : (a.end_col ? Math.round(+a.end_col) : col);
        const fmtKeys = ['align', 'bold', 'color', 'font', 'highlight', 'italic', 'size', 'underline'];
        const fmtArgs = {};
        for (const k of fmtKeys) if (a[k] != null) fmtArgs[k] = a[k];
        const textFmt = Object.keys(fmtArgs).length > 0;
        if (!textFmt && !a.background) throw new Error('gdocs_table format needs background and/or text formatting attributes (bold, color, font, size, align, etc.). Nothing was changed.');
        if (a.background && !/^(none|clear|transparent|off)$/i.test(String(a.background).trim())) toHex(a.background);
        // One cell at a time, each found by its own text, so nothing outside the range is
        // touched. In 1.25.0 a Shift+Arrow selection of row 1 bolded the whole table, and
        // turning row 2 back off reached into the next heading ("Bold did not turn off": 17 rounds).
        const cells = [];
        for (let r = r1; r <= Math.min(r2, before.length); r++) {
          for (let c = c1; c <= Math.min(c2, before[r - 1].length); c++) cells.push([r, c]);
        }
        if (!cells.length) throw new Error(`Table ${t} has no cells in r${r1}c${c1}..r${r2}c${c2} (it is ${before.length}×${maxCols}). Nothing was changed.`);
        const looksBefore = typeof DOMParser !== 'undefined' && lastHtml ? cellLooks(lastHtml, t) : null;
        const blocksOf = (r, c) => model.blocks.map((b, i) => ({ ...b, i })).filter((b) => b.table === t && b.r === r - 1 && b.c === c - 1 && b.text);
        const empty = [];
        let sheet = false;
        // Docs renamed Table properties to Table options (a side sheet). The menu search
        // doesn't list it with cells selected, so it goes through Format › Table; older
        // builds still have the old name in the search. The sheet is reused while it stays open.
        const background = async () => {
          if (!(sheet && (await findLabel(api, id, 'Cell background color', ['button', 'listbox', 'combobox'], { wait: 150 })))) {
            try { await api.exec('menu', { path: ['Format', 'Table', 'Table options'], tab_id: id }); }
            catch (e) {
              await closeMenus(api, id);
              try { await run('gdocs_command', { tab_id: id, query: 'Table properties', pick: 'Table properties', quiet: true }, api); }
              catch { throw new Error(`Could not open Format › Table › Table options: ${e.message}`); }
            }
            sheet = true;
            await sleep(250);
            if (!(await findLabel(api, id, 'Cell background color', ['button', 'listbox', 'combobox'], { wait: 200, offscreen: true }))) {
              const colorSec = await findLabel(api, id, 'Color', ['button', 'tab', 'heading'], { wait: 600, offscreen: true });
              if (colorSec) { await clickFound(api, id, colorSec); await sleep(150); }
            }
          }
          await setColor(api, id, 'Cell background color', a.background);
        };
        try {
          for (const [r, c] of cells) {
            const bl = blocksOf(r, c);
            if (!bl.length) empty.push(`r${r}c${c}`);
            // Apply background before textFmt so a color-picker failure on cell 1 leaves nothing mutated.
            if (a.background) {
              if (bl.length) await select(api, id, bl[0].text, occurrenceOf(model.blocks, bl[0].text, bl[0].i), 'select', { map: false });
              else await goTo(model, r, c);
              await background();
            }
            if (textFmt) {
              for (const b of bl) {
                await select(api, id, b.text, occurrenceOf(model.blocks, b.text, b.i), 'select', { map: false });
                await run('gdocs_format', { ...fmtArgs, tab_id: id }, api);
              }
            }
            markEdited(api);
          }
        } finally {
          if (sheet) { const close = await findLabel(api, id, 'Close side sheet', ['button'], { wait: 300 }).catch(() => null); if (close) await clickFound(api, id, close); }
        }
        // Read back: bold/italic/underline and background per cell, inside the range and out.
        const range = `r${r1}c${c1}${r2 !== r1 || c2 !== c1 ? `..r${r2}c${c2}` : ''}`;
        const applied = [...(textFmt ? [Object.keys(fmtArgs).join(', ')] : []), ...(a.background ? [`background=${a.background}`] : [])];
        let checkNote = '';
        if (looksBefore) {
          await saved(api, id);
          await exported().catch(() => null);
          const after = cellLooks(lastHtml, t);
          const wantBg = a.background ? (/^(none|clear|transparent|off)$/i.test(String(a.background).trim()) ? '' : toHex(a.background).replace(/^#ffffff$/i, '')) : null; // white reads as no background
          const keys = ['bold', 'italic', 'underline'].filter((k) => a[k] != null);
          const wrong = [], spill = [];
          after?.forEach((row, ri) => row.forEach((cell, ci) => {
            const r = ri + 1, c = ci + 1, inside = cells.some(([x, y]) => x === r && y === c), was = looksBefore[ri]?.[ci];
            for (const k of keys) {
              if (inside && cell.text && cell[k] !== !!a[k]) wrong.push(`r${r}c${c} is ${cell[k] ? '' : 'not '}${k}`);
              if (!inside && was && was[k] !== cell[k]) spill.push(`r${r}c${c} turned ${cell[k] ? '' : 'not '}${k}`);
            }
            if (wantBg != null) {
              if (inside && cell.bg !== wantBg) wrong.push(`r${r}c${c} background ${cell.bg || 'none'}`);
              if (!inside && was && was.bg !== cell.bg) spill.push(`r${r}c${c} background became ${cell.bg || 'none'}`);
            }
          }));
          if (!after) wrong.push('the table is no longer in the export');
          if (wrong.length || spill.length) {
            throw new Error(`Formatted table ${t} ${scope} (${range}) cell by cell, but the export shows: ${[...wrong, ...spill].slice(0, 12).join('; ')}.`);
          }
          if (keys.length || wantBg != null) checkNote = ` ${[...keys, ...(wantBg != null ? ['background'] : [])].join(', ')} checked in the export for every cell${spill.length ? '' : ', and nothing outside the range changed'}.`;
        }
        return {
          text: `Formatted table ${t} ${scope} (${range}), ${cells.length} cell${cells.length === 1 ? '' : 's'} one by one: ${applied.join('; ')}.${empty.length && textFmt ? ` Empty cells (no text to format): ${empty.join(', ')}.` : ''}${checkNote}`,
          label: `Formatted table ${t}`,
        };
      }

      const command = TABLE_COMMANDS[action];
      if (!command) throw new Error(`Unknown table action "${action}". Use set, format, merge, unmerge, ${Object.keys(TABLE_COMMANDS).join(', ')}. Nothing was changed.`);
      const count = action === 'delete_table' ? 1 : Math.max(1, Math.min(20, Math.round(+a.count || 1)));
      await goTo(model, row, col, { anywhere: true });
      let ran;
      for (let i = 0; i < count; i++) {
        ran = await run('gdocs_command', { tab_id: id, query: command, quiet: true }, api);
        if (i < count - 1) await sleep(150);
      }
      await sleep(400);
      const now = (await exported()).tables;
      const size = (g) => (g ? `${g.length}×${Math.max(0, ...g.map((r) => r.length))}` : 'gone');
      const unit = { insert_row_above: [1, 0], insert_row_below: [1, 0], insert_column_left: [0, 1], insert_column_right: [0, 1], delete_row: [-1, 0], delete_column: [0, -1] }[action];
      const want = unit ? [unit[0] * count, unit[1] * count] : null;
      const g = action === 'delete_table' ? null : now[t - 1];
      const ok = action === 'delete_table' ? now.length === model.tables.length - 1
        : g && g.length === before.length + want[0] && Math.max(...g.map((r) => r.length)) === Math.max(...before.map((r) => r.length)) + want[1];
      if (!ok) throw new Error(`${ran.text}, but table ${t} went from ${size(before)} to ${size(action === 'delete_table' ? now[t - 1] : g)} instead.`);
      if (action === 'delete_table') {
        const rowPreview = (tb) => (tb?.[0] || []).map((c) => clip((c.paras || []).join(' '), 24) || '∅').join(' | ');
        const left = now.length
          ? ` Remaining tables: ${now.map((tb, idx) => `Table ${idx + 1} (${size(tb)}, row 1: "${rowPreview(tb)}")`).join('; ')}.`
          : ' No tables remain in the document.';
        return { text: `Deleted table ${t} (${size(before)}, row 1: "${rowPreview(before)}").${left}`, label: `Delete table (table ${t})` };
      }
      return { text: `${command}${count > 1 ? ` ×${count}` : ''} at r${row}c${col} of table ${t}: ${size(before)} → ${size(g)}.`, label: `${command} (table ${t})` };
    }

    case 'gdocs_share': return shareFile(name, a, api, id, { before: () => closeMenus(api, id), after: () => focusDoc(api, id) });

    case 'gdocs_command': {
      // Atomic Find & Replace mode: open Find and replace, report exact replacement count, and close cleanly.
      if (a.find != null && a.replace_with != null) {
        const needle = String(a.find);
        const repl = String(a.replace_with);
        if (!needle) throw new Error('gdocs_command find must be non-empty. Nothing was changed.');
        const replaceAll = a.replace_all !== false;
        await closeMenus(api, id);
        await focusDoc(api, id);
        await api.keys(id, MAC ? 'Meta+Shift+h' : 'Control+h');
        let dlg = await until(api, id, pageFindReplaceDialog, (d) => d?.open, 1200);
        if (!dlg?.open) {
          try {
            await api.exec('menu', { path: ['Edit', 'Find and replace'], tab_id: id });
            dlg = await until(api, id, pageFindReplaceDialog, (d) => d?.open, 1200);
          } catch { await closeMenus(api, id).catch(() => {}); }
        }
        if (!dlg?.open || !dlg.find || !dlg.replace) {
          throw new Error('Could not open the Find and replace dialog. Nothing was changed.');
        }
        const closeFR = async () => {
          const cur = await api.page(id, pageFindReplaceDialog).catch(() => null);
          if (cur?.open) {
            if (cur.close) await clickFound(api, id, cur.close);
            else await api.keys(id, 'Escape');
            if (!(await until(api, id, pageFindReplaceDialog, (d) => !d?.open, 1200))) {
              await api.keys(id, 'Escape');
              await until(api, id, pageFindReplaceDialog, (d) => !d?.open, 800);
            }
          }
          await focusDoc(api, id).catch(() => {});
        };
        try {
          await clickFound(api, id, dlg.find);
          await selectInBox(api, id, 'The Find box', { erase: true });
          await api.insertText(id, needle);
          if (a.match_case != null && dlg.matchCase && dlg.matchCase.checked !== !!a.match_case) {
            await clickFound(api, id, dlg.matchCase);
            await sleep(80);
          }
          // Wait briefly for the match counter ("1 of N") to populate.
          let foundCount = null;
          for (let t = 0; t < 20; t++) {
            await sleep(50);
            dlg = await api.page(id, pageFindReplaceDialog);
            if (dlg?.count && (dlg.count.total > 0 || (dlg.count.total === 0 && t >= 5))) { foundCount = dlg.count.total; break; }
          }
          if (foundCount === 0) {
            await closeFR();
            return { text: `Find and replace: 0 occurrences of “${clip(needle, 40)}” found; nothing was replaced (dialog closed).`, label: 'Find & replace (0 matches)' };
          }
          await clickFound(api, id, dlg.replace);
          await selectInBox(api, id, 'The Replace with box', { erase: true });
          if (repl) await api.insertText(id, repl);
          await sleep(100);
          dlg = await api.page(id, pageFindReplaceDialog);
          const actionBtn = replaceAll ? dlg?.replaceAll : dlg?.replaceOne;
          if (!actionBtn || actionBtn.disabled) {
            await closeFR();
            return { text: `Find and replace: 0 replaceable occurrences of “${clip(needle, 40)}” (${replaceAll ? 'Replace all' : 'Replace'} was disabled; dialog closed).`, label: 'Find & replace (0 matches)' };
          }
          await clickFound(api, id, actionBtn);
          markEdited(api);
          // New text that holds the old ("victor" → "VICTOR", "cat" → "cats") is found again: those
          // are results, not leftovers.
          const again = repl.toLowerCase().split(needle.toLowerCase()).length - 1;
          await until(api, id, pageFindReplaceDialog, (d) => !d?.open || (d.count && d.count.total !== foundCount), again ? 500 : 1200);
          const afterDlg = await api.page(id, pageFindReplaceDialog).catch(() => null);
          const counted = afterDlg?.count?.total ?? 0, own = again && replaceAll && foundCount != null && counted === foundCount * again;
          const remCount = own ? 0 : counted;
          const replaced = foundCount != null ? (replaceAll ? Math.max(0, foundCount - remCount) : (remCount < foundCount ? 1 : 0)) : (replaceAll ? 'all' : 1);
          await closeFR();
          return {
            text: `Find and replace: replaced ${replaced} occurrence${replaced === 1 ? '' : 's'} of “${clip(needle, 40)}” with “${clip(repl, 40)}”${remCount > 0 ? ` (${remCount} remaining)` : ''} (dialog closed).${own ? ' The new text contains the old, so a count cannot confirm it: check with gdocs_read.' : ''}`,
            label: `Replaced ${replaced}× “${clip(needle, 24)}”`,
          };
        } catch (e) {
          await closeFR().catch(() => {});
          throw e;
        }
      }
      // Effect checks for the commands that leave something to check: "Ran option …" came back
      // for a table of contents and a bookmark that were never inserted (1.25.0: ~40 rounds).
      const label = String(a.pick || a.query || '');
      const kind = a.quiet ? '' : commandKind(label, typeof DOMParser !== 'undefined');
      let before = null, bmBefore = null, emptyStyledBefore = [];
      if (kind) {
        if (kind === 'bookmark') bmBefore = await api.page(id, pageBookmarkState).catch(() => null);
        await saved(api, id, 25);
        const r = await exportDoc(api, id, 'html', 2).catch(() => null);
        before = r?.body ? commandMeasure(kind, r.body) : null;
        if (r?.body && (kind === 'toc' || kind === 'hr' || kind === 'break')) {
          emptyStyledBefore = emptyStyledParagraphs(r.body);
        }
      }
      const dlgBefore = a.quiet || kind ? '' : await api.page(id, pageDialogText).catch(() => '');
      const ranText = await menuSearchRun(api, id, a);
      markEdited(api);
      if (a.quiet) return { text: ranText, label: `Ran “${clip(label, 40)}”` };
      if (!kind) {
        const dlg = await api.page(id, pageDialogText).catch(() => '');
        const note = dlg && dlg !== dlgBefore ? ` It opened: "${clip(dlg, 160)}".` : ' Not checked: the tool does not verify this command\'s effect, so look before relying on it.';
        return { text: ranText + note, label: `Ran “${clip(label, 40)}”` };
      }
      let lastAfterHtml = '';
      const verify = async () => {
        if (kind === 'bookmark') {
          const st = await until(api, id, pageBookmarkState, (s) => s && ((s.id && s.id !== bmBefore?.id) || (s.card && !bmBefore?.card)), 2000);
          if (st?.id && st.id !== bmBefore?.id) return { ok: true, id: st.id, card: st.card };
          await saved(api, id, 25);
          const r = await exportDoc(api, id, 'html', 2).catch(() => null);
          const fresh = r?.body && before ? commandMeasure(kind, r.body).filter((x) => !before.includes(x)) : [];
          if (fresh.length) return { ok: true, id: fresh[0], card: st?.card };
          return { ok: !!st?.card, card: !!st?.card };
        }
        await saved(api, id, 25);
        const r = await exportDoc(api, id, 'html', 2).catch(() => null);
        if (!r?.body || before == null) return { ok: null };
        lastAfterHtml = r.body;
        const after = commandMeasure(kind, r.body);
        return { ok: typeof after === 'number' ? after > before : after !== before, after };
      };
      let v = await verify();
      let retried = false;
      if (v.ok === false) {
        // The same item run from the keyboard (its result made active, then Enter): that route
        // inserted the table of contents the click had not.
        retried = await menuSearchEnter(api, id, label);
        if (retried) { await api.cs(id, 'quiet', 80, 700); markEdited(api); v = await verify(); }
      }
      const how = retried ? ' (the click did nothing; ran it again from the keyboard)' : '';
      if (v.ok === null) return { text: `${ranText} Not checked: the export could not be read to confirm it.`, label: `Ran “${clip(label, 40)}”` };
      if (!v.ok) {
        if (kind === 'update') return { text: `${ranText} The document did not change: the contents were already up to date.`, label: `Ran “${clip(label, 40)}”` };
        const hint = {
          bookmark: 'Select the heading\'s text (gdocs_select text, in:"heading", cursor "select") and run it again.',
          toc: 'Put the cursor at the end of a paragraph (gdocs_select cursor "end"), then run it again.',
        }[kind] || 'Check where the cursor is, then run it again.';
        throw new Error(`Ran "${label}"${how}, but nothing changed: ${{ bookmark: 'no bookmark appeared (the address has no #bookmark=, no bookmark card showed, the export has no new bookmark)', toc: 'the export has no new table of contents', hr: 'the export has no new horizontal line', break: 'the export has no new page break' }[kind] || 'the export is the same as before'}. ${hint}`);
      }
      if (kind === 'bookmark') {
        if (v.card) await api.keys(id, 'Escape');
        const base = tab.url.replace(/[?#].*$/, '');
        return {
          text: v.id ? `Inserted bookmark ${v.id}${how} (checked). Link to it: gdocs_format link:"${base}#bookmark=${v.id}".`
            : `Inserted a bookmark${how} (checked: its card showed), but Docs did not give its id. To link to it, gdocs_read after linking, or pick it in the link box under Headings, bookmarks and tabs.`,
          label: 'Inserted bookmark',
        };
      }
      // Inserting a TOC/HR/page break at the end of a Title/Subtitle/Heading splits the
      // paragraph and leaves an empty styled paragraph at the caret; normalize it to Normal text.
      let normNote = '';
      if ((kind === 'toc' || kind === 'hr' || kind === 'break') && lastAfterHtml) {
        const emptyAfter = emptyStyledParagraphs(lastAfterHtml);
        if (emptyAfter.length > emptyStyledBefore.length) {
          const shownStyle = await api.page(id, pageToolbar, ['Styles']).catch(() => null);
          const newStyles = emptyAfter.slice(emptyStyledBefore.length);
          if (shownStyle && !/^normal/i.test(shownStyle) && newStyles.some((ns) => normName(ns) === normName(shownStyle))) {
            await focusDoc(api, id);
            await api.keys(id, `${M}+Alt+0`);
            markEdited(api);
            normNote = ` (normalized leftover empty ${shownStyle} paragraph to Normal text)`;
          } else {
            normNote = ` (note: insert left an empty ${newStyles.join('/')} paragraph)`;
          }
        }
      }
      const dupTocNote = kind === 'toc' && before > 0 ? ` Warning: the document already had ${before} contents entries before this insert — check for a duplicate table of contents.` : '';
      const what = { toc: `the document now has a table of contents (${v.after} entr${v.after === 1 ? 'y' : 'ies'})`, hr: 'one more horizontal line in the export', break: 'one more page break in the export', update: 'the contents changed', change: 'the document changed (what changed is not checked)' }[kind];
      return { text: `Ran "${label}"${how}: ${what}${normNote}.${dupTocNote}`, label: `Ran “${clip(label, 40)}”` };
    }
  }
  throw new Error(`Unknown tool ${name}`);
}

// What a menu command should leave behind, for the ones that can be checked from the export.
export function commandKind(label, dom = true) {
  const s = normName(label);
  if (/^(insert )?bookmark$/.test(s)) return 'bookmark';
  if (/^update table of contents$/.test(s)) return 'update';
  if (/^(insert )?table of contents\b/.test(s)) return dom ? 'toc' : 'change';
  if (/^(insert )?horizontal line$/.test(s)) return 'hr';
  if (/^(insert )?page break$/.test(s)) return 'break';
  if (/^(insert|delete|merge|unmerge|remove|split)\b/.test(s)) return 'change';
  return '';
}
export function commandMeasure(kind, html) {
  if (kind === 'bookmark') return [...html.matchAll(/<a\b[^>]*\bid="(id\.[^"]+)"/g)].map((m) => m[1]);
  if (kind === 'toc') return docOutline(html).contents.length;
  if (kind === 'hr') return (html.match(/<hr\b(?![^>]*page-break)[^>]*>/gi) || []).length;
  if (kind === 'break') return (html.match(/<hr\b[^>]*page-break[^>]*>/gi) || []).length;
  return html.replace(/<head>[\s\S]*?<\/head>/i, '');
}
// A menu-search result ("Alt text⌘+Option+Y") is the item labelled want, its shortcut aside.
export function sameItem(shown, want) {
  const x = normName(shown), w = normName(want);
  if (x === w) return true;
  if (!x.startsWith(w)) return false;
  const rest = x.slice(w.length).trim();
  return rest.length <= 18 && /[+⌘⌥⇧⌃]/.test(rest) && /^(?:[⌘⌥⇧⌃+]|ctrl|alt|option|shift|cmd|[a-z0-9/\\.,;'[\]-]|\s)+$/.test(rest);
}
// Run a menu-search result by keyboard: type its label, make it the active result, Enter.
async function menuSearchEnter(api, id, label) {
  await closeMenus(api, id);
  await focusDoc(api, id);
  try { await openMenuSearch(api, id); } catch { return false; }
  await api.insertText(id, label);
  await sleep(350);
  for (let i = 0; i < 10; i++) {
    const act = await api.page(id, pageMenuSearchActive);
    if (act != null && sameItem(act, label)) { await api.keys(id, 'Enter'); return true; }
    if (act == null && i > 1) break;
    await api.keys(id, 'ArrowDown');
    await sleep(80);
  }
  await api.keys(id, 'Escape');
  return false;
}
// Table commands that Docs' menu search sometimes omits; fall back to Format › Table › <label>.
const FORMAT_TABLE_RE = /^(?:merge cells|unmerge cells|delete table|delete row|delete column|insert row above|insert row below|insert column left|insert column right|distribute rows|distribute columns|table options)$/i;
// The menu search: type the query, click the result labelled pick (or query).
async function menuSearchRun(api, id, a) {
  await closeMenus(api, id);
  await focusDoc(api, id);
  await openMenuSearch(api, id);
  await api.insertText(id, String(a.query));
  await sleep(350);
  const want = String(a.pick || a.query || '').trim();
  let text;
  try {
    // Exact label first: a loose match once ran "Move to previous bookmark" for "Bookmark".
    const p = await api.cs(id, 'menuFind', { label: want, roles: ['menuitem', 'menuitemcheckbox', 'menuitemradio', 'option'], strict: true });
    await clickFound(api, id, p);
    text = `Ran ${p.desc}`;
  } catch (e) {
    // Nothing listed at all (results not rendered as menu items): Enter runs the top one.
    if (a.pick || !/^No visible menu item/.test(e.message) || / Open menu has:/.test(e.message)) {
      await api.keys(id, 'Escape');
      if (FORMAT_TABLE_RE.test(want)) {
        try {
          await api.exec('menu', { path: ['Format', 'Table', want], tab_id: id });
          return `Ran Format › Table › ${want}`;
        } catch {}
      }
      const tableHint = /\b(?:table|merge|unmerge|row|column|cell)\b/i.test(want)
        ? ' (Google Docs has no top-level Table menu — try Format › Table › … or gdocs_table.)'
        : '';
      throw new Error(`${e.message}${a.pick ? '' : ' Give pick = the exact result label.'}${tableHint}`);
    }
    await api.keys(id, 'Enter');
    text = `Ran the top menu-search result for "${a.query}" (no result was listed to check it against)`;
  }
  text += (await api.cs(id, 'settle', 80, 700)) || '';
  return text;
}

export const isGdocsUrl = (url) => DOC_RE.test(String(url || ''));

export async function gdocsHumanText(api, id) {
  const ex = await exportDoc(api, id, 'txt', 1).catch(() => null);
  return ex?.body ?? null;
}

export function gdocsHumanMarkEdited(api) {
  markEdited(api);
}

// Position the caret/selection inside Google Docs for a human_type step.
// Supports replace, after, before, below (Q&A worksheets), and at (start/end/cursor).
export async function gdocsHumanPosition(api, id, step) {
  if (step.replace) {
    const m = await select(api, id, step.replace, step.occurrence, 'select', { strict: true, where: step.in });
    return { where: `replacing “${clip(step.replace, 30)}” (${m})`, selected: true };
  }
  if (step.after) {
    const m = await select(api, id, step.after, step.occurrence, 'end', { strict: true, where: step.in });
    return { where: `after “${clip(step.after, 30)}” (${m})`, selected: false };
  }
  if (step.before) {
    const m = await select(api, id, step.before, step.occurrence, 'start', { strict: true, where: step.in });
    return { where: `before “${clip(step.before, 30)}” (${m})`, selected: false };
  }
  if (step.below) {
    const m = await select(api, id, step.below, step.occurrence, 'end', { strict: true, where: step.in });
    const place = lastPlace;
    // Move to end of the question line if the matched phrase wasn't at its very end.
    if (place && !place.last) await api.keys(id, MAC ? 'Meta+ArrowRight' : 'End');
    // Check whether an empty answer paragraph already sits directly beneath the question.
    let blankBelow = false;
    try {
      const ex = await exportDoc(api, id, 'html', 1);
      if (ex?.body && typeof DOMParser !== 'undefined') {
        const { blocks } = docBlocks(ex.body);
        const needle = norm(step.below).toLowerCase();
        let seen = 0, targetN = place?.n || 1;
        for (let bi = 0; bi < blocks.length; bi++) {
          const hay = blocks[bi].text.toLowerCase();
          for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + needle.length)) {
            seen++;
            if (seen === targetN) {
              blankBelow = bi + 1 < blocks.length && !blocks[bi + 1].text;
              bi = blocks.length;
              break;
            }
          }
        }
      }
    } catch {}
    if (blankBelow) {
      await api.keys(id, 'ArrowRight');
    } else {
      await api.keys(id, 'Enter');
      // If the question was a numbered/bulleted list item, exit the list so the answer
      // sits cleanly under the question without renumbering the next question.
      if (place?.kind === 'list') await api.keys(id, 'Backspace');
    }
    // If the question paragraph was bold, turn bold off for the answer body.
    const boldOn = await api.page(id, pageToolbar, ['Bold']).catch(() => null);
    if (boldOn === true || boldOn === 'true') await api.keys(id, `${M}+b`);
    return { where: `below “${clip(step.below, 30)}” (${m})`, selected: false };
  }
  await focusDoc(api, id);
  if (step.at === 'start') {
    await api.keys(id, MAC ? 'Meta+ArrowUp' : 'Control+Home');
    await sleep(80);
    return { where: 'at the start', selected: false };
  }
  if (step.at === 'end') {
    await api.keys(id, MAC ? 'Meta+ArrowDown' : 'Control+End');
    await sleep(80);
    return { where: 'at the end', selected: false };
  }
  return { where: 'at the cursor', selected: false };
}

export default {
  id: 'gdocs',
  title: 'Google Docs',
  match: (url) => DOC_RE.test(url),
  prompt: `Google Docs tools (gdocs_*) are on. Docs draws text on a canvas (canvas scroll, coordinate drag, and shift-click are blocked; there is no top-level Table menu — table commands live under Format › Table): never type key by key, search with find/scroll(find), or read formatting/counts from screenshots.
- Order of operations: (1) gdocs_rename + the whole body in ONE gdocs_write; (2) all gdocs_format fix-ups in ONE response; (3) gdocs_image, gdocs_header, comments, suggestions, table of contents, bookmark, equation and other inserts — batching independent calls per response; (4) one gdocs_read (audit or verify), fix only what is off; (5) the summary. Don't interleave reading with writing.
- Fastest path: put as much styling as possible into the ONE initial gdocs_write (HTML). Inline CSS carries over directly: font-family (any Google font, e.g. Roboto, Merriweather, 'Roboto Mono'), font-size in pt, color, background-color (highlight), <b> <i> <u> <s>, <a href>, <h1>–<h6>, <ul>/<ol>, <hr>, tables (default borders added automatically; use colspan/rowspan for merged cells, <td style="background-color:…"><b> header cells), <img src width height alt>, and <!--pagebreak-->.
- Fix-ups: gdocs_format on a text match. One call sets style, font, size, color, highlight, bold/italic/underline, list (numbered/bulleted/checklist), checked (checks off a checklist item), align and link together. Title/Subtitle exist only as gdocs_format style; a style resets the paragraph's font, so give style and font in the same call. Paragraph styles/lists refuse substring matches unless confirm_paragraph:true.
- Put independent fix-ups in ONE response (several gdocs_format calls); they run in order and each re-finds its text. Same for comments (multiple gdocs_comment calls, or comment + reply/resolve in one call) and suggestions (gdocs_mode suggesting + all gdocs_write after/before/replace calls + gdocs_mode editing in ONE response).
- gdocs tools check their own work and return an error when something didn't take. A result without an error is done: don't screenshot, re-read or redo it.
- gdocs_read lists page size/margins (Letter, 1in, portrait is the default), fonts/sizes/runs per paragraph (and flags heading/font drift, duplicates, empty styled headings), checklists (☐/☑), grouped comments, suggestion cards, and header/footer. Verify suggestions, comments, fonts and formatting with gdocs_read (format "verify" with claims, or "audit"), not screenshots. Which page holds what: gdocs_read format "pages", not screenshots; gdocs_select page N shows one. The "Document pages" scroll area is the document.
- Rename: gdocs_rename. Equation: gdocs_equation (e.g. "E=mc^2"). Comments: gdocs_comment posts, replies to (reply + thread) and resolves (resolve + thread) — no clicking on comment cards. To resolve or reply to the comment you add, do it in the SAME call (text + comment + resolve). For a later reply/resolve, also pass text = the passage it is on. @mentions are picked from the people list automatically — put @mentions in a comment you intend to keep open.
- Inserts happen at the cursor: place it first with gdocs_select (cursor start/end). Text that is in the document more than once needs occurrence (1-based from the top) or in (the kind of paragraph, e.g. "heading"); without one the call is refused and lists the places. Fast exact commands (gdocs_command) and menus (batch predictable follow-up steps in one response):
  Header / footer / page numbers: ONE gdocs_header call (header:"…", footer:"…", page_numbers:"footer"), checked in the export; no menus or clicks.
  Table of contents: insert AFTER page breaks so page numbers are right (gdocs_select cursor end on subtitle/title, then gdocs_command query:"Table of contents" pick:"Insert table of contents with page numbers"). It repeats every heading: target the real one with in:"heading".
  Bookmark: gdocs_select the heading's text with in:"heading" and cursor end + gdocs_command query:"Bookmark" pick:"Insert bookmark" (in one response); the result checks it and gives the gdocs_format link to it. Heading links: this document's URL + "#heading=<id>" (ids are in gdocs_read).
  Horizontal line: <hr> in the gdocs_write HTML. Later: gdocs_select cursor start on the paragraph or heading it goes above + gdocs_command "Insert horizontal line" (in a list it leaves an empty bullet).
  Named version: gdocs_rename(version_name:"…") (names the current version directly and checks that it saved).
  Page setup: gdocs_page_setup (orientation, paper_size, margins; skip if gdocs_read already matches). Batch edits: gdocs_write edits (1–200) and gdocs_format edits (1–50).
  Image: put <img src width alt> in gdocs_write (width in px, 96px = 1in; height is worked out from the image) with a caption paragraph right after it. The result says whether the size took. For wrapping (or a size that didn't take): ONE gdocs_image call, before = the caption's first words, width (inches), wrap ("wrap"). The HTML alt carries over; to change it later, gdocs_image alt.
  Sharing: gdocs_share(access:"anyone", role:"commenter") — sets General access + role and verifies the actual role in the Share dialog (ignore the lagging toolbar tooltip).
  Find and replace: gdocs_command(find:"…", replace_with:"…") — replaces all, reports the replacement count, and closes the dialog.
  Existing tables: gdocs_table (table number from gdocs_read; set up to 100 cells, format cell/row/column/table + background, insert/delete rows or columns with count, merge/unmerge cells with optional text/cells rewrite in the same call), not select-and-type per cell.
  Table narrower than the page (gdocs_read prints each table's width): delete it (gdocs_table delete_table) and rewrite with gdocs_write (pasted tables are full width). Add comments after.
- Shortcuts: page break ${M}+Enter, check off checklist item ${M}+Alt+Enter (or gdocs_format checked:true), undo ${M}+z.`,
  // Tools offered only when the chat's messages point at them (index.js packTools):
  // together they are 6,000 characters on every call, and most runs used none. The
  // others run through gdocs_more. `all`: a request that says to do what is written
  // somewhere else could need any of them.
  parts: {
    all: /\b(?:instructions?|directions|follow\w*|requirements?|assignment|tasks?|steps?|everything|every|anything|features?|checklist|template)\b/i,
    tools: {
      gdocs_table: { does: 'edit, format, merge or delete an existing table (new tables go in gdocs_write)', when: /\b(?:tables?|cells?|rows?|columns?|grids?|schedules?|timetables?|rubrics?|matrix|charts?|merg\w+|compar\w+|fix\w*|clean\w*|edit\w*|updat\w+|format\w*)\b/i },
      gdocs_comment: { does: 'add, reply to or resolve comments', when: /\b(?:comment\w*|feedback|repl(?:y|ies)|resolv\w+|suggest\w*|review\w*|threads?|annotat\w*|mark ?up)\b|@/i },
      gdocs_image: { does: 'size, wrapping and alt text of an image', when: /\b(?:images?|pictures?|pics?|photos?|figures?|logos?|diagrams?|illustrat\w*|alt[ -]?text|wrap\w*)\b/i },
      gdocs_page_setup: { does: 'paper size, orientation, margins', when: /\b(?:margins?|landscape|portrait|orientation|paper|page (?:size|setup)|letter|legal|a4|mla|apa|chicago)\b/i },
      gdocs_header: { does: 'header, footer, page numbers', when: /\b(?:headers?|footers?|page numbers?|number\w* (?:the )?pages|running head|mla|apa|chicago)\b/i },
      gdocs_share: { does: 'link access and role', when: /\b(?:shar(?:e|ed|ing|eable|able)|access|permissions?|links?|anyone|public|viewers?|commenters?|editors?|collaborat\w*|send)\b/i },
      gdocs_equation: { does: 'insert an equation', when: /\b(?:equations?|formulas?|math\w*|physics|chem\w*|integrals?|derivatives?|fractions?|calculus|algebra)\b/i },
    },
  },
  // Read automatically before the run ends, so the final answer is checked against the document.
  finalCheck: 'gdocs_read',
  // A run that starts on a document opens with this read of it, not a picture of the page.
  opening: 'gdocs_read',
  icon(name, a) {
    switch (name) {
      case 'gdocs_read': return 'file-magnifying-glass';
      case 'gdocs_write': return a.replace ? 'pen-to-square' : 'pen-nib';
      case 'gdocs_select': return a.page != null && !a.text ? 'file-lines' : a.cursor && a.cursor !== 'select' ? 'i-cursor' : 'highlighter-line';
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
      case 'gdocs_page_setup': return 'sliders';
      case 'gdocs_share': return 'globe';
    }
  },
  tools: [
    fn('gdocs_read', 'Structured state of the open Google Doc (from its export): outline (default), audit (outline + font/heading checks + PDF pages/TOC/page numbers in one call), verify (check a claims list of formatting/table/TOC/comment/suggestion assertions and return pass/fail per claim — no screenshots needed), text, html, or pages (PDF export — headings per page, contents page numbers checked, header/footer and page numbers; with page, that page\'s text).', {
      claims: {
        type: 'array', minItems: 1, maxItems: 50,
        description: 'For format:"verify": list of claims, either objects ({text, style, font, size, bold, italic, underline, strikethrough, color, highlight, link, align, checked, in, absent, merged, table, row, col, background, toc_links, suggestions, comments, header, footer, page_numbers, images, bookmarks, page_breaks}) or shorthands like "Bold: bold", "Blue:#1155cc", "Merged:r4c1-c2", "TOClinks:3", "Suggestions:3".',
      },
      format: { type: 'string', enum: ['outline', 'text', 'html', 'pages', 'audit', 'verify'], description: 'Default outline (or verify when claims is given)' },
      full: { type: 'boolean', description: 'Full paragraph text in outline (default clipped)' },
      max_chars: { type: 'integer', minimum: 200, maximum: 100000 },
      offset: { type: 'integer', minimum: 0 },
      page: { type: 'integer', minimum: 1, description: 'pages: one page\'s full text' },
      tab: { type: 'string', description: 'Document tab to read, by title or id (t.…); default the open one' },
    }),
    fn('gdocs_page_setup', 'Set paper size, orientation, and/or margins (inches) via the Page setup dialog. Changes only mismatched fields and verifies each in the dialog before clicking OK.', {
      margin_bottom: { type: 'number', description: 'Bottom margin in inches' },
      margin_left: { type: 'number', description: 'Left margin in inches' },
      margin_right: { type: 'number', description: 'Right margin in inches' },
      margin_top: { type: 'number', description: 'Top margin in inches' },
      orientation: { type: 'string', enum: ['portrait', 'landscape'] },
      paper_size: { type: 'string', description: 'e.g. "Letter", "A4", "Legal"' },
    }),
    fn('gdocs_write', 'Insert content into the Doc in one paste, or apply 1–200 exact text replacements in one call via edits:[{replace, text}]. markdown or html: headings, bold/italic, links, lists, tables ("||" merges a cell into the previous one; or HTML colspan/rowspan, cell background-color), images by public URL (![alt](url =300x200)). Inline CSS keeps font-family, font-size, color and background-color. A "\\pagebreak" line (or <!--pagebreak-->) inserts a page break. Position: cursor (default), at start/end, after/before a text match, or replace a match.', {
      after: { type: 'string' }, at: { type: 'string', enum: ['cursor', 'start', 'end'] }, before: { type: 'string' },
      clipboard: { type: 'boolean', description: 'Paste through the real clipboard (if a normal paste did nothing)' },
      edits: { type: 'array', minItems: 1, maxItems: 200, items: { type: 'object', additionalProperties: false, required: ['replace', 'text'], properties: { occurrence, replace: { type: 'string' }, text: { type: 'string' } } }, description: 'Apply 1–200 exact replacements sequentially' },
      expect: expectSchemaFor('gdocs_write'),
      html: { type: 'string' }, in: where, markdown: { type: 'string' }, occurrence, replace: { type: 'string' }, text: { type: 'string', description: 'Plain text' },
    }),
    fn('gdocs_table', 'Edit an existing table, addressed by its number in gdocs_read ("Table 2") and 1-based row/col: set 1–100 cells (cells:[{col, row, text}]), format cell/row/column/table including background color, merge or unmerge cells (row/col to end_row/end_col; merge is idempotent, returns resulting cell text, and accepts text or cells:[...] in the same call to rewrite the merged content), insert/delete rows or columns (with count 1–20), or delete the table.', {
      action: { type: 'string', enum: ['set', 'format', 'merge', 'unmerge', ...Object.keys(TABLE_COMMANDS)] },
      align: { type: 'string', enum: ['left', 'center', 'right', 'justify'] },
      background: { type: 'string', description: 'Cell background color: hex (#e8f0fe), CSS name, or "none"' },
      bold: { type: 'boolean' },
      cells: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object', additionalProperties: false, properties: { col: { type: 'integer' }, row: { type: 'integer' }, text: { type: 'string' } }, required: ['col', 'row', 'text'] } },
      col: { type: 'integer' },
      color: { type: 'string' },
      count: { type: 'integer', minimum: 1, maximum: 20, description: 'Number of rows/columns to insert or delete (default 1)' },
      end_col: { type: 'integer', description: 'End column for merge or format range' },
      end_row: { type: 'integer', description: 'End row for merge or format range' },
      expect: expectSchemaFor('gdocs_table'),
      font: { type: 'string' },
      highlight: { type: 'string' },
      italic: { type: 'boolean' },
      row: { type: 'integer' },
      scope: { type: 'string', enum: ['cell', 'row', 'column', 'table'], description: 'Target region for format (default cell)' },
      size: { type: 'number' },
      table: { type: 'integer', description: 'Table number from gdocs_read' },
      text: { type: 'string', description: 'Optional replacement text for the merged cell when action is "merge"' },
      underline: { type: 'boolean' },
    }, ['table']),
    fn('gdocs_select', 'Select a text match in the Doc (case-insensitive find), or put the cursor at its start/end; cursor "doc_start"/"doc_end" (no text) puts it at the start or end of the whole document. Later key/type/paste calls act there. page (no text): scroll the view to that page; the cursor stays.', {
      cursor: { type: 'string', enum: ['select', 'start', 'end', 'doc_start', 'doc_end'] }, in: where, occurrence, page: { type: 'integer', minimum: 1 }, text: { type: 'string' },
    }),
    fn('gdocs_format', 'Format a text match (or the current selection) in one call, or apply 1–50 format edits via edits:[{...}] (pre-validated before applying; pass dry_run:true to check matches only). Sets paragraph style, list, checked (check/uncheck a checklist item), bold/italic/underline (true/false: set, not toggled), strikethrough (toggles), font family (any Google font), size, text color, highlight, align, link URL, clear_formatting.', {
      align: { type: 'string', enum: ['left', 'center', 'right', 'justify'] },
      bold: { type: 'boolean' },
      checked: { type: 'boolean', description: 'Check or uncheck a checklist item (give its text)' },
      clear_formatting: { type: 'boolean' },
      color: { type: 'string', description: 'Text color: hex (#1155cc) or CSS name' },
      confirm_paragraph: { type: 'boolean', description: 'Allow style/list formatting when text is only part of a longer paragraph' },
      dry_run: { type: 'boolean', description: 'Validate all match targets without modifying the document' },
      edits: {
        type: 'array', minItems: 1, maxItems: 50,
        description: 'Apply 1–50 formatting edits sequentially',
        items: {
          type: 'object', additionalProperties: false, required: ['text'],
          properties: {
            align: { type: 'string', enum: ['left', 'center', 'right', 'justify'] },
            bold: { type: 'boolean' }, checked: { type: 'boolean' }, clear_formatting: { type: 'boolean' },
            color: { type: 'string' }, confirm_paragraph: { type: 'boolean' }, font: { type: 'string' }, highlight: { type: 'string' },
            in: where, italic: { type: 'boolean' }, link: { type: 'string' },
            list: { type: 'string', enum: ['numbered', 'bulleted', 'checklist'] },
            occurrence, size: { type: 'number' }, strikethrough: { type: 'boolean' },
            style: { type: 'string' }, text: { type: 'string' }, underline: { type: 'boolean' },
          },
        },
      },
      expect: expectSchemaFor('gdocs_format'),
      font: { type: 'string', description: 'e.g. "Playfair Display", "Roboto Mono"' },
      highlight: { type: 'string', description: 'Hex, CSS name, or "none"' },
      in: where, italic: { type: 'boolean' }, link: { type: 'string' },
      list: { type: 'string', enum: ['numbered', 'bulleted', 'checklist'] },
      occurrence, size: { type: 'number', description: 'Points' }, strikethrough: { type: 'boolean' },
      style: { type: 'string', description: STYLE_HINT }, text: { type: 'string' }, underline: { type: 'boolean' },
      whole_document: { type: 'boolean', description: 'Explicitly allow formatting after whole-document select-all' },
    }),
    fn('gdocs_comment', 'Comments in one call: add one (text = passage to anchor it to, comment = its text), reply to a thread, and/or resolve a thread. thread = words from the thread\'s comment (defaults to the comment added in this call). Each step is checked on the comment card.', {
      text: { type: 'string' }, comment: { type: 'string' }, in: where, occurrence,
      thread: { type: 'string' }, reply: { type: 'string' }, resolve: { type: 'boolean' },
    }),
    fn('gdocs_header', 'Header text, footer text and/or page numbers in one call; each is checked against the export.', {
      header: { type: 'string', description: 'Text for the page header' }, footer: { type: 'string', description: 'Text for the page footer' },
      page_numbers: { type: 'string', enum: ['footer', 'header'], description: 'Add page numbers there, starting on the first page' },
    }),
    fn('gdocs_image', 'Resize, set alt text and/or set text wrapping of an image (checked). before = text that starts the paragraph right after an inline image (e.g. its caption) so the tool selects the image; omit it to act on an image already selected by a click. Width and alt before wrap: wrapped images can no longer be selected from the keyboard.', {
      alt: { type: 'string', description: 'Alt text' }, before: { type: 'string' }, occurrence,
      width: { type: 'number', description: 'Inches; height follows (aspect ratio kept)' },
      wrap: { type: 'string', enum: ['inline', 'wrap', 'break', 'behind', 'front'] },
    }),
    fn('gdocs_rename', 'Rename the document (title, checked) and/or name the current version (version_name, via File › Version history › Name current version).', {
      title: { type: 'string' },
      version_name: { type: 'string', description: 'Name for the current version in Version history' },
    }),
    fn('gdocs_equation', 'Insert an equation at the cursor, or after a text match, and type it: "E=mc^2", "x_1+x_2", "\\alpha r^2".', {
      equation: { type: 'string' }, after: { type: 'string' }, occurrence,
    }, ['equation']),
    fn('gdocs_mode', 'Switch to editing, suggesting (edits become suggestions) or viewing mode.', {
      mode: { type: 'string', enum: ['editing', 'suggesting', 'viewing'] },
    }, ['mode']),
    shareTool('gdocs_share'),
    fn('gdocs_command', 'Run a Docs menu command by name through the menu search (falling back to Format › Table for table commands like "Merge cells"), or run atomic Find and replace with find + replace_with (reports exact replacement count and closes the dialog). Inserts (bookmark, contents, lines, breaks) are checked and normalize leftover empty styled paragraphs.', {
      find: { type: 'string', description: 'Find and replace mode: text to search for' },
      match_case: { type: 'boolean', description: 'Find and replace mode: match case' },
      pick: { type: 'string' },
      query: { type: 'string', description: 'Menu command query (omit when using find + replace_with)' },
      replace_all: { type: 'boolean', description: 'Find and replace mode: replace all matches (default true)' },
      replace_with: { type: 'string', description: 'Find and replace mode: replacement text' },
    }),
  ],
  preLabel(name, a = {}) {
    const q = (s) => `“${clip(String(s ?? ''), 36)}”`;
    switch (name) {
      case 'gdocs_read': return a.format === 'verify' || a.claims ? 'Verifying document claims' : a.format === 'audit' ? 'Auditing document' : a.format === 'pages' || a.page != null ? (a.page != null ? `Reading page ${a.page}` : 'Reading the pages') : 'Reading document';
      case 'gdocs_write': return a.replace ? `Replacing ${q(a.replace)}` : 'Writing to document';
      case 'gdocs_select': return a.text ? `Selecting ${q(a.text)}` : a.page != null ? `Going to page ${a.page}` : `Cursor to document ${a.cursor === 'doc_end' ? 'end' : 'start'}`;
      case 'gdocs_format': return a.text ? `Formatting ${q(a.text)}` : 'Formatting selection';
      case 'gdocs_comment': return a.comment ? `Commenting on ${q(a.text)}` : a.resolve ? 'Resolving comment' : 'Replying to comment';
      case 'gdocs_rename': return a.version_name && !a.title ? `Naming version ${q(a.version_name)}` : `Renaming to ${q(a.title || a.version_name)}`;
      case 'gdocs_equation': return `Inserting equation ${q(a.equation)}`;
      case 'gdocs_mode': return `Switching to ${a.mode || ''} mode`;
      case 'gdocs_command': return a.find != null && a.replace_with != null ? `Find & replace ${q(a.find)}` : `Running ${q(a.pick || a.query)}`;
      case 'gdocs_header': return 'Setting header/footer';
      case 'gdocs_image': return 'Setting image options';
      case 'gdocs_table': return a.action && a.action !== 'set' ? `${TABLE_COMMANDS[a.action] || a.action} (table ${a.table || 1})` : `Editing table ${a.table || 1}`;
      case 'gdocs_page_setup': return 'Setting page setup';
      case 'gdocs_share': return a.access || a.role ? `Sharing (${a.role || a.access})` : 'Checking sharing settings';
    }
    return name;
  },
  // Docs ignores synthetic input, so these tools always use trusted (DevTools) input.
  // Every failure says what it left: nothing changed, or possibly a partial edit.
  // One at a time: reads may be asked for together, and which tab is exported, what was
  // edited and the trusted-input switch are shared by every call.
  exec(name, a, api) {
    const turn = before.then(() => this.execOne(name, a, api));
    before = turn.catch(() => {});
    return turn;
  },
  async execOne(name, a, api) {
    if (api.sleep) sleep = api.sleep;
    if (api.now) now = api.now;
    const prev = api.agent.trusted;
    // Firefox has no such input, is offered only gdocs_read, and that needs none.
    api.agent.trusted = CAN_DEBUG;
    edited = false;
    const EDIT_KEYS = /(?:^|\s)(?:Enter|Backspace|Delete|Tab|Shift\+Tab)(?:\*\d+)?(?:\s|$)|(?:Meta|Control)\+(?:Shift\+|Alt\+)?(?:[biuxvzy]|\d)\b/i;
    const tracked = {
      ...api,
      // Core tools the pack drives (menus, clicks, typing); reading and navigating change nothing.
      exec: (n, ...x) => { if (!finding && !/^(read_page|get_text|find|screenshot|navigate|wait)$/.test(n)) edited = true; return api.exec(n, ...x); },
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
    } finally {
      if (edited) invalidateExportCache(api);
      api.agent.trusted = prev;
    }
  },
};
