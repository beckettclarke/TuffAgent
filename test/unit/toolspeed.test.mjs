// Time spent inside tools: what an action waits for on the network, and the
// per-call trace. Run with: node --test test/toolspeed.test.mjs (test/unit.mjs runs it too).
import { listeners } from '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { exec, agent, detachAll, resetCallGuard, awaited, answered, traceText } = await import('../../src/tools/tools.js');

// ── What counts as a request the page is still waiting for ──
test('network wait: a request with no answer yet is waited for', () => {
  assert.equal(awaited({ at: 0, key: '/api/search' }, 2500), true);
});

test('network wait: an event stream stops counting once it has started', () => {
  const r = { at: 0, ...answered({ mimeType: 'text/event-stream', headers: {} }, 100) };
  assert.equal(awaited(r, 101), false);
});

test('network wait: a body that arrived whole is done, whether or not the page reads it', () => {
  const r = { at: 0, ...answered({ mimeType: 'application/json', headers: { 'Content-Length': '11' } }, 100) };
  assert.equal(awaited(r, 110), true);
  r.got = 11; r.last = 112;
  assert.equal(awaited(r, 113), false);
});

test('network wait: a declared length that is still arriving is waited for, then given up on after a silence', () => {
  const r = { at: 0, ...answered({ mimeType: 'application/json', headers: { 'content-length': '50000' } }, 100) };
  r.got = 20000; r.last = 300;
  assert.equal(awaited(r, 600), true);
  assert.equal(awaited(r, 701), false);
});

test('network wait: a compressed body is not measured against its declared length', () => {
  const r = { at: 0, ...answered({ mimeType: 'application/json', headers: { 'content-length': '40', 'content-encoding': 'gzip' } }, 100) };
  assert.equal(r.len, null);
  r.got = 400; r.last = 120;
  assert.equal(awaited(r, 300), true);
  assert.equal(awaited(r, 521), false);
});

test('network wait: a chunked answer may pause for longer between its pieces', () => {
  const r = { at: 0, ...answered({ mimeType: 'application/json', headers: { 'transfer-encoding': 'chunked' } }, 100) };
  r.got = 300; r.last = 200;
  assert.equal(awaited(r, 1100), true);
  assert.equal(awaited(r, 1201), false);
});

// ── The same, through a click ──
// Trusted clicks on a stub page. `during` runs once the mouse button is released
// (what the page's click handler would start); the result is how long the click took.
const fire = (method, params) => listeners['debugger.onEvent'].forEach((f) => f({ tabId: 1 }, method, params));
async function withPage(fn) {
  const oldChrome = globalThis.chrome;
  let during = null;
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 1, windowId: 1, active: true, title: 'Orders', url: 'https://app.test/orders' }) },
    scripting: { executeScript: async ({ args }) => {
      const [method] = args || [];
      if (method === 'point') return [{ result: { v: { x: 10, y: 20, desc: '[e4] button "Save order"' } } }];
      if (method === 'viewport') return [{ result: { v: { w: 800, h: 600, dpr: 1 } } }];
      return [{ result: { v: method === 'changeReport' ? '' : true } }];
    } },
    debugger: {
      attach: async () => {}, detach: async () => {},
      sendCommand: async (src, method, params) => { if (params?.type === 'mouseReleased') during?.(fire); return {}; },
    },
  };
  agent.tabId = 1; agent.trusted = true; agent.overlay = false;
  const click = async (then) => {
    during = then;
    resetCallGuard(); // the same click again and again is the point here, not a loop
    const t0 = performance.now();
    const r = await exec('click', { ref: 'e4' });
    return { ms: performance.now() - t0, r };
  };
  try { return await fn(click); }
  finally {
    await detachAll();
    globalThis.chrome = oldChrome; agent.trusted = false; agent.tabId = null; agent.trace = false;
  }
}
const clickWith = (during) => withPage((click) => click(during));
const settleWithTimers = async (p, t) => {
  let done = false;
  p.then(() => { done = true; }, () => { done = true; });
  for (let i = 0; i < 2000 && !done; i++) {
    await new Promise(setImmediate);
    t.mock.timers.tick(10);
  }
  if (!done) throw new Error('operation did not settle within 20s of virtual time');
  return p;
};
const mockTime = (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 0 });
  t.mock.method(performance, 'now', () => Date.now());
};
const send = (fire, id, url, type = 'Fetch') => fire('Network.requestWillBeSent', { requestId: id, type, request: { url } });

