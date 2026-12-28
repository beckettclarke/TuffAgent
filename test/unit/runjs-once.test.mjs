// run_js runs the snippet once: a slow evaluation through the DevTools
// protocol is not cut at CDP_TIMEOUT_MS and then injected a second time while
// the first copy still runs. Injection is the fallback only when the
// evaluation was never sent.
import '../helpers/stub-chrome.mjs';
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

const { exec, agent, bindRun, detachAll, CDP_TIMEOUT_MS } = await import('../../src/tools/tools.js');

function browser({ evalMs = 0, evalFails = null, attachFails = false } = {}) {
  const runs = { cdp: 0, inject: 0 };
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 1, windowId: 1, active: true, title: 'Page', url: 'https://shop.test/' }), query: async () => [], update: async () => ({}) },
    downloads: { search: async () => [] },
    webNavigation: { getAllFrames: async () => [] },
    scripting: { executeScript: async ({ world, args }) => {
      if (world === 'MAIN' && /SNIPPET/.test(args?.[0] || '')) { runs.inject++; return [{ result: { ok: '"injected"' } }]; }
      return [{ result: { v: '' } }];
    } },
    debugger: { attach: async () => { if (attachFails) throw new Error('Cannot attach to this target.'); }, detach: async () => {}, getTargets: async () => [],
      onEvent: { addListener() {}, removeListener() {} }, onDetach: { addListener() {} },
      sendCommand: async (t, m) => {
        if (m !== 'Runtime.evaluate') return {};
        runs.cdp++;
        if (evalFails) throw new Error(evalFails);
        await new Promise((r) => setTimeout(r, evalMs));
        return { result: { value: '"done"' } };
      } },
  };
  Object.assign(agent, { tabId: 1, windowId: 1, trusted: true, overlay: false, lockedTabId: null, siteRules: [] });
  bindRun(new AbortController().signal);
  return runs;
}
const run = () => exec('run_js', { code: '/* SNIPPET */ await slow()' }).then((r) => r.text, (e) => `ERR ${e.message}`);

test('a snippet slower than CDP_TIMEOUT_MS runs once, and its answer comes back', async (t) => {
  t.after(() => detachAll());
  const runs = browser({ evalMs: CDP_TIMEOUT_MS + 2000 });
  // Timers run on a mock clock: 12 s of page time in a moment.
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  let text = null;
  run().then((x) => { text = x; });
  for (let ms = 0; text == null && ms < 40000; ms += 250) { await new Promise((r) => setImmediate(r)); mock.timers.tick(250); }
  for (let i = 0; text == null && i < 50; i++) await new Promise((r) => setImmediate(r));
  assert.equal(text, '"done"');
  assert.deepEqual(runs, { cdp: 1, inject: 0 });
});

test('an evaluation that failed after it was sent is not injected again', async (t) => {
  t.after(() => detachAll());
  const runs = browser({ evalFails: 'Inspected target navigated or closed' });
  assert.match(await run(), /^ERR Inspected target navigated or closed/);
  assert.deepEqual(runs, { cdp: 1, inject: 0 });
});

test('when the debugger cannot be attached, the snippet is injected instead (it never ran)', async (t) => {
  t.after(() => detachAll());
  const runs = browser({ attachFails: true });
  assert.equal(await run(), '"injected"');
  assert.deepEqual(runs, { cdp: 0, inject: 1 });
});

test('frame: matched by URL or by the name its page gave it, and a miss tells the frames apart', async (t) => {
  t.after(() => detachAll());
  browser({ attachFails: true });
  const base = 'https://lms.test/d2l/lms/quizzing/user/attempt/frames/';
  chrome.webNavigation.getAllFrames = async () => [{ frameId: 0, parentFrameId: -1, url: 'https://lms.test/' }, { frameId: 4, parentFrameId: 0, url: `${base}quiz_start_frame.d2l?ou=29` }, { frameId: 7, parentFrameId: 0, url: `${base}quiz_attempt_page_auto.d2l?ou=29` }];
  const ran = [];
  chrome.scripting.executeScript = async ({ world, target }) => {
    if (world === 'MAIN') { ran.push(target.frameIds); return [{ result: { ok: '1' } }]; }
    if (target.frameIds?.length === 2) return [{ frameId: 4, result: 'quiz_summary' }, { frameId: 7, result: '' }];
    return [{ result: { v: '' } }];
  };
  await exec('run_js', { code: '1', frame: 'attempt_page' });
  await exec('run_js', { code: '1', frame: 'quiz_summary' });
  assert.deepEqual(ran, [[7], [4]]);
  const e = await exec('run_js', { code: '1', frame: 'nope' }).then(() => null, (x) => x.message);
  assert.match(e, /No frame matches "nope"\. Frames: "quiz_summary" https:[^|]*quiz_start_frame\.d2l\?ou=29 \| https:.*…[^|]*quiz_attempt_page_auto\.d2l\?ou=29$/);
});

test('an error a script cannot get past names the tool that can', async (t) => {
  t.after(() => detachAll());
  browser({ attachFails: true });
  let err = 'TypeError: Load failed';
  chrome.scripting.executeScript = async ({ world }) => [{ result: world === 'MAIN' ? { err } : { v: '' } }];
  const run1 = () => exec('run_js', { code: 'x' }).then(() => null, (x) => x.message);
  assert.match(await run1(), /^TypeError: Load failed\n[^\n]*get_text with urls/);
  err = "NotAllowedError: Failed to execute 'write' on 'Clipboard': Document is not focused.";
  assert.match(await run1(), /the clipboard tool copies an element/);
  err = 'ReferenceError: x is not defined';
  assert.equal(await run1(), err);
});
