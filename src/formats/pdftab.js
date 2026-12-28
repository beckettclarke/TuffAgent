// A PDF open in a tab, read as text. The browser's PDF viewer is a plugin the
// content script cannot see into (Chrome: an empty document whose contentType is
// application/pdf; Firefox: pdf.js, closed to extensions), so the tools that read
// a page fetch the file's bytes instead and run them through pdftext.js.
import { openPdf, pageNote, pageWarnings, PdfError, PDF_LIMITS } from './pdftext.js';

// Pages read for a query or a whole-file pass, and the wait for the download.
export const PDF_MAX_PAGES = 400;
const FETCH_MS = 30000;
const READ_MS = 45000;
const KEEP = 4; // documents kept per run

const PDF_URL = /\.pdf(?:[?#]|$)/i;
const docs = new Map();   // url → Promise<{ pdf, pages: [] }>
const kinds = new Map();  // tabId → { url, pdf }

export function resetPdfCache() { docs.clear(); kinds.clear(); }

// How long isPdfTab waits for the page to say what it is.
const PROBE_MS = 2000;
const PROBE_LATE = new Error('timeout');

// Is this tab showing a PDF? Asked of the document itself (its contentType),
// once per tab and URL; where no script may run (Firefox's viewer, a locked
// file:// tab) the URL decides.
export async function isPdfTab(tab) {
  if (!tab?.url || !/^(https?|file|data|blob):/i.test(tab.url)) return false;
  const k = kinds.get(tab.id);
  if (k && k.url === tab.url) return k.pdf;
  let pdf = null, answered = false, typed = false;
  // A frozen, busy or discarded page never answers: after PROBE_MS the URL decides
  // (and nothing is cached), so the tool that asked can report the page itself.
  if (!tab.discarded) {
    let t;
    try {
      const r = await Promise.race([
        chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => document.contentType }),
        new Promise((_, j) => { t = setTimeout(() => j(PROBE_LATE), PROBE_MS); }),
      ]);
      answered = true;
      const ct = r?.[0]?.result;
      if (typeof ct === 'string') { typed = true; pdf = ct === 'application/pdf'; }
    } catch (e) { answered = e !== PROBE_LATE; } finally { clearTimeout(t); }
  }
  if (pdf == null) pdf = PDF_URL.test(tab.url) || /^data:application\/pdf[;,]/i.test(tab.url);
  // A blob: address says nothing about what it holds, so its first bytes do.
  if (pdf === false && /^blob:/i.test(tab.url) && !typed) { try { pdf = isPdfBytes(await blobBytes(tab)); } catch {} }
  if (tab.status !== 'loading' && answered) kinds.set(tab.id, { url: tab.url, pdf });
  return pdf;
}

