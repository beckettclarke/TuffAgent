// Text out of the Office and e-book files people attach or link: .docx, .xlsx,
// .pptx and .epub. All four are ZIPs of XML, so unzip (xlsx.js) and a small tag
// reader do it: no DOM, no dependency, nothing in the file is run or fetched.
import { cellRC, colLetter, unXml, unzip, xmlAttr } from './xlsx.js';

export const OFFICE_NAMES = { docx: 'Word document', xlsx: 'spreadsheet', pptx: 'presentation', epub: 'e-book' };
// Text kept per file. Past it the rest is left out and the result says so.
export const OFFICE_MAX_CHARS = 2_000_000;
// All the parts read from one file, inflated: a crafted ZIP can't fill memory.
const OFFICE_MAX_BYTES = 160 * 1024 * 1024;

const EXT = { docx: 'docx', docm: 'docx', dotx: 'docx', xlsx: 'xlsx', xlsm: 'xlsx', xltx: 'xlsx', pptx: 'pptx', pptm: 'pptx', ppsx: 'pptx', epub: 'epub' };
const extKind = (name) => EXT[/\.([a-z0-9]+)$/i.exec(String(name || '').trim())?.[1]?.toLowerCase()] || null;

// 'docx' | 'xlsx' | 'pptx' | 'epub' | null, from a file's name and type. A type
// that names something else wins over the extension; a generic one doesn't.
export function officeKind({ name, type } = {}) {
  const t = String(type || '').split(';')[0].trim().toLowerCase();
  if (t === 'application/epub+zip') return 'epub';
  if (/wordprocessingml|ms-word\.(document|template)\.macroenabled/.test(t)) return 'docx';
  if (/spreadsheetml|ms-excel\.(sheet|template)\.macroenabled/.test(t)) return 'xlsx';
  if (/presentationml|ms-powerpoint\.(presentation|slideshow|template)\.macroenabled/.test(t)) return 'pptx';
  if (t && !/^(application\/(octet-stream|x-octet-stream|binary|force-download|x-download|zip|x-zip-compressed|download)|binary\/octet-stream)$/.test(t)) return null;
  return extKind(name);
}

export class OfficeError extends Error {}

const dec = new TextDecoder();
const local = (n) => n.slice(n.indexOf(':') + 1);

// Every tag and run of text in order: fn({ open, close, empty, name, attrs, text }).
// Return false from fn to stop.
export function walk(xml, fn) {
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<(\/?)([^\s/>]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  for (let m; (m = re.exec(xml));) {
    if (m[3]) { if (fn({ name: local(m[3]), close: !!m[2], empty: !!m[5], attrs: m[4] }) === false) return; }
    else if (m[1] != null || m[6] != null) { if (fn({ text: m[1] ?? unXml(m[6]) }) === false) return; }
  }
}

const tidy = (s) => s.replace(/[ \t\u00a0]+/g, ' ').trim();
const cellText = (s) => tidy(s.replace(/\s*\n\s*/g, ' / ')).replace(/( \/ )+$/, '');

// A folder-relative part name, as a relationship gives it ("../media/x", "/word/x").
export function partPath(from, target) {
  const t = String(target || '').split('#')[0];
  let p = t;
  try { p = decodeURIComponent(t); } catch {}
  const out = p.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const s of p.split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); }
  return out.join('/');
}
const relsPath = (part) => part.replace(/([^/]*)$/, '_rels/$1.rels');
function relsOf(xml, part) {
  const out = new Map();
  walk(xml || '', (t) => {
    if (t.name !== 'Relationship' || t.close) return;
    const external = xmlAttr(t.attrs, 'TargetMode') === 'External', target = xmlAttr(t.attrs, 'Target') || '';
    out.set(xmlAttr(t.attrs, 'Id'), { type: (xmlAttr(t.attrs, 'Type') || '').split('/').pop(), external, target: external ? target : partPath(part, target) });
  });
  return out;
}

