// Google Sheets site pack (Chrome / trusted CDP).
// Google Sheets renders its cell grid on an HTML canvas, so DOM snapshots see
// none of the cells. This pack reads sheets cleanly through Sheets' own
// TSV/CSV export endpoints, navigates exact A1 ranges through the DOM Name Box,
// pastes multi-row tables in one call, and verifies edits against the export.
import { parseDelimited, readXlsxCharts, readXlsxFormulas } from '../src/formats/xlsx.js';
import { control } from './controls.js';
import { shareFile, shareTool } from './gshare.js';
import { SWATCH, hexTaken, pageCustomColorBtn, pageHexBox, pageSwatch, toHex } from './gdocs.js';

const SHEET_RE = /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/;
const NEW_RE = /^https:\/\/(?:sheets\.new|docs\.google\.com\/spreadsheets\/create)\b/i;

export function sheetIdOf(url) {
  return SHEET_RE.exec(String(url || ''))?.[1] || null;
}

export function gidOf(url) {
  const s = String(url || '');
  const m = /[?#&]gid=(\d+)/.exec(s);
  return m ? m[1] : null;
}

export function colToLetters(n) {
  let num = Math.floor(+n || 0), s = '';
  while (num > 0) {
    const r = (num - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    num = Math.floor((num - 1) / 26);
  }
  return s;
}

export function parseCol(letters) {
  const s = String(letters || '').toUpperCase().trim();
  if (!/^[A-Z]{1,3}$/.test(s)) return null;
  let n = 0;
  for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
  return n;
}

// Parse A1 cell/range references with optional sheet prefix:
// "B5", "A1:D20", "Sheet2!A1:C10", "'Q1 Sales'!B2:E10", and open ranges:
// whole columns "A:C", whole rows "2:5", and "A2:C" (column A to C from row 2
// down). An open end is null in r2/c2 (open: true) until boundRange fills it
// from the sheet's used area.
export function parseA1Range(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  let sheet = null;
  const bang = s.lastIndexOf('!');
  if (bang > 0) {
    sheet = s.slice(0, bang).trim().replace(/^'+|'+$/g, '').replace(/''/g, "'");
    s = s.slice(bang + 1).trim();
  }
  const COL = '\\$?([A-Za-z]{1,3})', ROW = '\\$?(\\d+)';
  let r1, c1, r2, c2, m;
  if ((m = new RegExp(`^${COL}${ROW}(?::${COL}${ROW})?$`).exec(s))) {
    c1 = parseCol(m[1]); r1 = parseInt(m[2], 10);
    c2 = m[3] ? parseCol(m[3]) : c1; r2 = m[4] ? parseInt(m[4], 10) : r1;
  } else if ((m = new RegExp(`^${COL}:${COL}$`).exec(s))) {
    c1 = parseCol(m[1]); c2 = parseCol(m[2]); r1 = 1; r2 = null;
  } else if ((m = new RegExp(`^${ROW}:${ROW}$`).exec(s))) {
    r1 = parseInt(m[1], 10); r2 = parseInt(m[2], 10); c1 = 1; c2 = null;
  } else if ((m = new RegExp(`^${COL}${ROW}:${COL}$`).exec(s))) {
    c1 = parseCol(m[1]); r1 = parseInt(m[2], 10); c2 = parseCol(m[3]); r2 = null;
  } else return null;
  if (!c1 || !(r1 >= 1) || (c2 !== null && !c2) || (r2 !== null && !(r2 >= 1))) return null;
  if (r2 === null || c2 === null) {
    const minC = c2 === null ? 1 : Math.min(c1, c2), maxC = c2 === null ? null : Math.max(c1, c2);
    const minR = r2 === null ? r1 : Math.min(r1, r2), maxR = r2 === null ? null : Math.max(r1, r2);
    const a1 = c2 === null ? `${minR}:${maxR}` : /:/.test(s) && /\d/.test(s.split(':')[0]) ? `${colToLetters(minC)}${minR}:${colToLetters(maxC)}` : `${colToLetters(minC)}:${colToLetters(maxC)}`;
    return { sheet, r1: minR, c1: minC, r2: maxR, c2: maxC, single: false, open: true, a1 };
  }
  const minR = Math.min(r1, r2), maxR = Math.max(r1, r2);
  const minC = Math.min(c1, c2), maxC = Math.max(c1, c2);
  const a1Start = `${colToLetters(minC)}${minR}`;
  const a1End = `${colToLetters(maxC)}${maxR}`;
  return {
    sheet,
    r1: minR, c1: minC, r2: maxR, c2: maxC,
    single: minR === maxR && minC === maxC,
    a1: minR === maxR && minC === maxC ? a1Start : `${a1Start}:${a1End}`,
  };
}

// An open range cut to the sheet's used area (rows × the widest row).
// Returns null when the range starts past it (nothing there).
export function boundRange(range, rows) {
  if (!range?.open) return range;
  const usedR = (rows || []).length, usedC = (rows || []).reduce((m, r) => Math.max(m, (r || []).length), 0);
  const r2 = range.r2 ?? usedR, c2 = range.c2 ?? usedC;
  if (range.r1 > Math.min(r2, usedR) || range.c1 > Math.min(c2, usedC)) return null;
  const b = { ...range, open: false, r2: Math.min(r2, usedR), c2: Math.min(c2, usedC), asked: range.a1 };
  b.single = b.r1 === b.r2 && b.c1 === b.c2;
  const start = `${colToLetters(b.c1)}${b.r1}`;
  b.a1 = b.single ? start : `${start}:${colToLetters(b.c2)}${b.r2}`;
  return b;
}

// A range given by name ("Budget", "Sheet1!Totals"), not A1 notation.
export const nameLike = (raw) => {
  const s = String(raw || '').trim().replace(/^.*!/, '');
  return /^[A-Za-z_\\][\w.]*$/.test(s) && !/^[A-Za-z]{1,3}\d+$/.test(s);
};
// What a range that is not A1 notation means, for the error.
export function rangeHelp(raw) {
  if (nameLike(raw)) {
    return `"${raw}" looks like a named range. Edits need its A1 range (gsheets_read range:"${raw}" shows it), e.g. "A1:E25".`;
  }
  return `Invalid range "${raw}". Use A1 notation: "B5", "A1:E25", whole columns "A:C", whole rows "2:5", "A2:C" (to the last row), optionally with a sheet: "Sheet2!A1:D10".`;
}

// A named range from the workbook's names (a sheet's own name first), as a parsed range.
export function resolveName(raw, names, sheetName) {
  const want = String(raw).trim().replace(/^.*!/, '').toLowerCase();
  const scope = /!/.test(raw) ? String(raw).slice(0, String(raw).lastIndexOf('!')).replace(/^'+|'+$/g, '') : sheetName;
  const hits = (names || []).filter((n) => n.name.toLowerCase() === want);
  const hit = hits.find((n) => n.sheet && n.sheet.toLowerCase() === String(scope || '').toLowerCase()) || hits.find((n) => !n.sheet);
  if (!hit) return null;
  const p = parseA1Range(hit.ref);
  return p ? { ...p, name: hit.name, ref: hit.ref } : { bad: hit.ref, name: hit.name };
}

export function sliceGrid(rows, range) {
  const all = Array.isArray(rows) ? rows : [];
  if (!range) {
    const maxCols = all.reduce((m, r) => Math.max(m, (r || []).length), 0);
    return { r1: 1, c1: 1, r2: all.length, c2: maxCols, rows: all };
  }
  const out = [];
  for (let r = range.r1; r <= range.r2; r++) {
    const src = all[r - 1] || [];
    const line = [];
    for (let c = range.c1; c <= range.c2; c++) line.push(src[c - 1] ?? '');
    out.push(line);
  }
  return { r1: range.r1, c1: range.c1, r2: range.r2, c2: range.c2, rows: out };
}

export function rowsToTsv(rows) {
  const cleanCell = (v) => {
    if (v == null) return '';
    const s = String(v);
    if (/[\t\r\n"]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  return (rows || []).map((r) => (Array.isArray(r) ? r : [r]).map(cleanCell).join('\t')).join('\n');
}

const rowsToCsv = (rows) => rows.map((r) => r.map((v) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\n');

export function formatGrid(rows, { r1 = 1, c1 = 1, query = '', maxChars = 12000 } = {}) {
  const grid = Array.isArray(rows) ? rows : [];
  const totalRows = grid.length;
  const totalCols = grid.reduce((m, r) => Math.max(m, (r || []).length), 0);
  if (!totalRows || !totalCols) return '(empty sheet)';
  const letters = Array.from({ length: totalCols }, (_, i) => colToLetters(c1 + i));
  const head = `Row | ${letters.join(' | ')}`;
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const cellStr = (v) => String(v ?? '').replace(/[\r\n]+/g, ' ⏎ ').replace(/\|/g, '\\|');
  const lines = [head];
  let chars = head.length;
  let shown = 0, matched = 0, truncated = false;
  for (let i = 0; i < totalRows; i++) {
    const row = grid[i] || [];
    const padded = letters.map((_, k) => cellStr(row[k] ?? ''));
    const line = `${r1 + i} | ${padded.join(' | ')}`;
    if (terms.length) {
      const hay = line.toLowerCase();
      if (!terms.every((t) => hay.includes(t))) continue;
      matched++;
    }
    if (chars + line.length + 1 > maxChars && shown > 0) { truncated = true; break; }
    lines.push(line);
    chars += line.length + 1;
    shown++;
  }
  if (terms.length && !matched) return `(no rows matched "${query}" in ${totalRows} rows)`;
  if (truncated) {
    const left = (terms.length ? matched : totalRows) - shown;
    lines.push(`… (${left} more row${left === 1 ? '' : 's'} cut at ${maxChars} chars; pass range:"${colToLetters(c1)}${r1 + shown}:${colToLetters(c1 + totalCols - 1)}${r1 + totalRows - 1}" or query)`);
  }
  return lines.join('\n');
}

// ── Readback: what was written against what the export shows ──
// The export gives displayed values, so a written "3.10" can read "3.1", "0.5"
// "50.00%", "1234.5" "$1,234.50" and "2026-12-15" "12/15/2026". Those match; a
// different number, lost leading zeros ("0012" → "12") or cut digits don't.
const num = (s) => {
  let t = String(s).trim().replace(/ /g, ' ');
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1).trim(); }
  if (/^-/.test(t)) { neg = !neg; t = t.slice(1).trim(); }
  t = t.replace(/^(?:[$€£¥₹]|[A-Z]{1,3}\$|US\$)\s*/, '').replace(/\s*(?:[$€£¥₹]|USD|EUR|GBP)$/, '');
  if (/^-/.test(t)) { neg = !neg; t = t.slice(1).trim(); }
  const pct = /%$/.test(t);
  if (pct) t = t.slice(0, -1).trim();
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(t)) t = t.replace(/,/g, '');
  if (!/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(t)) return null;
  const dec = (t.split(/e/i)[0].split('.')[1] || '').length;
  const v = (neg ? -1 : 1) * +t / (pct ? 100 : 1);
  return { v, dec: dec + (pct ? 2 : 0), zeros: /^0\d/.test(t) };
};
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
// Every y-m-d a date string could mean (d/m and m/d both, when both are possible).
const dateKeys = (s) => {
  const t = String(s).trim();
  const out = new Set();
  const add = (y, m, d) => {
    y = +y; m = +m; d = +d;
    if (y < 100) y += 2000;
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) out.add(`${y}-${m}-${d}`);
  };
  let m;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/.exec(t))) add(m[1], m[2], m[3]);
  else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?: .*)?$/.exec(t))) { add(m[3], m[1], m[2]); add(m[3], m[2], m[1]); }
  else if ((m = /^(?:[a-z]+,?\s+)?([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(t)) && MONTHS.includes(m[1].toLowerCase())) add(m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, m[2]);
  else if ((m = /^(\d{1,2})\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})$/i.exec(t)) && MONTHS.includes(m[2].toLowerCase())) add(m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, m[1]);
  return out;
};
export function sameShown(want, got) {
  const w = String(want ?? '').replace(/^'/, '').trim(), g = String(got ?? '').trim();
  if (w === g) return true;
  if (/^(?:true|false)$/i.test(w)) return w.toLowerCase() === g.toLowerCase();
  const a = num(w), b = num(g);
  if (a && b) {
    if (a.zeros && !b.zeros) return false; // "0012" stored as 12: the zeros are gone
    if (Math.abs(a.v - b.v) <= 1e-9 * Math.max(1, Math.abs(a.v))) return true;
    // Shown with fewer decimals than written (a format with 2 places): the same value rounded.
    return b.dec < a.dec && Math.abs(a.v - b.v) <= 0.5 * 10 ** -b.dec + 1e-12 * Math.max(1, Math.abs(a.v));
  }
  const da = dateKeys(w), db = dateKeys(g);
  return da.size > 0 && [...da].some((k) => db.has(k));
}

// Compare every written cell (formulas skipped: the export has their results).
export function compareWritten(cells, rows) {
  let compared = 0, formulas = 0;
  const diffs = [];
  for (const { r, c, value } of cells) {
    const want = String(value ?? '');
    if (want.trim().startsWith('=')) { formulas++; continue; }
    compared++;
    const got = String(rows[r - 1]?.[c - 1] ?? '');
    if (!sameShown(want, got)) diffs.push({ ref: `${colToLetters(c)}${r}`, got, want });
  }
  return { compared, formulas, diffs };
}

export function readbackNote({ compared, formulas, diffs }) {
  const skipped = formulas ? ` (${formulas} formula cell${formulas === 1 ? '' : 's'} not compared; the export shows results)` : '';
  if (!compared) return ` Not verified: nothing to compare${skipped}; call gsheets_read to check.`;
  if (!diffs.length) return ` Verified against export: all ${compared} cell${compared === 1 ? '' : 's'} match${skipped}.`;
  const ex = diffs.slice(0, 5).map((d) => `${d.ref} reads "${clip(d.got, 40)}" instead of "${clip(d.want, 40)}"`).join('; ');
  return ` Warning: ${diffs.length} of ${compared} cell${compared === 1 ? '' : 's'} differ from what was written: ${ex}${diffs.length > 5 ? `; +${diffs.length - 5} more` : ''}${skipped}.`;
}
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// ── Page-side DOM helpers (run inside the Sheets tab via api.page) ──

function pageSheetState() {
  const titleEl = document.querySelector('input.docs-title-input');
  const title = (titleEl?.value || document.title.replace(/\s*-\s*Google Sheets$/i, '') || '').trim();
  const saveEl = document.querySelector('#docs-save-indicator-badge, .docs-title-save-label, [aria-label*="Saving"]');
  const saveText = (saveEl?.getAttribute?.('aria-label') || saveEl?.textContent || '').trim();
  const saving = /saving/i.test(saveText);
  const nameBox = document.querySelector('#t-name-box, input.jfk-textinput[aria-label*="Name box" i]');
  const activeCell = (nameBox?.value || '').trim();
  const fbar = document.querySelector('#t-formula-bar-input .cell-input, #t-formula-bar-input');
  const formula = (fbar?.textContent || '').replace(/\u200B/g, '').trim();
  const tabs = [];
  for (const tab of document.querySelectorAll('.docs-sheet-tab')) {
    const r = tab.getBoundingClientRect();
    const nameEl = tab.querySelector('.docs-sheet-tab-name');
    const name = (nameEl?.textContent || tab.textContent || '').trim();
    if (!name) continue;
    const idMatch = /sheet-button-(\d+)/.exec(tab.id || '');
    const gid = idMatch ? idMatch[1] : (tab.getAttribute('data-id') || null);
    const active = tab.classList.contains('docs-sheet-active-tab') || tab.getAttribute('aria-selected') === 'true';
    tabs.push({
      name, gid, active,
      x: Math.round(r.left + r.width / 2),
      y: Math.round(r.top + r.height / 2),
      visible: r.width > 0 && r.height > 0,
    });
  }
  const addBtn = document.querySelector('.docs-sheet-add-button, [aria-label="Add Sheet"]');
  const addRect = addBtn ? addBtn.getBoundingClientRect() : null;
  const nbRect = nameBox ? nameBox.getBoundingClientRect() : null;
  const titleRect = titleEl ? titleEl.getBoundingClientRect() : null;
  return {
    title, saving, saveText, activeCell, formula, tabs,
    nameBox: nbRect && nbRect.width > 0 ? { x: Math.round(nbRect.left + nbRect.width / 2), y: Math.round(nbRect.top + nbRect.height / 2) } : null,
    addBtn: addRect && addRect.width > 0 ? { x: Math.round(addRect.left + addRect.width / 2), y: Math.round(addRect.top + addRect.height / 2) } : null,
    titleBox: titleRect && titleRect.width > 0 ? { x: Math.round(titleRect.left + titleRect.width / 2), y: Math.round(titleRect.top + titleRect.height / 2) } : null,
  };
}

// The export answers from another Google address that allows any page, but none with credentials:
// 'include' made every export fail in Tuff (WebKit). The user's cookies go to docs.google.com alone.
async function pageExportSheet(sheetId, gid, fmt) {
  const q = new URLSearchParams({ format: fmt || 'tsv' });
  if (gid != null && gid !== '') q.set('gid', String(gid));
  // A second signed-in account keeps its number in the address (/u/1/).
  const user = (location.pathname.match(/^\/spreadsheets\/(u\/\d+\/)/) || [])[1] || '';
  const url = `${location.origin}/spreadsheets/${user}d/${sheetId}/export?${q.toString()}`;
  const res = await fetch(url, { credentials: 'same-origin' });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

// The whole workbook as .xlsx (base64): the only export that holds formulas and named ranges.
async function pageExportSheetBytes(sheetId) {
  const user = (location.pathname.match(/^\/spreadsheets\/(u\/\d+\/)/) || [])[1] || '';
  const url = `${location.origin}/spreadsheets/${user}d/${sheetId}/export?format=xlsx`;
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) return { ok: false, status: res.status };
  const b = new Uint8Array(await res.arrayBuffer());
  if (b.length > 40 * 1024 * 1024) return { ok: false, status: 413 };
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return { ok: true, status: res.status, b64: btoa(s) };
}

// ── Pack orchestration helpers ──

const TRANSIENT = /Load failed|Failed to fetch|NetworkError/i;
async function exportSheet(api, tabId, sheetId, gid, fmt = 'tsv') {
  let last = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await api.page(tabId, pageExportSheet, [sheetId, gid, fmt]);
      if (r?.ok) return r.text;
      if (r && (r.status === 429 || r.status >= 500) && attempt < 2) {
        await api.sleep(800 * (attempt + 1));
        continue;
      }
      last = new Error(`Google Sheets export returned HTTP ${r?.status || '?'}.`);
      break;
    } catch (e) {
      last = e;
      if (TRANSIENT.test(e?.message || '') && attempt < 2) {
        await api.sleep(800 * (attempt + 1));
        continue;
      }
      break;
    }
  }
  throw last || new Error('Could not export the Google Sheet.');
}

