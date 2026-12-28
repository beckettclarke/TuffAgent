// Zero-dependency OOXML (.xlsx) workbook generator for output_file (D11).
// Accepts multi-sheet JSON ({ sheets: [{ name, rows }] }), JSON arrays of
// objects or arrays, CSV, or TSV, and emits valid PKZIP-packaged .xlsx bytes.
// Also reads the formulas and named ranges out of an .xlsx (Google Sheets'
// export), for gsheets_read: the TSV/CSV exports only hold displayed values.
import { inflateRaw } from './pdftext.js';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export { XLSX_MIME };

const ENC = new TextEncoder();

// Standard IEEE 802.3 CRC-32 table.
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Column index (0-based) → Excel column letters (0 → A, 25 → Z, 26 → AA).
export function colLetter(idx) {
  let n = idx + 1, s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

const XML_BAD = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\uFFFE\uFFFF]/g;
const xmlEsc = (s) => String(s ?? '')
  .replace(XML_BAD, '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

// RFC-4180 delimiter parser (CSV or TSV).
export function parseDelimited(text, sep = ',') {
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], cell = '', i = 0, inQ = false;
  while (i < src.length) {
    const ch = src[i];
    if (inQ) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i += 2; continue; }
        inQ = false; i++; continue;
      }
      cell += ch; i++; continue;
    }
    if (ch === '"' && !cell.length) { inQ = true; i++; continue; }
    if (ch === sep) { row.push(cell); cell = ''; i++; continue; }
    if (ch === '\r' || ch === '\n') {
      row.push(cell); cell = '';
      rows.push(row); row = [];
      if (ch === '\r' && src[i + 1] === '\n') i += 2;
      else i++;
      continue;
    }
    cell += ch; i++;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  // Drop trailing completely empty line caused by final newline.
  while (rows.length > 1 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') rows.pop();
  return rows;
}

const PLAIN_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
function coerceCsvCell(v) {
  if (typeof v !== 'string') return v;
  const t = v.trim();
  if (!t) return '';
  if (t.startsWith('=')) return t;
  if (PLAIN_NUMBER.test(t) && t.length <= 15) {
    const n = Number(t);
    if (Number.isFinite(n)) return n;
  }
  return v;
}

function normalizeRows(rows, coerceStrings = false) {
  if (!Array.isArray(rows) || !rows.length) return [];
  if (rows.every((r) => r && typeof r === 'object' && !Array.isArray(r))) {
    const cols = [];
    for (const r of rows) {
      for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
    }
    return [cols, ...rows.map((r) => cols.map((c) => (r[c] == null ? '' : r[c])))];
  }
  return rows.map((r) => {
    const arr = Array.isArray(r) ? r : [r];
    return coerceStrings ? arr.map(coerceCsvCell) : arr;
  });
}

function cleanSheetName(raw, used, idx) {
  let name = String(raw || `Sheet${idx + 1}`)
    .replace(/[:\\/?*[\]]/g, ' ')
    .replace(/^'+|'+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31) || `Sheet${idx + 1}`;
  let base = name, n = 2;
  while (used.has(name.toLowerCase())) {
    const suffix = ` ${n++}`;
    name = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(name.toLowerCase());
  return name;
}

// Parse JSON ({ sheets }, array of objects, array of arrays), CSV, or TSV into
// [{ name, rows }] ready for OOXML generation.
export function parseTabularInput(input) {
  let val = input;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try { val = JSON.parse(trimmed); } catch {}
    }
  }
  const used = new Set();
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    if (Array.isArray(val.sheets) && val.sheets.length) {
      return val.sheets.map((s, i) => ({
        name: cleanSheetName(s?.name, used, i),
        rows: normalizeRows(s?.rows ?? s?.data ?? [], false),
      })).filter((s) => s.rows.length > 0);
    }
    if (Array.isArray(val.rows) || Array.isArray(val.data)) {
      const rows = normalizeRows(val.rows ?? val.data, false);
      return rows.length ? [{ name: cleanSheetName(val.name, used, 0), rows }] : [];
    }
    // Single flat key-value object → 2-column Key / Value sheet.
    const entries = Object.entries(val);
    return entries.length ? [{ name: 'Sheet1', rows: [['Key', 'Value'], ...entries.map(([k, v]) => [k, typeof v === 'object' && v !== null ? JSON.stringify(v) : v])] }] : [];
  }
  if (Array.isArray(val)) {
    const rows = normalizeRows(val, false);
    return rows.length ? [{ name: 'Sheet1', rows }] : [];
  }
  const text = String(input ?? '');
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const sep = firstLine.includes('\t') && firstLine.split('\t').length > firstLine.split(',').length ? '\t' : ',';
  const rows = normalizeRows(parseDelimited(text, sep), true);
  return rows.length ? [{ name: 'Sheet1', rows }] : [];
}