// Word and PowerPoint text, block by block. Tables become one line per row
// ("a | b"), a table inside a cell joins that cell.
class Blocks {
  constructor() { this.out = []; this.size = 0; this.line = ''; this.tables = []; this.full = false; }
  add(s) { this.line += s; }
  // A paragraph ended: into the open cell, or a line of its own.
  end(prefix = '') {
    const s = this.line.split('\n').map(tidy).join('\n').trim();
    this.line = '';
    const t = this.tables.at(-1);
    if (t) { if (s) t.cell += (t.cell ? '\n' : '') + s; return; }
    if (s) this.push(prefix + s);
  }
  push(s) { if (this.full) return; this.out.push(s); this.size += s.length + 1; if (this.size > OFFICE_MAX_CHARS) this.full = true; }
  table(open) {
    if (open) { this.end(); this.tables.push({ row: null, cell: '' }); return; }
    this.tables.pop();
  }
  row(open) {
    const t = this.tables.at(-1);
    if (!t) return;
    if (open) { t.row = []; return; }
    const s = (t.row || []).some(Boolean) ? t.row.join(' | ') : '';
    t.row = null;
    const outer = this.tables.at(-2);
    if (!s) return;
    if (outer) outer.cell += (outer.cell ? '\n' : '') + s; else this.push(s);
  }
  cell(open) {
    const t = this.tables.at(-1);
    if (!t) return;
    if (open) { t.cell = ''; return; }
    this.end();
    t.row?.push(cellText(t.cell)); t.cell = '';
  }
}

// ── Word ──
// Headings keep their level (#), list items their dash, links their address.
// Deleted text of tracked changes is left out; footnotes follow at the end.
function wordBlocks(xml, rels, b, { styles = new Map() } = {}) {
  let inText = 0, skip = 0, prefix = '', link = null;
  walk(xml, (t) => {
    if (b.full) return false;
    if (t.text != null) { if (inText && !skip) b.add(t.text); return; }
    const { name: n, close, empty } = t;
    // Fallback repeats what Choice already said, for older readers.
    if (n === 'Fallback' || n === 'del' || n === 'moveFrom') { if (!empty) skip += close ? -1 : 1; return; }
    if (skip) return;
    if (n === 't') { if (!empty) inText = close ? 0 : 1; return; }
    if (n === 'tab' && !close && !/w:val=/.test(t.attrs)) b.add('\t');
    else if ((n === 'br' || n === 'cr') && !close) b.add('\n');
    else if (n === 'noBreakHyphen' && !close) b.add('-');
    else if (n === 'footnoteReference' || n === 'endnoteReference') { if (!close) b.add(`[note ${xmlAttr(t.attrs, 'w:id')}]`); }
    else if (n === 'pStyle' && !close) { const l = styles.get(xmlAttr(t.attrs, 'w:val')); if (l) prefix = '#'.repeat(l) + ' '; }
    else if (n === 'numId' && !close) { if (!prefix && xmlAttr(t.attrs, 'w:val') !== '0') prefix = '- '; }
    else if (n === 'hyperlink') {
      if (!close && !empty) { const r = rels.get(xmlAttr(t.attrs, 'r:id')); link = r?.external ? { url: r.target, at: b.line.length } : null; }
      else if (close && link) { const said = b.line.slice(link.at); if (said.trim() && !said.includes(link.url)) b.add(` (${link.url})`); link = null; }
    }
    else if (n === 'p') { if (close || empty) { b.end(b.tables.length ? '' : prefix); } prefix = ''; }
    else if (n === 'tbl') b.table(!close);
    else if (n === 'tr') b.row(!close);
    else if (n === 'tc') b.cell(!close);
  });
  b.end(prefix);
}

// Style id → heading level: "heading 2", Title, or an outline level of its own.
function headingStyles(xml) {
  const out = new Map(['Title', 'Heading1', 'Heading2', 'Heading3', 'Heading4', 'Heading5', 'Heading6'].map((s, i) => [s, Math.max(1, i)]));
  let id = null;
  walk(xml || '', (t) => {
    if (t.close) { if (t.name === 'style') id = null; return; }
    if (t.name === 'style') id = xmlAttr(t.attrs, 'w:type') === 'paragraph' ? xmlAttr(t.attrs, 'w:styleId') : null;
    else if (id && t.name === 'name') { const m = /^heading ([1-6])$/i.exec(xmlAttr(t.attrs, 'w:val') || ''); if (m) out.set(id, +m[1]); else if (/^title$/i.test(xmlAttr(t.attrs, 'w:val') || '')) out.set(id, 1); }
    else if (id && t.name === 'outlineLvl' && !out.has(id)) { const l = +xmlAttr(t.attrs, 'w:val'); if (l >= 0 && l < 6) out.set(id, l + 1); }
  });
  return out;
}

