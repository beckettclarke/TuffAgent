// Unit tests for the panel-side modules that don't need a browser:
// node test/unit.mjs
import assert from 'node:assert/strict';

// Just enough of the extension APIs for tools.js to load.
const listeners = {};
const ev = (key) => ({
  addListener(fn) { (listeners[key] ||= []).push(fn); },
  removeListener(fn) { const l = listeners[key]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } },
});
globalThis.chrome = new Proxy({}, { get: (_, ns) => new Proxy({}, { get: (_, k) => (/^on[A-Z]/.test(k) ? ev(`${String(ns)}.${String(k)}`) : () => Promise.resolve()) }) });
globalThis.navigator ??= { platform: 'MacIntel' };

const { parseArgs, preLabel, exec, agent, setLockedTab, toolsFor, BROWSER_ONLY_TOOLS, DISABLED_TOOLS, TOOLS, normalize, detachAll } = await import('../tools.js');
const { complete, apiError } = await import('../llm.js');
const { ViewRegistry, sameView, reasoningEffort, escalateReasoning, summarizeRun, validateBurstArgs, validateRepeatArgs, validateDragPathsArgs, coordinateView, mapPoint, initialTurnMessages, admitImages, skippedView, trimCutoffs, MAX_SQUEEZE, validateRegion, captureOutputSize } = await import('../visual.js');

let failed = 0;
const test = async (name, fn) => {
  try { await fn(); console.log('ok  ', name); }
  catch (e) { failed++; console.log('FAIL', name, '\n     ', e.message); }
};

// ── Tool arguments ──
await test('parseArgs: plain JSON', () => assert.deepEqual(parseArgs('{"ref":"e1"}'), { ref: 'e1' }));
await test('parseArgs: empty is no arguments', () => assert.deepEqual(parseArgs(''), {}));
await test('parseArgs: double-encoded', () => assert.deepEqual(parseArgs(JSON.stringify('{"a":1}')), { a: 1 }));
await test('parseArgs: trailing comma', () => assert.deepEqual(parseArgs('{"a":1,}'), { a: 1 }));
await test('parseArgs: raw newline in a string', () => assert.deepEqual(parseArgs('{"text":"a\nb"}'), { text: 'a\nb' }));
await test('parseArgs: missing braces', () => assert.deepEqual(parseArgs('"url": "x.com"'), { url: 'x.com' }));
await test('parseArgs: code fence', () => assert.deepEqual(parseArgs('```json\n{"a":2}\n```'), { a: 2 }));
await test('parseArgs: garbage is null', () => assert.equal(parseArgs('{"a": '), null));
await test('parseArgs: arrays are not arguments', () => assert.equal(parseArgs('[1,2]'), null));

// ── Aliases (seen through preLabel, which normalizes like exec) ──
await test('alias: click_element with element index', () => assert.equal(preLabel('click_element', { element: 5 }), 'Clicking'));
await test('alias: go_to_url', () => assert.match(preLabel('go_to_url', { url: 'example.com' }), /^Going to example\.com/));
await test('alias: go_back', () => assert.equal(preLabel('go_back', {}), 'Going back'));
await test('alias: scroll_down', () => assert.equal(preLabel('scroll_down', {}), 'Scrolling down'));
await test('label: click by target', () => assert.equal(preLabel('click', { target: 'Add to cart' }), 'Clicking “Add to cart”'));

// ── Visual context, coordinate safety and reasoning ──
const meta = (over = {}) => ({ tabId: 1, url: 'https://app.test/', documentId: 'doc', layout: 'layout', viewport: { w: 800, h: 600, dpr: 2 }, scroll: { x: 0, y: 0 }, ...over });
const capture = (registry, over = {}, image = 'image') => registry.add({ ...meta(), width: 400, height: 300, scale: { x: 2, y: 2 }, ...over }, image);

await test('reasoning: navigation and deterministic DOM work use Low in Auto', () => {
  assert.equal(reasoningEffort('Open example.com and click Save'), 'low');
  assert.equal(reasoningEffort('Book the dates'), 'low');
});
await test('reasoning: counting, analysis and visual tasks use Medium without benchmark-specific regexes', () => {
  assert.equal(reasoningEffort('Count the shapes'), 'medium');
  assert.equal(reasoningEffort('Compare these two designs'), 'medium');
  assert.equal(reasoningEffort('Read this page and extract the key points'), 'medium');
  assert.equal(reasoningEffort('Drop a pin', 'auto', { visual: true }), 'medium');
  assert.equal(reasoningEffort('Rank by value'), 'low');
  assert.equal(reasoningEffort('Wire the flowchart connectors'), 'low');
});
await test('reasoning: known coordinates stay Low and explicit choices are unchanged', () => {
  assert.equal(reasoningEffort('Click (100, 200) three times', 'auto', { visual: true }), 'low');
  assert.equal(reasoningEffort('Count the shapes', 'high'), 'high');
  assert.equal(reasoningEffort('Open a page', 'medium'), 'medium');
});
await test('reasoning: Auto escalates within a section and resets cleanly on new non-visual headings', () => {
  assert.equal(escalateReasoning('low', 'auto', { heading: 'Settings' }), 'low');
  assert.equal(escalateReasoning('low', 'auto', { heading: 'Inspect chart', visual: true }), 'medium');
  assert.equal(escalateReasoning('low', 'auto', { heading: 'Ordinary form', probes: 3 }), 'medium');
  // Staying on the same heading keeps Medium once escalated.
  assert.equal(escalateReasoning('medium', 'auto', { heading: 'Ordinary form', prevHeading: 'Ordinary form' }), 'medium');
  // Moving to a new ordinary heading drops back down to Low instead of ratcheting permanently.
  assert.equal(escalateReasoning('medium', 'auto', { heading: 'Checkout', prevHeading: 'Inspect chart', visual: false, probes: 0 }), 'low');
  // Moving to a new visual heading stays Medium.
  assert.equal(escalateReasoning('medium', 'auto', { heading: 'Map view', prevHeading: 'Inspect chart', visual: true, probes: 0 }), 'medium');
  assert.equal(escalateReasoning('low', 'high', { heading: 'Settings', probes: 9 }), 'high');
});
await test('run summary: attributes model and tool metrics to the latest observed task heading', () => {
  const rows = summarizeRun([
    { type: 'llm', ms: 100, ttft: 40, usage: { cost: 0.1, total_tokens: 1000 } },
    { type: 'tool', name: 'read_page', ms: 10, ok: true, result: '[e2] h2 "Count the shapes"' },
    { type: 'llm', ms: 200, ttft: 50, usage: { cost: 0.2, total_tokens: 2000 } },
    { type: 'tool', name: 'screenshot', ms: 20, capture_ms: 8, ok: true },
    { type: 'tool', name: 'drag', ms: 30, ok: false },
  ]);
  assert.equal(rows.length, 2); assert.equal(rows[0].rounds, 1); assert.equal(rows[1].task, 'Count the shapes');
  assert.equal(rows[1].rounds, 1); assert.equal(rows[1].model_ms, 200); assert.equal(rows[1].tool_ms, 60);
  assert.equal(rows[1].captures, 1); assert.equal(rows[1].failures, 1); assert.equal(rows[1].tools.drag, 1);
});

