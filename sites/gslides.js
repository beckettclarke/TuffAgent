// Google Slides site pack (Chrome / trusted CDP).
// Google Slides draws slide content as SVG/canvas ("sketchy"), so DOM snapshots
// miss slide text and layout. This pack reads decks from their .pptx export,
// reads/navigates the filmstrip and speaker notes in the DOM, and verifies edits
// against readback and export.
import { partPath, walk } from '../src/formats/office.js';
import { inflateZip, xmlAttr } from '../src/formats/xlsx.js';
import { shareFile, shareTool } from './gshare.js';

const PRES_RE = /^https:\/\/docs\.google\.com\/presentation\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/;
const NEW_RE = /^https:\/\/(?:slides\.new|docs\.google\.com\/presentation\/create)\b/i;

export function presIdOf(url) {
  return PRES_RE.exec(String(url || ''))?.[1] || null;
}

export function slideIdOf(url) {
  const m = /[?#&]slide=id\.([a-zA-Z0-9_-]+)/.exec(String(url || ''));
  return m ? m[1] : null;
}

// Parse a 1-based slide selector: "3", "2-5", "1,3,5-7". Returns sorted unique indices.
export function parseSlideRange(raw, total = Infinity) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim();
  if (!s) return null;
  const out = new Set();
  for (const part of s.split(',')) {
    const p = part.trim();
    if (!p) continue;
    let m;
    if ((m = /^(\d+)$/.exec(p))) {
      const n = parseInt(m[1], 10);
      if (n < 1 || n > total) throw new Error(`Slide ${n} is out of range (deck has ${total} slide${total === 1 ? '' : 's'}).`);
      out.add(n);
    } else if ((m = /^(\d+)\s*[-–]\s*(\d+)$/.exec(p))) {
      let a = parseInt(m[1], 10), b = parseInt(m[2], 10);
      if (a > b) [a, b] = [b, a];
      if (a < 1 || b > total) throw new Error(`Slide range ${a}-${b} is out of range (deck has ${total} slide${total === 1 ? '' : 's'}).`);
      for (let i = a; i <= b; i++) out.add(i);
    } else {
      throw new Error(`Invalid slide range "${raw}". Use e.g. "3", "1-5", or "1,3,5".`);
    }
  }
  return out.size ? [...out].sort((a, b) => a - b) : null;
}

// The slides of a deck from the XML of its .pptx export: { index, title, lines, notes, text, hidden }.
// Google's text export runs all slides together with nothing between them, so it can't tell them apart.
const relTargets = (xml) => {
  const out = new Map();
  walk(xml || '', (t) => { if (t.name === 'Relationship' && !t.close) out.set(xmlAttr(t.attrs, 'Id'), { type: String(xmlAttr(t.attrs, 'Type')).split('/').at(-1), target: xmlAttr(t.attrs, 'Target') || '' }); });
  return out;
};
const relsOf = (files, part) => relTargets(files[part.replace(/([^/]*)$/, '_rels/$1.rels')]);

export function parseDeck(files) {
  const main = 'ppt/presentation.xml', rels = relsOf(files, main), order = [];
  walk(files[main] || '', (t) => { if (t.name === 'sldId' && !t.close) { const r = rels.get(xmlAttr(t.attrs, 'r:id')); if (r) order.push(partPath(main, r.target)); } });
  return order.map((part, i) => {
    const xml = files[part] || '', links = relsOf(files, part), noted = [...links.values()].find((r) => r.type === 'notesSlide');
    const notes = noted ? slideParts(files[partPath(part, noted.target)] || '').filter((q) => q.holder === 'body').flatMap((q) => q.plain).join('\n').trim() : '';
    const parts = slideParts(xml, links), lines = [];
    const top = parts.find((q) => /^(title|ctrTitle)$/.test(q.holder) && q.plain.some(Boolean));
    if (top) lines.push(...top.shown.filter(Boolean));
    for (const q of parts) {
      if (q === top) continue;
      if (q.rows) lines.push(`Table, ${q.rows.length} rows × ${q.rows[0]?.length || 0} columns:`, ...q.rows.map((r) => `| ${r.join(' | ')} |`));
      else if (q.kind === 'pic') lines.push(`[image, ${q.alt ? `alt text "${q.alt}"` : 'no alt text'}]`);
      else {
        if (!q.holder && q.fill && q.geom) lines.push(`[shape: ${q.geom}, filled ${q.fill}]`);
        lines.push(...q.shown.filter(Boolean));
      }
    }
    return { index: i + 1, title: top?.plain.filter(Boolean).join(' ') || '', lines, plain: parts.flatMap((q) => q.plain).filter(Boolean), notes, hidden: /<p:sld\b[^>]*\bshow="(?:0|false)"/.test(xml), text: lines.join('\n') };
  });
}

