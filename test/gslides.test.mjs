// Google Slides site pack tests (sites/gslides.js).
import './stub-chrome.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import gslides, { presIdOf, slideIdOf, parseSlideRange, parseExportText, parseExportHtml, formatSlides } from '../sites/gslides.js';
import { isReadOnlyCall } from '../guard.js';
import { mutates } from '../safety.js';

test('gslides URL and slide range helpers parse IDs and ranges', () => {
  assert.equal(presIdOf('https://docs.google.com/presentation/d/1AbC_dEf-99/edit#slide=id.g123'), '1AbC_dEf-99');
  assert.equal(presIdOf('https://docs.google.com/presentation/u/2/d/deck42/edit'), 'deck42');
  assert.equal(presIdOf('https://docs.google.com/document/d/abc/edit'), null);
  assert.equal(slideIdOf('https://docs.google.com/presentation/d/x/edit#slide=id.g99ab'), 'g99ab');

  assert.deepEqual(parseSlideRange('3', 10), [3]);
  assert.deepEqual(parseSlideRange('2-4', 10), [2, 3, 4]);
  assert.deepEqual(parseSlideRange('5, 1-2', 10), [1, 2, 5]);
  assert.throws(() => parseSlideRange('12', 5), /out of range/);
  assert.throws(() => parseSlideRange('bad', 5), /Invalid slide range/);
});

test('parseExportText, parseExportHtml and formatSlides format and filter cleanly', () => {
  const txt = 'Q1 Roadmap\nGrowth & Launch\fMetrics\nRevenue +40%\nUsers 12k\fNext Steps\nShip v2\f';
  const slides = parseExportText(txt);
  assert.equal(slides.length, 3);
  assert.equal(slides[0].title, 'Q1 Roadmap');
  assert.equal(slides[1].lines[1], 'Revenue +40%');

  const htmlSlides = parseExportHtml('<section><h1>Intro</h1><p>Welcome team</p></section><section><h2>Plan</h2></section>');
  assert.equal(htmlSlides.length, 2);
  assert.equal(htmlSlides[0].title, 'Intro');
  assert.equal(htmlSlides[1].title, 'Plan');

  const out = formatSlides(slides, { title: 'Deck', activeIndex: 2, notes: 'Highlight revenue', format: 'outline' });
  assert.match(out, /"Deck" — 3 slides \(active: slide 2\)/);
  assert.match(out, /Active slide notes: Highlight revenue/);
  assert.match(out, /\*Slide 2: Metrics/);

  const filtered = formatSlides(slides, { query: 'revenue 12k' });
  assert.match(filtered, /Slide 2: Metrics/);
  assert.ok(!filtered.includes('Slide 1'));
});