await test('burst: accepts 1–20 independent points and defaults to CSS/auto', () => {
  const a = validateBurstArgs({ points: [{ x: 1, y: 2 }] });
  assert.deepEqual(a.points, [{ x: 1, y: 2 }]); assert.equal(a.space, 'css'); assert.equal(a.view, 'auto');
  assert.equal(validateBurstArgs({ points: Array.from({ length: 20 }, () => ({ x: 1, y: 2 })) }).points.length, 20);
});
await test('burst: mixed singular/plural, empty and over-limit arrays fail', () => {
  for (const a of [{ x: 1, y: 2, points: [{ x: 2, y: 3 }] }, { points: [] }, { points: Array.from({ length: 21 }, () => ({ x: 1, y: 2 })) }]) {
    assert.throws(() => validateBurstArgs(a), /INVALID_ARGUMENT/);
  }
});
await test('burst: malformed points, targets and delays fail during pure validation', () => {
  assert.throws(() => validateBurstArgs({ points: [{ x: NaN, y: 2 }] }), /finite numeric/);
  assert.throws(() => validateBurstArgs({ points: [{ x: null, y: 2 }] }), /finite numeric/);
  assert.throws(() => validateBurstArgs({ points: [{ x: 1, y: 2 }], target: 'Save' }), /cannot also name/);
  assert.throws(() => validateBurstArgs({ points: [{ x: 1, y: 2 }], settle_ms: 401 }), /0 to 400/);
});
await test('burst: invalid complete arguments fail before any browser API side effect', async () => {
  const old = globalThis.chrome;
  globalThis.chrome = new Proxy({}, { get: () => { throw new Error('browser API touched'); } });
  try { await assert.rejects(exec('click', { x: 1, y: 2, points: [{ x: 2, y: 3 }] }), /INVALID_ARGUMENT/); }
  finally { globalThis.chrome = old; }
});
await test('repeat: bounded ordinary-element repetition rejects ambiguous side-effect forms', async () => {
  assert.equal(validateRepeatArgs({ ref: 'e2', repeat: 4 }), 4);
  for (const a of [{ ref: 'e2', repeat: 1 }, { ref: 'e2', repeat: 21 }, { x: 2, y: 3, repeat: 2 }, { ref: 'e2', repeat: 2, clicks: 2 }, { repeat: 2 }]) assert.throws(() => validateRepeatArgs(a), /INVALID_ARGUMENT/);
  const old = globalThis.chrome;
  globalThis.chrome = new Proxy({}, { get: () => { throw new Error('browser API touched'); } });
  try { await assert.rejects(exec('click', { x: 2, y: 3, repeat: 2 }), /INVALID_ARGUMENT/); }
  finally { globalThis.chrome = old; }
});
await test('disabled tools: hidden from toolsFor and blocked in exec by default', async () => {
  const exposed = toolsFor(true, []).map((t) => t.function.name);
  for (const name of ['surface_inspect', 'drag_paths', 'reorder']) {
    assert.ok(DISABLED_TOOLS.has(name), `${name} should be in DISABLED_TOOLS`);
    assert.equal(exposed.includes(name), false, `${name} should be hidden from toolsFor`);
    await assert.rejects(exec(name, {}), /currently disabled/);
  }
  await assert.rejects(exec('drag', { paths: [{ x: 1, y: 2, to_x: 3, to_y: 4 }] }), /currently disabled/);
  // Borderline real-world tools remain enabled.
  assert.ok(exposed.includes('click_points'));
  assert.ok(exposed.includes('scroll'));
  assert.ok(exposed.includes('screenshot'));
});
await test('drag paths: complete plural validation happens before input when enabled', async () => {
  const a = validateDragPathsArgs({ paths: [{ x: 1, y: 2, to_x: 3, to_y: 4 }] });
  assert.deepEqual(a.paths, [{ x: 1, y: 2, to_x: 3, to_y: 4 }]);
  assert.deepEqual(validateDragPathsArgs({ paths: [[1, 2, 3, 4], { ref: 'e1', to_ref: 'e2' }, { ref: 'e3', to_x: 5, to_y: 6 }] }).paths,
    [{ x: 1, y: 2, to_x: 3, to_y: 4 }, { ref: 'e1', to_ref: 'e2' }, { ref: 'e3', to_x: 5, to_y: 6 }]);
  for (const paths of [[], Array.from({ length: 21 }, () => ({ x: 1, y: 2, to_x: 3, to_y: 4 })), [{ x: 1, y: 2, to_x: 3 }], [{ ref: 'e1', x: 1, y: 2, to_x: 3, to_y: 4 }]]) assert.throws(() => validateDragPathsArgs({ paths }), /INVALID_ARGUMENT/);
  assert.throws(() => validateDragPathsArgs({ paths: [{ x: 1, y: 2, to_x: 3, to_y: 4 }], x: 1 }), /INVALID_ARGUMENT/);
  const old = globalThis.chrome;
  DISABLED_TOOLS.delete('drag_paths');
  globalThis.chrome = new Proxy({}, { get: () => { throw new Error('browser API touched'); } });
  try {
    await assert.rejects(exec('drag', { paths: [{ x: 1, y: 2, to_x: 3 }] }), /INVALID_ARGUMENT/);
    await assert.rejects(exec('drag_paths', { paths: [{ x: 1, y: 2, to_x: 3 }] }), /INVALID_ARGUMENT/);
  }
  finally { DISABLED_TOOLS.add('drag_paths'); globalThis.chrome = old; }
});
await test('schemas: click, drag, and surface_inspect have no nested keys colliding with outer coordinates', () => {
  for (const name of ['click', 'drag', 'surface_inspect']) {
    const tool = TOOLS.find((t) => t.function.name === name);
    assert.ok(tool, `missing tool ${name}`);
    const props = tool.function.parameters.properties;
    for (const [k, v] of Object.entries(props)) {
      assert.equal(v.properties, undefined, `${name}.${k} should not have nested object properties`);
      assert.equal(v.items?.properties, undefined, `${name}.${k} should not have nested array item object properties`);
    }
  }
  assert.ok(TOOLS.find((t) => t.function.name === 'click_points')?.function.parameters.required.includes('points'));
  assert.ok(TOOLS.find((t) => t.function.name === 'drag_paths')?.function.parameters.required.includes('paths'));
});
await test('normalize: drag accepts from/to point aliases, hold_ms, and ref normalization in paths', () => {
  const [, d] = normalize('drag', { from: { x: 10, y: 20 }, to: { x: 30, y: 40 }, hold_ms: 120 });
  assert.deepEqual({ x: d.x, y: d.y, to_x: d.to_x, to_y: d.to_y, hold: d.hold }, { x: 10, y: 20, to_x: 30, to_y: 40, hold: 120 });
  const [, dp] = normalize('drag_paths', { paths: [{ ref: '[e1]', to_ref: '2' }] });
  assert.deepEqual(dp.paths, [{ ref: 'e1', to_ref: 'e2' }]);
});
await test('tools: drag_paths measures incremental SVG state per stroke and always releases mouse on failure', async () => {
  const oldChrome = globalThis.chrome;
  const events = [], stateCalls = [];
  let stroke = 0, failMove = false;
  const page = { tabId: 9, url: 'https://svg.test/', documentId: 'doc', layout: 'stable', viewport: { w: 800, h: 600, dpr: 1 }, scroll: { x: 0, y: 0 } };
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 9, windowId: 1, active: true, title: 'SVG', url: page.url }) },
    scripting: { executeScript: async ({ args }) => {
      const [method, values] = args || [];
      if (method === 'viewMeta') return [{ result: { v: structuredClone(page) } }];
      if (method === 'dragBurstPoints') return [{ result: { v: values[0].paths.map((p, i) => ({ x1: p.x ?? 10, y1: p.y ?? 20, x2: p.to_x ?? 100, y2: p.to_y ?? 120, desc: `p${i}`, surface: true, draggable: false, vectorBefore: { shapes: 2, paths: 0, signature: 's0', pathDs: [] } })) } }];
      if (method === 'surfaceState') { stateCalls.push(stroke); return [{ result: { v: { shapes: 2 + stroke, paths: stroke, signature: `s${stroke}`, pathDs: [] } } }]; }
      if (method === 'surfaceDone') { stroke++; return [{ result: { v: ` (SVG structure changed: ${values[0].paths}→${stroke} paths)` } }]; }
      if (method === 'paintSettle') return [{ result: { v: 5 } }];
      throw new Error(`unexpected page method ${method}`);
    } },
    debugger: {
      attach: async () => {},
      detach: async () => {},
      onEvent: { addListener() {}, removeListener() {} },
      sendCommand: async (src, method, params) => {
        events.push({ method, ...params });
        if (failMove && params?.type === 'mouseMoved' && params?.buttons === 1) throw new Error('move boom');
        return {};
      },
    },
  };
  agent.tabId = 9; agent.trusted = true; agent.overlay = false;
  DISABLED_TOOLS.delete('drag_paths');
  try {
    const r = await exec('drag_paths', { paths: [{ x: 10, y: 20, to_x: 100, to_y: 120 }, { x: 30, y: 40, to_x: 200, to_y: 150 }], view: 'none' });
    assert.match(r.text, /0→1 paths/);
    assert.match(r.text, /1→2 paths/);
    assert.deepEqual(stateCalls, [1]);
    assert.equal(events.some((e) => e.method === 'Input.setInterceptDrags'), false);
    assert.equal(events.filter((e) => e.type === 'mouseReleased').length, 2);

    // Mid-stroke failure must still dispatch mouseReleased in finally.
    failMove = true;
    const beforeRel = events.filter((e) => e.type === 'mouseReleased').length;
    await assert.rejects(exec('drag_paths', { paths: [{ x: 10, y: 20, to_x: 100, to_y: 120 }], view: 'none' }), /move boom/);
    assert.equal(events.filter((e) => e.type === 'mouseReleased').length, beforeRel + 1);
  } finally {
    DISABLED_TOOLS.add('drag_paths');
    await detachAll();
    globalThis.chrome = oldChrome; agent.trusted = false; agent.tabId = null;
  }
});