// The boxes, pictures and tables of one slide, in the order the file has them. `plain` is a
// box's paragraphs as typed, `shown` the same with **bold**, [links](…) and bullets marked.
function slideParts(xml, links = new Map()) {
  const out = [];
  let q = null, inText = false, style = false, line = false, para = null, run = null, row = null, cell = null;
  const flat = (t) => t.replace(/\s+/g, ' ').trim();
  const endPara = () => {
    if (!para || !q) return;
    const plain = flat(para.plain), shown = plain ? `${para.bullet ? '• ' : ''}${flat(para.shown)}` : '';
    if (cell) { if (plain) cell.push(plain); } else q.shown.push(shown);
    q.plain.push(plain);
    para = null;
  };
  const endRun = () => {
    if (!run || !para) { run = null; return; }
    const [, a, mid, b] = /^(\s*)([\s\S]*?)(\s*)$/.exec(run.text);
    let t = mid && run.bold ? `**${mid}**` : mid;
    if (mid && run.link) t = `[${t}](${run.link})`;
    para.plain += run.text; para.shown += a + t + b;
    run = null;
  };
  walk(xml, (t) => {
    if (t.text != null) { if (inText && run) run.text += t.text; return; }
    const { name: n, close, empty, attrs } = t, starts = !close, ends = close || empty;
    if (n === 'sp' || n === 'pic' || n === 'graphicFrame') {
      if (starts) q = { kind: n, holder: '', plain: [], shown: [], alt: '', fill: '', geom: '' };
      if (ends && q) { out.push(q); q = null; }
      return;
    }
    if (!q) return;
    if (n === 'cNvPr' && starts) q.alt = xmlAttr(attrs, 'descr') || xmlAttr(attrs, 'title') || '';
    else if (n === 'ph' && starts) q.holder = xmlAttr(attrs, 'type') || 'body';
    else if (n === 'spPr') style = !ends;
    else if (n === 'ln') line = !ends;
    else if (n === 'prstGeom' && starts) q.geom = xmlAttr(attrs, 'prst') || '';
    else if ((n === 'srgbClr' || n === 'schemeClr') && starts) { if (style && !line && !q.fill) q.fill = n === 'srgbClr' ? `#${String(xmlAttr(attrs, 'val')).toLowerCase()}` : `theme colour ${xmlAttr(attrs, 'val')}`; }
    else if (n === 'tbl' && starts) q.rows = [];
    else if (n === 'tr') { if (starts) row = []; if (ends && row) { q.rows?.push(row); row = null; } }
    else if (n === 'tc') { if (starts) cell = []; if (ends && cell) { row?.push(cell.join(' / ')); cell = null; } }
    else if (n === 'p') { if (starts) para = { plain: '', shown: '', bullet: q.holder === 'body' } /* a body's bullets come from the theme, and one without them says so */; if (ends) endPara(); }
    else if ((n === 'buChar' || n === 'buAutoNum') && starts && para) para.bullet = true;
    else if (n === 'buNone' && starts && para) para.bullet = false;
    else if (n === 'br' && starts && para) { para.plain += ' '; para.shown += ' '; }
    else if (n === 'r' || n === 'fld') { if (starts) run = { text: '', bold: false, link: '' }; if (ends) endRun(); }
    else if (n === 'rPr' && starts && run) run.bold = /^(1|true)$/.test(xmlAttr(attrs, 'b') || '');
    else if (n === 'hlinkClick' && starts && run) run.link = links.get(xmlAttr(attrs, 'r:id'))?.target || '';
    else if (n === 't') inText = !ends;
  });
  return out;
}

const clip = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');

