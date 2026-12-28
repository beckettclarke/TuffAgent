// Canva site-pack verification fixes (IMPROVEMENT-PLAN Phase 1.10 & Phase 4):
// - canva_read calls design() once instead of twice
// - canva_set reports unverified when fill/color can't be read back or element re-rendered
// - canva_arrange refuses when the Arrange button is disabled while not at the boundary
import '../helpers/stub-chrome.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import canva from '../../sites/canva.js';

function makeEnv({ designSeq, layersRows = [], controls = {}, tabs = {}, toolbar = {} }) {
  let designCalls = 0;
  globalThis.chrome = {
    tabs: { get: async (id) => ({ id, url: 'https://www.canva.com/design/DAF123/edit' }) },
  };
  const api = {
    agent: { tabId: 7 },
    MAC: true,
    resolveTab: async () => 7,
    sleep: async () => {},
    clip: (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || ''),
    click: async () => {},
    keys: async () => {},
    insertText: async () => {},
    sameValue: (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(),
    cs: async () => true,
    exec: async () => ({ text: 'ok' }),
    page: async (_id, fn, args = []) => {
      if (fn.name === 'pageDesign') {
        const res = designSeq[Math.min(designCalls, designSeq.length - 1)];
        designCalls++;
        return structuredClone(res);
      }
      if (fn.name === 'pageLayers') return { rows: structuredClone(layersRows) };
      if (fn.name === 'pageTab') {
        const hit = tabs[args[0]] || controls[args[0]];
        return hit ? { ...hit } : null;
      }
      if (fn.name === 'pageControl') {
        const want = args[0] || {};
        const key = want.name || want.prefix || '';
        const hit = controls[key];
        return hit ? { ...hit } : null;
      }
      return { ...toolbar };
    },
  };
  return { api, getDesignCalls: () => designCalls };
}

test('canva_read calls pageDesign only once when reading layers', async () => {
  const sample = {
    title: 'Poster', w: 800, h: 600, scale: 1, background: '#ffffff',
    elements: [{ id: 'c1', kind: 'shape', x: 10, y: 10, w: 100, h: 100, fill: '#ff0000' }],
    selection: null,
  };
  const env = makeEnv({
    designSeq: [sample],
    layersRows: [{ name: 'Square', x: 50, y: 50 }],
    tabs: { Layers: { x: 20, y: 10, selected: true } },
    controls: { Position: { x: 10, y: 10, pressed: true, expanded: true } },
  });
  const out = await canva.exec('canva_read', {}, env.api);
  assert.match(out.text, /"Poster" — 800×600 px/);
  assert.equal(env.getDesignCalls(), 1, 'canva_read must not call pageDesign twice');
});

test('canva_arrange refuses when disabled button disagrees with actual layer position', async () => {
  const sample = {
    title: 'Poster', w: 800, h: 600, scale: 1, background: '#ffffff',
    elements: [
      { id: 'c1', kind: 'shape', x: 0, y: 0, w: 50, h: 50 },
      { id: 'c2', kind: 'shape', x: 10, y: 10, w: 50, h: 50 },
    ],
    selection: { box: { x: 10, y: 10 } },
  };
  const env = makeEnv({
    designSeq: [sample],
    layersRows: [
      { name: 'Top', x: 50, y: 50 },
      { name: 'Bottom', x: 50, y: 90 },
    ],
    tabs: {
      Layers: { x: 20, y: 10, selected: true },
      Arrange: { x: 30, y: 10, selected: true },
    },
    controls: {
      Position: { x: 10, y: 10, pressed: true, expanded: true },
      'To front': { x: 40, y: 40, disabled: true },
      'To back': { x: 40, y: 80, disabled: true },
    },
  });
  await assert.rejects(
    () => canva.exec('canva_arrange', { id: 'c2', where: 'front' }, env.api),
    /"To front" is disabled even though c2 is at 2 of 2/,
  );
  // When c2 actually IS at the back (2 of 2), disabled "To back" succeeds cleanly.
  const ok = await canva.exec('canva_arrange', { id: 'c2', where: 'back' }, env.api);
  assert.match(ok.text, /c2 was already at the back: now 2 of 2/);
});

test('canva_set flags missing fill readback instead of silently claiming verified', async () => {
  const sample = {
    title: 'Poster', w: 800, h: 600, scale: 1, background: '#ffffff',
    elements: [{ id: 'c1', kind: 'shape', x: 10, y: 10, w: 100, h: 100 }], // no fill property readable
    selection: { box: { x: 10, y: 10 } },
  };
  const env = makeEnv({
    designSeq: [sample],
    layersRows: [{ name: 'Square', x: 50, y: 50 }],
    tabs: { Layers: { x: 20, y: 10, selected: true } },
    controls: {
      Position: { x: 10, y: 10, pressed: true, expanded: true },
      'Current color ': { x: 60, y: 10 },
      Search: { x: 70, y: 20, value: '#112233' },
      '#112233': { x: 80, y: 30 },
    },
  });
  const out = await canva.exec('canva_set', { id: 'c1', fill: '#112233' }, env.api);
  assert.match(out.text, /fill could not be read back/);
});

test('canva_set reports unverified honestly when element is re-rendered under a new id', async () => {
  const before = {
    title: 'Poster', w: 800, h: 600, scale: 1, background: '#ffffff',
    elements: [{ id: 'c1', kind: 'shape', x: 10, y: 10, w: 100, h: 100 }],
    selection: { box: { x: 10, y: 10 } },
  };
  const after = {
    title: 'Poster', w: 800, h: 600, scale: 1, background: '#ffffff',
    elements: [{ id: 'c9', kind: 'shape', x: 10, y: 10, w: 100, h: 100 }],
    selection: { box: { x: 10, y: 10 } },
  };
  const env = makeEnv({
    designSeq: [before, before, after],
    layersRows: [{ name: 'Square', x: 50, y: 50 }],
    tabs: { Layers: { x: 20, y: 10, selected: true } },
    controls: {
      Position: { x: 10, y: 10, pressed: true, expanded: true },
      'Current color ': { x: 60, y: 10 },
      Search: { x: 70, y: 20, value: '#112233' },
      '#112233': { x: 80, y: 30 },
    },
  });
  const out = await canva.exec('canva_set', { id: 'c1', fill: '#112233' }, env.api);
  assert.match(out.text, /could not be verified/);
});

test('per-operation design cache invalidates after mutations and never leaks across calls', async () => {
  const v1 = {
    title: 'Poster v1', w: 800, h: 600, scale: 1, background: '#ffffff',
    elements: [{ id: 'c1', kind: 'shape', x: 10, y: 10, w: 100, h: 100, fill: '#ff0000' }],
    selection: { id: 'c1', box: { x: 10, y: 10, w: 100, h: 100 } },
  };
  const v2 = { ...v1, title: 'Poster v2' };
  const env = makeEnv({
    designSeq: [v1, v2],
    layersRows: [{ name: 'Square', x: 50, y: 50 }],
    tabs: { Layers: { x: 20, y: 10, selected: true } },
    controls: { Position: { x: 10, y: 10, pressed: true, expanded: true } },
  });
  const r1 = await canva.exec('canva_read', {}, env.api);
  assert.match(r1.text, /Poster v1/);
  assert.equal(env.getDesignCalls(), 1);
  // A second canva.exec starts with a fresh per-operation cache so it sees v2.
  const r2 = await canva.exec('canva_read', {}, env.api);
  assert.match(r2.text, /Poster v2/);
  assert.equal(env.getDesignCalls(), 2);
});