await test('coordinates: image space maps through the selected capture scale', () => {
  const registry = new ViewRegistry(); const view = capture(registry);
  const selected = coordinateView(registry, { tabId: 1, view_id: view.view_id, space: 'image', meta: meta() });
  assert.deepEqual(mapPoint({ x: 100, y: 50 }, selected, 'image', meta()), { x: 200, y: 100 });
});
await test('coordinates: cropped surface views add their CSS origin and compare identity', () => {
  const registry = new ViewRegistry(); const view = capture(registry, { origin: { x: 40, y: 60 } });
  assert.deepEqual(mapPoint({ x: 100, y: 50 }, view, 'image', meta()), { x: 240, y: 160 });
  assert.equal(sameView(view, meta()), true);
  assert.equal(sameView(view, meta({ origin: null })), false);
  assert.equal(sameView(view, meta({ origin: { x: 40, y: 60 } })), true);
});
await test('coordinates: image input requires view_id and rejects off-screen points', () => {
  const registry = new ViewRegistry(); const view = capture(registry);
  assert.throws(() => coordinateView(registry, { tabId: 1, space: 'image', meta: meta() }), /NO_VIEW/);
  assert.throws(() => mapPoint({ x: 401, y: 20 }, view, 'image', meta()), /OFF_SCREEN/);
  assert.throws(() => mapPoint({ x: 900, y: 20 }, null, 'css', meta()), /OFF_SCREEN/);
});
await test('coordinates: stale navigation, scroll and unknown views fail closed', () => {
  const registry = new ViewRegistry(); const view = capture(registry);
  assert.throws(() => coordinateView(registry, { tabId: 1, view_id: view.view_id, meta: meta({ documentId: 'next' }) }), /STALE_VIEW/);
  assert.throws(() => coordinateView(registry, { tabId: 1, view_id: view.view_id, meta: meta({ scroll: { x: 0, y: 20 } }) }), /STALE_VIEW/);
  assert.throws(() => coordinateView(registry, { tabId: 1, view_id: 999, meta: meta() }), /NO_VIEW/);
});
await test('coordinates: multiple retained views are ambiguous without current metadata', () => {
  const registry = new ViewRegistry(); capture(registry); capture(registry);
  assert.throws(() => coordinateView(registry, { tabId: 1, meta: null }), /AMBIGUOUS_VIEW/);
});
await test('view registry: retains eight per tab and invalidates navigation/scroll', () => {
  const registry = new ViewRegistry();
  for (let i = 0; i < 10; i++) capture(registry, { layout: String(i) });
  capture(registry, { tabId: 2 }, 'other');
  assert.equal(registry.list(1).length, 8); assert.equal(registry.list(1)[0].layout, '2'); assert.equal(registry.list(2).length, 1);
  const view = registry.list(1).at(-1);
  assert.equal(sameView(view, meta({ layout: '9' })), true);
  assert.equal(sameView(view, meta({ layout: '9', url: 'https://app.test/next' })), false);
  assert.equal(sameView(view, meta({ layout: '9', scroll: { x: 2, y: 0 } })), false);
});

