#!/usr/bin/env node
// ask_user in a real browser with the real panel and a scripted stand-in model
// (sidepanel.js askCard, tools.js ask_user). Headless Chrome for Testing.
//
//   node scripts/check-ask.mjs [--ext /build] [--shots /dir]
//
// 1. Two questions: a pick moves on to the next one, a multi-select takes picks
//    and an Other answer, Submit sends them; the model gets them worded, the
//    wait is held time, and the card shows what was answered (also after a reload).
// 2. A reply typed in the composer while the card is open answers it.
// 3. Skip tells the model the user skipped; Stop ends the run with the card closed.
// --shots writes pictures of the card (open, answered).
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findBrowser, launch, waitFor, extensionId, startStatic, startMockModel, openPanelWindow } from './bench-replay.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const opt = (k) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : null; };
const ext = path.resolve(opt('ext') || ROOT);
const shots = opt('shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${!ok && detail ? `\n     ${detail}` : ''}`); };

let steps = [];
const scenario = { reply: (ctx) => { const f = steps.shift(); return f ? f(ctx) : { content: 'All done.' }; } };

const TWO = { questions: [
  { question: 'Which size?', header: 'Size', options: [{ label: 'Small' }, { label: 'Large', description: '16 inch' }] },
  { question: 'Toppings?', header: 'Toppings', multi_select: true, options: [{ label: 'Olives' }, { label: 'Ham' }, { label: 'Other' }] },
] };
const ONE = { questions: [{ question: 'Which store?', options: [{ label: 'Downtown' }, { label: 'Uptown' }] }] };

const b = await launch(findBrowser(opt('chrome')), ext);
const files = await startStatic(ROOT);
const mock = await startMockModel(scenario);
const open = [];
try {
  const extId = extensionId(ext);
  await waitFor(async () => (await (await fetch(`http://127.0.0.1:${b.port}/json/list`)).json()).some((t) => t.url.includes(extId)), { what: 'the extension to load', timeout: 90000 });
  await fetch(`http://127.0.0.1:${b.port}/json/new?${encodeURIComponent(`${files.base}/test/fixture.html`)}`, { method: 'PUT' });
  const { root, panel } = await openPanelWindow(b.port, extId, { width: 420, height: 900 });
  open.push(root, panel);
  const errors = [];
  panel.on('Runtime.exceptionThrown', (e) => errors.push(e.exceptionDetails?.exception?.description || e.exceptionDetails?.text));
  await panel.send('Runtime.enable');

  const setup = async () => {
    const settings = { backend: 'custom', model: 'replay-model', keys: { custom: 'replay' }, bases: { custom: mock.base }, prices: {}, consult: { enabled: false }, reasoning: 'auto', fast: true,
      capPrice: false, overlay: false, trusted: false, confirm: false, mode: 'tab', unlimited: true, maxSteps: 100, instructions: '', memSuggest: false, syncSettings: false, v: 4 };
    await panel.evaluate(`await chrome.storage.sync.clear(); await chrome.storage.local.clear(); await chrome.storage.local.set({ settings: ${JSON.stringify(settings)} }); location.reload(); return true;`).catch(() => {});
    await sleep(400);
    await waitFor(() => panel.evaluate('return document.readyState === "complete" && !!document.querySelector("#sendBtn") && document.querySelector("#onboard").hidden;'), { what: 'the panel to reload' });
    await sleep(300);
    await panel.evaluate(`const t = (await chrome.tabs.query({})).find((x) => (x.url || '').includes('/test/fixture')); const m = await import(chrome.runtime.getURL('tools.js')); await m.setLockedTab(t.id); return t.id;`);
  };
  const running = () => panel.evaluate('return document.body.classList.contains("running");');
  const type = (text) => panel.evaluate(`const i = document.querySelector('#input'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#sendBtn').click(); return true;`);
  const send = async (text) => { await type(text); await waitFor(running, { what: 'the run to start', timeout: 30000, gap: 30 }); };
  const ended = () => waitFor(async () => !(await running()), { what: 'the run to end', timeout: 60000, gap: 50 });
  const card = () => panel.evaluate(`const c = [...document.querySelectorAll('.ask-card')].at(-1); if (!c) return null;
    return { title: c.querySelector('.aq-title')?.textContent, q: c.querySelector('.aq-q')?.textContent || null, state: c.querySelector('.ap-state')?.textContent || null,
      opts: [...c.querySelectorAll('.aq-opt')].map((o) => ({ text: o.innerText.trim(), on: o.getAttribute('aria-checked') })), next: c.querySelector('.aq-next')?.textContent, nextOff: c.querySelector('.aq-next')?.disabled,
      sum: [...c.querySelectorAll('.aq-sum li')].map((l) => l.innerText.trim()), tabs: c.querySelector('.aq-tabs')?.hidden ? [] : [...c.querySelectorAll('.aq-tab')].map((t) => t.textContent + (t.classList.contains('done') ? ' ✓' : '')),
      cls: c.className, w: c.getBoundingClientRect().width, scrollW: c.scrollWidth };`);
  const pick = (label) => panel.evaluate(`const c = [...document.querySelectorAll('.ask-card')].at(-1); [...c.querySelectorAll('.aq-opt:not(.aq-other)')].find((o) => o.querySelector('.aq-l span').textContent === ${JSON.stringify(label)}).click(); return true;`);
  const press = (sel) => panel.evaluate(`[...document.querySelectorAll('.ask-card')].at(-1).querySelector(${JSON.stringify(sel)}).click(); return true;`);
  const shot = async (name) => {
    if (!shots) return;
    fs.mkdirSync(shots, { recursive: true });
    await panel.evaluate(`[...document.querySelectorAll('.ask-card')].at(-1)?.scrollIntoView({ block: 'center' }); return true;`);
    await sleep(350);
    const { data } = await panel.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const chatLog = () => panel.evaluate(`const all = await chrome.storage.local.get(null);
    const full = (h) => (h?.store === 2 ? { ...h, log: (h.segs?.l || []).flatMap(([k]) => all[k] || []) } : h);
    const chats = Object.entries(all).filter(([k]) => k.startsWith('chat:')).map(([, v]) => full(v)).filter((c) => c.log?.some((e) => e.type === 'run')).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    return chats[0]?.log || [];`);

  // ── 1. Two questions, answered on the card ──
  await setup();
  let result = '';
  steps = [() => ({ calls: [{ name: 'ask_user', args: TWO }] }), (ctx) => { result = ctx.last; return { content: 'Ordering a large pizza.' }; }];
  await send('Order me a pizza');
  await waitFor(card, { what: 'the question card' });
  let c = await card();
  check(c.title === 'Question 1 of 2' && c.q === 'Which size?', 'the first of two questions shows', JSON.stringify(c));
  check(c.opts.length === 3 && c.opts.at(-1).text === '' && c.tabs.join() === 'Size,Toppings', 'its two choices, an Other box, and a tab per question', JSON.stringify(c));
  check(c.nextOff === true, 'Next waits for an answer', JSON.stringify(c));
  await shot('ask-open');
  await sleep(1500);
  check(await running() && !result, 'the run waits on the card');
  await pick('Large');
  await waitFor(async () => (await card())?.title === 'Question 2 of 2', { what: 'the second question', timeout: 3000 });
  c = await card();
  check(c.q === 'Toppings?' && c.opts.length === 3 && c.tabs[0] === 'Size ✓', 'a pick on a single-choice question moves on to the next', JSON.stringify(c));
  check(!c.opts.some((o) => /^Other$/.test(o.text)), 'the model\'s own "Other" choice is left to the Other box', JSON.stringify(c.opts));
  await pick('Olives');
  await pick('Ham');
  await pick('Ham');
  await panel.evaluate(`const i = [...document.querySelectorAll('.ask-card')].at(-1).querySelector('.aq-other input'); i.value = 'extra cheese'; i.dispatchEvent(new Event('input', { bubbles: true })); return true;`);
  c = await card();
  check(c.opts.map((o) => o.on).join() === 'true,false,true' && c.next === 'Submit' && !c.nextOff, 'several picks, one taken back, and an Other answer', JSON.stringify(c));
  await shot('ask-multi');
  await press('.aq-next');
  await ended();
  check(/The user answered:\n1\. Which size\?\n   → “Large”\n2\. Toppings\?\n   → “Olives”, their own answer: “extra cheese”/.test(result), 'the model gets the answers, worded', result);
  c = await card();
  check(c.state === 'Answered' && c.sum.length === 2 && /Large/.test(c.sum[0]) && /Olives, extra cheese/.test(c.sum[1]), 'the card shows what was answered', JSON.stringify(c));
  check(c.scrollW <= Math.ceil(c.w) + 1, 'the card fits the panel', JSON.stringify(c));
  await shot('ask-answered');
  let log = await chatLog();
  const askLog = log.findLast((e) => e.type === 'ask');
  const end = log.findLast((e) => e.type === 'end');
  check(askLog?.questions === 2 && askLog.answered === true, 'the log has the ask', JSON.stringify(askLog));
  check(end?.held_ms >= 1500, 'the wait counts as held time, not working time', JSON.stringify({ held: end?.held_ms, ms: end?.ms }));
  // A reload shows the answered card again.
  await panel.evaluate('location.reload(); return true;').catch(() => {});
  await sleep(500);
  await waitFor(() => panel.evaluate('return document.readyState === "complete" && !!document.querySelector("#sendBtn");'), { what: 'the panel to reload' });
  await sleep(800);
  c = await card();
  check(c?.state === 'Answered' && /Olives, extra cheese/.test(c.sum[1] || ''), 'a reopened chat shows the answered card', JSON.stringify(c));

  // ── 2. A reply in the composer answers the card ──
  await setup();
  steps = [() => ({ calls: [{ name: 'ask_user', args: ONE }] }), (ctx) => { result = ctx.last; return { content: 'Using the one on Main St.' }; }];
  result = '';
  await send('Book a pickup');
  await waitFor(card, { what: 'the question card' });
  c = await card();
  check(c.title === 'Question' && c.tabs.length === 0, 'one question: no tabs', JSON.stringify(c));
  const hint = await panel.evaluate('return document.querySelector("#input").placeholder;');
  check(/type your answer/i.test(hint), 'the composer says a reply there answers', hint);
  await type('The one on Main St');
  await ended();
  check(/replied in the chat instead: “The one on Main St”/.test(result), 'a reply typed in the composer answers the card', result);
  c = await card();
  check(c.state === 'Replied in the chat' && c.sum.some((s) => /You replied: The one on Main St/.test(s)), 'the card says so', JSON.stringify(c));
  const queued = await panel.evaluate('return document.querySelector("#queued").hidden;');
  check(queued === true, 'the reply was not also queued as a steering message');

  // ── 3. Skip, and Stop ──
  steps = [() => ({ calls: [{ name: 'ask_user', args: ONE }] }), (ctx) => { result = ctx.last; return { content: 'Picked Downtown.' }; }];
  result = '';
  await send('Book another');
  await waitFor(async () => (await card())?.q === 'Which store?', { what: 'a new question card' });
  await press('.aq-skip');
  await ended();
  check(/skipped the question without answering/.test(result), 'Skip tells the model the user skipped', result);
  check((await card()).state === 'Skipped', 'the card says Skipped');
  steps = [() => ({ calls: [{ name: 'ask_user', args: ONE }] }), () => ({ content: 'should not get here' })];
  await send('And another');
  await waitFor(async () => (await card())?.q === 'Which store?', { what: 'a new question card' });
  // The send button is Stop while a run works and the composer is empty.
  await panel.evaluate(`const i = document.querySelector('#input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#sendBtn').click(); return true;`);
  await waitFor(async () => !(await running()), { what: 'the run to stop', timeout: 20000, gap: 50 }).catch(() => {});
  c = await card();
  check(!(await running()) && c.state === 'Stopped', 'Stop ends the run and closes the card', JSON.stringify(c));
  check(!errors.length, 'no errors in the panel', errors.join('\n'));
} catch (e) {
  failed++;
  console.log(`FAIL ${e.stack || e}`);
} finally {
  for (const c of open) { try { c.close(); } catch {} }
  b.close();
  files.server.close();
  mock.server.close();
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
