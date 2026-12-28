// Take over: the user pauses a run to work on the page (the pill's Take over,
// or the panel's), then lets it go on. tools.js cuts the call in progress, sends
// nothing to a page while paused, makes what the agent knew of the pages stale
// on Continue, and takes a press on the pill's buttons only from this run's
// pill, never from the agent's own input. shared.js tells another window.
import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { exec, agent, bindRun, pauseTools, resumeTools, clearPause, pillPress, ownPress, detachAll } = await import('../../src/tools/tools.js');
const { runClaims } = await import('../../src/storage/shared.js');

// A tab whose page answers every call at once, except `slow` (held until released).
function page({ slow = null, trusted = false, locks = [] } = {}) {
  const calls = [], sent = [];
  let release = null;
  globalThis.chrome = {
    runtime: { id: 'ext', onMessage: { addListener() {} }, sendMessage: async () => {} },
    tabs: { get: async (id) => ({ id, windowId: 1, active: true, title: 'Shop', url: 'https://shop.test/' }), query: async () => [], update: async () => ({}) },
    downloads: { search: async () => [] },
    webNavigation: { getAllFrames: async () => [] },
    scripting: {
      executeScript: async ({ target, func, args }) => {
        const m = typeof args?.[0] === 'string' ? args[0] : /forgetRefs/.test(String(func)) ? 'forgetRefs' : /pillLock/.test(String(func)) ? 'pillLock' : 'func';
        calls.push({ m, tabId: target.tabId, allFrames: !!target.allFrames, ctl: args?.[6] });
        if (m === 'pillLock') return [{ result: locks.length ? locks.shift() : { rect: { l: 600, t: 860, r: 760, b: 900 }, thru: true } }];
        // A page button that sits right under the pill.
        if (m === 'point') return [{ result: { v: { x: 700, y: 880, desc: 'button "Pay"' } } }];
        if (slow && m === slow) await new Promise((r) => { release = r; });
        return [{ result: { v: 'Clicked [e3] button "Pay"' } }];
      },
    },
    debugger: {
      attach: async () => {}, detach: async () => {}, getTargets: async () => [],
      onEvent: { addListener() {}, removeListener() {} }, onDetach: { addListener() {} },
      sendCommand: async (t, method, params) => { sent.push({ method, type: params?.type, x: params?.x, y: params?.y }); return {}; },
    },
  };
  Object.assign(agent, { tabId: 1, windowId: 1, trusted, overlay: true, lockedTabId: null, siteRules: [], label: '', pill: { key: 'run-key', paused: false } });
  agent.touched = new Set([1]);
  const ctrl = new AbortController();
  bindRun(ctrl.signal);
  return { calls, sent, ctrl, release: () => release?.() };
}
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

test('take over: the call in progress is cut off at once, and nothing goes to a page until Continue', async (t) => {
  t.after(() => { clearPause(); return detachAll(); });
  const p = page();
  const waiting = exec('wait', { ms: 6000 });
  await tick(20);
  const t0 = Date.now();
  pauseTools();
  await assert.rejects(waiting, (e) => e.paused === true && /took over/.test(e.message));
  assert.ok(Date.now() - t0 < 1000, 'cut off at once, not after the wait');
  const before = p.calls.length;
  await assert.rejects(exec('click', { ref: 'e3' }), (e) => e.paused === true);
  await assert.rejects(exec('read_page', {}), (e) => e.paused === true);
  assert.equal(p.calls.length, before, 'no page call while paused');
  await resumeTools([1]);
  const forget = p.calls.filter((c) => c.m === 'forgetRefs');
  assert.equal(forget.length, 1);
  assert.ok(forget[0].allFrames, 'refs forgotten in every frame of the tab');
  // Going again: page calls go out, the pill not paused.
  const r = await exec('click', { ref: 'e3' }).catch((e) => e);
  assert.ok(!(r instanceof Error) || !r.paused, String(r?.message));
});

test('take over: a page call answered after the pause cannot carry its cut-off tool on', async (t) => {
  t.after(() => { clearPause(); return detachAll(); });
  // type asks the page what the field is, then types: the user takes over in between.
  const p = page({ slow: 'fieldKind' });
  const typing = exec('type', { ref: 'e3', text: 'hunter2' });
  await tick(20);
  pauseTools();
  await assert.rejects(typing, (e) => e.paused === true);
  const n = p.calls.length;
  // The page answers the cut-off call only after the user let the run go on
  // (resumeTools waits a few seconds for it, then goes on without it).
  await resumeTools([1]);
  p.release();
  await tick(50);
  const after = p.calls.slice(n).filter((c) => c.m !== 'forgetRefs' && c.m !== 'pillLock');
  assert.deepEqual(after.map((c) => c.m), [], 'nothing was typed after the user had the page');
});

