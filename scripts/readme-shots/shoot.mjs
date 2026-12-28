#!/usr/bin/env node
// Screenshots of the real side panel for the README (.github/assets/*.png).
//
//   node scripts/readme-shots/shoot.mjs [--out dir] [--only name,name] [--headed]
//   node scripts/readme-shots/compose.mjs
//
// Drives this checkout's panel in Chrome for Testing: a scripted mock model (no
// key, nothing billed) runs real tools on stand-in pages (sites.mjs), and chats,
// history and settings are seeded into storage. Writes <name>-dark.png and
// <name>-light.png at 2x for each panel shot, then compose.mjs lays them out
// into the banner, the previews strip and the social cards.
// Needs network for OpenRouter's public model list (the picker and prices).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findBrowser, connectCdp, startMockModel, extensionId, targets, waitFor } from '../bench/bench-replay.mjs';
import { startSites } from './sites.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = path.resolve(arg('out', path.join(os.tmpdir(), 'tuffagent-readme-shots')));
const ONLY = arg('only', '') ? new Set(arg('only').split(',')) : null;
const HEADED = process.argv.includes('--headed');
const W = 400, H = 780;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });

const MODEL = 'anthropic/claude-sonnet-5.5';

async function launch(bin, ext, rules) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuffagent-shots-'));
  const proc = spawn(bin, [
    ...(HEADED ? [] : ['--headless=new']),
    `--user-data-dir=${dir}`, `--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
    '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--window-size=1400,1000',
    `--host-resolver-rules=${rules}`, '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,HttpsFirstModeV2',
    '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  const port = await new Promise((resolve, reject) => {
    const onData = (b) => { const m = String(b).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//); if (m) resolve(+m[1]); };
    proc.stderr.on('data', onData); proc.stdout.on('data', onData);
    proc.on('exit', (c) => reject(new Error(`Browser exited (${c})`)));
  });
  return { port, close: () => { try { proc.kill('SIGKILL'); } catch {} setTimeout(() => fs.rmSync(dir, { recursive: true, force: true }), 300); } };
}

// ── Mock model ──
// One scripted conversation per run; each step returns { reasoning, content, calls }.
let script = null;
const scenario = {
  stream: { chunk: 16 },
  reply(ctx, k) {
    // The engine's own end-of-run check asks for a bare OK.
    if (/reply with only: OK/i.test(ctx.last)) return { content: 'OK' };
    const step = script?.[Math.min(k - script.offset, script.length - 1)];
    return typeof step === 'function' ? step(ctx) : step || { content: 'Done.' };
  },
};
const call = (name, args) => ({ name, args });

async function main() {
  const bin = findBrowser();
  if (!bin) throw new Error('No Chrome for Testing found (npx playwright install chromium).');
  const sites = await startSites();
  const rules = sites.hosts.map((h) => `MAP ${h} 127.0.0.1:${sites.port}`).join(', ');
  const mock = await startMockModel(scenario, { think: 1100, pace: 14 });
  const browser = await launch(bin, ROOT, rules);
  const open = [];
  try {
    const { port } = browser;
    const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const root = await connectCdp(version.webSocketDebuggerUrl); open.push(root);
    const extId = extensionId(ROOT);
    await waitFor(async () => (await root.send('Target.getTargets')).targetInfos.some((t) => t.url.includes(extId)), { what: 'the extension' });

    // A page tab for the agent, then the panel in a window of its own.
    const pageT = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent('http://www.bestbuy.com/')}`, { method: 'PUT' })).json();
    const { targetId } = await root.send('Target.createTarget', { url: `chrome-extension://${extId}/src/panel/sidepanel.html`, newWindow: true, width: W, height: H + 80 });
    const panelT = await waitFor(async () => (await targets(port)).find((t) => t.id === targetId && t.webSocketDebuggerUrl), { what: 'the panel' });
    const panel = await connectCdp(panelT.webSocketDebuggerUrl); open.push(panel);
    await panel.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: false });
    await waitFor(() => panel.evaluate('return !!document.querySelector("#input") && !!chrome?.storage;'), { what: 'the panel to load' });

    const ev = (js, o) => panel.evaluate(js, o);
    const stage = (t) => console.log(`· ${t}`);
    const shot = async (name, { theme } = {}) => {
      for (const t of theme ? [theme] : ['dark', 'light']) {
        await ev(`document.documentElement.dataset.theme = ${JSON.stringify(t)}; return true;`);
        await sleep(250);
        const { data } = await panel.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        fs.writeFileSync(path.join(OUT, `${name}-${t}.png`), Buffer.from(data, 'base64'));
        console.log('wrote', `${name}-${t}.png`);
      }
    };
    const want = (n) => !ONLY || ONLY.has(n);

    // Routes the panel's OpenRouter chat requests to the mock; the model list stays real.
    const HOOK = `(() => {
      if (window.__shotHook) return true;
      window.__shotHook = true;
      const real = window.fetch;
      window.fetch = function (url, init) {
        const u = String(url?.url || url);
        if (u.startsWith('https://openrouter.ai/api/v1/chat/completions')) return real.call(this, ${JSON.stringify(mock.base)} + '/chat/completions', init);
        return real.apply(this, arguments);
      };
      return true;
    })()`;
    const settings = (extra = {}) => ({
      backend: 'openrouter', model: MODEL, keys: { openrouter: 'sk-or-v1-readme-shots' }, bases: {}, prices: {},
      consult: { enabled: true, backend: 'openrouter', model: 'anthropic/claude-opus-5.5', effort: 'medium', strict: false, maxCalls: 3 },
      reasoning: 'auto', fast: true, capPrice: false, overlay: true, trusted: true, confirm: 'off', mode: 'full',
      unlimited: false, maxSteps: 100, instructions: '', memSuggest: false, theme: 'dark', v: 4, ...extra,
    });
    // Storage replaced and the panel reloaded, keeping the model list it already fetched.
    const reset = async (store) => {
      await ev(`const { modelCache } = await chrome.storage.local.get('modelCache');
        await chrome.storage.local.clear();
        await chrome.storage.local.set({ ...(modelCache ? { modelCache } : {}), ...${JSON.stringify(store)} });
        return true;`);
      await ev(`window.__stale = true; return true;`);
      await panel.send('Page.reload', {});
      await waitFor(() => ev('return !window.__stale && document.readyState === "complete" && !!document.querySelector("#sendBtn");'), { what: 'the panel to reload' });
      await ev(`return ${HOOK};`);
      await sleep(600);
    };

    // ── 1. Onboarding: nothing stored yet ──
    if (want('onboard')) {
      await reset({});
      await shot('onboard');
    }

    // Prime the model catalog once.
    await reset({ settings: settings() });
    await waitFor(() => ev(`return !!(await chrome.storage.local.get('modelCache')).modelCache;`), { what: 'the model list', timeout: 30000 });
    await reset({ settings: settings() });

    // The page tab the agent works in (Full access: the panel's window has none).
    const useTab = () => ev(`
      const tabs = await chrome.tabs.query({});
      const t = tabs.find((x) => /^https?:\\/\\/www\\./.test(x.url || ''));
      const m = await import(chrome.runtime.getURL('src/tools/tools.js'));
      m.agent.tabId = t.id; m.agent.windowId = t.windowId;
      return t.id;`);
    const send = async (text) => {
      await useTab();
      await ev(`const i = document.querySelector('#input'); i.value = ${JSON.stringify(text)};
        i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#sendBtn').click(); return true;`);
      await waitFor(() => ev('return document.body.classList.contains("running");'), { what: 'the run to start', gap: 20 });
    };
    const ended = (timeout = 90000) => waitFor(() => ev('return !document.body.classList.contains("running");'), { what: 'the run to end', timeout, gap: 100 });
    const runWith = (steps) => { script = steps; script.offset = mock.state.round; };

    // ── 2. A finished task ──
    const MONITOR = 'Find the best-reviewed 27" 4K monitor under $350, add it to my Best Buy cart and bookmark the review.';
    const REVIEW = 'http://www.rtings.com/monitor/reviews/best/by-size/27-inch';
    if (want('done') || want('history')) {
      // Lifetime totals a few weeks in, so the new-session screen shows them.
      const h = 3600e3;
      await reset({ settings: settings(), stats: { runs: 186, steps: 3412, tokens: 21.6e6, cost: 14.82, ms: 7.4 * h, longestMs: 0.6 * h, ccalls: 41, ctokens: 0.9e6, ccost: 2.37, cms: 0.2 * h,
        input: 20.1e6, cached: 13.9e6, output: 1.5e6, reasoning: 0.6e6, since: Date.now() - 38 * 864e5 } });
      runWith([
        { reasoning: 'Start with a review site that ranks 27-inch 4K monitors, then check the price at Best Buy.'.repeat(2),
          calls: [call('navigate', { url: REVIEW })] },
        { calls: [call('get_text', { query: 'under $350' })] },
        { calls: [call('tab_open', { url: 'http://www.bestbuy.com/' })] },
        (ctx) => ({ calls: [call('type', { ref: ctx.ref('Search', 'textbox'), text: 'Dell S2725QS' })] }),
        (ctx) => ({ calls: [call('click', { ref: ctx.ref('Search', 'button') })] }),
        { calls: [call('click', { target: 'Add to Cart', nth: 1 })] },
        { calls: [call('bookmarks', { action: 'create', title: 'RTINGS — Best 27-inch 4K monitors', url: REVIEW })] },
        { content: 'Done. **Dell S2725QS** ($279.99) is in your cart.\n\n- RTINGS rates it the best 27" 4K monitor under $350: sharp text, 120Hz, good factory calibration.\n- The review is bookmarked as **RTINGS — Best 27-inch 4K monitors**.' },
      ]);
      await send(MONITOR);
      await ended();
      await sleep(1200);
      if (process.env.SHOT_DEBUG) fs.writeFileSync(path.join(OUT, 'done-chat.json'), JSON.stringify(await ev(`const a = await chrome.storage.local.get(null); return Object.entries(a).filter(([k]) => k.startsWith('chat:')).map(([, v]) => v.messages);`), null, 1));
      stage('done: shot'); if (want('done')) await shot('done');
    }

    // ── 3. History: the chat above plus older ones ──
    if (want('history')) {
      stage('history');
      const day = 864e5, now = Date.now();
      const older = [
        ['Group my tabs by topic with short, clear names', 'anthropic/claude-haiku-5.5', 4, 2 * 3600e3, 0.004, 9e3],
        ['Write the Q3 recap in this Google Doc from the notes tab', MODEL, 37, day + 3600e3, 0.41, 184e3],
        ['Make a 1080×1080 launch post in Canva with our logo', 'openai/gpt-5.6-luna', 52, 2 * day, 0.29, 311e3],
        ['Compare the three apartment listings I have open and email me a table', 'google/gemini-3.8-flash', 14, 3 * day, 0.021, 58e3],
        ['Open the top 3 stories on Hacker News and tell me what each is about', 'moonshotai/kimi-k3', 6, 4 * day, 0.008, 21e3],
        ['Fill in the conference registration form with my work details', MODEL, 11, 9 * day, 0.07, 47e3],
      ];
      await ev(`
        const { chats = [] } = await chrome.storage.local.get('chats');
        const add = ${JSON.stringify(older)}.map(([title, model, steps, ago, cost, ms], i) => ({ id: 'seed' + i, title, model, steps, created: ${now} - ago - ms, updated: ${now} - ago, cost, ms }));
        await chrome.storage.local.set({ chats: [...chats, ...add] });
        return true;`);
      await ev(`document.querySelector('#historyBtn').click(); return true;`);
      await sleep(900);
      await shot('history');
      await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true;`);
      await sleep(400);
    }

    // ── 4. Model picker, over the finished chat ──
    if (want('picker')) {
      stage('picker');
      await ev(`document.querySelector('#modelBtn').click(); return true;`);
      await sleep(900);
      await shot('picker');
      await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true;`);
      await sleep(400);
    }

    // ── 5. Settings ──
    if (want('settings')) {
      stage('settings');
      await ev(`document.querySelector('#settingsBtn').click(); return true;`);
      await sleep(900);
      await shot('settings');
      await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true;`);
      await sleep(400);
    }

    // ── 6. New session, with lifetime totals from the runs above ──
    if (want('empty')) {
      stage('empty');
      await ev(`document.querySelector('#newBtn').click(); return true;`);
      await sleep(1500);
      await shot('empty');
    }
    // ── 7. Live run, last: it leaves a page loading for good ──
    if (want('live')) {
      stage('live: reset');
      await reset({ settings: settings() });
      stage('live: seeding history');
      await ev(`
        for (const u of ['http://www.google.com/travel/flights/search?q=Flights+to+LIS+from+YYZ', 'http://www.google.com/travel/flights/search?q=Toronto+to+Lisbon+Friday',
          'http://www.kayak.com/flights/YYZ-LIS', 'http://www.tap.pt/en/flights/lisbon', 'http://www.skyscanner.ca/routes/yyz/lis', 'http://www.google.com/travel/flights?q=Lisbon',
          'http://www.expedia.ca/Flights-Search?trip=oneway&leg1=from:YYZ,to:LIS']) await chrome.history.addUrl({ url: u });
        await chrome.bookmarks.create({ title: 'Lisbon trip ideas', url: 'http://www.google.com/travel/flights?q=Lisbon' });
        await chrome.bookmarks.create({ title: 'TAP Air Portugal — Lisbon', url: 'http://www.tap.pt/en/flights/lisbon' });
        return true;`);
      runWith([
        { reasoning: 'They looked at Lisbon flights last week. History and bookmarks should have the search they ran, so check both before opening anything.'.repeat(2),
          calls: [call('history_search', { query: 'Lisbon', days: 10 }), call('bookmarks', { action: 'search', query: 'Lisbon' })] },
        { reasoning: 'The Google Flights search from Toronto is the one to reopen, then sort by price and look at Fridays.'.repeat(2),
          calls: [call('navigate', { url: 'http://www.google.com/travel/flights/search?q=Toronto+to+Lisbon+Friday' })] },
      ]);
      stage('live: sending');
      await send('Reopen the Lisbon flights I looked at last week and find the cheapest Friday departure.');
      stage('live: running');
      await waitFor(() => ev(`return [...document.querySelectorAll('.step')].some((s) => /google/i.test(s.textContent));`), { what: 'the live step', timeout: 30000 });
      await sleep(2600);
      await shot('live');
    }

    if (mock.state.error) console.warn('mock model:', mock.state.error);
  } finally {
    for (const c of open) c.close();
    browser.close();
    mock.server.close();
    sites.server.closeAllConnections();
    sites.server.close();
  }
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
