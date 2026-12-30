// Tool reliability: a stale view whose target area is unchanged (F4), browser
// APIs that hang before refusing (F5), and the search-engine setting (E4).
// Run with: node --test test/tool-reliability.test.mjs (test/unit.mjs runs it too).
import { listeners } from '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const stubChrome = globalThis.chrome;
const { exec, agent, detachAll, resetCallGuard, CLIPBOARD_TIMEOUT_MS } = await import('../../src/tools/tools.js');
const { ViewRegistry, coordinateView, staleButUnchanged, sameViewExceptLayout } = await import('../../src/tools/visual.js');
const { systemPrompt, searchUrl, searchEngine, searchedOn, SEARCH_ENGINES } = await import('../../src/agent/prompt.js');

const meta = (over = {}) => ({ url: 'https://docs.test/d/1', documentId: 'doc', layout: 'L1', viewport: { w: 800, h: 600, dpr: 1 }, scroll: { x: 0, y: 0 }, ...over });
const settleWithTimers = async (p, t) => {
  let done = false;
  p.then(() => { done = true; }, () => { done = true; });
  for (let i = 0; i < 1000 && !done; i++) {
    await new Promise(setImmediate);
    t.mock.timers.tick(100);
  }
  if (!done) throw new Error('operation did not settle within 100s of virtual time');
  return p;
};

test('F4: a STALE_VIEW refusal says whether only the layout fingerprint moved', () => {
  const reg = new ViewRegistry();
  const v = reg.add({ tabId: 1, ...meta(), width: 800, height: 600, scale: { x: 1, y: 1 }, origin: null }, 'data:x');
  const err = (m) => { try { coordinateView(reg, { tabId: 1, view_id: v.view_id, space: 'image', meta: m }); } catch (e) { return e; } return null; };
  assert.equal(err(meta()), null);
  const layout = err(meta({ layout: 'L2' }));
  assert.equal(layout.code, 'STALE_VIEW'); assert.equal(layout.layoutOnly, true); assert.equal(layout.view.view_id, v.view_id);
  for (const m of [meta({ layout: 'L2', scroll: { x: 0, y: 40 } }), meta({ documentId: 'next' }), meta({ url: 'https://docs.test/d/2' }), meta({ viewport: { w: 800, h: 500, dpr: 1 } })]) {
    const e = err(m);
    assert.equal(e.code, 'STALE_VIEW'); assert.equal(e.layoutOnly, false, JSON.stringify(m));
  }
  assert.ok(sameViewExceptLayout({ tabId: 1, ...meta() }, { tabId: 1, ...meta({ layout: 'L9' }) }));
});

test('F4: staleButUnchanged goes ahead only on a layout-only refusal, the same capture geometry and pixels that did not change', () => {
  const old = { tabId: 1, ...meta(), width: 800, height: 600, origin: null, view_id: 3 };
  const e = { code: 'STALE_VIEW', layoutOnly: true, view: old };
  const fresh = { ...old, layout: 'L2' };
  const same = { changed: false, mean_delta: 0 };
  assert.equal(staleButUnchanged(e, fresh, same), true);
  assert.equal(staleButUnchanged(e, fresh, { changed: true }), false, 'pixels changed');
  assert.equal(staleButUnchanged(e, fresh, null), false, 'no pixel evidence');
  assert.equal(staleButUnchanged({ ...e, layoutOnly: false }, fresh, same), false);
  assert.equal(staleButUnchanged({ ...e, code: 'NO_VIEW' }, fresh, same), false);
  assert.equal(staleButUnchanged(e, { ...fresh, scroll: { x: 0, y: 1 } }, same), false, 'scrolled since');
  assert.equal(staleButUnchanged(e, { ...fresh, width: 640, height: 480 }, same), false, 'another capture size');
  assert.equal(staleButUnchanged({ ...e, view: { ...old, origin: { x: 10, y: 10 } } }, fresh, same), false, 'a crop');
});

