// Rounds that need not have happened: the round analyzer, and the engine
// changes that came out of reading the Medium exports with it.
// node --test test/forensics.test.mjs (test/unit.mjs runs it too).
import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { exec, agent, detachAll, TOOLS, resetCallGuard } = await import('../../src/tools/tools.js');
const { StallWatch, changedSomething } = await import('../../src/agent/stall.js');
const { mapPoint } = await import('../../src/tools/visual.js');
const { classifyRounds, analyzeRounds, formatRoundReport, errorClass, WASTED } = await import('../../scripts/analyze/analyze-rounds.mjs');

// ── scripts/analyze-rounds.mjs ──
// A chat as the panel exports it: one call per round unless given more.
function chat(rounds) {
  const messages = [{ role: 'user', content: 'do the thing\n\nInitial page context:\n[e1] button "Start"\n[e2] button "Submit"\n[e3] textbox "Name"' }];
  const log = [{ type: 'run', version: '9.9.9' }];
  let n = 0;
  for (const r of rounds) {
    if (r.hidden) { messages.push({ role: 'user', _hidden: true, content: r.hidden }); continue; }
    const calls = r.calls || [];
    messages.push({ role: 'assistant', content: r.say || '', tool_calls: calls.map((c, i) => ({ id: `c${n}_${i}`, type: 'function', function: { name: c[0], arguments: JSON.stringify(c[1] || {}) } })) });
    calls.forEach((c, i) => messages.push({ role: 'tool', tool_call_id: `c${n}_${i}`, _ok: c[3] !== false, content: c[2] ?? 'Done' }));
    log.push({ type: 'llm', ms: 1000, round: n });
    n++;
  }
  return { messages, log };
}

test('analyze-rounds: sorts each round by what it did and what the round before had been told', () => {
  const rows = classifyRounds(chat([
    { calls: [['click', { ref: 'e1' }, 'Clicked [e1] button "Start"\n\nPage context after major update:\n[e4] h2 "Step one"\n[e5] button "Next"\n[e6] canvas (300×200)']] },
    { calls: [['read_page', {}, '[e4] h2 "Step one"']] },                                   // the click had carried the page
    { calls: [['screenshot', {}, 'Screenshot of Page — view_id 1']] },                       // a read after a read
    { calls: [['type', { ref: 'e3', text: 'Ada' }, 'Typed "Ada" into [e3] textbox "Name"']] },
    { calls: [['click', { ref: 'e2' }, 'Clicked [e2] button "Submit"\n\nNew text:\n· Saved.']] },   // [e2] was listed from the start
    { calls: [['get_text', {}, 'Saved.']] },                                                 // the click had not carried the page
    { calls: [['click', { ref: 'e77' }, 'Error: Ref e77 is stale or unknown — the element is gone or was re-rendered.', false]] },
    { calls: [['type', { ref: 'e3', text: 'Ada' }, 'Typed "Ada" into [e3] textbox "Name"\n\nNew on screen:\n[e55] button "Zoom in"']] },   // had already succeeded
    { calls: [['click', { ref: 'e55', view: 'full' }, 'Clicked [e55] button "Zoom in"\n\nFresh view:\nScreenshot of Page — view_id 2']] },
    { calls: [['screenshot', { region: [0, 0, 50, 50] }, 'Area screenshot of Page — view_id 3']] },   // a closer look at a view just given
    { calls: [['click', { ref: 'e9' }, 'Clicked [e9] button "More"']] },
    { calls: [['click', { ref: 'e9' }, 'Clicked [e9] button "More"']] },                     // the same click again
    { say: 'All done.' },
    { hidden: 'Automatic final check (read_page, what is on screen now):\n…' },
    { say: 'All done, checked.' },
  ]));
  assert.deepEqual(rows.map((r) => r.kind), ['act', 'reread', 'recheck', 'act', 'single', 'next-read', 'failed', 'redo', 'act', 'zoom', 'act', 'again', 'answer', 'answer-again']);
  assert.match(rows[6].why, /^click: Ref eN is stale or unknown/);
  assert.equal(rows[0].build, '9.9.9');
  assert.equal(rows[1].section, 'Step one');
});