async function waitSaved(api, tabId, capMs = 4000) {
  const deadline = performance.now() + capMs;
  while (performance.now() < deadline) {
    const st = await api.page(tabId, pageSheetState);
    if (!st?.saving) return st;
    await api.sleep(250);
  }
  return api.page(tabId, pageSheetState);
}

async function switchToSheet(api, tabId, wantName) {
  const st = await api.page(tabId, pageSheetState);
  const want = String(wantName || '').trim().toLowerCase();
  const hit = (st?.tabs || []).find((t) => t.name.toLowerCase() === want);
  if (!hit) {
    const names = (st?.tabs || []).map((t) => `"${t.name}"`).join(', ') || 'none';
    throw new Error(`No sheet tab named "${wantName}". Available tabs: ${names}.`);
  }
  if (hit.active) return { st, tab: hit, switched: false };
  if (!hit.visible) throw new Error(`Sheet tab "${hit.name}" is scrolled out of view; click the "All sheets" menu to switch to it.`);
  await api.click(tabId, hit.x, hit.y);
  await api.sleep(250);
  const after = await api.page(tabId, pageSheetState);
  const now = (after?.tabs || []).find((t) => t.active);
  if (!now || now.name.toLowerCase() !== want) {
    throw new Error(`Clicked tab "${hit.name}", but active sheet is still "${now?.name || 'unknown'}".`);
  }
  return { st: after, tab: now, switched: true };
}

