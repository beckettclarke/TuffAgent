#!/usr/bin/env node
// Lays the panel shots from shoot.mjs out into the README images in .github/assets:
// the banner, the four-panel previews strip, the social cards, and the three
// single panels (onboard, empty, history), each in dark and light.
//
//   node scripts/readme-shots/compose.mjs [--from dir] [--out dir]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findBrowser } from '../bench/bench-replay.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const FROM = path.resolve(arg('from', path.join(os.tmpdir(), 'tuffagent-readme-shots')));
const OUT = path.resolve(arg('out', path.join(ROOT, '.github/assets')));
const bin = findBrowser();
if (!bin) throw new Error('No Chrome for Testing found (npx playwright install chromium).');

const MARK = fs.readFileSync(path.join(ROOT, 'branding/logo/logo.svg'), 'utf8').match(/<path d="([^"]+)"/)[1];
const img = (name, theme) => pathToFileURL(path.join(FROM, `${name}-${theme}.png`)).href;

const THEME = {
  dark: { bg: '#000', glow: 'rgb(30 30 30)', dot: 'rgb(255 255 255 / .07)', fg: '#f2f2f2', muted: '#8b8b8b', faint: '#5c5c5c', line: 'rgb(255 255 255 / .09)',
    chip: '#0e0e0e', shadow: '0 0 0 1px rgb(255 255 255 / .08), 0 50px 90px -30px rgb(0 0 0 / 1), 0 0 60px -10px rgb(255 255 255 / .04)' },
  light: { bg: '#f6f6f7', glow: 'rgb(255 255 255)', dot: 'rgb(0 0 0 / .07)', fg: '#0b0b0c', muted: '#5f636e', faint: '#9ea2ae', line: 'rgb(0 0 0 / .1)',
    chip: '#fff', shadow: '0 0 0 1px rgb(0 0 0 / .08), 0 40px 80px -30px rgb(15 23 42 / .28), 0 8px 24px -12px rgb(15 23 42 / .12)' },
};

const base = (t, w, h, body, extra = '') => `<!doctype html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  html, body { width: ${w}px; height: ${h}px; overflow: hidden; }
  body { background: ${t.bg}; color: ${t.fg}; font-family: -apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif; position: relative; -webkit-font-smoothing: antialiased; }
  .bg { position: absolute; inset: 0; background: radial-gradient(60% 70% at 70% -10%, ${t.glow}, transparent 70%); }
  .dots { position: absolute; inset: 0; background: radial-gradient(${t.dot} 1px, transparent 1.3px) 0 0 / 22px 22px;
    -webkit-mask: radial-gradient(70% 90% at 60% 30%, #000, transparent 85%); }
  .panel { position: absolute; border-radius: 22px; overflow: hidden; box-shadow: ${t.shadow}; background: ${t.bg}; }
  .panel img { display: block; width: 100%; }
  .mono { font-family: ui-monospace, "SF Mono", Menlo, monospace; }
  .brand { display: flex; align-items: center; gap: 12px; font-weight: 650; font-size: 21px; letter-spacing: -.01em; }
  .brand svg { width: 26px; height: 24px; }
  h1 { font-weight: 700; letter-spacing: -.045em; line-height: .98; }
  .sub { color: ${t.muted}; line-height: 1.45; letter-spacing: -.005em; }
  .chips { display: flex; gap: 10px; }
  .chip { border-radius: 999px; padding: 9px 16px; font-size: 13.5px; font-weight: 550; background: ${t.chip}; box-shadow: inset 0 0 0 1px ${t.line}; color: ${t.fg}; }
  ${extra}
</style></head><body><div class="bg"></div><div class="dots"></div>${body}</body></html>`;

const brand = () => `<div class="brand"><svg viewBox="0 0 175 158"><path d="${MARK}" fill="currentColor"/></svg>TuffAgent</div>`;

// Banner and social card: the pitch on the left, two panels on the right.
function hero(theme, { w, h, top, size, panelW, back, front }) {
  const t = THEME[theme];
  const body = `
    <div style="position:absolute;left:72px;top:${top}px;width:580px">
      ${brand()}
      <h1 style="font-size:${size}px;margin:${size * 0.5}px 0 ${size * 0.34}px">A browser agent<br>in your sidebar.</h1>
      <p class="sub" style="font-size:${Math.round(size * 0.29)}px;max-width:540px">Reads pages, clicks, types, drags and works your tabs, in Chrome or Firefox. Bring any tool-calling model.</p>
      <div class="chips" style="margin-top:${size * 0.5}px"><span class="chip">Chrome + Firefox</span><span class="chip">300+ models</span><span class="chip">No build step</span></div>
    </div>
    <div class="panel" style="left:${back[0]}px;top:${back[1]}px;width:${panelW}px"><img src="${img('done', theme)}"></div>
    <div class="panel" style="left:${front[0]}px;top:${front[1]}px;width:${panelW}px"><img src="${img('live', theme)}"></div>`;
  return base(t, w, h, body);
}

// The strip of four panels under the banner.
function previews(theme) {
  const t = THEME[theme];
  const items = [['live', 'Live run'], ['done', 'Finished task'], ['picker', 'Model picker'], ['settings', 'Settings']];
  const body = `<div style="position:absolute;inset:40px 64px 0;display:grid;grid-template-columns:repeat(4,1fr);gap:32px">
    ${items.map(([n, label], i) => `<figure style="position:relative">
      <div class="panel" style="position:relative"><img src="${img(n, theme)}"></div>
      <figcaption style="margin-top:20px;display:flex;gap:12px;align-items:baseline;font-size:16px;font-weight:600;letter-spacing:-.01em">
        <span class="mono" style="color:${t.faint};font-size:13px;font-weight:500">0${i + 1}</span>${label}</figcaption>
    </figure>`).join('')}</div>`;
  return base(t, 1600, 800, body);
}

const JOBS = [
  ['banner', (th) => hero(th, { w: 1280, h: 440, top: 74, size: 60, panelW: 300, back: [700, 56], front: [930, 116] }), 1280, 440],
  ['social', (th) => hero(th, { w: 1280, h: 640, top: 150, size: 66, panelW: 330, back: [690, 70], front: [905, 150] }), 1280, 640],
  ['previews', previews, 1600, 800],
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tuffagent-compose-'));
fs.mkdirSync(OUT, { recursive: true });
for (const theme of ['dark', 'light']) {
  for (const [name, make, w, h] of JOBS) {
    const html = path.join(tmp, `${name}-${theme}.html`);
    fs.writeFileSync(html, make(theme));
    const out = path.join(OUT, `${name}-${theme}.png`);
    const r = spawnSync(bin, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb', '--allow-file-access-from-files',
      '--force-device-scale-factor=2', `--window-size=${w},${h}`, '--virtual-time-budget=2000', `--screenshot=${out}`, pathToFileURL(html).href], { encoding: 'utf8' });
    if (r.status !== 0 || !fs.existsSync(out)) throw new Error(`Could not render ${name}-${theme}: ${r.stderr}`);
    console.log('wrote', path.relative(ROOT, out));
  }
  for (const n of ['onboard', 'empty', 'history']) {
    fs.copyFileSync(path.join(FROM, `${n}-${theme}.png`), path.join(OUT, `${n}-${theme}.png`));
    console.log('wrote', path.relative(ROOT, path.join(OUT, `${n}-${theme}.png`)));
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
