// Renders the branding images: real side-panel screenshots (the actual
// sidepanel.html with demo data from scenes.js), then the store images,
// social cards and icons built from compose.html around them.
//
// Needs Playwright with a Chromium build:
//   npm i --no-save playwright && npx playwright install chromium
//   node branding/src/render.mjs            everything
//   node branding/src/render.mjs panels     just the panel shots
//   node branding/src/render.mjs compose    just the composed images
//   node branding/src/render.mjs readme     just the README artwork (.github/assets)
// Set CHROME=/path/to/chrome to use a browser other than Playwright's.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const out = join(root, 'branding');
const site = join(root, 'site', 'assets', 'img');
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const VERSION = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8')).version;
const SCRIPTS = (await readFile(join(here, 'scenes.js'), 'utf8')) + '\n' + (await readFile(join(here, 'stub.js'), 'utf8'));
const THEMES = ['dark', 'light'];
const what = process.argv[2] || 'all';
const caps = join(here, 'captures');
// Runs fn over the items a few at a time: most of a render is waiting for the page to settle.
const pool = (items, fn, n = 4) => {
  const left = [...items];
  return Promise.all(Array.from({ length: n }, async () => { while (left.length) await fn(left.shift()); }));
};

// ── Real web pages ──
// Screenshots of live sites, at the size of the page area in compose.html's
// browser window (772×562 CSS px, 2x), plus the facts the demo chats quote
// (data.json). Run on its own when you want fresh pages; the other stages only
// read what it saved, so the chats and the pages always match:
//   node branding/src/render.mjs capture
// Hacker News changes by the minute, so it's loaded once and shared by both
// themes (it has no dark mode anyway).
const PAGE_W = 772, PAGE_H = 562;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const REPO = 'https://github.com/beckettclarke/TuffAgent';
// [url for a theme, CSS that hides banners and passing CI noise]
const GH_CSS = '[data-testid="checks-status-badge-icon"], [data-testid="checks-status-badge-button"] { visibility: hidden !important; }';
const SITES = {
  wiki: [(t) => `https://en.wikipedia.org/wiki/Lisbon${t === 'dark' ? '?vectornightmode=1' : ''}`, '#siteNotice, #centralNotice, .cn-fundraising, [class*="frb-"], [id^="frb"] { display: none !important; }'],
  github: [() => REPO, GH_CSS],
  openrouter: [() => 'https://openrouter.ai/models', ''],
  privacy: [() => `${REPO}/blob/main/PRIVACY.md`, GH_CSS],
};
// Models the picker lists first, by OpenRouter id; the rest of OpenRouter's list follows.
const PICK = ['anthropic/claude-sonnet-5.5', 'anthropic/claude-opus-5.5', 'openai/gpt-6.3-astra', 'google/gemini-4-neon', 'x-ai/grok-4.7', 'moonshotai/kimi-k3.1-pro', 'qwen/qwen4-max', 'deepseek/deepseek-v4.1-flash'];

async function load(url, theme, [width, height] = [PAGE_W, PAGE_H]) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: theme, reducedMotion: 'reduce', userAgent: UA, locale: 'en-US' });
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'load', timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1200);
  return { ctx, page };
}

// The agent's real on-page overlay (content.js): frame, pill and cursor.
async function overlay(page, label, selector) {
  const src = await Promise.all(['src/content/keys.js', 'src/content/obstacles.js', 'src/content/content.js'].map((f) => readFile(join(root, f), 'utf8')));
  await page.evaluate(() => {
    const ev = { addListener() {}, removeListener() {} };
    globalThis.chrome = { runtime: { id: 'tuffagent', onMessage: ev, onConnect: ev, sendMessage: () => Promise.resolve(), connect: () => ({ onMessage: ev, onDisconnect: ev, postMessage() {} }), getURL: (p) => p }, storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: ev } };
  });
  for (const s of src) await page.addScriptTag({ content: s });
  const box = await page.locator(selector).first().boundingBox();
  await page.evaluate(([l, x, y]) => { window.__tuff.overlay(true, l); window.__tuff.cursorTo(x, y); }, [label, box.x + box.width * .45, box.y + box.height * .6]);
  await page.waitForTimeout(900);
}