// Navigate cleanly to any A1 cell or range through the DOM Name Box.
async function goToRange(api, tabId, a1) {
  const parsed = parseA1Range(a1);
  if (!parsed) throw new Error(`Invalid A1 cell or range "${a1}". Use e.g. "A1" or "B2:E10".`);
  if (parsed.open) throw new Error(`"${a1}" has no end; give a bounded range like "A1:C20".`);
  if (parsed.sheet) await switchToSheet(api, tabId, parsed.sheet);
  const st = await api.page(tabId, pageSheetState);
  if (!st?.nameBox) throw new Error('Could not find the Google Sheets Name Box (#t-name-box).');
  await api.click(tabId, st.nameBox.x, st.nameBox.y);
  await api.sleep(60);
  const mod = api.MAC ? 'Meta' : 'Control';
  await api.keys(tabId, `${mod}+a`);
  await api.insertText(tabId, parsed.a1);
  await api.keys(tabId, 'Enter');
  await api.sleep(150);
  const after = await api.page(tabId, pageSheetState);
  const got = (after?.activeCell || '').trim().toUpperCase();
  if (got && got !== parsed.a1.toUpperCase()) {
    throw new Error(`Name Box selected "${got}" instead of "${parsed.a1}".`);
  }
  return { parsed, state: after };
}

// A range for an edit. An open one ("A:C", "2:5", "A2:C") means the cells of
// it the sheet uses, so it is cut to the used area first; the note says so.
async function editTarget(api, tabId, sheetId, url, raw, what) {
  const p = parseA1Range(raw);
  if (!p) throw new Error(rangeHelp(raw));
  if (!p.open) return { a1: raw, note: '' };
  if (p.sheet) await switchToSheet(api, tabId, p.sheet);
  const st = await api.page(tabId, pageSheetState);
  const gid = (st?.tabs || []).find((t) => t.active)?.gid ?? gidOf(url) ?? '0';
  const { rows } = await readSheetRows(api, tabId, sheetId, gid);
  const b = boundRange(p, rows);
  if (!b) throw new Error(`Nothing to ${what}: ${p.a1} has no cells with data (the sheet's data ends at ${colToLetters(rows.reduce((m, r) => Math.max(m, r.length), 0)) || 'A'}${rows.length || 1}). Nothing was changed.`);
  return { a1: b.a1, note: ` (${p.a1} as far as the sheet has data)` };
}

// The text or fill colour of the selection, from the toolbar's own palette: a swatch when it
// has the colour, else its custom colour box. The palette is the one Google Docs draws.
async function setCellColor(api, id, button, value, mod) {
  const none = /^(?:none|clear|reset|transparent)$/i.test(String(value).trim());
  const hex = none ? null : toHex(value);
  const stop = async (msg) => { await api.keys(id, 'Escape*2').catch(() => {}); throw new Error(msg); };
  const btn = await control(api, id, { name: `^${button}\\b`, roles: ['button', 'listbox', 'combobox', 'menuitem'] });
  if (!btn) throw new Error(`Could not find "${button}" in the Sheets toolbar (a narrow window hides it), so the colour was not changed.`);
  await api.click(id, btn.x, btn.y);
  await api.sleep(250);
  if (none) {
    const reset = await control(api, id, { name: '^(?:reset|none)$', roles: ['button', 'menuitem', 'option'] });
    if (!reset) await stop(`The ${button} palette has no Reset, so the colour was not changed.`);
    await api.click(id, reset.x, reset.y);
    return `${button.toLowerCase()} reset`;
  }
  const swatch = await api.page(id, pageSwatch, [SWATCH[hex] || '', hex]);
  if (swatch) await api.click(id, Math.round(swatch.x), Math.round(swatch.y));
  else {
    const custom = await api.page(id, pageCustomColorBtn);
    if (!custom) await stop(`The ${button} palette has neither ${hex} nor a custom colour button, so the colour was not changed.`);
    await api.click(id, Math.round(custom.x), Math.round(custom.y));
    await api.sleep(400);
    const box = await api.page(id, pageHexBox);
    if (!box) await stop('The custom colour box did not open, so the colour was not changed.');
    await api.click(id, Math.round(box.x), Math.round(box.y));
    await api.keys(id, `${mod}+a`);
    await api.insertText(id, box.maxLength === 6 || (box.value && !box.value.startsWith('#')) ? hex.slice(1) : hex);
    if (!(await hexTaken(api, id, hex))) await stop(`The custom colour dialog did not take ${hex}, so the colour was not changed.`);
    const ok = await control(api, id, { name: '^(?:ok|save)$' });
    if (!ok || ok.disabled) await stop('The custom colour could not be confirmed, so the colour was not changed.');
    await api.click(id, ok.x, ok.y);
  }
  await api.sleep(150);
  return `${button.toLowerCase()} ${hex}`;
}

// Whether the toolbar shows bold (italic, strikethrough) on for the selection's first cell; null without the button.
function pageToggleOn(what) {
  const on = document.getElementById(`t-${what}`)?.getAttribute('aria-pressed');
  return on == null ? null : on === 'true';
}
// The shortcut turns the whole range to the opposite of its first cell, so bold on a header that
// was bold already took it off. Pressed until the toolbar shows what was asked; twice when it
// already does, for the range's other cells.
async function setToggle(api, id, what, want, keys) {
  const said = want ? what : `no ${what}`;
  const shows = async (v) => {
    for (let k = 0; k < 12; k++) { if ((await api.page(id, pageToggleOn, [what])) === v) return true; await api.sleep(60); }
    return false;
  };
  const was = await api.page(id, pageToggleOn, [what]);
  await api.keys(id, keys);
  if (was == null) return said;
  if (was === want) { await shows(!want); await api.keys(id, keys); }
  if (!(await shows(want))) throw new Error(`The toolbar does not show ${said} for this range after the shortcut. Look at the cells before trying again.`);
  return said;
}

