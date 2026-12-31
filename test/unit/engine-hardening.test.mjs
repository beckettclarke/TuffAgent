// Engine hardening tests: navigation epoch, consult capture view-slot isolation,
// menuHas point reuse, rich-editor full-content verification, thumbnail pixelEvidence,
// CDP command timeouts, fallback capture viewport re-measurement, idle debugger detach,
// and log analyzer call_id / img_floor / failed_attempts / round-1 re-reads (C6).
import { listeners } from '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  exec, agent, bindRun, captureView, scaledClip, detachAll, scheduleIdleDetach, cancelIdleDetach,
  resetCallGuard, resetSnapshots, CDP_TIMEOUT_MS,
} = await import('../../src/tools/tools.js');
const { analyzeExport, requestComposition, round1Rereads } = await import('../../scripts/analyze/analyze-log.mjs');

const fire = (ev, ...args) => (listeners[ev] || []).forEach((f) => f(...args));

function makeBitmapCanvasStub({ pixelFill = () => 128 } = {}) {
  const oldBitmap = globalThis.createImageBitmap;
  const oldCanvas = globalThis.OffscreenCanvas;
  const oldReader = globalThis.FileReader;
  let bitmapCalls = 0;
  let drawCount = 0;
  globalThis.createImageBitmap = async () => {
    bitmapCalls++;
    return { width: 800, height: 600, close() {} };
  };
  globalThis.OffscreenCanvas = class {
    constructor(w, h) {
      this.width = w;
      this.height = h;
      this._fill = pixelFill(drawCount);
    }
    getContext() {
      const c = this;
      return {
        drawImage() { drawCount++; c._fill = pixelFill(drawCount); },
        getImageData(_x, _y, w, h) {
          const data = new Uint8ClampedArray(w * h * 4);
          const v = c._fill;
          for (let i = 0; i < data.length; i += 4) {
            data[i] = v; data[i + 1] = v; data[i + 2] = v; data[i + 3] = 255;
          }
          return { width: w, height: h, data };
        },
        save() {}, restore() {}, beginPath() {}, arc() {}, stroke() {}, moveTo() {}, lineTo() {},
        fillRect() {}, fillText() {}, measureText: () => ({ width: 20 }),
      };
    }
    async convertToBlob() { return new Blob([`img-${this.width}x${this.height}-${this._fill}`], { type: 'image/jpeg' }); }
  };
  globalThis.FileReader = class {
    async readAsDataURL(blob) {
      this.result = `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`;
      this.onload();
    }
  };
  return {
    get bitmapCalls() { return bitmapCalls; },
    restore() {
      globalThis.createImageBitmap = oldBitmap;
      globalThis.OffscreenCanvas = oldCanvas;
      globalThis.FileReader = oldReader;
    },
  };
}

test('navigation epoch: navigation that completes inside a click settle still triggers Page navigated, while prerender and failed navigations do not', async () => {
  const oldChrome = globalThis.chrome;
  let tabUrl = 'https://app.test/list';
  let tabTitle = 'List';
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 41, windowId: 1, active: true, title: tabTitle, url: tabUrl }) },
    scripting: {
      executeScript: async ({ args }) => {
        const [method] = args || [];
        if (method === 'click') {
          // A fast navigation starts and finishes DOMContentLoaded BEFORE click returns.
          fire('webNavigation.onBeforeNavigate', { tabId: 41, frameId: 0, url: 'https://app.test/detail' });
          tabUrl = 'https://app.test/detail';
          tabTitle = 'Detail';
          fire('webNavigation.onDOMContentLoaded', { tabId: 41, frameId: 0, url: tabUrl });
          return [{ result: { v: 'Clicked [e1] link "Open"' } }];
        }
        if (method === 'snapshot') return [{ result: { v: `${tabTitle} — ${tabUrl}\nviewport 800×600\n\n[e1] heading "${tabTitle}"` } }];
        if (method === 'consentScan' || method === 'uncover' || method === 'opening') return [{ result: { v: null } }];
        return [{ result: { v: '' } }];
      },
    },
  };
  agent.tabId = 41; agent.trusted = false; agent.overlay = false;
  resetCallGuard();
  resetSnapshots();
  try {
    const r = await exec('click', { ref: 'e1' });
    assert.match(r.text, /Page navigated → Detail — https:\/\/app\.test\/detail/);
    assert.match(r.text, /heading "Detail"/);

    // Prerender navigation must not count as the tab navigating.
    resetCallGuard();
    globalThis.chrome.scripting.executeScript = async ({ args }) => {
      const [method] = args || [];
      if (method === 'click') {
        fire('webNavigation.onBeforeNavigate', { tabId: 41, frameId: 0, documentLifecycle: 'prerender', url: 'https://app.test/pre' });
        return [{ result: { v: 'Clicked [e2] button "Stay"' } }];
      }
      return [{ result: { v: '' } }];
    };
    const stay = await exec('click', { ref: 'e2' });
    assert.doesNotMatch(stay.text, /Page navigated/);

    // Errored navigation (e.g. download / 204 abort) leaves the old page in place.
    resetCallGuard();
    globalThis.chrome.scripting.executeScript = async ({ args }) => {
      const [method] = args || [];
      if (method === 'click') {
        fire('webNavigation.onBeforeNavigate', { tabId: 41, frameId: 0, url: 'https://app.test/file.zip' });
        fire('webNavigation.onErrorOccurred', { tabId: 41, frameId: 0, error: 'net::ERR_ABORTED' });
        return [{ result: { v: 'Clicked [e3] link "Export"' } }];
      }
      return [{ result: { v: '' } }];
    };
    const aborted = await exec('click', { ref: 'e3' });
    assert.doesNotMatch(aborted.text, /Page navigated/);
  } finally {
    globalThis.chrome = oldChrome;
    agent.tabId = null;
  }
});

