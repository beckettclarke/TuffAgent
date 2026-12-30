// Settings › Appearance (looks.js): background links, their sizes, and the dimming that keeps text readable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { TONES, ACCENTS, WALLS, NO_WALL, DEFAULT_WALL, wallUrl, wallAt, greyRange, wallDim, pickOf } from '../../src/panel/looks.js';

test('looks: a background is an https link and nothing else', () => {
  assert.equal(wallUrl(' https://a.example/b.jpg '), 'https://a.example/b.jpg');
  for (const bad of ['', null, undefined, {}, 'a.jpg', 'http://a.example/b.jpg', 'javascript:alert(1)', 'data:image/png;base64,AA', 'https://me:pw@a.example/b.jpg', `https://a.example/${'x'.repeat(2100)}`]) assert.equal(wallUrl(bad), '', String(bad).slice(0, 40));
  assert.ok(!wallUrl('https://a.example/a"b.jpg').includes('"'));
  for (const w of WALLS) assert.equal(wallUrl(w.url), w.url);
});

test('looks: an Unsplash photo is asked for at the size it is shown, another link as it is', () => {
  const full = new URL(wallAt(WALLS[0].url)), tile = new URL(wallAt(WALLS[0].url, 'tile'));
  assert.equal(full.searchParams.get('w'), '1000');
  assert.equal(tile.searchParams.get('w'), '240');
  assert.equal(full.pathname, new URL(WALLS[0].url).pathname);
  assert.equal(wallAt('https://a.example/b.jpg?x=1', 'tile'), 'https://a.example/b.jpg?x=1');
});

test('looks: the dimmed picture leaves 4.5:1 for the faintest text, at its worst part', () => {
  const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  // The lightness of --fg-3 over a background, and of --fg, in sidepanel.css; for greys, luminance is its cube.
  const text = { dark: { chat: 0.75 ** 3, home: 0.946 ** 3 }, light: { chat: 0.36 ** 3, home: lin(17) } };
  const canvas = { dark: [0, 24], light: [242, 250] };
  for (const mode of ['dark', 'light']) for (let g = 0; g <= 255; g += 5) {
    const dim = wallDim({ lo: g, hi: g }, mode);
    for (const at of ['chat', 'home']) for (const c of canvas[mode]) {
      const mixed = c * dim[at] + g * (1 - dim[at]);
      if (mode === 'dark' ? mixed < g : mixed > g) assert.ok(ratio(text[mode][at], lin(mixed)) >= 4.5, `${mode} ${at}: grey ${g} on ${c}, dim ${dim[at]}`);
    }
    assert.ok(dim.home <= dim.chat && dim.chat < 1);
  }
  const css = readFileSync(new URL('../../src/panel/sidepanel.css', import.meta.url), 'utf8');
  assert.match(css, /:root\[data-wall\]\[data-mode="dark"\] \{[^}]*--fg-3: oklch\(\.75 /);
  assert.match(css, /:root\[data-wall\]\[data-mode="light"\] \{[^}]*--fg-3: oklch\(\.36 /);
  // A picture whose brightness was never read counts as the worst.
  assert.deepEqual(wallDim(undefined, 'dark'), wallDim({ lo: 0, hi: 255 }, 'dark'));
});

test('looks: the default background is Curves, from the package', () => {
  assert.equal(WALLS.find((w) => w.url === DEFAULT_WALL.url)?.name, 'Curves');
  for (const size of ['full', 'tile', 'probe']) assert.ok(existsSync(new URL(wallAt(DEFAULT_WALL.url, size))), size);
  assert.equal(NO_WALL.url, '');
});

test('looks: greyRange finds the dark and bright ends', () => {
  const px = (...greys) => greys.flatMap((g) => [g, g, g, 255]);
  assert.deepEqual(greyRange(px(...Array(50).fill(10), ...Array(50).fill(200))), { lo: 10, hi: 200 });
  assert.deepEqual(greyRange([]), { lo: 0, hi: 0 });
});

test('looks: every theme and accent has its colours, and an unknown one falls back', () => {
  const css = readFileSync(new URL('../../src/panel/sidepanel.css', import.meta.url), 'utf8');
  for (const id of Object.keys(TONES)) assert.ok(css.includes(`[data-tone="${id}"] { --tl:`), id);
  for (const id of Object.keys(ACCENTS)) if (id !== 'mono') assert.ok(css.includes(`[data-accent="${id}"] { --ah:`), id);
  for (const a of Object.values(ACCENTS)) assert.match(a.glow, /^\d{1,3} \d{1,3} \d{1,3}$/);
  assert.equal(pickOf(TONES, 'toString', 'obsidian'), 'obsidian');
});
