// Docs pack gaps from the 1.24.0 and 1.25.0 "Feature Test Document" exports (plan F1):
// page-level reading from the PDF export, going to a page, the scroll area's name, alt text,
// bookmark and other command checks, comment posting, and occurrence messages.
// The parts that need a DOMParser are in test/gdocs-forensics-checks.js.
// Run with: node --test test/gdocs-gaps.test.mjs (test/unit.mjs runs it too).
import '../helpers/stub-chrome.mjs';
import { virtualClock } from '../helpers/virtual-clock.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { pagesPdf } from '../fixtures/pdf/make.mjs';
import { openPdf } from '../../src/formats/pdftext.js';

globalThis.chrome = { tabs: { get: async () => ({ id: 7, url: 'https://docs.google.com/document/d/abc123/edit?tab=t.0#heading=h.x' }) } };
const { default: gdocs, ownParagraphKeys, unwrapDocLinks, pageReport, normWhere, sameItem, commandKind, commandMeasure, mergeCheck, parseClaimString, hexTaken } = await import('../../sites/gdocs.js');
const { parseShareSnapshot, shareFile } = await import('../../sites/gshare.js');
const { readDocModel, suggestionLine } = await import('../../sites/gdocmodel.js');

// Lines of one PDF page, top down.
const page = (...lines) => lines.map((l, i) => `BT /F1 12 Tf 72 ${740 - i * 20} Td (${l}) Tj ET`).join('\n');
const pdfPages = async (pages) => {
  const pdf = await openPdf(pagesPdf(pages.map((p) => page(...p))));
  const out = [];
  for (let i = 0; i < pdf.pageCount; i++) out.push(await pdf.page(i));
  return out;
};
const DOC = [
  ['Feature Test Document', 'Feature Test Document', 'December 10, 2026', 'Section One 2', 'Section Two 2', 'Section Three 2', 'Feature testing keeps a document honest.', 'Footer text 1'],
  ['Feature Test Document', 'Section One', 'Three numbered steps follow.', 'Section Two', 'A table follows.', 'Footer text 2'],
  ['Feature Test Document', 'Section Three', 'The famous relationship.', 'Footer text 3'],
];
const OUTLINE = {
  heads: [{ kind: 'Title', text: 'Feature Test Document', id: 'h.t' }, { kind: 'Subtitle', text: 'December 10, 2026', id: 'h.s' },
    { kind: 'Heading 1', text: 'Section One', id: 'h.1' }, { kind: 'Heading 1', text: 'Section Two', id: 'h.2' }, { kind: 'Heading 1', text: 'Section Three', id: 'h.3' }],
  contents: [{ text: 'Section One', page: 2, id: 'h.1' }, { text: 'Section Two', page: 2, id: 'h.2' }, { text: 'Section Three', page: 2, id: 'h.3' }],
};