export function formatSlides(slides, {
  title = '', activeIndex = null, total = null, notes = '',
  indices = null, query = '', format = 'outline', maxChars = 12000, partial = '',
} = {}) {
  const all = Array.isArray(slides) ? slides : [];
  const count = total || all.length;
  const header = [
    `"${title || 'Untitled presentation'}" — ${count} slide${count === 1 ? '' : 's'}${activeIndex ? ` (active: slide ${activeIndex})` : ''}`,
    partial ? `PARTIAL READ: ${partial}` : '',
    notes && !all.some((sl) => sl.notes) ? `Active slide notes: ${clip(notes.replace(/\s+/g, ' ').trim(), 400)}` : '',
  ].filter(Boolean).join('\n');

  let list = indices ? all.filter((sl) => indices.includes(sl.index)) : all;
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length) {
    list = list.filter((sl) => {
      const hay = `${sl.title}\n${sl.text}\n${sl.notes || ''}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
    if (!list.length) return `${header}\n\n(no slides matched "${query}" in ${all.length} slides)`;
  }

  const lines = [header, ''];
  let chars = header.length + 2;
  let shown = 0, cut = false;
  for (const sl of list) {
    const mark = sl.index === activeIndex ? '*' : '';
    let block;
    if (format === 'outline') {
      const own = sl.title && sl.lines[0]?.replace(/\*\*/g, '') === sl.title ? sl.lines.slice(1) : sl.lines;
      const preview = own.slice(0, 12).map((l) => `  ${clip(l, 200)}`).join('\n');
      const more = own.length > 12 ? `\n  … (+${own.length - 12} more line${own.length === 13 ? '' : 's'}; format:"text" gives all)` : '';
      block = `${mark}Slide ${sl.index}${sl.hidden ? ' (skipped in the show)' : ''}: ${clip(sl.title, 160) || (sl.lines.length ? '(no title)' : '(blank slide)')}${preview ? '\n' + preview : ''}${more}`;
    } else {
      block = `--- ${mark}Slide ${sl.index}${sl.hidden ? ' (skipped in the show)' : ''} ---\n${sl.text || '(blank slide)'}`;
    }
    if (sl.notes) block += `\n  Notes: ${format === 'outline' ? clip(sl.notes.replace(/\s+/g, ' '), 300) : sl.notes}`;
    if (chars + block.length + 2 > maxChars && shown > 0) { cut = true; break; }
    lines.push(block);
    chars += block.length + 2;
    shown++;
  }
  if (!list.length) lines.push('(no slide text available)');
  if (cut) {
    const left = list.length - shown;
    const nextIdx = list[shown]?.index;
    const lastIdx = list.at(-1)?.index;
    lines.push(`… (${left} more slide${left === 1 ? '' : 's'} cut at ${maxChars} chars; pass slides:"${nextIdx}-${lastIdx}" or query)`);
  }
  return lines.join('\n');
}

// ── Page-side DOM helpers (run inside the Slides tab via api.page) ──

// Runs in the page. Where typing goes: 'box' (a dialog's text box), 'notes' (the cursor is in the
// speaker notes), or '' for the slide and the list of slides, where Delete removes what is selected.
function pageTypingIn() {
  const a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return 'box';
  return [...document.querySelectorAll('#speakernotes .docs-text-ui-cursor-blink')].some((c) => c.getBoundingClientRect().height > 4) ? 'notes' : '';
}
// Click `at` until typing goes to `where`; never go on without that.
async function clickInto(api, id, at, where, what) {
  for (let t = 0; t < 3; t++) {
    await api.click(id, at.x, at.y);
    for (let k = 0; k < 8; k++) {
      await api.sleep(60);
      if ((await api.page(id, pageTypingIn)) === where) return;
    }
  }
  throw new Error(`${what} did not take the keyboard, so nothing was typed or deleted. Press Escape to close anything open, then retry.`);
}

function pageSlidesState() {
  const titleEl = document.querySelector('input.docs-title-input');
  const title = (titleEl?.value || document.title.replace(/\s*-\s*Google Slides$/i, '') || '').trim();
  const saveEl = document.querySelector('#docs-save-indicator-badge, .docs-title-save-label, [aria-label*="Saving"]');
  const saveText = (saveEl?.getAttribute?.('aria-label') || saveEl?.textContent || '').trim();
  const saving = /saving/i.test(saveText);

  // The drawn list isn't in the slides' order (a moved slide keeps its old place in it), so
  // each slide's number is the one painted beside it.
  const thumbs = [...document.querySelectorAll('.punch-filmstrip-thumbnail')].map((el, i) => {
    const r = el.getBoundingClientRect();
    return {
      index: parseInt(el.querySelector('.punch-filmstrip-thumbnail-pagenumber')?.textContent, 10) || i + 1,
      id: el.getAttribute('data-slide-page-id') || '',
      active: !!el.querySelector('.punch-filmstrip-selected-thumbnail-pagenumber, .punch-filmstrip-selected-thumbnail'),
      x: Math.round(r.left + r.width / 2),
      y: Math.round(r.top + r.height / 2),
      visible: r.width > 4 && r.height > 4 && r.top + r.height / 2 > 0 && r.top + r.height / 2 < innerHeight,
    };
  }).sort((a, b) => a.index - b.index);
  // A long deck's last slides aren't drawn until the list is scrolled to them, but the list is
  // already as tall as all of them.
  const tall = document.querySelector('.punch-filmstrip-thumbnails')?.getBoundingClientRect().height || 0;
  const step = thumbs.length > 1 ? (thumbs.at(-1).y - thumbs[0].y) / (thumbs.at(-1).index - thumbs[0].index) : 0;
  const total = Math.max(thumbs.at(-1)?.index || 0, step > 20 ? Math.floor(tall / step) : 0);
  // The address names the open slide.
  const open = (location.href.match(/slide=id\.([\w-]+)/g) || []).at(-1)?.slice('slide=id.'.length);
  if (open && thumbs.some((t) => t.id === open)) for (const t of thumbs) t.active = t.id === open;
  const activeThumb = thumbs.find((t) => t.active);
  const notesEl = document.querySelector('#speakernotes .sketchy-text-content-text, .punch-viewer-speakernotes-text-body, #speakernotes [contenteditable="true"], #speakernotes');
  const drawn = (notesEl?.innerText || notesEl?.textContent || '').replace(/\u200B/g, '').replace(/\u00a0/g, ' ').trim();
  const notes = /^click\s+to\s+add\s+speaker\s+notes$/i.test(drawn) ? '' : drawn; // the hint in an empty one
  const nr = notesEl ? notesEl.getBoundingClientRect() : null;
  const tr = titleEl ? titleEl.getBoundingClientRect() : null;
  const slideCanvas = document.querySelector('.punch-viewer-svgpage-svgcontainer, #workspace-container svg');
  const cr = slideCanvas ? slideCanvas.getBoundingClientRect() : null;

  return {
    title,
    saving,
    saveText,
    totalSlides: total,
    activeIndex: activeThumb ? activeThumb.index : (total === 1 ? 1 : null), // unknown is not slide 1
    thumbs,
    notes,
    notesBox: nr && nr.width > 10 && nr.height > 10 ? { x: Math.round(nr.left + Math.min(nr.width / 2, 120)), y: Math.round(nr.top + Math.min(nr.height / 2, 40)) } : null,
    titleBox: tr && tr.width > 0 ? { x: Math.round(tr.left + tr.width / 2), y: Math.round(tr.top + tr.height / 2) } : null,
    canvasBox: cr && cr.width > 20 ? { x: Math.round(cr.left + cr.width / 2), y: Math.round(cr.top + cr.height / 2) } : null,
  };
}

// The shapes on the open slide in reading order, with where each sits on the slide (percent).
// Slides draws one <g id="editor-ID"> for each, and its text in groups inside that.
function pageSlideShapes() {
  const part = /-(?:bg|paragraph-\d+|bounds|border|shadow|image|clip\w*)$/i;
  const all = [...document.querySelectorAll('g[id^="editor-"]')].map((el) => ({ el, r: el.getBoundingClientRect() })).filter((s) => s.r.width > 4 && s.r.height > 4);
  if (!all.length) return null;
  // The slide itself is the widest of them.
  const page = all.reduce((a, b) => (b.r.width * b.r.height > a.r.width * a.r.height ? b : a));
  const P = page.r;
  const own = all.filter((s) => !part.test(s.el.id) && s.el !== page.el && !(s.r.width > P.width * 0.98 && s.r.height > P.height * 0.98));
  const top = own.filter((s) => !own.some((o) => o !== s && o.el.contains(s.el)));
  const pct = (v, of) => Math.round((v / of) * 100);
  return {
    page: { x: P.left, y: P.top, w: P.width, h: P.height },
    shapes: top.sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left).slice(0, 60).map((s, i) => ({
      index: i + 1, id: s.el.id, text: !!s.el.querySelector('g[id*="-paragraph-"]'),
      left: pct(s.r.left - P.left, P.width), top: pct(s.r.top - P.top, P.height), width: pct(s.r.width, P.width), height: pct(s.r.height, P.height),
      x: Math.round(s.r.left + s.r.width / 2), y: Math.round(s.r.top + s.r.height / 2),
    })),
  };
}

function pageOpenSlide(id) {
  location.hash = `#slide=id.${id}`;
  return true;
}

function pageScrollList(part) {
  const list = document.querySelector('.punch-filmstrip-scroll');
  if (list) list.scrollTop = Math.max(0, list.scrollHeight * part - list.clientHeight / 2);
  return !!list;
}

function pageScrollThumb(index) {
  const all = [...document.querySelectorAll('.punch-filmstrip-thumbnail')];
  const el = all.find((e, i) => (parseInt(e.querySelector('.punch-filmstrip-thumbnail-pagenumber')?.textContent, 10) || i + 1) === index);
  if (!el) return null;
  el.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  const r = el.getBoundingClientRect(), y = r.top + r.height / 2;
  return { x: Math.round(r.left + r.width / 2), y: Math.round(y), visible: r.width > 4 && r.height > 4 && y > 0 && y < innerHeight };
}

// The deck's .pptx export, without its pictures: only the XML of the slides, their notes and the
// list that orders them comes back, still packed ([name, packed, base64]). Unpacking them here
// fails in WebKit, whose DecompressionStream refuses its input in an extension's world.
async function pageExportDeck(presId) {
  // A second signed-in account keeps its number in the address (/u/1/).
  const user = (location.pathname.match(/^\/presentation\/(u\/\d+\/)/) || [])[1] || '';
  const res = await fetch(`${location.origin}/presentation/${user}d/${presId}/export/pptx`, { credentials: 'same-origin' });
  if (!res.ok || /text\/html/.test(res.headers.get('content-type') || '')) return { ok: false, status: res.status };
  const bytes = new Uint8Array(await res.arrayBuffer()), view = new DataView(bytes.buffer), files = [];
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return { ok: false, status: res.status };
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true), nameLen = view.getUint16(at + 28, true), head = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (!/^ppt\/(_rels\/presentation\.xml\.rels|presentation\.xml|slides\/|notesSlides\/)/.test(name) || name.endsWith('/')) continue;
    const from = head + 30 + view.getUint16(head + 26, true) + view.getUint16(head + 28, true);
    let raw = '';
    for (let k = from; k < from + size; k += 8192) raw += String.fromCharCode(...bytes.subarray(k, Math.min(k + 8192, from + size)));
    files.push([name, method === 8, btoa(raw)]);
  }
  return { ok: true, status: res.status, files };
}

