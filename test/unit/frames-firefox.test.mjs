// Cross-origin iframes without the DevTools protocol (Firefox, Zen): CAN_DEBUG is
// false, so every click, key and text is made by the page runtime, and for a
// frame that has to happen inside the frame. chrome.debugger does not exist here
// from the moment tools.js loads, which is why this is a file of its own.
// A stand-in browser, not Firefox: it proves where the calls go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDoc, shop } from '../helpers/frames-world.mjs';

const listeners = {};
const ev = (key) => ({ addListener(fn) { (listeners[key] ||= []).push(fn); }, removeListener() {} });
globalThis.chrome = new Proxy({}, { get: (_, ns) => (ns === 'debugger' ? undefined : new Proxy({}, { get: (_, k) => (/^on[A-Z]/.test(k) ? ev(`${String(ns)}.${String(k)}`) : () => Promise.resolve()) })) });
globalThis.navigator ??= { platform: 'MacIntel' };
const { CAN_DEBUG } = await import('../../src/panel/compat.js');
const { exec, agent, detachAll, resetCallGuard, resetSnapshots } = await import('../../src/tools/tools.js');

const fire = (key, d) => (listeners[key] || []).forEach((f) => f(d));
let tabSeq = 500;
async function withWorld(make, fn) {
  const old = globalThis.chrome;
  const world = make();
  world.w.tabId = ++tabSeq;
  const unguards = [];
  const c = world.w.chrome();
  const run = c.scripting.executeScript;
  c.scripting.executeScript = async (o) => { if (o.target.allFrames && o.func?.name !== 'frameProbe') unguards.push(o.target); return run(o); };
  globalThis.chrome = c;
  Object.assign(agent, { tabId: world.w.tabId, windowId: 1, trusted: false, overlay: false, lockedTabId: null, approve: null });
  resetCallGuard(); resetSnapshots();
  try { return await fn({ ...world, unguards }); }
  finally { resetCallGuard(); await detachAll(); globalThis.chrome = old; Object.assign(agent, { tabId: null, windowId: null, overlay: true }); }
}

test('no DevTools protocol in this file', () => assert.equal(CAN_DEBUG, false));

test('Firefox: a click on a frame ref is made by the runtime inside that frame', () => withWorld(shop, async ({ w, top, pay }) => {
  const r0 = await exec('read_page', {});
  assert.match(r0.text, /\[e7\] frame f1 \(cross-origin\): Pay[^\n]*\n  \[f1e1\] textbox "Card number"\n  \[f1e2\] button "Pay"/);
  pay.changed = '\n\nNew text:\n· Paid, thank you';
  top.changed = '\n\nNew text:\n· Order confirmed';
  w.reset();
  const r = await exec('click', { ref: 'f1e2' });
  assert.equal(pay.clicked, 'f1e2');
  assert.deepEqual(w.calls.map((c) => `${c.frameId}:${c.method}`), ['0:begin', '6:click', '0:changeReport']);
  // The frame's page functions are guarded like the page's (dialogs answered, network watched).
  assert.ok(w.did(6, 'click')[0].guarded);
  assert.match(r.text, /^Clicked \[f1e2\] button "Pay"\n\nNew text:\n· Paid, thank you\n\nOutside frame f1:\nNew text:\n· Order confirmed$/);
}));

test('Firefox: type, key, hover, select_option and scroll by frame ref run in the frame', () => withWorld(shop, async ({ w, top, pay }) => {
  await exec('read_page', {});
  w.reset();
  assert.match((await exec('type', { ref: 'f1e1', text: '4242' })).text, /^Typed "4242" into \[f1e1\] textbox "Card number"/);
  assert.equal(pay.typed, '4242');
  assert.match((await exec('key', { ref: 'f1e1', keys: 'Enter' })).text, /^Pressed Enter/);
  assert.equal(pay.keys, 'Enter');
  assert.match((await exec('hover', { ref: 'f1e2' })).text, /^Hovered \[f1e2\] button "Pay"/);
  assert.match((await exec('select_option', { target: 'Country', value: 'France' })).text, /^Selected "France" in \[f1e3\] combobox/);
  assert.match((await exec('scroll', { ref: 'f1e3', view: 'none' })).text, /^Scrolled \[f1e3\] combobox/);
  for (const m of ['type', 'key', 'hover', 'selectOption', 'scroll']) {
    assert.equal(w.did(6, m).length, 1, `${m} ran in the frame`);
    assert.equal(w.did(0, m).length, 0, `${m} did not run in the page`);
  }
  // Keys with no ref: the frame that has focus gets them, not the <iframe> element of the page.
  top.focusKid = 7;
  w.reset();
  await exec('key', { keys: 'Tab' });
  assert.equal(w.did(6, 'key').length, 1);
  assert.equal(w.did(0, 'key').length, 0);
}));

test('Firefox: frames are matched by the frame id the browser gives an element', () => withWorld(() => {
  const s = shop();
  // No child numbers to go by (as in a shadow tree), and two frames of one size: only the id tells them apart.
  s.top.kids = [{ n: 7, path: [-1], fid: 6, host: 'pay.test:8443', src: 'https://pay.test:8443/form', box: [100, 300] }, { n: 8, path: [-1], fid: 12, host: 'chat.test', src: 'https://chat.test/', box: [0, 0] }];
  s.w.remove(9);
  s.w.add(12, 0, makeDoc({ url: 'https://chat.test/', title: 'Chat', lines: [[1, 'button "Start chat"']] }), -1);
  s.pay.index = -1;
  return s;
}, async ({ w }) => {
  const r = await exec('read_page', {});
  assert.match(r.text, /\[e7\] frame f\d \(cross-origin\): Pay[^\n]*\n  \[f\de1\] textbox "Card number"/);
  assert.match(r.text, /\[e8\] frame f\d \(cross-origin\): Chat[^\n]*\n  \[f\de1\] button "Start chat"/);
}));

test('Firefox: a frame that navigated fails closed, and the run\'s end unguards every frame', () => withWorld(shop, async ({ w, unguards }) => {
  await exec('read_page', {});
  await exec('click', { ref: 'f1e2' });
  w.add(6, 0, makeDoc({ url: 'https://pay.test:8443/done', title: 'Paid', lines: [[1, 'h2 "Thank you"'], [2, 'button "Delete card"']] }), 0);
  fire('webNavigation.onCommitted', { tabId: w.tabId, frameId: 6 });
  w.reset();
  await assert.rejects(exec('click', { ref: 'f1e2' }), /Ref f1e2 is stale: frame f1 navigated or left the page/);
  assert.equal(w.did(6).length, 0);
  await detachAll();
  assert.deepEqual(unguards, [{ tabId: w.tabId, allFrames: true }]);
}));