test('analyze-rounds: a lone action is only "single" when its target was listed before the round before it', () => {
  const rows = classifyRounds(chat([
    { calls: [['click', { ref: 'e1' }, 'Clicked [e1] button "Start"\n\nNew on screen:\n[e20] menuitem "Open"']] },
    { calls: [['click', { ref: 'e20' }, 'Clicked [e20] menuitem "Open"']] },   // revealed by the round before: could not have ridden with it
    { calls: [['consult', { question: 'q' }, 'Expert answered: 4']] },
    { calls: [['type', { ref: 'e3', text: '4' }, 'Typed "4"']] },              // after a call that can't go in a batch
  ]));
  assert.deepEqual(rows.map((r) => r.kind), ['act', 'act', 'act', 'act']);
});

test('analyze-rounds: totals by build, and nothing from the page in the report unless asked', () => {
  const data = { chats: [chat([
    { calls: [['click', { ref: 'e1' }, 'Clicked [e1] button "Start secret-page-word"\n\nPage context after major update:\n[e4] h2 "Step one"']] },
    { calls: [['read_page', {}, '[e4] h2 "Step one"']] },
    { say: 'Done.' },
  ])] };
  const r = analyzeRounds([data]);
  assert.equal(r.rounds, 3);
  assert.equal(r.wasted, 1);
  assert.equal(r.wastedMs, 1000);
  assert.equal(r.builds[0].build, '9.9.9');
  assert.equal(r.builds[0].kinds.reread, 1);
  const report = formatRoundReport(r);
  assert.match(report, /Wasted: 1 rounds \(33%\)/);
  assert.ok(!report.includes('secret-page-word'));
  assert.match(formatRoundReport(r, { examples: 1 }), /r1 v9\.9\.9: read_page/);
  assert.ok(WASTED.includes('reread') && !WASTED.includes('single'));
});

test('analyze-rounds: errors group by their wording, not their particulars', () => {
  assert.equal(errorClass('Error: Ref e40 is stale or unknown — gone'), errorClass('Error: Ref e97 is stale or unknown — gone'));
  assert.equal(errorClass('Error: Nothing visible is labeled "End run". Read the page.'), errorClass('Error: Nothing visible is labeled "Notes". Read the page.'));
  assert.equal(errorClass('Error: batch step 2: select_option needs ref. Got {"a":1}; put'), 'batch step N: select_option needs ref. Got {…}');
});

// ── stall.js: "the last N calls" are calls on the section the run is on ──
test('stall: one screenshot on each of several finished sections is not a screenshot loop on the next', () => {
  let t = 0;
  const w = new StallWatch({ now: () => t });
  const call = (name, args, heading, text = 'Clicked\n\nNew text:\n· ok') => { t += 1000; w.start(name, args); return w.finish({ name, args, ok: true, text, page: 'https://a.test/app', heading }); };
  // Six sections, each: two actions and one look. Eighteen calls, six of them screenshots.
  let fired = null;
  for (let s = 0; s < 6; s++) {
    fired ||= call('click', { ref: `e${s}` }, `Task ${s}`);
    fired ||= call('screenshot', { ref: `c${s}` }, `Task ${s}`, 'Area screenshot of …');
    fired ||= call('click', { target: 'Submit', n: s }, `Task ${s}`);
  }
  assert.equal(fired, null, 'no advisory: every section moved on');
  // On one section, more looking than doing is the loop the signal is for
  // (screenshots count only when they outnumber the other calls: stall-signals.test.mjs).
  const v = new StallWatch({ now: () => t });
  let loop = null;
  for (let s = 0; s < 6; s++) {
    for (const [name, args, text] of [['screenshot', { ref: `c${s}` }, 'Area screenshot of …'], ['screenshot', { ref: `d${s}` }, 'Area screenshot of …'], ['click', { target: 'Submit', n: s }]]) {
      t += 1000; v.start(name, args);
      loop = v.finish({ name, args, ok: true, text: text || 'Clicked\n\nNew text:\n· ok', page: 'https://a.test/app', heading: 'Task 0' }) || loop;
    }
  }
  assert.equal(loop?.kind, 'looking');
});

test('stall: going back to a place already seen does not reset the window', () => {
  let t = 0;
  const w = new StallWatch({ now: () => t });
  let fired = null;
  // A dialog opened and closed over and over: two headings in turn, nothing changing.
  for (let i = 0; i < 12; i++) {
    const heading = i % 2 ? 'Settings' : 'Home';
    const args = { ref: i % 2 ? 'e2' : 'e1' };
    t += 1000; w.start('click', args);
    fired = w.finish({ name: 'click', args, ok: true, text: 'Clicked [e1] button "x"', page: 'https://a.test/', heading }) || fired;
  }
  assert.ok(fired, 'the loop is still seen');
  assert.match(fired.kind, /no-change|repeat/);
});