// A page whose capture pixels and layout fingerprint the test sets.
function canvasPage(page) {
  const input = [];
  const fill = (tag) => (/B/.test(tag) ? 200 : 10);
  globalThis.createImageBitmap = async (blob) => ({ width: 800, height: 600, tag: await blob.text(), close() {} });
  globalThis.OffscreenCanvas = class {
    constructor(w, h) { this.width = w; this.height = h; this.tag = ''; }
    getContext() {
      const c = this;
      return new Proxy({ measureText: () => ({ width: 20 }) }, { get: (o, k) => {
        if (k === 'drawImage') return (bmp) => { c.tag = bmp.tag || c.tag; };
        if (k === 'getImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(fill(c.tag)) });
        return o[k] ?? (() => {});
      }, set: () => true });
    }
    async convertToBlob() { return new Blob([this.tag || 'image'], { type: 'image/jpeg' }); }
  };
  globalThis.FileReader = class {
    async readAsDataURL(blob) { this.result = `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`; this.onload(); }
  };
  globalThis.chrome = {
    tabs: {
      get: async () => ({ id: 1, windowId: 1, active: true, title: 'Doc', url: page.url }),
      query: async () => [{ id: 1, windowId: 1, active: true, url: page.url }],
      captureVisibleTab: async () => `data:image/jpeg;base64,${Buffer.from(`px:${page.pixels}`).toString('base64')}`,
    },
    scripting: { executeScript: async ({ args }) => {
      const [method, values] = args || [];
      const { pixels, ...m } = page;
      if (method === 'viewMeta') return [{ result: { v: structuredClone(m) } }];
      if (method === 'capturePrep') return [{ result: { v: { url: page.url, documentId: page.documentId, layout: page.layout, scroll: structuredClone(page.scroll), vp: structuredClone(page.viewport), legend: '' } } }];
      if (method === 'click') { input.push(values); return [{ result: { v: { text: `Clicked (${values.x}, ${values.y}) on [e5] div "page"`, coordinate: true, x: values.x, y: values.y } } }]; }
      return [{ result: { v: null } }];
    } },
    debugger: { attach: async () => {}, detach: async () => {}, sendCommand: async () => ({}) },
    permissions: { contains: async () => true },
  };
  agent.tabId = 1; agent.trusted = false; agent.overlay = false; agent.vision = true;
  resetCallGuard?.();
  return input;
}
const restore = () => { const o = { ...globalThis }; return () => { for (const k of ['createImageBitmap', 'OffscreenCanvas', 'FileReader', 'chrome']) globalThis[k] = o[k]; }; };

test('F4: a click on a view that is stale only by layout goes ahead when the target area looks the same, and still refuses otherwise', async () => {
  const back = restore();
  const page = { ...meta(), pixels: 'A' };
  const input = canvasPage(page);
  try {
    const shot = await exec('screenshot', {});
    const id = shot.metrics.view_id;
    assert.ok(id);
    // Something moved somewhere (a caret, a comment card): the fingerprint changed, the pixels didn't.
    page.layout = 'L2';
    const r = await exec('click', { space: 'image', view_id: id, x: 300, y: 200 });
    assert.equal(input.length, 1);
    assert.match(r.text, new RegExp(`View ${id} was out of date only in page layout; the area around the target looked the same in a fresh capture`));
    // The page really changed under the target: refused before any input, with a fresh view.
    page.layout = 'L3'; page.pixels = 'B';
    let e = await exec('click', { space: 'image', view_id: id, x: 300, y: 200 }).catch((x) => x);
    assert.match(e.message, /STALE_VIEW/); assert.ok(e.image); assert.equal(input.length, 1);
    // Scrolled since: refused whatever the pixels say.
    page.pixels = 'A'; page.scroll = { x: 0, y: 120 };
    e = await exec('click', { space: 'image', view_id: id, x: 300, y: 200 }).catch((x) => x);
    assert.match(e.message, /STALE_VIEW/); assert.equal(input.length, 1);
  } finally {
    await detachAll(); back();
    agent.tabId = null; agent.trusted = false; agent.vision = true;
  }
});

test('F5: a page call on a tab the browser discarded fails in seconds and says so', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'], now: 0 });
  const back = restore();
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 1, windowId: 1, active: false, discarded: true, title: 'Doc', url: 'https://docs.test/' }), query: async () => [] },
    scripting: { executeScript: () => new Promise(() => {}) },
    permissions: { contains: async () => true },
  };
  agent.tabId = 1; agent.trusted = false; agent.overlay = false;
  resetCallGuard?.();
  const t0 = Date.now();
  try {
    const pending = exec('find', { query: 'Save' }).catch((x) => x);
    const e = await settleWithTimers(pending, t);
    assert.match(e.message, /the browser has discarded this tab to save memory\. Bring it back first: tab_switch to it, or navigate with url "reload"/);
    assert.ok(Date.now() - t0 < 8000, `took ${Date.now() - t0} ms`);
  } finally { back(); agent.tabId = null; }
});

test('F5: a system clipboard read the browser never answers fails after CLIPBOARD_TIMEOUT_MS with a way around it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'], now: 0 });
  const back = restore();
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 1, windowId: 1, active: true, title: 'Doc', url: 'https://docs.test/' }), query: async () => [{ id: 1, active: true }] },
    scripting: { executeScript: async () => [{ result: { v: null } }] },
    debugger: { attach: async () => {}, detach: async () => {},
      sendCommand: (_, method, p) => (method === 'Runtime.evaluate' && /readText/.test(p?.expression || '') ? new Promise(() => {}) : Promise.resolve({})) },
    permissions: { contains: async () => true },
  };
  agent.tabId = 1; agent.trusted = true;
  resetCallGuard?.();
  const t0 = Date.now();
  try {
    const pending = exec('clipboard', { action: 'read', system: true }).catch((x) => x);
    const e = await settleWithTimers(pending, t);
    assert.match(e.message, new RegExp(`Reading the system clipboard got no answer from the browser in ${CLIPBOARD_TIMEOUT_MS / 1000} s: clipboard access is blocked`));
    assert.match(e.message, /agent clipboard \(clipboard read without system\)/);
    assert.ok(Date.now() - t0 < CLIPBOARD_TIMEOUT_MS + 4000, `took ${Date.now() - t0} ms`);
  } finally { await detachAll(); back(); agent.tabId = null; agent.trusted = false; }
});

