// wait idle waits for the XHR/fetch requests the page has open, including
// those that started before the wait, names what is still open when time runs
// out, and does not wait on a stream.
import { listeners } from '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { exec, agent, bindRun, resetCallGuard, detachAll } = await import('../../src/tools/tools.js');
const fire = (...a) => (listeners['debugger.onEvent'] || []).forEach((f) => f({ tabId: 1 }, ...a));
const stub = globalThis.chrome;
let seq = 0;
async function setup() {
  globalThis.chrome = new Proxy({
    tabs: { get: async (id) => ({ id, windowId: 1, active: true, title: 'App', url: 'https://app.test/' }), query: async () => [], update: async () => ({}) },
    scripting: { executeScript: async ({ args, func }) => (func && !args ? [{ result: 'text/html' }] : [{ result: { v: args?.[0] === 'waitFor' ? 'Page is idle' : 'Pressed Tab' } }]) },
    debugger: { attach: async () => {}, detach: async () => {}, getTargets: async () => [], sendCommand: async () => ({}), onEvent: stub.debugger.onEvent, onDetach: stub.debugger.onDetach },
  }, { get: (t, k) => t[k] ?? stub[k] });
  Object.assign(agent, { tabId: 1, windowId: 1, trusted: true, overlay: false, lockedTabId: null, siteRules: [] });
  bindRun(new AbortController().signal);
  resetCallGuard();
  await exec('key', { keys: 'Tab' }); // attaches: the tab's requests are followed from here
}
const open = (url) => { const id = `r${++seq}`; fire('Network.requestWillBeSent', { requestId: id, type: 'XHR', request: { url } }); return id; };

test('a request that was already open when the wait began is waited for', async (t) => {
  t.after(() => { detachAll(); globalThis.chrome = stub; });
  await setup();
  const id = open('https://app.test/api/save');
  setTimeout(() => fire('Network.loadingFinished', { requestId: id }), 400);
  const t0 = performance.now();
  const r = await exec('wait', { idle: true, timeout_ms: 3000 });
  assert.equal(r.text, 'Page is idle');
  assert.ok(performance.now() - t0 >= 350, `returned after ${Math.round(performance.now() - t0)} ms`);
});

test('a request still open at the timeout is named', async (t) => {
  t.after(() => { detachAll(); globalThis.chrome = stub; });
  await setup();
  open('https://app.test/api/report?id=7');
  const r = await exec('wait', { idle: true, timeout_ms: 500 });
  assert.match(r.text, /^Timed out after 0\.5s: a request is still open \(\/api\/report\)\./);
});

test('a stream does not hold the wait open', async (t) => {
  t.after(() => { detachAll(); globalThis.chrome = stub; });
  await setup();
  const id = open('https://app.test/events');
  fire('Network.responseReceived', { requestId: id, response: { status: 200, mimeType: 'text/event-stream', headers: {} } });
  const t0 = performance.now();
  const r = await exec('wait', { idle: true, timeout_ms: 3000 });
  assert.equal(r.text, 'Page is idle');
  assert.ok(performance.now() - t0 < 800, `${Math.round(performance.now() - t0)} ms`);
});
