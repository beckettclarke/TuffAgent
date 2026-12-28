// Docs pack: reading a document whose export is refused (downloads off for viewers).
// The fallback (mobile view, else the text on screen) is labelled partial and never verifies.
import '../helpers/stub-chrome.mjs';
import { virtualClock } from '../helpers/virtual-clock.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

let url = 'https://docs.google.com/document/d/abc123/edit?tab=t.0';
globalThis.chrome = { tabs: { get: async () => ({ id: 11, url }) } };
const { default: gdocs, viewText } = await import('../../sites/gdocs.js');

const MOBILE = '<html><head><style>.c1{x:y}</style><script>var a = "<p>no</p>";</script></head><body><div class="doc-content"><h1>Plan</h1><p>First step.</p><ul><li>Buy milk</li></ul></div></body></html>';
function harness({ mobile = MOBILE, screen = null } = {}) {
  const calls = [];
  const page = {
    pageState: () => ({ saving: false, title: 'Doc' }),
    pageExport: (fmt, tab) => { calls.push(['export', fmt, tab]); return { err: 'HTTP 403' }; },
    pageExportBytes: () => ({ err: 'HTTP 403' }),
    pageMobileView: (tab) => { calls.push(['mobile', tab]); return mobile ? { body: mobile } : { err: 'HTTP 403' }; },
    pageScreenText: () => screen,
  };
  const api = {
    agent: { trusted: false, lockedTabId: null }, resolveTab: async () => 11,
    page: async (id, fn, args = []) => (page[fn.name] ? page[fn.name](...args) : null),
    cs: async () => '', keys: async () => {}, click: async () => {}, insertText: async () => {}, paste: async () => 'Pasted',
    mdToHtml: (m) => m, exec: async () => ({ text: '' }), ...virtualClock(),
  };
  return { api, calls };
}

test('no export: gdocs_read (the final check) reads the mobile view, marked partial', async () => {
  const h = harness();
  const r = await gdocs.exec('gdocs_read', {}, h.api);
  assert.match(r.text, /^PARTIAL READ: the document's export failed \(HTTP 403\); downloading may be turned off for this file\.\nSource: Docs' mobile view: text, headings, lists and tables\. Not in it: fonts, .*It cannot confirm an edit\.\n\n/);
  assert.match(r.text, /Plan\nFirst step\.\nBuy milk$/);
  assert.doesNotMatch(r.text, /no<\/p>|x:y/);
  assert.equal(r.label, 'Partial read (no export)');
  const t = await gdocs.exec('gdocs_read', { format: 'text' }, h.api);
  assert.match(t.text, /^PARTIAL READ/);
});

test('no export and no mobile view: the text on screen, said to be partial', async () => {
  const h = harness({ mobile: null, screen: { text: 'Line one\nLine two', pages: 2 } });
  const r = await gdocs.exec('gdocs_read', {}, h.api);
  assert.match(r.text, /Source: the text on screen, without formatting; only the pages loaded so far \(2\)/);
  assert.match(r.text, /\n\nLine one\nLine two$/);
  // Nothing at all: the export error, as before.
  await assert.rejects(gdocs.exec('gdocs_read', {}, harness({ mobile: null }).api), /Could not export the document \(HTTP 403\)/);
});

test('no export: verify refuses rather than checking claims against a partial read', async () => {
  const h = harness();
  await assert.rejects(gdocs.exec('gdocs_read', { claims: ['Plan: bold'] }, h.api), /for verification \(HTTP 403\), so no claim was checked\. A partial read .* cannot confirm formatting or edits/);
  assert.ok(!h.calls.some((c) => c[0] === 'mobile'), 'the mobile view was not used for verify');
});

test('no export on another tab: the mobile view of that tab', async () => {
  url = 'https://docs.google.com/document/d/abc123/edit?tab=t.k9';
  const h = harness();
  const r = await gdocs.exec('gdocs_read', { format: 'text' }, h.api);
  assert.deepEqual(h.calls.filter((c) => c[0] === 'mobile'), [['mobile', 't.k9']]);
  assert.match(r.text, /^Reading tab \(t\.k9\)\.\nPARTIAL READ/);
  url = 'https://docs.google.com/document/d/abc123/edit?tab=t.0';
  assert.equal(viewText('<p>a</p><p>b</p>'), 'a\nb');
});