test('E4: the search engine setting changes the prompt and plain-text navigate; Google keeps the prompt byte-identical', () => {
  const base = { mac: true, date: 'd' };
  assert.equal(systemPrompt(base), systemPrompt({ ...base, search: 'google' }));
  assert.equal(systemPrompt(base), systemPrompt({ ...base, search: 'nonsense' }));
  assert.match(systemPrompt(base), /a site's search results \(https:\/\/www\.google\.com\/search\?q=…, https:\/\/en\.wikipedia\.org/);
  const ddg = systemPrompt({ ...base, search: 'duckduckgo' });
  assert.match(ddg, /a site's search results \(https:\/\/duckduckgo\.com\/\?q=…, https:\/\/en\.wikipedia\.org\/w\/index\.php\?search=…, https:\/\/github\.com\/search\?q=…/);
  assert.doesNotMatch(ddg, /google\.com/);
  for (const id of Object.keys(SEARCH_ENGINES)) assert.ok(searchUrl(id, 'a b&c').endsWith('a%20b%26c'), id);
  assert.equal(searchEngine('bing'), 'bing'); assert.equal(searchEngine('toString'), 'google'); assert.equal(searchEngine(undefined), 'google');
  assert.equal(searchUrl('kagi', 'x'), 'https://kagi.com/search?q=x');
});

test('searchedOn: results pages name their engine; other pages do not', () => {
  for (const [id, e] of Object.entries(SEARCH_ENGINES)) assert.equal(searchedOn(searchUrl(id, 'a b')), e.label);
  assert.equal(searchedOn('https://www.google.ca/search?q=x&hl=en'), 'Google');
  assert.equal(searchedOn('https://www.google.co.uk/search?q=x'), 'Google');
  for (const u of ['https://www.google.com/', 'https://www.google.com/search', 'https://www.google.com/maps?q=x', 'https://mail.google.com/search?q=x', 'https://github.com/search?q=x', 'e12', '', undefined]) assert.equal(searchedOn(u), null, String(u));
});

test('E4: navigate with plain text searches on the chosen engine', async () => {
  const back = restore();
  const opened = [];
  const done = () => setTimeout(() => { for (const f of listeners['tabs.onUpdated'] || []) f(1, { status: 'complete' }); }, 0);
  const own = {
    tabs: { get: async () => ({ id: 1, windowId: 1, active: true, status: 'complete', title: 'x', url: 'https://example.test/' }), query: async () => [{ id: 1, active: true }],
      update: async (id, p) => { opened.push(p.url); done(); return { id: 1 }; }, onUpdated: stubChrome.tabs.onUpdated, onRemoved: stubChrome.tabs.onRemoved },
    scripting: { executeScript: async () => [{ result: { v: null } }] },
    permissions: { contains: async () => true },
  };
  globalThis.chrome = new Proxy(own, { get: (o, k) => o[k] ?? stubChrome[k] });
  agent.tabId = 1; agent.trusted = false; agent.search = 'brave';
  resetCallGuard?.();
  try {
    await exec('navigate', { url: 'cam plant water storage' }).catch(() => {});
    assert.equal(opened[0], 'https://search.brave.com/search?q=cam%20plant%20water%20storage');
  } finally { back(); agent.tabId = null; agent.search = 'google'; }
});

test('opening view: a run that starts on a document gets its text, whole when short, else the outline of all of it', async () => {
  const { openingRead, OPENING_READ } = await import('../../src/tools/tools.js');
  const { packOf } = await import('../../sites/index.js');
  const gdocs = packOf('gdocs_read');
  const calls = [];
  const call = (texts) => async (name, a) => { calls.push({ name, ...a }); return { text: texts[calls.length - 1] }; };
  assert.equal(await openingRead(gdocs, 7, call(['Title: Notes\n\n¶1 All of it'])), 'Title: Notes\n\n¶1 All of it');
  assert.deepEqual(calls, [{ name: 'gdocs_read', tab_id: 7, max_chars: OPENING_READ.chars, full: true }]);
  // A long one: the clipped outline covers the whole document, the start of the full text doesn't.
  calls.length = 0;
  assert.equal(await openingRead(gdocs, 7, call(['¶1 long\n… (9000 more chars; pass offset:8000 or larger max_chars)', 'outline'])), 'outline');
  assert.equal(calls[1].full, undefined);
  // A failed read, or a site without one, leaves the ordinary opening view.
  assert.equal(await openingRead(gdocs, 7, async () => { throw new Error('HTTP 429'); }), '');
  assert.equal(await openingRead({ id: 'x' }, 7, async () => { throw new Error('not called'); }), '');
});
