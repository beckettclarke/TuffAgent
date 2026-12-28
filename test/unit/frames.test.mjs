// Cross-origin iframes: reading them into a snapshot, routing actions into them,
// window coordinates for trusted input, and refs that fail closed when a frame
// navigates. The browser is a stand-in (frames-world.mjs); the real one is driven
// by the frame-form replay (e2e/replays/frame-form.mjs).
import { listeners } from '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDoc, makeWorld, shop, net } from '../helpers/frames-world.mjs';

const { exec, agent, detachAll, resetCallGuard, resetSnapshots, _dialogs } = await import('../../src/tools/tools.js');
const { FRAMES, FRAME_LINE, matchFrames, frameBlock, frameBudget, refPrefix } = await import('../../src/tools/frames.js');

const fire = (key, d) => (listeners[key] || []).forEach((f) => f(d));
let tabSeq = 100;
// Each test gets its own tab id, so nothing one test learned about frames leaks into the next.
async function withWorld(make, { trusted = true } = {}, fn) {
  const old = globalThis.chrome;
  const world = make();
  world.w.tabId = ++tabSeq;
  globalThis.chrome = world.w.chrome({ debugger: world.w.debugger() });
  Object.assign(agent, { tabId: world.w.tabId, windowId: 1, trusted, overlay: false, lockedTabId: null, approve: null });
  resetCallGuard(); resetSnapshots();
  try { return await fn(world); }
  finally { resetCallGuard(); _dialogs.clear(); await detachAll(); globalThis.chrome = old; Object.assign(agent, { tabId: null, windowId: null, trusted: false, overlay: true }); }
}
const mouse = (w) => w.cdp.filter((c) => c.method === 'Input.dispatchMouseEvent');

test('a page with no cross-origin frame costs one page call and no frame lookups', () => withWorld(() => {
  const s = shop();
  s.top.kids = [];
  return s;
}, {}, async ({ w }) => {
  const r = await exec('read_page', {});
  assert.match(r.text, /\[e3\] button "Place order"/);
  assert.equal(w.calls.length, 1, 'only the snapshot');
  assert.equal(w.lookups + w.probes, 0, 'no frame tree, no probe');
  assert.deepEqual(w.injected, []);
  w.reset();
  await exec('click', { ref: 'e2' });
  assert.equal(w.lookups + w.probes, 0);
  assert.ok(!w.calls.some((c) => ['labelProbe', 'frames', 'frameBox', 'activeFrame'].includes(c.method)), 'no frame bookkeeping calls either');
}));

test('read_page writes a cross-origin frame in place, with refs that name the frame', () => withWorld(shop, {}, async ({ w }) => {
  const r = await exec('read_page', {});
  assert.match(r.text, /\[e7\] frame f1 \(cross-origin\): Pay — https:\/\/pay\.test:8443\/form; its refs start with f1\n  \[f1e1\] textbox "Card number"\n  \[f1e2\] button "Pay"/);
  assert.doesNotMatch(r.text, /contents hidden/, 'the placeholder line is replaced');
  // The frame sits where it is on the page, between the lines around it.
  assert.ok(r.text.indexOf('[e3] button') < r.text.indexOf('frame f1') && r.text.indexOf('frame f1') < r.text.indexOf('advertisement'));
  // The runtime went into the form's frame only: never into the advertisement.
  assert.deepEqual(w.injected, [6]);
  assert.match(r.text, /\[e9\] frame \(cross-origin ads\.test: advertisement, not read\)/);
  assert.equal(w.did(9).length, 0);
  // Read again: the frame is known, so nothing is matched or injected a second time.
  w.reset();
  const again = await exec('read_page', {});
  assert.match(again.text, /\[f1e2\] button "Pay"/);
  assert.equal(w.lookups + w.probes, 0);
  assert.deepEqual(w.injected, []);
  assert.deepEqual(w.calls.map((c) => `${c.frameId}:${c.method}`), ['0:snapshot', '6:snapshot']);
}));

test('trusted click on a frame ref: the point is sent in window coordinates, after the mouse is seen to arrive', () => withWorld(shop, {}, async ({ w, top, pay }) => {
  await exec('read_page', {});
  pay.changed = '\n\nNew text:\n· Paid, thank you';
  top.changed = '\n\nNew text:\n· Order confirmed';
  w.reset();
  const r = await exec('click', { ref: 'f1e2' });
  // The frame's content box starts at (100, 300); the button's point in the frame is (20, 30).
  const sent = mouse(w);
  assert.deepEqual([...new Set(sent.map((e) => `${e.x},${e.y}`))], ['120,330']);
  assert.deepEqual(sent.map((e) => e.type), ['mouseMoved', 'mouseMoved', 'mousePressed', 'mouseReleased']);
  // Order: aim in the frame, place it in the window, check the mouse got there, then press.
  const order = w.calls.map((c) => `${c.frameId}:${c.method}`);
  assert.ok(order.indexOf('6:point') < order.indexOf('0:frameBox') && order.indexOf('0:frameBox') < order.indexOf('6:pointerAt'));
  assert.deepEqual(w.did(0, 'frameBox')[0].args[0], { ref: 'e7', x: 20, y: 30 });
  assert.deepEqual(w.did(6, 'pointerAt')[0].args[0], { x: 20, y: 30, wait: 60 });
  assert.equal(w.did(0, 'point').length, 0, 'the page itself is never asked for the frame\'s element');
  // What changed: in the frame, then on the page around it.
  assert.match(r.text, /^Clicked \[f1e2\] button "Pay"\n\nNew text:\n· Paid, thank you\n\nOutside frame f1:\nNew text:\n· Order confirmed/);
}));