test('stall: what a drag drew counts as the page reacting, and "nothing changed" as not', () => {
  assert.equal(changedSomething('drag', true, 'Dragged [e8] circle "A — output" to [e4] g "B" (a new line now joins the two)'), true);
  assert.equal(changedSomething('drag', true, 'Dragged (10, 10) on [e2] svg to (40, 40) (the drawing gained 2 lines)'), true);
  assert.equal(changedSomething('drag', true, 'Dragged [e8] circle "A — output" to (40, 40) (nothing in the drawing changed)'), false);
});

// ── tools.js against a stubbed page ──
// page: method → value, or a function of the call's arguments; { err } is what a throw in the page comes back as.
function stubPage(page, { capture = false } = {}) {
  const old = { chrome: globalThis.chrome, bitmap: globalThis.createImageBitmap, canvas: globalThis.OffscreenCanvas, reader: globalThis.FileReader };
  const calls = [], events = [];
  globalThis.chrome = {
    tabs: {
      get: async () => ({ id: 5, windowId: 1, active: true, title: 'Editor', url: 'https://app.test/editor' }),
      query: async () => [{ id: 5, windowId: 1, active: true, title: 'Editor', url: 'https://app.test/editor' }],
      captureVisibleTab: async () => 'data:image/jpeg;base64,AAAA',
    },
    scripting: { executeScript: async ({ args }) => {
      const [method, values] = args || [];
      calls.push(method);
      const v = page[method];
      const out = typeof v === 'function' ? await v(...(values || [])) : v;
      if (out && typeof out === 'object' && 'err' in out) return [{ result: { err: out.err } }];
      return [{ result: { v: out === undefined ? null : out } }];
    } },
    debugger: { attach: async () => {}, detach: async () => {}, onEvent: { addListener() {}, removeListener() {} }, onDetach: { addListener() {}, removeListener() {} },
      sendCommand: async (src, method, params) => { events.push({ method, ...params }); return {}; } },
    downloads: { search: async () => [], onCreated: { addListener() {}, removeListener() {} } },
  };
  if (capture) {
    globalThis.createImageBitmap = async () => ({ width: 1300, height: 800, close() {} });
    globalThis.OffscreenCanvas = class {
      constructor(w, h) { this.width = w; this.height = h; }
      getContext() { return { imageSmoothingEnabled: true, drawImage() {} }; }
      async convertToBlob() { return new Blob(['img'], { type: 'image/jpeg' }); }
    };
    globalThis.FileReader = class {
      async readAsDataURL(blob) { this.result = `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`; this.onload(); }
    };
  }
  agent.tabId = 5; agent.overlay = false; agent.lockedTabId = null;
  resetCallGuard();
  return { calls, events, async restore() {
    await detachAll();
    globalThis.chrome = old.chrome; globalThis.createImageBitmap = old.bitmap; globalThis.OffscreenCanvas = old.canvas; globalThis.FileReader = old.reader;
    agent.tabId = null; agent.trusted = false; agent.vision = true;
  } };
}
const STALE = 'Ref e9 is stale or unknown — the element is gone or was re-rendered. Use target (its label) or read_page again.';
const SCREEN = 'Results — https://app.test/results\nviewport 1300×800, scroll 0/0\n\n[e30] h1 "All done"\n[e31] button "Home"';

test('missed target: a stale ref comes back with what is on screen, not with "read_page again"', async () => {
  const s = stubPage({ click: { err: STALE }, snapshot: SCREEN });
  agent.trusted = false;
  try {
    const e = await exec('click', { ref: 'e9' }).then(() => null, (x) => x);
    assert.ok(e, 'the call fails');
    assert.match(e.message, /^Ref e9 is stale or unknown — the element is gone or was re-rendered\./);
    assert.match(e.message, /\n\nOn screen now:\n[\s\S]*\[e31\] button "Home"/);
    assert.ok(!/read_page again/.test(e.message), e.message);
    assert.deepEqual(s.calls.filter((m) => m === 'snapshot').length, 1);
  } finally { await s.restore(); }
});

