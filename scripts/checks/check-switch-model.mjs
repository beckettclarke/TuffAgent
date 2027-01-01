#!/usr/bin/env node
// Another main model picked while a run works or waits at a cap, in the real panel against stand-ins
// for OpenRouter and the plan's server: the run goes on with it, and each provider is only ever asked
// for its own models. Nothing reaches either real one.
//
//   node scripts/checks/check-switch-model.mjs [--part 1/3]
//
// --part 1/3 runs a third of the cases, to run the parts at the same time.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { findBrowser, launch, waitFor, extensionId } from '../bench/bench-replay.mjs';
import { isRunMetaRequest } from '../../src/agent/runmeta.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const A = 'deepseek/deepseek-v4.1-flash', B = 'qwen/qwen-test';
const model = (id) => ({ id, name: id, context_length: 200000, architecture: { input_modalities: ['text', 'image'] }, supported_parameters: ['tools'], pricing: { prompt: '0.0000001', completion: '0.0000004' }, top_provider: { max_completion_tokens: 32000 } });
const ME = { email: 'sam@example.com', status: 'active', had_plan: true, payment_failed: false, plan: { id: 'plus', name: 'Plus', price: 10 }, credits: { total: 450, used: 0, held: 0, left: 450 }, period_ends: Math.floor(Date.now() / 1000) + 864000, ends: false, next_plan: null,
  models: [{ id: 'fast', name: 'TuffAgent Fast', note: 'For most tasks', ctx: 900000, maxOut: 64000, efforts: ['none', 'low', 'high'] }, { id: 'smart', name: 'TuffAgent Smart', note: 'For hard problems', ctx: 260000, maxOut: 32000, efforts: ['low', 'high'] }] };

// Every model call, as { to, model, auth }. down: OpenRouter fails each one.
let asked = [], down = false;
async function chat(route, to) {
  const req = route.request(), body = req.postDataJSON();
  const answer = (rows) => route.fulfill({ status: 200, contentType: 'text/event-stream', body: rows.map((r) => `data: ${JSON.stringify(r)}\n\n`).join('') + 'data: [DONE]\n\n' });
  const fail = (status, message) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: { code: status, message } }) });
  if (isRunMetaRequest(body)) return answer([{ id: 'm', choices: [{ delta: { content: '{"name":"Test","site":""}' }, finish_reason: 'stop' }] }]);
  asked.push({ to, model: body.model, auth: req.headers().authorization });
  if (!(to === 'plan' ? ['fast', 'smart'] : [A, B]).includes(body.model)) return fail(400, `${body.model} is not a valid model ID`);
  if (down && to === 'openrouter') return fail(503, 'Overloaded');
  const usage = { prompt_tokens: 900, completion_tokens: 5, total_tokens: 905, ...(to === 'plan' ? { credits: 3 } : { cost: 0.02 }) };
  // The run's first reply works, and costs more than the cap; the one after it is the answer.
  const delta = asked.length === 1 ? { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'list_tabs', arguments: '{}' } }] } : { content: 'All done.' };
  return answer([{ id: 'g', provider: 'Host', choices: [{ delta }] }, { id: 'g', choices: [{ delta: {}, finish_reason: asked.length === 1 ? 'tool_calls' : 'stop' }], usage }]);
}