await test('initial message: DOM context stays in the stable typed user text', () => {
  const out = initialTurnMessages('Summarize', '\n<context>', { visual: false, text: 'Initial page context' });
  assert.equal(out.length, 1); assert.equal(out[0]._display, 'Summarize'); assert.match(out[0].content, /Initial page context/);
});
await test('initial message: visual context is a user image, preserving typed and slim replay shape', () => {
  const out = initialTurnMessages('Count shapes', '', { visual: true, image: 'data:image/jpeg;base64,abc', text: 'view_id 1' });
  const typed = (m) => m.role === 'user' && !m._img && !m._hidden;
  assert.equal(out.length, 2); assert.equal(typed(out[0]), true); assert.equal(typed(out[1]), false);
  assert.equal(out[1].content[1].image_url.url, 'data:image/jpeg;base64,abc');
  const slim = out.map((m) => m._img ? { ...m, content: '[screenshot]' } : m);
  assert.equal(slim[0]._display, 'Count shapes'); assert.equal(slim[1].content, '[screenshot]');
});
await test('image admission: only byte-identical consecutive images are omitted', () => {
  const a = { url: 'A', text: 'view 1' }, b = { url: 'B', text: 'view 2' };
  const out = admitImages([a, a, b, a], null);
  assert.deepEqual(out.admitted.map((x) => x.url), ['A', 'B', 'A']);
  assert.equal(out.notes.length, 1); assert.match(out.notes[0], /byte-identical/); assert.equal(out.previous, 'A');
  assert.equal(admitImages([{ ...a, url: 'A2' }], 'A').admitted.length, 1);
});
await test('view:none: no stale image, screenshotSkipped and null pixel outcomes', () => {
  const out = skippedView([{ x: 1, y: 2 }, { x: 3, y: 4 }]);
  assert.equal(out.screenshotSkipped, true); assert.equal(out.pixel_changed, null); assert.equal(out.image, undefined);
  assert.deepEqual(out.points.map((p) => p.pixel_changed), [null, null]);
});
await test('trimCutoffs: evicts tool results and screenshots in coarse cache-aligned batches', () => {
  assert.equal(MAX_SQUEEZE, 3);
  // First 15 screenshots stay pinned (imgFrom=0) so visual loops do not thrash prompt cache.
  for (let n = 1; n <= 15; n++) assert.equal(trimCutoffs(10, n, 0).imgFrom, 0);
  // 16th screenshot evicts 0..11 in one batch, then 16..27 stay stable.
  for (let n = 16; n <= 27; n++) assert.equal(trimCutoffs(10, n, 0).imgFrom, 12);
  // Tool compaction stays at 0 through 31 results, then steps by 20.
  assert.equal(trimCutoffs(31, 1, 0).fullFrom, 0);
  assert.equal(trimCutoffs(32, 1, 0).fullFrom, 20);
  // Overflow squeeze >= 2 drops all screenshots.
  assert.equal(trimCutoffs(10, 4, 2).imgFrom, 4);
});
await test('scroll find: preLabel describes scroll-to-text search', () => {
  assert.equal(preLabel('scroll', { find: 'ORD-1366-J' }), 'Scrolling to “ORD-1366-J”');
});
await test('region & area screenshots: validates region, zooms small crops, and maps surface_inspect region to CSS crop', async () => {
  assert.deepEqual(validateRegion([10, 20, 100, 80]), { x: 10, y: 20, w: 100, h: 80 });
  assert.throws(() => validateRegion([10, 20, 2, 80]), /INVALID_ARGUMENT/);
  assert.throws(() => validateRegion([10, 20, 100]), /INVALID_ARGUMENT/);
  // Small cropped region (128x128 physical px) zooms up 4x to 512x512 in normal detail.
  assert.deepEqual(captureOutputSize(128, 128, { originW: 64, specWidth: 1280, detail: 'normal', cropped: true }), { w: 512, h: 512 });
  // Full-canvas Retina crop (1502x830 physical px, 751 CSS px) preserves detail up to 1280px instead of crushing to 751px.
  assert.equal(captureOutputSize(1502, 830, { originW: 751, specWidth: 1280, detail: 'normal', cropped: true }).w, 1280);
  // Full-viewport normal capture preserves Retina physical pixels up to specWidth (instead of crushing to 1x CSS originW).
  assert.equal(captureOutputSize(2242, 1668, { originW: 1121, specWidth: 1440, detail: 'normal', cropped: false }).w, 1440);
  // Full-viewport fast capture respects the 640px cap.
  assert.equal(captureOutputSize(1600, 1200, { originW: 800, specWidth: 640, detail: 'fast', cropped: false }).w, 640);
  assert.equal(preLabel('screenshot', { region: [10, 20, 100, 100] }), 'Capturing area screenshot');
  assert.equal(preLabel('screenshot', { ref: 'e5' }), 'Capturing area screenshot');

  // Validation rejects combining region with ref before touching browser APIs.
  const oldChrome = globalThis.chrome;
  globalThis.chrome = new Proxy({}, { get: () => { throw new Error('browser API touched'); } });
  try {
    await assert.rejects(exec('screenshot', { region: [0, 0, 50, 50], ref: 'e1' }), /INVALID_ARGUMENT/);
    await assert.rejects(exec('screenshot', { region: [0, 0, 1, 1] }), /INVALID_ARGUMENT/);
  } finally { globalThis.chrome = oldChrome; }

  // surface_inspect with region + view:"full" crops the exact region (mapped via info.rect + info.scale), not the whole canvas.
  const oldBitmap = globalThis.createImageBitmap, oldCanvas = globalThis.OffscreenCanvas, oldReader = globalThis.FileReader, oldFetch = globalThis.fetch;
  const drawArgs = [];
  globalThis.createImageBitmap = async () => ({ width: 2242, height: 1668, close() {} });
  globalThis.OffscreenCanvas = class {
    constructor(w, h) { this.width = w; this.height = h; }
    getContext() { return { imageSmoothingEnabled: true, drawImage(...a) { drawArgs.push(a); } }; }
    async convertToBlob() { return new Blob(['crop'], { type: 'image/jpeg' }); }
  };
  globalThis.FileReader = class {
    async readAsDataURL(blob) { this.result = `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`; this.onload(); }
  };
  globalThis.fetch = async () => new Response(Buffer.from([1, 2, 3]));
  globalThis.chrome = {
    tabs: {
      get: async () => ({ id: 12, windowId: 1, active: true, title: 'Canvas', url: 'https://canvas.test/' }),
      captureVisibleTab: async () => 'data:image/jpeg;base64,AAAA',
    },
    scripting: { executeScript: async ({ args }) => {
      const [method] = args || [];
      if (method === 'surfaceInspect') return [{ result: { v: { kind: 'canvas', rect: { x: 300, y: 200, w: 760, h: 420 }, scale: { x: 0.5, y: 0.5 }, region: { x: 400, y: 500, w: 200, h: 160 } } } }];
      if (method === 'capturePrep') return [{ result: { v: { url: 'https://canvas.test/', documentId: 'd', layout: 'l', scroll: { x: 0, y: 0 }, vp: { w: 1121, h: 834, dpr: 2 }, legend: '' } } }];
      if (method === 'captureDone') return [{ result: { v: true } }];
      return [{ result: { v: '' } }];
    } },
  };
  agent.tabId = 12; agent.trusted = false; agent.overlay = false;
  DISABLED_TOOLS.delete('surface_inspect');
  try {
    const r = await exec('surface_inspect', { operation: 'info', region: [400, 500, 200, 160], view: 'full' });
    // CSS crop should be origin (300 + 400*0.5, 200 + 500*0.5) = (500, 450), size (100, 80).
    assert.match(r.text, /Crop origin \(500, 450\), 100×80 CSS pixels/);
    assert.ok(r.image);
    assert.equal(drawArgs.length, 1);
    assert.equal(Math.round(drawArgs[0][1]), 1000); // 500 * 2 DPR
    assert.equal(Math.round(drawArgs[0][2]), 900);  // 450 * 2 DPR
  } finally {
    DISABLED_TOOLS.add('surface_inspect');
    globalThis.chrome = oldChrome; globalThis.createImageBitmap = oldBitmap; globalThis.OffscreenCanvas = oldCanvas; globalThis.FileReader = oldReader; globalThis.fetch = oldFetch;
    agent.tabId = null;
  }
});
await test('surface_inspect: serializes compact JSON without pretty-print bloat when enabled', async () => {
  const oldChrome = globalThis.chrome;
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 7, windowId: 1, active: true, title: 'Canvas', url: 'https://canvas.test/' }) },
    scripting: { executeScript: async ({ args }) => {
      if (args?.[0] === 'surfaceInspect') return [{ result: { v: { count: 2, shape_counts: { triangle: 2 }, by_color: [{ rgb: [62, 99, 221], count: 2, shapes: { triangle: 2 } }], kind: 'canvas' } } }];
      return [{ result: { v: '' } }];
    } },
  };
  agent.tabId = 7; agent.trusted = false; agent.overlay = false;
  DISABLED_TOOLS.delete('surface_inspect');
  try {
    const r = await exec('surface_inspect', { operation: 'components' });
    assert.equal(r.text.includes('\n'), false, 'JSON should be compact single-line');
    assert.match(r.text, /^\{"count":2,"shape_counts":\{"triangle":2\},"by_color":/);
  } finally {
    DISABLED_TOOLS.add('surface_inspect');
    globalThis.chrome = oldChrome; agent.tabId = null;
  }
});
await test('menu: hovers intermediate items first and skips clicking when hover already opens submenu', async () => {
  const oldChrome = globalThis.chrome;
  const calls = [];
  let hoveredSub = false;
  globalThis.chrome = {
    tabs: { get: async () => ({ id: 8, windowId: 1, active: true, title: 'Menu', url: 'https://menu.test/' }) },
    scripting: { executeScript: async ({ args }) => {
      const [method, values] = args || [];
      calls.push([method, values?.[0]]);
      if (method === 'menuFind') return [{ result: { v: { x: 10, y: 20, ref: 'ref_' + values[0].label, desc: `menuitem "${values[0].label}"` } } }];
      if (method === 'hover') { if (values[0].ref === 'ref_Preferences') hoveredSub = true; return [{ result: { v: 'Hovered' } }]; }
      if (method === 'menuHas') {
        if (values[0].label === 'Preferences') return [{ result: { v: false } }]; // top menu opens on click
        if (values[0].label === 'Notifications') return [{ result: { v: hoveredSub } }]; // submenu opened by hover!
      }
      if (method === 'click' || method === 'settle') return [{ result: { v: '' } }];
      return [{ result: { v: '' } }];
    } },
  };
  agent.tabId = 8; agent.trusted = false; agent.overlay = false;
  try {
    const r = await exec('menu', { path: ['More', 'Preferences', 'Notifications'] });
    assert.match(r.text, /^Clicked More › Preferences › Notifications/);
    const clicks = calls.filter(([m]) => m === 'click');
    // Only "More" (hover didn't open Preferences) and "Notifications" (final item) should be clicked; "Preferences" opened on hover.
    assert.equal(clicks.length, 2);
  } finally {
    globalThis.chrome = oldChrome; agent.tabId = null;
  }
});