async function readDocx(open, note) {
  const root = await open.main('word/document.xml');
  const names = [root, relsPath(root)];
  const first = await open(names);
  if (!first.get(root)) throw new OfficeError('there is no document in the file');
  const rels = relsOf(first.get(relsPath(root)), root);
  const by = (type) => [...rels.values()].find((r) => r.type === type && !r.external)?.target;
  const more = ['styles', 'footnotes', 'endnotes', 'comments'].map((k) => [k, by(k)]);
  const parts = await open(more.flatMap(([, p]) => (p ? [p, relsPath(p)] : [])));
  const styles = headingStyles(parts.get(more[0][1]));
  const b = new Blocks();
  wordBlocks(first.get(root), rels, b, { styles });
  for (const [k, p] of more.slice(1)) {
    const xml = p && parts.get(p);
    if (!xml) continue;
    const one = { footnotes: 'footnote', endnotes: 'endnote', comments: 'comment' }[k];
    const pr = relsOf(parts.get(relsPath(p)), p), list = [];
    for (const m of xml.matchAll(new RegExp(`<w:${one}\\b([^>]*)>([\\s\\S]*?)</w:${one}>`, 'g'))) {
      if (/separator|continuationNotice/i.test(xmlAttr(m[1], 'w:type') || '')) continue;
      const nb = new Blocks();
      wordBlocks(m[2], pr, nb);
      const s = nb.out.join(' / ');
      if (s) list.push(k === 'comments' ? `- ${xmlAttr(m[1], 'w:author') || 'Someone'}: ${s}` : `[note ${xmlAttr(m[1], 'w:id')}] ${s}`);
    }
    if (list.length) b.push(`\n[${k}]\n${list.join('\n')}`);
  }
  if (b.full) note(`only the first ${OFFICE_MAX_CHARS.toLocaleString('en-US')} characters were read`);
  return b.out.join('\n');
}

// ── PowerPoint ──
function slideBlocks(xml, b, { notes = false } = {}) {
  let inText = false, skip = 0, field = false, ph = null;
  walk(xml, (t) => {
    if (b.full) return false;
    if (t.text != null) { if (inText && !skip && !field && !(notes && ph !== 'body')) b.add(t.text); return; }
    const { name: n, close, empty } = t;
    if (n === 'Fallback') { if (!empty) skip += close ? -1 : 1; return; }
    if (skip) return;
    if (n === 'sp') ph = null;
    // The slide number and date the layout fills in are not content.
    else if (n === 'ph' && !close) { ph = xmlAttr(t.attrs, 'type') || 'body'; }
    else if (n === 'fld') { if (!empty) field = !close && /^(slidenum|datetime)/.test(xmlAttr(t.attrs, 'type') || ''); }
    else if (n === 't') inText = !close && !empty;
    else if (n === 'br' && !close) b.add('\n');
    else if (n === 'p' && (close || empty)) b.end(!notes && /^(title|ctrTitle)$/.test(ph || '') ? '# ' : '');
    else if (n === 'tbl') b.table(!close);
    else if (n === 'tr') b.row(!close);
    else if (n === 'tc') b.cell(!close);
  });
  b.end();
}

async function readPptx(open, note) {
  const root = await open.main('ppt/presentation.xml');
  const top = await open([root, relsPath(root)]);
  if (!top.get(root)) throw new OfficeError('there is no presentation in the file');
  const rels = relsOf(top.get(relsPath(root)), root), slides = [];
  walk(top.get(root), (t) => { if (t.name === 'sldId' && !t.close) { const r = rels.get(xmlAttr(t.attrs, 'r:id')); if (r) slides.push(r.target); } });
  const parts = await open(slides.flatMap((s) => [s, relsPath(s)]));
  const notesOf = new Map(slides.map((s) => [s, [...relsOf(parts.get(relsPath(s)), s).values()].find((r) => r.type === 'notesSlide')?.target]));
  const notes = await open([...notesOf.values()].filter(Boolean));
  const out = [];
  let size = 0;
  for (const [i, s] of slides.entries()) {
    const xml = parts.get(s) || '', b = new Blocks(), nb = new Blocks();
    slideBlocks(xml, b);
    if (notes.get(notesOf.get(s))) slideBlocks(notes.get(notesOf.get(s)), nb, { notes: true });
    const hidden = /<p:sld\b[^>]*\bshow="(?:0|false)"/.test(xml) ? ' (hidden)' : '';
    const text = `[slide ${i + 1} of ${slides.length}]${hidden}\n${b.out.join('\n') || '(no text on this slide)'}${nb.out.length ? `\nSpeaker notes: ${nb.out.join('\n')}` : ''}`;
    if ((size += text.length) > OFFICE_MAX_CHARS) { note(`only the first ${i} of ${slides.length} slides were read`); break; }
    out.push(text);
  }
  return out.join('\n\n');
}

