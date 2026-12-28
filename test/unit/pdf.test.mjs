// pdftext.js (the PDF text extractor) on small PDFs: one printed by Chrome
// (test/pdf/invoice.pdf, from invoice.html) and hand-written ones built by
// test/pdf/make.mjs; and pdftab.js, which serves a PDF tab's text to the tools.
import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { pdfText, pdfScans, openPdf, PdfError, parseCMap } from '../../src/formats/pdftext.js';
import { makePdf, pagesPdf, stream, encryptRc4 } from '../fixtures/pdf/make.mjs';

const invoice = fs.readFileSync(new URL('../fixtures/pdf/invoice.pdf', import.meta.url));
const one = async (bytes) => (await pdfText(bytes)).pages.join('\n\f\n');

test('Chrome-printed PDF: three pages in order, accents, ligatures, Greek, Cyrillic, CJK, math, table cells', async () => {
  const r = await pdfText(invoice);
  assert.equal(r.info.pages, 3);
  assert.equal(r.info.title, 'Northwind Invoice 2041');
  assert.deepEqual(r.warnings, []);
  assert.match(r.pages[0], /^Northwind Traders — Invoice INV-2041\n/);
  assert.match(r.pages[0], /Café crème für Zoë — naïve façade/);
  assert.match(r.pages[0], /“fi fl ffi” ligatures and affluent waffles/);
  assert.match(r.pages[0], /Punch cards \(box of 500\)\t4\t\$18\.75\t\$75\.00/);
  assert.match(r.pages[1], /total amount due is \$2,578\.50/);
  assert.match(r.pages[1], /NW-7731-KESTREL/);
  assert.match(r.pages[2], /Ελληνικά, Кириллица, 日本語のテキスト, and math: ∑ x² ≥ 0\./);
  // maxPages / firstPage read a window and say so.
  const w = await pdfText(invoice, { firstPage: 2, maxPages: 1 });
  assert.equal(w.pages.length, 1); assert.match(w.pages[0], /^Terms and conditions/);
  assert.ok(w.info.truncated); assert.ok(w.warnings.some((x) => /Read page 2 of 3/.test(x)));
});

test('text operators: Tj, TJ kerning and word gaps, Td/TD/Tm/T*/TL, \' and " rebuild lines in order', async () => {
  const c = `BT /F1 12 Tf 14 TL 72 720 Td (Hello) Tj ( world) Tj
    [(Ke) 80 (rning) -600 (gap)] TJ
    T* (Second line) Tj
    (Third via quote) '
    2 1 (Fourth via dquote) "
    0 -40 TD (After TD) Tj
    1 0 0 1 300 400 Tm (Moved by Tm) Tj ET`;
  const t = await one(pagesPdf([c]));
  assert.deepEqual(t.split('\n').filter(Boolean), ['Hello worldKerning gap', 'Second line', 'Third via quote', 'Fourth via dquote', 'After TD', 'Moved by Tm']);
});

test('equation superscripts and subscripts stay on the same baseline line', async () => {
  // E = mc at y=700 (12pt), followed by raised 2 at y=706 (7pt) and x_1 with lowered 1 at y=696 (7pt).
  const c = `BT /F1 12 Tf 1 0 0 1 72 700 Tm (E = mc) Tj /F1 7 Tf 1 0 0 1 112 706 Tm (2) Tj
    /F1 12 Tf 1 0 0 1 72 660 Tm (x) Tj /F1 7 Tf 1 0 0 1 79 656 Tm (1) Tj ET`;
  assert.deepEqual((await one(pagesPdf([c]))).split('\n').filter(Boolean), ['E = mc²', 'x₁']);
});

test('cross-reference stream with PNG predictor, object stream, Flate content', async () => {
  const pdf = pagesPdf([stream('', 'BT /F1 12 Tf 72 700 Td (Packed in an object stream) Tj ET', { flate: true })], { xrefStream: true, objStm: [2, 3, 10] });
  assert.equal(await one(pdf), 'Packed in an object stream');
});

test('incremental update: the last revision of a page wins', async () => {
  const v1 = pagesPdf(['BT /F1 12 Tf 72 700 Td (First draft) Tj ET']);
  const v2 = makePdf({ 11: stream('', 'BT /F1 12 Tf 72 700 Td (Final text) Tj ET') }, { prev: { bytes: v1, startxref: v1.startxref, size: v1.size } });
  assert.equal(await one(v2), 'Final text');
});