test('take over: after Continue an action aimed by coordinates waits for a fresh look; refs need none', async (t) => {
  t.after(() => { clearPause(); return detachAll(); });
  const p = page();
  pauseTools();
  await resumeTools([1]);
  const n = p.calls.length;
  await assert.rejects(exec('click', { x: 40, y: 50 }), /worked on this page while you were paused[\s\S]*screenshot or read the page first[\s\S]*Nothing was done/);
  await assert.rejects(exec('drag', { start_x: 1, start_y: 2, to_x: 30, to_y: 40 }), /screenshot or read the page first/);
  assert.equal(p.calls.length, n, 'nothing sent');
  // A wait or a scroll is no look; a read is.
  await exec('wait', { ms: 10 });
  await assert.rejects(exec('click', { x: 40, y: 50 }), /screenshot or read/);
  await exec('read_page', {}).catch(() => {});
  const r = await exec('click', { x: 40, y: 50 }).catch((e) => e);
  assert.ok(!/screenshot or read the page first/.test(String(r?.message || '')), String(r?.message));
});

test('take over: a press on the pill counts only from this run’s pill, the top frame of its tab, and never the agent’s own input', async (t) => {
  t.after(() => { clearPause(); return detachAll(); });
  page();
  const sender = { id: 'ext', frameId: 0, tab: { id: 1 } };
  const msg = (o = {}) => ({ tuffPill: { op: 'pause', key: 'run-key', via: 'mouse', x: 700, y: 880, ...o } });
  assert.deepEqual(pillPress(msg(), sender), { op: 'pause', tabId: 1 });
  assert.equal(pillPress(msg({ key: 'other-run' }), sender), null, 'another run’s (or window’s) pill');
  assert.equal(pillPress(msg(), { ...sender, frameId: 3 }), null, 'a frame of the page');
  assert.equal(pillPress(msg(), { ...sender, tab: { id: 2 } }), null, 'a tab the run does not show its pill on');
  assert.equal(pillPress(msg(), { ...sender, id: 'another-extension' }), null);
  assert.equal(pillPress(msg({ op: 'navigate' }), sender), null);
  assert.equal(pillPress({ tuffPill: 'pause' }, sender), null);
  agent.pill = null;
  assert.equal(pillPress(msg(), sender), null, 'overlay off: no buttons');
});

test('take over: the agent’s own trusted press or key on the pill is told apart from the user’s', async (t) => {
  t.after(() => { clearPause(); return detachAll(); });
  const p = page({ trusted: true });
  // A click on a page button under the pill: the page is asked to let it through first.
  await exec('click', { ref: 'e3' }).catch(() => {});
  assert.ok(p.calls.some((c) => c.m === 'pillLock'), 'the pill was locked before the click');
  assert.ok(p.sent.some((s) => s.type === 'mousePressed' && s.x === 700 && s.y === 880), 'the click went out');
  const sender = { id: 'ext', frameId: 0, tab: { id: 1 } };
  assert.equal(ownPress(1, { via: 'mouse', x: 700, y: 880 }), true);
  assert.equal(pillPress({ tuffPill: { op: 'stop', key: 'run-key', via: 'mouse', x: 700, y: 880 } }, sender), null, 'the agent’s click is not the user’s Stop');
  assert.deepEqual(pillPress({ tuffPill: { op: 'stop', key: 'run-key', via: 'mouse', x: 650, y: 884 } }, sender), { op: 'stop', tabId: 1 }, 'a press elsewhere on the pill is the user’s');
  assert.equal(ownPress(1, { via: 'mouse', x: 700, y: 880 }, performance.now() + 5000), false, 'only for a moment');
  await exec('key', { keys: 'Enter' }).catch(() => {});
  assert.equal(pillPress({ tuffPill: { op: 'pause', key: 'run-key', via: 'key' } }, sender), null, 'a key the agent just sent');
});

test('take over: a lock the page could not give (pill not up yet, or no answer) is asked for again', async (t) => {
  t.after(() => { clearPause(); return detachAll(); });
  // The first click's lock finds no pill (it was still being drawn); the pill is
  // up by the second click, right under its point.
  const p = page({ trusted: true, locks: [{ rect: null, thru: false }] });
  await exec('click', { ref: 'e3' }).catch(() => {});
  await tick(250);
  await exec('click', { ref: 'e3' }).catch(() => {});
  assert.equal(p.calls.filter((c) => c.m === 'pillLock').length, 2, 'the second click asked the page to let it through');
});

test('take over: another window sees the run paused, and going again', async () => {
  const data = {};
  const store = { get: async (k) => ({ [k]: data[k] }), set: async (o) => { Object.assign(data, o); }, remove: async (k) => { delete data[k]; } };
  const a = runClaims({ store, me: 'a', beat: 1e9 }), b = runClaims({ store, me: 'b', beat: 1e9 });
  a.hold('c1');
  assert.equal(await b.pausedThere('c1'), false);
  a.state('c1', { paused: true });
  await tick();
  assert.equal(await b.pausedThere('c1'), true);
  assert.equal(await a.pausedThere('c1'), false, 'its own run is not "there"');
  a.state('c1', { paused: false });
  await tick();
  assert.equal(await b.pausedThere('c1'), false);
  b.state('c1', { paused: true });
  assert.equal(await a.pausedThere('c1'), false, 'a panel not running the chat says nothing about it');
  a.drop('c1');
});