function pageFindReplaceState() {
  const find = document.querySelector('input.docs-findinput-input, input[aria-label="Find" i]');
  const repl = document.querySelector('input.docs-replaceinput-input, input[aria-label="Replace with" i]');
  if (!find || !repl) return null;
  const fr = find.getBoundingClientRect();
  const rr = repl.getBoundingClientRect();
  if (fr.width < 2 || rr.width < 2) return null;
  const dlg = find.closest('[role=dialog], .docs-findandreplacedialog') || document;
  const btns = [...dlg.querySelectorAll('button, [role=button]')];
  const findBtn = (re) => {
    const b = btns.find((x) => re.test((x.getAttribute('aria-label') || x.textContent || '').trim()));
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return r.width > 2 ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), disabled: !!b.disabled || b.getAttribute('aria-disabled') === 'true' } : null;
  };
  const cb = dlg.querySelector('input[type=checkbox], [role=checkbox]');
  const cbr = cb ? cb.getBoundingClientRect() : null;
  const countEl = dlg.querySelector('.docs-findinput-count, [aria-live]');
  return {
    findBox: { x: Math.round(fr.left + fr.width / 2), y: Math.round(fr.top + fr.height / 2), value: find.value || '' },
    replBox: { x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2), value: repl.value || '' },
    matchCase: cbr && cbr.width > 2 ? { x: Math.round(cbr.left + cbr.width / 2), y: Math.round(cbr.top + cbr.height / 2), checked: !!(cb.checked || cb.getAttribute('aria-checked') === 'true') } : null,
    replaceAll: findBtn(/^replace all$/i),
    replaceOne: findBtn(/^replace$/i),
    countText: (countEl?.textContent || '').trim(),
  };
}

// ── Pack orchestration helpers ──

const TRANSIENT = /Load failed|Failed to fetch|NetworkError/i;
async function readDeck(api, tabId, presId) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await api.sleep(800 * attempt);
    try {
      const r = await api.page(tabId, pageExportDeck, [presId]);
      if (r?.ok) {
        const files = {}, dec = new TextDecoder();
        for (const [part, packed, data] of r.files) {
          const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
          files[part] = dec.decode(packed ? await inflateZip(bytes) : bytes);
        }
        return parseDeck(files);
      }
      last = new Error(`Google Slides' export could not be downloaded (HTTP ${r?.status || '?'}).`);
      if (!(r?.status === 429 || r?.status >= 500)) break;
    } catch (e) {
      last = e;
      if (!TRANSIENT.test(e?.message || '')) break;
    }
  }
  throw last;
}

async function waitSaved(api, tabId, capMs = 4000) {
  const deadline = performance.now() + capMs;
  while (performance.now() < deadline) {
    const st = await api.page(tabId, pageSlidesState);
    if (!st?.saving) return st;
    await api.sleep(250);
  }
  return api.page(tabId, pageSlidesState);
}