test('consult captures (register:false) do not consume view_id slots or displace registered views', async () => {
  const oldChrome = globalThis.chrome;
  const stub = makeBitmapCanvasStub();
  const vp = { w: 800, h: 600, dpr: 1 };
  globalThis.chrome = {
    tabs: {
      get: async () => ({ id: 42, windowId: 1, active: true, title: 'Canvas', url: 'https://canvas.test/' }),
      captureVisibleTab: async () => 'data:image/jpeg;base64,AA==',
    },
    scripting: {
      executeScript: async ({ args }) => {
        const [method] = args || [];
        if (method === 'capturePrep') return [{ result: { v: { vp, scroll: { x: 0, y: 0 }, url: 'https://canvas.test/', documentId: 'd1', layout: 'l1', legend: '' } } }];
        return [{ result: { v: true } }];
      },
    },
  };
  agent.tabId = 42; agent.trusted = false; agent.overlay = false;
  try {
    const first = await captureView(42, { detail: 'normal' });
    assert.ok(Number.isInteger(first.view_id));
    // Ten unregistered consult captures must neither increment view_id nor evict `first`.
    for (let i = 0; i < 10; i++) {
      const c = await captureView(42, { detail: 'high', labels: false, register: false });
      assert.equal(c.view_id, undefined);
      assert.ok(c.image);
    }
    const second = await captureView(42, { detail: 'normal' });
    assert.equal(second.view_id, first.view_id + 1, 'unregistered captures must not consume view_id numbers');
  } finally {
    stub.restore();
    globalThis.chrome = oldChrome;
    agent.tabId = null;
  }
});

test('menu: reuses point returned by menuHas without a second menuFind or extra wait', async () => {
  const oldChrome = globalThis.chrome;
  const calls = [];
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 43, windowId: 1, active: true, title: 'Menu', url: 'https://menu.test/' }) },
    scripting: {
      executeScript: async ({ args }) => {
        const [method, values] = args || [];
        calls.push([method, values?.[0]]);
        if (method === 'menuFind') return [{ result: { v: { x: 10, y: 20, ref: 'ref_' + values[0].label, desc: `menuitem "${values[0].label}"` } } }];
        if (method === 'hover') return [{ result: { v: 'Hovered' } }];
        if (method === 'menuHas') {
          if (values[0].label === 'Preferences') return [{ result: { v: null } }];
          if (values[0].label === 'Notifications') {
            return [{ result: { v: { x: 80, y: 90, ref: 'ref_Notifications', desc: 'menuitem "Notifications"' } } }];
          }
        }
        if (method === 'click' || method === 'quiet' || method === 'settle') return [{ result: { v: '' } }];
        return [{ result: { v: '' } }];
      },
    },
  };
  agent.tabId = 43; agent.trusted = false; agent.overlay = false;
  resetCallGuard();
  try {
    const r = await exec('menu', { path: ['More', 'Preferences', 'Notifications'] });
    assert.match(r.text, /^Clicked More › Preferences › Notifications/);
    const finds = calls.filter(([m]) => m === 'menuFind').map(([, a]) => a.label);
    assert.deepEqual(finds, ['More', 'Preferences'], 'Notifications came from menuHas, skipping a second menuFind');
    const quietAfterPref = calls.filter(([m]) => m === 'quiet');
    assert.equal(quietAfterPref.length, 1, 'only the clicked intermediate step waits quiet');
  } finally {
    globalThis.chrome = oldChrome;
    agent.tabId = null;
  }
});

test('typeRich: verifies the full typed text, not only the last line', async () => {
  const oldChrome = globalThis.chrome;
  let editorShown = '';
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 44, windowId: 1, active: true, title: 'Doc', url: 'https://editor.test/' }) },
    scripting: {
      executeScript: async ({ args }) => {
        const [method] = args || [];
        if (method === 'prepField') return [{ result: { v: { kind: 'rich', own: true, ref: 'e1', focused: true, replace: true, cleared: true, composer: false, desc: '[e1] textbox "Body"' } } }];
        if (method === 'editorText') return [{ result: { v: editorShown } }];
        if (method === 'viewport') return [{ result: { v: { w: 800, h: 600, dpr: 1 } } }];
        return [{ result: { v: '' } }];
      },
    },
    debugger: {
      attach: async () => {},
      detach: async () => {},
      sendCommand: async () => ({}),
    },
  };
  agent.tabId = 44; agent.trusted = true; agent.overlay = false;
  try {
    // Dropped first line, last line intact: must warn now!
    resetCallGuard();
    editorShown = 'Second line only';
    const partial = await exec('type', { ref: 'e1', text: 'First line dropped\nSecond line only' });
    assert.match(partial.text, /Warning: the editor does not show the typed text afterwards/);

    // All lines present: no warning.
    resetCallGuard();
    editorShown = 'First line intact\nSecond line intact';
    const full = await exec('type', { ref: 'e1', text: 'First line intact\nSecond line intact' });
    assert.doesNotMatch(full.text, /Warning:/);
  } finally {
    await detachAll();
    globalThis.chrome = oldChrome;
    agent.trusted = false;
    agent.tabId = null;
  }
});

