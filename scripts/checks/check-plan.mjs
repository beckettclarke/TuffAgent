#!/usr/bin/env node
// TuffAgent's plan from start to finish in the real panel, against a stand-in for its server:
// choose a plan, sign in, pay, set permissions, run a task, run out, upgrade, cancel, sign out.
// Nothing reaches the real server or the payment provider.
//
//   node scripts/checks/check-plan.mjs [--shots dir] [--width 400]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { findBrowser, launch, waitFor, extensionId } from '../bench/bench-replay.mjs';
import { isRunMetaRequest } from '../../src/agent/runmeta.js';

const arg = (k, d = '') => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = arg('shots'), WIDTH = +arg('width', 400);
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const PLANS = [{ id: 'starter', name: 'Starter', price: 5, credits: 200 }, { id: 'plus', name: 'Plus', price: 10, credits: 450 }, { id: 'pro', name: 'Pro', price: 20, credits: 1000 }];
const ENDS = Math.floor(Date.now() / 1000) + 30 * 86400;
const MODELS = [{ id: 'fast', name: 'TuffAgent Fast', note: 'For most tasks', ctx: 900000, maxOut: 64000, efforts: ['none', 'low', 'high', 'max'] }, { id: 'smart', name: 'TuffAgent Smart', note: 'For hard problems', ctx: 260000, maxOut: 32000, efforts: ['low', 'high'] }];
const MAX = { id: 'max', name: 'TuffAgent Max', note: 'The most careful', ctx: 190000, maxOut: 32000, efforts: null };
const srv = { models: MODELS, down: false, used: 0, plan: '', ends: false, next: null, paid: false, empty: false, asked: [], chats: [] };
const total = () => PLANS.find((p) => p.id === srv.plan)?.credits || 0;
function me() {
  const p = PLANS.find((x) => x.id === srv.plan), left = Math.round((total() - srv.used) * 1e4) / 1e4;
  return { email: 'sam@example.com', status: p ? 'active' : 'none', had_plan: !!p, payment_failed: false, plan: p ? { id: p.id, name: p.name, price: p.price } : null,
    credits: p ? { total: p.credits, used: srv.used, held: 0, left } : null, period_ends: p ? ENDS : null, ends: srv.ends, next_plan: srv.next, models: srv.models };
}
const sse = (rows) => rows.map((r) => `data: ${JSON.stringify(r)}\n\n`).join('') + 'data: [DONE]\n\n';
async function serve(route) {
  const req = route.request(), at = new URL(req.url()).pathname.replace('/v1/agent', ''), body = req.postDataJSON?.() || {};
  const json = (status, data) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  if (srv.down) return route.abort();
  srv.asked.push(`${req.method()} ${at}`);
  if (at === '/pay') return route.fulfill({ contentType: 'text/html', body: '<title>Pay</title>' });
  if (at === '/plans') return json(200, { plans: PLANS });
  if (at === '/auth/start') return json(200, { ok: true });
  if (at === '/auth/verify') return body.code === '123456' ? json(201, { token: 'ta_test', account: me() }) : json(400, { error: { code: 'bad_code', message: 'That code is wrong or has expired.' } });
  if (req.headers().authorization !== 'Bearer ta_test') return json(401, { error: { code: 'signed_out', message: 'Sign in to continue.' } });
  if (at === '/checkout') { srv.buying = body.plan; return json(200, { url: 'https://useast.cloud.gettuff.app/v1/agent/pay#test' }); }
  if (at === '/me') { if (srv.paid && !srv.plan) srv.plan = srv.buying; return json(200, me()); }
  if (at === '/usage') return json(200, { days: [3, 14.2, 6, 0.2, 21].map((credits, i) => ({ day: `2026-12-${20 + i}`, credits })) });
  if (at === '/plan') { if (PLANS.find((p) => p.id === body.plan).price > PLANS.find((p) => p.id === srv.plan).price) { srv.plan = body.plan; srv.empty = false; } else srv.next = body.plan === srv.plan ? null : body.plan; return json(200, { account: me() }); }
  if (at === '/cancel') { srv.ends = body.cancel; return json(200, { account: me() }); }
  if (at === '/auth/logout') return json(200, { ok: true });
  if (at === '/chat/completions') {
    if (isRunMetaRequest(body)) {
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse([
        { id: 'gm', choices: [{ delta: { content: '{"name":"Plan Greeting","site":""}' } }] },
        { id: 'gm', choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 120, completion_tokens: 12, total_tokens: 132 } }]) });
    }
    srv.chats.push(body);
    if (srv.empty) return json(402, { error: { code: 'out_of_credits', message: "You're out of credits for this month.", resets_at: ENDS } });
    srv.used += 0.2;
    return route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse([
      { id: 'g1', choices: [{ delta: { content: 'Hello from the plan.' } }] },
      { id: 'g1', choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 900, completion_tokens: 5, total_tokens: 905, credits: 0.2 } }]) });
  }
  return json(404, { error: { code: 'not_found', message: at } });
}

