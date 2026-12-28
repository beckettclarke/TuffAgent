// Output files created by the agent and presented at the end of a turn with a
// preview and download button: text/data files (.md, .txt, .json, .csv, .xlsx, …) via
// output_file, and clean full-resolution screenshots via screenshot({ save_as }).
import { XLSX_MIME, parseTabularInput, buildXlsxBytes, bytesToBase64, xlsxPreviewText } from './xlsx.js';

export const OUTPUT_MAX_FILES = 20;
export const OUTPUT_MAX_CHARS = 500_000;
export const OUTPUT_PREVIEW_CHARS = 24_000;

const MIME_BY_EXT = {
  '.md': 'text/markdown;charset=utf-8',
  '.markdown': 'text/markdown;charset=utf-8',
  '.mdx': 'text/markdown;charset=utf-8',
  '.txt': 'text/plain;charset=utf-8',
  '.text': 'text/plain;charset=utf-8',
  '.log': 'text/plain;charset=utf-8',
  '.json': 'application/json;charset=utf-8',
  '.jsonl': 'application/x-ndjson;charset=utf-8',
  '.ndjson': 'application/x-ndjson;charset=utf-8',
  '.csv': 'text/csv;charset=utf-8',
  '.tsv': 'text/tab-separated-values;charset=utf-8',
  '.xlsx': XLSX_MIME,
  '.html': 'text/html;charset=utf-8',
  '.htm': 'text/html;charset=utf-8',
  '.xml': 'application/xml;charset=utf-8',
  '.svg': 'image/svg+xml;charset=utf-8',
  '.yaml': 'text/yaml;charset=utf-8',
  '.yml': 'text/yaml;charset=utf-8',
  '.toml': 'application/toml;charset=utf-8',
  '.ini': 'text/plain;charset=utf-8',
  '.css': 'text/css;charset=utf-8',
  '.js': 'text/javascript;charset=utf-8',
  '.mjs': 'text/javascript;charset=utf-8',
  '.cjs': 'text/javascript;charset=utf-8',
  '.ts': 'text/typescript;charset=utf-8',
  '.tsx': 'text/typescript;charset=utf-8',
  '.jsx': 'text/javascript;charset=utf-8',
  '.py': 'text/x-python;charset=utf-8',
  '.sql': 'application/sql;charset=utf-8',
  '.sh': 'text/x-shellscript;charset=utf-8',
  '.ics': 'text/calendar;charset=utf-8',
  '.vcf': 'text/vcard;charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const BINARY_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico', '.avif']);
