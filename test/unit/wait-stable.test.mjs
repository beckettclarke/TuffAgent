// wait stable:true on the panel side: when a quiet page is taken as finished,
// what holds the wait open, and what the result says. The page side (how text is
// watched and what "arrived" holds) is checked in a browser by test/stream-checks.js.
// From the 2026-11-10 chat-task export: 9 waits and 27 reads to collect 7 replies
// from another site's chat, with waits that returned in 1–4 ms and reads that
// guessed at selectors.
// Run with: node --test test/wait-stable.test.mjs (test/unit.mjs runs it too).
import { listeners } from '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { exec, agent, detachAll, preLabel, TOOLS, STABLE, resetCallGuard } = await import('../../src/tools/tools.js');
const { planBatch } = await import('../../src/agent/batch.js');

// A page whose stable waits answer from a script, and a debugger whose network
// events the test fires by hand.
function page(script) {
  const calls = [];
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 1, windowId: 1, active: true, title: 'Chat', url: 'https://chat.test/' }) },
    scripting: { executeScript: async ({ args }) => {
      const [method, a] = args || [];
      if (method === 'waitFor') { calls.push(a[0]); const r = script.shift(); return [{ result: { v: typeof r === 'function' ? await r() : r } }]; }
      if (method === 'arrived') return [{ result: { v: { text: 'Arrived since your last action on this page:\nThe code is ZULU-42.', blocks: 1 } } }];
      if (method === 'point') return [{ result: { v: { x: 10, y: 10, desc: '[e5] button "Send"' } } }];
      return [{ result: { v: method === 'quiet' ? true : '' } }];
    } },
    debugger: { attach: async () => {}, detach: async () => {}, sendCommand: async () => ({}) },
  };
  agent.tabId = 1; agent.trusted = true; agent.overlay = false; agent.vision = false;
  resetCallGuard?.();
  return calls;
}
const net = (method, params) => { for (const fn of listeners['debugger.onEvent'] || []) fn({ tabId: 1 }, method, params); };
const quiet = (over = {}) => ({ ok: true, moved: false, ms: STABLE.quiet, quietMs: STABLE.quiet, busy: '', actedAt: Date.now() - 400, from: 'action', ...over });
const done = async () => { await detachAll(); agent.tabId = null; agent.trusted = false; agent.vision = true; };

test('a quiet page with nothing open is finished: one look, and the text that arrived', async () => {
  const calls = page([quiet({ moved: true, ms: 4200 })]);
  try {
    const r = await exec('wait', { stable: true });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], { stable: true, quiet: STABLE.quiet, timeout: STABLE.timeout });
    assert.match(r.text, /^Text stopped arriving \(waited [\d.]+ s\)\.\nArrived since your last action on this page:\nThe code is ZULU-42\.$/);
    assert.equal(r.label, 'Text stopped arriving'); assert.equal(r.metrics.wait_blocks, 1);
  } finally { await done(); }
});

test('a request the action started holds the wait while the text stands still (a reply that has not begun, a pause in one)', async () => {
  const calls = page([]);
  try {
    await exec('click', { ref: 'e5' });                    // attaches the debugger, as any action does
    const acted = Date.now();
    net('Network.requestWillBeSent', { requestId: 'r1', type: 'Fetch', request: { url: 'https://chat.test/api/reply' } });
    calls.length = 0;
    const script = [
      quiet({ actedAt: acted - 5 }),                        // still as a finished page, but the reply's request is open
      quiet({ actedAt: acted - 5 }),
      async () => { net('Network.loadingFinished', { requestId: 'r1' }); return quiet({ moved: true, ms: 3000, actedAt: acted - 5 }); },
    ];
    page(script).length = 0;
    const seen = [];
    globalThis.chrome.scripting.executeScript = ((inner) => async (o) => { if (o.args?.[0] === 'waitFor') seen.push(1); return inner(o); })(globalThis.chrome.scripting.executeScript);
    const r = await exec('wait', { stable: true, timeout_ms: 30000 });
    assert.equal(seen.length, 3, 'looked again twice while the request was open');
    assert.match(r.text, /^Text stopped arriving/);
    assert.equal(r.metrics.wait_busy, undefined);
  } finally { await done(); }
});