function sheetXml(rows) {
  const colWidths = [];
  const rowXmls = [];
  for (let r = 0; r < rows.length; r++) {
    const cells = [];
    const row = rows[r] || [];
    const isHeader = r === 0 && rows.length > 1;
    for (let c = 0; c < row.length; c++) {
      const raw = row[c];
      if (raw == null || raw === '') continue;
      const ref = `${colLetter(c)}${r + 1}`;
      const style = isHeader ? ' s="1"' : '';
      const strLen = String(raw).length;
      colWidths[c] = Math.min(48, Math.max(colWidths[c] || 8, strLen + 3));
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        cells.push(`<c r="${ref}"${style}><v>${raw}</v></c>`);
      } else if (typeof raw === 'boolean') {
        cells.push(`<c r="${ref}" t="b"${style}><v>${raw ? 1 : 0}</v></c>`);
      } else {
        const s = typeof raw === 'object' ? JSON.stringify(raw) : String(raw);
        if (s.startsWith('=') && s.length > 1) {
          cells.push(`<c r="${ref}"${style}><f>${xmlEsc(s.slice(1))}</f></c>`);
        } else {
          cells.push(`<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xmlEsc(s)}</t></is></c>`);
        }
      }
    }
    if (cells.length) rowXmls.push(`<row r="${r + 1}">${cells.join('')}</row>`);
  }
  const colsXml = colWidths.length
    ? `<cols>${colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w || 10}" customWidth="1"/>`).join('')}</cols>`
    : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${colsXml}<sheetData>${rowXmls.join('')}</sheetData></worksheet>`;
}

// Assemble an uncompressed (Stored, method 0) PKZIP archive.
export function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBytes = ENC.encode(name);
    const body = data instanceof Uint8Array ? data : ENC.encode(String(data));
    const crc = crc32(body);
    // Local file header (30 bytes + name)
    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);     // version needed: 2.0
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true);      // stored (no compression)
    lv.setUint16(10, 0, true);     // mod time
    lv.setUint16(12, 0x5421, true);// mod date (2022-01-01)
    lv.setUint32(14, crc, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, body.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);
    localParts.push(lh, body);

    // Central directory header (46 bytes + name)
    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, body.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centralParts.push(ch);

    offset += lh.length + body.length;
  }
  const cdStart = offset;
  let cdSize = 0;
  for (const c of centralParts) cdSize += c.length;

  // End of central directory record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdStart, true);
  ev.setUint16(20, 0, true);

  const out = new Uint8Array(offset + cdSize + eocd.length);
  let at = 0;
  for (const p of localParts) { out.set(p, at); at += p.length; }
  for (const c of centralParts) { out.set(c, at); at += c.length; }
  out.set(eocd, at);
  return out;
}

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2F4F7"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFD0D7DE"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/></cellXfs>
</styleSheet>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

export function buildXlsxBytes(sheets) {
  if (!Array.isArray(sheets) || !sheets.length) throw new Error('Workbook needs at least one non-empty sheet.');
  const sheetOverrides = sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${sheetOverrides}</Types>`;
  const wbSheets = sheets.map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${wbSheets}</sheets></workbook>`;
  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}
<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;
  const entries = [
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: ROOT_RELS },
    { name: 'xl/workbook.xml', data: workbook },
    { name: 'xl/_rels/workbook.xml.rels', data: wbRels },
    { name: 'xl/styles.xml', data: STYLES_XML },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s.rows) })),
  ];
  return buildZip(entries);
}