async function goToSlide(api, tabId, targetIndex) {
  const n = Math.floor(+targetIndex);
  const st = await api.page(tabId, pageSlidesState);
  const total = st?.totalSlides || 0;
  if (!(n >= 1) || (total > 0 && n > total)) {
    throw new Error(`Slide ${targetIndex} is out of range${total ? ` (deck has ${total} slide${total === 1 ? '' : 's'})` : ''}.`);
  }
  if (st?.activeIndex === n) return st;
  const settle = async (tries) => {
    let now;
    for (let i = 0; i < tries; i++) { // a heavy slide takes a moment to open
      await api.sleep(i ? 300 : 200);
      now = await api.page(tabId, pageSlidesState);
      if (now?.activeIndex === n) return now;
    }
    return now;
  };
  // Slides opens the slide its address names, and brings it into view in the list. Scrolling
  // the list ourselves doesn't last: Slides puts it back before the click.
  let want = st?.thumbs?.find((t) => t.index === n);
  for (let i = 0; i < 8 && !want && total; i++) { // not drawn yet
    await api.page(tabId, pageScrollList, [(n - 1) / total]);
    await api.sleep(250);
    want = (await api.page(tabId, pageSlidesState))?.thumbs?.find((t) => t.index === n);
  }
  let now = st;
  if (want?.id && await api.page(tabId, pageOpenSlide, [want.id])) now = await settle(5);
  // Then the click a person would make, so the next keys go to the list of slides.
  let pt = now?.thumbs?.find((t) => t.index === n);
  if (!pt?.visible) pt = await api.page(tabId, pageScrollThumb, [n]);
  if (pt?.visible) {
    await api.click(tabId, pt.x, pt.y);
    now = await settle(4);
  } else if (now?.activeIndex !== n) throw new Error(`Could not locate slide ${n} thumbnail in the filmstrip.`);
  if (now?.activeIndex != null && now.activeIndex !== n) throw new Error(`Asked for slide ${n}, but slide ${now.activeIndex} is open.`);
  return now;
}

export const shapeList = (shapes) => shapes.map((s) => `[${s.index}] ${s.text ? 'text' : 'shape'}, ${s.left}% from the left, ${s.top}% from the top, ${s.width}% × ${s.height}% of the slide`).join('\n');

// Writes one box's text, or adds a box. Slides says nothing about where the caret is, so
// the deck's export before and after is what tells whether the right text changed.
async function writeBox(api, id, pid, a, mod) {
  const st = a.slide != null ? await goToSlide(api, id, a.slide) : await api.page(id, pageSlidesState);
  const n = st?.activeIndex || Math.floor(+a.slide) || 1, want = String(a.text ?? '').replace(/\r\n?/g, '\n');
  if (!want.trim()) throw new Error('gslides_edit box needs text, what the box should say. Nothing was changed.');
  const drawn = await api.page(id, pageSlideShapes);
  if (!drawn) throw new Error('Could not find the shapes of this slide on the page. Nothing was changed.');
  const linesOf = async () => (await readDeck(api, id, pid))[n - 1]?.plain || [];
  const before = await linesOf();
  if (a.box === 'new') {
    const { page } = drawn;
    await api.exec('menu', { path: ['Insert', 'Text box'], tab_id: id });
    await api.sleep(200);
    await api.click(id, Math.round(page.x + page.w * Math.min(95, Math.max(1, +(a.left ?? 10))) / 100), Math.round(page.y + page.h * Math.min(95, Math.max(1, +(a.top ?? 40))) / 100));
    await api.sleep(250);
  } else {
    const box = drawn.shapes.find((s) => s.index === Math.floor(+a.box));
    if (!box) throw new Error(`Slide ${n} has no box ${a.box}. Nothing was changed. Its boxes:\n${shapeList(drawn.shapes) || '(none)'}`);
    await api.click(id, box.x, box.y, 2);
    await api.sleep(250);
    await api.keys(id, `${mod}+a`);
  }
  await api.insertText(id, want);
  await api.sleep(150);
  // Out of the text, then out of the box: the next keys belong to the slide.
  await api.keys(id, 'Escape*2');
  let now = [];
  const lines = want.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  let ok = false;
  for (let i = 0; i < 4 && !ok; i++) {
    if (i) await api.sleep(700);
    await waitSaved(api, id, 3000);
    now = await linesOf();
    ok = lines.every((l) => now.some((x) => x.includes(l)));
  }
  const what = a.box === 'new' ? 'a new text box' : `box ${a.box}`;
  if (!ok) throw new Error(`Typed into ${what} on slide ${n}, but the deck's export does not show the text. Take a screenshot before trying again (${mod}+z undoes what was typed).`);
  const gone = before.filter((l) => !now.includes(l) && !lines.includes(l));
  return {
    text: `Wrote ${what} on slide ${n}. Read back from the export.${gone.length ? ` It replaced: ${gone.slice(0, 6).map((l) => `"${clip(l, 60)}"`).join(', ')}${gone.length > 6 ? ` and ${gone.length - 6} more lines` : ''}. If that was not this box's text, press ${mod}+z.` : ''}`,
    label: a.box === 'new' ? `Added a text box on slide ${n}` : `Wrote box ${a.box} on slide ${n}`,
  };
}