const CODE_EXTS = new Set(['.json', '.jsonl', '.ndjson', '.html', '.htm', '.xml', '.svg', '.yaml', '.yml', '.toml', '.css', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.sql', '.sh']);
const TABLE_EXTS = new Set(['.csv', '.tsv', '.xlsx']);

export function extOf(name) {
  const m = /\.([a-z0-9]{1,10})$/i.exec(String(name ?? '').trim());
  return m ? '.' + m[1].toLowerCase() : '';
}

export function sanitizeFilename(raw, fallback = 'output.txt') {
  const base = String(raw ?? '').split(/[\\/]/).pop() || '';
  let clean = base
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '')
    .trim();
  if (!clean) clean = fallback;
  if (clean.length > 100) {
    const ext = extOf(clean);
    const stemMax = Math.max(1, 100 - ext.length);
    clean = clean.slice(0, stemMax).replace(/[. ]+$/, '') + ext;
  }
  return clean || fallback;
}

export function inferMime(filename, explicit) {
  const e = String(explicit ?? '').trim();
  if (e && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+(?:\s*;.*)?$/i.test(e)) return e;
  return MIME_BY_EXT[extOf(filename)] || 'text/plain;charset=utf-8';
}

export function formatBytes(n) {
  if (!(n >= 0)) return '? B';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1048576).toFixed(2)} MB`;
}

export function fileExtLabel(name, mime = '') {
  const ext = extOf(name).slice(1).toUpperCase();
  if (ext) return ext === 'MARKDOWN' ? 'MD' : ext === 'JPEG' ? 'JPG' : ext;
  if (mime.startsWith('image/png')) return 'PNG';
  if (mime.startsWith('image/jpeg')) return 'JPG';
  if (mime.startsWith('image/webp')) return 'WEBP';
  if (mime.includes('json')) return 'JSON';
  if (mime.includes('markdown')) return 'MD';
  if (mime.includes('csv')) return 'CSV';
  return 'TXT';
}

export function outputIcon(file = {}) {
  if (file.kind === 'image') return 'image';
  const ext = extOf(file.name);
  if (TABLE_EXTS.has(ext)) return 'file-csv';
  if (CODE_EXTS.has(ext)) return 'file-code';
  return 'file-lines';
}

// Validate and normalize a text/data output file. Returns { file } or { error }.
export function validateTextOutput({ filename, content, mime_type, description } = {}) {
  const rawName = String(filename ?? '').trim();
  if (!rawName) return { error: 'output_file requires a filename (e.g. "report.md" or "data.json").' };
  const name = sanitizeFilename(rawName, '');
  if (!name) return { error: `Invalid filename "${rawName}".` };
  const ext = extOf(name);
  if (BINARY_IMAGE_EXTS.has(ext)) {
    return { error: `output_file is for text/data files, not ${ext} images. Use screenshot with save_as:"${name}" to save a screenshot for the user.` };
  }
  let text;
  if (content == null) return { error: 'output_file requires content.' };
  if (typeof content === 'object') {
    try { text = JSON.stringify(content, null, 2); }
    catch { return { error: 'output_file content could not be serialized.' }; }
  } else {
    text = String(content);
  }
  if (!text.length) return { error: `output_file "${name}" has empty content.` };
  if (text.length > OUTPUT_MAX_CHARS) {
    return { error: `"${name}" is too large (${text.length.toLocaleString('en-US')} chars; max ${OUTPUT_MAX_CHARS.toLocaleString('en-US')}).` };
  }
  const desc = description != null ? String(description).trim().slice(0, 200) : '';
  if (ext === '.xlsx') {
    const sheets = parseTabularInput(typeof content === 'object' ? content : text);
    if (!sheets.length) return { error: `output_file "${name}" needs CSV/TSV rows or JSON table data ({ sheets:[{name,rows}] } or array of rows/objects).` };
    const rawBytes = buildXlsxBytes(sheets);
    const dataUrl = `data:${XLSX_MIME};base64,${bytesToBase64(rawBytes)}`;
    const preview = xlsxPreviewText(sheets);
    const totalRows = sheets.reduce((n, s) => n + s.rows.length, 0);
    return {
      file: {
        kind: 'text', name, mime: XLSX_MIME, content: preview, dataUrl,
        bytes: rawBytes.length, lines: totalRows, sheets: sheets.length,
        ...(desc ? { description: desc } : {}),
      },
    };
  }
  const mime = inferMime(name, mime_type);
  const bytes = new TextEncoder().encode(text).length;
  const lines = text.split(/\r\n|\r|\n/).length;
  return {
    file: {
      kind: 'text', name, mime, content: text, bytes, lines,
      ...(desc ? { description: desc } : {}),
    },
  };
}

// Normalize a screenshot save_as filename → { name, format, mime }.
export function normalizeImageFilename(raw) {
  let name = sanitizeFilename(raw, 'screenshot.png');
  const ext = extOf(name);
  if (ext === '.jpg' || ext === '.jpeg') return { name, format: 'jpeg', mime: 'image/jpeg' };
  if (ext === '.webp') return { name, format: 'webp', mime: 'image/webp' };
  if (ext === '.png') return { name, format: 'png', mime: 'image/png' };
  // Append .png if no supported raster extension was provided.
  name = sanitizeFilename(name + '.png', 'screenshot.png');
  return { name, format: 'png', mime: 'image/png' };
}

// Add or replace (case-insensitively by filename) an output file in a turn's list.
export function mergeOutputs(list = [], file) {
  if (!file?.name) return Array.isArray(list) ? list : [];
  const next = Array.isArray(list) ? [...list] : [];
  const low = file.name.toLowerCase();
  const idx = next.findIndex((f) => f?.name?.toLowerCase() === low);
  if (idx >= 0) next[idx] = file;
  else if (next.length < OUTPUT_MAX_FILES) next.push(file);
  else next[next.length - 1] = file;
  return next;
}

// Synchronous Blob builder for both text files and data-URL images (preserves
// user-gesture timing inside click handlers for browser downloads).
export function outputBlob(file) {
  if (typeof file.dataUrl === 'string' && file.dataUrl.startsWith('data:')) {
    const comma = file.dataUrl.indexOf(',');
    if (comma < 0) return new Blob([], { type: file.mime || 'application/octet-stream' });
    const header = file.dataUrl.slice(0, comma);
    const mime = file.mime || header.slice(5).split(';')[0] || 'application/octet-stream';
    const bin = atob(file.dataUrl.slice(comma + 1));
    const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return new Blob([buf], { type: mime });
  }
  return new Blob([String(file.content ?? '')], { type: file.mime || 'text/plain;charset=utf-8' });
}

// Compact metadata for debug log exports (omits raw image/binary base64 and huge bodies).
export function slimOutputsForExport(outputs) {
  if (!Array.isArray(outputs) || !outputs.length) return outputs;
  return outputs.map((f) => {
    if (f.kind === 'image') {
      const { dataUrl, ...rest } = f;
      return { ...rest, dataUrl: `[image omitted, ${formatBytes(f.bytes)}]` };
    }
    const base = typeof f.dataUrl === 'string' ? { ...f, dataUrl: `[binary omitted, ${formatBytes(f.bytes)}]` } : f;
    if (typeof base.content === 'string' && base.content.length > 4000) {
      return { ...base, content: base.content.slice(0, 4000) + `\n…[${base.content.length} chars]` };
    }
    return base;
  });
}