await test('tools: trusted burst shares validation/settle/capture, refuses stale views, and view:none attaches nothing', async () => {
  const oldChrome = globalThis.chrome, oldBitmap = globalThis.createImageBitmap, oldCanvas = globalThis.OffscreenCanvas, oldReader = globalThis.FileReader;
  const input = [], stats = { attach: 0, meta: 0, points: 0, settle: 0, capture: 0, cdpCapture: 0 };
  let active = true, failVisible = false;
  const page = { tabId: 1, url: 'https://canvas.test/', documentId: 'doc', layout: 'stable', viewport: { w: 800, h: 600, dpr: 1 }, scroll: { x: 0, y: 0 } };
  globalThis.createImageBitmap = async () => ({ width: 800, height: 600, close() {} });
  globalThis.OffscreenCanvas = class {
    constructor(w, h) { this.width = w; this.height = h; }
    getContext() { return { drawImage() {} }; }
    async convertToBlob() { return new Blob(['image'], { type: 'image/jpeg' }); }
  };
  globalThis.FileReader = class {
    async readAsDataURL(blob) { this.result = `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`; this.onload(); }
  };
  globalThis.chrome = {
    tabs: {
      get: async () => ({ id: 1, windowId: 1, active, title: 'Canvas', url: page.url }),
      captureVisibleTab: async () => { stats.capture++; if (failVisible) throw new Error('Window is unfocused'); return 'data:image/jpeg;base64,AAAA'; },
    },
    scripting: { executeScript: async ({ args }) => {
      const [method, values] = args || [];
      if (method === 'viewMeta') { stats.meta++; return [{ result: { v: structuredClone(page) } }]; }
      if (method === 'burstPoints') { stats.points++; return [{ result: { v: values[0].points } }]; }
      if (method === 'paintSettle') { stats.settle++; return [{ result: { v: 7 } }]; }
      if (method === 'capturePrep') return [{ result: { v: { tabId: 1, url: page.url, documentId: page.documentId, layout: page.layout, scroll: structuredClone(page.scroll), vp: structuredClone(page.viewport), legend: '' } } }];
      if (method === 'captureDone') return [{ result: { v: true } }];
      throw new Error(`unexpected page method ${method}`);
    } },
    debugger: {
      attach: async () => { stats.attach++; },
      detach: async () => {},
      sendCommand: async (src, method, params) => {
        if (method.startsWith('Input.')) input.push({ method, ...params });
        if (method === 'Page.captureScreenshot') { stats.cdpCapture++; return { data: 'AAAA' }; }
        return {};
      },
    },
  };
  globalThis.fetch = async () => new Response(Buffer.from([1, 2, 3]));
  agent.tabId = 1; agent.trusted = true; agent.overlay = false;
  try {
    const r = await exec('click', { points: [{ x: 20, y: 30 }, { x: 60, y: 70 }] });
    assert.equal(stats.attach, 1); assert.equal(stats.meta, 1); assert.equal(stats.points, 1); assert.equal(stats.settle, 1); assert.equal(stats.capture, 1);
    assert.deepEqual(input.map((x) => x.method), [
      'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent',
      'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent', 'Input.dispatchMouseEvent',
    ]);
    assert.deepEqual(input.map((x) => x.type), ['mouseMoved', 'mousePressed', 'mouseReleased', 'mouseMoved', 'mousePressed', 'mouseReleased']);
    assert.match(r.text, /pixel_changed=null/); assert.ok(r.image); assert.equal(r.metrics.settle_ms, 7);

    const before = input.length;
    page.scroll.y = 50;
    const e = await exec('click', { x: 20, y: 15, space: 'image', view_id: r.metrics.view_id }).catch((x) => x);
    assert.match(e.message, /STALE_VIEW/); assert.ok(e.image); assert.equal(input.length, before);

    const captures = stats.capture;
    const none = await exec('click', { points: [{ x: 20, y: 30 }], view: 'none' });
    assert.match(none.text, /screenshotSkipped=true/); assert.match(none.text, /\(20, 30\) — pixel_changed=null/);
    assert.equal(none.image, undefined); assert.equal(stats.capture, captures);

    active = false;
    const visibleCaptures = stats.capture;
    const background = await exec('screenshot', { detail: 'fast' });
    assert.equal(stats.cdpCapture, 1); assert.equal(stats.capture, visibleCaptures); assert.equal(background.view.width, 640);
    active = true; failVisible = true;
    await exec('screenshot', {});
    assert.equal(stats.cdpCapture, 2);
  } finally {
    await detachAll();
    globalThis.chrome = oldChrome; globalThis.createImageBitmap = oldBitmap; globalThis.OffscreenCanvas = oldCanvas; globalThis.FileReader = oldReader;
    agent.trusted = false; agent.tabId = null;
  }
});