test('pixelEvidence: compares cached thumbnails without decoding JPEGs on follow-up spatial actions', async () => {
  const oldChrome = globalThis.chrome;
  // First capture paints 100, second capture paints 200 -> clear pixel change.
  const stub = makeBitmapCanvasStub({ pixelFill: (n) => (n <= 2 ? 100 : 200) });
  const vp = { w: 800, h: 600, dpr: 1 };
  const page = { tabId: 45, url: 'https://canvas.test/paint', documentId: 'd1', layout: 'l1', viewport: vp, scroll: { x: 0, y: 0 } };
  globalThis.chrome = {
    tabs: {
      get: async () => ({ id: 45, windowId: 1, active: true, title: 'Paint', url: page.url }),
      captureVisibleTab: async () => 'data:image/jpeg;base64,AA==',
    },
    scripting: {
      executeScript: async ({ args }) => {
        const [method] = args || [];
        if (method === 'capturePrep') return [{ result: { v: { vp, scroll: page.scroll, url: page.url, documentId: page.documentId, layout: page.layout, legend: '' } } }];
        if (method === 'viewMeta') return [{ result: { v: { viewport: vp, scroll: page.scroll, url: page.url, documentId: page.documentId, layout: page.layout } } }];
        if (method === 'viewport') return [{ result: { v: vp } }];
        if (method === 'point') return [{ result: { v: { x: 100, y: 100, surface: true, coordinate: true, desc: 'canvas (100, 100)' } } }];
        if (method === 'surfaceAt') return [{ result: { v: { opaque: true } } }];
        if (method === 'paintSettle') return [{ result: { v: 16 } }];
        return [{ result: { v: true } }];
      },
    },
    debugger: { attach: async () => {}, detach: async () => {}, sendCommand: async () => ({}) },
  };
  agent.tabId = 45; agent.trusted = true; agent.overlay = false;
  resetCallGuard();
  try {
    const base = await captureView(45, { detail: 'normal' });
    assert.ok(base.view.thumb, 'full-frame capture stores a decoded thumbnail');
    const callsAfterBase = stub.bitmapCalls;
    const clicked = await exec('click', { x: 100, y: 100, view_id: base.view_id, space: 'css' });
    assert.equal(clicked.metrics.pixel_changed, true);
    // Only 1 bitmap() call for decoding the new raw screenshot itself — 0 extra decodes inside pixelEvidence!
    assert.equal(stub.bitmapCalls - callsAfterBase, 1, 'pixelEvidence reused cached thumbnails instead of decoding two JPEGs');
  } finally {
    await detachAll();
    stub.restore();
    globalThis.chrome = oldChrome;
    agent.trusted = false;
    agent.tabId = null;
  }
});

test('cdpCall: bounds hung DevTools commands at CDP_TIMEOUT_MS', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  t.mock.method(performance, 'now', () => Date.now());
  const oldChrome = globalThis.chrome;
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 46, windowId: 1, active: true, title: 'Hung', url: 'https://hung.test/' }) },
    scripting: {
      executeScript: async ({ args }) => {
        const [method] = args || [];
        if (method === 'viewport') return [{ result: { v: { w: 800, h: 600, dpr: 1 } } }];
        if (method === 'point') return [{ result: { v: { x: 10, y: 20, desc: '[e1] button "Go"' } } }];
        return [{ result: { v: '' } }];
      },
    },
    debugger: {
      attach: async () => {},
      detach: async () => {},
      sendCommand: async (_src, method) => {
        if (method === 'Input.dispatchMouseEvent') return new Promise(() => {}); // hangs forever
        return {};
      },
    },
  };
  agent.tabId = 46; agent.trusted = true; agent.overlay = false;
  resetCallGuard();
  try {
    let err = null;
    const p = exec('click', { ref: 'e1' }).catch((e) => { err = e; });
    for (let i = 0; i < 1500 && !err; i++) {
      await new Promise(setImmediate);
      t.mock.timers.tick(20);
    }
    await p;
    assert.ok(err, 'hung click must reject');
    assert.match(err.message, new RegExp(`DevTools command Input\\.dispatchMouseEvent did not respond in ${CDP_TIMEOUT_MS / 1000}s`));
  } finally {
    await detachAll();
    globalThis.chrome = oldChrome;
    agent.trusted = false;
    agent.tabId = null;
  }
});

test('fallback capture: re-measures viewport after attaching debugger on captureVisibleTab failure', async () => {
  const oldChrome = globalThis.chrome;
  const stub = makeBitmapCanvasStub();
  let attached = false;
  globalThis.chrome = {
    tabs: {
      get: async () => ({ id: 47, windowId: 1, active: true, title: 'Fallback', url: 'https://fb.test/' }),
      captureVisibleTab: async () => { throw new Error('Tab is occluded'); },
    },
    scripting: {
      executeScript: async ({ args }) => {
        const [method] = args || [];
        // Before attach: 800x600; after attach (Chrome debugging bar shrinks viewport): 800x560.
        const vp = attached ? { w: 800, h: 560, dpr: 1 } : { w: 800, h: 600, dpr: 1 };
        if (method === 'capturePrep') return [{ result: { v: { vp, scroll: { x: 0, y: 0 }, url: 'https://fb.test/', documentId: 'd1', layout: 'l1', legend: '' } } }];
        if (method === 'viewport') return [{ result: { v: vp } }];
        if (method === 'viewMeta') return [{ result: { v: { viewport: vp, scroll: { x: 0, y: 12 }, layout: 'l2' } } }];
        return [{ result: { v: true } }];
      },
    },
    debugger: {
      attach: async () => { attached = true; },
      detach: async () => { attached = false; },
      sendCommand: async (_src, method) => (method === 'Page.captureScreenshot' ? { data: 'AA==' } : {}),
    },
  };
  agent.tabId = 47; agent.trusted = true; agent.overlay = false;
  try {
    const shot = await captureView(47, { detail: 'normal' });
    assert.equal(attached, true);
    assert.equal(shot.view.viewport.h, 560, 'viewport height reflects post-attach debugging bar');
    assert.equal(shot.view.scroll.y, 12);
    assert.equal(shot.view.layout, 'l2');
    assert.match(shot.text, /800×560 CSS viewport/);
  } finally {
    await detachAll();
    stub.restore();
    globalThis.chrome = oldChrome;
    agent.trusted = false;
    agent.tabId = null;
  }
});