// ── Excel ──
// Whether a number format shows a date or a time (built-in ids, or a custom
// code with date letters outside quotes, brackets and escapes).
export function dateFormat(id, code) {
  if ((id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58)) return true;
  if (!code) return false;
  const bare = code.split(';')[0].replace(/"[^"]*"|\\.|_.|\*./g, '').replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '').replace(/general/gi, '');
  return /[ymdhs]/i.test(bare);
}
// An Excel serial as a date, a date and time, or a time.
export function serialDate(n, from1904 = false) {
  if (!(n >= 0) || n >= 2958466) return null;
  // Excel counts a 29 February 1900 that never was.
  const days = from1904 ? n + 1462 : n < 60 ? n + 1 : n;
  const iso = new Date(Math.round((days - 25569) * 86400) * 1000).toISOString();
  const time = iso.slice(11, 19).replace(/:00$/, '');
  if (n < 1 && !from1904) return time;
  return n % 1 ? `${iso.slice(0, 10)} ${time}` : iso.slice(0, 10);
}
const plainNumber = (v) => { const n = Number(v); return v === '' || !Number.isFinite(n) ? v : String(+n.toPrecision(15)); };

function cellFormats(xml) {
  const codes = new Map(), xfs = [];
  let inXfs = false;
  walk(xml || '', (t) => {
    if (t.name === 'cellXfs') inXfs = !t.close && !t.empty;
    else if (t.close) return;
    else if (t.name === 'numFmt') codes.set(+xmlAttr(t.attrs, 'numFmtId'), xmlAttr(t.attrs, 'formatCode') || '');
    else if (t.name === 'xf' && inXfs) xfs.push(+xmlAttr(t.attrs, 'numFmtId') || 0);
  });
  return xfs.map((id) => (dateFormat(id, codes.get(id)) ? 'date' : id === 9 || id === 10 || /%/.test((codes.get(id) || '').replace(/"[^"]*"|\\./g, '')) ? 'percent' : ''));
}

function sharedStrings(xml) {
  const out = [];
  let cur = null, inText = false, ruby = false;
  walk(xml || '', (t) => {
    if (t.text != null) { if (inText && !ruby && cur != null) cur += t.text; return; }
    if (t.name === 'si') { if (t.empty) out.push(''); else if (t.close) { out.push(cur); cur = null; } else cur = ''; }
    else if (t.name === 't') inText = !t.close && !t.empty;
    else if (t.name === 'rPh') ruby = !t.close && !t.empty; // how a name is pronounced, not what the cell says
  });
  return out;
}

async function readXlsx(open, note) {
  const root = await open.main('xl/workbook.xml');
  const top = await open([root, relsPath(root)]);
  if (!top.get(root)) throw new OfficeError('there is no workbook in the file');
  const rels = relsOf(top.get(relsPath(root)), root), sheets = [];
  let from1904 = false;
  walk(top.get(root), (t) => {
    if (t.close) return;
    if (t.name === 'workbookPr') from1904 = /^(1|true)$/.test(xmlAttr(t.attrs, 'date1904') || '');
    else if (t.name === 'sheet') { const r = rels.get(xmlAttr(t.attrs, 'r:id')); if (r) sheets.push({ name: xmlAttr(t.attrs, 'name') || '', hidden: /hidden/i.test(xmlAttr(t.attrs, 'state') || ''), part: r.target, chart: r.type !== 'worksheet' }); }
  });
  const by = (type) => [...rels.values()].find((r) => r.type === type && !r.external)?.target;
  const shared = by('sharedStrings'), style = by('styles');
  const aux = await open([shared, style].filter(Boolean));
  const strings = sharedStrings(aux.get(shared)), formats = cellFormats(aux.get(style));
  const out = [];
  let left = OFFICE_MAX_CHARS;
  for (const [i, s] of sheets.entries()) {
    if (left <= 0) { note(`only the first ${i} of ${sheets.length} sheets were read`); break; }
    const head = `[sheet ${i + 1} of ${sheets.length}: ${s.name}]${s.hidden ? ' (hidden)' : ''}`;
    if (s.chart) { out.push(`${head}\n(a chart, no cells)`); continue; }
    const xml = (await open([s.part])).get(s.part) || '';
    const rows = [];
    let r = 0, c = 0, width = 0, cells = null, cell = null, into = null, cut = false;
    const value = () => {
      const { type, v, f, is, style: st } = cell;
      if (type === 's') return strings[+v] ?? '';
      if (type === 'inlineStr') return is;
      if (type === 'b') return v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : v;
      if (v === '') return f ? `=${f}` : '';
      if (type === 'str' || type === 'e' || type === 'd') return v;
      if (formats[st] === 'date') return serialDate(+v, from1904) ?? plainNumber(v);
      if (formats[st] === 'percent' && Number.isFinite(+v)) return `${+(+v * 100).toPrecision(12)}%`;
      return plainNumber(v);
    };
    walk(xml, (t) => {
      if (t.text != null) { if (cell && into) cell[into] += t.text; return; }
      const { name: n, close, empty } = t;
      if (n === 'row') {
        if (!close) { r = +xmlAttr(t.attrs, 'r') || r + 1; c = 0; cells = []; }
        if ((close || empty) && cells?.some((x) => x)) {
          const line = `${r}\t${Array.from(cells, (x) => x || '').join('\t')}`;
          rows.push(line); width = Math.max(width, cells.length);
          if ((left -= line.length + 1) <= 0) { cut = true; return false; }
        }
        if (close || empty) cells = null;
      } else if (n === 'c' && cells) {
        if (!close) {
          const at = cellRC(xmlAttr(t.attrs, 'r'));
          c = at ? at.c : c + 1;
          cell = { type: xmlAttr(t.attrs, 't') || 'n', style: +xmlAttr(t.attrs, 's') || 0, v: '', f: '', is: '' };
        }
        if (close && cell && c <= 16384) { const x = value(); if (x) cells[c - 1] = tidy(String(x).replace(/\s+/g, ' ')); }
        if (close || empty) cell = null;
      } else if (cell && (n === 'v' || n === 'f')) into = close || empty ? null : n;
      else if (cell && n === 't') into = close || empty ? null : 'is';
      else if (n === 'sheetData' && close) return false;
    });
    if (cut) note(`sheet "${s.name}" is cut after row ${r}`);
    out.push(rows.length ? `${head}\n\t${Array.from({ length: width }, (_, k) => colLetter(k)).join('\t')}\n${rows.join('\n')}` : `${head}\n(empty)`);
  }
  return out.join('\n\n');
}

// ── E-books ──
const BLOCK = /^(p|div|section|article|li|ul|ol|h[1-6]|blockquote|pre|table|tr|figure|figcaption|header|footer|aside|dt|dd|hr|body)$/;
function xhtmlText(html) {
  let out = '', skip = 0;
  walk(html, (t) => {
    if (t.text != null) { if (!skip) out += t.text.replace(/\s+/g, ' '); return; }
    const n = t.name.toLowerCase();
    if (n === 'head' || n === 'script' || n === 'style') { if (!t.empty) skip = Math.max(0, skip + (t.close ? -1 : 1)); return; }
    if (skip) return;
    if (n === 'br') out += '\n';
    else if ((n === 'td' || n === 'th') && t.close) out += ' | ';
    else if (BLOCK.test(n)) { out += '\n'; if (!t.close && /^h[1-6]$/.test(n)) out += '#'.repeat(+n[1]) + ' '; else if (!t.close && n === 'li') out += '- '; }
  });
  return out.replace(/&nbsp;/g, ' ').replace(/&(mdash|ndash|hellip|rsquo|lsquo|rdquo|ldquo);/g, (_, e) => ({ mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' }[e]))
    .split('\n').map((l) => tidy(l).replace(/ \|$/, '')).filter((l) => l && !/^(#+|-)$/.test(l)).join('\n');
}

async function readEpub(open, note, meta) {
  const box = (await open(['META-INF/container.xml', 'META-INF/encryption.xml']));
  let opf = '';
  walk(box.get('META-INF/container.xml') || '', (t) => { if (t.name === 'rootfile' && !t.close && !opf) opf = xmlAttr(t.attrs, 'full-path') || ''; });
  const xml = opf && (await open([opf])).get(opf);
  if (!xml) throw new OfficeError('there is no book in the file');
  // Fonts are often scrambled in books that read fine; content that is, isn't readable.
  if (/<(?:\w+:)?CipherReference\b[^>]*URI="[^"]*\.x?html?"/i.test(box.get('META-INF/encryption.xml') || '')) throw new OfficeError('the book is copy-protected (DRM)');
  const items = new Map(), spine = [];
  let field = null;
  walk(xml, (t) => {
    if (t.text != null) { if (field) meta[field] = tidy(`${meta[field] || ''}${t.text}`); return; }
    if (t.name === 'title' || t.name === 'creator') { const k = t.name === 'title' ? 'title' : 'author'; field = t.close || t.empty || meta[k] ? null : k; }
    else if (t.name === 'item' && !t.close) items.set(xmlAttr(t.attrs, 'id'), partPath(opf, xmlAttr(t.attrs, 'href')));
    else if (t.name === 'itemref' && !t.close) { const p = items.get(xmlAttr(t.attrs, 'idref')); if (p) spine.push(p); }
  });
  const parts = await open(spine), out = [];
  let size = 0;
  for (const [i, p] of spine.entries()) {
    const text = xhtmlText(parts.get(p) || '');
    if (!text) continue;
    if ((size += text.length) > OFFICE_MAX_CHARS) { note(`only the first ${i} of ${spine.length} sections were read`); break; }
    out.push(`[section ${i + 1} of ${spine.length}]\n${text}`);
  }
  return out.join('\n\n');
}

const READERS = { docx: readDocx, xlsx: readXlsx, pptx: readPptx, epub: readEpub };

// { text, title, author, warnings } of a file's bytes. Throws OfficeError with
// a reason for the user when it can't be read.
export async function officeText(bytes, kind, { signal } = {}) {
  // Old .doc/.xls/.ppt files, and any of the new ones with a password, are OLE files.
  if (bytes[0] === 0xD0 && bytes[1] === 0xCF && bytes[2] === 0x11 && bytes[3] === 0xE0) throw new OfficeError('it is password-protected, or an old .doc, .xls or .ppt file: save it as a .docx, .xlsx or .pptx without a password');
  let spent = 0;
  const open = async (names) => {
    if (signal?.aborted) throw signal.reason;
    const want = new Set(names.filter(Boolean));
    const out = new Map();
    if (!want.size) return out;
    for (const [n, b] of await unzip(bytes, (x) => want.has(x), undefined, OFFICE_MAX_BYTES - spent)) { spent += b.length; out.set(n, decode(b)); }
    return out;
  };
  // Where the package says its main part is (some writers don't use the usual name).
  open.main = async (usual) => {
    const rels = relsOf((await open(['_rels/.rels'])).get('_rels/.rels'), '');
    return [...rels.values()].find((r) => r.type === 'officeDocument')?.target || usual;
  };
  const warnings = [], meta = {};
  let text;
  try {
    if (kind !== 'epub') {
      const core = (await open(['docProps/core.xml'])).get('docProps/core.xml') || '';
      meta.title = tidy(unXml(/<dc:title>([^<]*)/.exec(core)?.[1] || ''));
      meta.author = tidy(unXml(/<dc:creator>([^<]*)/.exec(core)?.[1] || ''));
    }
    text = await READERS[kind](open, (w) => warnings.push(w), meta);
  } catch (e) {
    if (signal?.aborted) throw e;
    throw e instanceof OfficeError ? e : new OfficeError(e?.message || String(e));
  }
  return { text, title: meta.title || '', author: meta.author || '', warnings };
}
const decode = (b) => ((b[0] === 0xFF && b[1] === 0xFE) ? new TextDecoder('utf-16le').decode(b) : (b[0] === 0xFE && b[1] === 0xFF) ? new TextDecoder('utf-16be').decode(b) : dec.decode(b));
