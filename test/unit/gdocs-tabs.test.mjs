// Docs pack: document tabs (?tab=t.…) in exports, the export cache and gdocs_read tab.
// Export with "&tab=" is not documented by Google: these check the pack's side only.
import '../helpers/stub-chrome.mjs';
import { virtualClock } from '../helpers/virtual-clock.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

let url = 'https://docs.google.com/document/d/abc123/edit?tab=t.0';
globalThis.chrome = { tabs: { get: async () => ({ id: 9, url }) } };
const { default: gdocs, urlTabOf, tabParam } = await import('../../sites/gdocs.js');

function harness({ exports = {}, tabs = null } = {}) {
  const calls = [];
  const agent = { trusted: false, lockedTabId: null };
  const page = {
    pageState: () => ({ saving: false, title: 'Doc' }),
    pageDocTabs: () => tabs,
    pageExport: (fmt, tab) => {
      calls.push(tab === undefined ? [fmt] : [fmt, tab]);
      const v = exports[tab || ''];
      return typeof v === 'string' ? { body: v } : { err: v || 'HTTP 400' };
    },
  };
  const api = {
    agent, resolveTab: async () => 9,
    page: async (id, fn, args = []) => (page[fn.name] ? page[fn.name](...args) : null),
    cs: async () => '', keys: async () => {}, click: async () => {}, insertText: async () => {}, paste: async () => 'Pasted',
    mdToHtml: (m) => m, exec: async () => ({ text: '' }), ...virtualClock(),
  };
  return { api, calls };
}

test('tab ids from the URL; the first tab exports as before (no tab parameter)', () => {
  assert.equal(urlTabOf('https://docs.google.com/document/d/x/edit?tab=t.0'), 't.0');
  assert.equal(urlTabOf('https://docs.google.com/document/d/x/edit?usp=sharing&tab=t.k2x9#heading=h.1'), 't.k2x9');
  assert.equal(urlTabOf('https://docs.google.com/document/d/x/edit'), '');
  assert.equal(tabParam('t.0'), '');
  assert.equal(tabParam(''), '');
  assert.equal(tabParam('t.k2x9'), 't.k2x9');
});

test('?tab=t.0 reads exactly as today', async () => {
  url = 'https://docs.google.com/document/d/abc123/edit?tab=t.0';
  const h = harness({ exports: { '': 'Whole doc' } });
  const r = await gdocs.exec('gdocs_read', { format: 'text' }, h.api);
  assert.equal(r.text, 'Whole doc');
  assert.deepEqual(h.calls, [['txt']]);
});

test('another open tab is exported alone, and the cache keeps tabs apart', async () => {
  url = 'https://docs.google.com/document/d/abc123/edit?tab=t.two';
  const h = harness({ exports: { 't.two': 'Second tab text', 't.three': 'Third tab text', '': 'Whole' } });
  const r = await gdocs.exec('gdocs_read', { format: 'text' }, h.api);
  assert.equal(r.text, 'Reading tab (t.two).\nSecond tab text');
  url = 'https://docs.google.com/document/d/abc123/edit?tab=t.three';
  const r2 = await gdocs.exec('gdocs_read', { format: 'text' }, h.api);
  assert.match(r2.text, /Third tab text$/, 'not the cached second tab');
  assert.deepEqual(h.calls, [['txt', 't.two'], ['txt', 't.three']]);
});

test('a tab named by title or id; the list is shown; unknown names are refused', async () => {
  url = 'https://docs.google.com/document/d/abc123/edit?tab=t.0';
  const tabs = { current: 't.0', tabs: [{ title: 'Notes', id: 't.0', active: true }, { title: 'Budget plan', id: 't.b7', active: false }, { title: 'Ideas', id: null, active: false }] };
  const h = harness({ exports: { 't.b7': 'Budget text', 't.0': 'Notes only', '': 'Whole' }, tabs });
  const r = await gdocs.exec('gdocs_read', { format: 'text', tab: 'budget plan' }, h.api);
  assert.equal(r.text, 'Document tabs: Notes (t.0), *Budget plan (t.b7), Ideas\nReading tab "Budget plan" (t.b7).\nBudget text');
  const first = await gdocs.exec('gdocs_read', { format: 'text', tab: 't.0' }, h.api);
  assert.match(first.text, /Notes only$/, 'the first tab named explicitly is cut to it');
  await assert.rejects(gdocs.exec('gdocs_read', { format: 'text', tab: 'Nope' }, h.api), /No document tab "Nope"\. Tabs: "Notes" \(t\.0\), "Budget plan" \(t\.b7\), "Ideas"\./);
  await assert.rejects(gdocs.exec('gdocs_read', { format: 'text', tab: 'Ideas' }, h.api), /doesn't show its id/);
  await assert.rejects(gdocs.exec('gdocs_read', { format: 'text', tab: 'Budget' }, harness().api), /the page did not list the tabs/);
  // Not named: the open tab, with the list marked.
  const open = await gdocs.exec('gdocs_read', { format: 'text' }, h.api);
  assert.match(open.text, /^Document tabs: \*Notes \(t\.0\), Budget plan \(t\.b7\), Ideas\nWhole$/);
});

test('a tab export that fails falls back to the whole document, said plainly; verify never does', async () => {
  url = 'https://docs.google.com/document/d/abc123/edit?tab=t.x';
  const h = harness({ exports: { '': 'Whole doc text' } });
  const r = await gdocs.exec('gdocs_read', { format: 'text' }, h.api);
  assert.equal(r.text, 'Note: tab t.x could not be exported alone, so this is the whole document (every tab).\nWhole doc text');
  const v = harness({ exports: { '': '<html><body><p>Hi</p></body></html>' } });
  await assert.rejects(gdocs.exec('gdocs_read', { claims: ['Hi: bold'] }, v.api), /Could not export the document tab for verification/);
  assert.ok(v.calls.every((c) => c[1] === 't.x'), 'verify only tried the tab');
});