test('pages: headings by page, a wrong contents number, header/footer and page numbers', async () => {
  const pages = await pdfPages(DOC);
  const r = pageReport(pages, OUTLINE);
  assert.match(r, /^Pages: 3 \(Docs' PDF export, as printed\)\./);
  assert.match(r, /Header on every page: “Feature Test Document”\./);
  assert.match(r, /Footer on every page: “Footer text”\./);
  assert.match(r, /Page numbers: on every page \(footer\)\./);
  assert.match(r, /Page 1: Title “Feature Test Document” \(first line\), Subtitle “December 10, 2026”, the contents \(3 entries\); \d+ words\. Starts “Feature Test Document”\./);
  assert.match(r, /Page 2: Heading 1 “Section One” \(first line\), Heading 1 “Section Two”;/);
  assert.match(r, /Page 3: Heading 1 “Section Three” \(first line\);/);
  assert.match(r, /Contents page numbers WRONG: “Section Three” says 2, is on 3\. Put the cursor in the contents and click "Update table of contents"\./);
  // Right numbers: said so in one line.
  const ok = pageReport(pages, { ...OUTLINE, contents: OUTLINE.contents.map((c) => (c.id === 'h.3' ? { ...c, page: 3 } : c)) });
  assert.match(ok, /Contents page numbers: all 3 match the pages\./);
});

test('pages: one page\'s text, and a page that is not there', async () => {
  const pages = await pdfPages(DOC);
  const r = pageReport(pages, OUTLINE, { page: 3 });
  assert.match(r, /^Page 3 of 3 \(Docs' PDF export, as printed\)\. Headings: Heading 1 “Section Three”:/);
  assert.match(r, /The famous relationship\./);
  assert.throws(() => pageReport(pages, OUTLINE, { page: 9 }), /has 3 pages; there is no page 9/);
});

test('pages: contents without page numbers repeat the heading line; the heading is the later one', async () => {
  const pages = await pdfPages([['Title', 'Section One', 'Intro.'], ['Section One', 'Body.']]);
  const r = pageReport(pages, { heads: [{ kind: 'Heading 1', text: 'Section One', id: 'h.1' }], contents: [{ text: 'Section One', page: 0, id: 'h.1' }] });
  assert.match(r, /Page 2: Heading 1 “Section One” \(first line\)/);
  assert.match(r, /The contents have no page numbers\./);
});

test('in: the way models name paragraph kinds is understood', () => {
  for (const [v, k] of [['Heading 1', 'heading'], ['h2', 'heading'], ['title', 'heading'], ['TOC', 'contents'], ['table of contents', 'contents'],
    ['paragraph', 'body'], ['normal text', 'body'], ['list item', 'list'], ['bullet', 'list'], ['cell', 'table'], ['footer', 'footer']]) assert.equal(normWhere(v), k, v);
});

test('menu search: an item is its label with or without a shortcut, not a longer item', () => {
  assert.ok(sameItem('Alt text⌘+Option+Y', 'Alt text'));
  assert.ok(sameItem('Insert bookmark', 'insert bookmark'));
  assert.ok(!sameItem('Insert table of contents with page numbers', 'Insert table of contents'));
  assert.ok(!sameItem('Move to previous bookmark', 'Bookmark'));
  assert.equal(commandKind('Insert bookmark'), 'bookmark');
  assert.equal(commandKind('Insert table of contents with page numbers'), 'toc');
  assert.equal(commandKind('Insert table of contents with page numbers', false), 'change');
  assert.equal(commandKind('Horizontal line'), 'hr');
  assert.equal(commandKind('Page setup'), '');
  assert.deepEqual(commandMeasure('bookmark', '<p><a id="id.ab12"></a><a id="cmnt1"></a></p>'), ['id.ab12']);
  assert.equal(commandMeasure('break', '<hr style="page-break-before:always"><hr>'), 1);
  assert.equal(commandMeasure('hr', '<hr style="page-break-before:always"><hr>'), 1);
});

test('merge check: the right range, the whole table, absorbed cell, visual columns, and nothing at all', () => {
  const cell = (span = 1, extra = {}) => ({ paras: ['x'], span, ...extra });
  const before = [[cell(), cell(), cell()], [cell(), cell(), cell()]];
  assert.equal(mergeCheck(before, [[cell(2), cell()], [cell(), cell(), cell()]], 1, 1, 1, 2), '');
  assert.match(mergeCheck(before, [[cell(6)]], 1, 1, 1, 2), /spans 6 cells \(wanted 2\) and the table went from 6 to 1 cells/);
  assert.equal(mergeCheck(before, before, 1, 1, 1, 2), 'the table is unchanged');
  // When all 3 cells in row 2 merge (12→10 style bug), r2c2 is absorbed: report actual row instead of "spans ?".
  const fourByThree = Array.from({ length: 4 }, () => [cell(1, { vcol: 1, colspan: 1, rowspan: 1 }), cell(1, { vcol: 2, colspan: 1, rowspan: 1 }), cell(1, { vcol: 3, colspan: 1, rowspan: 1 })]);
  const mergedRow4 = [...fourByThree.slice(0, 3), [cell(3, { vcol: 1, colspan: 3, rowspan: 1 })]];
  const msg = mergeCheck(fourByThree, mergedRow4, 4, 2, 4, 3);
  assert.doesNotMatch(msg, /spans \?/);
  assert.match(msg, /r4c2 was absorbed into another cell.*row 4 now has 1 cell \(c1 spans 3\).*12 to 10 cells \(merged 3 cells instead of 2\)/);
  // Visual column lookup succeeds even when an earlier column has a rowspan.
  const withRowspanBefore = [
    [cell(2, { vcol: 1, colspan: 1, rowspan: 2 }), cell(1, { vcol: 2, colspan: 1, rowspan: 1 }), cell(1, { vcol: 3, colspan: 1, rowspan: 1 })],
    [cell(1, { vcol: 2, colspan: 1, rowspan: 1 }), cell(1, { vcol: 3, colspan: 1, rowspan: 1 })],
  ];
  const withRowspanAfter = [
    withRowspanBefore[0],
    [cell(2, { vcol: 2, colspan: 2, rowspan: 1 })],
  ];
  assert.equal(mergeCheck(withRowspanBefore, withRowspanAfter, 2, 2, 2, 3), '');
});

// The pack's api with page functions stubbed by name, and a find bar that is a counter.
// clickFocuses: a clicked box takes the keyboard, as on the real page (false: the click missed).
function harness({ total = 1, handlers = {}, cs = {}, clickFocuses = true } = {}) {
  let focus = 'doc', cur = 0;
  const keys = [], texts = [], clicks = [];
  const page = {
    pageMenuOpen: () => false,
    pageFocusDoc: () => { focus = 'doc'; return true; },
    pageFocus: () => focus,
    pageFindCount: () => ({ cur, total }),
    pageState: () => ({ saving: false, title: 'Doc' }),
    pageDialogText: () => '',
    ...handlers,
  };
  const api = {
    agent: { trusted: false, lockedTabId: null },
    resolveTab: async () => 7,
    page: async (id, fn, args = []) => (page[fn.name] ? page[fn.name](...args, { setFocus: (f) => { focus = f; } }) : null),
    cs: async (id, what, arg) => (cs[what] ? cs[what](arg) : ''),
    keys: async (id, k) => {
      keys.push(k);
      if (/\+f$/.test(k) || k === 'Alt+/') focus = 'field';
      else if (k.includes('Backspace') && focus === 'field') cur = 0;
      else if (k === 'Escape') focus = 'doc';
      else if (k.startsWith('Enter') && focus === 'field') cur = ((cur - 1 + +(k.split('*')[1] || 1)) % total) + 1;
    },
    click: async (id, x, y) => { clicks.push([x, y]); if (clickFocuses) focus = 'field'; },
    mouseEv: async () => {},
    insertText: async (id, t) => { texts.push(t); if (focus === 'field') cur = total ? 1 : 0; },
    exec: async () => ({ text: '' }),
    ...virtualClock(),
  };
  return { api, keys, texts, clicks, setFocus: (f) => { focus = f; } };
}
const err = (p) => p.then((r) => assert.fail(`expected an error, got: ${r.text}`), (e) => e.message);

test('select: in with no export says how many matches there are; too high an occurrence names the range', async () => {
  // 1.25.0 round 71–73: "Use occurrence instead of in", then occurrence 3 of 2.
  const m = await err(gdocs.exec('gdocs_select', { text: 'Section Two', in: 'Heading 1' }, harness({ total: 2 }).api));
  assert.match(m, /Could not work out where "Section Two" matches.*Use occurrence instead of in: Docs finds it 2 times, so occurrence 1–2, counted from the top/);
  assert.match(m, /Nothing was changed in the document/);
  const m2 = await err(gdocs.exec('gdocs_select', { text: 'Section Two', occurrence: 3 }, harness({ total: 2 }).api));
  assert.match(m2, /Only 2 matches for "Section Two" \(requested occurrence 3\); occurrence counts from the top, 1–2/);
  // "last" is the last match.
  const r = await gdocs.exec('gdocs_select', { text: 'Section Two', occurrence: 'last' }, harness({ total: 2 }).api);
  assert.match(r.text, /match 2 of 2/);
});

test('select page: the view goes to the page and the cursor stays; past the end is refused', async () => {
  const seen = [];
  const h = harness({ handlers: { pageGoTo: (t) => { seen.push(t); return t === 9 ? { err: 'past', count: 3 } : { y: 1100, max: 2500, n: t === 'top' ? null : t, count: 3 }; } } });
  const r = await gdocs.exec('gdocs_select', { page: 2 }, h.api);
  assert.match(r.text, /Scrolled the document to page 2 of ~3 \(scroll 1100\/2500\); the cursor did not move/);
  assert.equal(h.keys.length, 0, 'no keys: the cursor stays');
  const m = await err(gdocs.exec('gdocs_select', { page: 9 }, h.api));
  assert.match(m, /about 3 pages; there is no page 9/);
  await gdocs.exec('gdocs_select', { page: 'top' }, h.api);
  await gdocs.exec('gdocs_select', { cursor: 'doc_start' }, h.api);
  assert.deepEqual(seen, [2, 9, 'top', 'top'], 'doc_start scrolls to the top too');
});

test('command: a bookmark is checked and its link given; one that never appears is an error', async () => {
  let id = null, exports = 0;
  const h = harness({
    handlers: { pageBookmarkState: () => ({ id, card: !!id }), pageExport: () => { exports++; return { body: '<p>x</p>' }; } },
    cs: { menuFind: () => { id = 'id.e0jneg55h7zx'; return { x: 1, y: 1, desc: '[e9] option "Insert bookmark"', exact: true }; } },
  });
  const r = await gdocs.exec('gdocs_command', { query: 'Bookmark', pick: 'Insert bookmark' }, h.api);
  assert.equal(r.text, 'Inserted bookmark id.e0jneg55h7zx (checked). Link to it: gdocs_format link:"https://docs.google.com/document/d/abc123/edit#bookmark=id.e0jneg55h7zx".');
  // Nothing at all: retried from the keyboard once, then an honest error.
  id = null;
  let active = 0;
  const none = harness({
    handlers: { pageBookmarkState: () => ({ id: null, card: false }), pageExport: () => ({ body: '<p>x</p>' }), pageMenuSearchActive: () => (active++ ? 'Insert bookmark' : 'Bookmark') },
    cs: { menuFind: () => ({ x: 1, y: 1, desc: '[e9] option "Insert bookmark"', exact: true }) },
  });
  const m = await err(gdocs.exec('gdocs_command', { query: 'Bookmark', pick: 'Insert bookmark' }, none.api));
  assert.match(m, /Ran "Insert bookmark" \(the click did nothing; ran it again from the keyboard\), but nothing changed: no bookmark appeared/);
  assert.ok(none.keys.includes('ArrowDown') && none.keys.includes('Enter'), 'the keyboard route made the item active and pressed Enter');
});

test('command: an insert that changed the document says so; other commands say they are unchecked', async () => {
  let body = '<p>a</p>';
  const h = harness({ handlers: { pageExport: () => ({ body }) }, cs: { menuFind: () => { body = '<p>a</p><p>b</p>'; return { x: 1, y: 1, desc: '[e3] option "Insert row below"', exact: true }; } } });
  const r = await gdocs.exec('gdocs_command', { query: 'Insert row below' }, h.api);
  assert.equal(r.text, 'Ran "Insert row below": the document changed (what changed is not checked).');
  const u = harness({ cs: { menuFind: () => ({ x: 1, y: 1, desc: '[e4] option "Word count"', exact: true }) } });
  const r2 = await gdocs.exec('gdocs_command', { query: 'Word count' }, u.api);
  assert.match(r2.text, /^Ran \[e4\] option "Word count" Not checked: the tool does not verify this command's effect/);
});

test('comment: a Post button the click missed is found by name and clicked', async () => {
  // 1.25.0 round 99: "did not post (still open in draft)"; clicking "Post Comment" by name posted it.
  let open = false;
  const h = harness({
    handlers: {
      pageCommentDraft: () => (open ? { open: true, post: { x: 900, y: 2000 }, postDisabled: false, boxText: 'Is 12 right?' } : { open: false }),
    },
    cs: { menuFind: (q) => (q.label === 'Post Comment' ? { x: 900, y: 600, desc: '[e593] button "Post Comment"', exact: true } : null) },
  });
  const click = h.api.click;
  h.api.click = async (id, x, y) => { await click(id, x, y); if (y === 600) open = false; };
  const keys = h.api.keys;
  h.api.keys = async (id, k) => { await keys(id, k); if (/Alt\+m$/.test(k)) { open = true; h.setFocus('field'); } };
  const r = await gdocs.exec('gdocs_comment', { text: 'Alpha', comment: 'Is 12 right?' }, h.api);
  assert.match(r.text, /^Commented on “Alpha”/);
});

test('image alt: typed into the alt text box and checked in the export', async () => {
  let alt = 'A red flower';
  const h = harness({
    handlers: {
      pageAltBox: () => ({ x: 5, y: 5, name: 'Alt text', value: alt }),
      pageExport: () => ({ body: `<p><img alt="${alt}" src="x"></p>` }),
    },
    cs: { menuFind: (q) => (q.label === 'Image options' ? { x: 1, y: 1, exact: true, desc: 'button' } : null) },
  });
  const click = h.api.click;
  h.api.click = async (id, x, y) => { await click(id, x, y); if (x === 5) h.setFocus('field'); };
  const insert = h.api.insertText;
  h.api.insertText = async (id, t) => { await insert(id, t); alt = t; };
  const r = await gdocs.exec('gdocs_image', { alt: 'Rocky cliff at sunset' }, h.api);
  assert.equal(r.text, 'Image: alt text "Rocky cliff at sunset" (checked in the export).');
  // The box never takes the keyboard: no select-all + Backspace in the document (it would delete the image).
  const stuck = harness({ clickFocuses: false, handlers: { pageAltBox: () => ({ x: 5, y: 5, name: 'Alt text' }) }, cs: { menuFind: (q) => (q.label === 'Image options' ? { x: 1, y: 1, exact: true } : null) } });
  const m = await err(gdocs.exec('gdocs_image', { alt: 'x' }, stuck.api));
  assert.match(m, /did not take the keyboard/);
  assert.ok(!stuck.keys.some((k) => /Backspace/.test(k)));
});

test('pages: duplicate contents entries warn about a possible second table of contents', async () => {
  const pages = await pdfPages(DOC);
  const dup = pageReport(pages, { ...OUTLINE, contents: [...OUTLINE.contents, ...OUTLINE.contents] });
  assert.match(dup, /Warning: duplicate table-of-contents entries detected \(6 entries for 3 unique headings/);
});

test('custom color: finds "Add a custom color", "Hex" box, and "Save" confirm button', async () => {
  const clicked = [];
  const h = harness({
    cs: {
      menuFind: (q) => {
        if (q.label === 'Highlight color') return { x: 10, y: 10, exact: true, desc: 'Highlight color' };
        if (q.label === 'Add a custom color') return { x: 20, y: 20, exact: true, desc: 'Add a custom color' };
        if (q.label === 'Hex') return { x: 30, y: 30, exact: true, desc: 'Hex' };
        if (q.label === 'Save') return { x: 40, y: 40, exact: true, desc: 'Save' };
        return null;
      },
    },
  });
  const origClick = h.api.click;
  h.api.click = async (id, x, y) => { clicked.push([x, y]); return origClick(id, x, y); };
  const r = await gdocs.exec('gdocs_format', { highlight: '#e8f0fe' }, h.api);
  assert.match(r.text, /highlight #e8f0fe/);
  assert.deepEqual(clicked, [[10, 10], [20, 20], [30, 30], [40, 40]]);
  assert.ok(h.texts.includes('#e8f0fe'));
});

test('image width + alt: keeps Image options side sheet open and finds offscreen Alt text section', async () => {
  let alt = '';
  let altOpen = false;
  let closedCount = 0;
  let sawOffscreenAlt = false;
  const h = harness({
    handlers: {
      pageAltBox: () => (altOpen ? { x: 50, y: 50, name: 'Description', value: alt } : null),
      pageExport: () => ({ body: `<p><img alt="${alt}" src="x"></p>` }),
    },
    cs: {
      menuFind: (q) => {
        if (q.label === 'Image options') return { x: 1, y: 1, exact: true, desc: 'button' };
        if (q.label === 'Width') return { x: 2, y: 2, exact: true, desc: 'spinbutton value="3"' };
        if (q.label === 'Alt text') {
          if (q.offscreen) sawOffscreenAlt = true;
          return q.offscreen ? { x: 3, y: 3, exact: true, desc: 'Alt text' } : null;
        }
        if (q.label === 'Close side sheet') return { x: 4, y: 4, exact: true, desc: 'Close side sheet' };
        return null;
      },
    },
  });
  const origClick = h.api.click;
  h.api.click = async (id, x, y) => {
    await origClick(id, x, y);
    if (x === 3) altOpen = true;
    if (x === 4) closedCount++;
    if (x === 50) h.setFocus('field');
  };
  const origInsert = h.api.insertText;
  h.api.insertText = async (id, t) => { await origInsert(id, t); if (altOpen) alt = t; };
  const r = await gdocs.exec('gdocs_image', { width: 3, alt: 'Mountain landscape sample image' }, h.api);
  assert.ok(sawOffscreenAlt, 'looked for Alt text with offscreen:true');
  assert.equal(closedCount, 1, 'closed side sheet once after alt, not between width and alt');
  assert.match(r.text, /width 3in.*alt text "Mountain landscape sample image" \(checked in the export\)/);
});

test('export cache: consecutive reads reuse export; edits and editSeq bumps invalidate immediately', async () => {
  let exports = 0;
  let textBody = 'Version 1';
  const h = harness({
    handlers: {
      pageExport: () => { exports++; return { body: textBody }; },
    },
  });
  const r1 = await gdocs.exec('gdocs_read', { format: 'text' }, h.api);
  const r2 = await gdocs.exec('gdocs_read', { format: 'text' }, h.api);
  assert.equal(r1.text, 'Version 1');
  assert.equal(r2.text, 'Version 1');
  assert.equal(exports, 1, 'second read without edits reused cached export');
  // A gdocs edit invalidates the cache.
  textBody = 'Version 2';
  await gdocs.exec('gdocs_write', { text: ' extra' }, h.api);
  const r3 = await gdocs.exec('gdocs_read', { format: 'text' }, h.api);
  assert.equal(r3.text, 'Version 2');
  assert.equal(exports, 2, 'read after gdocs edit exported fresh');
  // A core tool editSeq bump also invalidates the cache.
  textBody = 'Version 3';
  h.api.agent.editSeq = (h.api.agent.editSeq || 0) + 1;
  const r4 = await gdocs.exec('gdocs_read', { format: 'text' }, h.api);
  assert.equal(r4.text, 'Version 3');
  assert.equal(exports, 3, 'read after editSeq bump exported fresh');
});

test('export cache: a document Docs has not saved since is not exported again; one it has is', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  let exports = 0, saves = 4;
  const h = harness({ handlers: { pageExport: () => { exports++; return { body: `v${exports}` }; }, pageState: () => ({ saving: false, title: 'Doc', saves }) } });
  const read = async () => (await gdocs.exec('gdocs_read', { format: 'text' }, h.api)).text;
  assert.equal(await read(), 'v1');
  t.mock.timers.tick(100_000);
  assert.equal(await read(), 'v1', 'well past 30 s, and nothing was saved');
  // The user typed something: a save began.
  saves++;
  assert.equal(await read(), 'v2');
  // Someone else's edits never show as a save here, so an export is not kept for long.
  t.mock.timers.tick(200_000);
  assert.equal(await read(), 'v3');
  // Without the count (no title bar to read it from), 30 s as before.
  saves = null;
  t.mock.timers.tick(200_000);
  assert.equal(await read(), 'v4');
  t.mock.timers.tick(31_000);
  assert.equal(await read(), 'v5');
});

test('comment: a reply to its own draft that never posted posts it first; a draft it did not type is left alone', async () => {
  // Five of the 14 failed comment calls in the logs: "That comment is still an unposted draft".
  let open = false, posted = '', box = '', replied = false, stuck = true;
  const h = harness({
    handlers: {
      pageCommentDraft: () => (open ? { open: true, post: { x: 900, y: 300 }, postDisabled: false, boxText: box } : { open: false }),
      pageCard: () => (open ? { err: 'That comment is still an unposted draft — post it before replying or resolving.' }
        : posted ? { head: { x: 1, y: 1 }, box: { x: 2, y: 2 }, boxText: '', send: { x: 3, y: 3 }, text: posted + (replied ? ' Good idea' : '') } : { err: 'No comment card on screen contains "x". Cards: none' }),
      pageExport: () => ({ err: 'HTTP 500' }),
    },
  });
  const click = h.api.click;
  h.api.click = async (id, x, y) => { await click(id, x, y); if (x === 900 && !stuck) { open = false; posted = box; } if (x === 3) replied = true; };
  const keys = h.api.keys;
  h.api.keys = async (id, k) => { await keys(id, k); if (/Alt\+m$/.test(k)) { open = true; box = ''; h.setFocus('field'); } };
  const insert = h.api.insertText;
  h.api.insertText = async (id, t) => { await insert(id, t); if (open) box += t; };
  assert.match(await err(gdocs.exec('gdocs_comment', { text: 'Alpha', comment: 'Add a Units column? Ask @x@y.com today' }, h.api)), /did not post/);
  box = box.replace('@x@y.com', 'Xavier Y');
  stuck = false;
  const r = await gdocs.exec('gdocs_comment', { thread: 'Units column', reply: 'Good idea' }, h.api);
  assert.match(r.text, /^Posted the comment draft that was still open\. Replied "Good idea"\./);
  // The user is writing one: it stays a draft.
  open = true; box = 'My own half-written note'; posted = '';
  assert.match(await err(gdocs.exec('gdocs_comment', { thread: 'own half', resolve: true }, h.api)), /still an unposted draft/);
  assert.equal(open, true);
});

test('comment: reports unmatched @mentions as plain text instead of silently omitting them', async () => {
  let open = false;
  const h = harness({
    handlers: {
      pageCommentDraft: () => (open ? { open: true, post: { x: 10, y: 10 }, postDisabled: false, boxText: 'hi' } : { open: false }),
      pageMentionOption: () => null,
    },
  });
  const click = h.api.click;
  h.api.click = async (id, x, y) => { await click(id, x, y); open = false; };
  const keys = h.api.keys;
  h.api.keys = async (id, k) => { await keys(id, k); if (/Alt\+m$/.test(k)) { open = true; h.setFocus('field'); } };
  const r = await gdocs.exec('gdocs_comment', { text: 'Alpha', comment: 'Please check @nobody@example.com' }, h.api);
  assert.match(r.text, /@nobody@example\.com stayed plain text \(no matching contact in people list\)/);
});

test('comment: mentioning someone without access posts the comment and does not share the file', async () => {
  let open = false, asked = false, picked = '';
  const h = harness({
    handlers: {
      pageCommentDraft: () => (open ? { open: true, post: { x: 10, y: 10 }, postDisabled: false, boxText: 'hi' } : { open: false }),
      pageMentionOption: () => null,
    },
  });
  const click = h.api.click;
  h.api.click = async (id, x, y) => { await click(id, x, y); if (x === 10) asked = true; };
  const keys = h.api.keys;
  h.api.keys = async (id, k) => { await keys(id, k); if (/Alt\+m$/.test(k)) { open = true; h.setFocus('field'); } };
  h.api.exec = async (name, a) => {
    if (name === 'read_page') return { text: asked ? `[f3e1] heading "Someone needs access"\n[f3e2] radio "Share with this person" checked\n[f3e5] radio "Comment without updating access"${picked ? ' checked' : ''}\n[f3e9] button "Comment"${picked ? '' : ' disabled'}` : '' };
    if (name === 'click' && a.ref === 'f3e5') picked = a.ref;
    else if (name === 'click' && a.ref === 'f3e9' && picked) { asked = false; open = false; }
    else if (name === 'click') assert.fail(`clicked ${a.ref}`);
    return { text: '' };
  };
  const r = await gdocs.exec('gdocs_comment', { text: 'Alpha', comment: 'Please check @sam@example.com' }, h.api);
  assert.equal(open, false, 'the comment posted');
  assert.match(r.text, /was not given access/);
});

test('custom color: OK only once the dialog has taken what was typed', async () => {
  // Inserted text makes no key press: the dialog kept white, and OK set that (1.39.0bc, Sheets).
  const taken = async (after) => {
    let presses = 0;
    const h = harness({ handlers: { pageRgb: () => (presses >= after ? [217, 226, 243] : [255, 255, 255]) } });
    h.api.keys = async () => { presses++; };
    return hexTaken(h.api, 7, '#d9e2f3');
  };
  assert.equal(await taken(1), true);
  assert.equal(await taken(2), true);
  assert.equal(await taken(3), false);
  assert.equal(await hexTaken(harness().api, 7, '#d9e2f3'), true, 'a dialog without R, G and B can say nothing');
});

test('custom color: falls back to pageToolbarButton and pageHexBox (maxLength 6 strips #)', async () => {
  const clicked = [];
  const h = harness({
    handlers: {
      pageToolbarButton: (label) => (label === 'Text color' ? { x: 11, y: 11 } : null),
      pageCustomColorBtn: () => ({ x: 22, y: 22, desc: 'Add a custom color' }),
      pageHexBox: () => ({ x: 33, y: 33, maxLength: 6, value: '000000' }),
    },
    cs: {
      menuFind: (q) => (q.label === 'OK' ? { x: 44, y: 44, exact: true, desc: 'OK' } : null),
    },
  });
  const origClick = h.api.click;
  h.api.click = async (id, x, y) => { clicked.push([x, y]); return origClick(id, x, y); };
  const r = await gdocs.exec('gdocs_format', { color: '#1155cc' }, h.api);
  assert.match(r.text, /color #1155cc/);
  assert.deepEqual(clicked, [[11, 11], [22, 22], [33, 33], [44, 44]]);
  assert.ok(h.texts.includes('1155cc'), 'omitted # for maxLength=6 hex input');
});

test('export: retries transient "Load failed" network errors before failing', async () => {
  let tries = 0;
  const h = harness({
    handlers: {
      pageExport: () => (++tries === 1 ? { err: 'Load failed' } : { body: 'Recovered body' }),
    },
  });
  const r = await gdocs.exec('gdocs_read', { format: 'text' }, h.api);
  assert.equal(r.text, 'Recovered body');
  assert.equal(tries, 2);
});

test('multi-edit format: failure lists remaining unapplied edits', async () => {
  const h = harness({
    handlers: {
      pageToolbarButton: () => null,
    },
  });
  const m = await err(gdocs.exec('gdocs_format', {
    edits: [
      { text: 'first', bold: true },
      { text: 'second', color: '#1155cc' },
      { text: 'third', italic: true },
    ],
  }, h.api));
  assert.match(m, /stopped at edit 2 of 3.*"second".*appliedCount=1.*Unapplied after this: 3\. "third"/);
});

test('image wrap: retries opening after toolbar shift, re-locates Wrap text options on confirm, and reports already-done edits on failure', async () => {
  let btnPos = { x: 10, y: 10 };
  let open = false;
  let wrapped = false;
  let wrapClicks = 0;
  const h = harness({
    cs: {
      menuFind: (q) => {
        if (q.label === 'Image options') return { x: 1, y: 1, exact: true, desc: 'button' };
        if (q.label === 'Wrap text options') return { ...btnPos, exact: true, expanded: open ? 'true' : 'false', desc: 'button' };
        if (q.label === 'Wrap text' && open) return { x: 25, y: 25, exact: true, checked: wrapped, desc: 'menuitemradio' };
        return null;
      },
    },
  });
  const origClick = h.api.click;
  h.api.click = async (id, x, y) => {
    await origClick(id, x, y);
    if (x === 10 && y === 10) {
      // First click misses because the floating toolbar shifted to (12, 12).
      btnPos = { x: 12, y: 12 };
    } else if (x === 12 && y === 12) {
      open = true;
      wrapClicks++;
    } else if (x === 25 && y === 25) {
      wrapped = true;
      open = false;
      // Switching to Wrap text shifts the floating toolbar again.
      btnPos = { x: 30, y: 30 };
    } else if (x === 30 && y === 30) {
      open = true;
      wrapClicks++;
    }
  };
  const r = await gdocs.exec('gdocs_image', { wrap: 'wrap' }, h.api);
  assert.equal(r.text, 'Image: wrap "Wrap text" (checked).');
  assert.equal(wrapClicks, 2, 're-located Wrap text options on retry and on confirmation');

  // If width succeeded and wrap fails, the error reports Already done so the model doesn't redo width.
  const partial = harness({
    cs: {
      menuFind: (q) => {
        if (q.label === 'Image options') return { x: 1, y: 1, exact: true, desc: 'button' };
        if (q.label === 'Width') return { x: 2, y: 2, exact: true, desc: 'spinbutton value="2"' };
        if (q.label === 'Wrap text options') return { x: 10, y: 10, exact: true, expanded: 'false', desc: 'button' };
        return null;
      },
    },
  });
  const m = await err(gdocs.exec('gdocs_image', { width: 2, wrap: 'wrap' }, partial.api));
  assert.match(m, /No "Wrap text" option in the wrap menu\. Already done: width 2in/);
});

test('find bar: visibility:hidden falls back to Edit › Find and replace, and reports reload when wedged', async () => {
  let visible = false;
  let menuPath = null;
  const h = harness({
    total: 1,
    handlers: {
      pageFindBarState: () => ({ focused: true, visible, hiddenBar: !visible, inDialog: visible }),
    },
  });
  h.api.exec = async (n, a) => {
    if (n === 'menu') { menuPath = a.path; visible = true; }
    return { text: '' };
  };
  const r = await gdocs.exec('gdocs_select', { text: 'Section One' }, h.api);
  assert.deepEqual(menuPath, ['Edit', 'Find and replace']);
  assert.match(r.text, /Selected “Section One”/);

  // When both Meta+f and Edit › Find and replace fail while the find bar is hidden, report reload clearly.
  const stuck = harness({
    handlers: {
      pageFindBarState: () => ({ focused: false, visible: false, hiddenBar: true, inDialog: false }),
    },
  });
  stuck.api.exec = async () => { throw new Error('menu unavailable'); };
  const m = await err(gdocs.exec('gdocs_select', { text: 'Section One' }, stuck.api));
  assert.match(m, /visibility: hidden[\s\S]*navigate url:"reload"/);
  assert.doesNotMatch(m, /click into the document text/);
});

test('whole-document select-all guard: refuses gdocs_format without text unless whole_document:true', async () => {
  const h = harness();
  h.api.agent.gdocsSelectAllTab = 7;
  const m = await err(gdocs.exec('gdocs_format', { font: 'Figtree' }, h.api));
  assert.match(m, /Refused whole-document gdocs_format[\s\S]*Nothing was changed/);
  assert.equal(h.keys.length, 0, 'zero keys sent on refusal');

  // Explicit whole_document:true is permitted and clears the guard.
  const ok = await gdocs.exec('gdocs_format', { bold: true, whole_document: true }, h.api);
  assert.match(ok.text, /^Done:/);
  assert.equal(h.api.agent.gdocsSelectAllTab, null);
});

test('gdocs_read format text: falls back to HTML export when txt export fails with Load failed', async () => {
  const h = harness({
    handlers: {
      pageExport: (fmt) => (fmt === 'txt' ? { err: 'Load failed' } : { body: '<html><body><p>Hello world</p><p>Second para</p></body></html>' }),
    },
  });
  h.api.htmlToText = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const r = await gdocs.exec('gdocs_read', { format: 'text' }, h.api);
  assert.match(r.text, /Hello world[\s\S]*Second para/);
});

test('gdocs_write reports font at caret after pasting HTML', async () => {
  const h = harness({
    handlers: {
      pageToolbar: (lbl) => (lbl === 'Font' ? 'Figtree' : null),
    },
  });
  h.api.paste = async () => 'Pasted';
  const r = await gdocs.exec('gdocs_write', { html: '<p>Hello</p>' }, h.api);
  assert.match(r.text, /\(font at caret: Figtree\)/);
});

test('ownParagraphKeys: block HTML at a paragraph edge gets a paragraph of its own', () => {
  const html = '<p style="font-size:12pt"><a href="https://x">Tape</a> - $12.99</p><p>Lines</p>';
  const last = { kind: 'body', first: false, last: true }, first = { kind: 'body', first: true, last: false }, mid = { kind: 'body', first: false, last: false };
  // The logged run: after "24GB memory", the end of its line.
  assert.deepEqual(ownParagraphKeys({ html, after: true, place: last }), ['Enter']);
  assert.deepEqual(ownParagraphKeys({ html: `<html><body><meta charset="utf-8">${html}</body></html>`, after: true, place: last }), ['Enter']);
  assert.deepEqual(ownParagraphKeys({ html: '<h2>Next</h2>', after: false, place: first }), ['Enter', 'ArrowUp']);
  // Mid-paragraph, inline HTML, a list, or no idea where the match is: as before.
  assert.deepEqual(ownParagraphKeys({ html, after: true, place: mid }), []);
  assert.deepEqual(ownParagraphKeys({ html, after: false, place: last }), []);
  assert.deepEqual(ownParagraphKeys({ html: '<b>bold</b> words', after: true, place: last }), []);
  assert.deepEqual(ownParagraphKeys({ html, after: true, place: { ...last, kind: 'list' } }), []);
  assert.deepEqual(ownParagraphKeys({ html, after: true, place: null }), []);
});

test('unwrapDocLinks: the export\'s Google redirects become the real, decoded URLs', () => {
  // As exported in the logged run: "=" in the variant URL shows as %3D inside q.
  const a = '<a class="c0" href="https://www.google.com/url?q=https://nanoleaf.me/en-ca/products/x?variant%3D46048147276010&amp;sa=D&amp;source=editors&amp;ust=1797296090032507&amp;usg=AOvVaw1N">Shapes</a>';
  assert.equal(unwrapDocLinks(a), '<a class="c0" href="https://nanoleaf.me/en-ca/products/x?variant=46048147276010">Shapes</a>');
  assert.equal(unwrapDocLinks('<a href="https://www.google.com/url?q=https://x.com/?a%3D1%26b%3D2&amp;sa=D">x</a>'), '<a href="https://x.com/?a=1&amp;b=2">x</a>');
  // In-doc links and plain links are left alone.
  assert.equal(unwrapDocLinks('<a href="#h.abc">Top</a><a href="https://example.com">e</a>'), '<a href="#h.abc">Top</a><a href="https://example.com">e</a>');
});

test('gdocs_read html: links come back as their real URLs', async () => {
  const body = '<html><body><p><span><a href="https://www.google.com/url?q=https://nanoleaf.me/p?variant%3D1&amp;sa=D&amp;usg=x">Tape</a></span></p></body></html>';
  const h = harness({ handlers: { pageExport: () => ({ body }) } });
  const r = await gdocs.exec('gdocs_read', { format: 'html' }, h.api);
  assert.match(r.text, /href="https:\/\/nanoleaf\.me\/p\?variant=1"/);
  assert.doesNotMatch(r.text, /google\.com\/url/);
});

test('gdocs_rename version_name: opens Name current version dialog, reports rename, and verifies close', async () => {
  let open = false, saved = false, menuPath = null;
  const h = harness({
    handlers: {
      pageNameVersionDialog: () => (open ? { open: true, title: 'Name current version', input: { x: 20, y: 20, value: 'old draft', label: '' }, save: { x: 40, y: 40 }, cancel: { x: 50, y: 40 } } : { open: false }),
    },
  });
  h.api.exec = async (n, a) => { if (n === 'menu') { menuPath = a.path; open = true; } return { text: '' }; };
  const origClick = h.api.click;
  h.api.click = async (id, x, y) => { await origClick(id, x, y); if (x === 40 && y === 40) { saved = true; open = false; } };
  const r = await gdocs.exec('gdocs_rename', { version_name: 'v1 — complete' }, h.api);
  assert.deepEqual(menuPath, ['File', 'Version history', 'Name current version']);
  assert.equal(saved, true);
  assert.match(r.text, /Renamed current version from “old draft” to “v1 — complete”/);
  assert.ok(h.texts.includes('v1 — complete'));
});

test('parseClaimString: parses shorthand formatting, merge, TOC, comment, and suggestion claims', () => {
  assert.deepEqual(parseClaimString('Bold: bold'), { text: 'Bold', bold: true, _raw: 'Bold: bold' });
  assert.deepEqual(parseClaimString('Blue:#1155cc'), { text: 'Blue', color: '#1155cc', _raw: 'Blue:#1155cc' });
  assert.deepEqual(parseClaimString('Feature Test Document: Playfair Display 36'), { text: 'Feature Test Document', font: 'Playfair Display', size: 36, _raw: 'Feature Test Document: Playfair Display 36' });
  assert.deepEqual(parseClaimString('Merged:r4c1-c2'), { merged: 'r4c1-c2', _raw: 'Merged:r4c1-c2' });
  assert.deepEqual(parseClaimString('TOClinks:3'), { toc_links: 3, _raw: 'TOClinks:3' });
  assert.deepEqual(parseClaimString('Suggestions:3'), { suggestions: 3, _raw: 'Suggestions:3' });
  // key=value spellings, as one run wrote them ("font=Figtree" was read as a font named "font=Figtree").
  assert.equal(parseClaimString('Shapes Mounting Tape: font=Figtree').font, 'Figtree');
  assert.deepEqual(parseClaimString('X: font=Playfair Display, size=36'), { text: 'X', font: 'Playfair Display', size: 36, _raw: 'X: font=Playfair Display, size=36' });
  assert.equal(parseClaimString('X: bold=false').bold, false);
  assert.equal(parseClaimString('X: color=#1155cc').color, '#1155cc');
  // A URL keeps its own key=value pairs.
  assert.equal(parseClaimString('X: link=https://x.com/p?size=12&color=red').link, 'https://x.com/p?size=12&color=red');
  const cm = parseClaimString('Comments:2 (1 resolved, 1 open+reply)');
  assert.equal(cm.comments, 1);
  assert.equal(cm.replies, 1);
  assert.equal(cm.note_resolved, true);
});

test('sharing: picks from the dialog once its menu has come, checks the role, and returns the link', async () => {
  let access = 'restricted', role = 'viewer', menu = '', wait = 0;
  const clicks = [];
  const snap = () => {
    if (menu && wait > 0) wait--;
    const entries = menu && !wait ? (menu === 'access' ? [`[f1e30] menuitemradio "check Restricted" checked`, '[f1e31] menuitemradio "Anyone with the link"'] : ['[f1e40] menuitemradio "check Viewer" checked', '[f1e41] menuitemradio "Commenter"', '[f1e42] menuitemradio "Editor"']) : [];
    return ['[f1e1] dialog "Share "Feature Test Document""', ...entries, '[f1e5] button "Owner." expanded=false disabled', '[f1e6] h3 "General access"',
      access === 'anyone' ? '[f1e10] button "Anyone with the link change general access"' : '[f1e10] button "Restricted change general access"',
      ...(access === 'anyone' ? [`[f1e12] button "${role[0].toUpperCase()}${role.slice(1)}. change link permission" expanded=false`] : []),
      '[f1e19] button "Copy link"', '[f1e20] button "Done"'].join('\n');
  };
  const parsed = parseShareSnapshot(snap());
  assert.deepEqual([parsed.open, parsed.access, parsed.accessRef, parsed.doneRef], [true, 'restricted', 'f1e10', 'f1e20']);
  const h = harness({ handlers: { pageShareButton: () => ({ x: 900, y: 20, label: 'Share. Private to only me.' }) } });
  h.api.exec = async (n, a) => {
    if (n === 'read_page') return { text: snap() };
    clicks.push(a.ref || a.target);
    if (a.ref === 'f1e10') { menu = 'access'; wait = 4; } // the menu takes its time
    if (a.ref === 'f1e12') { menu = 'role'; wait = 4; }
    if (a.ref === 'f1e31') { access = 'anyone'; menu = ''; }
    if (a.ref === 'f1e41') { role = 'commenter'; menu = ''; }
    return { text: '' };
  };
  const r = await gdocs.exec('gdocs_share', { access: 'anyone', role: 'commenter' }, h.api);
  assert.match(r.text, /Updated Share settings \(verified in Share dialog\): General access = anyone, role = commenter\. Link: https:\/\/docs\.google\.com\/document\/d\/[\w-]+\/edit\?usp=sharing/);
  assert.deepEqual(clicks, ['f1e10', 'f1e31', 'f1e12', 'f1e41', 'f1e20']);

  // Reading changes nothing, and says the role too.
  assert.match((await gdocs.exec('gdocs_share', {}, h.api)).text, /^Share settings \(verified in Share dialog\): General access = anyone, role = commenter/);
  assert.deepEqual(clicks.slice(5), ['f1e20']);
  assert.match((await shareFile('gslides_share', { access: 'anyone', role: 'commenter' }, h.api, 1)).text, /^Already matched/);

  assert.match(await err(gdocs.exec('gdocs_share', { access: 'restricted', role: 'commenter' }, h.api)), /role only applies when access is "anyone".*Nothing was changed/);
});

test('gdocs_command: atomic Find and replace reports exact replacement count and closes dialog', async () => {
  let open = false, total = 3;
  const h = harness({
    handlers: {
      pageFindReplaceDialog: () => (open ? {
        open: true,
        find: { x: 10, y: 10, value: '' },
        replace: { x: 10, y: 20, value: '' },
        matchCase: { x: 10, y: 30, checked: false },
        replaceAll: { x: 40, y: 40, disabled: total === 0 },
        replaceOne: { x: 30, y: 40, disabled: total === 0 },
        close: { x: 90, y: 10 },
        count: { cur: total ? 1 : 0, total },
      } : { open: false }),
    },
  });
  const origKeys = h.api.keys;
  h.api.keys = async (id, k) => {
    await origKeys(id, k);
    if (/Shift\+h|Control\+h/i.test(k)) open = true;
  };
  const origClick = h.api.click;
  h.api.click = async (id, x, y) => {
    await origClick(id, x, y);
    if (x === 40 && y === 40) total = 0;
    if (x === 90 && y === 10) open = false;
  };
  const r = await gdocs.exec('gdocs_command', { find: 'Sample', replace_with: 'Example' }, h.api);
  assert.match(r.text, /Find and replace: replaced 3 occurrences of “Sample” with “Example” \(dialog closed\)/);
  assert.equal(open, false);

  // The new text is found again by the same search: not a leftover.
  total = 3;
  h.api.click = async (id, x, y) => { await origClick(id, x, y); if (x === 90) open = false; };
  assert.match((await gdocs.exec('gdocs_command', { find: 'sample', replace_with: 'SAMPLE' }, h.api)).text, /replaced 3 occurrences of “sample” with “SAMPLE” \(dialog closed\)\. .*check with gdocs_read/);
  h.api.click = async (id, x, y) => { await origClick(id, x, y); if (x === 40) total = 0; if (x === 90) open = false; };

  // Zero matches closes dialog cleanly without replacing.
  total = 0;
  const r0 = await gdocs.exec('gdocs_command', { find: 'Nonexistent', replace_with: 'X' }, h.api);
  assert.match(r0.text, /0 occurrences of “Nonexistent” found; nothing was replaced \(dialog closed\)/);
  assert.equal(open, false);
});

test('gdocs_command: Merge cells falls back to Format › Table › Merge cells when menu search misses', async () => {
  let menuPath = null;
  const h = harness({
    cs: { menuFind: () => { throw new Error('No visible menu item matched "Merge cells". Open menu has: Table'); } },
  });
  h.api.exec = async (n, a) => { if (n === 'menu') menuPath = a.path; return { text: '' }; };
  const r = await gdocs.exec('gdocs_command', { query: 'Merge cells', pick: 'Merge cells', quiet: true }, h.api);
  assert.deepEqual(menuPath, ['Format', 'Table', 'Merge cells']);
  assert.match(r.text, /Format › Table › Merge cells/);
});

test('the menu search opens by its toolbar button; the shortcut is only for a toolbar without one', async () => {
  // In Tuff, Option+/ typed "/" over the selected cell, and no menu command worked (1.39.0ba).
  let h;
  const item = { menuFind: () => ({ x: 1, y: 1, desc: '[e4] option "Word count"', exact: true }) };
  h = harness({ handlers: { pageMenuSearchButton: () => ({ x: 41, y: 85 }) }, cs: item });
  const click = h.api.click;
  h.api.click = async (id, x, y) => { if (x === 41) h.setFocus('field'); return click(id, x, y); };
  await gdocs.exec('gdocs_command', { query: 'Word count' }, h.api);
  assert.deepEqual(h.clicks[0], [41, 85]);
  assert.ok(!h.keys.includes('Alt+/'));
  h = harness({ cs: item });
  await gdocs.exec('gdocs_command', { query: 'Word count' }, h.api);
  assert.ok(h.keys.includes('Alt+/'));
});

test('schema and prompt: pages, audit, verify, share, dry_run, confirm_paragraph, version_name, alt; the scroll area is named', () => {
  const props = (name) => gdocs.tools.find((t) => t.function.name === name).function.parameters.properties;
  assert.ok(props('gdocs_read').format.enum.includes('pages'));
  assert.ok(props('gdocs_read').format.enum.includes('audit'));
  assert.ok(props('gdocs_read').format.enum.includes('verify'));
  assert.ok(props('gdocs_read').claims);
  assert.ok(props('gdocs_format').dry_run && props('gdocs_format').whole_document && props('gdocs_format').confirm_paragraph);
  assert.ok(props('gdocs_format').edits.items.properties.confirm_paragraph);
  assert.ok(props('gdocs_table').text);
  assert.ok(props('gdocs_command').find && props('gdocs_command').replace_with);
  assert.ok(props('gdocs_share').access && props('gdocs_share').role);
  assert.ok(props('gdocs_rename').version_name);
  assert.ok(props('gdocs_read').page && props('gdocs_select').page && props('gdocs_image').alt);
  assert.match(gdocs.prompt, /gdocs_read format "pages", not screenshots/);
  assert.match(gdocs.prompt, /The "Document pages" scroll area is the document/);
  assert.match(gdocs.prompt, /no top-level Table menu/);
  assert.match(gdocs.prompt, /canvas scroll, coordinate drag, and shift-click are blocked/);
  assert.match(gdocs.prompt, /put @mentions in a comment you intend to keep open/);
});

test('gdocs_mode: verifies toolbar mode against request, retries once, and fails on mismatch', async () => {
  const h = harness({ handlers: { pageState: () => ({ saving: false, mode: 'Editing mode' }) } });
  await assert.rejects(
    () => gdocs.exec('gdocs_mode', { mode: 'suggesting' }, h.api),
    /Tried to switch to suggesting mode, but the toolbar still shows "Editing mode"/,
  );
  // When the second shortcut switches the toolbar mode, it succeeds.
  let checks = 0;
  const h2 = harness({
    handlers: {
      pageState: () => (++checks === 1 ? { saving: false, mode: 'Editing mode' } : { saving: false, mode: 'Suggesting mode' }),
    },
  });
  const ok = await gdocs.exec('gdocs_mode', { mode: 'suggesting' }, h2.api);
  assert.match(ok.text, /Switched to suggesting mode \(toolbar shows "Suggesting mode"\)/);
});

test('gdocs_image: verifies Width box readback against requested width', async () => {
  let widthShown = '4.0';
  const h = harness({
    cs: {
      menuFind: (q) => {
        if (q.label === 'Image options') return { x: 10, y: 10, exact: true, desc: 'button "Image options"' };
        if (q.label === 'Width') return { x: 20, y: 20, exact: true, desc: `spinbutton "Width" value="${widthShown}"` };
        if (q.label === 'Close side sheet') return { x: 30, y: 30, exact: true, desc: 'button "Close side sheet"' };
        return null;
      },
    },
  });
  await assert.rejects(
    () => gdocs.exec('gdocs_image', { width: 2.5 }, h.api),
    /Set image width to 2\.5in, but the Width box still shows "4\.0"/,
  );
  widthShown = '2.5';
  const ok = await gdocs.exec('gdocs_image', { width: 2.5 }, h.api);
  assert.match(ok.text, /width 2\.5in \(box shows 2\.5\)/);
});

test('exportDoc: waits while document is still saving after an edit', async () => {
  let stateChecks = 0, exportedAfterSaved = false;
  const h = harness({
    handlers: {
      pageState: () => {
        stateChecks++;
        return { saving: stateChecks === 1, mode: 'Editing' };
      },
      pageExport: () => {
        exportedAfterSaved = stateChecks >= 2;
        return { body: 'Hello' };
      },
    },
  });
  await gdocs.exec('gdocs_write', { text: 'Hello' }, h.api);
  stateChecks = 0;
  await gdocs.exec('gdocs_read', { format: 'text' }, h.api);
  assert.equal(exportedAfterSaved, true, 'exportDoc waited for saving:true to clear before exporting');
});

test('reads asked for together run one after the other and leave trusted input as it was', async () => {
  let going = 0, most = 0;
  const h = harness({ handlers: { pageExport: async () => { most = Math.max(most, ++going); await new Promise((r) => setTimeout(r, 5)); going--; return { body: 'Words' }; } } });
  await Promise.all([1, 2, 3].map(() => gdocs.exec('gdocs_read', { format: 'text' }, h.api)));
  assert.equal(most, 1);
  assert.equal(h.api.agent.trusted, false);
});

test('gdocs_write with empty text and an occurrence deletes the passage', async () => {
  const h = harness({ total: 2 });
  await gdocs.exec('gdocs_write', { replace: 'Section Two', occurrence: 2, text: '' }, h.api);
  assert.equal(h.keys.at(-1), 'Backspace');
});

test('gdocs_format checked leaves an item alone that is already so', async () => {
  const md = '- [x] Buy milk\n- [ ] Call Ada\n- [x] Twice\n- [ ] Twice\n';
  const press = async (text, checked) => {
    const h = harness({ handlers: { pageExport: (fmt) => (fmt === 'md' ? { body: md } : { err: 'HTTP 403' }) } });
    const r = await gdocs.exec('gdocs_format', { text, checked }, h.api);
    return [h.keys.some((k) => /Alt\+Enter$/.test(k)), r.text];
  };
  assert.equal((await press('Buy milk', true))[0], false);
  assert.equal((await press('Buy milk', false))[0], true);
  assert.equal((await press('Call Ada', true))[0], true);
  assert.match((await press('Twice', true))[1], /unknown/);
});

// The link box as Docs draws it: it slides in, moves again after typing, and closes when a
// click lands outside it, which leaves the keyboard in the document.
function linkHarness({ value = '', slide = 4, missAlways = false } = {}) {
  let open = false, onLink = false, reads = 0, url = value, applied = null, wiped = false;
  const top = () => 300 + Math.max(0, slide - reads) * 60;
  const h = harness({
    handlers: {
      pageLinkDialog: () => {
        if (!open) return { open: false };
        reads++;
        return { open: true, link: { x: 500, y: top() }, linkFocused: onLink, apply: { x: 700, y: top() }, applyDisabled: !url, applyCovered: false };
      },
      pagePressed: () => applied != null,
    },
  });
  let focus = 'doc';
  const set = (f) => { focus = f; h.setFocus(f); };
  const { keys, insertText } = h.api;
  h.api.keys = async (id, k) => {
    await keys(id, k);
    if (/\+k$/.test(k)) { open = true; reads = 0; onLink = !value; set('field'); }
    else if (/\+a Backspace$/.test(k)) { if (focus === 'doc') wiped = true; else if (onLink) url = ''; }
    else if (k === 'Escape') { open = false; set('doc'); }
  };
  h.api.insertText = async (id, t) => { await insertText(id, t); if (open && onLink) { url = t; reads = 0; } };
  h.api.click = async (id, x, y) => {
    if (missAlways || Math.abs(y - top()) > 5) { open = false; onLink = false; set('doc'); return; }
    if (x === 500) { onLink = true; set('field'); }
    if (x === 700) { applied = url; open = false; set('doc'); }
  };
  return { h, get applied() { return applied; }, get wiped() { return wiped; } };
}

test('link: the box is clicked only once it has stopped moving, for a new link and an existing one', async () => {
  for (const value of ['', 'https://old.example/']) {
    const l = linkHarness({ value });
    const r = await gdocs.exec('gdocs_format', { link: 'https://www.example.com/1' }, l.h.api);
    assert.equal(l.applied, 'https://www.example.com/1');
    assert.equal(l.wiped, false);
    assert.match(r.text, /link →/);
  }
});

test('link: a box that closes under the click never lets select-all and Backspace reach the document', async () => {
  const l = linkHarness({ value: 'https://old.example/', missAlways: true });
  const m = await err(gdocs.exec('gdocs_format', { link: 'https://www.example.com/1' }, l.h.api));
  assert.match(m, /Link box did not take the keyboard, so the link was not set/);
  assert.equal(l.wiped, false);
  assert.deepEqual(l.h.texts, []);
});

test('header: with the cursor still in the body, nothing is erased or typed', async () => {
  const h = harness({ handlers: { pageInHeader: () => false } });
  const m = await err(gdocs.exec('gdocs_header', { header: 'My header' }, h.api));
  assert.match(m, /header did not open for typing/);
  assert.ok(!h.keys.some((k) => /\+a/.test(k)));
  assert.deepEqual(h.texts, []);
});

test('a box that never takes the keyboard is not typed in: the document has it', async () => {
  const h = harness({ clickFocuses: false, handlers: { pageTitleBox: () => ({ x: 5, y: 5 }) } });
  assert.match(await err(gdocs.exec('gdocs_rename', { title: 'New name' }, h.api)), /title box did not take the keyboard/);
  assert.ok(!h.keys.some((k) => /\+a/.test(k)));
});

test('the page\'s own model: suggestions, comments (resolved too) and ticks', () => {
  const text = '\x10\x12\x1cCell\n\x11Alpha beta gamma\nBuy milk\nBuy eggs\nPlain\n', at = (s) => text.indexOf(s) + 1;
  const span = (s) => ({ si: at(s), ei: at(s) + s.length - 1 });
  const m = readDocModel([
    { ty: 'is', at: 1, s: text.replace('beta ', '') },
    { ty: 'iss', at: at('beta '), s: 'beta ', sug: 's1' },
    { ty: 'msfd', ...span('gamma'), sug: 's1' },
    { ty: 'msfd', ...span('Plain'), sug: 's2' },
    { ty: 'sas', ...span('Alpha'), sug: 's3' },
    { ty: 'list', id: 'box', kind: 17 }, { ty: 'list', id: 'dots', kind: 9 },
    { ty: 'item', si: at('Buy milk') + 8, id: 'box', on: true },
    { ty: 'item', si: at('Buy eggs') + 8, id: 'box', on: false },
    { ty: 'item', si: at('Plain') + 5, id: 'dots', on: false },
    { ty: 'anchor', ...span('Cell'), ids: ['c1'] }, { ty: 'anchor', ...span('Alpha'), ids: ['c2'] },
  ]);
  assert.deepEqual(m.suggestions.map(suggestionLine), ['replace “gamma” with “beta”', 'delete “Plain”', 'change formatting']);
  assert.deepEqual(m.threads, [{ on: 'Cell', table: true }, { on: 'Alpha', table: false }]);
  assert.deepEqual([...m.checks], [['Buy milk', true], ['Buy eggs', false]]);
});

test('parseClaimString: ticks, looks named first, and how many comments are resolved', () => {
  assert.deepEqual(parseClaimString('Checked: Buy milk'), { text: 'Buy milk', checked: true, _raw: 'Checked: Buy milk' });
  assert.equal(parseClaimString('Unchecked: Buy eggs').checked, false);
  assert.deepEqual(parseClaimString('Bold: Name'), { text: 'Name', bold: true, _raw: 'Bold: Name' });
  assert.equal(parseClaimString('Comments:2 (1 resolved, 1 open)').resolved_count, 1);
});

test('page setup and image width: inches are typed in the account\'s own unit', async () => {
  const boxes = { top: '2.54', bottom: '2,54', left: '2.54', right: '2.54' };
  let open = false, side = '';
  const h = harness({
    handlers: {
      pageSetupDialog: () => (open ? { open: true, orientation: 'portrait', paperText: 'Letter', perInch: 2.54, margins: Object.fromEntries(Object.entries(boxes).map(([k, value], i) => [k, { value, x: 100 + i, y: 50 }])), ok: { x: 1, y: 1 } } : { open: false }),
      pageWidthPerInch: () => 2.54,
    },
    cs: { menuFind: (q) => (q.label === 'Image options' ? { x: 1, y: 1, exact: true } : q.label === 'Width' ? { x: 2, y: 2, exact: true, desc: 'spinbutton value="5.08"' } : q.label === 'Page setup' ? { x: 3, y: 3, exact: true, desc: 'Page setup' } : null) },
  });
  const { click, insertText } = h.api;
  h.api.click = async (id, x, y) => { await click(id, x, y); if (x >= 100) side = Object.keys(boxes)[x - 100]; if (x === 3) open = true; if (x === 1) open = false; };
  h.api.insertText = async (id, t) => { await insertText(id, t); if (side) boxes[side] = t; };
  open = true;
  const r = await gdocs.exec('gdocs_page_setup', { margin_top: 1, margin_left: 0.75 }, h.api);
  assert.match(r.text, /margin_left=0\.75in/);
  assert.equal(boxes.left, '1,91');
  assert.equal(boxes.top, '2.54', 'one inch already');
  side = '';
  const i = await gdocs.exec('gdocs_image', { width: 2 }, h.api);
  assert.ok(h.texts.includes('5.08'));
  assert.match(i.text, /width 2in \(box shows 5\.08 cm\)/);
});