test('scaled capture: a hidden high-density tab is drawn at the model\'s size; anything a clip could misplace is not', async () => {
  const vp = { w: 1500, h: 800, dpr: 2 }, scroll = { x: 0, y: 600.5 };
  assert.deepEqual(scaledClip({ vp, scroll, flat: true }, 1440, 1), { x: 0, y: 600.5, width: 1500, height: 800, scale: 0.48 });
  assert.equal(scaledClip({ vp, scroll, flat: true }, 1440, 1.5), null, 'zoomed');
  assert.equal(scaledClip({ vp, scroll, flat: true }, 1440, 0), null, 'zoom unknown');
  assert.equal(scaledClip({ vp, scroll, flat: false }, 1440, 1), null, 'scrolls sideways');
  assert.equal(scaledClip({ vp, scroll: { x: -5, y: 0 }, flat: true }, 1440, 1), null);
  assert.equal(scaledClip({ vp: { ...vp, dpr: 1 }, scroll, flat: true }, 1440, 1), null, 'nothing to gain');

  const oldChrome = globalThis.chrome, stub = makeBitmapCanvasStub();
  let active = false, y = 600.5, shots = [];
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 48, windowId: 1, active, title: 'Hidden', url: 'https://h.test/' }), getZoom: async () => 1, captureVisibleTab: async () => 'data:image/jpeg;base64,AA==' },
    scripting: { executeScript: async ({ args: [method] = [] }) => {
      if (method === 'capturePrep') return [{ result: { v: { vp, flat: true, scroll, url: 'https://h.test/', documentId: 'd1', layout: 'l1', legend: '' } } }];
      if (method === 'viewport') return [{ result: { v: vp } }];
      if (method === 'viewMeta') return [{ result: { v: { viewport: vp, scroll: { x: 0, y }, layout: 'l1' } } }];
      return [{ result: { v: true } }];
    } },
    debugger: { attach: async () => {}, detach: async () => {}, sendCommand: async (_s, m, p) => { if (m === 'Page.captureScreenshot') { shots.push(p.clip?.scale || 0); return { data: 'AA==' }; } return {}; } },
  };
  agent.tabId = 48; agent.trusted = true; agent.overlay = false;
  try {
    assert.equal((await captureView(48, {})).view.scaled, true);
    assert.equal((await captureView(48, { crop: { x: 0, y: 0, w: 100, h: 100 } })).view.scaled, undefined);
    assert.deepEqual(shots.splice(0), [0.48, 0]);
    y = 900;
    assert.equal((await captureView(48, {})).view.scaled, undefined);
    assert.deepEqual(shots.splice(0), [0.48, 0], 'the page scrolled during the capture: taken again whole');
    active = true;
    assert.equal((await captureView(48, {})).view.scaled, undefined);
    assert.deepEqual(shots, [], 'a tab in view is never scaled');
  } finally {
    await detachAll(); stub.restore(); globalThis.chrome = oldChrome; agent.trusted = false; agent.tabId = null;
  }
});

test('idle detach policy: keeps debugger warm until idle timeout and cancels on new run', async (t) => {
  const oldChrome = globalThis.chrome;
  let attachCount = 0, detachCount = 0;
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 48, windowId: 1, active: true, title: 'Warm', url: 'https://warm.test/' }) },
    scripting: {
      executeScript: async ({ args }) => {
        const [method] = args || [];
        if (method === 'viewport') return [{ result: { v: { w: 800, h: 600, dpr: 1 } } }];
        if (method === 'point') return [{ result: { v: { x: 10, y: 20, desc: '[e1] button "Go"' } } }];
        return [{ result: { v: '' } }];
      },
    },
    debugger: {
      attach: async () => { attachCount++; },
      detach: async () => { detachCount++; },
      sendCommand: async () => ({}),
    },
  };
  agent.tabId = 48; agent.trusted = true; agent.overlay = false;
  resetCallGuard();
  try {
    await exec('click', { ref: 'e1' });
    assert.equal(attachCount, 1);
    assert.equal(detachCount, 0);

    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
    // Schedule idle detach, then start a new run before it fires -> must cancel detach.
    scheduleIdleDetach(5000);
    t.mock.timers.tick(2000);
    assert.equal(detachCount, 0);
    bindRun(new AbortController().signal);
    t.mock.timers.tick(10000);
    assert.equal(detachCount, 0, 'bindRun cancels pending idle detach');

    // Now let idle timeout elapse -> detaches cleanly.
    scheduleIdleDetach(5000);
    t.mock.timers.tick(5000);
    await new Promise(setImmediate);
    assert.equal(detachCount, 1, 'idle timer detaches once elapsed');
  } finally {
    cancelIdleDetach();
    await detachAll();
    globalThis.chrome = oldChrome;
    agent.trusted = false;
    agent.tabId = null;
  }
});

