#!/usr/bin/env node
// ask_user in a real browser with the real panel and a scripted stand-in model
// (sidepanel.js askCard, tools.js ask_user). Headless Chrome for Testing.
//
//   node scripts/check-ask.mjs [--ext /build] [--shots /dir]
//
// 1. Two questions in the bottom bar, in place of the composer (the status row
//    stays): a pick moves on to the next one, a multi-select takes picks and an
//    Other answer, Submit sends them; the model gets them worded, the wait is
//    held time, the composer comes back, and the chat keeps what was answered
//    (also after a reload).
// 2. Skip tells the model the user skipped; the card's Stop ends the run; Enter
//    on a choice picks it and submits; in the Other box Enter is a new line
//    and ⌘⏎ / Ctrl+Enter submits.
// 3. request_help: the reply box is in the bottom bar; Send starts the next run,
//    and Dismiss gives the composer back.
// 4. Ask before acting: Approve / Deny is in the bottom bar too.
// 5. Permission and tab access share the composer's menu; a change mid-run counts at once.
//    The same two in Settings open from a real click on the button's label or icon.
// 6. Full Access waits for nobody.
// --shots writes pictures (open, answered, waiting).
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findBrowser, launch, waitFor, extensionId, startStatic, startMockModel, openPanelWindow } from '../bench/bench-replay.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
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
  await fetch(`http://127.0.0.1:${b.port}/json/new?${encodeURIComponent(`${files.base}/test/fixtures/fixture.html`)}`, { method: 'PUT' });
  const { root, panel } = await openPanelWindow(b.port, extId, { width: 420, height: 900 });
  open.push(root, panel);
  const errors = [];
  panel.on('Runtime.exceptionThrown', (e) => errors.push(e.exceptionDetails?.exception?.description || e.exceptionDetails?.text));
  await panel.send('Runtime.enable');

  const setup = async (extra = {}) => {
    const settings = { backend: 'custom', model: 'replay-model', keys: { custom: 'replay' }, bases: { custom: mock.base }, prices: {}, consult: { enabled: false }, reasoning: 'auto', fast: true,
      capPrice: false, overlay: false, trusted: false, confirm: 'risky', mode: 'tab', unlimited: true, maxSteps: 100, instructions: '', memSuggest: false, syncSettings: false, v: 4, ...extra };
    await panel.evaluate(`await chrome.storage.sync.clear(); await chrome.storage.local.clear(); await chrome.storage.local.set({ settings: ${JSON.stringify(settings)} }); location.reload(); return true;`).catch(() => {});
    await sleep(400);
    await waitFor(() => panel.evaluate('return document.readyState === "complete" && !!document.querySelector("#sendBtn") && document.querySelector("#onboard").hidden;'), { what: 'the panel to reload' });
    await sleep(300);
    await panel.evaluate(`const t = (await chrome.tabs.query({})).find((x) => (x.url || '').includes('/test/fixtures/fixture')); const m = await import(chrome.runtime.getURL('src/tools/tools.js')); await m.setLockedTab(t.id); return t.id;`);
  };
  const running = () => panel.evaluate('return document.body.classList.contains("running");');
  const type = (text) => panel.evaluate(`const i = document.querySelector('#input'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#sendBtn').click(); return true;`);
  const send = async (text) => { await type(text); await waitFor(running, { what: 'the run to start', timeout: 30000, gap: 30 }); };
  const ended = () => waitFor(async () => !(await running()), { what: 'the run to end', timeout: 60000, gap: 50 });
  // The open card in the bottom bar, or else the newest record of one in the chat.
  const card = () => panel.evaluate(`const c = document.querySelector('#dockCard .dk-q') || [...document.querySelectorAll('.ask-rec')].at(-1); if (!c) return null;
    const vis = (sel) => { const e = document.querySelector(sel); return !!e && e.getClientRects().length > 0; };
    return { docked: !!c.closest('#dockCard'), input: vis('#input'), status: vis('#activity .act-in'), stop: !!c.querySelector('.dk-stop'),
      title: (c.querySelector('.dk-head b') || c.querySelector('.ap-text b'))?.textContent, q: c.querySelector('.aq-q')?.textContent || null, state: c.querySelector('.ap-state')?.textContent || null,
      opts: [...c.querySelectorAll('.aq-opt')].map((o) => ({ text: o.innerText.trim(), on: o.getAttribute('aria-checked') })), next: c.querySelector('.aq-next-l')?.textContent, key: c.querySelector('.aq-next .aq-key')?.textContent, nextOff: c.querySelector('.aq-next')?.disabled,
      sum: [...c.querySelectorAll('.aq-sum li')].map((l) => l.innerText.trim()), tabs: c.querySelector('.aq-tabs')?.hidden ? [] : [...c.querySelectorAll('.aq-tab')].map((t) => t.textContent + (t.classList.contains('done') ? ' ✓' : '')),
      cls: c.className, w: c.getBoundingClientRect().width, scrollW: c.scrollWidth };`);
  const pick = (label) => panel.evaluate(`const c = document.querySelector('#dockCard .dk-q'); [...c.querySelectorAll('.aq-opt:not(.aq-other)')].find((o) => o.querySelector('.aq-l span').textContent === ${JSON.stringify(label)}).click(); return true;`);
  const press = (sel) => panel.evaluate(`document.querySelector('#dockCard').querySelector(${JSON.stringify(sel)}).click(); return true;`);
  // A real Enter key press; modifiers as CDP counts them (Ctrl 2, Meta 4).
  const enter = async (modifiers = 0) => {
    await panel.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers, ...(modifiers ? {} : { text: '\r' }) });
    await panel.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers });
  };
  const shot = async (name) => {
    if (!shots) return;
    fs.mkdirSync(shots, { recursive: true });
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
  check(c.docked && !c.input && c.status && c.stop, 'the card stands in for the composer, under the status row, with its own Stop', JSON.stringify(c));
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
  await panel.evaluate(`const i = document.querySelector('#dockCard .aq-other textarea'); i.value = 'extra cheese'; i.dispatchEvent(new Event('input', { bubbles: true })); return true;`);
  c = await card();
  check(c.opts.map((o) => o.on).join() === 'true,false,true' && c.next === 'Submit' && !c.nextOff, 'several picks, one taken back, and an Other answer', JSON.stringify(c));
  check(c.key === '⏎', 'Submit shows its Enter hint', JSON.stringify(c));
  await shot('ask-multi');
  // In the Other box Enter is a new line and the hint says ⌘⏎ (Ctrl ⏎ off a Mac), which submits (real key presses).
  await panel.evaluate(`const t = document.querySelector('#dockCard .aq-other textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true;`);
  await enter();
  c = await card();
  const mac = await panel.evaluate('return /Mac/i.test(navigator.userAgentData?.platform || navigator.platform);');
  check(c.docked && (mac ? c.key === '⌘⏎' : c.key === 'Ctrl ⏎'), 'in the Other box, Enter doesn\'t submit and the hint changes', JSON.stringify(c));
  await shot('ask-other');
  await enter(mac ? 4 : 2);
  await ended();
  check(/The user answered:\n1\. Which size\?\n   → “Large”\n2\. Toppings\?\n   → “Olives”, their own answer: “extra cheese”/.test(result), 'the model gets the answers, worded', result);
  c = await card();
  check(!c.docked && c.input, 'the composer comes back', JSON.stringify(c));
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

  // ── 2. Skip, and the card's Stop ──
  await setup();
  steps = [() => ({ calls: [{ name: 'ask_user', args: ONE }] }), (ctx) => { result = ctx.last; return { content: 'Picked Downtown.' }; }];
  result = '';
  await send('Book a pickup');
  await waitFor(async () => (await card())?.docked, { what: 'the question card' });
  c = await card();
  check(c.title === 'Question' && c.tabs.length === 0, 'one question: no tabs', JSON.stringify(c));
  await press('.aq-skip');
  await ended();
  check(/skipped the question without answering/.test(result), 'Skip tells the model the user skipped', result);
  c = await card();
  check(c.state === 'Skipped' && !c.docked && c.input, 'the chat says Skipped and the composer is back', JSON.stringify(c));
  steps = [() => ({ calls: [{ name: 'ask_user', args: ONE }] }), () => ({ content: 'should not get here' })];
  await send('Book another');
  await waitFor(async () => (await card())?.docked, { what: 'a new question card' });
  await press('.dk-stop');
  await waitFor(async () => !(await running()), { what: 'the run to stop', timeout: 20000, gap: 50 }).catch(() => {});
  c = await card();
  check(!(await running()) && c.state === 'Stopped' && !c.docked && c.input, 'the card\'s Stop ends the run and gives the composer back', JSON.stringify(c));

  steps = [() => ({ calls: [{ name: 'ask_user', args: ONE }] }), (ctx) => { result = ctx.last; return { content: 'Uptown it is.' }; }];
  result = '';
  await send('Book one more');
  await waitFor(async () => (await card())?.docked, { what: 'a new question card' });
  // Focus starts on the first choice; the arrow-free way to the second is Tab.
  await panel.evaluate(`[...document.querySelectorAll('#dockCard .aq-opt')][1].focus(); return true;`);
  await enter();
  await ended();
  check(/→ “Uptown”/.test(result), 'Enter on a choice picks it and submits', result);

  // ── 3. request_help in the bottom bar ──
  const wait = () => panel.evaluate(`const d = document.querySelector('#dockCard .dk-wait'); const r = [...document.querySelectorAll('.wait-rec')].at(-1);
    return { docked: !!d, text: d?.querySelector('.dk-body span')?.textContent || null, input: document.querySelector('#input').getClientRects().length > 0, rec: r?.querySelector('.ap-state')?.textContent || null };`);
  steps = [() => ({ calls: [{ name: 'request_help', args: { reason: 'Sign-in needed', needed_from_user: 'Sign in to the store, then reply' } }] }), (ctx) => { result = ctx.last; return { content: 'Signed in, carrying on.' }; }];
  result = '';
  await send('Check my orders');
  await ended();
  let w = await wait();
  check(w.docked && w.text === 'Sign in to the store, then reply' && !w.input && w.rec === 'Waiting', 'request_help puts its reply box in the bottom bar and a record in the chat', JSON.stringify(w));
  await shot('wait-open');
  await panel.evaluate(`const t = document.querySelector('#dockCard textarea'); t.value = 'Signed in'; document.querySelector('#dockCard .ap-ok').click(); return true;`);
  await waitFor(running, { what: 'the reply to start a run', timeout: 30000, gap: 30 });
  await ended();
  w = await wait();
  check(/Signed in/.test(result) && !w.docked && w.input && w.rec === 'Answered', 'Send answers it, and the composer is back', JSON.stringify({ w, result }));
  steps = [() => ({ calls: [{ name: 'request_help', args: { reason: 'Code needed', needed_from_user: 'Type the code from your email' } }] })];
  await send('Log in');
  await ended();
  await panel.evaluate(`document.querySelector('#dockCard .w-later').click(); return true;`);
  w = await wait();
  check(!w.docked && w.input && w.rec === 'Waiting', 'Dismiss gives the composer back and leaves the record', JSON.stringify(w));
  // ── 4. Approve / Deny in the bottom bar ──
  await setup({ confirm: 'risky' });
  steps = [(ctx) => ({ calls: [{ name: 'click', args: { target: 'Delete', near: 'Alice' } }] }), (ctx) => { result = ctx.last; return { content: 'Left it.' }; }];
  result = '';
  await send('Delete Alice');
  const ap = await waitFor(() => panel.evaluate(`const d = document.querySelector('#dockCard .dock-card[role="alertdialog"]'); if (!d) return null;
    return { title: d.querySelector('.dk-head b').textContent, detail: d.querySelector('.dk-body span').textContent, buttons: [...d.querySelectorAll('.ap-acts button')].map((b) => b.textContent),
      focus: document.activeElement?.textContent || null, input: document.querySelector('#input').getClientRects().length > 0 };`), { what: 'the approval card', timeout: 30000 });
  check(ap.title === 'Approve this action?' && /Delete/.test(ap.detail) && ap.buttons.join() === 'Deny,Approve' && ap.focus === 'Deny' && !ap.input,
    'Approve / Deny stands in for the composer, with Deny focused', JSON.stringify(ap));
  await shot('approve-open');
  await press('.ap-acts button');
  await ended();
  const rec = await panel.evaluate(`const r = [...document.querySelectorAll('.approve-card.rec')].at(-1); return { state: r?.querySelector('.ap-state')?.textContent, denied: r?.classList.contains('denied'), input: document.querySelector('#input').getClientRects().length > 0 };`);
  check(/denied/i.test(result) && rec.state === 'Denied' && rec.input, 'Deny is final, the chat keeps it, and the composer is back', JSON.stringify({ rec, result: result.slice(0, 200) }));

  // ── 5. Permission in the composer's menu, changed mid-run ──
  await setup({ confirm: 'off', mode: 'tab' });
  const menu = (sel) => panel.evaluate(`document.querySelector('#modeBtn').click(); const m = document.querySelector('#modeMenu'); const on = [...m.querySelectorAll('[aria-checked="true"]')].map((o) => o.innerText.trim());
    const heads = [...m.querySelectorAll('.mode-head')].map((h) => h.textContent), names = [...m.querySelectorAll('.mode-opt')].map((o) => o.innerText.trim());
    ${sel ? `m.querySelector(${JSON.stringify(sel)}).click();` : `document.querySelector('#modeBtn').click();`} return { on, heads, names, hidden: m.hidden, confirm: (await new Promise((r) => setTimeout(r, 500)), (await chrome.storage.local.get('settings')).settings.confirm) };`);
  let m = await menu();
  check(m.heads.join() === 'Permission,Tab Access' && m.names.join() === 'Full Access,Ask before risky actions,Always ask,Whole Browser,Active Tab,This Tab', 'the menu has both groups', JSON.stringify(m));
  check(m.on.join() === 'Full Access,This Tab' && m.hidden, 'and checks what is set', JSON.stringify(m));
  scenario.host = () => ({ delay: 1500 }); // time to use the menu before the first reply
  const prompts = [];
  const sysOf = (ctx) => prompts.push(JSON.stringify(ctx.messages.find((x) => x.role === 'system') || null));
  steps = [(ctx) => { sysOf(ctx); return { calls: [{ name: 'click', args: { target: 'Delete', near: 'Alice' } }] }; }, (ctx) => { sysOf(ctx); result = ctx.last; return { content: 'Left it.' }; }];
  await send('Delete Alice again');
  m = await menu('[data-perm="risky"]');
  check(m.confirm === 'risky' && await waitFor(() => panel.evaluate(`return !!document.querySelector('#dockCard .dock-card[role="alertdialog"]');`), { what: 'the approval card', timeout: 30000 }), 'a stricter permission picked mid-run asks before the next action', JSON.stringify(m));
  await press('.ap-acts button');
  await ended();
  check(prompts.length === 2 && prompts[0] !== 'null' && prompts[0] === prompts[1], 'and leaves the run\'s prompt as it was', prompts.map((p) => p.length).join());

  // Settings › Access, with real mouse clicks: they land on what is inside the button, which button.click() does not.
  await panel.evaluate(`document.querySelector('#settingsBtn').click(); return true;`);
  await sleep(400);
  const mouse = async (sel) => {
    const at = await panel.evaluate(`const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };`);
    for (const type of ['mousePressed', 'mouseReleased']) await panel.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
    await sleep(100);
    return panel.evaluate(`const a = document.querySelector('#accMenu'); return a.hidden ? '' : a.dataset.acc;`);
  };
  const opened = [];
  for (const key of ['mode', 'perm']) for (const part of ['span', '.ic:last-child']) opened.push(await mouse(`[data-acc="${key}"] > ${part}`), await mouse(`[data-acc="${key}"] > ${part}`));
  check(opened.join() === 'mode,,mode,,perm,,perm,', 'in Settings, a click on either button opens its menu and another closes it', opened.join());
  await mouse('[data-acc="perm"] > span');
  const left = await mouse('#accMenu [data-perm="off"] b');
  await sleep(500);
  check(left === '' && await panel.evaluate(`return document.querySelector('[data-acc="perm"]').innerText.trim() + '|' + (await chrome.storage.local.get('settings')).settings.confirm;`) === 'Full Access|off', 'and a pick there is saved and shown on the button');

  // ── 6. Full Access: a question and a delete, without a card ──
  await setup({ confirm: 'off' });
  const got = [];
  const next = (name, args) => (ctx) => { got.push(ctx.last); return { calls: [{ name, args }] }; };
  await panel.evaluate(`window.cards = 0; new MutationObserver(() => { if (document.querySelector('#dockCard .dock-card, #dockCard .dk-q')) window.cards++; }).observe(document.querySelector('#dockCard'), { childList: true, subtree: true }); return true;`);
  steps = [next('ask_user', ONE), next('click', { target: 'Delete', near: 'Alice' }), (ctx) => { got.push(ctx.last); return { content: 'Deleted her.' }; }];
  await send('Delete Alice for good');
  await ended();
  check(/Nobody was asked/.test(got[1]) && !/denied/i.test(got[2]) && await panel.evaluate('return window.cards;') === 0, 'Full Access: a question and a delete go on without a card', JSON.stringify(got.slice(1).map((x) => x.slice(0, 200))));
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
