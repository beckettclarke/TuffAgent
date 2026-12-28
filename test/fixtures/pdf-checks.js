// Checks for pdftext.js / pdftab.js in the browser itself (the Node tests use
// Node's streams and fetch). Open /test/pdf.html and run `await runPdfChecks()`.
import { pdfText } from '../../src/formats/pdftext.js';

window.runPdfChecks = async () => {
  const rows = [];
  const check = async (name, fn) => {
    try { const detail = await fn(); rows.push({ name, pass: true, detail: detail || '' }); }
    catch (e) { rows.push({ name, pass: false, detail: String(e?.message || e) }); }
  };
  const ok = (c, msg) => { if (!c) throw new Error(msg); };
  const bytes = new Uint8Array(await (await fetch('pdf/invoice.pdf')).arrayBuffer());

  await check('pdftext: Chrome-printed PDF reads in the browser', async () => {
    const t0 = performance.now();
    const r = await pdfText(bytes);
    ok(r.info.pages === 3, `pages ${r.info.pages}`);
    ok(/Café crème für Zoë/.test(r.pages[0]), r.pages[0].slice(0, 200));
    ok(/\$2,578\.50/.test(r.pages[1]), r.pages[1].slice(0, 200));
    ok(/日本語のテキスト/.test(r.pages[2]), r.pages[2]);
    return `${Math.round(performance.now() - t0)} ms`;
  });

  await check('pdftab: get_text on a PDF tab fetches the file with credentials and pages it', async () => {
    // Only the extension APIs are stand-ins; fetch is the browser's.
    const seen = [];
    globalThis.chrome = { scripting: { executeScript: async () => [{ result: 'application/pdf' }] }, extension: { isAllowedFileSchemeAccess: async () => true } };
    const real = window.fetch;
    window.fetch = (u, init) => { seen.push(init?.credentials); return real(u, init); };
    try {
      const { pdfGetText, isPdfTab, resetPdfCache } = await import('../../src/formats/pdftab.js');
      resetPdfCache();
      const tab = { id: 1, url: new URL('pdf/invoice.pdf', location.href).href, title: 'invoice.pdf', status: 'complete' };
      ok(await isPdfTab(tab), 'not detected');
      const q = await pdfGetText(tab, { query: 'KESTREL' });
      ok(/\(page 2\)\n» Reference code for this invoice: NW-7731-KESTREL/.test(q), q);
      ok(seen.length === 1 && seen[0] === 'include', JSON.stringify(seen));
    } finally { window.fetch = real; }
  });
  return rows;
};