test('missed target: a label nothing carries gets the screen too; a list of close matches is left as it is', async () => {
  const s = stubPage({ click: { err: 'Nothing visible is labeled "End run". Read the page for the exact label.' }, snapshot: SCREEN });
  agent.trusted = false;
  try {
    const e = await exec('click', { target: 'End run' }).then(() => null, (x) => x);
    assert.match(e.message, /^Nothing visible is labeled "End run"\.\n\nOn screen now:\n/);
    assert.ok(!/Read the page/.test(e.message));
  } finally { await s.restore(); }
  const t = stubPage({ click: { err: 'Nothing visible is labeled "Sav". Closest:\n[e3] button "Save"' }, snapshot: SCREEN });
  agent.trusted = false;
  try {
    const e = await exec('click', { target: 'Sav' }).then(() => null, (x) => x);
    assert.equal(e.message, 'Nothing visible is labeled "Sav". Closest:\n[e3] button "Save"');
    assert.ok(!t.calls.includes('snapshot'));
  } finally { await t.restore(); }
});

test('missed target: with no page to show (it is navigating) the advice to read stays', async () => {
  const s = stubPage({ click: { err: STALE }, snapshot: null });
  agent.trusted = false;
  try {
    const e = await exec('click', { ref: 'e9' }).then(() => null, (x) => x);
    assert.equal(e.message, STALE);
  } finally { await s.restore(); }
});

test('missed target: a batch that stops part-way says what ran and shows the screen instead of asking for a read', async () => {
  let n = 0;
  const s = stubPage({
    refsGone: [],
    click: () => (++n === 1 ? { text: 'Clicked [e1] button "Next"', surface: false, settleMs: 5 } : { err: STALE }),
    snapshot: SCREEN,
  });
  agent.trusted = false;
  try {
    const e = await exec('batch', { actions: [{ action: 'click', ref: 'e1' }, { action: 'click', ref: 'e9' }] }).then(() => null, (x) => x);
    assert.match(e.message, /^Batch stopped at step 2 of 2 /);
    assert.match(e.message, /1 of 2 ran\.\nDone before it \(not undone\):\n1\. Clicked \[e1\] button "Next"/);
    assert.match(e.message, /\n\nOn screen now:\n[\s\S]*\[e30\] h1 "All done"/);
    assert.ok(!/Read the page before redoing|read_page again/.test(e.message), e.message);
  } finally { await s.restore(); }
});

const dragPoint = (over = {}) => ({ x1: 100, y1: 100, x2: 300, y2: 120, desc: '[e8] circle "A — output" to [e4] g "B"', coordinate: false, surface: true, draggable: false, vectorBefore: null, ...over });

test('drag in an SVG drawing: the result says what the drag drew, in a batch too', async () => {
  const s = stubPage({ viewport: { w: 1300, h: 800, dpr: 1 }, refsGone: [], dragPoints: dragPoint({ drawing: true }), paintSettle: 5, drawn: ' (a new line now joins the two)', selection: '',
    capturePrep: { url: 'https://app.test/editor', documentId: 'd', layout: 'l', scroll: { x: 0, y: 0 }, vp: { w: 1300, h: 800, dpr: 1 }, legend: '' }, captureDone: true }, { capture: true });
  agent.trusted = true;
  try {
    const one = await exec('drag', { ref: 'e8', to_ref: 'e4', view: 'none' });
    assert.match(one.text, /^Dragged \[e8\] circle "A — output" to \[e4\] g "B" \(a new line now joins the two\)/);
    assert.equal(s.events.filter((e) => e.type === 'mouseReleased').length, 1);
    const many = await exec('batch', { actions: [{ action: 'drag', ref: 'e8', to_ref: 'e4' }, { action: 'drag', ref: 'e8', to_ref: 'e4', where: 'top' }] });
    assert.equal((many.text.match(/\(a new line now joins the two\)/g) || []).length, 2, many.text);
    assert.match(many.text, /\nAll 2 new lines join the two ends they were dragged between\./);
  } finally { await s.restore(); }
});

