// The user's Site rules inside embedded cross-origin frames: a frame on a
// Blocked site is withheld (never read, named or acted on), one on a Read-only
// site is read but not acted in, and trusted input the browser routes into a
// frame itself (a press on its <iframe>, keys while it has the focus) is held
// to the same rules. The browser is the frames-world stand-in.
import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { shop } from '../helpers/frames-world.mjs';

const { exec, agent, detachAll, resetCallGuard, resetSnapshots, _dialogs } = await import('../../src/tools/tools.js');
const { chainRule } = await import('../../src/tools/frames.js');

let tabSeq = 700;
// probe: answers for frames.js's own probes (focusProbe, pointProbe), by frame id.
async function withRules(rules, fn, { probe = {} } = {}) {
  const old = globalThis.chrome;
  const world = shop();
  world.w.tabId = ++tabSeq;
  const c = world.w.chrome({ debugger: world.w.debugger() });
  const exe = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => {
    const name = o.func?.name;
    if (o.target.allFrames && name === 'focusProbe') return [...world.w.docs.keys()].map((fid) => ({ frameId: fid, result: probe.focus?.[fid] ?? [fid === 0 ? -1 : world.w.docs.get(fid).index, -1] }));
    if (name === 'pointProbe') return [{ frameId: o.target.frameIds[0], result: probe.point?.[o.target.frameIds[0]] ?? null }];
    if (name === 'frameRects') return [{ frameId: 0, result: [] }];
    return exe(o);
  };
  globalThis.chrome = c;
  Object.assign(agent, { tabId: world.w.tabId, windowId: 1, trusted: true, overlay: false, lockedTabId: null, approve: null, siteRules: rules });
  resetCallGuard(); resetSnapshots();
  try { return await fn(world); }
  finally { resetCallGuard(); _dialogs.clear(); await detachAll(); globalThis.chrome = old; Object.assign(agent, { tabId: null, windowId: null, trusted: false, overlay: true, siteRules: [] }); }
}
const err = (p) => p.then((r) => `OK ${r.text}`, (e) => `ERR ${e.message}`);
const presses = (w) => w.cdp.filter((c) => c.method === 'Input.dispatchMouseEvent' && c.type === 'mousePressed').length;