test('click: a save whose answer the page never reads does not hold the click to the 3 s cap', async (t) => {
  mockTime(t);
  const { ms } = await settleWithTimers(clickWith((fire) => {
    send(fire, 'r1', 'https://app.test/api/save?id=7');
    setTimeout(() => {
      fire('Network.responseReceived', { requestId: 'r1', response: { mimeType: 'application/json', headers: { 'Content-Length': '11' } } });
      fire('Network.dataReceived', { requestId: 'r1', dataLength: 11 });
      // No Network.loadingFinished: the page only looked at the status.
    }, 60);
  }), t);
  assert.ok(ms < 1500, `the click took ${Math.round(ms)} ms`);
});

test('click: a stream the click starts is waited for until it starts, not until it ends', async (t) => {
  mockTime(t);
  const { ms } = await settleWithTimers(clickWith((fire) => {
    send(fire, 'r2', 'https://app.test/api/chat');
    setTimeout(() => fire('Network.responseReceived', { requestId: 'r2', response: { mimeType: 'text/event-stream', headers: {} } }), 120);
    const tick = setInterval(() => fire('Network.dataReceived', { requestId: 'r2', dataLength: 20 }), 30);
    setTimeout(() => clearInterval(tick), 4000);
  }), t);
  assert.ok(ms >= 100 && ms < 1500, `the click took ${Math.round(ms)} ms`);
});

test('click: a request that has not answered is still waited for, and one that keeps arriving until it ends', async (t) => {
  mockTime(t);
  const slow = await settleWithTimers(clickWith((fire) => {
    send(fire, 'r3', 'https://app.test/api/search', 'XHR');
    setTimeout(() => {
      fire('Network.responseReceived', { requestId: 'r3', response: { mimeType: 'application/json', headers: { 'content-length': '900' } } });
      fire('Network.dataReceived', { requestId: 'r3', dataLength: 900 });
      fire('Network.loadingFinished', { requestId: 'r3' });
    }, 700);
  }), t);
  assert.ok(slow.ms >= 690, `returned after ${Math.round(slow.ms)} ms, before the search answered`);
  const body = await settleWithTimers(clickWith((fire) => {
    send(fire, 'r4', 'https://app.test/api/report');
    setTimeout(() => fire('Network.responseReceived', { requestId: 'r4', response: { mimeType: 'application/json', headers: {} } }), 40);
    // A chunked body that keeps coming for 900 ms.
    let n = 0;
    const tick = setInterval(() => { fire('Network.dataReceived', { requestId: 'r4', dataLength: 500 }); if (++n === 9) { clearInterval(tick); fire('Network.loadingFinished', { requestId: 'r4' }); } }, 100);
  }), t);
  assert.ok(body.ms >= 880, `returned after ${Math.round(body.ms)} ms, while the body was still arriving`);
});

test('click: an endpoint whose last answer outlived the cap (a long-poll) is not waited for when it is asked again', async (t) => {
  mockTime(t);
  const ms = await withPage(async (click) => {
    await settleWithTimers(click(null), t);
    // A long-poll starts while nothing is acting, and answers 3.2 s later…
    send(fire, 'poll-1', 'https://app.test/api/poll?since=1');
    await settleWithTimers(new Promise((r) => setTimeout(r, 3200)), t);
    // …as a click lands; the page asks again at once.
    return (await settleWithTimers(click((f) => { f('Network.loadingFinished', { requestId: 'poll-1' }); send(f, 'poll-2', 'https://app.test/api/poll?since=2'); }), t)).ms;
  });
  assert.ok(ms < 1500, `the click waited ${Math.round(ms)} ms on the long-poll`);
});

// ── Trace ──
test('trace: off by default, and when on it lists the page calls, DevTools commands and waits', async (t) => {
  mockTime(t);
  const plain = await settleWithTimers(clickWith(() => {}), t);
  assert.equal(plain.r.metrics?.trace, undefined);
  agent.trace = true;
  const traced = await settleWithTimers(clickWith(() => {}), t);
  assert.match(traced.r.metrics.trace, /cs point \d+ · cdp mouseMoved \d+ · cdp mousePressed \d+ · cdp mouseReleased \d+ · cs quiet \d+ · cs changeReport \d+/);
  assert.match(traced.r.metrics.trace, /rest \d+$/);
});

test('trace: repeats fold and the remainder is the panel\'s own time', () => {
  assert.equal(traceText([['cs point', 6.2], ['cdp keyDown', 2], ['cdp keyDown', 3], ['sleep', 80]], 100), 'cs point 6 · cdp keyDown ×2 5 · sleep 80 · rest 9');
});