test('analyze-log: pairs by call_id across resumed partial streams, honors img_floor, counts failed attempts and C6 round-1 re-reads', async () => {
  const messages = [
    // Run 1: DOM initial context, round 1 redundantly calls read_page, then stream drops mid-round
    { role: 'user', content: 'Find the price\n\nInitial page context (rendered text and controls):\nShop — https://shop.test\nviewport 800×600\n\n[e1] button "Buy"' },
    { role: 'assistant', _partial: true, _callId: 'c1', content: '', tool_calls: [{ id: 't1', function: { name: 'read_page', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 't1', content: 'Shop — https://shop.test\nviewport 800×600\n\n[e1] button "Buy"' },
    { role: 'user', _img: true, content: '[screenshot]' },
    { role: 'assistant', _callId: 'c2', content: 'Price is $10' },
    // Run 2: visual initial context, round 1 clicks directly (NOT a re-read)
    { role: 'user', content: 'Click the red dot' },
    { role: 'user', _img: true, content: [{ type: 'text', text: 'Initial visual page context of Canvas — view_id 1' }] },
    { role: 'assistant', _callId: 'c3', content: '', tool_calls: [{ id: 't2', function: { name: 'click', arguments: '{"x":50,"y":60,"view_id":1,"space":"image"}' } }] },
    { role: 'tool', tool_call_id: 't2', content: 'Clicked (50, 60)' },
    // Run 3: visual initial context, round 1 redundantly calls plain screenshot
    { role: 'user', content: 'Count the shapes' },
    { role: 'user', _img: true, content: [{ type: 'text', text: 'Initial visual page context of Shapes — view_id 2' }] },
    { role: 'assistant', _callId: 'c4', content: '', tool_calls: [{ id: 't3', function: { name: 'screenshot', arguments: '{}' } }] },
  ];

  // requestComposition honors imgFloor: with imgFloor=1, the first _img message is dropped.
  const withoutFloor = requestComposition(messages, 4, { imgFloor: 0 });
  const withFloor = requestComposition(messages, 4, { imgFloor: 1 });
  assert.equal(withoutFloor.images, 1);
  assert.equal(withFloor.images, 0);

  // C6 round-1 re-reads: 2 out of 3 runs (Run 1 read_page, Run 3 screenshot; Run 2 did not re-read).
  const r1 = round1Rereads(messages);
  assert.equal(r1.runs, 3);
  assert.equal(r1.rereads, 2);
  assert.equal(r1.byTool.read_page, 1);
  assert.equal(r1.byTool.screenshot, 1);
  assert.equal(r1.byTool.get_text, 0);

  const report = await analyzeExport({
    app: 'TuffAgent',
    systemPrompt: 'sys',
    chats: [{
      id: 'chat1',
      model: 'test-model',
      packs: [],
      messages,
      log: [
        // Note: no llm event for _partial c1; c2, c3, c4 plus a spliced finalCheck c5!
        { type: 'llm', call_id: 'c2', msg_count: 4, squeeze: 0, img_floor: 1, failed_attempts: 2, usage: { prompt_tokens: 1000, cached_tokens: 500 } },
        { type: 'llm', call_id: 'c3', msg_count: 7, squeeze: 0, img_floor: 0, usage: { prompt_tokens: 1200, cached_tokens: 600 } },
        { type: 'llm', call_id: 'c4', msg_count: 11, squeeze: 0, img_floor: 0, failed_attempts: 1, usage: { prompt_tokens: 1400, cached_tokens: 700 } },
        { type: 'llm', call_id: 'c5-spliced', msg_count: 12, squeeze: 0, img_floor: 3, usage: { prompt_tokens: 500, cached_tokens: 400 } },
      ],
    }],
  });
  const chat = report.chats[0];
  assert.equal(chat.rounds, 4, 'all 4 logged llm calls accounted for including spliced finalCheck');
  assert.equal(chat.failedAttempts, 3);
  assert.equal(chat.promptTokens, 4100);
  assert.equal(chat.cachedTokens, 2200);
  assert.equal(chat.round1.rereads, 2);
});

test('scroll(find): routes "On screen now" snapshots through snapshot deltas', async () => {
  const oldChrome = globalThis.chrome;
  const rows = Array.from({ length: 16 }, (_, i) => `[e${i + 1}] button "Row ${i + 1}"`).join('\n');
  let call = 0;
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 49, windowId: 1, active: true, title: 'List', url: 'https://list.test/' }) },
    scripting: {
      executeScript: async ({ args }) => {
        const [method] = args || [];
        if (method === 'scroll') {
          call++;
          const extra = call === 1 ? '[e99] button "Item A"' : '[e100] button "Item B"';
          return [{ result: { v: {
            text: `Found "Item" in the page at scroll ${call * 100}/1000`,
            snapshot: `List — https://list.test/\nviewport 800×600\n\n${rows}\n${extra}`,
            moved: true,
            surface: false,
            settleMs: 12,
          } } }];
        }
        return [{ result: { v: '' } }];
      },
    },
  };
  agent.tabId = 49; agent.trusted = false; agent.overlay = false;
  resetSnapshots();
  resetCallGuard();
  try {
    const first = await exec('scroll', { find: 'Item A' }, { view: { ordinal: 1, floor: 0 } });
    assert.match(first.text, /On screen now:\n\[view #1\]\n\n\[e1\] button "Row 1"/);
    assert.match(first.text, /\[e99\] button "Item A"/);
    resetCallGuard();
    const second = await exec('scroll', { find: 'Item B' }, { view: { ordinal: 2, floor: 0 } });
    assert.match(second.text, /On screen now:/);
    assert.match(second.text, /\[e100\] button "Item B"/);
    assert.match(second.text, /16 lines unchanged/, 'second scroll(find) emits a snapshot delta instead of repeating all unchanged lines');
    assert.doesNotMatch(second.text, /\[e1\] button "Row 1"/);
  } finally {
    globalThis.chrome = oldChrome;
    agent.tabId = null;
  }
});

test('F4 stale-view: click bursts and coordinate drags proceed when only layout changed and target pixels are unchanged, and refuse when pixels changed', async () => {
  const oldChrome = globalThis.chrome;
  let pixelVal = 120;
  const stub = makeBitmapCanvasStub({ pixelFill: () => pixelVal });
  const vp = { w: 800, h: 600, dpr: 1 };
  let layout = 'l1';
  const clicksSent = [];
  const dragsSent = [];
  globalThis.chrome = {
    tabs: {
      get: async () => ({ id: 50, windowId: 1, active: true, title: 'Board', url: 'https://board.test/' }),
      captureVisibleTab: async () => 'data:image/jpeg;base64,AA==',
    },
    scripting: {
      executeScript: async ({ args }) => {
        const [method, values] = args || [];
        if (method === 'capturePrep') return [{ result: { v: { vp, scroll: { x: 0, y: 0 }, url: 'https://board.test/', documentId: 'd1', layout, legend: '' } } }];
        if (method === 'viewMeta') return [{ result: { v: { viewport: vp, scroll: { x: 0, y: 0 }, url: 'https://board.test/', documentId: 'd1', layout } } }];
        if (method === 'viewport') return [{ result: { v: vp } }];
        if (method === 'burstPoints') return [{ result: { v: values[0].points } }];
        if (method === 'clickBurst') { clicksSent.push(...values[0].points); return [{ result: { v: { settleMs: 10 } } }]; }
        if (method === 'drag') { dragsSent.push(values[0]); return [{ result: { v: { text: 'Dragged', surface: true, settleMs: 10 } } }]; }
        if (method === 'paintSettle') return [{ result: { v: 10 } }];
        return [{ result: { v: true } }];
      },
    },
  };
  agent.tabId = 50; agent.trusted = false; agent.overlay = false;
  try {
    const base = await captureView(50, { detail: 'normal' });
    // Layout shifts, pixels stay identical (120) -> burst and drag both proceed!
    layout = 'l2';
    resetCallGuard();
    const burstOk = await exec('click', { points: [{ x: 100, y: 100 }, { x: 200, y: 200 }], view_id: base.view_id, space: 'css', view: 'none' });
    assert.match(burstOk.text, /out of date only in page layout/);
    assert.equal(clicksSent.length, 2);

    resetCallGuard();
    const dragOk = await exec('drag', { x: 100, y: 100, to_x: 300, to_y: 250, view_id: base.view_id, space: 'css', view: 'none' });
    assert.match(dragOk.text, /out of date only in page layout/);
    assert.equal(dragsSent.length, 1);

    // Pixels actually changed (120 -> 220) -> both burst and drag must refuse with STALE_VIEW and send ZERO input!
    pixelVal = 220;
    clicksSent.length = 0;
    dragsSent.length = 0;
    resetCallGuard();
    await assert.rejects(
      () => exec('click', { points: [{ x: 100, y: 100 }, { x: 200, y: 200 }], view_id: base.view_id, space: 'css' }),
      /STALE_VIEW/,
    );
    assert.equal(clicksSent.length, 0);

    resetCallGuard();
    await assert.rejects(
      () => exec('drag', { x: 100, y: 100, to_x: 300, to_y: 250, view_id: base.view_id, space: 'css' }),
      /STALE_VIEW/,
    );
    assert.equal(dragsSent.length, 0);
  } finally {
    stub.restore();
    globalThis.chrome = oldChrome;
    agent.tabId = null;
  }
});

test('batch coordinate drags report the requested view_id once, keep its baseline, and CSS click_points omits crop basis', async () => {
  const oldChrome = globalThis.chrome;
  let pixelVal = 100;
  const stub = makeBitmapCanvasStub({ pixelFill: () => pixelVal });
  const vp = { w: 1000, h: 800, dpr: 1 };
  const dragsSent = [];
  globalThis.chrome = {
    tabs: {
      get: async () => ({ id: 51, windowId: 1, active: true, title: 'Canvas', url: 'https://canvas.test/' }),
      captureVisibleTab: async () => 'data:image/jpeg;base64,AA==',
    },
    scripting: {
      executeScript: async ({ args }) => {
        const [method, values] = args || [];
        if (method === 'capturePrep') return [{ result: { v: { vp, scroll: { x: 0, y: 0 }, url: 'https://canvas.test/', documentId: 'd1', layout: 'l1', legend: '' } } }];
        if (method === 'viewMeta') return [{ result: { v: { viewport: vp, scroll: { x: 0, y: 0 }, url: 'https://canvas.test/', documentId: 'd1', layout: 'l1' } } }];
        if (method === 'viewport') return [{ result: { v: vp } }];
        if (method === 'burstPoints') return [{ result: { v: values[0].points } }];
        if (method === 'clickBurst') return [{ result: { v: { settleMs: 10 } } }];
        if (method === 'drag') {
          dragsSent.push(values[0]);
          if (values[0].x > 50) pixelVal = 180;
          return [{ result: { v: { text: `Dragged (${values[0].x}, ${values[0].y}) on [e1] canvas to (${values[0].to_x}, ${values[0].to_y})`, surface: true, settleMs: 10 } } }];
        }
        if (method === 'paintSettle') return [{ result: { v: 10 } }];
        return [{ result: { v: true } }];
      },
    },
  };
  agent.tabId = 51; agent.trusted = false; agent.overlay = false;
  try {
    // Capture a full view, then a zoomed crop so the latest retained view is the crop.
    const full = await captureView(51, { detail: 'normal' });
    const crop = await captureView(51, { detail: 'high', region: { x: 100, y: 100, w: 200, h: 200 } });
    assert.notEqual(crop.view_id, full.view_id);

    // Batch two image-space drags measured on the full view (not the later crop).
    resetCallGuard();
    const res = await exec('batch', {
      actions: [
        { action: 'drag', start_x: 100, start_y: 100, to_x: 200, to_y: 150, space: 'image', view_id: full.view_id },
        { action: 'drag', start_x: 300, start_y: 200, to_x: 400, to_y: 250, space: 'image', view_id: full.view_id },
      ],
    });
    const basisLines = res.text.match(/Input view_id \d+; image-to-CSS scale \([^)]+\)\./g) || [];
    assert.equal(basisLines.length, 1, `expected one Input view_id line, got: ${basisLines.join(' | ')}`);
    assert.match(basisLines[0], new RegExp(`Input view_id ${full.view_id};`));
    assert.doesNotMatch(res.text, new RegExp(`Input view_id ${crop.view_id};`));
    assert.equal(res.metrics?.input_view_id, full.view_id);
    assert.equal(res.metrics?.pixel_changed, true);

    // CSS-space click_points without view_id must not attach the unrelated crop's view_id/scale,
    // and per-point clicks override the top-level default.
    resetCallGuard();
    const cssBurst = await exec('click_points', {
      points: [{ x: 120, y: 140, clicks: 2 }, { x: 220, y: 240 }],
      space: 'css', view: 'none',
    });
    assert.doesNotMatch(cssBurst.text, /Input view_id/);
    assert.equal(cssBurst.metrics?.input_view_id, null);
    assert.match(cssBurst.text, /\(120, 140\) ×2 — pixel_changed=null/);
    assert.match(cssBurst.text, /\(220, 240\) — pixel_changed=null/);

    // Unchanged surface drag hint mentions missing a small handle/target.
    pixelVal = 180;
    resetCallGuard();
    const miss = await exec('drag', { start_x: 10, start_y: 10, to_x: 40, to_y: 40, space: 'css' });
    assert.equal(miss.metrics?.pixel_changed, false);
    assert.match(miss.text, /missed a small handle\/target/);
  } finally {
    stub.restore();
    globalThis.chrome = oldChrome;
    agent.tabId = null;
  }
});