test('a frame on a Blocked site is withheld from a snapshot, and gets no runtime', () => withRules([{ host: 'pay.test', rule: 'blocked' }], async ({ w }) => {
  const r = await exec('read_page', {});
  assert.match(r.text, /\[e7\] frame \(cross-origin pay\.test: withheld, the user's Blocked sites list covers pay\.test; not read\)/);
  assert.doesNotMatch(r.text, /Card number|f1e/);
  assert.equal(w.did(6).length, 0, 'no page call in the blocked frame');
  assert.ok(!w.injected.includes(6));
  // Its text is not stitched into get_text or find either.
  const t = await exec('get_text', {});
  assert.doesNotMatch(t.text, /QX-4471/);
  const f = await exec('find', { query: 'Pay' });
  assert.doesNotMatch(f.text, /f\d+e/);
}));

test('a ref or label in a frame that became Blocked is refused before any input', () => withRules([], async ({ w }) => {
  await exec('read_page', {});
  agent.siteRules = [{ host: 'pay.test', rule: 'blocked' }];
  w.reset();
  assert.match(await err(exec('click', { ref: 'f1e2' })), /^ERR Frame f1 is from pay\.test\. pay\.test is on the user's Blocked sites list/);
  assert.equal(presses(w), 0);
  assert.equal(w.did(6, 'click').length, 0);
  // A label only the frame has is not looked for there.
  assert.doesNotMatch(await err(exec('click', { target: 'Card number' })), /^OK/);
  assert.equal(w.did(6, 'labelProbe').length, 0);
  assert.equal(presses(w), 0);
}));

test('a frame on a Read-only site is read, and actions in it are refused', () => withRules([{ host: 'pay.test', rule: 'readonly' }], async ({ w }) => {
  const r = await exec('read_page', {});
  assert.match(r.text, /frame f1 \(cross-origin\): Pay .*read-only \(the user's site rules\)/);
  assert.match(r.text, /\[f1e1\] textbox "Card number"/);
  for (const [name, args] of [['click', { ref: 'f1e2' }], ['type', { ref: 'f1e1', text: '4111' }], ['select_option', { ref: 'f1e3', value: 'France' }], ['click', { target: 'Pay' }]]) {
    assert.match(await err(exec(name, args)), /^ERR Frame f1 is from pay\.test\. pay\.test is Read-only/, name);
  }
  assert.equal(presses(w), 0);
  assert.equal(w.pay?.typed ?? w.docs.get(6).typed, undefined, 'nothing typed');
  // Reading and scrolling it are allowed.
  assert.match(await err(exec('scroll', { ref: 'f1e3' })), /^OK/);
  // A batch with a step in it runs nothing.
  assert.match(await err(exec('batch', { actions: [{ action: 'click', ref: 'e2' }, { action: 'click', ref: 'f1e2' }] })), /^ERR No actions ran: Frame f1/);
  assert.equal(w.did(0, 'click').length + presses(w), 0);
  // run_js in the frame is an action too.
  assert.match(await err(exec('run_js', { code: '1', frame: 'pay.test' })), /^ERR That frame is from pay\.test\. pay\.test is Read-only/);
}));

test('a press the browser would route into a Blocked frame is refused', () => withRules([{ host: 'pay.test', rule: 'blocked' }], async ({ w }) => {
  // The page's own button is not over the frame: clicked as usual.
  assert.match(await err(exec('click', { ref: 'e2' })), /^OK/);
  assert.equal(presses(w), 1);
  w.reset();
}, { probe: {} }).then(() => withRules([{ host: 'pay.test', rule: 'blocked' }], async ({ w }) => {
  // The <iframe> element itself, clicked from the page: the point is in the frame.
  const r = await err(exec('click', { ref: 'e3' }));
  assert.match(r, /^ERR The point \(60, 700\) is on an embedded frame from pay\.test\. pay\.test is on the user's Blocked sites list/);
  assert.equal(presses(w), 0);
}, { probe: { point: { 0: [0, 5, 5] } } })));

test('keys while a Blocked or Read-only frame holds the focus are refused', async () => {
  for (const rule of ['blocked', 'readonly']) {
    await withRules([{ host: 'pay.test', rule }], async ({ w }) => {
      const r = await err(exec('key', { keys: 'Enter' }));
      assert.match(r, /^ERR The keyboard focus is in an embedded frame from pay\.test/, rule);
      assert.equal(w.cdp.filter((c) => c.method === 'Input.dispatchKeyEvent').length, 0);
    }, { probe: { focus: { 0: [-1, 0], 6: [0, -1], 9: [1, -1] } } });
  }
  // Focus on the page itself: keys go.
  await withRules([{ host: 'pay.test', rule: 'blocked' }], async ({ w }) => {
    assert.match(await err(exec('key', { keys: 'Tab' })), /^OK/);
    assert.ok(w.cdp.some((c) => c.method === 'Input.dispatchKeyEvent'));
  });
});

test('chainRule takes the strictest rule of a frame and the frames around it', () => {
  const rule = (u) => (/bank/.test(u) ? { host: 'bank.test', rule: 'blocked' } : /mail/.test(u) ? { host: 'mail.test', rule: 'readonly' } : null);
  const tree = [{ frameId: 0, parentFrameId: -1, url: 'https://bank.test/' }, { frameId: 1, parentFrameId: 0, url: 'https://mail.test/' }, { frameId: 2, parentFrameId: 1, url: 'https://x.test/' }, { frameId: 3, parentFrameId: 0, url: 'https://x.test/' }];
  assert.deepEqual(chainRule(tree, 2, rule), { host: 'mail.test', rule: 'readonly' }, 'inherits from its parent frame');
  assert.equal(chainRule(tree, 3, rule), null, 'the tab itself is not counted here');
});
