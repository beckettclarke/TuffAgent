// One reply's parallel calls (runlife.js startInGroup): a read of the current tab
// after a tab_open waits for it; everything else still starts together.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startInGroup, opensCurrentTab, readsCurrentTab, startsTogether } from '../../src/agent/runlife.js';

// Runs the calls as the panel's pump does; each takes `ms`. Returns start/end times by index.
async function schedule(calls) {
  const group = { before: Promise.resolve(), all: [], opens: [] };
  const t0 = Date.now(), at = [];
  calls.forEach(([n, a, ms], k) => startInGroup(group, n, a, async () => {
    const s = Date.now() - t0;
    await new Promise((r) => setTimeout(r, ms));
    at[k] = { s, e: Date.now() - t0 };
  }));
  await Promise.all(group.all);
  return at;
}

test('order: a read after a tab_open in the same reply waits for it', async () => {
  const at = await schedule([['tab_open', { url: 'x' }, 80], ['get_text', { query: 'Order' }, 5]]);
  assert.ok(at[1].s >= at[0].e, JSON.stringify(at));
});

test('order: a background tab_open, reads before it, several tab_opens and named tabs stay parallel', async () => {
  for (const calls of [
    [['tab_open', { url: 'x', active: false }, 80], ['get_text', {}, 5]],
    [['get_text', {}, 80], ['tab_open', { url: 'x' }, 5]],
    [['tab_open', { url: 'x' }, 80], ['tab_open', { url: 'y' }, 5]],
    [['tab_open', { url: 'x' }, 80], ['read_page', { tab_id: 4 }, 5]],
    [['tab_open', { url: 'x' }, 80], ['get_text', { urls: ['https://a.b'] }, 5]],
    [['tab_open', { url: 'x' }, 80], ['history_search', { query: 'q' }, 5]],
  ]) {
    const at = await schedule(calls);
    assert.ok(at[1].s < at[0].e, JSON.stringify(calls));
  }
});

test('order: which calls open the current tab and which read it', () => {
  assert.equal(opensCurrentTab('tab_open', {}), true);
  assert.equal(opensCurrentTab('tab_open', { active: false }), false);
  for (const n of ['read_page', 'get_text', 'find', 'gdocs_read', 'gsheets_read', 'table']) assert.equal(readsCurrentTab(n, {}), true, n);
  assert.equal(readsCurrentTab('tabs_list', {}), false);
});

test('order: reads start together, but a read that scrolls the page runs in order', () => {
  for (const [n, a] of [['read_page', {}], ['find', { query: 'x' }], ['table', { action: 'read' }], ['clipboard', { action: 'read' }], ['tabs_list', {}]]) assert.equal(startsTogether(n, a), true, n);
  for (const [n, a] of [['find', { query: 'x', reveal: true }], ['table', { action: 'read', from_row: 40 }], ['table', { action: 'write' }], ['click', { ref: 'e1' }], ['clipboard', { action: 'write' }]]) assert.equal(startsTogether(n, a), false, `${n} ${JSON.stringify(a)}`);
});