export function bytesToBase64(bytes) {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

// Human-readable plain-text preview shown in the panel's Preview drawer.
export function xlsxPreviewText(sheets, maxRowsPerSheet = 40) {
  const parts = [];
  for (const s of sheets) {
    const shown = s.rows.slice(0, maxRowsPerSheet);
    const body = shown.map((r) => (r || []).map((c) => String(c ?? '').replace(/[\r\n\t]+/g, ' ')).join('\t')).join('\n');
    const more = s.rows.length > maxRowsPerSheet ? `\n… (${s.rows.length - maxRowsPerSheet} more rows)` : '';
    parts.push(`${sheets.length > 1 ? `=== ${s.name} (${s.rows.length} rows) ===\n` : ''}${body}${more}`);
  }
  return parts.join('\n\n');
}

// ── Reading ──
// The entries of a ZIP whose names pass want(name), inflated. Stored and
// deflated entries only (what spreadsheet exports use); no ZIP64.
export async function unzip(bytes, want = () => true, cap = 64 * 1024 * 1024, total = Infinity) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a ZIP file');
  const count = view.getUint16(eocd + 10, true);
  let pos = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out = new Map();
  let spent = 0; // what the entries came to, inflated
  for (let k = 0; k < count && pos + 46 <= bytes.length; k++) {
    if (view.getUint32(pos, true) !== 0x02014b50) throw new Error('damaged ZIP directory');
    const method = view.getUint16(pos + 10, true);
    const comp = view.getUint32(pos + 20, true), size = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true), extraLen = view.getUint16(pos + 30, true), commentLen = view.getUint16(pos + 32, true);
    const local = view.getUint32(pos + 42, true);
    const name = dec.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;
    if (!want(name)) continue;
    if (size > cap || comp === 0xffffffff) throw new Error(`${name} is too large to read`);
    if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) throw new Error(`damaged ZIP: ${name} is not where the directory says`);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (start + comp > bytes.length) throw new Error(`damaged ZIP: ${name} is cut short`);
    const data = bytes.subarray(start, start + comp);
    if (method === 0) out.set(name, data);
    else if (method === 8) out.set(name, await inflateZip(data, cap));
    else throw new Error(`${name} uses an unsupported compression`);
    if ((spent += out.get(name).length) > total) throw new Error('its contents are too large to read');
  }
  return out;
}

export async function inflateZip(data, cap = 64 * 1024 * 1024) {
  if (typeof DecompressionStream === 'function') {
    try {
      const r = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      const parts = [];
      let n = 0;
      for (;;) {
        const { done, value } = await r.read();
        if (done) break;
        if ((n += value.length) > cap) { r.cancel().catch(() => {}); throw new Error('too large'); }
        parts.push(value);
      }
      const all = new Uint8Array(n);
      let o = 0;
      for (const p of parts) { all.set(p, o); o += p.length; }
      return all;
    } catch (e) { if (e.message === 'too large') throw new Error('a part of the file is too large to read'); }
  }
  return inflateRaw(data, cap);
}

const charOf = (n) => (n <= 0x10FFFF ? String.fromCodePoint(n) : '');
export const unXml = (s) => String(s ?? '').replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi, (_, h, d, n) =>
  h || d ? charOf(h ? parseInt(h, 16) : +d) : { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[n.toLowerCase()]);
export const xmlAttr = (attrs, name) => unXml(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs)?.slice(1).find((v) => v != null) ?? '') || null;
export const cellRC = (ref) => {
  const m = /^\$?([A-Z]{1,3})\$?(\d+)$/i.exec(String(ref || ''));
  if (!m) return null;
  let c = 0;
  for (const ch of m[1].toUpperCase()) c = c * 26 + ch.charCodeAt(0) - 64;
  return { r: +m[2], c };
};

// Move a formula's relative references by dr rows and dc columns (shared
// formulas store one master; the other cells are the master moved).
// String literals, sheet names (quoted, or one like Q1! that reads as a cell) and function names are left alone.
export function shiftFormula(f, dr, dc) {
  if (!dr && !dc) return f;
  return String(f).replace(/("(?:[^"]|"")*"|'(?:[^']|'')*')|(?<![A-Za-z0-9_.$])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(!]|:[A-Za-z0-9_.]+!)/g, (all, lit, dC, col, dR, row) => {
    if (lit) return lit;
    let c = 0;
    for (const ch of col) c = c * 26 + ch.charCodeAt(0) - 64;
    const nc = dC ? c : c + dc, nr = dR ? +row : +row + dr;
    if (nc < 1 || nr < 1) return '#REF!';
    return `${dC}${colLetter(nc - 1)}${dR}${nr}`;
  });
}