async function capture(only) {
  await mkdir(caps, { recursive: true });
  const data = { at: new Date().toISOString().slice(0, 10) };

  // Hacker News: the front page, the facts, then the same page with the agent at work.
  const old = JSON.parse(await readFile(join(caps, 'data.json'), 'utf8').catch(() => '{}'));
  if (only && only !== 'hn') Object.assign(data, { hn: old.hn });
  else {
    const { ctx, page } = await load('https://news.ycombinator.com/', 'light');
    data.hn = await page.$$eval('tr.athing', (rows) => rows.slice(0, 10).map((r, i) => {
      const sub = r.nextElementSibling;
      const links = [...(sub?.querySelectorAll('a') || [])];
      const c = links.map((a) => a.textContent.trim()).find((t) => /\d+\s+comments?$/.test(t)) || '0 comments';
      return { rank: i + 1, id: r.id, title: r.querySelector('.titleline > a')?.textContent.trim(), site: r.querySelector('.sitestr')?.textContent.trim() || 'news.ycombinator.com', points: parseInt(sub?.querySelector('.score')?.textContent) || 0, comments: parseInt(c) || 0, commentsText: c.replace(/ /g, ' ') };
    }));
    await page.screenshot({ path: join(caps, 'hn.png') });
    const top = [...data.hn].sort((a, b) => b.comments - a.comments)[0];
    await overlay(page, `Clicking “${top.commentsText}”`, `[id="${top.id}"] + tr a >> text=/comments?$/`);
    await page.screenshot({ path: join(caps, 'hn-live.png') });
    await ctx.close();
    console.log('capture  hn');
  }

  for (const [name, [url, css]] of Object.entries(SITES)) {
    if (only && only !== name) continue;
    for (const theme of THEMES) {
      const { ctx, page } = await load(url(theme), theme);
      if (css) { await page.addStyleTag({ content: css }); await page.waitForTimeout(300); }
      await page.screenshot({ path: join(caps, `${name}-${theme}.png`) });
      await ctx.close();
    }
    console.log('capture ', name);
  }

  // Wikipedia at a desktop width with the agent reading it, for the first store screenshot
  // (the page area of .store .win in compose.html, which shows it at 80%).
  if (!only || only === 'wiki-live') {
    const [url, css] = SITES.wiki;
    for (const theme of THEMES) {
      const { ctx, page } = await load(url(theme), theme, [950, 673]);
      await page.addStyleTag({ content: css });
      await overlay(page, 'Reading page', '.infobox img, .infobox-image img');
      await page.screenshot({ path: join(caps, `wiki-live-${theme}.png`) });
      await ctx.close();
    }
    console.log('capture  wiki-live');
  }

  // The pages in this image don't come with data, so it can be captured without touching the rest.
  if (only === 'wiki-live') return;

  // OpenRouter's model list, as the panel would load it (llm.js listModels).
  const { data: list } = await (await fetch('https://openrouter.ai/api/v1/models')).json();
  const opt = (v) => (v != null && v !== '' && Number.isFinite(+v) ? +v : undefined);
  const models = list
    .filter((m) => !m.id.endsWith(':batch') && (m.supported_parameters || []).includes('tools'))
    .map((m) => ({
      id: m.id, name: m.name.replace(/^[^:]+:\s*/, ''), provider: m.id.split('/')[0].replace(/^~/, ''), ctx: m.context_length,
      vision: (m.architecture?.input_modalities || []).includes('image'), reasoning: (m.supported_parameters || []).includes('reasoning'),
      efforts: Array.isArray(m.reasoning?.supported_efforts) ? m.reasoning.supported_efforts : undefined, mandatory: m.reasoning?.mandatory === true || undefined,
      pin: +m.pricing?.prompt || 0, pout: +m.pricing?.completion || 0, pcr: opt(m.pricing?.input_cache_read), pcw: opt(m.pricing?.input_cache_write),
      maxOut: m.top_provider?.max_completion_tokens || 0, created: m.created || 0,
    }));
  const missing = PICK.filter((id) => !models.some((m) => m.id === id));
  if (missing.length) console.warn('  not on OpenRouter any more:', missing.join(', '));
  data.models = models;
  await writeFile(join(caps, 'data.json'), JSON.stringify(data, null, 1) + '\n');
  console.log('capture  data.json:', data.hn.length, 'stories,', models.length, 'models');
}
if (what === 'capture') await capture(process.argv[3]);
const DATA = await readFile(join(caps, 'data.json'), 'utf8').catch(() => 'null');

// ── Panel screenshots ──
// name: [scene, width, height]. Sizes are CSS px; output is 2x.
const PANELS = {
  live: ['live', 380, 562], shop: ['shop', 380, 562], rentals: ['rentals', 380, 562], tabs: ['tabs', 380, 562],
  picker: ['picker', 380, 562], settings: ['settings', 380, 562], docs: ['docs', 380, 562],
  'live-tall': ['live', 400, 760], 'shop-tall': ['shop', 400, 760], 'rentals-tall': ['rentals', 400, 760],
  'tabs-tall': ['tabs', 400, 760], 'docs-tall': ['docs', 400, 760], 'picker-tall': ['picker', 400, 760],
  'settings-tall': ['settings', 400, 760], 'history-tall': ['history', 400, 760], 'empty-tall': ['empty', 400, 760],
  'onboard-tall': ['onboard', 400, 760],
  // The store images.
  cities: ['cities', 400, 507], approve: ['approve', 400, 560],
  forest: ['forest', 400, 700], midnight: ['midnight', 400, 700], plum: ['plum', 400, 700],
};
// The site's copies of the backgrounds, so a render asks Unsplash for nothing.
const PHOTOS = { '1531156992292': 'fern', '1620245605605': 'ocean' };

