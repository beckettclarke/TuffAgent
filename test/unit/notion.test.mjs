// Notion site pack tests (sites/notion.js).
import '../helpers/stub-chrome.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import notion, { parseNotionUrl, formatNotionPage } from '../../sites/notion.js';
import { isReadOnlyCall } from '../../src/agent/guard.js';
import { mutates } from '../../src/agent/safety.js';

test('parseNotionUrl parses notion.so and *.notion.site URLs and page/view IDs', () => {
  const a = parseNotionUrl('https://www.notion.so/myteam/Roadmap-0123456789abcdef0123456789abcdef?v=fedcba9876543210fedcba9876543210');
  assert.equal(a.valid, true);
  assert.equal(a.workspace, 'myteam');
  assert.equal(a.pageId, '0123456789abcdef0123456789abcdef');
  assert.equal(a.viewId, 'fedcba9876543210fedcba9876543210');

  const b = parseNotionUrl('https://acme.notion.site/Docs-0123456789abcdef0123456789abcdef');
  assert.equal(b.valid, true);
  assert.equal(b.workspace, 'acme');

  assert.equal(parseNotionUrl('https://example.com/page').valid, false);
});

test('formatNotionPage formats breadcrumbs, properties, blocks and tables cleanly', () => {
  const out = formatNotionPage({
    breadcrumbs: ['Workspace', 'Engineering'],
    title: 'Launch Plan',
    properties: [{ name: 'Status', value: 'In Progress' }],
    blocks: [
      { index: 1, kind: 'heading2', text: 'Checklist' },
      { index: 2, kind: 'todo', text: 'Write tests', checked: true },
      { index: 3, kind: 'todo', text: 'Ship release', checked: false },
      { index: 4, kind: 'table', title: 'Owners', headers: ['Area', 'Owner'], rows: [['API', 'Alice']] },
    ],
  });
  assert.match(out, /Path: Workspace \/ Engineering/);
  assert.match(out, /# Launch Plan/);
  assert.match(out, /Status: In Progress/);
  assert.match(out, /\[2\] - \[x\] Write tests/);
  assert.match(out, /\[3\] - \[ \] Ship release/);
  assert.match(out, /\| API \| Alice \|/);
});

function makeNotionEnv() {
  const state = {
    breadcrumbs: ['Team'],
    title: 'Launch Plan',
    titleBox: { x: 200, y: 110 },
    properties: [{ name: 'Status', value: 'Draft' }],
    blocks: [
      { index: 1, blockId: 'b1', kind: 'heading2', text: 'Tasks', x: 200, y: 200 },
      { index: 2, blockId: 'b2', kind: 'todo', text: 'Ship v2', checked: false, x: 220, y: 240, checkBox: { x: 185, y: 240 } },
      { index: 3, blockId: 'b3', kind: 'text', text: 'Initial notes', x: 200, y: 280 },
    ],
    appendBox: { blockId: 'b3', afterBlock: true },
  };
  let focus = '';
  let qfOpen = false;
  let qfQuery = '';
  const log = [];
  globalThis.chrome = { tabs: { get: async (id) => ({ id, url: 'https://www.notion.so/team/Launch-0123456789abcdef0123456789abcdef' }) } };
  const api = {
    MAC: true,
    resolveTab: async () => 14,
    sleep: async () => {},
    clip: (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || ''),
    mdToHtml: (s) => `<p>${s}</p>`,
    paste: async (_id, payload) => {
      log.push({ op: 'paste', text: payload.text });
      if (focus === 'append') {
        state.blocks.push({ index: state.blocks.length + 1, blockId: `b${state.blocks.length + 1}`, kind: 'text', text: payload.text, x: 200, y: 320 });
      } else if (focus === 'b3') {
        state.blocks[2].text = payload.text;
      }
    },
    click: async (_id, x, y) => {
      log.push({ op: 'click', x, y });
      if (qfOpen && x === 400 && y === 180) { focus = 'qf'; return; }
      if (qfOpen && x === 400 && y === 240) { qfOpen = false; state.title = 'Q2 Roadmap'; return; }
      if (x === 200 && y === 110) { focus = 'title'; return; }
      if (x === 185 && y === 240) { state.blocks[1].checked = !state.blocks[1].checked; return; }
      if (x === 200 && y === 280) { focus = 'b3'; return; }
    },
    keys: async (_id, keys) => {
      log.push({ op: 'keys', keys });
      if (keys === 'Meta+p') qfOpen = true;
      if (keys === 'Enter' && focus === 'b3') focus = 'append';
    },
    insertText: async (_id, text) => {
      log.push({ op: 'insertText', text });
      if (focus === 'title') state.title = text;
      else if (focus === 'qf') qfQuery = text;
      else if (focus === 'b3') state.blocks[2].text = text;
      else if (focus === 'append') state.blocks.push({ index: state.blocks.length + 1, blockId: `b${state.blocks.length + 1}`, kind: 'text', text, x: 200, y: 320 });
    },
    page: async (_id, fn, args = []) => {
      if (fn.name === 'pageNotionPoint') {
        const [blockId, part] = args;
        if (part === 'title') return { ...state.titleBox };
        const b = state.blocks.find((x) => x.blockId === blockId);
        return b ? (part === 'check' ? { ...b.checkBox } : { x: b.x, y: b.y }) : null;
      }
      if (fn.name === 'pageNotionCaretIn') return !state.lost && focus === args[0];
      if (fn.name === 'pageNotionRead') return structuredClone(state);
      if (fn.name === 'pageNotionQuickFindState') {
        if (!qfOpen) return null;
        return { input: { x: 400, y: 180, value: qfQuery }, items: qfQuery ? [{ title: 'Q2 Roadmap', x: 400, y: 240 }] : [] };
      }
      return null;
    },
  };
  return { api, state, log };
}

test('notion_read, notion_write and notion_navigate work end-to-end with readback', async () => {
  const env = makeNotionEnv();
  const r = await notion.exec('notion_read', {}, env.api);
  assert.match(r.text, /# Launch Plan/);
  assert.match(r.text, /\[2\] - \[ \] Ship v2/);

  const td = await notion.exec('notion_write', { action: 'toggle_todo', match: 'Ship v2', checked: true }, env.api);
  assert.match(td.text, /is now checked/);

  const rep = await notion.exec('notion_write', { action: 'replace_block', block: 3, text: 'Updated notes' }, env.api);
  assert.match(rep.text, /Updated block \[3\]: now reads "Updated notes"/);

  // The caret didn't land in the block: select-all would take the whole page, so nothing is typed.
  env.state.lost = true;
  const before = env.log.length;
  await assert.rejects(notion.exec('notion_write', { action: 'replace_block', block: 3, text: 'x' }, env.api), /did not take the caret/);
  assert.ok(!env.log.slice(before).some((l) => l.op === 'keys' || l.op === 'insertText'));
  env.state.lost = false;

  // In an empty block select-all takes the whole page, so it is not pressed.
  const empty = makeNotionEnv();
  empty.state.blocks[2] = { ...empty.state.blocks[2], kind: 'todo', text: '' };
  await notion.exec('notion_write', { action: 'replace_block', block: 3, text: 'New' }, empty.api);
  assert.ok(!empty.log.some((l) => l.keys === 'Meta+a'));

  const app = await notion.exec('notion_write', { action: 'append', markdown: '- Follow up' }, env.api);
  assert.match(app.text, /Appended content.*Read back from page\./);

  const tit = await notion.exec('notion_write', { action: 'set_title', text: 'Launch Plan Final' }, env.api);
  assert.match(tit.text, /Set Notion page title to "Launch Plan Final"\. Read back\./);

  const nav = await notion.exec('notion_navigate', { query: 'Q2 Roadmap' }, env.api);
  assert.match(nav.text, /# Q2 Roadmap/);
});

test('notion_write inserts beside a block and deletes one, only with the caret in it', async () => {
  const env = makeNotionEnv(), { keys, page } = env.api, st = env.state;
  let picked = [];
  env.api.askMode = () => 'risky';
  env.api.askUser = async (_id, what) => { env.log.push({ op: 'askUser', what }); };
  env.api.page = async (id, fn, args) => (fn.name === 'pageNotionSelected' ? picked : page(id, fn, args));
  env.api.keys = async (id, k) => {
    await keys(id, k);
    if (k === 'Escape') picked = ['b3'];
    if (k === 'Backspace' && picked[0] === 'b3') st.blocks = st.blocks.filter((b) => b.blockId !== 'b3');
  };
  const ins = await notion.exec('notion_write', { action: 'insert_after', block: 3, markdown: '- [ ] Call Sam' }, env.api);
  assert.match(ins.text, /Inserted after block \[3\].*new text is block \[4\]/);
  assert.deepEqual(env.log.filter((l) => l.op === 'keys').map((l) => l.keys), ['Meta+a', 'ArrowRight', 'Enter']);
  const del = await notion.exec('notion_write', { action: 'delete_block', match: 'Initial notes' }, env.api);
  assert.match(del.text, /Deleted block \[3\]/);
  assert.ok(env.log.some((l) => l.op === 'askUser' && /Initial notes/.test(l.what)));

  // Anything but that one block selected: Backspace is never pressed.
  const other = makeNotionEnv(), op = other.api.page;
  other.api.page = async (id, fn, args) => (fn.name === 'pageNotionSelected' ? ['b2', 'b3'] : op(id, fn, args));
  await assert.rejects(notion.exec('notion_write', { action: 'delete_block', block: 3 }, other.api), /did not select just block \[3\], so nothing was deleted/);
  assert.ok(!other.log.some((l) => l.keys === 'Backspace'));

  st.blocks.push({ index: 9, blockId: 'p', kind: 'page_link', text: 'Sub page' }, { index: 10, blockId: 'c', kind: 'code', text: 'x' });
  await assert.rejects(notion.exec('notion_write', { action: 'delete_block', block: 9 }, env.api), /page link.*Nothing was changed/);
  await assert.rejects(notion.exec('notion_write', { action: 'insert_after', block: 10, text: 'y' }, env.api), /a code/);
});

test('notion pack contracts: read-only guards, matching, and alphabetical tool schemas', () => {
  assert.equal(notion.match('https://www.notion.so/workspace/Page-0123456789abcdef0123456789abcdef'), true);
  assert.equal(notion.match('https://docs.notion.site/Guide-0123456789abcdef0123456789abcdef'), true);
  assert.equal(notion.match('https://github.com/octo/app'), false);
  assert.equal(isReadOnlyCall('notion_read', {}), true);
  assert.equal(mutates('notion_read', {}), false);
  assert.equal(mutates('notion_write', { action: 'append' }), true);

  for (const t of notion.tools) {
    const keys = Object.keys(t.function.parameters.properties);
    assert.deepEqual(keys, [...keys].sort(), `schema keys for ${t.function.name} must be alphabetical`);
  }
});