function makeSlidesEnv({ title = 'Launch Deck', exportTxt = 'Intro\nHello world\fRoadmap\nShip Q2\fSummary\nThank you\f', notes = 'Opening remarks', askMode = 'off' } = {}) {
  let deckTxt = exportTxt;
  const state = {
    title,
    saving: false,
    notes,
    thumbs: [
      { index: 1, label: 'Slide 1', active: true, x: 60, y: 120, visible: true },
      { index: 2, label: 'Slide 2', active: false, x: 60, y: 220, visible: true },
      { index: 3, label: 'Slide 3', active: false, x: 60, y: 320, visible: true },
    ],
    notesBox: { x: 400, y: 720 },
    titleBox: { x: 140, y: 30 },
  };
  let dlgOpen = false;
  let findVal = '';
  let replVal = '';
  let focus = '';
  const log = [];
  globalThis.chrome = {
    tabs: { get: async (id) => ({ id, url: 'https://docs.google.com/presentation/d/PRES123/edit#slide=id.p' }) },
  };
  const snapshotState = () => ({
    ...structuredClone(state),
    totalSlides: state.thumbs.length,
    activeIndex: state.thumbs.find((t) => t.active)?.index ?? 1,
  });
  const api = {
    MAC: true,
    resolveTab: async () => 8,
    sleep: async () => {},
    clip: (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || ''),
    askMode: () => askMode,
    askUser: async (_id, action) => { log.push({ op: 'askUser', action }); },
    click: async (_id, x, y) => {
      log.push({ op: 'click', x, y });
      if (x === state.notesBox.x && y === state.notesBox.y) { focus = 'notes'; return; }
      if (x === state.titleBox.x && y === state.titleBox.y) { focus = 'title'; return; }
      if (dlgOpen && x === 500 && y === 200) { focus = 'find'; return; }
      if (dlgOpen && x === 500 && y === 240) { focus = 'repl'; return; }
      if (dlgOpen && x === 560 && y === 300) {
        deckTxt = deckTxt.split(findVal).join(replVal);
        return;
      }
      const hit = state.thumbs.find((t) => t.x === x && t.y === y);
      if (hit) state.thumbs.forEach((t) => { t.active = t === hit; });
    },
    keys: async (_id, keys) => {
      log.push({ op: 'keys', keys });
      if (keys === 'Meta+Shift+h') dlgOpen = true;
      if (keys === 'Escape') dlgOpen = false;
      if (keys === 'Backspace' && focus === 'notes') state.notes = '';
    },
    insertText: async (_id, text) => {
      log.push({ op: 'insertText', text });
      if (focus === 'notes') state.notes = state.notes ? state.notes + text : text;
      else if (focus === 'title') state.title = text;
      else if (focus === 'find') findVal = text;
      else if (focus === 'repl') replVal = text;
    },
    exec: async (name, args) => {
      log.push({ op: 'exec', name, args });
      if (name === 'menu' && args.path.join('>') === 'Slide>New slide') {
        const next = state.thumbs.length + 1;
        state.thumbs.forEach((t) => { t.active = false; });
        state.thumbs.push({ index: next, label: `Slide ${next}`, active: true, x: 60, y: 120 + (next - 1) * 100, visible: true });
      }
      if (name === 'menu' && args.path.join('>') === 'Slide>Delete slide') {
        const idx = state.thumbs.findIndex((t) => t.active);
        if (idx >= 0) state.thumbs.splice(idx, 1);
        state.thumbs.forEach((t, i) => { t.index = i + 1; t.active = i === Math.min(idx, state.thumbs.length - 1); });
      }
      return { text: 'ok' };
    },
    page: async (_id, fn, args = []) => {
      if (fn.name === 'pageSlidesState') return snapshotState();
      if (fn.name === 'pageExportSlides') return { ok: true, status: 200, text: deckTxt };
      if (fn.name === 'pageFindReplaceState') {
        if (!dlgOpen) return null;
        const count = findVal && deckTxt.includes(findVal) ? deckTxt.split(findVal).length - 1 : 0;
        return {
          findBox: { x: 500, y: 200, value: findVal },
          replBox: { x: 500, y: 240, value: replVal },
          matchCase: { x: 460, y: 270, checked: false },
          replaceAll: { x: 560, y: 300, disabled: count === 0 },
          countText: count ? `1 of ${count}` : '0 of 0',
        };
      }
      return null;
    },
  };
  return { api, state, log, getDeck: () => deckTxt };
}

test('gslides_read reads presentation outline and filters by slides/query', async () => {
  const env = makeSlidesEnv();
  const r = await gslides.exec('gslides_read', {}, env.api);
  assert.match(r.text, /"Launch Deck" — 3 slides \(active: slide 1\)/);
  assert.match(r.text, /\*Slide 1: Intro/);
  assert.match(r.text, /Slide 2: Roadmap/);

  const sub = await gslides.exec('gslides_read', { slides: '2-3', format: 'text' }, env.api);
  assert.match(sub.text, /--- Slide 2 ---/);
  assert.ok(!sub.text.includes('Slide 1'));
});

test('gslides_slide navigates, adds, deletes (with approval) and renames', async () => {
  const env = makeSlidesEnv({ askMode: 'risky' });
  const go = await gslides.exec('gslides_slide', { action: 'go', slide: 2 }, env.api);
  assert.match(go.text, /Moved to slide 2 of 3/);

  const add = await gslides.exec('gslides_slide', { action: 'add', layout: 'Title and Body' }, env.api);
  assert.match(add.text, /Added new slide \(layout "Title and Body"\): now on slide 4 of 4/);

  const del = await gslides.exec('gslides_slide', { action: 'delete', slide: 4 }, env.api);
  assert.match(del.text, /Deleted slide 4: deck now has 3 slides/);
  assert.ok(env.log.some((l) => l.op === 'askUser' && /Delete slide 4/.test(l.action)));

  const ren = await gslides.exec('gslides_slide', { action: 'rename', title: 'Q2 Launch' }, env.api);
  assert.match(ren.text, /Renamed presentation to "Q2 Launch"/);
});