test('coordinate drags measured on one view run in one batch, mapped before the first; a scroll in between stops it', async () => {
  let scroll = 0, scrollAt = 99, n = 0;
  const meta = () => ({ url: 'https://app.test/editor', documentId: 'd', viewport: { w: 1300, h: 800, dpr: 1 }, scroll: { x: 0, y: scroll }, layout: `l${n}` });
  const s = stubPage({ viewport: { w: 1300, h: 800, dpr: 1 }, refsGone: [], viewMeta: meta, paintSettle: 5, drawn: '', selection: '',
    dragPoints: (a) => { if (++n >= scrollAt) scroll = 200; return dragPoint({ x1: a.x, y1: a.y, x2: a.to_x, y2: a.to_y, desc: `(${a.x}, ${a.y}) to (${a.to_x}, ${a.to_y})` }); },
    capturePrep: () => ({ url: 'https://app.test/editor', documentId: 'd', layout: `l${n}`, scroll: { x: 0, y: scroll }, vp: { w: 1300, h: 800, dpr: 1 }, legend: '' }), captureDone: true }, { capture: true });
  agent.trusted = true; agent.vision = true;
  const d = (x, over = {}) => ({ action: 'drag', start_x: x, start_y: 100, to_x: x + 50, to_y: 300, ...over });
  try {
    const r = await exec('batch', { actions: [d(100), d(200), d(300)] });
    assert.match(r.text, /^Ran 3 of 3 actions in order:\n1\. Dragged \(100, 100\) to \(150, 300\)[\s\S]*2\. Dragged \(200, 100\)[\s\S]*3\. Dragged \(300, 100\)/);
    assert.equal(s.events.filter((e) => e.type === 'mouseReleased').length, 3);
    assert.ok(r.image, 'one view, after the last');
    // Every point is checked before anything is sent.
    s.events.length = 0;
    const off = await exec('batch', { actions: [d(100), d(5000)] }).then(() => null, (x) => x);
    assert.match(off.message, /OFF_SCREEN/);
    assert.equal(s.events.filter((e) => e.type === 'mousePressed').length, 0);
    n = 0; scrollAt = 1;
    const moved = await exec('batch', { actions: [d(100), d(200)] });
    assert.match(moved.text, /Stopped after step 1 of 2: the page scrolled or changed size, so the measured points no longer fit\. Steps 2–2 did not run/);
  } finally { agent.vision = false; await s.restore(); }
});

test('coordinate-start DOM drags in a batch stop after moving a DOM item instead of grabbing shifted siblings', async () => {
  let drags = 0;
  const s = stubPage({ viewport: { w: 1300, h: 800, dpr: 1 }, refsGone: [], selection: '',
    viewMeta: { url: 'https://app.test/mail', documentId: 'd', viewport: { w: 1300, h: 800, dpr: 1 }, scroll: { x: 0, y: 0 }, layout: 'l' },
    drag: () => { drags++; return { text: 'Dragged [e85] div "Mail 1" to (500, 400) (moved to a new container: now inside [e94] div "SUPPORT")', surface: false, settleMs: 5 }; } });
  agent.trusted = false; agent.vision = true;
  try {
    const r = await exec('batch', { actions: [
      { action: 'drag', start_x: 100, start_y: 100, to_x: 500, to_y: 400 },
      { action: 'drag', start_x: 200, start_y: 100, to_x: 600, to_y: 400 },
    ] });
    assert.equal(drags, 1, 'second coordinate-start drag must not run after DOM reflow');
    assert.match(r.text, /Stopped after step 1 of 2: the drag moved a DOM item and shifted the layout; drag remaining items by ref/);
    // Drags aimed by ref still all run in one batch even after DOM moves.
    drags = 0;
    const byRef = await exec('batch', { actions: [
      { action: 'drag', ref: 'e85', to_ref: 'e91' },
      { action: 'drag', ref: 'e86', to_ref: 'e90' },
    ] });
    assert.equal(drags, 2);
    assert.match(byRef.text, /^Ran 2 of 2 actions in order:/);
  } finally { agent.vision = false; await s.restore(); }
});

