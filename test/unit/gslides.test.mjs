// Google Slides site pack tests (sites/gslides.js).
import '../helpers/stub-chrome.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import gslides, { presIdOf, slideIdOf, parseSlideRange, parseDeck, formatSlides } from '../../sites/gslides.js';
import { isReadOnlyCall } from '../../src/agent/guard.js';
import { mutates } from '../../src/agent/safety.js';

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

// A deck's .pptx parts, as Google exports them: slides from { title, body: [lines], xml, notes }.
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const para = (t, pr = '') => `<a:p>${pr}<a:r><a:rPr lang="en"/><a:t>${esc(t)}</a:t></a:r><a:endParaRPr/></a:p>`;
const holder = (type, inner) => `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Google Shape;1;p1"/><p:nvPr><p:ph type="${type}"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody>${inner}</p:txBody></p:sp>`;
const NONE = '<a:pPr><a:buNone/></a:pPr>';
function deckFiles(slides) {
  const rel = (list) => `<Relationships>${list.map(([id, type, to]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${to}"/>`).join('')}</Relationships>`;
  const files = {
    'ppt/presentation.xml': `<p:presentation><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rel(slides.map((_, i) => [`rId${i + 1}`, 'slide', `slides/slide${i + 1}.xml`])),
  };
  slides.forEach((q, i) => {
    files[`ppt/slides/slide${i + 1}.xml`] = `<p:sld${q.hidden ? ' show="0"' : ''}><p:cSld><p:spTree>${q.title ? holder('title', para(q.title, NONE)) : ''}${q.body?.length ? holder('body', q.body.map((l) => para(l, NONE)).join('')) : ''}${q.xml || ''}</p:spTree></p:cSld></p:sld>`;
    files[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = rel([['rId1', 'notesSlide', `../notesSlides/notesSlide${i + 1}.xml`], ['rId2', 'hyperlink', 'https://example.com']]);
    files[`ppt/notesSlides/notesSlide${i + 1}.xml`] = `<p:notes>${holder('sldImg', '')}${holder('body', q.notes ? para(q.notes) : '<a:p/>')}</p:notes>`;
  });
  return files;
}
const packed = (files) => ({ ok: true, status: 200, files: Object.entries(files).map(([name, xml]) => [name, false, Buffer.from(xml).toString('base64')]) });
const fromText = (deck) => packed(deckFiles(deck.replace(/\f$/, '').split('\f').map((t) => { const [title, ...body] = t.split('\n'); return { title, body }; })));

test('a deck is read slide by slide: empty slides, tables, pictures, shapes, links and notes', () => {
  const slides = parseDeck(deckFiles([
    { title: 'Q1 Roadmap', body: ['Growth & Launch'] },
    {}, // Google's text export has nothing at all for an empty slide
    { title: 'Numbers', notes: 'Mention the Q2 jump', xml: `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="3" name="t"/></p:nvGraphicFramePr><a:graphic><a:tbl><a:tr><a:tc>${para('Quarter')}</a:tc><a:tc>${para('Users')}</a:tc></a:tr><a:tr><a:tc>${para('Q1')}</a:tc><a:tc><a:p/></a:tc></a:tr></a:tbl></a:graphic></p:graphicFrame>` },
    { hidden: true, xml: `<p:pic><p:nvPicPr><p:cNvPr id="4" name="p" descr="A red kite"/></p:nvPicPr></p:pic><p:sp><p:nvSpPr><p:cNvPr id="5" name="s"/></p:nvSpPr><p:spPr><a:prstGeom prst="rect"/><a:solidFill><a:srgbClr val="0000FF"/></a:solidFill><a:ln><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln></p:spPr><p:txBody><a:p><a:r><a:rPr b="1"/><a:t>Ship it</a:t></a:r></a:p><a:p><a:r><a:rPr><a:hlinkClick r:id="rId2"/></a:rPr><a:t>Learn more</a:t></a:r></a:p></p:txBody></p:sp>${holder('body', para('Goals'))}` },
  ]));
  assert.deepEqual(slides.map((q) => q.title), ['Q1 Roadmap', '', 'Numbers', '']);
  assert.deepEqual(slides[2].lines, ['Numbers', 'Table, 2 rows × 2 columns:', '| Quarter | Users |', '| Q1 |  |']);
  assert.equal(slides[2].notes, 'Mention the Q2 jump');
  assert.deepEqual(slides[3].lines, ['[image, alt text "A red kite"]', '[shape: rect, filled #0000ff]', '**Ship it**', '[Learn more](https://example.com)', '• Goals']);
  assert.ok(slides[3].plain.includes('Ship it'));

  const out = formatSlides(slides, { title: 'Deck', activeIndex: 3, format: 'outline' });
  assert.match(out, /"Deck" — 4 slides \(active: slide 3\)/);
  assert.match(out, /\nSlide 1: Q1 Roadmap\n {2}Growth & Launch\n/);
  assert.match(out, /Slide 2: \(blank slide\)/);
  assert.match(out, /\*Slide 3: Numbers\n {2}Table[^]*Notes: Mention the Q2 jump/);
  assert.match(out, /Slide 4 \(skipped in the show\): \(no title\)/);
  const filtered = formatSlides(slides, { query: 'q2 jump' });
  assert.match(filtered, /Slide 3: Numbers/);
  assert.ok(!filtered.includes('Slide 1'));
});