test('surface click_points and drag report surrounding DOM changes without waiting for settleAfter', async () => {
  const oldChrome = globalThis.chrome;
  const stub = makeBitmapCanvasStub({ pixelFill: () => 120 });
  const vp = { w: 1000, h: 800, dpr: 1 };
  const calls = [];
  globalThis.chrome = {
    tabs: {
      get: async () => ({ id: 52, windowId: 1, active: true, title: 'Lasso', url: 'https://lasso.test/' }),
      captureVisibleTab: async () => 'data:image/jpeg;base64,AA==',
    },
    scripting: {
      executeScript: async ({ args }) => {
        const [method, values] = args || [];
        calls.push([method, values]);
        if (method === 'capturePrep') return [{ result: { v: { vp, scroll: { x: 0, y: 0 }, url: 'https://lasso.test/', documentId: 'd1', layout: 'l1', legend: '' } } }];
        if (method === 'viewMeta') return [{ result: { v: { viewport: vp, scroll: { x: 0, y: 0 }, url: 'https://lasso.test/', documentId: 'd1', layout: 'l1' } } }];
        if (method === 'viewport') return [{ result: { v: vp } }];
        if (method === 'burstPoints') return [{ result: { v: values[0].points } }];
        if (method === 'clickBurst') return [{ result: { v: { settleMs: 12, diff: '\n\nNew text:\n· Route: 10 roads · 86 min' } } }];
        if (method === 'drag') return [{ result: { v: { text: 'Dragged (100, 100) on [e1] canvas to (300, 250)\n\nNew text:\n· Selected: 7 shapes', surface: true, settleMs: 15 } } }];
        if (method === 'paintSettle') return [{ result: { v: 10 } }];
        return [{ result: { v: true } }];
      },
    },
  };
  agent.tabId = 52; agent.trusted = false; agent.overlay = false;
  try {
    resetCallGuard();
    const burst = await exec('click_points', { points: [{ x: 100, y: 100 }], space: 'css', view: 'none' });
    assert.match(burst.text, /Route: 10 roads · 86 min/);
    assert.ok(!calls.some(([m]) => m === 'settle' || m === 'changeReport'), 'surface click_points does not block on settleAfter');

    resetCallGuard();
    const dragRes = await exec('drag', { start_x: 100, start_y: 100, to_x: 300, to_y: 250, space: 'css', view: 'none' });
    assert.match(dragRes.text, /Selected: 7 shapes/);
    assert.ok(!calls.some(([m]) => m === 'settle' || m === 'changeReport'), 'surface drag does not block on settleAfter');
  } finally {
    stub.restore();
    globalThis.chrome = oldChrome;
    agent.tabId = null;
  }
});