test('coordinate drags in a batch: other steps may follow them, and one that comes too late is cut, not refused', async () => {
  let drew = ' (a new line now joins the two)', n = 0;
  const s = stubPage({ viewport: { w: 1300, h: 800, dpr: 1 }, refsGone: [], paintSettle: 5, selection: '',
    viewMeta: { url: 'https://app.test/editor', documentId: 'd', viewport: { w: 1300, h: 800, dpr: 1 }, scroll: { x: 0, y: 0 }, layout: 'l' },
    point: ({ ref }) => ({ x: 40, y: 50, desc: `[${ref}] button "Submit"` }), click: ({ ref }) => ({ text: `Clicked [${ref}]`, surface: false, settleMs: 5 }), drawn: () => drew ?? (++n === 2 ? ' (nothing in the drawing changed)' : ' (a new line now joins the two)'),
    dragPoints: (a) => dragPoint({ x1: a.x, y1: a.y, x2: a.to_x, y2: a.to_y, drawing: true, desc: `(${a.x}, ${a.y}) to (${a.to_x}, ${a.to_y})` }), capturePrep: prep, captureDone: true }, { capture: true });
  agent.trusted = true; agent.vision = true;
  const wire = (x) => ({ action: 'drag', start_x: x, start_y: 100, to_x: x + 50, to_y: 300 });
  const click = { action: 'click', ref: 'e1' };
  try {
    const sent = await exec('batch', { actions: [wire(100), wire(200), click] });
    assert.match(sent.text, /^Ran 3 of 3 actions[\s\S]*\n3\. Clicked \[e1\][\s\S]*\nAll 2 new lines join/, sent.text);
    // A line that did not appear: Submit is not pressed.
    drew = ' (nothing in the drawing changed)';
    const held = await exec('batch', { actions: [wire(100), click] });
    assert.match(held.text, /^Ran 1 of 2 actions[\s\S]*Stopped after step 1 of 2: the drag in step 1 changed nothing\. Steps 2–2 did not run/);
    // One missed among several that worked holds it back too; the other lines still go in.
    n = 0;
    drew = null;
    const one = await exec('batch', { actions: [wire(100), wire(200), wire(300), click] });
    assert.match(one.text, /^Ran 3 of 4 actions[\s\S]*Stopped after step 3 of 4: the drag in step 2 changed nothing\./, one.text);
    assert.equal(n, 3);
    assert.ok(!/All \d+ new lines/.test(held.text));
    agent.trusted = false;
    const late = await exec('batch', { actions: [click, wire(100)] });
    assert.match(late.text, /^Ran 1 of 2 actions in order:\n1\. Clicked \[e1\][\s\S]*\nStep 2 did not run: a coordinate drag has to come before/);
    assert.ok(late.image, 'the new view to measure on comes with it');
  } finally { agent.vision = false; await s.restore(); }
});

test('coordinate clicks in a batch: a leading canvas click + Submit runs in one batch, and a late one is cut', async () => {
  const clicks = [];
  const s = stubPage({ viewport: { w: 1300, h: 800, dpr: 1 }, refsGone: [], selection: '',
    viewMeta: { url: 'https://app.test/canvas', documentId: 'd', viewport: { w: 1300, h: 800, dpr: 1 }, scroll: { x: 0, y: 0 }, layout: 'l' },
    click: (a) => { clicks.push(a); return { text: a.ref ? `Clicked [${a.ref}] button "Submit"` : `Clicked (${a.x}, ${a.y}) on [e10] canvas`, surface: !a.ref, settleMs: 5 }; },
    capturePrep: prep, captureDone: true }, { capture: true });
  agent.trusted = false; agent.vision = true;
  try {
    const r = await exec('batch', { actions: [{ action: 'click', x: 520, y: 310 }, { action: 'click', ref: 'e106' }] });
    assert.match(r.text, /^Ran 2 of 2 actions in order:\n1\. Clicked \(520, 310\) on \[e10\] canvas\n2\. Clicked \[e106\] button "Submit"/);
    assert.equal(clicks.length, 2);
    const late = await exec('batch', { actions: [{ action: 'click', ref: 'e106' }, { action: 'click', x: 520, y: 310 }] });
    assert.match(late.text, /^Ran 1 of 2 actions in order:\n1\. Clicked \[e106\] button "Submit"[\s\S]*\nStep 2 did not run: a coordinate click has to come before/);
  } finally { agent.vision = false; await s.restore(); }
});

test('panning a canvas: a drag that moves nothing says which edge it met; a zoom starts the record again', async () => {
  const s = stubPage({ viewport: { w: 1300, h: 800, dpr: 1 }, refsGone: [], paintSettle: 5, drawn: '', selection: '',
    viewMeta: { url: 'https://app.test/editor', documentId: 'd', viewport: { w: 1300, h: 800, dpr: 1 }, scroll: { x: 0, y: 0 }, layout: 'l' },
    click: { text: 'Clicked [e59] button "Zoom out"', surface: false, settleMs: 5 },
    dragPoints: (a) => dragPoint({ x1: a.x, y1: a.y, x2: a.to_x, y2: a.to_y, desc: `(${a.x}, ${a.y}) on [e91] canvas to (${a.to_x}, ${a.to_y})` }), capturePrep: prep, captureDone: true }, { capture: true });
  agent.trusted = true; agent.vision = true;
  const ctx = { imageSmoothingEnabled: true, drawImage() {}, getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) };
  globalThis.OffscreenCanvas.prototype.getContext = () => ctx;
  const pan = (y, to_y) => exec('drag', { start_x: 700, start_y: y, to_x: 700, to_y }).then((r) => r.text);
  try {
    // The stub's captures are all alike: nothing ever moves.
    await pan(300, 600);
    assert.match(await pan(300, 600), /If you are panning, edges met so far: top \(you are at it\)\./);
    assert.match(await pan(600, 300), /edges met so far: top \(you are at it\), bottom \(you are at it\)\./);
    agent.trusted = false;
    await exec('click', { ref: 'e59' });
    agent.trusted = true;
    assert.match(await pan(600, 300), /edges met so far: bottom \(you are at it\)\./);
  } finally { agent.vision = false; await s.restore(); }
});