let n = 0, report = async () => '';
const ok = (what, pass, detail = '') => { n++; if (!pass) throw new Error(`${what}${detail ? `: ${detail}` : ''}`); console.log(`ok  ${what}`); };
const b = await launch(findBrowser(), ROOT);
try {
  const br = await chromium.connectOverCDP(`http://127.0.0.1:${b.port}`), ctx = br.contexts()[0], id = extensionId(ROOT);
  await waitFor(async () => ctx.serviceWorkers().some((w) => w.url().includes(id)), { what: 'the extension to load', timeout: 20000 });
  await ctx.route('https://useast.cloud.gettuff.app/**', serve);
  await ctx.route('https://account.gettuff.app/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'Account' }));
  const url = `chrome-extension://${id}/src/panel/sidepanel.html`, page = await ctx.newPage(), errs = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errs.push(e.message));
  report = async () => `${errs.join('\n')}\nplan: ${await page.evaluate(() => `${document.querySelector('#plan').dataset.screen} ${document.querySelector('#plan').innerText}\nonboard hidden: ${document.querySelector('#onboard').hidden}`)}\nasked: ${srv.asked.slice(-6).join(', ')}`;
  await page.setViewportSize({ width: WIDTH, height: 720 });
  const text = (s) => page.locator(s).innerText();
  const fits = async (name) => {
    const over = await page.evaluate(() => [...document.querySelectorAll('#plan:not([hidden]) *, #onboard:not([hidden]) *, #account.show *')].filter((e) => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 1).length);
    ok(`${name} fits ${WIDTH}px`, !over, `${over} elements too wide`);
    const moved = await page.evaluate(() => [document.scrollingElement, document.querySelector('#app')].map((e) => `${e.scrollLeft},${e.scrollTop}`).join(' '));
    ok(`${name}: the panel itself hasn’t scrolled`, moved === '0,0 0,0', moved);
    if (!SHOTS) return;
    await page.waitForTimeout(550);
    for (const t of ['dark', 'light']) { await page.evaluate((v) => { Object.assign(document.documentElement.dataset, { theme: v, mode: v }); }, t); await page.waitForTimeout(200); await page.screenshot({ path: path.join(SHOTS, `${name}-${WIDTH}-${t}.png`) }); }
  };

  srv.down = true;
  await page.goto(url);
  await page.waitForSelector('#onboard:not([hidden])');
  ok('no server: setup with a key is offered', await page.locator('#plan').isHidden());
  srv.down = false;
  await page.reload();
  await page.waitForSelector('#plan[data-screen="plans"]');
  ok('three plans', await page.locator('#plan .plan-row').count() === 3);
  await fits('plans');
  await page.click('[data-plan="pro"]'); await page.keyboard.press('ArrowUp');
  ok('arrow keys pick a plan', /Continue with Plus/.test(await text('#plan .pl-go')));
  await page.click('.pl-own');
  await page.waitForSelector('#onboard:not([hidden])');
  await page.click('#obBack');
  await page.waitForSelector('#plan[data-screen="plans"]');
  ok('own key and back', true);

  await page.click('#plan .pl-go');
  await page.fill('#planEmail', 'sam@example.com');
  await fits('email');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#planCode');
  await page.keyboard.type('000000');
  await page.waitForFunction(() => /wrong/.test(document.querySelector('.pl-err').textContent));
  await fits('code');
  ok('a wrong code says so', true);
  await page.fill('#planCode', '123456');
  await page.waitForSelector('#plan[data-screen="waiting"]');
  await waitFor(async () => ctx.pages().some((p) => p.url().startsWith('https://useast.cloud.gettuff.app/v1/agent/pay')), { what: 'the payment page', timeout: 5000 });
  await page.bringToFront();
  await fits('waiting');
  ok('nothing unlocks before payment', srv.plan === '');
  srv.paid = true;
  await page.waitForSelector('#plan[data-screen="safety"]', { timeout: 15000 });
  await fits('safety');
  await page.click('#plan .pl-go');
  const S = () => page.evaluate(() => chrome.storage.local.get(['settings', 'account']));
  await waitFor(async () => (await S()).settings?.backend === 'tuffagent', { what: 'the plan to be saved' });
  const kept = await S();
  ok('the plan runs tasks, its stronger model is the expert', kept.settings.model === 'fast' && kept.settings.consult.model === 'smart' && kept.settings.consult.enabled);
  ok('banks are off limits', kept.settings.siteRules.length > 0);
  ok('the session is not in the settings', !JSON.stringify(kept.settings).includes('ta_test') && kept.account.token === 'ta_test');
  ok('what is left is under the composer', await text('#planLeft') === '450 credits left', await text('#planLeft'));
  await fits('chat');

  await page.fill('#input', 'Say hello'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => /Hello from the plan/.test(document.querySelector('#thread').textContent) && !document.body.classList.contains('running'), null, { timeout: 20000 });
  ok('a task shows fractions of a credit', await text('#totCost') === '0.2 credits', await text('#totCost'));
  ok('the request names the plan’s model only', srv.chats[0].model === 'fast' && !srv.chats[0].provider);
  ok('on a plan the chat totals are hidden', await page.locator('#totals').isHidden() && await page.locator('#planLeft').isHidden());
  await fits('task');
  const totals = async (on) => {
    await page.click('#settingsBtn');
    await page.click('#settings .set-cell[data-cat="look"], #settings .set-nav[data-cat="look"]');
    await page.waitForTimeout(450);
    await page.locator('#setTotals').setChecked(on);
    if (on) await fits('totals-setting');
    await page.evaluate(() => document.querySelector('#scrim').click());
    await page.waitForTimeout(450);
  };
  await totals(true);
  ok('Settings shows them', await page.locator('#totals').isVisible() && (await S()).settings.totals === 'show');
  await fits('totals');
  await totals(false);
  ok('and hides them again', await page.locator('#totals').isHidden() && (await S()).settings.totals === 'auto');

  srv.empty = true; srv.used = 450;
  await page.fill('#input', 'More'); await page.keyboard.press('Enter');
  await page.waitForSelector('.err-card');
  ok('out of credits says when they come back', /Out of credits[\s\S]*new credits on/.test(await text('.err-card')) && !/\b402\b/.test(await text('.err-card')), await text('.err-card'));
  ok('it was asked once', srv.chats.length === 2);
  await fits('empty');
  await page.click('.err-card >> text=Upgrade');
  await page.waitForSelector('#account.show .plan-row');
  await page.click('#account [data-plan="pro"]');
  ok('the price is said first', /Pay CA\$10 today and get 550 more credits/.test(await text('.ac-terms')));
  await fits('upgrade');
  await page.click('[data-do="change-yes"]');
  await page.waitForFunction(() => /of 1,000 credits left/.test(document.querySelector('#account').textContent));
  ok('upgraded', srv.plan === 'pro');
  await fits('account');
  await page.click('[data-do="web"]');
  await waitFor(async () => ctx.pages().some((p) => p.url() === 'https://account.gettuff.app/'), { what: 'the account page on the web', timeout: 5000 });
  await page.bringToFront();
  ok('the account opens on the web', true);
  await page.click('[data-do="cancel"]');
  await fits('cancel');
  await page.click('[data-do="cancel-yes"]');
  await page.waitForSelector('[data-do="resume"]');
  ok('cancelled, and can be kept', srv.ends);
  await page.click('[data-do="resume"]');
  await page.waitForSelector('[data-do="cancel"]');
  await page.click('#accountClose');
  // Playwright scrolls whatever covers its target out of the way, the panel itself included: let the sheet close.
  await page.waitForTimeout(450);
  await page.click('#modelBtn');
  ok('two models, and no keys in sight', await page.locator('#pickList .pick').count() === 2 && await page.locator('#pickBackends').isHidden());
  await fits('models');
  srv.models = [...MODELS, MAX];
  await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelector('#scrim').click());
  await page.waitForTimeout(450);
  await page.click('#modelBtn');
  await page.waitForFunction(() => document.querySelectorAll('#pickList .pick').length === 3);
  ok('a model the server adds shows up', /TuffAgent Max\s+The most careful/.test(await text('#pickList')));
  await fits('models-3');
  await page.click('#pickList .pick.max');
  await waitFor(async () => (await S()).settings.model === 'max', { what: 'the new model to be chosen' });
  await page.reload();
  await page.waitForFunction(() => /Max/.test(document.querySelector('#modelName').textContent));
  ok('it is still chosen after reopening', (await S()).settings.model === 'max');
  srv.models = MODELS;
  await page.reload();
  await waitFor(async () => (await S()).settings.model === 'fast', { what: 'the main model to move off one that is gone' });
  ok('one the server takes away gives way to the first', /Fast/.test(await text('#modelName')) && (await S()).settings.consult.model === 'smart');
  await page.waitForTimeout(450);
  await page.click('#modelBtn');
  await page.keyboard.press('Escape'); await page.evaluate(() => document.querySelector('#scrim').click());
  await page.waitForTimeout(450);
  await page.click('#settingsBtn');
  await page.waitForTimeout(400);
  ok('Settings leads with the plan', /Pro plan/.test(await text('#setNavPlan')) && await page.locator('.set-cell.t-prov').isHidden());
  await fits('settings');
  await page.click('#setNavPlan');
  await page.waitForSelector('#account.show [data-do="signout"]');
  await page.click('[data-do="signout"]');
  await waitFor(async () => !(await S()).account, { what: 'signing out' });
  await page.waitForTimeout(300);
  await page.fill('#input', 'Again'); await page.keyboard.press('Enter');
  await page.waitForSelector('#plan[data-screen="plans"]');
  ok('signed out: sending asks for a plan', true);

  // Someone with a key already: nothing asks them for a plan, and money stays money.
  await page.evaluate(() => chrome.storage.local.get('settings').then(({ settings }) => chrome.storage.local.set({ settings: { ...settings, backend: 'openrouter', model: 'deepseek/deepseek-v4.1-flash-1017', keys: { openrouter: 'sk-or-test' } } })));
  srv.asked.length = 0;
  await page.reload();
  await page.waitForTimeout(1200);
  ok('a key: straight to the chat, and the plan’s server isn’t called', await page.locator('#plan').isHidden() && await page.locator('#onboard').isHidden() && !srv.asked.length, srv.asked.join());
  ok('a key: no credits shown', await page.locator('#planLeft').isHidden());
  ok('a key: the chat totals show', await page.locator('#totals').isVisible());
  await fits('key');

  // Setup with a key of their own, all six screens.
  await ctx.route('https://openrouter.ai/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{}}' }));
  await page.evaluate(() => chrome.storage.local.clear());
  await page.reload();
  await page.click('.pl-own');
  await page.waitForSelector('#onboard:not([hidden])');
  await fits('own-provider');
  await page.click('#obGo');
  await fits('own-key');
  await page.click('#obGo');
  ok('own key: it says one is needed', /Paste an API key/.test(await text('#obErr')));
  await page.fill('#obKey', 'sk-or-v1-test');
  for (const [k, name] of ['expert', 'limits', 'safety', 'tabs', 'ready'].entries()) {
    await page.click('#obGo');
    await page.waitForSelector(`#onboard .ob-screen[data-step="${k + 1}"]:not([hidden])`);
    await fits(`own-${name}`);
  }
  await page.click('#obBack');
  await page.waitForSelector('#onboard .ob-screen[data-step="4"]:not([hidden])');
  await page.click('#obGo'); await page.click('#obGo');
  await page.waitForSelector('#onboard', { state: 'hidden' });
  ok('own key: set up, and in the chat', (await S()).settings.keys.openrouter === 'sk-or-v1-test' && await page.locator('#input').isVisible());
  ok('no errors in the panel', !errs.length, errs.join('\n'));
  console.log(`${n} checks passed`);
} catch (e) { console.error(`FAIL ${e.message}\n${await report().catch(() => '')}`); process.exitCode = 1; } finally { b.close(); }