async function run(name, a, api) {
  const id = await api.resolveTab(a);
  const tab = await chrome.tabs.get(id);
  const pid = presIdOf(tab.url);
  if (!pid) {
    throw new Error('This tab is not an open Google Slides presentation. Open a deck (or slides.new) first.');
  }
  const mod = api.MAC ? 'Meta' : 'Control';

  if (name === 'gslides_share') return shareFile(name, a, api, id);
  switch (name) {
    case 'gslides_read': {
      const fmt = a.format === 'text' ? 'text' : 'outline';
      const maxChars = Math.max(500, Math.min(40000, Math.floor(+a.max_chars || 12000)));
      const st = await api.page(id, pageSlidesState);
      let slides = [];
      let partial = '';
      try { slides = await readDeck(api, id, pid); } catch (e) {
        partial = `what is on the slides could not be read (${e.message}) Only their number is known; a screenshot shows them.`;
        slides = (st?.thumbs || []).map((t) => ({ index: t.index, title: '(not read)', lines: [], text: '(not read)' }));
      }
      const total = Math.max(st?.totalSlides || 0, slides.length);
      const indices = parseSlideRange(a.slides, total || Infinity);
      const shapes = a.boxes ? (await api.page(id, pageSlideShapes))?.shapes || [] : null;
      const text = (shapes ? `Boxes on slide ${st?.activeIndex ?? '?'} (for gslides_edit box):\n${shapeList(shapes) || '(none found)'}\n\n` : '') + formatSlides(slides, {
        title: st?.title || '',
        activeIndex: st?.activeIndex ?? null,
        total,
        notes: st?.notes || '',
        indices,
        query: a.query || '',
        format: fmt,
        maxChars,
        partial,
      });
      return { text, label: `Read “${api.clip(st?.title || 'Slides', 32)}” (${total} slides)` };
    }

    case 'gslides_slide': {
      const action = String(a.action || '').toLowerCase();
      if (action === 'go') {
        if (a.slide == null) throw new Error('gslides_slide action:"go" needs slide (1-based index).');
        const after = await goToSlide(api, id, a.slide);
        return {
          text: `Moved to slide ${after?.activeIndex || a.slide} of ${after?.totalSlides || '?'}.${after?.notes ? `\nNotes: ${clip(after.notes, 300)}` : ''}`,
          label: `Slide ${after?.activeIndex || a.slide}`,
        };
      }
      if (action === 'add') {
        const before = a.slide != null ? await goToSlide(api, id, a.slide) : await api.page(id, pageSlidesState);
        const prevCount = before?.totalSlides || 0;
        await api.exec('menu', { path: ['Slide', 'New slide'], tab_id: id });
        await api.sleep(300);
        if (a.layout) {
          await api.exec('menu', { path: ['Slide', 'Apply layout', String(a.layout)], tab_id: id });
          await api.sleep(200);
        }
        const after = await waitSaved(api, id, 3000);
        const nowCount = after?.totalSlides || prevCount;
        const ok = !prevCount || nowCount > prevCount;
        return {
          text: `${ok ? 'Added' : 'Requested'} new slide${a.layout ? ` (layout "${a.layout}")` : ''}: now on slide ${after?.activeIndex || '?'} of ${nowCount}.${ok ? '' : ' Warning: slide count did not increase.'}`,
          label: `Added slide ${after?.activeIndex || ''}`.trim(),
        };
      }
      if (action === 'duplicate') {
        const before = a.slide != null ? await goToSlide(api, id, a.slide) : await api.page(id, pageSlidesState);
        const prevCount = before?.totalSlides || 0;
        await api.exec('menu', { path: ['Slide', 'Duplicate slide'], tab_id: id });
        await api.sleep(300);
        const after = await waitSaved(api, id, 3000);
        const nowCount = after?.totalSlides || prevCount;
        return {
          text: `Duplicated slide ${before?.activeIndex || a.slide || '?'}: now on slide ${after?.activeIndex || '?'} of ${nowCount}.`,
          label: `Duplicated slide ${before?.activeIndex || a.slide || ''}`.trim(),
        };
      }
      if (action === 'delete') {
        const before = a.slide != null ? await goToSlide(api, id, a.slide) : await api.page(id, pageSlidesState);
        const idx = before?.activeIndex || a.slide || '?';
        if (api.askMode?.() && api.askMode() !== 'off' && api.askUser) {
          await api.askUser(id, `Delete slide ${idx} from “${clip(before?.title || 'presentation', 40)}”`, `The user denied deleting slide ${idx}, so nothing was changed.`);
        }
        const prevCount = before?.totalSlides || 0;
        await api.exec('menu', { path: ['Slide', 'Delete slide'], tab_id: id });
        await api.sleep(300);
        const after = await waitSaved(api, id, 3000);
        const nowCount = after?.totalSlides || 0;
        return {
          text: `Deleted slide ${idx}: deck now has ${nowCount} slide${nowCount === 1 ? '' : 's'} (was ${prevCount}).`,
          label: `Deleted slide ${idx}`,
        };
      }
      if (action === 'move') {
        if (a.to == null) throw new Error('gslides_slide action:"move" needs to ("up", "down", "start", "end", or a 1-based slide number).');
        const before = a.slide != null ? await goToSlide(api, id, a.slide) : await api.page(id, pageSlidesState);
        const cur = before?.activeIndex || 1;
        const total = before?.totalSlides || 0;
        const raw = String(a.to).trim().toLowerCase();
        if (raw === 'start' || raw === 'beginning' || raw === 'first') {
          await api.exec('menu', { path: ['Slide', 'Move', 'Move slide to beginning'], tab_id: id });
        } else if (raw === 'end' || raw === 'last') {
          await api.exec('menu', { path: ['Slide', 'Move', 'Move slide to end'], tab_id: id });
        } else if (raw === 'up') {
          await api.exec('menu', { path: ['Slide', 'Move', 'Move slide up'], tab_id: id });
        } else if (raw === 'down') {
          await api.exec('menu', { path: ['Slide', 'Move', 'Move slide down'], tab_id: id });
        } else {
          const dest = Math.floor(+raw);
          if (!(dest >= 1) || (total && dest > total)) throw new Error(`Invalid destination slide "${a.to}" (deck has ${total} slides).`);
          if (dest === 1) await api.exec('menu', { path: ['Slide', 'Move', 'Move slide to beginning'], tab_id: id });
          else if (total && dest === total) await api.exec('menu', { path: ['Slide', 'Move', 'Move slide to end'], tab_id: id });
          else {
            const step = dest > cur ? 'Move slide down' : 'Move slide up';
            for (let i = 0; i < Math.abs(dest - cur); i++) {
              await api.exec('menu', { path: ['Slide', 'Move', step], tab_id: id });
              await api.sleep(150);
            }
          }
        }
        const after = await waitSaved(api, id, 3000);
        return {
          text: `Moved slide ${cur} → slide ${after?.activeIndex || a.to}.`,
          label: `Moved slide ${cur} → ${after?.activeIndex || a.to}`,
        };
      }
      if (action === 'rename') {
        const title = String(a.title || '').trim();
        if (!title) throw new Error('gslides_slide action:"rename" needs title.');
        const st = await api.page(id, pageSlidesState);
        if (!st?.titleBox) throw new Error('Could not find the presentation title box.');
        await clickInto(api, id, st.titleBox, 'box', 'The title box');
        await api.keys(id, `${mod}+a`);
        await api.insertText(id, title);
        await api.keys(id, 'Enter');
        const after = await waitSaved(api, id, 3000);
        return {
          text: `Renamed presentation to "${after?.title || title}".`,
          label: `Renamed to “${api.clip(after?.title || title, 28)}”`,
        };
      }
      throw new Error('gslides_slide action must be "go", "add", "duplicate", "delete", "move", or "rename".');
    }

    case 'gslides_edit': {
      const hasNotes = a.notes != null;
      const hasReplace = a.replace != null;
      const hasBox = a.box != null && a.box !== '';
      if (!hasNotes && !hasReplace && !hasBox) {
        throw new Error('gslides_edit needs notes (to set speaker notes), box + text (to write one box), or replace + text (for find-and-replace across the deck).');
      }
      if (hasNotes + hasReplace + hasBox > 1) {
        throw new Error('Pass only one of notes, box + text, or replace + text in one gslides_edit call.');
      }
      if (hasBox) return writeBox(api, id, pid, { ...a, box: /^new$/i.test(String(a.box).trim()) ? 'new' : a.box }, mod);
      if (hasNotes) {
        if (a.slide != null) await goToSlide(api, id, a.slide);
        let st = await api.page(id, pageSlidesState);
        if (!st?.notesBox) {
          await api.exec('menu', { path: ['View', 'Show speaker notes'], tab_id: id });
          await api.sleep(250);
          st = await api.page(id, pageSlidesState);
        }
        if (!st?.notesBox) throw new Error('Speaker notes area is not visible on screen.');
        await clickInto(api, id, st.notesBox, 'notes', 'The speaker notes');
        if (a.append_notes) {
          await api.keys(id, api.MAC ? 'Meta+ArrowDown' : 'Control+End');
          if (st.notes) await api.keys(id, 'Enter');
        } else {
          await api.keys(id, `${mod}+a`);
          await api.keys(id, 'Backspace');
        }
        const want = String(a.notes);
        if (want) await api.insertText(id, want);
        const after = await waitSaved(api, id, 3000);
        const got = after?.notes || '', flat = (t) => t.replace(/\s+/g, ' ').trim(); // Slides shows spaces as no-break ones
        const matched = !want || flat(got).includes(flat(want).slice(0, 80));
        return {
          text: `Updated speaker notes on slide ${after?.activeIndex || a.slide || '?'}.${matched ? ' Read back from speaker notes.' : ` Warning: notes now read "${clip(got, 120)}".`}`,
          label: `Updated slide ${after?.activeIndex || a.slide || ''} notes`.trim(),
        };
      }
      // Find & Replace across the deck.
      const findStr = String(a.replace);
      if (!findStr) throw new Error('gslides_edit replace cannot be empty.');
      const replStr = String(a.text ?? '');
      await api.keys(id, api.MAC ? 'Meta+Shift+h' : 'Control+h');
      await api.sleep(300);
      let dlg = await api.page(id, pageFindReplaceState);
      if (!dlg) {
        await api.exec('menu', { path: ['Edit', 'Find and replace'], tab_id: id });
        await api.sleep(300);
        dlg = await api.page(id, pageFindReplaceState);
      }
      if (!dlg) throw new Error('Could not open the Google Slides Find and replace dialog. Nothing was changed.');
      await clickInto(api, id, dlg.findBox, 'box', 'The Find box');
      await api.keys(id, `${mod}+a`);
      await api.insertText(id, findStr);
      await clickInto(api, id, dlg.replBox, 'box', 'The Replace with box');
      await api.keys(id, `${mod}+a`);
      if (replStr) await api.insertText(id, replStr);
      else await api.keys(id, 'Backspace');
      if (a.match_case != null && dlg.matchCase && dlg.matchCase.checked !== !!a.match_case) {
        await api.click(id, dlg.matchCase.x, dlg.matchCase.y);
      }
      await api.sleep(250);
      dlg = await api.page(id, pageFindReplaceState);
      const countText = dlg?.countText || '';
      if (!dlg?.replaceAll || dlg.replaceAll.disabled) {
        await api.keys(id, 'Escape');
        throw new Error(`No matches found for "${clip(findStr, 60)}"${countText ? ` (${countText})` : ''}. Nothing was changed.`);
      }
      await api.click(id, dlg.replaceAll.x, dlg.replaceAll.y);
      await api.sleep(300);
      await api.keys(id, 'Escape');
      await waitSaved(api, id, 3500);
      let verifyNote = '';
      try {
        const afterTxt = (await readDeck(api, id, pid)).flatMap((sl) => [...sl.plain, sl.notes]).join('\n');
        const hasNew = !replStr || afterTxt.includes(replStr);
        const stillOld = afterTxt.includes(findStr);
        verifyNote = hasNew && !stillOld
          ? ' Verified against export.'
          : !hasNew ? ' Warning: replacement text was not found in the export.' : ' Note: some occurrences of the original text remain in the export.';
      } catch {
        verifyNote = ' Export readback unavailable.';
      }
      return {
        text: `Replaced "${clip(findStr, 60)}" with "${clip(replStr, 60)}"${countText ? ` (${countText})` : ''}.${verifyNote}`,
        label: `Replaced “${api.clip(findStr, 24)}”`,
      };
    }

    default:
      throw new Error(`Unknown Google Slides tool ${name}`);
  }
}

