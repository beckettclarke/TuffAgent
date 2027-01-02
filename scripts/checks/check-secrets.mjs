#!/usr/bin/env node
// Secrets the model never sees, in a real browser with the real panel and a scripted stand-in model
// (content/secrets.js, agent/secrets.js, sidepanel.js secretCard). Headless Chrome for Testing, about 30 s.
//
//   node scripts/checks/check-secrets.mjs [--part move|ask|full] [--ext /build] [--shots /dir]
//
// 1. A client secret one site shows goes into another site's form: approved first, exact when it lands, and in
//    nothing the model is sent, no picture, no saved chat. Also a long key shown cut short, and a password field's.
// 2. A no leaves the form empty.
// 3. (--part ask, and full for Full Access) ask_secret: typed by the user into the card, used in a form, hidden when the page shows it later; Skip; the
//    record after a reload; the same with Full Access.
// --shots writes pictures of the card and what the model was shown.
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findBrowser, launch, waitFor, extensionId, connectCdp, startStatic, startMockModel, openPanelWindow } from '../bench/bench-replay.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const opt = (k) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : null; };
const ext = path.resolve(opt('ext') || ROOT), shots = opt('shots'), part = opt('part') || 'all';
if (!['all', 'move', 'ask', 'full'].includes(part)) { console.error('--part takes move, ask or full'); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${!ok && detail ? `\n     ${detail}` : ''}`); };

const V = { id: '5b1e0c77a9d34f2e8c6041bb9f3ad218', secret: '9f2c41d07be84a6fb3d5e1c8a7724b90', long: `sk-proj-${'Ab3_x9Qz7'.repeat(17)}`, db: 'Tr0ub4dor&3x!' };
const GIVEN = 'correct-Horse 7 battery', WORD = 'sunshine';
let steps = [], got = [];
const scenario = { reply: (ctx) => { got.push(ctx.last); const f = steps.shift(); return f ? f(ctx) : { content: 'All done.' }; } };
const call = (name, args = {}) => (ctx) => ({ calls: [{ name, args: typeof args === 'function' ? args(ctx) : args }] });

const b = await launch(findBrowser(opt('chrome')), ext);
const files = await startStatic(ROOT);
const mock = await startMockModel(scenario, { keep: true });
const open = [];
try {
  const extId = extensionId(ext);
  await waitFor(async () => (await (await fetch(`http://127.0.0.1:${b.port}/json/list`)).json()).some((t) => t.url.includes(extId)), { what: 'the extension to load', timeout: 60000 });
  // Two sites on one server.
  const app = `${files.base}/test/fixtures/secrets.html`, server = `${files.base.replace('127.0.0.1', 'localhost')}/test/fixtures/secrets.html?server`;
  const t = await (await fetch(`http://127.0.0.1:${b.port}/json/new?${encodeURIComponent(app)}`, { method: 'PUT' })).json();
  const pg = await connectCdp(t.webSocketDebuggerUrl); open.push(pg);
  const page = (e) => pg.evaluate(e);
  const { root, panel } = await openPanelWindow(b.port, extId, { width: 400, height: 760 }); open.push(root, panel);
  const errors = [];
  panel.on('Runtime.exceptionThrown', (e) => errors.push(e.exceptionDetails?.exception?.description || e.exceptionDetails?.text));
  await panel.send('Runtime.enable');
  const loaded = () => waitFor(() => panel.evaluate('return document.readyState === "complete" && !!document.querySelector("#sendBtn") && document.querySelector("#onboard").hidden;'), { what: 'the panel to reload' });
  const setup = async (extra = {}) => {
    const settings = { backend: 'custom', model: 'replay-model', keys: { custom: 'replay' }, bases: { custom: mock.base }, prices: {}, consult: { enabled: false }, reasoning: 'auto', fast: true, capPrice: false, overlay: false,
      trusted: true, confirm: 'risky', mode: 'tab', unlimited: true, maxSteps: 100, instructions: '', memSuggest: false, syncSettings: false, v: 4, ...extra };
    await panel.evaluate(`const m = await import(chrome.runtime.getURL('src/tools/tools.js')); await m.detachAll(); return true;`).catch(() => {});
    await panel.evaluate(`await chrome.storage.sync.clear(); await chrome.storage.local.clear(); await chrome.storage.session.clear(); await chrome.storage.local.set({ settings: ${JSON.stringify(settings)} }); location.reload(); return true;`).catch(() => {});
    await sleep(300);
    await loaded();
    await panel.evaluate(`const t = (await chrome.tabs.query({})).find((x) => (x.url || '').includes('/test/fixtures/secrets')); const m = await import(chrome.runtime.getURL('src/tools/tools.js')); await m.setLockedTab(t.id); return t.id;`);
  };
  const go = async (url) => {
    await pg.send('Page.navigate', { url });
    await waitFor(() => page(`return location.href === ${JSON.stringify(url)} && document.readyState === "complete" && !!window.saved;`), { what: 'the page' });
    await page(`window.fill(${JSON.stringify(V)}); return true;`);
  };
  const running = () => panel.evaluate('return document.body.classList.contains("running");');
  const send = async (text) => {
    got = []; mock.state.requests.length = 0;
    await panel.evaluate(`const i = document.querySelector('#input'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#sendBtn').click(); return true;`);
    await waitFor(running, { what: 'the run to start', timeout: 30000, gap: 30 });
  };
  const ended = () => waitFor(async () => !(await running()), { what: `the run to end (last result: ${got.at(-1)?.slice(0, 300)})`, timeout: 40000, gap: 50 });
  const dock = (sel) => waitFor(() => panel.evaluate(`const c = document.querySelector('#dockCard ${sel}'); return c ? c.innerText : null;`), { what: `the card ${sel}`, timeout: 8000, gap: 50 }).catch((e) => { throw new Error(`${e.message}. Results so far:\n${got.map((g) => String(g).slice(0, 400)).join('\n---\n')}`); });
  const press = (sel) => panel.evaluate(`document.querySelector('#dockCard').querySelector(${JSON.stringify(sel)}).click(); return true;`);
  const sent = () => mock.state.requests.map((r) => r.raw || '').join('\n');
  const stored = () => panel.evaluate('return JSON.stringify(await chrome.storage.local.get(null));');
  const shown = () => panel.evaluate('return document.querySelector("#thread").textContent;');
  // A value, and any run of 12 characters of it.
  const leaks = (text, v) => { if (v.length <= 12) return text.includes(v); for (let i = 0; i + 12 <= v.length; i++) if (text.includes(v.slice(i, i + 12))) return text.slice(Math.max(0, text.indexOf(v.slice(i, i + 12)) - 120), text.indexOf(v.slice(i, i + 12)) + 40); return false; };
  const clean = async (what, ...values) => {
    for (const [where, text] of [['the requests', sent()], ['the saved chat', await stored()], ['the panel', await shown()]]) {
      const bad = values.map((v) => leaks(text, v)).find(Boolean);
      check(!bad, `${what}: not in ${where}`, String(bad));
    }
  };
  const save = async (name, data) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, name), Buffer.from(data, 'base64')); } };
  // The pictures a run sent the model, newest last.
  const pictures = () => [...sent().matchAll(/data:image\/jpeg;base64,([A-Za-z0-9+/=]+)/g)].map((m) => m[1]);
  // How much of a part of the page is the cover's grey, in a picture of it.
  const grey = async (pic, rect, vw) => panel.evaluate(`const bmp = await createImageBitmap(await (await fetch('data:image/jpeg;base64,${pic}')).blob()); const k = bmp.width / ${vw};
    const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d'); c.drawImage(bmp, 0, 0);
    const d = c.getImageData(${rect.x} * k + 2, ${rect.y} * k + 3, ${rect.w} * k - 4, ${rect.h} * k - 6).data; let n = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 154) < 14 && Math.abs(d[i + 1] - 154) < 14 && Math.abs(d[i + 2] - 154) < 14) n++;
    return n / (d.length / 4);`);
  const textBox = (sel) => page(`const r = document.createRange(); r.selectNodeContents([...document.querySelectorAll(${JSON.stringify(sel)})].at(-1)); const q = r.getBoundingClientRect(); return { x: q.x, y: q.y, w: q.width, h: q.height, vw: innerWidth };`);

  if (part === 'all' || part === 'move') {
  // ── 1. From one site to another ──
  await setup();
  await go(app);
  let inField = null, scriptSaid = '';
  steps = [
    call('click', { target: 'View client secret' }),
    call('get_text'),
    call('screenshot'),
    call('clipboard', { action: 'copy', target: 'Database password' }),
    call('run_js', { code: 'return [...document.querySelectorAll("dd")].map((d) => d.textContent)' }),
    call('navigate', { url: server }),
    call('type', { target: 'Key', text: 'SPOTIFY_CLIENT_SECRET' }),
    call('type', { target: 'Value', text: '{{secret:client_secret}}' }),
    async (ctx) => { inField = await page('return document.querySelector("[name=value]").value;'); return call('run_js', { code: 'return document.querySelector("[name=value]").value' })(ctx); },
    (ctx) => { scriptSaid = ctx.last; return call('click', { target: 'Save variable' })(ctx); },
    call('read_page'),
    call('screenshot'),
    call('type', { target: 'Value', text: '{{secret:api_key}}' }),
    call('type', { target: 'Admin password', text: '{{secret:database_password}}', submit: true }),
  ];
  await send('Get the client secret of my app and put it into the server');
  const asked = [];
  for (let i = 0; i < 3; i++) { asked.push(await dock('.dk-question')); await press('.ap-ok'); await waitFor(() => panel.evaluate('return !document.querySelector("#dockCard .dk-question");'), { what: 'the card to go' }); }
  await ended();
  const said = got.join('\n');
  check(said.includes('{{secret:client_secret}}') && said.includes('{{secret:api_key}}') && said.includes('{{secret:database_password}}'), 'the model gets a placeholder for each', said.slice(0, 1500));
  check(said.includes(V.id), 'and still reads the client ID');
  check((said.match(/Hidden from you:/g) || []).length === 1, 'what a placeholder is, is said once');
  check(/Put the client secret from 127\.0\.0\.1 into localhost/.test(asked[0]), 'the user is asked before it goes to another site', asked[0]);
  check(inField === V.secret, 'the field holds the real value', String(inField));
  check(/run_js is off here/.test(scriptSaid), 'no script runs while a field holds it', scriptSaid.slice(0, 200));
  const done = await page('return window.saved;');
  check(done[0]?.value === V.secret && done[1]?.value === V.long && done[1]?.admin === V.db, 'all three arrive whole', JSON.stringify(done));
  await clean('moved between sites', V.secret, V.long, V.db);
  const pics = pictures();
  check(pics.length > 0, 'the model got a picture', String(pics.length));
  for (const [i, p] of [...new Set(pics)].entries()) await save(`model-${i + 1}.jpg`, p);
  const box = await page(`const d = document.querySelector('#saved dd'); const r = document.createRange(); r.selectNodeContents(d); const q = r.getBoundingClientRect(); return { x: q.x, y: q.y, w: q.width, h: q.height, vw: innerWidth };`);
  const cover = await grey(pics.at(-1), box, box.vw);
  check(cover > 0.9, 'the saved value is a grey bar in it', `${Math.round(cover * 100)}% grey`);
  check(!(await page('return CSS.highlights.has("tuff-secret");')), 'and is shown again after');

  // ── 2. No ──
  await go(app);
  steps = [call('click', { target: 'View client secret' }), call('navigate', { url: server }), call('type', { target: 'Value', text: '{{secret:client_secret}}' })];
  await send('Put it into the server again');
  await dock('.dk-question'); await press('.ap-acts .ghost');
  await ended();
  check(/denied putting the client secret into localhost/.test(got.at(-1)) && await page('return document.querySelector("[name=value]").value === "";'), 'a no leaves the field empty', got.at(-1)?.slice(0, 200));
  }

  // ── 3. From the user ──
  for (const confirm of ['risky', 'off'].filter((c) => part === 'all' || part === (c === 'off' ? 'full' : 'ask'))) {
    // One with trusted input, the other with the page runtime's own typing.
    await setup({ confirm, trusted: confirm === 'risky' });
    await go(server);
    const mode = confirm === 'off' ? 'Full Access' : 'Ask first';
    steps = [
      call('ask_secret', { reason: 'To sign in to the server and set its key.', secrets: ['Admin password', 'Old password'] }),
      call('batch', { actions: [{ tool: 'type', target: 'Value', text: '{{secret:admin_password}}' }, { tool: 'type', target: 'Key', text: '{{secret:old_password}}' }] }),
      call('read_page'),
      call('screenshot'),
      call('click', { target: 'Save variable' }),
      call('get_text'),
      call('screenshot'),
      call('ask_secret', { reason: 'One more.', secrets: ['API key'] }),
    ];
    await send('Sign in to the server');
    const card = await dock('.dk-secret');
    check(/^localhost/.test(card) && /AI can’t see/.test(card) && /Admin password/.test(card) && /Old password/.test(card), `${mode}: the card says what and where, and that it stays private`, card);
    check(await panel.evaluate('return !!document.querySelector("#askStop").offsetWidth;'), `${mode}: Stop is in the status row`);
    if (confirm === 'risky') await save('card-empty.png', (await sleep(350), await panel.send('Page.captureScreenshot', { format: 'png' })).data);
    // Typed by a person: real keys.
    await panel.send('Input.insertText', { text: GIVEN });
    await panel.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await panel.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await panel.send('Input.insertText', { text: WORD });
    if (confirm === 'risky') await save('card-filled.png', (await sleep(200), await panel.send('Page.captureScreenshot', { format: 'png' })).data);
    await panel.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await panel.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await waitFor(() => page('return window.saved.length === 1;'), { what: 'the form to be saved', timeout: 30000 });
    await waitFor(() => panel.evaluate('return /API key/.test(document.querySelector("#dockCard")?.textContent || "");'), { what: 'the second card', timeout: 20000 });
    await press('.sec-skip');
    await ended();
    const form = await page('return window.saved[0];');
    check(form.value === GIVEN && form.key === WORD, `${mode}: both arrive as typed`, JSON.stringify(form));
    check(/value=•••/.test(got[3] || '') || /value=•••/.test(got[2] || ''), `${mode}: a field with an ordinary word in it reads as dots`, got[3]?.slice(0, 600));
    check(/gave nothing/.test(got.at(-1)), `${mode}: Skip tells the model`, got.at(-1)?.slice(0, 200));
    await clean(`${mode}, given by the user`, GIVEN);
    const b2 = await textBox('#saved dd'), g2 = await grey(pictures().at(-1), b2, b2.vw);
    check(g2 > 0.9, `${mode}: shown by the page later, it is a grey bar in the picture`, `${Math.round(g2 * 100)}% grey`);
    if (confirm === 'risky') {
      for (const [i, p] of [...new Set(pictures())].entries()) await save(`given-${i + 1}.jpg`, p);
      await save('record.png', (await sleep(300), await panel.send('Page.captureScreenshot', { format: 'png' })).data);
      // Another run, with the panel opened again in between: still covered.
      await panel.evaluate('location.reload(); return true;').catch(() => {});
      await sleep(300); await loaded();
      await panel.evaluate(`const t = (await chrome.tabs.query({})).find((x) => (x.url || '').includes('/test/fixtures/secrets')); const m = await import(chrome.runtime.getURL('src/tools/tools.js')); await m.setLockedTab(t.id); return t.id;`);
      steps = [call('get_text')];
      await send('What does the page say?');
      await ended();
      check(got.join('\n').includes('{{secret:admin_password}}') && !leaks(sent(), GIVEN), 'a later run, after the panel was closed, doesn’t see it either', got.join('\n').slice(0, 600));
    }
  }
  check(!errors.length, 'no errors in the panel', errors.join('\n'));
} finally {
  for (const c of open) { try { c.close(); } catch {} }
  b.close(); files.server.close(); mock.server.close();
}
console.log(failed ? `\n${failed} FAILED` : '\nPASS');
process.exit(failed ? 1 : 0);