const [part, parts] = (process.argv[2] === '--part' ? process.argv[3] || '' : '1/1').split('/').map(Number);
if (!(part >= 1 && part <= parts)) { console.error('--part takes i/n, like 1/3'); process.exit(2); }
let n = 0, failed = 0;
const ok = (what, pass, detail = '') => { n++; if (!pass) failed++; console.log(`${pass ? 'ok  ' : 'FAIL'} ${what}${pass || !detail ? '' : `\n     ${detail}`}`); };
const b = await launch(findBrowser(), ROOT);
try {
  const br = await chromium.connectOverCDP(`http://127.0.0.1:${b.port}`), ctx = br.contexts()[0], id = extensionId(ROOT);
  await waitFor(async () => ctx.serviceWorkers().some((w) => w.url().includes(id)), { what: 'the extension to load', timeout: 20000 });
  const json = (r, data) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
  await ctx.route('https://useast.cloud.gettuff.app/**', (r) => {
    const u = r.request().url();
    // The plans too: on a slow machine the sign-up screen gets to ask for them before the first case is set up.
    return u.endsWith('/chat/completions') ? chat(r, 'plan') : json(r, u.endsWith('/plans') ? { plans: [{ id: 'plus', name: 'Plus', price: 10, credits: 450 }] } : ME);
  });
  await ctx.route('https://openrouter.ai/**', (r) => {
    const u = r.request().url();
    if (u.endsWith('/chat/completions')) return chat(r, 'openrouter');
    return json(r, { data: u.endsWith('/endpoints') ? { endpoints: [] } : u.endsWith('/models') ? [model(A), model(B)] : {} });
  });
  const page = await ctx.newPage(), errs = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errs.push(e.message));
  await page.setViewportSize({ width: 400, height: 720 });

  const setup = async (backend, name) => {
    // Off the panel first: one still saving its last run would write over what is cleared here.
    await page.goto(`chrome-extension://${id}/manifest.json`);
    await page.evaluate(async ([settings, account]) => { await chrome.storage.local.clear(); await chrome.storage.local.set({ settings, account }); }, [
      { v: 5, backend, model: name, keys: { openrouter: 'sk-or-test' }, consult: { enabled: false }, fallback: '', capRunCost: 0.01, capRunCredits: 2, syncSettings: false, memSuggest: false, reasoning: 'low', confirm: 'off', unlimited: true },
      { token: 'ta_test', me: ME }]);
    await page.goto(`chrome-extension://${id}/src/panel/sidepanel.html`);
    await page.waitForFunction(() => document.querySelector('#modelName').textContent !== 'Model' && document.querySelector('#plan').hidden && document.querySelector('#onboard').hidden);
    asked = []; down = false;
  };
  const start = async () => { await page.fill('#input', 'Do the thing'); await page.keyboard.press('Enter'); };
  const capped = () => page.waitForSelector('#dockCard button:has-text("Continue")');
  const go = () => page.click('#dockCard button:has-text("Continue")');
  const ended = () => page.waitForFunction(() => !document.body.classList.contains('running'), null, { timeout: 6000 });
  const pick = async (provider, name) => {
    await page.evaluate(() => document.querySelector('#setModelBtn').click());
    await page.evaluate((p) => [...document.querySelectorAll('#pickBackends .chip')].find((c) => c.textContent.trim() === p).click(), provider);
    await page.waitForFunction((m) => [...document.querySelectorAll('#pickList .pick')].some((x) => x.textContent.includes(m)), name);
    await page.evaluate((m) => [...document.querySelectorAll('#pickList .pick')].find((x) => x.textContent.includes(m)).click(), name);
  };
  const calls = () => asked.map((a) => `${a.to}:${a.model}`).join(' ');
  const thread = () => page.locator('#thread').innerText();
  const done = async () => /All done/.test(await thread()) && !(await page.locator('.err-card').count());

  const cases = [
    async () => {
      await setup('openrouter', A);
      await start(); await capped(); await go(); await ended();
      ok('no change: the run goes on with its model', calls() === `openrouter:${A} openrouter:${A}` && await done(), calls());
    },
    async () => {
      await setup('openrouter', A);
      await start(); await capped(); await pick('TuffAgent', 'TuffAgent Fast'); await go(); await ended();
      ok('OpenRouter to the plan, at a cap: the plan is asked for its model', calls() === `openrouter:${A} plan:fast` && await done(), `${calls()}\n${await thread()}`);
      ok('each with its own key', asked[0]?.auth === 'Bearer sk-or-test' && asked[1]?.auth === 'Bearer ta_test', asked.map((a) => a.auth).join());
      ok('the chat says so', /Switched to TuffAgent Fast on TuffAgent/.test(await thread()), await thread());
    },
    async () => {
      await setup('tuffagent', 'fast');
      await start(); await capped(); await pick('OpenRouter', 'qwen-test'); await go(); await ended();
      ok('the plan to OpenRouter', calls() === `plan:fast openrouter:${B}` && await done(), `${calls()}\n${await thread()}`);
    },
    async () => {
      await setup('openrouter', A);
      await start(); await capped(); await pick('OpenRouter', 'qwen-test'); await go(); await ended();
      ok('another model on the same provider', calls() === `openrouter:${A} openrouter:${B}` && await done(), `${calls()}\n${await thread()}`);
    },
    async () => {
      await setup('openrouter', A);
      await start(); await capped(); down = true; await go();
      await waitFor(async () => asked.length >= 2, { what: 'a failed call', timeout: 5000 });
      await pick('TuffAgent', 'TuffAgent Fast'); await ended();
      ok('picked between retries: the next try is the new model’s', asked.at(-1).to === 'plan' && asked.at(-1).model === 'fast' && asked.slice(0, -1).every((a) => a.to === 'openrouter' && a.model === A) && await done(), `${calls()}\n${await thread()}`);
    },
  ];
  for (const [i, run] of cases.entries()) {
    if (i % parts !== part - 1) continue;
    try { await run(); } catch (e) { ok(`case ${i + 1}`, false, `${e.message}\n${calls()}\n${await thread()}`); }
  }
  ok('no errors in the panel', !errs.length, errs.join('\n'));
} catch (e) { failed++; console.error(`FAIL ${e.message}\n     asked: ${asked.map((a) => `${a.to}:${a.model}`).join(' ')}`); } finally { b.close(); }
console.log(failed ? `${failed} failed` : `${n} checks passed`);
process.exit(failed ? 1 : 0);