test('wrong offsets in the table: objects found by scanning, with a warning', async () => {
  const r = await pdfText(pagesPdf(['BT /F1 12 Tf 72 700 Td (Still readable) Tj ET'], { badOffsets: true }));
  assert.equal(r.pages[0], 'Still readable');
  assert.ok(r.info.repaired);
  assert.ok(r.warnings.some((w) => /cross-reference table is damaged/.test(w)));
});

test('Type0 Identity-H font through a ToUnicode CMap (bfchar and bfrange)', async () => {
  const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def
1 begincodespacerange <0000> <FFFF> endcodespacerange
2 beginbfchar <0001> <0048> <0002> <00E9> endbfchar
1 beginbfrange <0010> <0012> <03B1> endbfrange
endcmap CMapName currentdict /CMap defineresource pop end end`;
  const font = '<< /Type /Font /Subtype /Type0 /BaseFont /X /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 5 0 R >>';
  const pdf = pagesPdf(['BT /F1 12 Tf 72 700 Td <000100020010001100120002> Tj ET'], {
    font, extra: { 4: '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /X /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 500 >>', 5: stream('', cmap) },
  });
  assert.equal(await one(pdf), 'Héαβγé');
  const m = parseCMap(new TextEncoder().encode(cmap));
  assert.ok(m);
});

test('simple font /Differences glyph names and the StandardEncoding quote', async () => {
  const font = '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [65 /eacute /germandbls 200 /Euro] >> >>';
  assert.equal(await one(pagesPdf(['BT /F1 12 Tf 72 700 Td (AB \\310 x) Tj ET'], { font })), 'éß € x');
});

test('form XObject text is read where it is drawn', async () => {
  const form = stream('/Type /XObject /Subtype /Form /BBox [0 0 300 100] /Resources << /Font << /F1 3 0 R >> >>', 'BT /F1 12 Tf 10 50 Td (Inside the form) Tj ET');
  const pdf = pagesPdf(['BT /F1 12 Tf 72 700 Td (Before) Tj ET q 1 0 0 1 72 500 cm /Fm1 Do Q BT /F1 12 Tf 72 300 Td (After) Tj ET'], { resources: '/XObject << /Fm1 4 0 R >>', extra: { 4: form } });
  assert.deepEqual((await one(pdf)).split('\n').filter(Boolean), ['Before', 'Inside the form', 'After']);
});

test('a scanned page: no text layer, and the warning says to screenshot', async () => {
  const img = stream('/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8', Buffer.from([0, 255, 255, 0]));
  const r = await pdfText(pagesPdf(['q 612 0 0 792 0 0 cm /Im1 Do Q'], { resources: '/XObject << /Im1 4 0 R >>', extra: { 4: img } }));
  assert.equal(r.pages[0], '');
  assert.deepEqual(r.info.imagePages, [1]);
  assert.ok(r.warnings.some((w) => /No text layer/.test(w) && /screenshot/i.test(w)));
});

// A tiny JPEG's bytes are not checked here: the reader passes a DCT stream through as it is stored.
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
test('scans: the largest picture on each page comes out as a JPEG or as grey/RGB samples', async () => {
  const big = stream('/Type /XObject /Subtype /Image /Width 1700 /Height 2200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', JPEG);
  const logo = stream('/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8', Buffer.from([0, 255, 255, 0]));
  const grey = stream('/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode', zlib.deflateSync(Buffer.from([10, 20, 30, 40])));
  const jpx = stream('/Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /JPXDecode', Buffer.from([0]));
  const bytes = pagesPdf([
    'q 20 0 0 20 0 0 cm /Logo Do Q q 612 0 0 792 0 0 cm /Scan Do Q',
    'q 612 0 0 792 0 0 cm /Grey Do Q',
    'q 612 0 0 792 0 0 cm /Jpx Do Q',
    'BT /F1 12 Tf 72 700 Td (Just text) Tj ET',
  ], { resources: '/XObject << /Scan 4 0 R /Logo 5 0 R /Grey 6 0 R /Jpx 7 0 R >>', extra: { 4: big, 5: logo, 6: grey, 7: jpx } });
  const [p1, p2, p3, p4] = await pdfScans(bytes, { pages: [1, 2, 3, 4, 9] });
  assert.deepEqual({ page: p1.page, width: p1.width, height: p1.height, jpeg: [...p1.jpeg] }, { page: 1, width: 1700, height: 2200, jpeg: [...JPEG] });
  assert.deepEqual({ samples: [...p2.samples], comps: p2.comps }, { samples: [10, 20, 30, 40], comps: 1 });
  const cmyk = stream('/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace [/ICCBased 5 0 R] /BitsPerComponent 8', Buffer.from([0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 255, 0, 255, 255, 0]));
  const [ink] = await pdfScans(pagesPdf(['q 612 0 0 792 0 0 cm /Ink Do Q'], { resources: '/XObject << /Ink 4 0 R >>', extra: { 4: cmyk, 5: stream('/N 4', 'x') } }), { pages: [1] });
  assert.deepEqual({ samples: [...ink.samples], comps: ink.comps }, { samples: [255, 255, 255, 0, 255, 255, 0, 0, 0, 255, 0, 0], comps: 3 });
  assert.match(p3.error, /JPXDecode/);
  assert.equal(p4.error, 'no picture on this page');
});

test('encryption: RC4 with the empty password is decrypted; a real password is a clear error', async () => {
  const id = Buffer.from('0123456789abcdef0123456789abcdef', 'hex');
  const plain = { 1: '<< /Type /Catalog /Pages 2 0 R >>', 2: '<< /Type /Pages /Kids [10 0 R] /Count 1 >>', 3: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    10: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 11 0 R >>',
    11: stream('', 'BT /F1 12 Tf 72 700 Td (Secret but open) Tj ET'), 12: '<< /Title (Locked title) >>' };
  const e = encryptRc4(plain, id);
  const r = await pdfText(makePdf({ ...e.objs, 20: e.enc }, { info: 12, trailer: `/Encrypt 20 0 R ${e.trailer}` }));
  assert.equal(r.pages[0], 'Secret but open');
  assert.equal(r.info.title, 'Locked title');
  assert.ok(r.info.encrypted);
  // The same file whose /U does not match the empty password.
  const locked = makePdf({ ...e.objs, 20: e.enc.replace(/\/U <[0-9a-f]+>/, `/U <${'ab'.repeat(32)}>`) }, { trailer: `/Encrypt 20 0 R ${e.trailer}` });
  await assert.rejects(pdfText(locked), (err) => err instanceof PdfError && err.code === 'ENCRYPTED' && /password/.test(err.message));
});

test('not a PDF, too large, and a stop', async () => {
  await assert.rejects(pdfText(new TextEncoder().encode('<html>nope</html>')), (e) => e.code === 'NOT_PDF');
  await assert.rejects(pdfText(invoice, { maxBytes: 1000 }), (e) => e.code === 'TOO_LARGE');
  const ac = new AbortController(); ac.abort();
  await assert.rejects(pdfText(invoice, { signal: ac.signal }), (e) => e.name === 'AbortError');
  // A content stream cut short keeps what came before the damage.
  const z = zlib.deflateSync(Buffer.from('BT /F1 12 Tf 72 700 Td (Kept part) Tj ET ' + Array.from({ length: 400 }, (_, i) => `BT 72 600 Td (${(i * 2654435761 % 4294967296).toString(36)}) Tj ET `).join('')));
  const cut = pagesPdf([Buffer.concat([Buffer.from(`<< /Filter /FlateDecode /Length ${z.length - 200} >>\nstream\n`), z.subarray(0, z.length - 200), Buffer.from('\nendstream')])]);
  assert.match((await pdfText(cut)).pages[0], /^Kept part/);
});

test('openPdf reads pages on demand, and a page out of range is a RangeError', async () => {
  const pdf = await openPdf(invoice);
  assert.equal(pdf.pageCount, 3);
  assert.equal((await pdf.page(2)).state, 'text');
  await assert.rejects(pdf.page(3), RangeError);
});

// ── pdftab.js: what the tools return on a PDF tab ──
const { isPdfTab, pdfGetText, pdfView, resetPdfCache, grep } = await import('../../src/formats/pdftab.js');
const { exec, agent, initialView, resetSnapshots } = await import('../../src/tools/tools.js');
function fakeBrowser({ contentType = 'application/pdf', bytes = invoice, status = 200, fileAccess = true } = {}) {
  const calls = { fetch: 0, script: 0 };
  globalThis.chrome = {
    scripting: { executeScript: async () => { calls.script++; if (contentType instanceof Error) throw contentType; return [{ result: contentType }]; } },
    extension: { isAllowedFileSchemeAccess: async () => fileAccess },
  };
  globalThis.fetch = async (url, init) => { calls.fetch++; assert.equal(init.credentials, 'include'); return new Response(status === 200 ? bytes : 'no', { status }); };
  resetPdfCache();
  return calls;
}
const TAB = { id: 5, url: 'https://files.test/doc?id=7', title: 'Northwind Invoice 2041', status: 'complete' };

test('pdftab: a PDF is known by its contentType once per tab and URL; scripts blocked → the URL decides', async () => {
  const calls = fakeBrowser();
  assert.equal(await isPdfTab(TAB), true);
  assert.equal(await isPdfTab(TAB), true);
  assert.equal(calls.script, 1);
  fakeBrowser({ contentType: 'text/html' });
  assert.equal(await isPdfTab(TAB), false);
  fakeBrowser({ contentType: new Error('Cannot access contents of the page') });
  assert.equal(await isPdfTab({ ...TAB, url: 'https://x.test/a/report.PDF#page=2' }), true);
  assert.equal(await isPdfTab({ ...TAB, id: 6 }), false);
  assert.equal(await isPdfTab({ ...TAB, url: 'chrome://settings' }), false);
});

test('pdftab: get_text pages with markers, offsets, queries that name the page, one download per run', async () => {
  const calls = fakeBrowser();
  const full = await pdfGetText(TAB, {});
  assert.match(full, /^Northwind Invoice 2041 — https:\/\/files\.test\/doc\?id=7\nPDF, 3 pages\./);
  assert.match(full, /\[page 1 of 3\]\nNorthwind Traders/);
  assert.match(full, /\[page 3 of 3\]\nAppendix: unicode/);
  assert.doesNotMatch(full, /more chars/);
  const part = await pdfGetText(TAB, { maxChars: 200 });
  const m = /pass offset:(\d+)/.exec(part);
  assert.ok(m, part);
  const next = await pdfGetText(TAB, { maxChars: 200, offset: +m[1] });
  assert.match(next, new RegExp(`\\[chars ${m[1]}–`));
  const q = await pdfGetText(TAB, { query: 'amount due' });
  assert.match(q, /1 matching line for "amount due":\n\(page 2\)\n.*» Payment is due within 30 days\. The total amount due is \$2,578\.50/s);
  assert.match(await pdfGetText(TAB, { query: 'zebra crossing' }), /No lines mention/);
  assert.equal(calls.fetch, 1);
  // Before the viewer has read the file the tab's title is its URL: the file's own title names it.
  assert.match(await pdfView({ ...TAB, title: 'files.test/doc?id=7' }), /^Northwind Invoice 2041 — https:/);
  const view = await pdfView(TAB);
  assert.match(view, /no elements or refs: get_text reads and searches the text; screenshot shows/);
  assert.match(view, /\[page 2 of 3\]/);
  assert.equal(calls.fetch, 1);
});

test('pdftab: accurate errors — local files without access, HTTP failures, password PDFs', async () => {
  fakeBrowser({ fileAccess: false });
  await assert.rejects(pdfGetText({ ...TAB, url: 'file:///Users/me/a.pdf' }, {}), /Allow access to file URLs/);
  fakeBrowser({ status: 403 });
  await assert.rejects(pdfGetText(TAB, {}), /HTTP 403.*screenshot/);
  fakeBrowser({ bytes: new TextEncoder().encode('<html>login</html>') });
  await assert.rejects(pdfGetText(TAB, {}), /not a PDF.*screenshot/);
});

test('pdftab grep: lines with context, best first, page named once per page', () => {
  const t = '[page 1 of 2]\nalpha one\nbeta two\n\n[page 2 of 2]\nalpha three\ngamma';
  const g = grep(t, 'alpha', 5000);
  assert.match(g, /^2 matching lines for "alpha":\n\(page 1\)\n» alpha one\n  beta two\n---\n\(page 2\)\n» alpha three\n  gamma$/);
});

test('tools: get_text, read_page and find on a PDF tab answer from the file, not the empty viewer', async () => {
  const calls = fakeBrowser();
  const methods = [];
  globalThis.chrome.tabs = { get: async () => TAB, query: async () => [TAB] };
  const exe = globalThis.chrome.scripting.executeScript;
  globalThis.chrome.scripting.executeScript = async (o) => { if (o.args) { methods.push(o.args[0]); return [{ result: { v: '' } }]; } return exe(o); };
  agent.tabId = 5; agent.trusted = false; agent.overlay = false;
  try {
    resetSnapshots();
    assert.match((await exec('get_text', { query: 'KESTREL' })).text, /\(page 2\)\n» Reference code for this invoice: NW-7731-KESTREL/);
    assert.match((await exec('read_page', {})).text, /\[page 1 of 3\]\nNorthwind Traders/);
    assert.match((await exec('find', { query: 'Punch cards' })).text, /This tab is a PDF: it has no elements or refs to find.*» Punch cards/s);
    assert.match((await initialView({ tabId: 5, vision: false })).text, /^Initial page context \(text of the PDF in this tab\):\nNorthwind Invoice 2041/);
    assert.deepEqual(methods, [], 'no content-script call reaches the viewer');
    assert.equal(calls.fetch, 1);
  } finally { agent.tabId = null; }
});

test('an attached scanned PDF: read_context returns its pages as pictures, and says so', async () => {
  const { setUserFiles } = await import('../../src/tools/tools.js');
  const page = stream('/Type /XObject /Subtype /Image /Width 1700 /Height 2200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', JPEG);
  const scan = pagesPdf(['q 612 0 0 792 0 0 cm /Im1 Do Q', 'q 612 0 0 792 0 0 cm /Im1 Do Q'], { resources: '/XObject << /Im1 4 0 R >>', extra: { 4: page } });
  setUserFiles([{ name: 'lease.pdf', type: 'application/pdf', data: Buffer.from(scan).toString('base64') }]);
  agent.contextFiles = [{ id: 'u1', name: 'lease.pdf', user: true }];
  agent.contextRead = new Set();
  try {
    const r = await exec('read_context', { name: 'lease.pdf' });
    assert.equal(r.images.length, 2);
    assert.equal(r.image, `data:image/jpeg;base64,${JPEG.toString('base64')}`);
    assert.match(r.images[1].text, /^Page 2: scanned image \(1700×2200\)/);
    assert.match(r.text, /Pages 1, 2 come with this result as pictures/);
    assert.doesNotMatch(r.text, /ask the user to paste/);
  } finally { setUserFiles([]); agent.contextFiles = []; agent.contextRead = new Set(); }
});

test('an /ActualText span that is never closed does not hide the rest of the page', async () => {
  const t = await one(pagesPdf(['BT /F1 12 Tf 72 700 Td /Span << /ActualText (Real) >> BDC (Glyf) Tj 0 -20 Td (Second line) Tj ET BT /F1 12 Tf 72 640 Td (Third line) Tj ET']));
  assert.deepEqual(t.split('\n').filter(Boolean), ['Real', 'Second line', 'Third line']);
  const ok = await one(pagesPdf(['BT /F1 12 Tf 72 700 Td /Span << /ActualText (Real) >> BDC (Gl) Tj (yf) Tj EMC 0 -20 Td (Second line) Tj ET']));
  assert.deepEqual(ok.split('\n').filter(Boolean), ['Real', 'Second line']);
});

test('a PDF sent without its length is not read past the limit', async () => {
  fakeBrowser();
  resetPdfCache();
  let sent = 0;
  globalThis.fetch = async () => new Response(new ReadableStream({ pull(c) { sent++; c.enqueue(new Uint8Array(16 << 20)); } }));
  await assert.rejects(pdfGetText({ id: 77, url: 'https://x.test/endless.pdf', status: 'complete' }, {}), /over the \d+ MB/);
  assert.ok(sent < 40, `${sent} chunks`);
});

test('pdftab: a PDF made in the page (blob:) is read through the panel, the tab, or the tab that opened it', async () => {
  const B = { id: 9, url: 'blob:https://app.test/1b2c', title: '', status: 'complete', openerTabId: 3 };
  const b64 = Buffer.from(invoice).toString('base64');
  fakeBrowser();
  globalThis.fetch = async () => new Response(invoice);
  assert.equal(await isPdfTab(B), true);
  assert.match(await pdfGetText(B, {}), /Northwind Traders/);
  // The panel may not read it and the viewer takes no scripts (Firefox): the opener reads it.
  const asked = [];
  const setup = () => {
    fakeBrowser();
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    chrome.scripting.executeScript = async ({ target, args }) => { asked.push(target.tabId); if (target.tabId === 9) throw new Error('Cannot access'); return [{ result: args ? { b64 } : 'text/html' }]; };
    chrome.tabs = { query: async () => [{ id: 9, url: B.url }, { id: 2, url: 'https://app.test/a' }, { id: 3, url: 'https://app.test/b' }, { id: 4, url: 'https://other.test/' }] };
  };
  setup();
  assert.equal(await isPdfTab(B), true, 'known by its bytes');
  assert.match(await pdfGetText(B, {}), /Northwind Traders/);
  assert.equal(asked.includes(4) || asked.includes(2), false);
  // The page took it back (revokeObjectURL).
  setup();
  chrome.scripting.executeScript = async ({ args }) => [{ result: args ? null : 'application/pdf' }];
  await assert.rejects(pdfGetText(B, {}), /no longer offers it\. Take a screenshot/);
});