async function panel(name, [scene, w, h], theme) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, colorScheme: theme, reducedMotion: 'reduce' });
  await ctx.addInitScript(INIT);
  await ctx.route('https://images.unsplash.com/**', (r) => r.fulfill({ path: join(site, 'themes', `${PHOTOS[r.request().url().match(/photo-(\d+)/)?.[1]]}.webp`), headers: { 'access-control-allow-origin': '*' } }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.warn(`  [${name}/${theme}] ${e.message}`));
  await page.goto(`${origin}/src/panel/sidepanel.html?scene=${scene}&theme=${theme}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.evaluate((s) => globalThis.__TUFF_SCENES[s].after?.(), scene);
  // Sheets slide in; let them land, and let the ASCII field settle.
  await page.waitForTimeout(900);
  const file = join(out, 'panel', `${name}-${theme}.png`);
  await page.screenshot({ path: file });
  await ctx.close();
  return file;
}

const INIT = `globalThis.__TUFF_VERSION = ${JSON.stringify(VERSION)};\nglobalThis.__TUFF_DATA = ${DATA};\n` + SCRIPTS;
if (what === 'all' || what === 'panels') {
  await mkdir(join(out, 'panel'), { recursive: true });
  const only = process.argv[3];
  const jobs = Object.entries(PANELS).filter(([name]) => !only || name.startsWith(only)).flatMap(([name, spec]) => THEMES.map((theme) => [name, spec, theme]));
  await pool(jobs, async ([name, spec, theme]) => { await panel(name, spec, theme); console.log('panel   ', name, theme); });
}

// ── Composed images (store screenshots, promo tiles, social cards, icons) ──
// [output path relative to branding/, compose.html query, width, height, scale]
const SHOTS = [1, 2, 3, 4, 5];
const COMPOSE = [
  ...THEMES.flatMap((t) => [
    ...SHOTS.map((n) => [`chrome-web-store/${t}/screenshot-${n}-1280x800.png`, `shot=${n}&theme=${t}`, 1280, 800, 1]),
    ...SHOTS.map((n) => [`chrome-web-store/${t}/screenshot-${n}-640x400.png`, `shot=${n}&theme=${t}`, 1280, 800, 0.5]),
    [`chrome-web-store/${t}/promo-small-440x280.png`, `tile=small&theme=${t}`, 440, 280, 1],
    [`chrome-web-store/${t}/promo-marquee-1400x560.png`, `tile=marquee&theme=${t}`, 1400, 560, 1],
    [`social/og-1200x630-${t}.png`, `tile=og&theme=${t}`, 1200, 630, 1],
    [`social/github-1280x640-${t}.png`, `tile=github&theme=${t}`, 1280, 640, 1],
  ]),
  ['chrome-web-store/icon-128.png', 'icon=store', 128, 128, 1],
  ['edge-add-ons/logo-300.png', 'icon=store', 300, 300, 1],
  ['logo/mark-1024.png', 'icon=mark', 1024, 1024, 1],
  ['logo/mark-512.png', 'icon=mark', 512, 512, 1],
  ['logo/mark-inverse-512.png', 'icon=mark-inverse', 512, 512, 1],
  ['logo/wordmark-dark.png', 'icon=wordmark&theme=dark', 960, 200, 1],
  ['logo/wordmark-light.png', 'icon=wordmark&theme=light', 960, 200, 1],
  ['logo/apple-touch-icon-180.png', 'icon=touch', 180, 180, 1],
  ['logo/favicon-32.png', 'icon=mark', 32, 32, 1],
  // Window-only scenes for the website, at 2x.
  ...THEMES.flatMap((t) => [1, 2, 3, 4, 5].map((n) => [`scenes/scene-${n}-${t}.png`, `scene=${n}&theme=${t}`, 1152, 640, 2])),
];

async function compose([file, query, w, h, scale]) {
  const transparent = /icon=(store|mark|touch|mark-inverse)/.test(query) || query.startsWith('scene=');
  const social = file.startsWith('social/');
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: social ? 2 : scale, colorScheme: query.includes('light') ? 'light' : 'dark' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.warn(`  [${file}] ${e.message}`));
  await page.goto(`${origin}/branding/src/compose.html?${query}&w=${w}&h=${h}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  const path = join(out, file);
  await mkdir(dirname(path), { recursive: true });
  await page.screenshot({ path, omitBackground: transparent, scale: social ? 'css' : 'device' });
  await ctx.close();
  console.log('compose ', file);
}

if (what === 'all' || what === 'compose') {
  const only = process.argv[3];
  await pool(COMPOSE.filter((c) => !only || c[0].includes(only)), compose);
}

// ── README artwork ──
// WebP at 2x in .github/assets, built around the website's panel images.
// [name, compose.html query, width, height]
const README = [
  ['hero', 'readme=hero', 1280, 740], ['models', 'readme=models', 1280, 380], ['apps', 'readme=apps', 1280, 380],
  ['expert', 'readme=expert', 630, 520], ['themes', 'readme=themes', 630, 520],
  ['add-chrome', 'button=chrome', 196, 56], ['add-edge', 'button=edge', 176, 56], ['add-firefox', 'button=firefox', 192, 56],
];
if (what === 'all' || what === 'readme') {
  const dir = join(root, '.github', 'assets');
  await mkdir(dir, { recursive: true });
  const only = process.argv[3];
  for (const theme of THEMES) {
    const ctx = await browser.newContext({ deviceScaleFactor: 2, colorScheme: theme });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.warn(`  [readme/${theme}] ${e.message}`));
    for (const [name, query, w, h] of README) {
      if (only && !name.startsWith(only)) continue;
      await page.setViewportSize({ width: w, height: h });
      await page.goto(`${origin}/branding/src/compose.html?${query}&theme=${theme}&w=${w}&h=${h}`, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(250);
      const png = (await page.screenshot({ omitBackground: true })).toString('base64');
      const data = await page.evaluate(async (b64) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
        c.getContext('2d').drawImage(img, 0, 0);
        return c.toDataURL('image/webp', 0.92).split(',')[1];
      }, png);
      await writeFile(join(dir, `${name}-${theme}.webp`), Buffer.from(data, 'base64'));
      console.log('readme  ', `${name}-${theme}`);
    }
    await ctx.close();
  }
}

