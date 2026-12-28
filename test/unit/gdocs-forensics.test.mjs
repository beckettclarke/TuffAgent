// Docs pack fixes from the six "Create and edit a Google Doc" run exports (2026-11-26 to
// 11-30). The parts that need a DOMParser (where the find bar's matches are, gdocs_read)
// are in test/gdocs-forensics.html; this file covers what runs without one.
// Run with: node --test test/gdocs-forensics.test.mjs (test/unit.mjs runs it too).
import '../helpers/stub-chrome.mjs';
import { virtualClock } from '../helpers/virtual-clock.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.chrome = { tabs: { get: async () => ({ id: 101, url: 'https://docs.google.com/document/d/abc123/edit' }) } };
const { default: gdocs, sizeImages, MATCH_KINDS } = await import('../../sites/gdocs.js');

// The pack's api with page functions stubbed by name, and a find bar that is a counter.
function harness({ total = 1, start = 1, stuck = false, findOpensOn = 1, handlers = {} } = {}) {
  let focus = 'doc', cur = 0, finds = 0;
  const keys = [], texts = [], pastes = [];
  const page = {
    pageMenuOpen: () => false,
    pageFocusDoc: () => { focus = 'doc'; return true; },
    pageFocus: () => focus,
    pageFindCount: () => ({ cur, total }),
    pageState: () => ({ saving: false, title: 'Doc' }),
    pageToast: () => '',
    ...handlers,
  };
  const api = {
    agent: { trusted: false, lockedTabId: null },
    resolveTab: async () => 101,
    page: async (id, fn, args = []) => (page[fn.name] ? page[fn.name](...args) : null),
    cs: async () => '',
    keys: async (id, k) => {
      keys.push(k);
      if (/\+f$/.test(k)) { if (++finds >= findOpensOn) focus = 'field'; }
      else if (k.includes('Backspace') && focus === 'field') cur = 0;
      else if (k === 'Escape') focus = 'doc';
      else if (k.startsWith('Enter') && focus === 'field' && !stuck) cur = ((cur - 1 + +(k.split('*')[1] || 1)) % total) + 1;
    },
    click: async () => {},
    mouseEv: async () => {},
    insertText: async (id, t) => { texts.push(t); if (focus === 'field') cur = total ? start : 0; },
    paste: async (id, p) => { pastes.push(p); return 'Pasted'; },
    mdToHtml: (m) => m,
    exec: async () => ({ text: '' }),
    ...virtualClock(),
  };
  return { api, keys, texts, pastes };
}
const err = (p) => p.then((r) => assert.fail(`expected an error, got: ${r.text}`), (e) => e.message);

test('find bar: a match the bar will not step to is an error, and nothing is edited there', async () => {
  // 1.7.0 log, 2026-11-26: occurrence 3 came back "match 1 of 3" and the bookmark command ran anyway.
  const h = harness({ total: 3, stuck: true });
  const m = await err(gdocs.exec('gdocs_write', { replace: 'Section Two', occurrence: 3, text: 'Part Two' }, h.api));
  assert.match(m, /stayed on match 1 of 3 for "Section Two" instead of 3/);
  assert.match(m, /Nothing was changed in the document/);
  assert.deepEqual(h.texts, ['Section Two'], 'only the search text was typed, into the find bar');
  assert.equal(h.pastes.length, 0);
  // The bar does step: the edit goes ahead on the match asked for.
  const ok = harness({ total: 3, start: 2 });
  const r = await gdocs.exec('gdocs_write', { replace: 'Section Two', occurrence: 3, text: 'Part Two' }, ok.api);
  assert.match(r.text, /match 3 of 3/);
  assert.deepEqual(ok.texts, ['Section Two', 'Part Two']);
});

test('find bar: a shortcut swallowed by a closing dialog is pressed once more', async () => {
  // 1.8.1 log, 2026-11-30 16:30: gdocs_select right after Share › Done failed with "The find bar did not open".
  const h = harness({ findOpensOn: 2 });
  const r = await gdocs.exec('gdocs_select', { text: 'Energy equivalence:', cursor: 'end' }, h.api);
  assert.match(r.text, /Cursor after “Energy equivalence:” \(match 1 of 1\)/);
  assert.equal(h.keys.filter((k) => /\+f$/.test(k)).length, 2);
  // Still shut after the second press: the old error, and the document untouched.
  const never = harness({ findOpensOn: 99 });
  const m = await err(gdocs.exec('gdocs_select', { text: 'x' }, never.api));
  assert.match(m, /The find bar did not open/);
  assert.match(m, /Nothing was changed in the document/);
  assert.equal(never.keys.filter((k) => /\+f$/.test(k)).length, 2, 'two presses, not a loop');
});

test('targeting: without a DOM there is no map, so several matches behave as before and in is refused', async () => {
  // Node has no DOMParser: the same path as an export that could not be fetched.
  assert.equal(typeof DOMParser, 'undefined');
  const h = harness({ total: 3 });
  const r = await gdocs.exec('gdocs_select', { text: 'Section Two' }, h.api);
  assert.match(r.text, /\(match 1 of 3\)/);
  const m = await err(gdocs.exec('gdocs_select', { text: 'Section Two', in: 'heading' }, harness({ total: 3 }).api));
  assert.match(m, /Could not work out where "Section Two" matches.*Use occurrence instead of in/);
  assert.match(m, /Nothing was changed in the document/);
  const bad = await err(gdocs.exec('gdocs_select', { text: 'Section Two', in: 'footer' }, harness().api));
  assert.match(bad, /^in: heading, body, list, table, contents/);
});