test('cropped captureView retains a whole-viewport pixel baseline for the very next canvas action', async () => {
  const oldChrome = globalThis.chrome;
  let pixelVal = 80;
  const stub = makeBitmapCanvasStub({ pixelFill: () => pixelVal });
  const vp = { w: 1000, h: 800, dpr: 1 };
  globalThis.chrome = {
    tabs: {
      get: async () => ({ id: 53, windowId: 1, active: true, title: 'Curve', url: 'https://curve.test/' }),
      captureVisibleTab: async () => 'data:image/jpeg;base64,AA==',
    },
    scripting: {
      executeScript: async ({ args }) => {
        const [method, values] = args || [];
        if (method === 'capturePrep') return [{ result: { v: { vp, scroll: { x: 0, y: 0 }, url: 'https://curve.test/', documentId: 'd1', layout: 'l1', legend: '' } } }];
        if (method === 'viewMeta') return [{ result: { v: { viewport: vp, scroll: { x: 0, y: 0 }, url: 'https://curve.test/', documentId: 'd1', layout: 'l1' } } }];
        if (method === 'viewport') return [{ result: { v: vp } }];
        if (method === 'burstPoints') return [{ result: { v: values[0].points } }];
        if (method === 'clickBurst') { pixelVal = 190; return [{ result: { v: { settleMs: 10, diff: '' } } }]; }
        if (method === 'drag') return [{ result: { v: { text: 'Dragged (150, 150) on [e1] canvas to (250, 200)', surface: true, settleMs: 10 } } }];
        if (method === 'paintSettle') return [{ result: { v: 10 } }];
        return [{ result: { v: true } }];
      },
    },
  };
  agent.tabId = 53; agent.trusted = false; agent.overlay = false;
  try {
    // Take ONLY a cropped capture (as surfaceShot does for a small canvas), with no prior full view.
    const crop = await captureView(53, { detail: 'normal', labels: false, crop: { x: 100, y: 100, w: 400, h: 300 } });
    assert.match(crop.text, /Already at full native resolution/);
    // First action on the canvas gets real pixel_changed: true (not null).
    resetCallGuard();
    const moved = await exec('click_points', { points: [{ x: 100, y: 100 }], space: 'image', view_id: crop.view_id });
    assert.equal(moved.metrics?.pixel_changed, true);

    // Another crop, followed by a no-op drag -> pixel_changed: false.
    const crop2 = await captureView(53, { detail: 'normal', labels: false, crop: { x: 100, y: 100, w: 400, h: 300 } });
    resetCallGuard();
    const still = await exec('drag', { start_x: 50, start_y: 50, to_x: 150, to_y: 120, space: 'image', view_id: crop2.view_id });
    assert.equal(still.metrics?.pixel_changed, false);
  } finally {
    stub.restore();
    globalThis.chrome = oldChrome;
    agent.tabId = null;
  }
});