test('a request that was open before the action does not hold it (a long poll the page keeps)', async () => {
  page([]);
  try {
    await exec('click', { ref: 'e5' });
    net('Network.requestWillBeSent', { requestId: 'poll', type: 'XHR', request: { url: 'https://chat.test/poll' } });
    await new Promise((r) => setTimeout(r, 30));
    const calls = page([quiet({ actedAt: Date.now() + 200 })]);   // the action came after it
    const r = await exec('wait', { stable: true });
    assert.equal(calls.length, 1);
    assert.match(r.text, /^No text was arriving \(watched for [\d.]+ s\)\.\nArrived since/);
  } finally { net('Network.loadingFinished', { requestId: 'poll' }); await done(); }
});

test('a page that stays busy without new text is given up on, and the result says it may not be finished', async () => {
  const busy = 'a "Stop response" control is showing';
  const calls = page([quiet({ busy, ms: 8000 }), quiet({ busy, ms: 8000 }), quiet({ busy, ms: 8000 }), quiet({ busy, ms: 8000 })]);
  try {
    const r = await exec('wait', { stable: true, timeout_ms: 300000 });
    assert.equal(calls.length, 3, `stopped once ${STABLE.stall / 1000} s had passed without text`);
    assert.match(r.text, /^No new text for 24 s, but the page still looks busy \(a "Stop response" control is showing\), so it may not be finished\.\nArrived since/);
    assert.equal(r.label, 'Text paused, page still busy'); assert.equal(r.metrics.wait_busy, busy);
  } finally { await done(); }
});

test('text still arriving at the timeout is a timeout, with what came so far', async () => {
  const calls = page([{ ...quiet({ moved: true, ms: 5000, quietMs: 40 }), ok: false }]);
  try {
    const r = await exec('wait', { stable: true, timeout_ms: 5000 });
    assert.equal(calls[0].timeout, 5000);
    assert.match(r.text, /^Timed out after [\d.]+ s: text was still arriving\.\nArrived since/);
    assert.equal(r.metrics.wait_timeout, true);
  } finally { await done(); }
});

test('a page that is navigating is an error, not an empty answer', async () => {
  page([null]);
  try { await assert.rejects(exec('wait', { stable: true, timeout_ms: 1500 }), /Page is navigating; nothing was read/); } finally { await done(); }
});

test('the tool, a batch step and the step label all know stable', () => {
  const wait = TOOLS.find((t) => t.function.name === 'wait').function;
  assert.match(wait.description, /streamed text to finish arriving \(stable:true\)/);
  assert.match(wait.parameters.properties.stable.description, /return what arrived since your last action/);
  const batch = TOOLS.find((t) => t.function.name === 'batch').function;
  assert.deepEqual(batch.parameters.properties.actions.items.properties.stable, { type: 'boolean' });
  // Send and wait for the answer in one call.
  const plan = planBatch({ actions: [{ action: 'type', ref: 'e3', text: 'hi', submit: true }, { action: 'wait', stable: true, timeout_ms: 60000 }] });
  assert.deepEqual(plan[1], ['wait', { stable: true, timeout_ms: 60000 }]);
  assert.throws(() => planBatch({ actions: [{ action: 'click', ref: 'e1' }, { action: 'wait' }] }), /wait needs text, selector, url, idle, stable or ms/);
  assert.equal(preLabel('wait', { stable: true }), 'Waiting for text to stop arriving');
  // Declared keys stay in alphabetical order for providers that enforce it.
  const keys = Object.keys(wait.parameters.properties);
  assert.deepEqual(keys, [...keys].sort());
});