test('schema: in is offered where a text match is the target, with the kinds matchPlaces reports', () => {
  const props = (name) => gdocs.tools.find((t) => t.function.name === name).function.parameters.properties;
  for (const name of ['gdocs_select', 'gdocs_format', 'gdocs_write', 'gdocs_comment']) assert.deepEqual(props(name).in?.enum, MATCH_KINDS, name);
  assert.deepEqual(props('gdocs_format').edits.items.properties.in?.enum, MATCH_KINDS);
  assert.equal(props('gdocs_format').edits.items.additionalProperties, false, 'the item schema still names every key');
  // The prompt says what the refusal is and how a heading is named.
  assert.match(gdocs.prompt, /more than once needs occurrence \(1-based from the top\) or in \(the kind of paragraph, e\.g\. "heading"\)/);
  assert.match(gdocs.prompt, /Bookmark: gdocs_select the heading's text with in:"heading" and cursor end/);
  assert.match(gdocs.prompt, /Horizontal line: <hr> in the gdocs_write HTML/);
});

test('sizeImages: an image whose URL answers with an error is left out; one that only failed to connect is kept', async () => {
  const calls = [];
  const natural = async (src) => {
    calls.push(src);
    if (src.includes('gone')) return { err: 'HTTP 404' };
    if (src.includes('page')) return { err: 'unreadable image' };
    if (src.includes('offline')) return { err: 'Failed to fetch' };
    return { w: 400, h: 200 };
  };
  const r = await sizeImages('<p>A</p><p><img src="https://x/gone.png" width="200" alt="g"></p><p>B<img src="https://x/ok.png" width="100"></p><img src="https://x/page.html"><img src="https://x/offline.png" width="50"><img src="https://x/gone.png">', natural);
  assert.equal(r.html, '<p>A</p><p></p><p>B<img style="width:100px;height:50px" src="https://x/ok.png" width="100"></p><img src="https://x/offline.png" width="50">');
  assert.deepEqual(r.dropped, [{ src: 'https://x/gone.png', err: 'HTTP 404' }, { src: 'https://x/page.html', err: 'unreadable image' }, { src: 'https://x/gone.png', err: 'HTTP 404' }]);
  assert.deepEqual(r.broken, [{ src: 'https://x/offline.png', err: 'Failed to fetch' }]);
  assert.deepEqual(r.wanted, [{ w: 100, h: 50 }, null], 'sizes to check are those of the images that were pasted');
  assert.equal(calls.filter((s) => s.includes('gone')).length, 1, 'one look per URL');
  // An image given both sizes is looked at too (it used to go in unchecked).
  const both = await sizeImages('<img src="https://x/gone.png" style="width:2in;height:1in">', natural);
  assert.equal(both.html, '');
  assert.equal(both.dropped.length, 1);
  // Not a remote image and nothing to work out: no look.
  calls.length = 0;
  await sizeImages('<img src="data:image/png;base64,AAAA" style="width:10px;height:10px">', natural);
  assert.deepEqual(calls, []);
});

test('gdocs_write: the body goes in without the dead image, and the result says what to add', async () => {
  // Logs: a 400 from the image host left a blank image in the document (2026-11-26, still there at
  // the end) or cost 90 s of Replace image › By URL and a generated image (2026-11-30 15:15).
  const h = harness({ handlers: { pageExport: () => ({ err: 'offline' }) } });
  h.api.naturalSize = async (src) => (src.includes('bad') ? { err: 'HTTP 400' } : { w: 300, h: 150 });
  const r = await gdocs.exec('gdocs_write', { html: '<h1>Section Three</h1><p><img src="https://bad.test/a.jpg" width="200" alt="x"></p><p>Figure 1: caption</p>' }, h.api);
  assert.equal(h.pastes.length, 1);
  assert.doesNotMatch(h.pastes[0].html, /<img/);
  assert.match(h.pastes[0].html, /<h1>Section Three<\/h1><p><\/p><p>Figure 1: caption<\/p>/);
  assert.match(r.text, /^Pasted at the cursor: .*1 headings\./);
  assert.match(r.text, /Left out 1 image whose URL did not load \(https:\/\/bad\.test\/a\.jpg → HTTP 400\): nothing was pasted in its place\. Add it with another gdocs_write/);
  assert.doesNotMatch(r.text, /1 images|gdocs_image width/);
  // Only the image: nothing to paste, and the document is not touched.
  const only = harness();
  only.api.naturalSize = async () => ({ err: 'HTTP 400' });
  const m = await err(gdocs.exec('gdocs_write', { html: '<p><img src="https://bad.test/400.jpg" width="200"></p>' }, only.api));
  assert.match(m, /The image URL did not load \(https:\/\/bad\.test\/400\.jpg → HTTP 400\), so nothing was pasted/);
  assert.match(m, /Nothing was changed in the document/);
  assert.equal(only.pastes.length, 0);
});