const MERGES = { all: 'Merge all', horizontally: 'Merge horizontally', vertically: 'Merge vertically', unmerge: 'Unmerge' };
// A merge keeps only the first value of each merged group. The values it would drop.
export function mergeDrops(rows, how) {
  if (how === 'unmerge') return [];
  const groups = how === 'horizontally' ? rows : how === 'vertically' ? (rows[0] || []).map((_, c) => rows.map((r) => r[c])) : [rows.flat()];
  return groups.flatMap((g) => g.map((v) => String(v ?? '').trim()).filter(Boolean).slice(1));
}

// Whether the sheet's values moved the way inserting or deleting lines moves them: null when
// there is nothing at or past the line to tell by. Formulas may work out differently, so
// half of the lines agreeing is enough.
export function linesMoved(before, after, { cols = false, at, count, insert }) {
  const lines = (rows) => {
    const flip = !cols ? rows : Array.from({ length: rows.reduce((m, r) => Math.max(m, r.length), 0) }, (_, c) => rows.map((r) => r[c] ?? ''));
    const out = flip.map((l) => l.join('\t').replace(/\t+$/, ''));
    while (out.length && !out.at(-1).trim()) out.pop();
    return out;
  };
  const a = lines(before), b = lines(after);
  if (a.length < at) return null;
  const moved = insert ? a.slice(at - 1) : a.slice(at - 1 + count), now = b.slice(insert ? at - 1 + count : at - 1);
  if (!moved.length) return b.length < a.length;
  if (b.length !== a.length + (insert ? count : -count)) return false;
  return moved.filter((l, i) => l === (now[i] ?? '')).length * 2 >= moved.length;
}

// Inserts or deletes whole rows or columns, and checks on the export that the rest moved.
async function changeLines(api, id, sid, url, a, action) {
  const insert = action.startsWith('insert'), cols = action.endsWith('cols');
  const kind = cols ? 'column' : 'row', count = a.count == null ? 1 : Math.floor(+a.count);
  if (!(count >= 1 && count <= 500)) throw new Error(`gsheets_sheet ${action} count must be 1 to 500. Nothing was changed.`);
  const at = cols ? (/^[A-Za-z]{1,3}$/.test(String(a.at ?? '').trim()) ? parseCol(String(a.at).trim()) : 0) : /^\d+$/.test(String(a.at ?? '').trim()) ? +a.at : 0;
  if (!at) throw new Error(`gsheets_sheet ${action} needs at, the first ${kind}: ${cols ? 'a letter like "C"' : 'a number like 5'}. Nothing was changed.`);
  const name = (n) => (cols ? colToLetters(n) : String(n));
  const lines = `${name(at)}:${name(at + count - 1)}`, said = `${kind}${count === 1 ? ` ${name(at)}` : `s ${lines}`}`;
  if (a.name) await switchToSheet(api, id, a.name);
  let st = await api.page(id, pageSheetState);
  if (!st?.nameBox) throw new Error('Could not find the Google Sheets Name Box (#t-name-box).');
  const gid = (st.tabs || []).find((t) => t.active)?.gid ?? gidOf(url) ?? '0';
  const before = (await readSheetRows(api, id, sid, gid)).rows;
  if (!insert && api.askMode?.() && api.askMode() !== 'off' && api.askUser) await api.askUser(id, `Delete ${said} from this sheet`, 'The user denied it, so nothing was deleted.');
  await api.click(id, st.nameBox.x, st.nameBox.y);
  await api.sleep(60);
  await api.keys(id, `${api.MAC ? 'Meta' : 'Control'}+a`);
  await api.insertText(id, lines);
  await api.keys(id, 'Enter');
  await api.sleep(200);
  st = await api.page(id, pageSheetState);
  // Whole lines have to be selected, or the shortcut opens a menu or moves cells instead.
  const got = parseA1Range(st?.activeCell || '');
  const wide = before.reduce((m, r) => Math.max(m, r.length), 2);
  const whole = got && !got.sheet && (cols
    ? got.c1 === at && got.c2 === at + count - 1 && got.r1 === 1 && (got.open || got.r2 >= Math.max(2, before.length))
    : got.r1 === at && got.r2 === at + count - 1 && got.c1 === 1 && (got.open || got.c2 >= wide));
  if (!whole) throw new Error(`Sheets selected "${st?.activeCell || '?'}" instead of ${said}. Nothing was changed.`);
  await api.keys(id, `${api.MAC ? 'Meta' : 'Control'}+Alt+${insert ? '=' : '-'}`);
  await api.sleep(300);
  let ok = false;
  for (let i = 0; i < 3 && ok === false; i++) {
    if (i) await api.sleep(700);
    await waitSaved(api, id, 4000);
    ok = linesMoved(before, (await readSheetRows(api, id, sid, gid)).rows, { cols, at, count, insert });
  }
  if (ok === false) throw new Error(`Asked Sheets to ${insert ? `insert ${count} ${kind}${count === 1 ? '' : 's'} at ${name(at)}` : `delete ${said}`}, but the sheet's export does not show it. Call gsheets_read before trying again.`);
  const past = insert ? `Inserted ${count} empty ${kind}${count === 1 ? '' : 's'} before ${name(at)}` : `Deleted ${said}`;
  return { text: `${past}.${ok ? ' Read back from the export.' : ` There is no data there, so the export cannot show it.`}`, label: insert ? `Inserted ${count} ${kind}${count === 1 ? '' : 's'}` : `Deleted ${said}` };
}