const signalFor = (ms, outer) => (outer ? AbortSignal.any([outer, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms));

// A PDF an app made in the page (blob:) exists only in the browser, for its own
// site: the panel asks for it, then the tab itself, then the site's other tabs
// (the one that opened it first), whichever the browser lets read it.
const isPdfBytes = (b) => String.fromCharCode(...b.subarray(0, 1024)).includes('%PDF-');
async function blobBytes(tab, signal) {
  const url = tab.url.split('#')[0];
  try {
    const r = await fetch(url, { signal: signalFor(FETCH_MS, signal) });
    const b = new Uint8Array(await r.arrayBuffer());
    if (b.length) return b;
  } catch (e) { if (signal?.aborted) throw e; }
  let origin = '';
  try { origin = new URL(url).origin; } catch {}
  const others = (await chrome.tabs.query({}).catch(() => []))
    .filter((t) => t.id !== tab.id && !t.discarded && originOf(t.url) === origin)
    .sort((a, b) => (b.id === tab.openerTabId) - (a.id === tab.openerTabId));
  for (const t of [tab, ...others.slice(0, 4)]) {
    if (signal?.aborted) throw signal.reason;
    let timer;
    const got = await Promise.race([
      chrome.scripting.executeScript({ target: { tabId: t.id }, func: readBlobInPage, args: [url, PDF_LIMITS.bytes] }).then((r) => r?.[0]?.result, () => null),
      new Promise((r) => { timer = setTimeout(r, FETCH_MS, null); }),
    ]).finally(() => clearTimeout(timer));
    if (got?.big) throw new PdfError('TOO_LARGE', `This PDF is over the ${PDF_LIMITS.bytes / 1048576} MB that can be read. Take a screenshot to read what is on screen.`);
    if (got?.b64) return Uint8Array.from(atob(got.b64), (c) => c.charCodeAt(0));
  }
  throw new PdfError('FETCH', 'This PDF was made inside the page that opened it, and that page no longer offers it. Take a screenshot to read what is on screen.');
}
const originOf = (u) => { try { return new URL(u).origin; } catch { return null; } };
// Runs in the page.
async function readBlobInPage(url, max) {
  try {
    const blob = await (await fetch(url)).blob();
    if (blob.size > max) return { big: true };
    const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
    return { b64: data.slice(data.indexOf(',') + 1) };
  } catch { return null; }
}

async function download(tab, signal) {
  const { url } = tab;
  if (/^blob:/i.test(url)) return blobBytes(tab, signal);
  if (/^file:/i.test(url)) {
    let allowed = true;
    try { allowed = await chrome.extension?.isAllowedFileSchemeAccess?.() ?? true; } catch {}
    if (!allowed) throw new PdfError('NO_FILE_ACCESS', 'TuffAgent may not read local files. To read this PDF, open chrome://extensions › TuffAgent › Details and turn on "Allow access to file URLs" — or take a screenshot to read what is on screen.');
  }
  let resp;
  try {
    // The viewer just loaded it, so the HTTP cache usually has it; cookies go
    // along for files behind a login.
    resp = await fetch(url, { credentials: 'include', cache: 'force-cache', signal: signalFor(FETCH_MS, signal) });
  } catch (e) {
    if (signal?.aborted) throw e;
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw new PdfError('FETCH', `The PDF did not download in ${FETCH_MS / 1000}s. Take a screenshot to read what is on screen.`);
    throw new PdfError('FETCH', `Could not download this PDF to read it (${/^file:/i.test(url) ? 'local files cannot be read in this browser' : String(e?.message || e)}). Take a screenshot to read what is on screen.`);
  }
  if (!resp.ok && resp.status !== 0) throw new PdfError('FETCH', `Downloading this PDF to read it failed (HTTP ${resp.status}). Take a screenshot to read what is on screen.`);
  const len = +resp.headers.get('content-length') || 0;
  if (len > PDF_LIMITS.bytes) throw new PdfError('TOO_LARGE', `This PDF is ${(len / 1048576).toFixed(1)} MB, over the ${PDF_LIMITS.bytes / 1048576} MB that can be read. Take a screenshot to read what is on screen.`);
  // Not every server says how long it is, so what arrives is counted.
  if (!resp.body) return new Uint8Array(await resp.arrayBuffer());
  const reader = resp.body.getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > PDF_LIMITS.bytes) {
      reader.cancel().catch(() => {});
      throw new PdfError('TOO_LARGE', `This PDF is over the ${PDF_LIMITS.bytes / 1048576} MB that can be read. Take a screenshot to read what is on screen.`);
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
}

async function docOf(tab, signal) {
  const { url } = tab;
  let p = docs.get(url);
  if (!p) {
    p = (async () => ({ pdf: await openPdf(await download(tab, signal), { signal }), pages: [] }))();
    docs.set(url, p);
    p.catch(() => docs.delete(url));
    while (docs.size > KEEP) docs.delete(docs.keys().next().value);
  }
  let d;
  try { d = await p; } catch (e) {
    // Say what still works: the viewer draws what the extractor cannot read.
    if (e instanceof PdfError && !/screenshot/.test(e.message)) e.message += ' Take a screenshot to read what is on screen.';
    throw e;
  }
  d.pdf.setSignal(signal);
  return d;
}

// Page n (1-based) as text with its marker; read once and kept.
async function pageText(d, n) {
  let p = d.pages[n - 1];
  if (!p) p = d.pages[n - 1] = await d.pdf.page(n - 1);
  const body = p.text.trim() || pageNote(p.state) || '(this page could not be read)';
  return `[page ${n} of ${d.pdf.pageCount}]\n${body}`;
}

// Pages joined until `need` characters are in hand (or the end, or the page cap).
async function textUpTo(d, need, signal) {
  const parts = [], read = [];
  let size = 0, n = 0;
  const last = Math.min(d.pdf.pageCount, PDF_MAX_PAGES);
  while (n < last && size < need) {
    if (signal?.aborted) throw signal.reason;
    const t = await pageText(d, ++n);
    parts.push(t); read.push(d.pages[n - 1]);
    size += t.length + 2;
  }
  return { text: parts.join('\n\n'), pages: n, done: n >= d.pdf.pageCount, capped: n >= last && last < d.pdf.pageCount, read };
}

function head(tab, d, read) {
  const { info } = d.pdf;
  const about = [`PDF, ${info.pages} page${info.pages === 1 ? '' : 's'}`];
  if (info.title && tab.title && info.title !== tab.title && !tab.url.includes(tab.title)) about.push(`title "${info.title}"`);
  if (info.author) about.push(`by ${info.author}`);
  const warn = pageWarnings(info, read);
  // Until the viewer reads the file, the tab's title is its URL.
  const named = tab.title && !tab.url.includes(tab.title) ? tab.title : '';
  return `${named || info.title || tab.title || '(untitled)'} — ${tab.url}\n${about.join(', ')}. Text read from the file; [page N of M] marks each page.${warn.length ? '\n' + warn.join('\n') : ''}`;
}

// What get_text returns on a PDF tab: the same offset/max_chars/query rules as
// on a web page, with page markers in the text.
export async function pdfGetText(tab, { maxChars = 15000, offset = 0, query, any = false, selector } = {}, outer) {
  const signal = signalFor(READ_MS, outer);
  const d = await docOf(tab, signal);
  const sel = selector ? '\n(selector ignored: a PDF has no elements.)' : '';
  if (query) {
    const all = await textUpTo(d, Infinity, signal);
    const capped = all.capped ? `\n(searched the first ${all.pages} of ${d.pdf.pageCount} pages)` : '';
    return `${head(tab, d, all.read)}${sel}${capped}\n\n${grep(all.text, query, maxChars, any)}`;
  }
  const start = Math.max(0, Math.floor(+offset || 0));
  const got = await textUpTo(d, start + maxChars + 1, signal);
  const t = got.text, total = t.length;
  const h = head(tab, d, got.read) + sel;
  if (start >= total && total > 0) return `${h}\n\n(offset ${start} is past end of text; total ${total} chars${got.capped ? `, first ${got.pages} pages` : ''})`;
  const slice = t.slice(start, start + maxChars);
  const end = start + slice.length;
  const rem = total - end;
  const meta = start > 0 ? `[chars ${start}–${end}${got.done ? ` of ${total}` : ''}]\n` : '';
  let more = '';
  if (rem > 0 || !got.done) {
    more = got.done ? `\n… (${rem} more chars; pass offset:${end}, query, or a larger max_chars)`
      : got.capped && rem <= 0 ? `\n… (only the first ${got.pages} of ${d.pdf.pageCount} pages can be read)`
        : `\n… (more: read through page ${got.pages} of ${d.pdf.pageCount}; pass offset:${end}, or query to search every page)`;
  }
  return `${h}\n\n${meta}${slice}${more}`;
}

// What read_page, the opening view and navigation show on a PDF tab.
export async function pdfView(tab, { maxChars = 10000 } = {}, outer) {
  const signal = signalFor(READ_MS, outer);
  const d = await docOf(tab, signal);
  const got = await textUpTo(d, maxChars + 1, signal);
  const cut = got.text.length > maxChars || !got.done;
  const body = got.text.slice(0, maxChars);
  const tail = cut ? `\n… (more text: get_text with offset:${body.length}, or query to search every page)` : '';
  return `${head(tab, d, got.read)}\nThe viewer has no elements or refs: get_text reads and searches the text; screenshot shows figures, scans and the page as drawn.\n\n${body}${tail}`;
}

// Lines that mention the query, best first, each with a line of context
// (content.js grep, so a PDF answers a query like a web page does).
const clean = (s) => String(s).replace(/\s+/g, ' ').trim();
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
export function grep(t, query, maxChars, any = false) {
  const lines = t.split('\n').flatMap((l) => (l.length <= 500 ? [l] : l.split(/(?<=[.!?。！？])\s+/))).map((l) => l.trim());
  const terms = clean(query).toLowerCase().replace(/[‘’'"“”…]/g, '').split(' ').filter((w) => w.length > 1 || /\d/.test(w));
  if (!terms.length) throw new Error('Empty query');
  // A hit names the page it is on.
  const pageAt = []; let pg = 0;
  lines.forEach((l, i) => { const m = /^\[page (\d+) of \d+\]$/.exec(l); if (m) pg = +m[1]; pageAt[i] = pg; });
  const score = (l) => { if (/^\[page \d+ of \d+\]$/.test(l)) return 0; const x = l.toLowerCase(); return terms.filter((w) => x.includes(w)).length; };
  const scored = lines.map((l, i) => ({ i, n: l ? score(l) : 0 })).filter((x) => x.n);
  if (!scored.length) return `No lines mention "${query}". Try other words, or read the text.`;
  const top = Math.max(...scored.map((x) => x.n));
  if (!any && top < terms.length) return `No line contains every query term for "${query}" (${terms.length} terms). Partial matches are omitted; use any:true explicitly for a partial-word search.`;
  const need = any && top < terms.length ? Math.max(1, Math.ceil(terms.length / 2)) : top;
  const hits = scored.filter((x) => x.n >= need).sort((a, b) => b.n - a.n || a.i - b.i).slice(0, 30).sort((a, b) => a.i - b.i);
  const out = [];
  let last = -2, size = 0, lastPage = -1;
  for (const h of hits) {
    const from = Math.max(0, h.i - 1), to = Math.min(lines.length - 1, h.i + 1);
    if (from > last + 1 && out.length) out.push('---');
    if (pageAt[h.i] && pageAt[h.i] !== lastPage) { out.push(`(page ${pageAt[h.i]})`); lastPage = pageAt[h.i]; }
    for (let k = Math.max(from, last + 1); k <= to; k++) {
      if (!lines[k] || /^\[page \d+ of \d+\]$/.test(lines[k])) continue;
      const l = (k === h.i ? '» ' : '  ') + clip(lines[k], 500);
      out.push(l); size += l.length;
    }
    last = to;
    if (size > maxChars) { out.push('…'); break; }
  }
  const note = top < terms.length ? ` (explicit any:true; no line has every word, showing lines with ${need}+ of ${terms.length})` : '';
  return `${hits.length} matching line${hits.length === 1 ? '' : 's'} for "${query}"${note}:\n${out.join('\n')}`;
}