function makeSlidesEnv({ title = 'Launch Deck', exportTxt = 'Intro\nHello world\fRoadmap\nShip Q2\fSummary\nThank you\f', notes = 'Opening remarks', askMode = 'off' } = {}) {
  let deckTxt = exportTxt;
  const state = {
    title,
    saving: false,
    notes,
    thumbs: [
      { index: 1, id: 'p', active: true, x: 60, y: 120, visible: true },
      { index: 2, id: 'g2', active: false, x: 60, y: 220, visible: true },
      { index: 3, id: 'g3', active: false, x: 60, y: 320, visible: true },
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
        state.thumbs.push({ index: next, id: `g${next}`, active: true, x: 60, y: 120 + (next - 1) * 100, visible: true });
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
      if (fn.name === 'pageTypingIn') return { notes: 'notes', title: 'box', find: 'box', repl: 'box' }[focus] || '';
      if (fn.name === 'pageExportDeck') return fromText(deckTxt);
      if (fn.name === 'pageOpenSlide') { const hit = state.thumbs.find((t) => t.id === args[0]); if (hit) state.thumbs.forEach((t) => { t.active = t === hit; }); return true; }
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

test('gslides_edit: a click that misses the notes deletes nothing', async () => {
  const env = makeSlidesEnv();
  env.state.notes = 'Keep me';
  env.api.click = async () => {}; // the slide list still has the keyboard: Delete would remove slides
  await assert.rejects(gslides.exec('gslides_edit', { notes: 'New' }, env.api), /speaker notes did not take the keyboard, so nothing was typed or deleted/);
  assert.ok(!env.log.some((l) => l.op === 'keys' && /\+a|Backspace/.test(l.keys)));
  assert.ok(!env.log.some((l) => l.op === 'insertText'));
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
    if (fn.name === 'pageExportDeck') return fromText(deck);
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

test('the open slide and the number of slides come from what Slides draws: numbers, not order', async () => {
  // Undrawn slides at the end, a moved slide out of its place, and no class for "selected".
  const thumb = (n, id) => ({ getAttribute: (a) => (a === 'data-slide-page-id' ? id : null), querySelector: (q) => (/^\.punch-filmstrip-thumbnail-pagenumber$/.test(q) ? { textContent: String(n) } : null), getBoundingClientRect: () => ({ left: 0, top: n * 100, width: 150, height: 90 }) });
  const env = makeSlidesEnv(), kept = [globalThis.document, globalThis.location, globalThis.innerHeight];
  let state;
  env.api.page = async (_id, fn, args = []) => {
    if (fn.name !== 'pageSlidesState') return null;
    globalThis.document = { title: 'Deck - Google Slides', querySelector: (q) => (q === '.punch-filmstrip-thumbnails' ? { getBoundingClientRect: () => ({ height: 2602 }) } : null), querySelectorAll: () => [thumb(1, 'p'), thumb(3, 'g_b'), thumb(2, 'g_a')] };
    globalThis.location = { href: 'https://docs.google.com/presentation/d/PRES123/edit?slide=id.g_a#slide=id.g_a' };
    globalThis.innerHeight = 900;
    try { return (state = fn(...args)); } finally { [globalThis.document, globalThis.location, globalThis.innerHeight] = kept; }
  };
  const r = await gslides.exec('gslides_slide', { action: 'go', slide: 2 }, env.api);
  assert.match(r.text, /Moved to slide 2 of 26/);
  assert.deepEqual(state.thumbs.map((t) => [t.index, t.id, t.active]), [[1, 'p', false], [2, 'g_a', true], [3, 'g_b', false]]);
});