// From an .xlsx: the sheet names, the named ranges ({ name, ref, sheet: the
// sheet a local name belongs to }) and, for one sheet (by name, else the
// first), its formulas as [{ r, c, f }] in row order, f without the "=".
export async function readXlsxFormulas(bytes, sheetName = null) {
  const dec = new TextDecoder();
  const meta = await unzip(bytes, (n) => n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels');
  const wb = dec.decode(meta.get('xl/workbook.xml') || new Uint8Array());
  const rels = dec.decode(meta.get('xl/_rels/workbook.xml.rels') || new Uint8Array());
  if (!wb) throw new Error('no workbook in the file');
  const sheets = [...wb.matchAll(/<sheet\b([^>]*)\/?>/g)].map((m) => ({ name: xmlAttr(m[1], 'name'), rid: xmlAttr(m[1], 'r:id') }));
  const names = [...wb.matchAll(/<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/g)].map((m) => {
    const local = xmlAttr(m[1], 'localSheetId');
    return { name: xmlAttr(m[1], 'name'), ref: unXml(m[2]).trim(), sheet: local != null ? sheets[+local]?.name ?? null : null, hidden: xmlAttr(m[1], 'hidden') === '1' };
  }).filter((n) => n.name && !n.hidden && !/^_xlnm\./.test(n.name));
  const want = sheetName == null ? sheets[0] : sheets.find((x) => x.name === sheetName) || sheets.find((x) => x.name?.toLowerCase() === String(sheetName).toLowerCase());
  if (!want) return { sheets: sheets.map((x) => x.name), names, formulas: null };
  const relM = [...rels.matchAll(/<Relationship\b([^>]*)\/?>/g)].find((m) => xmlAttr(m[1], 'Id') === want.rid);
  let target = relM ? xmlAttr(relM[1], 'Target') : null;
  if (!target) throw new Error(`no part for sheet "${want.name}"`);
  target = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  const part = (await unzip(bytes, (n) => n === target)).get(target);
  if (!part) throw new Error(`no part for sheet "${want.name}"`);
  const xml = dec.decode(part);
  const formulas = [], shared = new Map();
  for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const f = m[2] && /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(m[2]);
    if (!f) continue;
    const at = cellRC(xmlAttr(m[1], 'r'));
    if (!at) continue;
    const t = xmlAttr(f[1], 't'), si = xmlAttr(f[1], 'si');
    let text = f[2] != null ? unXml(f[2]) : '';
    if (t === 'shared' && si != null) {
      if (text) shared.set(si, { ...at, f: text });
      else if (shared.has(si)) { const base = shared.get(si); text = shiftFormula(base.f, at.r - base.r, at.c - base.c); }
    }
    if (text) formulas.push({ ...at, f: text });
  }
  return { sheets: sheets.map((x) => x.name), names, formulas };
}

// The charts in an .xlsx: [{ sheet, kind, title, refs }] in the file's order. kind is the
// file's own word ('bar', 'column', 'line', 'pie', …); refs are the cells they draw from.
export async function readXlsxCharts(bytes) {
  const dec = new TextDecoder();
  const parts = await unzip(bytes, (n) => /^xl\/(?:workbook\.xml|(?:worksheets|drawings|charts)\/[^/]+\.xml)$|^xl\/(?:worksheets\/|drawings\/)?_rels\/[^/]+\.rels$/.test(n));
  const read = (n) => dec.decode(parts.get(n) || new Uint8Array());
  // What a part points at: [{ id, type, path }].
  const links = (path) => {
    const cut = path.lastIndexOf('/') + 1, dir = path.slice(0, cut);
    return [...read(`${dir}_rels/${path.slice(cut)}.rels`).matchAll(/<Relationship\b([^>]*)\/?>/g)].map((m) => ({
      id: xmlAttr(m[1], 'Id'), type: (xmlAttr(m[1], 'Type') || '').split('/').pop(), path: new URL(xmlAttr(m[1], 'Target') || '', `http://x/${dir}`).pathname.slice(1),
    }));
  };
  const book = links('xl/workbook.xml'), out = [];
  for (const m of read('xl/workbook.xml').matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const part = book.find((l) => l.id === xmlAttr(m[1], 'r:id'))?.path;
    if (!part) continue;
    for (const drawing of links(part).filter((l) => l.type === 'drawing')) for (const c of links(drawing.path).filter((l) => l.type === 'chart')) {
      const xml = read(c.path), at = xml.indexOf('<c:plotArea'), area = xml.slice(at);
      const kind = /<c:(\w+?)(?:3D)?Chart>/.exec(area)?.[1] || '';
      out.push({
        sheet: xmlAttr(m[1], 'name'),
        kind: kind === 'bar' && /<c:barDir\b[^>]*val="col"/.test(area) ? 'column' : kind,
        title: [...xml.slice(0, Math.max(0, at)).matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => unXml(t[1])).join(''),
        refs: [...area.matchAll(/<c:f>([^<]*)<\/c:f>/g)].map((t) => unXml(t[1])),
      });
    }
  }
  return out;
}