// ── Errors ──
await test('apiError: 429 retries', () => assert.equal(apiError('429 · slow down', { status: 429 }).retriable, true));
await test('apiError: 502 retries', () => assert.equal(apiError('502', { status: 502 }).retriable, true));
await test('apiError: 401 does not', () => assert.equal(apiError('401', { status: 401 }).retriable, false));
await test('apiError: 402 does not', () => assert.equal(apiError('402 credits', { status: 402 }).retriable, false));
await test('apiError: dropped connection retries', () => assert.equal(apiError('Connection failed').retriable, true));
await test('apiError: context overflow is flagged, not retried', () => {
  const e = apiError("400 · This endpoint's maximum context length is 200000 tokens", { status: 400 });
  assert.equal(e.overflow, true); assert.equal(e.retriable, false);
});
await test('apiError: Anthropic overflow wording', () => assert.equal(apiError('400 · prompt is too long: 210000 tokens > 200000 maximum', { status: 400 }).overflow, true));

// ── Streaming client against a fake OpenRouter ──
const sse = (...events) => events.map((e) => (typeof e === 'string' ? e : `data: ${JSON.stringify(e)}`) + '\n\n').join('');
const fakeFetch = (respond) => { globalThis.fetch = async (url, init) => respond(url, init); };
const stream = (text, { status = 200, headers = {} } = {}) => new Response(new ReadableStream({
  start(c) { c.enqueue(new TextEncoder().encode(text)); c.close(); },
}), { status, headers });