test('an action in a frame waits for the requests that frame started before reporting', () => withWorld(shop, {}, async ({ w, pay }) => {
  await exec('read_page', {});
  assert.equal(typeof net.onBeforeRequest, 'function', 'frame requests are followed once a frame has been read');
  // The frame posts the form: the answer, and the text it brings, come 150 ms after the click.
  w.onCdp = (method, p) => {
    if (p.type !== 'mouseReleased') return;
    net.onBeforeRequest({ tabId: w.tabId, frameId: 6, requestId: '77', url: 'https://pay.test:8443/charge?id=1' });
    setTimeout(() => { pay.changed = '\n\nNew text:\n· Payment accepted'; net.onCompleted({ tabId: w.tabId, frameId: 6, requestId: '77' }); }, 150);
  };
  const r = await exec('click', { ref: 'f1e2' });
  assert.match(r.text, /^Clicked \[f1e2\] button "Pay"\n\nNew text:\n· Payment accepted/);
  // A request of the page itself is the DevTools protocol's to report, not this listener's.
  net.onBeforeRequest({ tabId: w.tabId, frameId: 0, requestId: '78', url: 'https://shop.test/ping' });
  w.onCdp = null;
  const t0 = performance.now();
  await exec('click', { ref: 'e2' });
  assert.ok(performance.now() - t0 < 1500, 'a page request seen here does not hold the settle');
}));

test('scan: the page\'s readable frames as handles, without a snapshot', () => withWorld(shop, {}, async ({ w }) => {
  // Reached through a snapshot-free path: a label that only a frame has, after scan named the frame.
  const { _frames } = await import('../../src/tools/tools.js');
  const got = await _frames.scan(w.tabId);
  assert.deepEqual(got.map((f) => [f.prefix, f.frameId, f.url]), [['f1', 6, 'https://pay.test:8443/form']]);
  assert.deepEqual(w.injected, [6], 'the advertisement frame is not touched');
  assert.equal(w.did(0, 'snapshot').length, 0);
  assert.match((await exec('click', { target: 'Card number' })).text, /^Clicked \[f1e1\] textbox "Card number"/);
}));