async function workbookBytes(api, tabId, sheetId) {
  const r = await api.page(tabId, pageExportSheetBytes, [sheetId]);
  if (!r?.ok) throw new Error(r?.status === 413 ? 'the .xlsx export is too large' : `the .xlsx export returned HTTP ${r?.status || '?'}`);
  const bin = atob(r.b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
const readWorkbook = async (api, tabId, sheetId, sheetName) => readXlsxFormulas(await workbookBytes(api, tabId, sheetId), sheetName);

// Runs in the page. The chart editor panel, or { open: false }. `show` ('type:Column chart',
// 'titles', 'title') is first scrolled into view, then given as `at` when it is there.
function pageChartEditor(show = '') {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const mid = (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  const ed = [...document.querySelectorAll('.waffle-charteditor-sidebar')].find(vis);
  if (!ed) return { open: false };
  const said = (e) => (e.getAttribute('aria-label') || e.innerText || '').trim();
  const named = (sel, re) => [...ed.querySelectorAll(sel)].find((e) => vis(e) && re.test(said(e)));
  const type = named('[role=button]', /^chart type\b/i), setup = named('[role=tab]', /^setup$/i), custom = named('[role=tab]', /^customi[sz]e$/i);
  const titles = named('[role=button]', /^chart & axis titles$/i), title = named('textarea, input', /^title text$/i), which = named('[role=listbox]', /^title type/i);
  const want = show.startsWith('type:') ? [...document.querySelectorAll('.docs-charts-editor-charttype-option')].find((e) => vis(e) && said(e).toLowerCase() === show.slice(5).toLowerCase())
    : { titles, title }[show];
  want?.scrollIntoView({ block: 'center' });
  const on = (e) => e?.getAttribute('aria-selected') === 'true';
  return {
    open: true, tab: on(custom) ? 'customize' : on(setup) ? 'setup' : '',
    type: type ? said(type).replace(/^chart type:?\s*/i, '') : null, typeBtn: type ? mid(type) : null,
    setup: setup ? mid(setup) : null, customize: custom ? mid(custom) : null,
    titlesOpen: titles?.getAttribute('aria-expanded') === 'true',
    title: title ? title.value : null, titleFocused: !!title && document.activeElement === title, which: which ? which.innerText.trim() : '',
    close: (() => { const e = named('[role=button]', /^close$/i); return e ? mid(e) : null; })(),
    at: want ? mid(want) : null,
  };
}

const CHARTS = { column: 'Column chart', bar: 'Bar chart', line: 'Line chart', area: 'Area chart', pie: 'Pie chart', doughnut: 'Doughnut chart', scatter: 'Scatter chart' };
const chartLine = (c) => `${c.kind || 'other'} chart${c.title ? ` “${c.title}”` : ''} on ${c.sheet} from ${[...new Set(c.refs.map((q) => q.replace(/\$/g, '').replace(`${c.sheet}!`, '')))].join(', ') || 'no cells'}`;

// Insert one chart from a range and set its kind and title. Google opens the editor a moment
// after the chart is in; a second Insert › Chart in that moment left a stray chart behind.
async function addChart(api, id, sid, a) {
  const kind = String(a.type || 'column').toLowerCase().replace(/\s*chart$/, ''), full = CHARTS[kind];
  if (!full) throw new Error(`gsheets_chart type must be one of ${Object.keys(CHARTS).join(', ')}. Nothing was changed.`);
  if (!a.range) throw new Error('gsheets_chart needs range: the labels and the numbers, with their header row. Nothing was changed.');
  const ask = parseA1Range(a.range);
  if (!ask || ask.open || ask.single) throw new Error(`"${a.range}" is not a range of cells such as "A1:B4". Nothing was changed.`);
  if (a.sheet && !ask.sheet) await switchToSheet(api, id, a.sheet);
  const { parsed, state } = await goToRange(api, id, a.range);
  const sheet = state?.tabs?.find((t) => t.active)?.name || parsed.sheet || '';
  const all = async () => readXlsxCharts(await workbookBytes(api, id, sid));
  const drawsFrom = (c) => c.sheet === sheet && c.refs.some((q) => { const p = parseA1Range(q); return p && (!p.sheet || p.sheet === sheet) && p.r1 >= parsed.r1 && p.r2 <= parsed.r2 && p.c1 >= parsed.c1 && p.c2 <= parsed.c2; });
  const before = await all();
  const twin = !a.another && before.find(drawsFrom);
  if (twin) throw new Error(`${sheet} already has a chart from these cells: ${chartLine(twin)}. Nothing was added. Double-click it to change it, or pass another:true for a second one.`);

  const editor = async (want, ms = 4000, show = '') => {
    for (let left = ms; left > 0; left -= 120) {
      const e = await api.page(id, pageChartEditor, [show]);
      if (e && want(e)) return e;
      await api.sleep(120);
    }
    return null;
  };
  await api.exec('menu', { path: ['Insert', 'Chart'], tab_id: id });
  const problems = [];
  let e = await editor((q) => q.open && (q.type != null || q.customize), 12000);
  if (!e) problems.push('the chart editor did not open');
  else {
    if (e.type == null && e.setup) { await api.click(id, e.setup.x, e.setup.y); e = await editor((q) => q.type != null) || e; }
    if ((e.type || '').toLowerCase() !== full.toLowerCase()) {
      if (e.typeBtn) await api.click(id, e.typeBtn.x, e.typeBtn.y);
      let pick = await editor((q) => q.at, 3000, `type:${full}`);
      if (pick) { await api.sleep(150); pick = await api.page(id, pageChartEditor, [`type:${full}`]); } // scrolled: where it is now
      if (pick?.at) await api.click(id, pick.at.x, pick.at.y);
      if (!pick?.at || !(await editor((q) => (q.type || '').toLowerCase() === full.toLowerCase()))) problems.push(`the type is not ${full}`);
    }
    if (a.title) {
      const title = String(a.title);
      if (e.customize) await api.click(id, e.customize.x, e.customize.y);
      let t = await editor((q) => q.at, 3000, 'titles');
      if (t && !t.titlesOpen) { await api.sleep(150); t = await api.page(id, pageChartEditor, ['titles']); await api.click(id, t.at.x, t.at.y); }
      t = await editor((q) => q.at && (!q.which || /^chart title/i.test(q.which)), 3000, 'title');
      for (let k = 0; t?.at && !t.titleFocused && k < 3; k++) { await api.sleep(150); t = await api.page(id, pageChartEditor, ['title']); await api.click(id, t.at.x, t.at.y); await api.sleep(100); t = await api.page(id, pageChartEditor, ['title']); }
      if (!t?.titleFocused) problems.push('the title box did not take the keyboard');
      else {
        await api.keys(id, `${api.MAC ? 'Meta' : 'Control'}+a`);
        await api.insertText(id, title);
        if (!(await editor((q) => q.title === title, 1500))) problems.push('the title box shows something else');
        await api.sleep(400); // the chart takes the title a moment after it is typed
      }
    }
    const shut = await api.page(id, pageChartEditor);
    if (shut?.close) await api.click(id, shut.close.x, shut.close.y);
  }
  // What the file says now, once Google has saved it.
  let added = [], now = before;
  for (let k = 0; k < 4; k++) {
    await waitSaved(api, id, 4000);
    now = await all();
    const left = before.map(chartLine);
    added = now.filter((c) => { const i = left.indexOf(chartLine(c)); if (i >= 0) left.splice(i, 1); return i < 0; });
    if (added.length && added.some((c) => c.kind === kind && (!a.title || c.title === String(a.title)))) break;
    await api.sleep(700);
  }
  const mine = added[0];
  if (!mine) throw new Error(`Insert › Chart ran, but the file shows no new chart${problems.length ? ` (${problems.join('; ')})` : ''}. Take a screenshot before trying again: a second try can leave two charts.`);
  if (mine.kind !== kind) problems.push(`it is a ${mine.kind || 'different'} chart, not ${kind}`);
  if (a.title && mine.title !== String(a.title)) problems.push(`its title is “${mine.title}”`);
  if (problems.length) throw new Error(`The chart was added (${chartLine(mine)}), but ${[...new Set(problems)].join('; ')}. Don't insert it again: double-click the chart and fix that in the chart editor.`);
  const here = now.filter((c) => c.sheet === sheet).length;
  return { text: `Added: ${chartLine(mine)} (read back from the file). ${sheet} now has ${here} chart${here === 1 ? '' : 's'}.`, label: `Added a ${kind} chart` };
}

// The formulas inside a read range, one per line with what the cell shows, cut at max chars.
export function formulaList(formulas, rows, range, maxChars = 6000) {
  const inR = (f) => !range || (f.r >= range.r1 && f.r <= range.r2 && f.c >= range.c1 && f.c <= range.c2);
  const list = (formulas || []).filter(inR);
  if (!list.length) return `Formulas: none in ${range ? range.a1 : 'this sheet'}.`;
  const lines = [`Formulas (${list.length}${range ? ` in ${range.a1}` : ''}; cell: formula → shown value):`];
  let chars = lines[0].length, shown = 0;
  for (const f of list) {
    const v = String(rows?.[f.r - 1]?.[f.c - 1] ?? '');
    const line = `${colToLetters(f.c)}${f.r}: =${f.f.length > 300 ? f.f.slice(0, 299) + '…' : f.f} → ${v.length > 60 ? v.slice(0, 59) + '…' : v}`;
    if (chars + line.length + 1 > maxChars && shown) break;
    lines.push(line);
    chars += line.length + 1;
    shown++;
  }
  if (shown < list.length) lines.push(`… (${list.length - shown} more formulas; read a smaller range)`);
  return lines.join('\n');
}

async function readSheetRows(api, tabId, sheetId, gid) {
  try {
    const tsv = await exportSheet(api, tabId, sheetId, gid, 'tsv');
    return { rows: parseDelimited(tsv, '\t'), raw: tsv, fmt: 'tsv' };
  } catch {
    const csv = await exportSheet(api, tabId, sheetId, gid, 'csv');
    return { rows: parseDelimited(csv, ','), raw: csv, fmt: 'csv' };
  }
}

async function run(name, a, api) {
  const id = await api.resolveTab(a);
  const tab = await chrome.tabs.get(id);
  const sid = sheetIdOf(tab?.url);
  if (!sid) throw new Error('The current tab is not a Google Sheet (docs.google.com/spreadsheets/d/…). Open one first.');
  const mod = api.MAC ? 'Meta' : 'Control';

  if (name === 'gsheets_share') return shareFile(name, a, api, id);
  if (name === 'gsheets_chart') return addChart(api, id, sid, a);
  switch (name) {
    case 'gsheets_read': {
      const st = await waitSaved(api, id, 2000);
      let parsedRange = a.range ? parseA1Range(a.range) : null;
      if (a.range && !parsedRange) {
        if (!nameLike(a.range)) throw new Error(rangeHelp(a.range));
        // A named range: its A1 range is in the .xlsx export's workbook.
        let wb;
        try { wb = await readWorkbook(api, id, sid, null); } catch (e) {
          throw new Error(`"${a.range}" looks like a named range, but the names could not be read (${e.message}). Give its A1 range instead, e.g. "A1:E25".`);
        }
        const active = (st?.tabs || []).find((t) => t.active)?.name;
        const hit = resolveName(a.range, wb.names, a.sheet || active);
        if (!hit) {
          const list = (wb.names || []).map((n) => n.name).slice(0, 20).join(', ');
          throw new Error(`No named range "${a.range}"${list ? `. Named ranges: ${list}` : ' (this spreadsheet has none)'}. Or give an A1 range, e.g. "A1:E25".`);
        }
        if (hit.bad) throw new Error(`Named range "${hit.name}" is ${hit.bad}, which is not a plain A1 range; give the A1 range to read.`);
        parsedRange = hit;
      }
      const targetSheetName = a.sheet || parsedRange?.sheet || null;
      let targetTab = (st?.tabs || []).find((t) => t.active) || null;
      if (targetSheetName) {
        targetTab = (st?.tabs || []).find((t) => t.name.toLowerCase() === targetSheetName.toLowerCase()) || null;
        if (!targetTab) {
          const names = (st?.tabs || []).map((t) => `"${t.name}"`).join(', ') || 'none';
          throw new Error(`No sheet named "${targetSheetName}". Available tabs: ${names}.`);
        }
      }
      const gid = targetTab?.gid ?? gidOf(tab.url) ?? '0';
      const fmt = a.format === 'csv' || a.format === 'tsv' || a.format === 'summary' ? a.format : 'table';
      const { rows, raw, fmt: got } = await readSheetRows(api, id, sid, gid);
      // Whole columns/rows ("A:C", "2:5", "A2:C") are read as far as the sheet has data.
      const range = parsedRange && boundRange(parsedRange, rows);
      const sliced = !parsedRange || range ? sliceGrid(rows, range) : null;
      const totalRows = rows.length;
      const totalCols = rows.reduce((m, r) => Math.max(m, (r || []).length), 0);
      const extent = totalRows && totalCols ? `A1:${colToLetters(totalCols)}${totalRows}` : 'empty';
      const tabList = (st?.tabs || []).map((t) => `${t.active ? '*' : ''}${t.name}`).join(', ');
      const header = [
        `"${st?.title || 'Untitled spreadsheet'}" — sheet "${targetTab?.name || 'Sheet1'}" (${totalRows} rows × ${totalCols} cols, ${extent})`,
        tabList ? `Tabs: ${tabList}` : '',
        st?.activeCell ? `Selection: ${st.activeCell}${st.formula ? ` = ${api.clip(st.formula, 120)}` : ''}` : '',
        st?.saving ? 'Note: Google Sheets is still saving; values may lag.' : '',
      ].filter(Boolean).join('\n');
      const cap = Math.min(Math.max(500, +a.max_chars || 12000), 40000);
      if (fmt === 'summary') {
        const preview = formatGrid(rows.slice(0, 12), { maxChars: Math.min(cap, 3500) });
        return { text: `${header}\n\nFirst rows:\n${preview}`, label: `Read “${api.clip(st?.title || 'Sheet', 32)}”` };
      }
      const rangeLine = !parsedRange ? '' : `\nRange: ${parsedRange.name ? `${parsedRange.name} = ${parsedRange.ref}` : range?.asked || parsedRange.a1}${range?.asked ? ` (${range.a1}, as far as the sheet has data)` : ''}`;
      const formulasOf = async () => {
        if (!a.formulas || !sliced) return '';
        try {
          const wb = await readWorkbook(api, id, sid, targetTab?.name ?? null);
          return wb.formulas ? `\n\n${formulaList(wb.formulas, rows, range || null, Math.min(cap, 6000))}`
            : `\n\nFormulas unavailable: no sheet "${targetTab?.name}" in the .xlsx export.`;
        } catch (e) {
          return `\n\nFormulas unavailable (${e.message}); the values above are what the cells show.`;
        }
      };
      if (fmt === 'csv' || fmt === 'tsv') {
        const terms = String(a.query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
        let outText = '';
        if (!parsedRange && !terms.length) outText = fmt === got ? raw : await exportSheet(api, id, sid, gid, fmt);
        else if (sliced) {
          const picked = sliced.rows.filter((r) => { const hay = r.join(' ').toLowerCase(); return terms.every((t) => hay.includes(t)); });
          outText = fmt === 'tsv' ? rowsToTsv(picked) : rowsToCsv(picked);
          if (!picked.length) outText = `(no rows matched "${a.query}" in ${sliced.rows.length} rows)`;
        } else outText = `(no data in ${parsedRange.a1}: the used area is ${extent})`;
        const body = outText.length > cap ? outText.slice(0, cap) + `\n… (${outText.length - cap} more chars)` : outText;
        return { text: `${header}${rangeLine}\n\n${body}${await formulasOf()}`, label: `Read “${api.clip(st?.title || 'Sheet', 32)}” (${fmt})` };
      }
      const body = sliced ? formatGrid(sliced.rows, { r1: sliced.r1, c1: sliced.c1, query: a.query, maxChars: cap })
        : `(no data in ${parsedRange.a1}: the used area is ${extent})`;
      return {
        text: `${header}${rangeLine}\n\n${body}${await formulasOf()}`,
        label: `Read “${api.clip(targetTab?.name || st?.title || 'Sheet', 32)}”${parsedRange ? ` ${parsedRange.a1}` : ''}`,
      };
    }

    case 'gsheets_write': {
      if (a.sheet) await switchToSheet(api, id, a.sheet);
      if (a.clear_range) {
        const t = await editTarget(api, id, sid, tab.url, a.clear_range, 'clear');
        const { parsed } = await goToRange(api, id, t.a1);
        await api.keys(id, 'Backspace');
        await waitSaved(api, id, 3000);
        return { text: `Cleared ${parsed.a1}${t.note}.`, label: `Cleared ${parsed.a1}` };
      }
      if (a.rows != null) {
        const start = a.start || 'A1';
        if (parseA1Range(start)?.open) throw new Error(`start must be the top-left cell, e.g. "A1", not "${start}". Nothing was changed.`);
        const { parsed } = await goToRange(api, id, start);
        const grid = typeof a.rows === 'string'
          ? parseDelimited(a.rows, a.rows.includes('\t') ? '\t' : ',')
          : Array.isArray(a.rows) ? a.rows : null;
        if (!grid?.length) throw new Error('gsheets_write rows must be a non-empty 2D array or CSV/TSV string.');
        const tsv = rowsToTsv(grid);
        await api.paste(id, { text: tsv });
        const st = await waitSaved(api, id, 4500);
        const cols = grid.reduce((m, r) => Math.max(m, (Array.isArray(r) ? r.length : 1)), 0);
        const endRef = `${colToLetters(parsed.c1 + cols - 1)}${parsed.r1 + grid.length - 1}`;
        const activeTab = (st?.tabs || []).find((t) => t.active);
        let verifyNote = '';
        try {
          const { rows: afterRows } = await readSheetRows(api, id, sid, activeTab?.gid ?? gidOf(tab.url) ?? '0');
          const cells = grid.flatMap((row, i) => (Array.isArray(row) ? row : [row]).map((value, k) => ({ r: parsed.r1 + i, c: parsed.c1 + k, value })));
          verifyNote = readbackNote(compareWritten(cells, afterRows));
        } catch {
          verifyNote = ' (Export readback unavailable; call gsheets_read to verify.)';
        }
        return {
          text: `Wrote ${grid.length} row${grid.length === 1 ? '' : 's'} × ${cols} col${cols === 1 ? '' : 's'} at ${parsed.a1}:${endRef}.${verifyNote}`,
          label: `Wrote ${parsed.a1}:${endRef}`,
        };
      }
      if (Array.isArray(a.cells) && a.cells.length) {
        if (a.cells.length > 50) throw new Error('gsheets_write cells takes at most 50 cells per call; use rows + start for larger tables.');
        // Every cell is checked before the first is written.
        const known = (await api.page(id, pageSheetState))?.tabs || [];
        for (const item of a.cells) {
          const ref = String(item?.cell || '').trim(), p = ref ? parseA1Range(ref) : null;
          if (!p?.single) throw new Error(`Invalid cell "${ref}". Each item needs a single A1 cell like "B2". Nothing was changed.`);
          if (p.sheet && known.length && !known.some((t) => t.name.toLowerCase() === p.sheet.toLowerCase())) throw new Error(`No sheet named "${p.sheet}" (cell "${ref}"). Nothing was changed.`);
        }
        // A cell with no sheet name means the sheet that was open, also after one that names another.
        const home = known.find((t) => t.active)?.name || '';
        const mixed = a.cells.some((c) => parseA1Range(c.cell).sheet);
        const written = [];
        for (const item of a.cells) {
          const ref = String(item.cell).trim();
          const sheet = parseA1Range(ref).sheet || (mixed ? home : '');
          if (sheet && mixed) await switchToSheet(api, id, sheet);
          await goToRange(api, id, ref);
          const val = item.value == null ? '' : String(item.value);
          if (!val) {
            await api.keys(id, 'Backspace');
          } else {
            await api.insertText(id, val);
            await api.keys(id, 'Enter');
          }
          await api.sleep(80);
          written.push({ cell: ref.toUpperCase(), sheet, value: val });
        }
        const st = await waitSaved(api, id, 4500);
        const activeTab = (st?.tabs || []).find((t) => t.active);
        let note = ' (Export readback unavailable; call gsheets_read to verify.)';
        try {
          // Each cell is compared with the sheet it was written to.
          const total = { compared: 0, formulas: 0, diffs: [] };
          for (const name of new Set(written.map((w) => w.sheet.toLowerCase()))) {
            const on = name ? (st?.tabs || []).find((t) => t.name.toLowerCase() === name) : activeTab;
            if (name && !on) throw new Error('sheet gone');
            const { rows: afterRows } = await readSheetRows(api, id, sid, on?.gid ?? gidOf(tab.url) ?? '0');
            // The last value written to a cell is the one it should hold.
            const last = new Map(written.filter((w) => w.sheet.toLowerCase() === name).map((w) => { const p = parseA1Range(w.cell); return [`${p.r1},${p.c1}`, { r: p.r1, c: p.c1, value: w.value }]; }));
            const got = compareWritten([...last.values()], afterRows);
            total.compared += got.compared;
            total.formulas += got.formulas;
            total.diffs.push(...got.diffs.map((d) => (name ? { ...d, ref: `${on.name}!${d.ref}` } : d)));
          }
          note = readbackNote(total);
        } catch {}
        return {
          text: `Updated ${written.length} cell${written.length === 1 ? '' : 's'} (${written.map((w) => w.cell).join(', ')}).${note}`,
          label: `Updated ${written.length} cell${written.length === 1 ? '' : 's'}`,
        };
      }
      throw new Error('gsheets_write needs rows (with optional start), cells ([{cell, value}]), or clear_range.');
    }

    case 'gsheets_format': {
      if (!a.range) throw new Error('gsheets_format needs range (e.g. "A1:D1").');
      if (a.sheet) await switchToSheet(api, id, a.sheet);
      const t = await editTarget(api, id, sid, tab.url, a.range, 'format');
      const { parsed } = await goToRange(api, id, t.a1);
      const merge = a.merge == null ? '' : String(a.merge).toLowerCase();
      if (merge) {
        if (!MERGES[merge]) throw new Error('merge must be all, horizontally, vertically, or unmerge. Nothing was changed.');
        const gid = ((await api.page(id, pageSheetState))?.tabs || []).find((x) => x.active)?.gid ?? gidOf(tab.url) ?? '0';
        const drops = mergeDrops(sliceGrid((await readSheetRows(api, id, sid, gid)).rows, parsed).rows, merge);
        if (drops.length) throw new Error(`Merging ${parsed.a1} would delete ${drops.length} value${drops.length === 1 ? '' : 's'} (${drops.slice(0, 4).map((v) => `"${clip(v, 24)}"`).join(', ')}): a merge keeps only the first. Move or clear them first. Nothing was changed.`);
      }
      const done = [];
      if (a.clear_formatting) {
        await api.keys(id, `${mod}+\\`);
        done.push('cleared formatting');
      }
      if (a.bold != null) done.push(await setToggle(api, id, 'bold', !!a.bold, `${mod}+b`));
      if (a.italic != null) done.push(await setToggle(api, id, 'italic', !!a.italic, `${mod}+i`));
      if (a.strikethrough != null) done.push(await setToggle(api, id, 'strikethrough', !!a.strikethrough, api.MAC ? 'Meta+Shift+x' : 'Alt+Shift+5'));
      if (a.align) {
        const map = { left: 'Left', center: 'Center', right: 'Right' };
        const lbl = map[String(a.align).toLowerCase()];
        if (!lbl) throw new Error('align must be left, center, or right.');
        await api.exec('menu', { path: ['Format', 'Alignment', lbl], tab_id: id });
        done.push(`align ${lbl.toLowerCase()}`);
      }
      if (a.wrap) {
        const map = { overflow: 'Overflow', wrap: 'Wrap', clip: 'Clip' };
        const lbl = map[String(a.wrap).toLowerCase()];
        if (!lbl) throw new Error('wrap must be overflow, wrap, or clip.');
        await api.exec('menu', { path: ['Format', 'Wrapping', lbl], tab_id: id });
        done.push(`wrap ${lbl.toLowerCase()}`);
      }
      if (a.number_format) {
        await api.exec('menu', { path: ['Format', 'Number', String(a.number_format)], tab_id: id });
        done.push(`format ${a.number_format}`);
      }
      if (a.text_color) done.push(await setCellColor(api, id, 'Text color', a.text_color, mod));
      if (a.fill_color) done.push(await setCellColor(api, id, 'Fill color', a.fill_color, mod));
      if (merge) {
        await api.exec('menu', { path: ['Format', 'Merge cells', MERGES[merge]], tab_id: id });
        done.push(merge === 'unmerge' ? 'unmerged' : MERGES[merge].toLowerCase().replace('merge', 'merged'));
      }
      if (!done.length) throw new Error('gsheets_format needs at least one formatting option (bold, italic, align, wrap, number_format, text_color, fill_color, merge, clear_formatting).');
      await waitSaved(api, id, 2500);
      return { text: `Formatted ${parsed.a1}${t.note}: ${done.join(', ')}.`, label: `Formatted ${parsed.a1}` };
    }

    case 'gsheets_sheet': {
      const action = String(a.action || '').toLowerCase();
      if (action === 'switch') {
        if (!a.name) throw new Error('gsheets_sheet switch needs name.');
        const { tab: hit } = await switchToSheet(api, id, a.name);
        return { text: `Switched to sheet tab "${hit.name}".`, label: `Switched to “${api.clip(hit.name, 28)}”` };
      }
      if (action === 'add') {
        const before = await api.page(tab.id, pageSheetState);
        if (!before?.addBtn) throw new Error('Could not find the Add Sheet (+) button.');
        const beforeNames = new Set((before.tabs || []).map((t) => t.name));
        await api.click(id, before.addBtn.x, before.addBtn.y);
        await api.sleep(350);
        const after = await api.page(id, pageSheetState);
        const added = (after?.tabs || []).find((t) => !beforeNames.has(t.name)) || (after?.tabs || []).find((t) => t.active);
        if (!added) throw new Error('Clicked Add Sheet, but no new sheet tab appeared.');
        if (a.name && a.name.trim() && a.name.trim() !== added.name) {
          await api.click(id, added.x, added.y, 2);
          await api.sleep(100);
          await api.keys(id, `${mod}+a`);
          await api.insertText(id, a.name.trim());
          await api.keys(id, 'Enter');
          await api.sleep(200);
          const renamed = await api.page(id, pageSheetState);
          const now = (renamed?.tabs || []).find((t) => t.active);
          return { text: `Added and renamed sheet tab to "${now?.name || a.name.trim()}".`, label: `Added sheet “${api.clip(now?.name || a.name.trim(), 24)}”` };
        }
        return { text: `Added sheet tab "${added.name}".`, label: `Added sheet “${api.clip(added.name, 24)}”` };
      }
      if (action === 'rename_spreadsheet') {
        const title = String(a.title || '').trim();
        if (!title) throw new Error('gsheets_sheet rename_spreadsheet needs title.');
        const st = await api.page(id, pageSheetState);
        if (!st?.titleBox) throw new Error('Could not find the spreadsheet title box.');
        await api.click(id, st.titleBox.x, st.titleBox.y);
        await api.sleep(80);
        await api.keys(id, `${mod}+a`);
        await api.insertText(id, title);
        await api.keys(id, 'Enter');
        const after = await waitSaved(api, id, 3000);
        return { text: `Renamed spreadsheet to "${after?.title || title}".`, label: `Renamed to “${api.clip(after?.title || title, 28)}”` };
      }
      if (/^(?:insert|delete)_(?:rows|cols)$/.test(action)) return changeLines(api, id, sid, tab.url, a, action);
      if (action === 'freeze') {
        const done = [];
        if (a.rows != null) {
          const n = Math.max(0, Math.floor(+a.rows));
          const lbl = n === 0 ? 'No rows' : n === 1 ? '1 row' : n === 2 ? '2 rows' : `Up to row ${n}`;
          if (n > 2) await goToRange(api, id, `A${n}`);
          await api.exec('menu', { path: ['View', 'Freeze', lbl], tab_id: id });
          done.push(`rows: ${lbl}`);
        }
        if (a.cols != null) {
          const n = Math.max(0, Math.floor(+a.cols));
          const lbl = n === 0 ? 'No columns' : n === 1 ? '1 column' : n === 2 ? '2 columns' : `Up to column ${colToLetters(n)}`;
          if (n > 2) await goToRange(api, id, `${colToLetters(n)}1`);
          await api.exec('menu', { path: ['View', 'Freeze', lbl], tab_id: id });
          done.push(`cols: ${lbl}`);
        }
        if (!done.length) throw new Error('gsheets_sheet freeze needs rows and/or cols (0 to unfreeze).');
        return { text: `Froze ${done.join(', ')}.`, label: `Froze ${done.join(', ')}` };
      }
      throw new Error('gsheets_sheet action must be "switch", "add", "rename_spreadsheet", "freeze", "insert_rows", "insert_cols", "delete_rows", or "delete_cols".');
    }

    default:
      throw new Error(`Unknown Google Sheets tool ${name}`);
  }
}

const fn = (name, description, properties, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});

const tabProp = { tab_id: { type: 'integer', description: 'Optional tab id; defaults to current tab' } };

export default {
  id: 'gsheets',
  title: 'Google Sheets',
  match: (url) => SHEET_RE.test(String(url || '')) || NEW_RE.test(String(url || '')),
  // Read automatically before the run ends. sidepanel.js calls it by name with
  // no arguments, so it must be a tool name whose default read is bounded.
  finalCheck: 'gsheets_read',
  opening: 'gsheets_read',
  prompt: `Google Sheets tools are loaded (the grid is a canvas, so DOM snapshots cannot read or click cells):
- Read data with gsheets_read (reads the whole sheet or a range via export, lists all tabs, and shows the active cell/formula; formulas:true lists the range's formulas). Never take screenshots or run_js to read cell values.
- Write tables in ONE call with gsheets_write(rows:[["A","B"],["1","2"]], start:"A1") (pastes TSV cleanly and verifies against export). Use gsheets_write(cells:[{cell:"B2",value:"=SUM(B3:B10)"}]) for scattered cells or formulas, and clear_range to clear a range.
- Format ranges with gsheets_format(align:"center", bold:true, fill_color:"#fff2cc", number_format:"Currency", range:"A1:D1"); it also merges and unmerges cells.
- Switch/add sheet tabs, rename the spreadsheet, freeze header rows/columns, or insert/delete whole rows and columns with gsheets_sheet(action:"insert_rows", at:"5", count:2).
- Add a chart with ONE gsheets_chart(range:"Summary!A1:B4", type:"column", title:"…") call; it inserts it, sets the kind and title, and checks the file. Never Insert › Chart twice: the editor opens a moment late.
- Share with gsheets_share(access:"anyone", role:"commenter"); it checks the Share dialog and returns the link.`,
  icon(name, a = {}) {
    switch (name) {
      case 'gsheets_read': return 'file-spreadsheet';
      case 'gsheets_write': return a.clear_range ? 'trash-2' : 'table';
      case 'gsheets_format': return 'bold';
      case 'gsheets_sheet': return a.action === 'add' ? 'plus' : a.action === 'rename_spreadsheet' ? 'type' : /^delete_/.test(a.action) ? 'trash-2' : /^insert_/.test(a.action) ? 'plus' : 'layers';
      case 'gsheets_chart': return 'chart-column';
      case 'gsheets_share': return 'globe';
      default: return 'file-spreadsheet';
    }
  },
  preLabel(name, a = {}) {
    switch (name) {
      case 'gsheets_read': return a.range ? `Reading ${a.range}` : a.sheet ? `Reading “${a.sheet}”` : 'Reading spreadsheet';
      case 'gsheets_write': return a.clear_range ? `Clearing ${a.clear_range}` : a.rows ? `Writing at ${a.start || 'A1'}` : 'Updating cells';
      case 'gsheets_format': return a.range ? `Formatting ${a.range}` : 'Formatting sheet';
      case 'gsheets_sheet': return a.action === 'switch' ? `Switching to “${a.name || ''}”` : a.action === 'add' ? 'Adding sheet' : a.action === 'rename_spreadsheet' ? 'Renaming spreadsheet' : 'Updating sheet';
      case 'gsheets_chart': return `Adding a ${a.type || 'column'} chart`;
      case 'gsheets_share': return a.access || a.role ? `Sharing (${a.role || a.access})` : 'Checking sharing settings';
      default: return name;
    }
  },
  tools: [
    fn('gsheets_chart', 'Add a chart to a Google Sheet from a range (labels and numbers, with the header row), set its kind and title, and check it in the exported file. The chart goes on the sheet the range is on.', {
      another: { type: 'boolean', description: 'Add it even though the sheet already has a chart from these cells' },
      range: { type: 'string', description: 'Cells to draw, e.g. "A1:B4" or "Summary!A1:B4"' },
      sheet: { type: 'string', description: 'Sheet tab the range is on, when the range does not name it' },
      ...tabProp,
      title: { type: 'string', description: 'Chart title' },
      type: { type: 'string', enum: Object.keys(CHARTS), description: 'Default column' },
    }, ['range']),
    fn('gsheets_read', 'Read a Google Sheet directly from its export with exact A1 column/row coordinates, list all sheet tabs, and show the active cell and formula bar.', {
      format: { type: 'string', enum: ['table', 'csv', 'tsv', 'summary'], description: 'Output format; default table' },
      formulas: { type: 'boolean', description: 'Also list the formulas in the range (table format)' },
      max_chars: { type: 'integer', description: 'Character cap (default 12000, max 40000)' },
      query: { type: 'string', description: 'Optional space-separated terms to filter rows' },
      range: { type: 'string', description: 'Optional A1 range to slice, e.g. "A1:F30", "B:D", "2:5" or "Sheet2!A1:D10"' },
      sheet: { type: 'string', description: 'Optional sheet tab name to read without switching tabs' },
      ...tabProp,
    }),
    fn('gsheets_write', 'Write a multi-row table (start + rows), update scattered cells/formulas (cells), or clear a range (clear_range) in Google Sheets using the Name Box and verified export readback.', {
      cells: {
        type: 'array',
        description: 'Up to 50 individual cell updates (supports formulas starting with "=")',
        items: {
          type: 'object',
          properties: {
            cell: { type: 'string', description: 'Single A1 cell, e.g. "B2"' },
            value: { type: 'string', description: 'Text, number, or formula (e.g. "=SUM(B3:B10)"); empty string clears' },
          },
          required: ['cell', 'value'],
        },
      },
      clear_range: { type: 'string', description: 'A1 range to clear with Backspace, e.g. "A2:D50"' },
      rows: {
        description: '2D array of cell strings (numbers/formulas as strings, e.g. "42", "=SUM(B2:B9)") to paste starting at `start`',
        type: 'array',
        items: { type: 'array', items: { type: 'string' } },
      },
      sheet: { type: 'string', description: 'Optional sheet tab name to switch to before writing' },
      start: { type: 'string', description: 'Top-left A1 anchor for `rows` (default "A1")' },
      ...tabProp,
    }),
    fn('gsheets_format', 'Format an A1 cell range in Google Sheets (bold, italic, strikethrough, alignment, text wrapping, number format, text and fill colour, merged cells, or clear formatting).', {
      align: { type: 'string', enum: ['left', 'center', 'right'], description: 'Horizontal alignment' },
      bold: { type: 'boolean', description: 'Bold on (true) or off (false)' },
      clear_formatting: { type: 'boolean', description: 'Clear formatting on the range' },
      fill_color: { type: 'string', description: 'Cell background: hex or CSS name, or "none"' },
      italic: { type: 'boolean', description: 'Italic on or off' },
      merge: { type: 'string', enum: ['all', 'horizontally', 'vertically', 'unmerge'], description: 'Merge or unmerge the cells; refused when it would drop values' },
      number_format: { type: 'string', description: 'Format › Number menu item, e.g. "Currency", "Percent", "Date", "Number", "Plain text"' },
      range: { type: 'string', description: 'A1 cell or range to format, e.g. "A1:E1"' },
      sheet: { type: 'string', description: 'Optional sheet tab name to switch to first' },
      strikethrough: { type: 'boolean', description: 'Strikethrough on or off' },
      ...tabProp,
      text_color: { type: 'string', description: 'Text colour: hex or CSS name, or "none"' },
      wrap: { type: 'string', enum: ['overflow', 'wrap', 'clip'], description: 'Text wrapping mode' },
    }, ['range']),
    fn('gsheets_sheet', 'Manage Google Sheets tabs and sheet-level layout: switch tabs, add (and optionally rename) a sheet tab, rename the spreadsheet, freeze header rows/columns, or insert/delete whole rows or columns.', {
      action: { type: 'string', enum: ['switch', 'add', 'rename_spreadsheet', 'freeze', 'insert_rows', 'insert_cols', 'delete_rows', 'delete_cols'], description: 'Operation to perform' },
      at: { type: 'string', description: 'For insert_*/delete_*: the first row number ("5") or column letter ("C"); inserted ones go before it' },
      cols: { type: 'integer', description: 'Number of columns to freeze (0 to unfreeze) for action:"freeze"' },
      count: { type: 'integer', minimum: 1, description: 'How many rows or columns to insert or delete (default 1)' },
      name: { type: 'string', description: 'Sheet tab name for action:"switch", optional for "add", or the tab to insert in or delete from' },
      rows: { type: 'integer', description: 'Number of rows to freeze (0 to unfreeze) for action:"freeze"' },
      ...tabProp,
      title: { type: 'string', description: 'New spreadsheet title for action:"rename_spreadsheet"' },
    }, ['action']),
    shareTool('gsheets_share'),
  ],
  exec: run,
};