test('a refused point on an out-of-date crop comes back with a fresh crop of the same surface, not the whole page', async () => {
  const oldChrome = globalThis.chrome;
  const stub = makeBitmapCanvasStub({ pixelFill: () => 80 });
  const vp = { w: 1400, h: 1000, dpr: 1 };
  let layout = 'l1', rect = { x: 300, y: 250, w: 600, h: 400 }, scroll = { x: 0, y: 0 };
  const sent = [];
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 55, windowId: 1, active: true, title: 'Patch', url: 'https://patch.test/' }), captureVisibleTab: async () => 'data:image/jpeg;base64,AA==' },
    scripting: { executeScript: async ({ args }) => {
      const [method] = args || [];
      const meta = { url: 'https://patch.test/', documentId: 'd1', layout, scroll };
      if (method === 'capturePrep') return [{ result: { v: { vp, ...meta, legend: '' } } }];
      if (method === 'viewMeta') return [{ result: { v: { viewport: vp, ...meta } } }];
      if (method === 'surfaceAppeared') return [{ result: { v: { key: 'k', desc: '[e1] canvas', rect, viewport: vp } } }];
      if (method === 'drag' || method === 'click') sent.push(method);
      return [{ result: { v: true } }];
    } },
  };
  agent.tabId = 55; agent.trusted = false; agent.overlay = false;
  const refused = async (view_id) => {
    resetCallGuard();
    try { await exec('drag', { start_x: 100, start_y: 100, to_x: 220, to_y: 170, space: 'image', view_id }); } catch (e) { return e; }
    assert.fail('the out-of-date view was used');
  };
  try {
    // Captured while the pane was still growing to its full size.
    const early = await captureView(55, { detail: 'normal', labels: false, crop: { x: 304, y: 253, w: 591, h: 394 } });
    layout = 'l2';
    const e = await refused(early.view_id);
    assert.match(e.message, /STALE_VIEW/);
    assert.match(e.imageText, /Crop origin \(300, 250\), 600×400 CSS pixels/);
    // A zoomed part of it, with only the layout moved: that part again.
    const part = await captureView(55, { detail: 'normal', labels: false, crop: { x: 400, y: 300, w: 200, h: 100 } });
    layout = 'l3';
    assert.match((await refused(part.view_id)).imageText, /Crop origin \(400, 300\), 200×100 CSS pixels/);
    // The page scrolled: that part is somewhere else, so the whole view.
    const gone = await captureView(55, { detail: 'normal', labels: false, crop: { x: 400, y: 300, w: 200, h: 100 } });
    scroll = { x: 0, y: 300 };
    assert.doesNotMatch((await refused(gone.view_id)).imageText, /Crop origin/);
    assert.deepEqual(sent, []);
  } finally {
    stub.restore();
    globalThis.chrome = oldChrome;
    agent.tabId = null;
  }
});

test('post-action Fresh view stays cropped to a small drawing surface and keeps pixel_changed accurate', async () => {
  const oldChrome = globalThis.chrome;
  let pixelVal = 80;
  let overlays = [];
  const stub = makeBitmapCanvasStub({ pixelFill: () => pixelVal });
  const vp = { w: 1400, h: 1000, dpr: 1 };
  const rect = { x: 300, y: 250, w: 600, h: 400 }; // 240k / 1.4M = 17% < 50%
  globalThis.chrome = {
    tabs: {
      get: async () => ({ id: 54, windowId: 1, active: true, title: 'Curve', url: 'https://curve.test/' }),
      captureVisibleTab: async () => 'data:image/jpeg;base64,AA==',
    },
    scripting: {
      executeScript: async ({ args }) => {
        const [method] = args || [];
        if (method === 'capturePrep') return [{ result: { v: { vp, scroll: { x: 0, y: 0 }, url: 'https://curve.test/', documentId: 'd1', layout: 'l1', legend: '' } } }];
        if (method === 'viewMeta') return [{ result: { v: { viewport: vp, scroll: { x: 0, y: 0 }, url: 'https://curve.test/', documentId: 'd1', layout: 'l1' } } }];
        if (method === 'viewport') return [{ result: { v: vp } }];
        if (method === 'surfaceAppeared') return [{ result: { v: { key: 'k-curve', desc: '[e1] canvas', rect, viewport: vp, ...(overlays.length ? { overlays, overlayCount: overlays.length } : {}) } } }];
        if (method === 'drag') return [{ result: { v: { text: 'Dragged (400, 350) on [e1] canvas to (520, 420)', surface: true, settleMs: 10 } } }];
        if (method === 'paintSettle') return [{ result: { v: 10 } }];
        return [{ result: { v: true } }];
      },
    },
  };
  agent.tabId = 54; agent.trusted = false; agent.overlay = false;
  try {
    const initial = await captureView(54, { detail: 'normal', labels: false, crop: rect });
    pixelVal = 190;
    resetCallGuard();
    const moved = await exec('drag', { start_x: 100, start_y: 100, to_x: 220, to_y: 170, space: 'image', view_id: initial.view_id });
    assert.match(moved.text, /Area screenshot of Curve/);
    assert.match(moved.text, /Crop origin \(300, 250\), 600×400 CSS pixels/);
    assert.equal(moved.metrics?.pixel_changed, true);

    // Follow-up no-op drag measured on the cropped fresh view stays cropped and detects pixel_changed: false.
    resetCallGuard();
    const still = await exec('drag', { start_x: 220, start_y: 170, to_x: 260, to_y: 200, space: 'image', view_id: moved.metrics.view_id });
    assert.match(still.text, /Area screenshot of Curve/);
    assert.equal(still.metrics?.pixel_changed, false);

    // Explicit view:"full" still returns a full-viewport screenshot.
    resetCallGuard();
    const full = await exec('drag', { start_x: 220, start_y: 170, to_x: 260, to_y: 200, space: 'image', view_id: still.metrics.view_id, view: 'full' });
    assert.match(full.text, /Fresh view:\nScreenshot of Curve/);
    assert.doesNotMatch(full.text, /Crop origin/);

    // Surfaces with interactive overlays fall back to a labelled full-viewport capture.
    overlays = ['e20'];
    resetCallGuard();
    const withPins = await exec('drag', { start_x: 400, start_y: 350, to_x: 520, to_y: 420, space: 'css' });
    assert.match(withPins.text, /Fresh view:\nScreenshot of Curve/);
  } finally {
    stub.restore();
    globalThis.chrome = oldChrome;
    agent.tabId = null;
  }
});