const fn = (name, description, properties, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});

const tabProp = { tab_id: { type: 'integer', description: 'Optional tab id; defaults to current tab' } };

export default {
  id: 'gslides',
  title: 'Google Slides',
  match: (url) => PRES_RE.test(String(url || '')) || NEW_RE.test(String(url || '')),
  opening: 'gslides_read',
  finalCheck: 'gslides_read',
  prompt: `Google Slides tools are loaded (slides render on SVG/canvas, so DOM snapshots miss slide text and notes):
- Read slides cleanly with gslides_read (reads the deck via export: text, tables, images and their alt text, shape colours, links, speaker notes; pass slides:"1-5" or query to focus). It is also the check for your own edits. Never screenshot just to read slide text.
- Manage slides with gslides_slide(action:"go", slide:3), action:"add" (optional layout), "duplicate", "delete", "move" (to:"up"|"down"|"start"|"end"|number), or "rename" (title).
- Edit speaker notes with gslides_edit(notes:"...", slide:2) or find-and-replace text across the deck with gslides_edit(replace:"old", text:"new").
- Write one text box: gslides_read(boxes:true) numbers the open slide's boxes, then gslides_edit(box:"2", slide:3, text:"...") replaces that box's text; box:"new" adds a text box.
- Share with gslides_share(access:"anyone", role:"viewer"); it checks the Share dialog and returns the link.`,
  icon(name, a = {}) {
    switch (name) {
      case 'gslides_read': return 'layers';
      case 'gslides_slide': return a.action === 'add' ? 'plus' : a.action === 'delete' ? 'trash-2' : a.action === 'rename' ? 'type' : a.action === 'move' ? 'move' : 'layers';
      case 'gslides_edit': return a.notes != null ? 'sticky-note' : 'square-pen';
      case 'gslides_share': return 'globe';
      default: return 'layers';
    }
  },
  preLabel(name, a = {}) {
    switch (name) {
      case 'gslides_read': return a.slides ? `Reading slides ${a.slides}` : 'Reading presentation';
      case 'gslides_slide': return a.action === 'go' ? `Going to slide ${a.slide || ''}` : a.action === 'add' ? 'Adding slide' : a.action === 'delete' ? `Deleting slide ${a.slide || ''}` : a.action === 'rename' ? 'Renaming presentation' : 'Updating slides';
      case 'gslides_edit': return a.notes != null ? 'Editing speaker notes' : a.box != null ? 'Writing a text box' : 'Replacing text in slides';
      case 'gslides_share': return a.access || a.role ? `Sharing (${a.role || a.access})` : 'Checking sharing settings';
      default: return name;
    }
  },
  tools: [
    fn('gslides_read', 'Read a Google Slides presentation from its export: every slide\'s title, text (**bold**, [links](…), • bullets), tables, images with their alt text, filled shapes and speaker notes, and which slide is open.', {
      boxes: { type: 'boolean', description: 'Also number the boxes on the open slide, with their places, for gslides_edit box' },
      format: { type: 'string', enum: ['outline', 'text'], description: 'outline (default) shortens long slides; text gives everything' },
      max_chars: { type: 'integer', description: 'Character cap (default 12000, max 40000)' },
      query: { type: 'string', description: 'Optional space-separated terms to filter slides' },
      slides: { type: 'string', description: 'Optional 1-based slide selector, e.g. "3", "1-5", or "1,4,6"' },
      ...tabProp,
    }),
    fn('gslides_slide', 'Navigate to, add, duplicate, delete, reorder slides, or rename the Google Slides presentation.', {
      action: { type: 'string', enum: ['go', 'add', 'duplicate', 'delete', 'move', 'rename'], description: 'Slide operation to perform' },
      layout: { type: 'string', description: 'Optional layout name for action:"add", e.g. "Title and Body"' },
      slide: { type: 'integer', minimum: 1, description: '1-based slide index' },
      ...tabProp,
      title: { type: 'string', description: 'New presentation title for action:"rename"' },
      to: { type: 'string', description: 'Destination for action:"move": "up", "down", "start", "end", or a 1-based slide number' },
    }, ['action']),
    fn('gslides_edit', 'Set or append speaker notes on a slide, write one text box or add one, or find-and-replace text across the Google Slides deck with export verification.', {
      append_notes: { type: 'boolean', description: 'Append to existing speaker notes instead of replacing them' },
      box: { type: 'string', description: 'The box to write `text` into: its number from gslides_read boxes:true (all its text is replaced), or "new" for a new text box' },
      left: { type: 'number', description: 'For box:"new": how far from the left of the slide, in percent (default 10)' },
      match_case: { type: 'boolean', description: 'Case-sensitive match for replace' },
      notes: { type: 'string', description: 'Speaker notes text to write on the current or specified slide' },
      replace: { type: 'string', description: 'Exact text to find across the presentation' },
      slide: { type: 'integer', minimum: 1, description: 'Optional 1-based slide number for notes or box' },
      ...tabProp,
      text: { type: 'string', description: 'Replacement text for replace, or the text of box' },
      top: { type: 'number', description: 'For box:"new": how far from the top of the slide, in percent (default 40)' },
    }),
    shareTool('gslides_share'),
  ],
  exec: run,
};