test('drag on a surface with no drawing to compare (a canvas) asks the page nothing more', async () => {
  const s = stubPage({ viewport: { w: 1300, h: 800, dpr: 1 }, dragPoints: dragPoint({ desc: '(100, 100) on [e2] canvas to (300, 120)' }), paintSettle: 5, selection: '' });
  agent.trusted = true;
  try {
    const r = await exec('drag', { ref: 'e2', to_dx: 200, to_dy: 20, view: 'none' });
    assert.match(r.text, /^Dragged \(100, 100\) on \[e2\] canvas to \(300, 120\)\n/);
    assert.ok(!s.calls.includes('drawn'));
  } finally { await s.restore(); }
});

test('batch: stops when a step opens a dialog in the page and the next step aims outside it', async () => {
  const dialog = { key: 'e30', desc: '[e30] dialog "Submit this order?" with [e31] button "Cancel", [e32] button "Confirm"' };
  let open = null;
  const s = stubPage({ refsGone: [], click: ({ ref }) => { if (ref === 'e1') open = dialog; return { text: `Clicked [${ref}] button "B"`, surface: false, settleMs: 1 }; },
    dialogGate: (next = {}) => open && { ...open, outside: next.ref != null && next.ref !== 'e32' }, selection: '' });
  agent.trusted = false;
  const clicks = (...refs) => ({ actions: refs.map((ref) => ({ action: 'click', ref })) });
  try {
    const r = await exec('batch', clicks('e1', 'e2', 'e3'));
    assert.match(r.text, /^Ran 1 of 3 actions/);
    assert.match(r.text, /Stopped after step 1 of 3: a dialog is open that was not there before, and step 2 aims outside it: \[e30\] dialog "Submit this order\?" with \[e31\] button "Cancel", \[e32\] button "Confirm"\. Answer it first\. Steps 2–3 did not run/);
    // A step that answers it goes ahead.
    open = null; resetCallGuard();
    assert.match((await exec('batch', clicks('e1', 'e32'))).text, /^Ran 2 of 2 actions/);
    // One that was open before the batch began is not news.
    open = dialog; resetCallGuard();
    assert.match((await exec('batch', clicks('e4', 'e2'))).text, /^Ran 2 of 2 actions/);
  } finally { await s.restore(); }
});

const CLICKED = 'Clicked [e14] button "Save"\n\nPage context after major update:\n[e18] h2 "Check the chart"\n[e19] canvas "Rows" (422×222)';
// The page tags elements (and lists them) only when asked to.
const prep = ({ labels } = {}) => ({ url: 'https://app.test/editor', documentId: 'd', layout: 'l', scroll: { x: 0, y: 0 }, vp: { w: 1300, h: 800, dpr: 1 }, legend: labels ? '[e21] button "Continue"' : '' });

test('a canvas that comes into view as a small part of the page is captured on its own', async () => {
  const s = stubPage({ click: { text: CLICKED, surface: false, settleMs: 5 }, capturePrep: prep, captureDone: true, selection: '',
    surfaceAppeared: { key: 'k-small', desc: '[e19] canvas "Rows"', rect: { x: 270, y: 196, w: 422, h: 222 }, viewport: { w: 1300, h: 800 } } }, { capture: true });
  agent.trusted = false; agent.vision = true;
  try {
    const r = await exec('click', { ref: 'e14' });
    assert.match(r.text, /A drawing surface came into view \(\[e19\] canvas "Rows"\); a capture of it is attached:\nArea screenshot of Editor — view_id \d+; \d+×\d+ image, 1300×800 CSS viewport, DPR 1; scroll \(0, 0\)\. Crop origin \(270, 196\), 422×222 CSS pixels\./);
    assert.ok(r.image);
    assert.ok(!/Tagged elements/.test(r.text), 'a crop carries no ref tags');
  } finally { await s.restore(); }
});