// ── Copies the website uses ──
// Screenshots go to the site as WebP (encoded by the browser), the rest as-is.
if (what === 'all' || what === 'site') {
  await mkdir(site, { recursive: true });
  const webp = [
    ...THEMES.flatMap((t) => [
      ...['live', 'shop', 'rentals', 'tabs', 'docs', 'picker', 'settings', 'history', 'empty', 'onboard']
        .map((n) => [`panel/${n}-tall-${t}.png`, `panel-${n}-${t}.webp`]),
      ...[1, 2, 3, 4, 5].map((n) => [`scenes/scene-${n}-${t}.png`, `scene-${n}-${t}.webp`]),
    ]),
  ];
  const copies = [
    ...THEMES.map((t) => [`social/og-1200x630-${t}.png`, `og-${t}.png`]),
    ['logo/apple-touch-icon-180.png', 'apple-touch-icon.png'],
    ['logo/favicon-32.png', 'favicon-32.png'],
  ];
  const page = await browser.newPage();
  await page.goto(`${origin}/branding/src/compose.html?icon=none`);
  for (const [from, to] of webp) {
    const data = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
      c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/webp', 0.88).split(',')[1];
    }, `/branding/${from}`);
    await writeFile(join(site, to), Buffer.from(data, 'base64'));
  }
  // Smaller copies for srcset, so a phone never downloads the 2x file: panels at 480 wide, windows at 1280.
  const smaller = [
    ...['shop', 'rentals', 'tabs', 'docs', 'history', 'settings', 'live', 'picker', 'onboard', 'empty'].map((n) => [`panel/${n}-tall-dark.png`, `panel-${n}-dark-480.webp`, 480]),
    ...[1, 3, 4].map((n) => [`scenes/scene-${n}-dark.png`, `scene-${n}-dark-1280.webp`, 1280]),
  ];
  for (const [from, to, w] of smaller) {
    const data = await page.evaluate(async ([src, w]) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const h = Math.round(img.naturalHeight * w / img.naturalWidth);
      const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(img, 0, 0, w, h);
      return c.toDataURL('image/webp', 0.86).split(',')[1];
    }, [`/branding/${from}`, w]);
    await writeFile(join(site, to), Buffer.from(data, 'base64'));
  }
  await page.close();
  for (const [from, to] of copies) await copyFile(join(out, from), join(site, to)).catch((e) => console.warn('  copy', from, e.message));
  console.log('site     wrote', webp.length + smaller.length + copies.length, 'files');
}

await browser.close();
server.close();