test('a frame the mouse does not reach is clicked through the page runtime, and the result says so', () => withWorld(shop, {}, async ({ w, pay }) => {
  await exec('read_page', {});
  pay.pointerOk = false;
  w.reset();
  const r = await exec('click', { ref: 'f1e2' });
  assert.ok(!mouse(w).some((e) => e.type === 'mousePressed'), 'nothing is pressed at a point the frame never saw');
  assert.equal(pay.clicked, 'f1e2');
  assert.match(r.text, /^Clicked \[f1e2\] button "Pay" — the browser's mouse did not reach that point of the frame, so the click was sent to the element itself \(untrusted\)/);
}));

test('a frame covered by the page at that point is clicked through the page runtime', () => withWorld(shop, {}, async ({ w, top, pay }) => {
  await exec('read_page', {});
  top.kids[0].covered = '[e5] div "Cookie banner"';
  w.reset();
  const r = await exec('click', { ref: 'f1e2' });
  assert.equal(mouse(w).length, 0);
  assert.equal(pay.clicked, 'f1e2');
  assert.match(r.text, /the page covers that part of the frame with \[e5\] div "Cookie banner", so the click was sent to the element itself/);
}));

test('a frame in a frame: every level adds its offset and scale', () => withWorld(() => {
  const s = shop();
  // The payment frame holds a second frame (id 8), drawn at 80% size at (30, 50) in it.
  s.pay.kids = [{ n: 9, index: 0, host: 'vault.test', src: 'https://vault.test/', box: [30, 50, 0.8, 0.8] }];
  s.w.add(8, 6, makeDoc({ url: 'https://vault.test/', title: 'Vault', lines: [[1, 'button "Confirm"', [10, 20]]], labels: { Confirm: 'exact' } }), 0);
  return s;
}, {}, async ({ w }) => {
  const r = await exec('read_page', {});
  assert.match(r.text, /\[e7\] frame f1 \(cross-origin\)[^\n]*\n(?:  [^\n]*\n)*  \[f1e9\] frame f2 \(cross-origin\): Vault[^\n]*\n    \[f2e1\] button "Confirm"/);
  w.reset();
  await exec('click', { ref: 'f2e1' });
  // (10, 20) in the vault → 30 + 10×0.8, 50 + 20×0.8 = (38, 66) in the payment frame → +(100, 300) in the window.
  assert.deepEqual(w.did(6, 'frameBox')[0].args[0], { ref: 'f1e9', x: 10, y: 20 });
  assert.deepEqual(w.did(0, 'frameBox')[0].args[0], { ref: 'e7', x: 38, y: 66 });
  assert.deepEqual(mouse(w).at(-1), { method: 'Input.dispatchMouseEvent', type: 'mouseReleased', x: 138, y: 366, button: 'left', buttons: 0, clickCount: 1, modifiers: 0 });
}));

test('a label goes to a frame only when the page has no exact match for it', () => withWorld(shop, {}, async ({ w }) => {
  await exec('read_page', {});
  w.reset();
  // "Help" is the page's own button: the frame is not even asked.
  await exec('click', { target: 'Help' });
  assert.equal(w.did(6).length, 0);
  assert.equal(w.did(0, 'point').length, 1);
  w.reset();
  // "Pay" is only a partial match on the page ("Place order … Pay later") and exact in the frame.
  const r = await exec('click', { target: 'Pay' });
  assert.match(r.text, /^Clicked \[f1e2\] button "Pay"/);
  assert.equal(w.did(0, 'point').length, 0);
  w.reset();
  // Nothing on the page, exact in the frame.
  await exec('type', { target: 'Card number', text: '4242' });
  assert.equal(w.did(6, 'prepField').length, 1);
  assert.equal(w.did(0, 'prepField').length, 0);
}));

test('a frame that navigated gets a new name; refs to its old document fail before anything is sent', () => withWorld(shop, {}, async ({ w }) => {
  await exec('read_page', {});
  // The frame loads another document.
  w.add(6, 0, makeDoc({ url: 'https://pay.test:8443/done', title: 'Paid', lines: [[1, 'h2 "Thank you"'], [2, 'button "Delete card"']], labels: {} }), 0);
  fire('webNavigation.onCommitted', { tabId: w.tabId, frameId: 6 });
  w.reset();
  // f1e2 was "Pay"; the new document's second ref is "Delete card". It must not be clicked.
  await assert.rejects(exec('click', { ref: 'f1e2' }), /Ref f1e2 is stale: frame f1 navigated or left the page\. Nothing was done\./);
  assert.equal(w.did(6).length + mouse(w).length, 0, 'nothing reaches the frame, and no input is sent');
  assert.ok(!w.calls.some((c) => c.method === 'point' || c.method === 'click'));
  await assert.rejects(exec('batch', { actions: [{ action: 'click', ref: 'e2' }, { action: 'click', ref: 'f1e2' }] }), /No actions ran: f1e2 is not on the page right now/);
  const r = await exec('read_page', {});
  assert.match(r.text, /\[e7\] frame f2 \(cross-origin\): Paid[^\n]*\n  \[f2e1\] h2 "Thank you"\n  \[f2e2\] button "Delete card"/);
  await assert.rejects(exec('click', { ref: 'f1e2' }), /frame f1 navigated or left the page, and frame f2 is in its place/);
}));

test('an action that sends its frame to a new document returns that document, under a new name', () => withWorld(shop, {}, async ({ w, top }) => {
  await exec('read_page', {});
  top.changed = '\n\nNew text:\n· Details received';
  w.onCdp = (method, p) => {
    if (method !== 'Input.dispatchMouseEvent' || p.type !== 'mouseReleased') return;
    fire('webNavigation.onBeforeNavigate', { tabId: w.tabId, frameId: 6 });
    w.add(6, 0, makeDoc({ url: 'https://pay.test:8443/step2', title: 'Step two', lines: [[1, 'h2 "Confirm"'], [2, 'button "Finish"']] }), 0);
    fire('webNavigation.onCommitted', { tabId: w.tabId, frameId: 6 });
    fire('webNavigation.onDOMContentLoaded', { tabId: w.tabId, frameId: 6 });
  };
  const r = await exec('click', { ref: 'f1e2' });
  assert.match(r.text, /Frame f1 navigated → Step two — https:\/\/pay\.test:8443\/step2 \(now frame f2; f1 refs are stale\)\n\nFrame now:\n\[f2e1\] h2 "Confirm"\n\[f2e2\] button "Finish"/);
  assert.match(r.text, /Outside frame f1:\nNew text:\n· Details received/);
  assert.doesNotMatch(r.text, /Page navigated/, 'the page itself stayed');
  w.onCdp = null;
  w.reset();
  assert.match((await exec('click', { ref: 'f2e2' })).text, /^Clicked \[f2e2\] button "Finish"/);
}));

test('a frame\'s document going during the action is reported whichever is noticed first, the failed call or the navigation', () => withWorld(shop, {}, async ({ w }) => {
  await exec('read_page', {});
  // The old document is torn down first (page calls to it fail), and the navigation events arrive a moment later.
  w.onCdp = (method, p) => {
    if (p.type !== 'mouseReleased') return;
    fire('webNavigation.onBeforeNavigate', { tabId: w.tabId, frameId: 6 });
    const next = makeDoc({ url: 'https://pay.test:8443/step2', title: 'Step two', lines: [[1, 'button "Finish"']] });
    w.remove(6);
    setTimeout(() => {
      w.add(6, 0, next, 0);
      fire('webNavigation.onCommitted', { tabId: w.tabId, frameId: 6 });
      fire('webNavigation.onDOMContentLoaded', { tabId: w.tabId, frameId: 6 });
    }, 120);
  };
  const r = await exec('click', { ref: 'f1e2' });
  assert.match(r.text, /^Clicked \[f1e2\] button "Pay"\n\nFrame f1 navigated → Step two[^\n]*\(now frame f2; f1 refs are stale\)\n\nFrame now:\n\[f2e1\] button "Finish"$/);
  assert.doesNotMatch(r.text, /started loading/, 'the frame that just arrived is not reported as leaving');
}));

test('a frame the action took off the page is reported as gone', () => withWorld(shop, {}, async ({ w, top }) => {
  await exec('read_page', {});
  top.changed = '\n(1 element left the screen)';
  // "Accept" in a consent frame: the page removes the frame.
  w.onCdp = (method, p) => { if (p.type === 'mouseReleased') { w.remove(6); top.kids = top.kids.filter((k) => k.n !== 7); } };
  const r = await exec('click', { ref: 'f1e2' });
  assert.match(r.text, /^Clicked \[f1e2\] button "Pay"\n\nOutside frame f1:\n\(1 element left the screen\)\n\nFrame f1 left the page; f1 refs are stale\.$/);
  await assert.rejects(exec('click', { ref: 'f1e2' }), /Ref f1e2 is stale/);
}));

test('a frame that is removed, and a page that navigates, leave no usable frame refs', () => withWorld(shop, {}, async ({ w }) => {
  await exec('read_page', {});
  // The page takes the frame out: the first call to it finds nothing there …
  w.remove(6);
  await assert.rejects(exec('click', { ref: 'f1e2' }), /Page is navigating; try again\./);
  assert.equal(mouse(w).length, 0);
  // … and from then on its refs are known to be stale.
  w.reset();
  await assert.rejects(exec('click', { ref: 'f1e2' }), /Ref f1e2 is stale: frame f1 navigated or left the page/);
  assert.equal(w.did(6).length, 0);
  fire('webNavigation.onCommitted', { tabId: w.tabId, frameId: 0 });
  w.reset();
  await assert.rejects(exec('click', { ref: 'f1e2' }), /Ref f1e2 is stale or unknown: no frame f1 is known in this tab/);
  // Nothing is sent to the page; the only page calls read the screen for the error (screenAfterMiss).
  assert.deepEqual([...new Set(w.calls.map((c) => c.method))].filter((m) => !['snapshot', 'frames', 'frameInfo'].includes(m)), [], JSON.stringify(w.calls.map((c) => c.method)));
  assert.equal(mouse(w).length, 0);
}));

test('batch: frame refs are checked in their own documents and run there', () => withWorld(shop, {}, async ({ w, pay }) => {
  await exec('read_page', {});
  w.reset();
  await assert.rejects(exec('batch', { actions: [{ action: 'click', ref: 'f1e2' }, { action: 'click', ref: 'f1e44' }] }), /No actions ran: f1e44 is not on the page right now/);
  assert.equal(mouse(w).length, 0);
  assert.deepEqual(w.did(6, 'refsGone')[0].args[0], ['f1e2', 'f1e44']);
  const r = await exec('batch', { actions: [{ action: 'select_option', ref: 'f1e3', value: 'France' }, { action: 'click', ref: 'e2' }, { action: 'click', ref: 'f1e2' }] });
  assert.match(r.text, /Ran 3 of 3 actions[\s\S]*1\. Selected "France" in \[f1e3\] combobox[\s\S]*2\. Clicked \[e2\] button "Help"[\s\S]*3\. Clicked \[f1e2\] button "Pay"/);
  assert.equal(pay.value.f1e3, 'France');
}));

test('find, get_text, wait and expect read the frame\'s text with the page\'s', () => withWorld(shop, {}, async ({ w, pay }) => {
  await exec('read_page', {});
  const found = await exec('find', { query: 'Pay' });
  assert.match(found.text, /\[f1e2\] button "Pay"/);
  const none = await exec('find', { query: 'Help' });
  assert.equal(none.text, '[e2] button "Help"', 'a match on the page alone reads as before');
  const hit = await exec('get_text', { query: 'reference' });
  assert.match(hit.text, /^Shop — https:\/\/shop\.test\/checkout\n\nIn frame f1 \(Pay — https:\/\/pay\.test:8443\/form\):\n1 matching line for "reference":\n» Your reference is QX-4471$/);
  const all = await exec('get_text', {});
  assert.match(all.text, /Order total \$20\n\n--- frame f1 \(Pay — https:\/\/pay\.test:8443\/form\) ---\nCard number\nYour reference is QX-4471$/);
  assert.equal((await exec('wait', { text: 'QX-4471', timeout_ms: 500 })).text, 'Found "QX-4471"');
  assert.match((await exec('wait', { text: 'nowhere to be seen', timeout_ms: 300 })).text, /^Timed out waiting for/);
  // expect.text_landed: text that appears in the frame after the click counts, text already there does not.
  w.onCdp = (method, p) => { if (p.type === 'mouseReleased') pay.text += '\nPayment accepted'; };
  const r = await exec('click', { ref: 'f1e2', expect: { text_landed: 'Payment accepted' } });
  assert.match(r.text, /Expectations met: text_landed \("Payment accepted" newly appeared\)/);
  w.onCdp = null;
  const pre = await exec('click', { ref: 'e2', expect: { text_landed: 'QX-4471' } });
  assert.match(pre.text, /already present before the action/);
}));

test('typing into a frame: trusted keys when the frame has focus, the page runtime when it has not', () => withWorld(shop, {}, async ({ w, top, pay }) => {
  await exec('read_page', {});
  // prepField focused the field: the page's active element is the frame.
  top.focusKid = 7;
  w.onCdp = (method, p) => { if (method === 'Input.dispatchKeyEvent' && p.type === 'keyDown') pay.typed = (pay.typed || '') + p.text; };
  w.reset();
  const r = await exec('type', { ref: 'f1e1', text: '4242' });
  assert.match(r.text, /^Typed "4242" into \[f1e1\] textbox "Card number"/);
  assert.equal(w.cdp.filter((c) => c.type === 'keyDown').length, 4);
  assert.ok(!pay.synthetic);
  assert.equal(w.did(6, 'fieldState').length, 1, 'read back in the frame');
  // Focus stayed on the page: keys would land there, so none are sent.
  top.focusKid = null; pay.typed = undefined;
  w.reset();
  const s = await exec('type', { ref: 'f1e1', text: '1881' });
  assert.equal(w.cdp.filter((c) => c.method === 'Input.dispatchKeyEvent' || c.method === 'Input.insertText').length, 0);
  assert.equal(pay.typed, '1881');
  assert.match(s.text, /^Typed "1881" into \[f1e1\] textbox "Card number" \(the frame did not take keyboard focus, so the text was set with untrusted input\)/);
  // Keys with no ref go to whatever has focus: a frame, and it reports what they changed.
  top.focusKid = 7; pay.changed = '\n\nNew text:\n· Card saved';
  w.onCdp = null;
  w.reset();
  const k = await exec('key', { keys: 'Enter' });
  assert.match(k.text, /^Pressed Enter\n\nNew text:\n· Card saved/);
  assert.equal(w.did(6, 'keyPrep').length, 1);
}));

test('hover, select_option, scroll and an element screenshot crop route by frame ref', () => withWorld(shop, {}, async ({ w, pay }) => {
  await exec('read_page', {});
  w.reset();
  assert.match((await exec('hover', { ref: 'f1e2' })).text, /^Hovered \[f1e2\] button "Pay"/);
  assert.deepEqual(mouse(w).map((e) => [e.type, e.x, e.y]), [['mouseMoved', 120, 330]]);
  assert.match((await exec('select_option', { ref: 'f1e3', value: 'France' })).text, /^Selected "France" in \[f1e3\] combobox/);
  assert.equal(pay.value.f1e3, 'France');
  w.reset();
  assert.match((await exec('scroll', { ref: 'f1e3', view: 'none' })).text, /^Scrolled \[f1e3\] combobox "Country"[^\n]* into view/);
  // … and the part of the frame that holds it is brought into the window.
  assert.deepEqual(w.did(0, 'frameBox')[0].args[0], { ref: 'e7', x: 40, y: 60 });
  // Text the page doesn't have is looked for in its frames.
  assert.match((await exec('scroll', { text: 'QX-4471', view: 'none' })).text, /^Found "QX-4471"/);
}));

test('a view lists at most FRAMES.MAX frames; the rest say how to reach them', () => withWorld(() => {
  const s = shop();
  s.top.kids = [];
  s.w.remove(6); s.w.remove(9);
  for (let i = 0; i < FRAMES.MAX + 2; i++) {
    s.top.kids.push({ n: 20 + i, index: i, host: `w${i}.test`, src: `https://w${i}.test/`, box: [0, 100 * i], off: i === 0 });
    s.w.add(30 + i, 0, makeDoc({ url: `https://w${i}.test/`, title: `Widget ${i}`, lines: [[1, `button "Go ${i}"`]] }), i);
  }
  return s;
}, {}, async ({ w }) => {
  const r = await exec('read_page', {});
  assert.equal((r.text.match(/frame f\d+ \(cross-origin\)/g) || []).length, FRAMES.MAX);
  assert.equal((r.text.match(/not read, over the 8-frame limit; scroll to it and read_page with viewport_only/g) || []).length, 2);
  // What is on screen is read first: the off-screen frame is one of the two left out.
  assert.match(r.text, /\[e20\] frame \(cross-origin w0\.test: not read, over the 8-frame limit[^\n]*\) ·off/);
  assert.equal(w.injected.length, FRAMES.MAX);
}));

test('matchFrames: child number, a path through same-origin frames, a shadow-tree frame by size, Firefox by id', () => {
  const tree = [{ frameId: 0, parentFrameId: -1, url: 'https://a.test/' }, { frameId: 4, parentFrameId: 0, url: 'https://b.test/x' }, { frameId: 5, parentFrameId: 0, url: 'https://a.test/inner' },
    { frameId: 6, parentFrameId: 5, url: 'https://c.test/' }, { frameId: 7, parentFrameId: 0, url: 'https://d.test/' }, { frameId: 8, parentFrameId: 0, url: 'https://d.test/' }];
  const probe = [[0, [-1, 1200, 800]], [4, [0, 300, 200]], [5, [1, 500, 400]], [6, [0, 250, 80]], [7, [-1, 320, 90]], [8, [-1, 320, 90]]].map(([frameId, result]) => ({ frameId, result }));
  const list = [
    { ref: 'e1', path: [0], w: 300, h: 200, src: 'https://b.test/x' },
    { ref: 'e2', path: [1, 0], w: 250, h: 80, src: 'https://c.test/' },     // inside the same-origin frame 5
    { ref: 'e3', path: [-1], w: 320, h: 90, src: 'https://d.test/' },       // two shadow-tree frames of one size and address:
    { ref: 'e4', path: [-1], w: 320, h: 91, src: 'https://d.test/' },       // neither can be told from the other
  ];
  assert.deepEqual([...matchFrames(list, tree, probe)], [['e1', 4], ['e2', 6]]);
  // One shadow-tree frame of that size is matched.
  assert.deepEqual([...matchFrames([list[2]], tree.slice(0, 5), probe)], [['e3', 7]]);
  // Firefox says which frame an element is.
  assert.deepEqual([...matchFrames([{ ref: 'e9', path: [-1], w: 1, h: 1, src: '', fid: 8 }], tree, probe)], [['e9', 8]]);
  assert.deepEqual([...matchFrames(list, null, null)], []);
});

test('frame lines: the pattern, the written block and its size', () => {
  const line = (s) => [...s.matchAll(FRAME_LINE)].map((m) => [m[1], m[2], m[3], m[4] || '']);
  assert.deepEqual(line('[e7] frame (cross-origin localhost:5173: contents hidden; run_js frame:"localhost:5173" or screenshot) ·off'), [['', 'e7', ' localhost:5173', ' ·off']]);
  assert.deepEqual(line('  [f1e9] frame (cross-origin: contents hidden; run_js frame:"" or screenshot)'), [['  ', 'f1e9', '', '']]);
  assert.deepEqual(line('[e9] frame (cross-origin ads.test: advertisement, not read)'), []);
  assert.deepEqual(line('A page that prints "[e7] frame (cross-origin x: contents hidden; …" mid-line'), []);
  const block = frameBlock('', 'e7', { prefix: 'f3' }, 'Pay — https://pay.test/\nviewport 400×300, scroll 120/480\nfocused: [f3e1] textbox "Card"\n\n[f3e1] textbox "Card"\n- item', ' ·off');
  assert.equal(block, '[e7] frame f3 (cross-origin): Pay — https://pay.test/; scroll 120/480; its refs start with f3 ·off\n  focused: [f3e1] textbox "Card"\n  [f3e1] textbox "Card"\n  - item');
  assert.equal(frameBudget(24000), 8000);
  assert.equal(frameBudget(5000), 2000);
  assert.equal(frameBudget(1000), 1200);
  assert.equal(refPrefix('f12e3'), 'f12');
  assert.equal(refPrefix('[f2e9]'), 'f2');
  assert.equal(refPrefix('e3'), null);
  assert.equal(refPrefix('Pay'), null);
});

test('upload takes frame refs for synthetic attachment and rejects stale frame refs before input', () => withWorld(shop, {}, async ({ w, top, pay }) => {
  pay.lines.push([4, 'input "Receipt" type="file"', [30, 80]]);
  await exec('read_page', {});
  pay.changed = '\n\nNew text:\n· Receipt attached';
  top.changed = '\n\nNew text:\n· Ready to submit';
  w.reset();
  const r = await exec('upload', { ref: 'f1e4', content: 'receipt-bytes', filename: 'receipt.txt' });
  assert.equal(pay.uploadTarget, 'f1e4');
  assert.deepEqual(pay.uploaded, { token: 'tok-f1e4', name: 'receipt.txt', content: 'receipt-bytes' });
  assert.equal(w.did(0, 'findFileInput').length, 0, 'top frame is not searched for a frame ref');
  assert.match(r.text, /Attached "receipt\.txt".*Receipt attached.*Outside frame f1:\nNew text:\n· Ready to submit/s);
  await assert.rejects(exec('upload', { ref: 'f9e1', content: 'x', filename: 'x.txt' }), /stale or unknown: no frame f9/);
}));

test('reorder takes frame refs, routes plan/drag/status into the frame, and rejects mixed frames', () => withWorld(shop, {}, async ({ w, pay }) => {
  await exec('read_page', {});
  w.reset();
  {
    const r = await exec('reorder', { order: ['f1e2', 'f1e1'] });
    assert.deepEqual(pay.reordered, ['f1e2', 'f1e1']);
    assert.equal(w.did(0, 'reorderPlan').length, 0, 'top frame is not asked for a frame reorder');
    assert.equal(w.did(6, 'reorderPlan').length, 1);
    assert.equal(w.did(6, 'dragPoints').length, 1);
    assert.equal(w.did(6, 'reorderStatus').length, 1);
    assert.match(r.text, /Reordered list with 1 sequential drag.*f1e2 \| f1e1/s);
    await assert.rejects(exec('reorder', { order: ['f1e1', 'e2'] }), /same document/);
    await assert.rejects(exec('reorder', { order: ['e2', 'f1e1'] }), /same document/);
    await assert.rejects(exec('reorder', { order: ['f9e1', 'f9e2'] }), /stale or unknown: no frame f9/);
  }
}));

test('drag_paths wires a drawing in a frame by refs, and refuses mixed frames or measured points there', () => withWorld(shop, {}, async ({ w }) => {
  await exec('read_page', {});
  w.reset();
  await assert.rejects(exec('drag_paths', { paths: [{ ref: 'f1e1', to_ref: 'e2' }] }), /All ends must be in the same document/);
  await assert.rejects(exec('drag_paths', { paths: [{ ref: 'f1e1', to_x: 5, to_y: 6 }] }), /need a ref at both ends/);
  assert.equal(w.did(6, 'dragPoints').length, 0);
}));

test('wait stable watches text streaming into a cross-origin frame and reports what arrived there', () => withWorld(shop, {}, async ({ w, top, pay }) => {
  await exec('read_page', {});
  const now = Date.now();
  top.api.waitFor = () => ({ ok: true, moved: false, ms: 1200, quietMs: 1200, busy: '', actedAt: now - 500 });
  top.api.arrived = () => ({ text: 'Nothing new has appeared since your last action on this page.', blocks: 0 });
  const frameScript = [
    { ok: true, moved: false, ms: 1200, quietMs: 1200, busy: 'spinner', actedAt: now - 200 },
    { ok: true, moved: true, ms: 2400, quietMs: 1200, busy: '', actedAt: now - 200 },
  ];
  pay.api.waitFor = () => frameScript.shift();
  pay.api.arrived = () => ({ text: 'Arrived since your last action on this page:\nAuthorization approved: #8842', blocks: 1 });
  w.reset();
  const r = await exec('wait', { stable: true });
  assert.equal(w.did(6, 'waitFor').length, 2, 'watched the frame again while it was busy');
  assert.equal(w.did(6, 'arrived').length, 1);
  assert.match(r.text, /^Text stopped arriving/);
  assert.match(r.text, /In frame f1:\nArrived since your last action on this page:\nAuthorization approved: #8842/);
  assert.equal(r.metrics.wait_blocks, 1);
}));

test('a cookie banner in a frame from another site is cleared inside that frame', () => withWorld(() => {
  const w = makeWorld();
  const top = w.add(0, -1, makeDoc({
    url: 'https://news.test/', title: 'News', size: [1200, 800],
    lines: [[1, 'h1 "Today"']],
    kids: [{ n: 7, index: 0, host: 'cdn.privacy-mgmt.test', src: 'https://cdn.privacy-mgmt.test/msg', box: [0, 0] }],
    text: 'Today',
  }));
  const sp = w.add(6, 0, makeDoc({ url: 'https://cdn.privacy-mgmt.test/msg', title: 'SP Consent Message', lines: [[1, 'button "Accept"'], [2, 'button "Reject all"']] }), 0);
  top.api.opening = () => ({ consentMs: 1, watched: 0, consent: { id: 'sourcepoint', name: 'Sourcepoint', frame: `[${top.prefix}e7] iframe "SP Consent Message"`, frameRef: `${top.prefix}e7` }, snapshot: top.api.snapshot() });
  sp.api.consentScan = () => ({ id: 'sourcepointframe', name: 'Sourcepoint', pick: 'reject', ref: `${sp.prefix}e2`, label: 'Reject all' });
  sp.api.consentNext = () => ({ gone: true });
  return { w, top, sp };
}, { trusted: false }, async ({ w, top, sp }) => {
  const { initialView } = await import('../../src/tools/tools.js');
  const keep = agent.consent;
  agent.consent = 'reject';
  try {
    // Once dismissed inside the frame, the banner iframe leaves the page so the
    // fresh post-dismissal snapshot no longer lists it.
    const origClick = sp.api.click;
    sp.api.click = (t) => { top.kids = []; return origClick(t); };
    const r = await initialView({ tabId: w.tabId, vision: false });
    assert.equal(sp.clicked, `${sp.prefix}e2`);
    assert.match(r.text, /^Cookie banner \(Sourcepoint, in a frame\) dismissed: clicked “Reject all”\./);
    assert.doesNotMatch(r.text, /SP Consent Message/);
  } finally { agent.consent = keep; }
}));

test('TrustArc: Manage Preferences on the page opens a cross-origin settings frame and clicks Required Only inside it', () => withWorld(() => {
  const w = makeWorld();
  const top = w.add(0, -1, makeDoc({
    url: 'https://shop.test/', title: 'Shop', size: [1200, 800],
    lines: [[1, 'h1 "Catalog"'], [2, 'button "Manage Preferences"'], [3, 'button "Accept All"']],
    kids: [],
    text: 'Catalog',
  }));
  const pref = makeDoc({
    url: 'https://consent-pref.trustarc.com/pref', title: 'TrustArc Cookie Consent Manager',
    lines: [[1, 'button "Required Only"'], [2, 'button "Submit Preferences"']],
  });
  top.api.opening = () => ({ consentMs: 1, watched: 0, consent: { id: 'trustarc', name: 'TrustArc', pick: 'manage', ref: 'e2', label: 'Manage Preferences' } });
  const origClick = top.api.click;
  top.api.click = (t) => {
    // Clicking Manage Preferences mounts the cross-origin TrustArc settings iframe.
    top.kids = [{ n: 9, index: 0, host: 'consent-pref.trustarc.com', src: 'https://consent-pref.trustarc.com/pref', box: [100, 100] }];
    w.add(8, 0, pref, 0);
    return origClick(t);
  };
  let topCleared = false;
  top.api.consentNext = ({ after }) => (after === 'manage' ? { frame: '[e9] iframe "TrustArc Cookie Consent Manager"', frameRef: 'e9' } : { gone: topCleared });
  pref.api.consentScan = ({ layer2 }) => (layer2 ? { id: 'trustarcframe', name: 'TrustArc', pick: 'reject', ref: `${pref.prefix}e1`, label: 'Required Only' } : null);
  const origPrefClick = pref.api.click;
  pref.api.click = (t) => { topCleared = true; top.kids = []; top.lines = [[1, 'h1 "Catalog"']]; return origPrefClick(t); };
  pref.api.consentNext = () => ({ gone: true });
  return { w, top, pref };
}, { trusted: false }, async ({ w, top, pref }) => {
  const { initialView } = await import('../../src/tools/tools.js');
  const keep = agent.consent;
  agent.consent = 'reject';
  try {
    const r = await initialView({ tabId: w.tabId, vision: false });
    assert.equal(top.clicked, 'e2');
    assert.equal(pref.clicked, `${pref.prefix}e1`);
    assert.match(r.text, /^Cookie banner \(TrustArc, in a frame\) dismissed: clicked “Manage Preferences”, then “Required Only”\./);
  } finally { agent.consent = keep; }
}));

test('TrustArc: when the settings frame has toggles on and only Close, backs out and leaves the banner', () => withWorld(() => {
  const w = makeWorld();
  const top = w.add(0, -1, makeDoc({
    url: 'https://shop.test/', title: 'Shop', size: [1200, 800],
    lines: [[1, 'h1 "Catalog"'], [2, 'button "Manage Preferences"'], [3, 'button "Accept All"']],
    kids: [],
    text: 'Catalog',
  }));
  const pref = makeDoc({
    url: 'https://consent-pref.trustarc.com/pref', title: 'TrustArc Cookie Consent Manager',
    lines: [[1, 'button "Close"'], [2, 'button "Submit Preferences"']],
  });
  top.api.opening = () => ({ consentMs: 1, watched: 0, consent: { id: 'trustarc', name: 'TrustArc', pick: 'manage', ref: 'e2', label: 'Manage Preferences' } });
  const origClick = top.api.click;
  top.api.click = (t) => {
    top.kids = [{ n: 9, index: 0, host: 'consent-pref.trustarc.com', src: 'https://consent-pref.trustarc.com/pref', box: [100, 100] }];
    w.add(8, 0, pref, 0);
    return origClick(t);
  };
  top.api.consentNext = ({ after }) => (after === 'manage' ? { frame: '[e9] iframe "TrustArc Cookie Consent Manager"', frameRef: 'e9' } : { stuck: true });
  pref.api.consentScan = ({ layer2 }) => (layer2 ? { id: 'trustarcframe', name: 'TrustArc', pick: 'close2', ref: `${pref.prefix}e1`, label: 'Close' } : null);
  return { w, top, pref };
}, { trusted: false }, async ({ w, top, pref }) => {
  const { initialView } = await import('../../src/tools/tools.js');
  const keep = agent.consent;
  agent.consent = 'reject';
  try {
    const r = await initialView({ tabId: w.tabId, vision: false });
    assert.equal(top.clicked, 'e2');
    assert.equal(pref.clicked, `${pref.prefix}e1`);
    assert.match(r.text, /^A cookie banner \(TrustArc, in a frame\) is open and was left as it is: neither it nor its settings offer a one-click reject/);
  } finally { agent.consent = keep; }
}));

test('unknown platform cookie banner in a cross-origin frame: cleared when Reject exists, reported with refs when unrecognised, silent for non-cookie iframes', () => withWorld(() => {
  const w = makeWorld();
  const top = w.add(0, -1, makeDoc({
    url: 'https://site.test/', title: 'Site', size: [1200, 800],
    lines: [[1, 'h1 "Welcome"']],
    kids: [{ n: 7, index: 0, host: 'cmp.other.test', src: 'https://cmp.other.test/banner', box: [0, 0] }],
    text: 'Welcome',
  }));
  const cmp = w.add(6, 0, makeDoc({
    url: 'https://cmp.other.test/banner', title: 'Cookie Preferences',
    lines: [[1, 'button "Continue to site"'], [2, 'button "See partners"']],
  }), 0);
  top.api.opening = () => ({ consentMs: 1, watched: 0, consent: { id: 'generic', name: '', frame: `[${top.prefix}e7] iframe "Cookie Preferences"`, frameRef: `${top.prefix}e7` }, snapshot: top.api.snapshot() });
  cmp.api.consentScan = () => ({ id: 'generic', name: '', left: true, offers: [{ kind: 'other', ref: `${cmp.prefix}e1`, label: 'Continue to site' }, { kind: 'other', ref: `${cmp.prefix}e2`, label: 'See partners' }] });
  return { w, top, cmp };
}, { trusted: false }, async ({ w, top, cmp }) => {
  const { initialView } = await import('../../src/tools/tools.js');
  const keep = agent.consent;
  agent.consent = 'reject';
  try {
    // 1. Unrecognised buttons in a cookie frame: left with exact frame refs.
    const r1 = await initialView({ tabId: w.tabId, vision: false });
    assert.equal(cmp.clicked, undefined);
    assert.match(r1.text, /^A cookie banner \(in a frame\) is open and was left as it is: it has no reject option \(it has \[f1e1\] “Continue to site”, \[f1e2\] “See partners”\)/);

    // 2. Non-cookie overlay iframe: consentScan returns null → completely silent (no false cookie banner note).
    cmp.api.consentScan = () => null;
    const r2 = await initialView({ tabId: w.tabId, vision: false });
    assert.doesNotMatch(r2.text, /cookie banner/i);
  } finally { agent.consent = keep; }
}));