await test('complete: text and tool calls stream, ready calls fire early', async () => {
  fakeFetch(() => stream(sse(
    ': OPENROUTER PROCESSING',
    { id: 'g1', choices: [{ delta: { content: 'Hi' } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'click', arguments: '{"ref":' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"e1"}' } }] } }] },
    { model: 'resolved/model-version', provider: 'TestProvider', choices: [{ delta: { tool_calls: [{ index: 1, id: 'c2', function: { name: 'key', arguments: '{"keys":"Enter"}' } }] }, finish_reason: 'tool_calls' }], usage: { total_tokens: 9, cost: 0.001 } },
    'data: [DONE]',
  )));
  const ready = [];
  const r = await complete({ apiKey: 'k', body: {}, onToolReady: (i) => ready.push(i) });
  assert.equal(r.msg.content, 'Hi');
  assert.deepEqual(r.msg.tool_calls.map((t) => t.function.name), ['click', 'key']);
  assert.deepEqual(ready, [0, 1]);
  assert.equal(r.finish, 'tool_calls');
  assert.equal(r.usage.total_tokens, 9);
  assert.equal(r.model, 'resolved/model-version');
  assert.equal(r.provider, 'TestProvider');
});

await test('complete: 429 with Retry-After is retriable', async () => {
  fakeFetch(() => new Response('{"error":{"message":"Rate limited"}}', { status: 429, headers: { 'retry-after': '3' } }));
  const e = await complete({ apiKey: 'k', body: {} }).catch((x) => x);
  assert.equal(e.retriable, true); assert.equal(e.retryAfter, 3); assert.match(e.message, /^429 · Rate limited/);
});

await test('complete: provider error mid-stream keeps the partial reply', async () => {
  fakeFetch(() => stream(sse({ choices: [{ delta: { content: 'part' } }] }, { error: { message: 'Upstream overloaded', code: 502 } })));
  const e = await complete({ apiKey: 'k', body: {} }).catch((x) => x);
  assert.equal(e.retriable, true); assert.equal(e.partial.content, 'part');
});

await test('complete: finish_reason error is an error', async () => {
  fakeFetch(() => stream(sse({ choices: [{ delta: { content: 'x' }, finish_reason: 'error' }] })));
  const e = await complete({ apiKey: 'k', body: {} }).catch((x) => x);
  assert.equal(e.retriable, true);
});

await test('complete: network failure is retriable', async () => {
  fakeFetch(() => { throw new TypeError('Failed to fetch'); });
  const e = await complete({ apiKey: 'k', body: {} }).catch((x) => x);
  assert.equal(e.retriable, true); assert.match(e.message, /Connection to OpenRouter failed/);
});

await test('complete: stopping is an AbortError, not a retry', async () => {
  const ac = new AbortController();
  fakeFetch((_, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))));
  const p = complete({ apiKey: 'k', body: {}, signal: ac.signal }).catch((x) => x);
  ac.abort();
  const e = await p;
  assert.equal(e.name, 'AbortError'); assert.notEqual(e.retriable, true);
});

// ── Dual mode: Single-tab lock & background tab control ──
await test('single-tab mode: toolsFor hides browser-wide tools and strips tab_id without mutating TOOLS', () => {
  const full = toolsFor(true, ['gdocs']);
  const single = toolsFor(true, ['gdocs'], { singleTab: true });
  for (const name of BROWSER_ONLY_TOOLS) {
    assert.ok(full.some((t) => t.function.name === name), `full mode missing ${name}`);
    assert.equal(single.some((t) => t.function.name === name), false, `single-tab mode exposed ${name}`);
  }
  assert.ok(single.some((t) => t.function.name === 'downloads'));
  assert.ok(single.some((t) => t.function.name === 'click'));
  for (const t of single) {
    assert.equal('tab_id' in (t.function.parameters.properties || {}), false, `${t.function.name} still has tab_id`);
  }
  // Original TOOLS definitions remain intact for Full Browser mode.
  assert.ok('tab_id' in TOOLS.find((t) => t.function.name === 'click').function.parameters.properties);
});

await test('single-tab mode: blocks browser-wide tools, rejects other tab_ids, protects locked tab from discarding', async () => {
  const oldChrome = globalThis.chrome;
  const updates = [], dlQueries = [];
  let lockedExists = true;
  globalThis.chrome = {
    tabs: {
      get: async (id) => {
        if (id === 42 && lockedExists) return { id: 42, windowId: 1, active: false, title: 'Locked', url: 'https://locked.test/' };
        throw new Error(`No tab with id: ${id}`);
      },
      update: async (id, info) => { updates.push([id, info]); return { id, ...info }; },
    },
    downloads: { search: async (q) => { dlQueries.push(q); return []; } },
    scripting: { executeScript: async ({ target, args }) => {
      assert.equal(target.tabId, 42);
      if (args?.[0] === 'snapshot') return [{ result: { v: 'Locked page content' } }];
      return [{ result: { v: '' } }];
    } },
  };
  try {
    await setLockedTab(42);
    assert.equal(agent.lockedTabId, 42);
    assert.deepEqual(updates.at(-1), [42, { autoDiscardable: false }]);

    for (const name of BROWSER_ONLY_TOOLS) {
      await assert.rejects(exec(name, { url: 'https://example.com', tab_id: 99, tab_ids: [99], action: 'recent' }), /unavailable in single-tab mode/);
    }
    await assert.rejects(exec('read_page', { tab_id: 99 }), /only access its locked tab \[42\]/);

    const r = await exec('read_page', {});
    assert.equal(r.text, 'Locked page content');

    await exec('downloads', {});
    assert.ok(dlQueries.length === 1 && typeof dlQueries[0].startedAfter === 'string');

    lockedExists = false;
    await assert.rejects(exec('read_page', {}), /locked tab was closed/i);

    await setLockedTab(null);
    assert.equal(agent.lockedTabId, null);
    assert.deepEqual(updates.at(-1), [42, { autoDiscardable: true }]);
  } finally {
    await setLockedTab(null);
    globalThis.chrome = oldChrome; agent.tabId = null;
  }
});