test('a canvas that fills most of the viewport keeps the labelled whole-viewport capture', async () => {
  const s = stubPage({ click: { text: CLICKED, surface: false, settleMs: 5 }, capturePrep: prep, captureDone: true, selection: '',
    surfaceAppeared: { key: 'k-large', desc: '[e19] canvas "Board"', rect: { x: 0, y: 60, w: 1300, h: 700 }, viewport: { w: 1300, h: 800 } } }, { capture: true });
  agent.trusted = false; agent.vision = true;
  try {
    const r = await exec('click', { ref: 'e14' });
    assert.match(r.text, /a capture of it is attached:\nScreenshot of Editor — view_id \d+;/);
    assert.match(r.text, /Tagged elements:\n\[e21\] button "Continue"/);
    assert.ok(!/Crop origin/.test(r.text));
  } finally { await s.restore(); }
});

test('a canvas with interactive DOM controls overlaid on it tells the model to click those by ref', async () => {
  const s = stubPage({ click: { text: CLICKED, surface: false, settleMs: 5 }, capturePrep: prep, captureDone: true, selection: '',
    surfaceAppeared: { key: 'k-pins', desc: '[e19] canvas', rect: { x: 270, y: 196, w: 422, h: 222 }, viewport: { w: 1300, h: 800 }, overlays: ['e20', 'e21', 'e22'], overlayCount: 3 } }, { capture: true });
  agent.trusted = false; agent.vision = true;
  try {
    const r = await exec('click', { ref: 'e14' });
    assert.match(r.text, /Interactive controls sit over this surface \(e20, e21, e22\) — click those by ref\/target, not coordinates\./);
    assert.doesNotMatch(r.text, /If this needs consult/);
  } finally { await s.restore(); }
});

test('a drawing surface capture reminds the model not to transcribe before consult when a seeing expert is active', async () => {
  const s = stubPage({ click: { text: CLICKED, surface: false, settleMs: 5 }, capturePrep: prep, captureDone: true, selection: '',
    surfaceAppeared: { key: 'k-consult-note', desc: '[e19] canvas', rect: { x: 270, y: 196, w: 422, h: 222 }, viewport: { w: 1300, h: 800 } } }, { capture: true });
  const prevConsult = agent.consult;
  agent.trusted = false; agent.vision = true; agent.consult = { vision: true };
  try {
    const r = await exec('click', { ref: 'e14' });
    assert.match(r.text, /If this needs consult, call consult\(last_view:true\) immediately without analyzing or transcribing the image first/);
  } finally { agent.consult = prevConsult; await s.restore(); }
});

// ── Messages that say what to do ──
test('coordinates: a refusal names the half that is missing and what arrived', () => {
  const view = { view_id: 3, scale: { x: 1, y: 1 }, viewport: { w: 800, h: 600 }, width: 800, height: 600 };
  assert.throws(() => mapPoint({ x: undefined, y: 5 }, view, 'css', { viewport: { w: 800, h: 600 } }, ['to_x', 'to_y']), /to_x is missing, to_y is 5\. Pass both, or neither when aiming by ref or target\. No input was sent\./);
  assert.throws(() => mapPoint({ x: 10, y: 'left' }, view, 'css', { viewport: { w: 800, h: 600 } }), /x is 10, y is "left"/);
  // null used to pass as 0 and aim at the viewport's edge.
  assert.throws(() => mapPoint({ x: null, y: 5 }, view, 'css', { viewport: { w: 800, h: 600 } }), /x is missing/);
  assert.deepEqual(mapPoint({ x: 10, y: 20 }, view, 'css', { viewport: { w: 800, h: 600 } }), { x: 10, y: 20 });
});

test('a drag with a start but half a destination point is refused by name before any input', async () => {
  const s = stubPage({ viewport: { w: 800, h: 600, dpr: 1 }, viewMeta: { url: 'https://app.test/editor', documentId: 'd', viewport: { w: 800, h: 600, dpr: 1 }, scroll: { x: 0, y: 0 }, layout: 'l' }, capturePrep: prep, captureDone: true }, { capture: true });
  agent.trusted = true;
  try {
    const e = await exec('drag', { start_x: 100, start_y: 100, to_y: 300, view: 'none' }).then(() => null, (x) => x);
    assert.match(e.message, /to_x is missing, to_y is 300/);
    assert.ok(!s.calls.includes('dragPoints'), 'nothing was aimed');
    assert.equal(s.events.filter((x) => x.method === 'Input.dispatchMouseEvent').length, 0);
  } finally { await s.restore(); }
});

test('tool text: drag says which drags go in a batch', () => {
  const drag = TOOLS.find((t) => t.function.name === 'drag').function.description;
  assert.match(drag, /Several drags go in one batch: by ref\/label, or by coordinates all measured on one view/);
});