test('gslides_edit updates speaker notes and runs verified find-and-replace', async () => {
  const env = makeSlidesEnv();
  const n = await gslides.exec('gslides_edit', { slide: 2, notes: 'Discuss Q2 dates' }, env.api);
  assert.match(n.text, /Updated speaker notes on slide 2\. Read back from speaker notes\./);

  const rep = await gslides.exec('gslides_edit', { replace: 'Ship Q2', text: 'Ship Q3' }, env.api);
  assert.match(rep.text, /Replaced "Ship Q2" with "Ship Q3".*Verified against export\./);
  assert.match(env.getDeck(), /Ship Q3/);
});

test('gslides pack contracts: read-only guards, matching, and alphabetical tool schemas', () => {
  assert.equal(gslides.match('https://docs.google.com/presentation/d/abc/edit'), true);
  assert.equal(gslides.match('https://slides.new'), true);
  assert.equal(gslides.match('https://docs.google.com/spreadsheets/d/abc/edit'), false);
  assert.equal(isReadOnlyCall('gslides_read', {}), true);
  assert.equal(isReadOnlyCall('gslides_slide', { action: 'add' }), false);
  assert.equal(mutates('gslides_read', {}), false);
  assert.equal(mutates('gslides_edit', {}), true);

  for (const t of gslides.tools) {
    const keys = Object.keys(t.function.parameters.properties);
    assert.deepEqual(keys, [...keys].sort(), `schema keys for ${t.function.name} must be alphabetical`);
  }
});

test('gslides_edit writes one box, checked against the export', async () => {
  const env = makeSlidesEnv(), { page, insertText, click } = env.api;
  let deck = 'Intro\nHello world\fRoadmap\nShip Q2\f', aim = '';
  const shapes = [{ index: 1, text: true, left: 5, top: 5, width: 90, height: 20, x: 500, y: 300 }, { index: 2, text: true, left: 5, top: 40, width: 90, height: 40, x: 500, y: 500 }];
  env.api.page = async (id, fn, args) => {
    if (fn.name === 'pageSlideShapes') return { page: { x: 0, y: 0, w: 1000, h: 600 }, shapes };
    if (fn.name === 'pageExportSlides') return { ok: true, status: 200, text: deck };
    return page(id, fn, args);
  };
  env.api.click = async (id, x, y, n) => { if (n === 2) aim = y === 500 ? 'Hello world' : 'Intro'; else if (x === 100) aim = 'new'; return click(id, x, y); };
  env.api.insertText = async (id, t) => { if (aim === 'new') deck = deck.replace('\f', `\n${t}\f`); else if (aim) deck = deck.replace(aim, t); return insertText(id, t); };
  assert.match((await gslides.exec('gslides_read', { boxes: true }, env.api)).text, /\[2\] text, 5% from the left, 40% from the top/);
  const r = await gslides.exec('gslides_edit', { box: '2', text: 'One\nTwo' }, env.api);
  assert.match(r.text, /Wrote box 2 on slide 1\. Read back.*replaced: "Hello world"/);
  assert.match((await gslides.exec('gslides_edit', { box: 'new', text: 'Footer' }, env.api)).text, /a new text box/);
  assert.match(deck, /^Intro\nOne\nTwo\nFooter\f/);
  await assert.rejects(gslides.exec('gslides_edit', { box: '9', text: 'x' }, env.api), /no box 9\. Nothing was changed\. Its boxes:\n\[1\]/);
  aim = '';
  env.api.click = click;
  await assert.rejects(gslides.exec('gslides_edit', { box: '1', text: 'Lost' }, env.api), /export does not show the text/);
  assert.ok(!env.log.some((l) => l.keys === 'Backspace'), 'nothing is ever deleted on a guess');
});