await test('single-tab mode: background tab keeps focus emulation across steps, rewrites target=_blank, and redirects opener popups without stealing focus', async () => {
  const oldChrome = globalThis.chrome;
  const cdpCalls = [], csCalls = [], removed = [], updated = [];
  const tabs = new Map([
    [10, { id: 10, windowId: 1, active: false, title: 'Pinned', url: 'https://app.test/', status: 'complete' }],
    [20, { id: 20, windowId: 1, active: true, title: 'User Tab', url: 'https://user.test/', status: 'complete' }],
  ]);
  const onUpdatedListeners = [];
  globalThis.chrome = {
    tabs: {
      get: async (id) => { const t = tabs.get(id); if (!t) throw new Error(`No tab ${id}`); return { ...t }; },
      update: async (id, info) => {
        updated.push([id, info]);
        const t = tabs.get(id);
        if (t) {
          if (info.url) {
            t.url = info.url;
            queueMicrotask(() => { for (const fn of [...onUpdatedListeners]) fn(id, { status: 'complete' }); });
          }
          if (info.active) for (const [k, v] of tabs) v.active = k === id;
        }
        return t ? { ...t } : {};
      },
      remove: async (id) => { removed.push(id); tabs.delete(id); },
      onUpdated: {
        addListener(fn) { onUpdatedListeners.push(fn); },
        removeListener(fn) { const i = onUpdatedListeners.indexOf(fn); if (i >= 0) onUpdatedListeners.splice(i, 1); },
      },
    },
    webNavigation: {
      onDOMContentLoaded: { addListener() {}, removeListener() {} },
      onErrorOccurred: { addListener() {}, removeListener() {} },
      onReferenceFragmentUpdated: { addListener() {}, removeListener() {} },
      onHistoryStateUpdated: { addListener() {}, removeListener() {} },
    },
    scripting: { executeScript: async ({ target, args }) => {
      const [method, values] = args || [];
      csCalls.push({ tabId: target.tabId, method, arg: values?.[0] });
      if (method === 'point') {
        // Simulate two new tabs created during click: one by the user in the same window (must be ignored)
        // and one spawned by the locked tab via window.open (must be redirected into tab 10).
        for (const fn of listeners['tabs.onCreated'] || []) {
          fn({ id: 30, windowId: 1, openerTabId: 20 });
          fn({ id: 31, windowId: 1, openerTabId: 10 });
        }
        tabs.set(30, { id: 30, windowId: 1, active: false, title: 'User New', url: 'https://other.test/', status: 'complete' });
        tabs.set(31, { id: 31, windowId: 1, active: true, title: 'Popup', url: 'https://dest.test/page', status: 'complete' });
        for (const fn of listeners['tabs.onActivated'] || []) fn({ tabId: 31, windowId: 1 });
        return [{ result: { v: { x: 50, y: 60, desc: 'link "Open"', covered: false, popup: null, surface: false } } }];
      }
      if (method === 'quiet' || method === 'changes' || method === 'changedContext' || method === 'settle') return [{ result: { v: '' } }];
      if (method === 'snapshot') return [{ result: { v: 'Destination snapshot' } }];
      return [{ result: { v: '' } }];
    } },
    debugger: {
      attach: async () => {},
      detach: async () => {},
      onEvent: { addListener() {}, removeListener() {} },
      sendCommand: async (src, method, params) => {
        cdpCalls.push({ tabId: src.tabId, method, params });
        if (method === 'Runtime.evaluate') return { result: { value: '42' } };
        return {};
      },
    },
  };
  // Seed window 1 active tab as user's tab 20.
  for (const fn of listeners['tabs.onActivated'] || []) fn({ tabId: 20, windowId: 1 });
  agent.windowId = 1; agent.trusted = true; agent.overlay = false;
  try {
    await setLockedTab(10);
    const clickRes = await exec('click', { ref: 'e1' });
    assert.equal(csCalls.find((c) => c.method === 'point')?.arg?.singleTab, true);
    assert.match(clickRes.text, /Opened link in this locked tab/);
    assert.equal(tabs.get(10).url, 'https://dest.test/page');
    assert.deepEqual(removed, [31]);
    assert.ok(tabs.has(30), 'user tab in same window must never be touched');
    assert.equal(tabs.get(20).active, true, 'user foreground tab must be restored if popup stole focus');
    assert.equal(agent.tabId, 10);

    // Focus emulation should have been enabled once on attach and stay enabled across run_js.
    const focusOn = () => cdpCalls.filter((c) => c.method === 'Emulation.setFocusEmulationEnabled' && c.params?.enabled === true).length;
    const focusOff = () => cdpCalls.filter((c) => c.method === 'Emulation.setFocusEmulationEnabled' && c.params?.enabled === false).length;
    assert.equal(focusOn(), 1);
    assert.equal(focusOff(), 0);

    const jsRes = await exec('run_js', { code: '40 + 2' });
    assert.equal(jsRes.text, '42');
    assert.equal(focusOff(), 0, 'focus emulation must stay on until detach');

    await detachAll();
    assert.equal(focusOff(), 1, 'detachAll turns off persistent focus emulation cleanly');
  } finally {
    await detachAll();
    await setLockedTab(null);
    globalThis.chrome = oldChrome; agent.trusted = false; agent.tabId = null; agent.windowId = null;
  }
});

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
