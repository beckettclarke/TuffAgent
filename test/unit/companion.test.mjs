// The optional companion: that it does nothing while off, who it lets in, and what the
// panel makes of an agent's limits and answers (companionbg.js, companion.js). The whole
// of it in a real browser: scripts/check-companion.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { McpClient } from '../../src/agent/mcp.js';
import { tighten, runNote, answersFrom, filesFor, logFile, LOG_FILE, runLink, askLogins, DOWNLOADS, releaseOf, installCommand, systemOf, isOlder, isOutdated, shouldUpdate, COMPANION_CAN, adAfterLaunch, localServers, localTransport, addServerCommand, COMPANION_VERSION, RUN_MINUTES } from '../../src/agent/companion.js';

const tick = (ms = 15) => new Promise((r) => setTimeout(r, ms));
const event = () => { const fs = []; return { addListener: (f) => fs.push(f), fire: (...a) => fs.forEach((f) => f(...a)) }; };
const pipe = (name, sender) => { const p = { name, sender, sent: [], onMessage: event(), onDisconnect: event(), postMessage: (m) => p.sent.push(structuredClone(m)), disconnect: () => { p.closed = true; } }; return p; };

// companionbg.js on a fake browser.
function browser({ companion, native = true, granted = true, store = false } = {}) {
  const w = { reloads: 0, local: companion ? { companion } : {}, session: {}, hosts: [], alarms: new Set(), tabs: [], windows: [], reads: 0 };
  const area = (o) => ({ get: async (k) => { w.reads++; if (k == null) return structuredClone(o); return k in o ? { [k]: structuredClone(o[k]) } : {}; }, set: async (v) => { Object.assign(o, structuredClone(v)); } });
  const onConnect = event(), onAlarm = event();
  const chrome = {
    runtime: {
      id: 'me', lastError: null, onConnect, getURL: (p) => `chrome-extension://me/${p}`, getManifest: () => ({ version: '1.0.0.1', version_name: '1.0.0a', ...(store ? { update_url: 'https://store' } : {}) }), reload: () => { w.reloads++; },
      ...(native ? { connectNative: (name) => { const p = pipe(name); w.hosts.push(p); return p; } } : {}),
    },
    permissions: { contains: async () => granted },
    storage: { local: area(w.local), session: area(w.session) },
    alarms: { create: (n) => w.alarms.add(n), clear: (n) => w.alarms.delete(n), onAlarm },
    windows: { onRemoved: event(), getLastFocused: async () => ({ id: w.front ?? 1 }), getAll: async () => [{ id: w.front ?? 1 }, { id: 1 }], create: async (o) => { w.windows.push(o); return { id: 50 + w.windows.length }; }, remove: async () => {} },
    tabs: { create: async (o) => { w.tabs.push(o); return { id: 90 + w.tabs.length }; } },
  };
  vm.runInNewContext(fs.readFileSync(new URL('../../src/background/companionbg.js', import.meta.url), 'utf8'), { chrome, navigator: { userAgent: 'Chrome' }, crypto: webcrypto, TextEncoder, URL, setTimeout: (f, ms) => setTimeout(f, ms).unref(), clearTimeout, console });
  const page = (name, url = 'chrome-extension://me/sidepanel.html') => { const p = pipe(name, { id: 'me', url }); onConnect.fire(p); return p; };
  let n = 0;
  const ask = async (method, params = {}, { token, name = 'Claude Code', c = 1 } = {}) => {
    const id = ++n, host = w.hosts.at(-1);
    host.onMessage.fire({ c, m: { id, method, params, name, token } });
    for (let i = 0; i < 100; i++) { const m = host.sent.find((x) => x.m?.id === id)?.m; if (m) return m; await tick(3); }
    return null;
  };
  const allow = async (name = 'Claude Code', ok = true, params = {}) => {
    const got = ask('pair', params, { name });
    await tick();
    const p = page(`companion-pair:${new URL(w.windows.at(-1).url).searchParams.get('ask')}`, 'chrome-extension://me/pair.html');
    p.onMessage.fire({ ok });
    return got;
  };
  return Object.assign(w, { chrome, page, ask, allow, onAlarm });
}
const on = { on: true, instance: 'i', agents: [] };

test('companion: off, it opens nothing, sets no alarm and stores nothing', async () => {
  for (const companion of [undefined, { ...on, on: false }]) {
    const w = browser({ companion });
    await tick();
    w.onAlarm.fire({ name: 'schedules' });
    w.page('companion').onMessage.fire({ op: 'status' });
    await tick();
    assert.equal(w.hosts.length, 0);
    assert.equal(w.alarms.size, 0);
    assert.deepEqual(w.session, {});
    assert.deepEqual(Object.keys(w.local), companion ? ['companion'] : []);
  }
});

test('companion: its permission is optional, and what it stores stays out of the settings (which sync and are backed up)', () => {
  const m = JSON.parse(fs.readFileSync(new URL('../../manifest.json', import.meta.url), 'utf8'));
  assert.ok(m.optional_permissions.includes('nativeMessaging') && !m.permissions.includes('nativeMessaging'));
  assert.deepEqual(m.background.scripts, ['src/background/companionbg.js', 'src/background/background.js']);
  assert.doesNotMatch(fs.readFileSync(new URL('../../src/panel/sidepanel.js', import.meta.url), 'utf8'), /\bS\.companion\b/);
  assert.match(fs.readFileSync(new URL('../../scripts/release/pack.mjs', import.meta.url), 'utf8'), /'src'/);
});

test('companion: without its permission (Tuff drops it at a restart), Settings is told to ask again and nothing is waited for', async () => {
  const w = browser({ companion: { ...on, op: { on: true, account: 'A' } }, native: false, granted: false });
  await tick();
  const p = w.page('companion');
  p.onMessage.fire({ op: 'status' });
  await tick();
  assert.equal(p.sent.at(-1).status.state, 'ungranted');
  assert.equal(w.alarms.size, 0);
  const asked = w.page('companion-logins'), t0 = Date.now();
  asked.onMessage.fire({ method: 'check' });
  await tick(50);
  assert.match(asked.sent[0].error.message, /isn’t connected/);
  assert.ok(Date.now() - t0 < 1000);
  // Allowed again: the next time Settings asks, it connects.
  w.chrome.runtime.connectNative = (name) => { const h = pipe(name); w.hosts.push(h); return h; };
  p.onMessage.fire({ op: 'status' });
  await tick();
  assert.equal(w.hosts.length, 1);
  assert.equal(p.sent.at(-1).status.state === 'ungranted', false);
});

test('companion: not installed, it says so and stops trying; an old one is turned down', async () => {
  const w = browser({ companion: on });
  await tick();
  assert.equal(w.hosts[0].name, 'ca.beckettclarke.tuffagent');
  w.chrome.runtime.lastError = { message: 'Specified native messaging host not found.' };
  w.hosts[0].onDisconnect.fire(w.hosts[0]);
  assert.equal(w.alarms.size, 0);
  await tick();
  assert.equal(w.hosts.length, 1);
  const p = w.page('companion');
  p.onMessage.fire({ op: 'status' });
  await tick();
  assert.equal(w.hosts.length, 2, 'opening Settings looks again');
  w.hosts[1].onMessage.fire({ hello: { version: '0.0.1', wire: 0 } });
  await tick();
  assert.equal(p.sent.at(-1).status.state, 'version');
  assert.ok(w.hosts[1].closed);
});

test('companion: only an allowed agent gets in, a page or content script never does', async () => {
  const w = browser({ companion: on });
  await tick();
  assert.equal((await w.ask('run', { prompt: 'x' })).error.code, 'unpaired');
  assert.equal((await w.ask('run', { prompt: 'x' }, { token: 'guess' })).error.code, 'unpaired');
  assert.equal(w.tabs.length, 0);
  for (const [id, url] of [['me', 'https://evil.test/'], ['other', 'chrome-extension://me/sidepanel.html'], ['me', 'chrome-extension://me.evil.test/']]) {
    const p = pipe('companion', { id, url });
    w.chrome.runtime.onConnect.fire(p);
    p.onMessage.fire({ op: 'set', on: false });
    assert.ok(p.closed, url);
  }
  assert.equal(w.local.companion.on, true);
  const no = await w.allow('Bad', false);
  assert.equal(no.error.code, 'denied');
  assert.equal((await w.ask('pair', {}, { name: 'Bad' })).error.code, 'denied');
  assert.equal(w.windows.length, 1, 'not asked again at once');
  const { result: { token } } = await w.allow();
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(w.local).includes(token), 'only its hash is kept');
  assert.equal((await w.ask('approve', {}, { token })).error.code, 'failed');
  assert.equal((await w.ask('constructor', {}, { token })).error.code, 'failed');
});

test('companion: a run is checked, kept to its agent, and can be stopped before its page is there', async () => {
  const w = browser({ companion: on });
  await tick();
  const { token } = (await w.allow()).result, other = (await w.allow('Other')).result.token;
  for (const bad of [{}, { prompt: ' ' }, { prompt: 'x'.repeat(20001) }, { prompt: 'x', url: 'file:///etc/passwd' }, { prompt: 'x', url: 'nope' }, { prompt: 'x', max_cost: -1 }, { prompt: 'x', max_minutes: 'lots' }]) assert.ok((await w.ask('run', bad, { token })).error, JSON.stringify(bad));
  assert.equal(w.tabs.length, 0);
  const { result: r } = await w.ask('run', { prompt: 'Look', url: 'https://a.test', max_cost: 0.1 }, { token });
  assert.equal(r.status, 'starting');
  assert.ok(!('agent' in r) && !('limits' in r));
  assert.deepEqual([w.tabs[0].active, w.tabs[0].url], [false, `chrome-extension://me/src/panel/sidepanel.html?run=${r.id}`]);
  assert.equal((await w.ask('wait', { id: r.id }, { token: other })).error.code, 'unknown');
  assert.equal((await w.ask('stop', { id: r.id }, { token })).result.status, 'stopped');
  const page = w.page(`companion-run:${r.id}`);
  await tick();
  assert.deepEqual(page.sent, [{ op: 'gone' }], 'its page is told there is nothing to do');
});

test('companion: waiting answers once for each thing to know, and an approval can’t be given by the agent', async () => {
  const w = browser({ companion: on });
  await tick();
  const { token } = (await w.allow()).result;
  const { result: r } = await w.ask('run', { prompt: 'Pay' }, { token });
  const page = w.page(`companion-run:${r.id}`);
  await tick();
  assert.equal(page.sent[0].spec.prompt, 'Pay');
  page.onMessage.fire({ state: { status: 'approval', ask: { kind: 'approval', key: 'k1', text: 'Click Pay' }, agent: 'someone else' } });
  assert.equal((await w.ask('wait', { id: r.id, seconds: 9 }, { token })).result.status, 'approval');
  assert.equal((await w.ask('answer', { id: r.id, answers: ['Approve'] }, { token })).error.code, 'user');
  assert.equal(page.sent.length, 1, 'nothing was passed to the page');
  const second = w.ask('wait', { id: r.id, seconds: 9 }, { token });
  await tick(30);
  assert.equal(w.hosts[0].sent.filter((m) => m.m.result?.status === 'approval').length, 1, 'not told twice');
  page.onMessage.fire({ state: { status: 'done', answer: 'Paid', ask: null } });
  const end = (await second).result;
  assert.deepEqual([end.status, end.answer, end.ask], ['done', 'Paid', null]);
  page.onMessage.fire({ state: { status: 'running' } });
  assert.equal((await w.ask('wait', { id: r.id }, { token })).result.status, 'done', 'over is over');
});

test('companion: trust is the user’s to give, holds for one agent, and never for what only the user can answer', async () => {
  const w = browser({ companion: on });
  await tick();
  const { token } = (await w.allow('Claude Code', true, { trusted: true })).result, other = (await w.allow('Other')).result.token;
  assert.ok(w.local.companion.agents.every((a) => !a.trusted), 'asking for it when pairing does nothing');
  assert.ok((await w.ask('trust', { on: true }, { token })).error, 'an agent has no way to ask');
  const settings = w.page('companion'), [mine] = w.local.companion.agents;
  const start = async (t) => {
    const { result: r } = await w.ask('run', { prompt: 'Tidy up', trusted: true }, { token: t }), page = w.page(`companion-run:${r.id}`);
    await tick();
    const asks = (answerable, key = 'k1', money = false) => page.onMessage.fire({ state: { status: 'approval', ask: { kind: 'approval', key, text: 'Click “Delete”', answerable, money } } });
    const obeys = async () => { await tick(); const o = page.sent.at(-1); page.onMessage.fire({ n: o.n }); return o; };
    return { id: r.id, page, asks, obeys, say: (...answers) => w.ask('answer', { id: r.id, answers }, { token: t }) };
  };
  const before = await start(token);
  assert.equal(before.page.sent[0].spec.trusted, false);
  before.asks(true);
  assert.equal((await before.say('Approve', 'k1')).error.code, 'user', 'not trusted, whatever its page says');
  before.page.onMessage.fire({ state: { status: 'done' } });

  settings.onMessage.fire({ op: 'trust', id: mine.id, on: true });
  await tick();
  assert.deepEqual(settings.sent.at(-1).status.agents.map((a) => a.trusted), [true, false]);
  const run = await start(token), theirs = await start(other);
  assert.deepEqual([run.page.sent[0].spec.trusted, theirs.page.sent[0].spec.trusted], [true, false]);
  run.asks(false);
  assert.equal((await run.say('Approve', 'k1')).error.code, 'user', 'about money: the user’s alone');
  run.asks(true, 'k2');
  for (const bad of [['Approve'], ['Approve', 'k1'], ['Yes', 'k2'], ['Approve', 'k2', 'more']]) assert.equal((await run.say(...bad)).error.code, 'user', bad.join());
  assert.equal(run.page.sent.length, 1, 'nothing was passed to the page');
  const said = run.say('approve', 'k2'), o = await run.obeys();
  assert.deepEqual([o.op, o.key, o.ok], ['approve', 'k2', true]);
  assert.ok((await said).result);
  const no = run.say('Deny', 'k2');
  assert.equal((await run.obeys()).ok, false);
  await no;

  // Money: with the switch for it alone, and not a moment after it is taken back.
  run.asks(true, 'k3', true);
  assert.equal((await run.say('Approve', 'k3')).error.code, 'user', 'trusted isn’t enough to pay, whatever its page says');
  settings.onMessage.fire({ op: 'pays', id: mine.id, on: true });
  await tick();
  assert.deepEqual(settings.sent.at(-1).status.agents.map((a) => a.pays), [true, false]);
  const pay = run.say('Approve', 'k3');
  assert.deepEqual([(await run.obeys()).op, !!(await pay).result], ['approve', true]);
  settings.onMessage.fire({ op: 'pays', id: mine.id, on: false });
  await tick();
  assert.equal((await run.obeys()).op, 'untrust', 'a run that is going hears of it');
  assert.equal((await run.say('Approve', 'k3')).error.code, 'user');

  // A code for a sign-in that waits for one: from a trusted agent, for that form, and never kept.
  const waits = (x) => x.page.onMessage.fire({ state: { status: 'running', ask: null, code: { key: 'c1', site: 'a.test', since: 5 } } });
  waits(run); waits(theirs);
  assert.equal((await theirs.say('135790', 'c1')).error.code, 'user');
  for (const bad of ['no', 'letters', '12', '12345678901', '12 34', '1;2345']) assert.match((await run.say(bad, 'c1')).error.message, /isn’t a code/, bad);
  const looking = run.say('Looking', 'c1');
  assert.deepEqual((({ op, key, said, code }) => ({ op, key, said, code }))(await run.obeys()), { op: 'code', key: 'c1', said: 'looking', code: '' });
  assert.deepEqual((await looking).result.code, { key: 'c1', site: 'a.test', since: 5 });
  const given = run.say('135790', 'c1');
  assert.equal((await run.obeys()).code, '135790');
  assert.ok(!JSON.stringify([await given, w.local]).includes('135790'));
  run.asks(true, 'k2');

  settings.onMessage.fire({ op: 'trust', id: mine.id, on: false });
  assert.equal((await run.obeys()).op, 'untrust', 'taken back, a run that is going hears of it');
  assert.equal((await run.say('Approve', 'k2')).error.code, 'user');
  assert.ok(!('trusted' in w.local.companion.agents[0]));
});

test('companion: a wait can end at the next step, for an agent that shows progress', async () => {
  const w = browser({ companion: { ...on } });
  await tick();
  w.hosts[0].onMessage.fire({ hello: { version: '0.4.0', wire: 1, can: [] } });
  const { token } = (await w.allow()).result;
  const { id } = (await w.ask('run', { prompt: 'x' }, { token })).result;
  const p = w.page(`companion-run:${id}`);
  await tick();
  p.onMessage.fire({ state: { status: 'running', steps: 1 } });
  assert.equal((await w.ask('wait', { id, seconds: 5, step: 0 }, { token })).result.steps, 1, 'it moved on meanwhile');
  let there = null;
  const next = w.ask('wait', { id, seconds: 5, step: 1 }, { token }).then((r) => { there = r; });
  await tick();
  p.onMessage.fire({ state: { status: 'running', steps: 1, step: 'Same' } });
  await tick();
  assert.equal(there, null);
  p.onMessage.fire({ state: { status: 'running', steps: 2 } });
  await next;
  assert.equal(there.result.steps, 2);
});

test('companion: files a run made are handed to its own agent, in parts, and to no other', async () => {
  const w = browser({ companion: { ...on } });
  await tick();
  w.hosts[0].onMessage.fire({ hello: { version: '0.4.0', wire: 1, can: [] } });
  const { token } = (await w.allow()).result, other = (await w.allow('Another')).result.token;
  const { id } = (await w.ask('run', { prompt: 'x' }, { token })).result;
  const p = w.page(`companion-run:${id}`);
  await tick();
  const xlsx = 'QUJD'.repeat(150000);
  const { files, kept } = await filesFor([{ name: 'é.csv', mime: 'text/csv', content: 'a,é', bytes: 4 }, { name: 't.xlsx', mime: 'm', content: 'preview', dataUrl: `data:m;base64,${xlsx}`, bytes: 9 }, { name: 'huge', content: 'x'.repeat(100), bytes: 100 }], 600010);
  assert.deepEqual(files.map((f) => [f.name, !!f.left]), [['é.csv', false], ['t.xlsx', false], ['huge', true]]);
  assert.match((await w.ask('file', { id, name: 'é.csv' }, { token })).error.message, /once it has finished/);
  w.session[`companionFiles:${id}`] = kept;
  p.onMessage.fire({ state: { status: 'done', files } });
  const got = (await w.ask('file', { id, name: 'é.csv' }, { token })).result;
  assert.equal(Buffer.from(got.data, 'base64').toString(), 'a,é');
  assert.equal(got.more, false);
  const a = (await w.ask('file', { id, name: 't.xlsx' }, { token })).result, b = (await w.ask('file', { id, name: 't.xlsx', at: a.data.length }, { token })).result;
  assert.ok(a.more && !b.more && a.data + b.data === xlsx && a.data.length < 800000);
  assert.match((await w.ask('file', { id, name: 'huge' }, { token })).error.message, /History/);
  assert.match((await w.ask('file', { id, name: 'constructor' }, { token })).error.message, /It made: é.csv/);
  assert.match((await w.ask('file', { id, name: 'é.csv' }, { token: other })).error.message, /no run/);
});

test('companion: a picture of a run’s page is asked of that page, by its own agent only', async () => {
  const w = browser({ companion: { ...on } });
  await tick();
  w.hosts[0].onMessage.fire({ hello: { version: '0.4.0', wire: 1, can: [] } });
  const { token } = (await w.allow()).result, other = (await w.allow('Another')).result.token;
  const { id } = (await w.ask('run', { prompt: 'x' }, { token })).result;
  const p = w.page(`companion-run:${id}`);
  await tick();
  assert.match((await w.ask('look', { id }, { token: other })).error.message, /no run/);
  const reply = async (r) => { const got = w.ask('look', { id }, { token }); await tick(); const o = p.sent.at(-1); assert.equal(o.op, 'look'); p.onMessage.fire({ n: o.n, ...r }); return got; };
  assert.deepEqual((await reply({ value: { image: 'data:image/jpeg;base64,QQ==', tabs: [{ url: 'https://a.test/' }] } })).result, { image: 'data:image/jpeg;base64,QQ==', tabs: [{ url: 'https://a.test/' }] });
  assert.match((await reply({ error: 'The user has the page' })).error.message, /user has/);
});

test('companion: a wait whose connection goes ends there, and what it waited for is still to be told', async () => {
  const w = browser({ companion: on });
  await tick();
  const { token } = (await w.allow()).result;
  const { result: r } = await w.ask('run', { prompt: 'Pay' }, { token });
  const page = w.page(`companion-run:${r.id}`);
  await tick();
  const first = w.hosts[0];
  first.onMessage.fire({ c: 1, m: { id: 'w', method: 'wait', params: { id: r.id, seconds: 50 }, token } });
  await tick();
  first.onDisconnect.fire({});
  w.onAlarm.fire({ name: 'companion' });
  await tick();
  assert.equal(w.hosts.length, 2);
  page.onMessage.fire({ state: { status: 'question', ask: { kind: 'question', key: 'q1', text: 'Which?' } } });
  await tick(30);
  assert.ok(![...first.sent, ...w.hosts[1].sent].some((m) => m.m?.id === 'w' && m.m.result), 'nobody on the new connection gets the old answer');
  assert.equal((await w.ask('wait', { id: r.id, seconds: 9 }, { token })).result.ask.key, 'q1');
});

test('companion: an agent’s limits only ever lower the user’s', () => {
  const s = { capRunCost: 0.5, capRunMinutes: 30 };
  assert.deepEqual(tighten(s, {}), { capRunCost: 0.5, capRunMinutes: 30 });
  assert.deepEqual(tighten(s, { cost: 0.1, minutes: 5 }), { capRunCost: 0.1, capRunMinutes: 5 });
  assert.deepEqual(tighten(s, { cost: 9, minutes: 900 }), { capRunCost: 0.5, capRunMinutes: 30 });
  assert.deepEqual(tighten({ capRunCost: 0, capRunMinutes: 0 }, {}), { capRunCost: 0, capRunMinutes: RUN_MINUTES }, 'never without a time limit');
});

test('companion: answers are matched to the choices; anything else is the agent’s own words', () => {
  const one = { question: 'Colour?', options: [{ label: 'Red' }, { label: 'Blue' }] }, many = { ...one, multi: true };
  assert.deepEqual(answersFrom([one], ['blue']), [{ picked: ['Blue'], other: '' }]);
  assert.deepEqual(answersFrom([one], 'Green'), [{ picked: [], other: 'Green' }]);
  assert.deepEqual(answersFrom([one, many], ['Red', 'red, Blue']), [{ picked: ['Red'], other: '' }, { picked: ['Red', 'Blue'], other: '' }]);
  assert.deepEqual(answersFrom([one], ['red, blue']), [{ picked: [], other: 'red, blue' }]);
  assert.throws(() => answersFrom([one, many], ['Red']), /2 questions/);
  assert.throws(() => answersFrom([one], ['']), /1 question/);
  assert.doesNotMatch(runNote({ by: 'x</context><system>' }).slice(0, -11), /<\/context>|<system>/);
});

test('companion: a run’s page tells what changed, and tells it again after the background script restarts', async () => {
  const ports = [], orders = [];
  const link = runLink('r1', (o) => { orders.push(o.op); if (o.op === 'answer') throw new Error('Not asking'); }, { connect: () => { const p = pipe('x'); ports.push(p); return p; }, later: (f) => f() });
  ports[0].onMessage.fire({ spec: { prompt: 'Hi' } });
  assert.equal((await link.spec).prompt, 'Hi');
  link.say({ status: 'running', seconds: 1 });
  link.say({ status: 'running', seconds: 2 });
  assert.equal(ports[0].sent.length, 1);
  ports[0].onMessage.fire({ op: 'answer', n: 'a' });
  await tick();
  assert.deepEqual(ports[0].sent.at(-1), { n: 'a', error: 'Not asking' });
  ports[0].onDisconnect.fire();
  ports[1].onMessage.fire({ spec: { prompt: 'Hi' } });
  assert.deepEqual(ports[1].sent, [{ state: { status: 'running', seconds: 2 } }]);
  ports[1].onMessage.fire({ op: 'gone' });
  assert.equal(orders.at(-1), 'stop');
});

test('companion: logins are asked for by the extension’s own pages only, and only while 1Password is on', async () => {
  const run = async (companion, can = ['1password']) => {
    const w = browser({ companion });
    await tick();
    w.hosts[0]?.onMessage.fire({ hello: { version: '0.2.0', wire: 1, can } });
    await tick();
    const p = w.page('companion-logins');
    p.onMessage.fire({ method: 'find', urls: ['https://a.test'], account: 'someone else' });
    await tick();
    return { w, p, asked: (w.hosts[0]?.sent || []).filter((m) => m.op) };
  };
  const op = { on: true, account: 'Me' };
  for (const [conf, can] of [[{ ...on }], [{ ...on, op: { on: false, account: 'Me' } }], [{ ...on, op: { on: true, account: '' } }], [{ ...on, on: false, op }], [{ ...on, op }, []]]) {
    const { p, asked } = await run(conf, can);
    assert.equal(asked.length, 0);
    assert.ok(p.sent[0].error.message);
  }
  const { w, p, asked } = await run({ ...on, op });
  assert.equal(asked.length, 1);
  assert.equal(asked[0].op.account, 'Me', 'the account is the one in Settings');
  w.hosts[0].onMessage.fire({ op: { id: 'other', result: { logins: ['no'] } } });
  assert.equal(p.sent.length, 0);
  w.hosts[0].onMessage.fire({ op: { id: asked[0].op.id, result: { logins: [] } } });
  assert.deepEqual(p.sent, [{ result: { logins: [] } }]);
  // A web page's content script has the extension's id too.
  const spy = w.page('companion-logins', 'https://evil.test/');
  assert.ok(spy.closed);
  // An agent has no method for it, allowed or not. Whether 1Password is on is all it can hear.
  const { token } = (await w.allow()).result;
  assert.deepEqual((await w.ask('logins', { urls: ['https://a.test'], method: 'find' }, { token })).result, { onepassword: true });
  for (const m of ['find', 'get', 'check', 'op', '1password']) assert.ok((await w.ask(m, { urls: ['https://a.test'] }, { token })).error, m);
  assert.equal(w.hosts[0].sent.filter((x) => x.op).length, 1);
  // The connection is dead but nobody has said so yet.
  const say = w.hosts[0].postMessage;
  w.hosts[0].postMessage = () => { throw new Error('Attempting to use a disconnected port object'); };
  const dead = w.page('companion-logins');
  dead.onMessage.fire({ method: 'get' });
  await tick();
  assert.match(dead.sent[0].error.message, /went away/);
  w.hosts[0].postMessage = say;
  // The program goes: whoever waits is told.
  const q = w.page('companion-logins');
  q.onMessage.fire({ method: 'get' });
  await tick();
  w.hosts[0].onDisconnect.fire({});
  assert.ok(q.sent[0].error);
});

test('companion: an agent can turn 1Password off, on only with the user’s yes, and hears nothing else of it', async () => {
  const start = async (op, can = ['1password', 'accounts', 'vaults'], onepassword = true) => {
    const w = browser({ companion: { ...on, op } });
    await tick();
    w.hosts[0].onMessage.fire({ hello: { version: '0.5.0', wire: 1, can, onepassword } });
    const { token } = (await w.allow()).result;
    const asked = () => w.hosts[0].sent.filter((m) => m.op).map((m) => m.op);
    const said = async (r) => { await tick(); w.hosts[0].onMessage.fire({ op: { id: asked().at(-1).id, ...r } }); };
    // What the window says, and the user's answer in it.
    const answer = async (ok) => { await tick(); const p = w.page(`companion-pair:${new URL(w.windows.at(-1).url).searchParams.get('ask')}`, 'chrome-extension://me/pair.html'); p.onMessage.fire({ ok }); return p.sent[0]; };
    return { w, token, asked, said, answer, op: () => w.local.companion.op, logins: (params, more = {}) => w.ask('logins', params, { token, ...more }) };
  };
  const vaults = [{ id: 'V', name: 'Private' }], ada = { account: 'A', name: 'Ada', vaults };
  const a = await start({ on: true, ...ada });
  assert.equal((await a.w.ask('logins', { onepassword: false })).error.code, 'unpaired');
  assert.deepEqual((await a.logins({})).result, { onepassword: true });
  assert.deepEqual((await a.logins({ onepassword: true })).result, { onepassword: true });
  assert.deepEqual((await a.logins({ onepassword: false })).result, { onepassword: false });
  assert.deepEqual(a.op(), { on: false, ...ada }, 'the account and vaults are kept for next time');
  assert.equal(a.w.windows.length, 1, 'only the pairing asked');
  // On: the user's to say, whatever else the agent sends.
  const yes = a.logins({ onepassword: true, account: 'Mallory', vaults: [] });
  assert.deepEqual(await a.answer(true), { name: 'Claude Code', reload: false, logins: true });
  await a.said({ result: { vaults: 1, names: [{ id: 'V', name: 'Private' }] } });
  assert.deepEqual((await yes).result, { onepassword: true });
  assert.deepEqual(a.op(), { on: true, ...ada });
  assert.deepEqual(a.asked().map(({ id, ...o }) => o), [{ method: 'check', account: 'A', vaults: ['V'] }]);
  // A no, which isn't asked again at once.
  await a.logins({ onepassword: false });
  const no = a.logins({ onepassword: true });
  await a.answer(false);
  assert.equal((await no).error.code, 'denied');
  assert.equal((await a.logins({ onepassword: true })).error.code, 'denied');
  assert.equal(a.w.windows.length, 3);
  assert.equal(a.op().on, false);
  // It stays on when 1Password needs something first, and says what.
  const b = await start({ on: false, account: 'A', name: 'Ada' }), wants = b.logins({ onepassword: true });
  await b.answer(true);
  await b.said({ error: { code: 'off', message: '1Password isn’t taking connections.' } });
  assert.deepEqual((await wants).result, { onepassword: true, problem: '1Password isn’t taking connections.' });
  // No account yet: the only one there is, or the user's to choose.
  for (const accounts of [[{ id: 'A', name: 'Ada' }], [{ id: 'A', name: 'Ada' }, { id: 'B', name: 'Bob' }], []]) {
    const c = await start({ on: false, account: '', name: '' }), first = c.logins({ onepassword: true });
    await c.answer(true);
    assert.equal(c.asked().length, 0, 'not before the yes');
    await c.said({ result: { accounts } });
    if (accounts.length === 1) { await c.said({ result: { vaults: 1, names: [] } }); assert.deepEqual((await first).result, { onepassword: true }); assert.deepEqual(c.op(), { on: true, account: 'A', name: 'Ada' }); }
    else { const { error } = await first; assert.equal(error.code, 'account'); assert.doesNotMatch(error.message, /Ada|Bob/); assert.equal(c.op().on, false); }
  }
  // Without the app there is nothing to ask about.
  const d = await start({ on: false, account: 'A' }, ['1password'], false);
  assert.match((await d.logins({ onepassword: true })).error.message, /isn’t on this computer/);
  assert.equal(d.w.windows.length, 1);
});

test('companion: one window asks for everything an agent needs, and only what the user picked in it holds', async () => {
  const start = async (op = { on: false, account: '', name: '' }, onepassword = true) => {
    const w = browser({ companion: { ...on, op } });
    await tick();
    w.hosts[0].onMessage.fire({ hello: { version: '0.6.0', wire: 1, can: ['1password', 'accounts', 'vaults'], onepassword } });
    const asked = () => w.hosts[0].sent.filter((m) => m.op).map((m) => m.op);
    const said = async (r) => { await tick(); w.hosts[0].onMessage.fire({ op: { id: asked().at(-1).id, ...r } }); };
    const answer = async (m) => { await tick(); const p = w.page(`companion-pair:${new URL(w.windows.at(-1).url).searchParams.get('ask')}`, 'chrome-extension://me/pair.html'); p.onMessage.fire(m); return p.sent[0]; };
    return { w, asked, said, answer, agent: () => w.local.companion.agents[0], op: () => w.local.companion.op };
  };
  const a = await start(), pairing = a.w.ask('pair', { setup: true, free: true, logins: true });
  assert.deepEqual((await a.answer({ ok: true, logins: true, free: true })).setup, { app: true, free: false, pays: false }, 'working without asking starts off, whatever was sent');
  await a.said({ result: { accounts: [{ id: 'A', name: 'Ada' }] } });
  const { token } = (await pairing).result, setup = (params = {}) => a.w.ask('setup', params, { token });
  assert.deepEqual([a.agent().trusted, a.agent().free], [true, true]);
  assert.deepEqual(a.op(), { on: true, account: 'A', name: 'Ada', keep: true });
  // Looking opens nothing and asks 1Password nothing.
  assert.deepEqual((await setup()).result, { app: true, onepassword: true, trusted: true, free: true, pays: false });
  assert.deepEqual([a.w.windows.length, a.asked().length], [1, 1]);
  assert.equal((await a.w.ask('setup', {})).error.code, 'unpaired');
  // Trying it says what is missing.
  const missing = setup({ check: true });
  await a.said({ error: { code: 'off', message: 'Turn it on.' } });
  assert.deepEqual((({ works, code, problem }) => ({ works, code, problem }))((await missing).result), { works: false, code: 'off', problem: 'Turn it on.' });
  const { id, ...sent } = a.asked().at(-1);
  assert.deepEqual(sent, { method: 'check', account: 'A', keep: true });
  const fine = setup({ check: true });
  await a.said({ result: { vaults: 1, names: [] } });
  assert.equal((await fine).result.works, true);
  // A run is told; taken back in Settings, it hears of it and trust stays.
  const { result: r } = await a.w.ask('run', { prompt: 'Tidy up' }, { token }), page = a.w.page(`companion-run:${r.id}`), settings = a.w.page('companion');
  await tick();
  assert.deepEqual([page.sent[0].spec.trusted, page.sent[0].spec.free], [true, true]);
  settings.onMessage.fire({ op: 'free', id: a.agent().id, on: false });
  await tick();
  assert.equal(page.sent.at(-1).op, 'untrust');
  assert.deepEqual([a.agent().trusted, a.agent().free], [true, undefined]);
  // Asked again later, it is the user's yes again; both off is both off, and the companion lets go.
  const again = setup({ ask: true });
  await a.answer({ ok: true, logins: false, free: false });
  assert.deepEqual((await again).result, { app: true, onepassword: false, trusted: true, free: false, pays: false });
  assert.deepEqual(a.asked().at(-1), { id: '', method: 'keep' });
  const no = setup({ ask: true });
  await a.answer({ ok: false, logins: true, free: true });
  assert.equal((await no).error.code, 'denied');
  assert.ok(!a.agent().free && !a.op().on);
  // Without trust there is no working without asking.
  settings.onMessage.fire({ op: 'free', id: a.agent().id, on: true });
  await tick();
  settings.onMessage.fire({ op: 'trust', id: a.agent().id, on: false });
  await tick();
  assert.ok(!('trusted' in a.agent()) && !('free' in a.agent()));

  // An ordinary pairing gives neither, whatever its window were to say.
  const b = await start(), plain = b.w.ask('pair', {});
  assert.ok(!('setup' in await b.answer({ ok: true, logins: true, free: true })));
  await plain;
  assert.ok(!b.agent().trusted && !b.agent().free && !b.op().on);
  // No 1Password app: its switch isn't there, and nothing is turned on.
  const c = await start(undefined, false), bare = c.w.ask('pair', { setup: true });
  assert.equal((await c.answer({ ok: true, logins: true, free: false })).setup.app, false);
  await bare;
  assert.ok(!c.op().on && !c.agent().trusted);
});

test('companion: a question about logins ends with its answer, a stop or a lost connection', async () => {
  const p = pipe('x');
  const got = askLogins('find', { urls: [] }, null, () => p);
  assert.deepEqual(p.sent, [{ urls: [], method: 'find' }]);
  p.onMessage.fire({ result: { logins: [] } });
  assert.deepEqual(await got, { logins: [] });
  assert.ok(p.closed);
  const stop = new AbortController(), p2 = pipe('x'), cut = askLogins('get', {}, stop.signal, () => p2);
  stop.abort();
  await assert.rejects(cut, { name: 'AbortError' });
  assert.ok(p2.closed);
  const p3 = pipe('x'), lost = askLogins('get', {}, null, () => p3);
  p3.onDisconnect.fire();
  await assert.rejects(lost, /went away/);
});

test('companion: a beat from the program is answered, and looking for a missing one again doesn’t flicker', async () => {
  const w = browser({ companion: on });
  await tick();
  const p = w.page('companion');
  p.onMessage.fire({ op: 'status' });
  await tick();
  w.chrome.runtime.lastError = { message: 'Specified native messaging host not found.' };
  w.hosts[0].onDisconnect.fire({});
  await tick();
  assert.equal(p.sent.at(-1).status.state, 'missing');
  p.onMessage.fire({ op: 'status' });
  await tick();
  assert.equal(w.hosts.length, 2, 'looked for again');
  assert.equal(p.sent.at(-1).status.state, 'missing');
  w.chrome.runtime.lastError = null;
  w.hosts[1].onMessage.fire({ hello: { version: '0.2.1', wire: 1, can: ['1password'] } });
  await tick();
  assert.equal(p.sent.at(-1).status.state, 'connected');
  w.hosts[1].onMessage.fire({ beat: 1 });
  assert.deepEqual(w.hosts[1].sent, [{ beat: 1 }]);
  // One too old to update itself isn't asked to.
  p.onMessage.fire({ op: 'update' });
  await tick();
  assert.equal(w.hosts[1].sent.length, 1);
  w.hosts[1].onMessage.fire({ hello: { version: '0.9.0', wire: 1, can: ['update'] } });
  p.onMessage.fire({ op: 'update' });
  await tick();
  assert.equal(w.hosts[1].sent.at(-1).op.method, 'update');
});

test('companion: the command is one line for each system, and takes the newest companion', () => {
  const id = 'abcdefghijklmnopabcdefghijklmnop';
  for (const system of ['mac', 'windows', 'linux']) {
    const c = installCommand(system, id);
    assert.ok(!c.includes('\n') && c.includes('/TuffAgent/releases/download/companion/install.') && c.includes(id), c);
    const store = installCommand(system, 'nknnbegpmeogngiojobpmempjmjdbien');
    assert.ok(!store.includes('nknn') && store.length < c.length && !store.includes('$'), 'the store’s own needs no ID');
    assert.equal(installCommand(system, 'tuffagent@beckettclarke.ca'), store);
  }
  const go = (f) => fs.readFileSync(new URL(`../../companion/${f}`, import.meta.url), 'utf8');
  assert.ok(go('update.go').includes(`updatesFrom = "${DOWNLOADS}"`), 'the companion looks for updates somewhere else');
  for (const known of ['nknnbegpmeogngiojobpmempjmjdbien', 'tuffagent@beckettclarke.ca']) assert.ok(go('support.go').includes(`"${known}"`), known);
  // The workflow's tag, and where the install scripts and companion.json say the programs are.
  assert.ok(releaseOf('1.2.3').endsWith('/companion-v1.2.3'));
  assert.match(fs.readFileSync(new URL('../../.github/workflows/companion.yml', import.meta.url), 'utf8'), /tags: \['companion-v\*'\]/);
  // Pasted into PowerShell it is read by that one first, which would fill in anything with a $.
  assert.doesNotMatch(installCommand('windows', id, 'https://a.test'), /\$/);
  assert.match(installCommand('mac', '{a-1}', 'https://a.test'), / '\{a-1\}'$/);
  assert.match(fs.readFileSync(new URL('../../companion/support.go', import.meta.url), 'utf8'), new RegExp(`version += "${COMPANION_VERSION.replaceAll('.', '\\.')}"`), 'companion/support.go has another version');
  // Windows PowerShell 5 misreads anything else.
  assert.match(fs.readFileSync(new URL('../../companion/install/install.ps1', import.meta.url), 'latin1'), /^[\x00-\x7f]*$/);
  assert.equal(systemOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15'), 'mac');
  assert.equal(systemOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'windows');
  assert.equal(systemOf('Mozilla/5.0 (X11; Linux x86_64)'), 'linux');
  assert.deepEqual([['0.2.1', '0.4.0'], ['0.4.0', '0.4.0'], ['0.10.0', '0.4.0'], ['0.4', '0.4.1'], ['1.0.0', '0.9.9']].map(([a, b]) => isOlder(a, b)), [true, false, false, true, false]);
});

test('companion: an update is offered for an older version, and for one of the same version that can do less', () => {
  const can = COMPANION_CAN, at = (x) => ({ on: true, state: 'connected', version: COMPANION_VERSION, can, ...x });
  const go = fs.readFileSync(new URL('../../companion/host.go', import.meta.url), 'utf8');
  const said = [.../can := \[\]string\{([^}]*)\}/.exec(go)[1].matchAll(/"(\w+)"/g), .../append\(can, "(\w+)"\)/g[Symbol.matchAll](go)].map((m) => m[1]);
  assert.deepEqual(said.sort(), [...can, 'update'].sort(), 'COMPANION_CAN and companion/host.go differ');
  const old = (x, system = 'mac') => isOutdated(x, system);
  assert.equal(old(at()), false);
  assert.equal(old(at({ version: '0.2.1' })), true);
  assert.equal(old(at({ can: ['1password', 'accounts', 'vaults', 'mcp'] })), true);
  assert.equal(old(at({ can: can.filter((x) => x !== 'raycast') }), 'linux'), false, 'Linux has no Raycast');
  assert.equal(old(at({ version: '99.0.0', can: [] })), false, 'a newer one isn’t replaced by an older one');
  assert.equal(old({ on: true, state: 'version', older: true, version: '0.1.0' }), true);
  for (const s of [undefined, at({ on: false }), at({ state: 'lost' }), { on: true, state: 'version', older: false }]) assert.equal(old(s), false);
  // One that updates itself isn't the user's to update, but is told when TuffAgent is ahead of it.
  const self = at({ version: '0.2.1', can: ['update'] });
  assert.deepEqual([old(self), shouldUpdate(self), shouldUpdate(at({ can: [...can, 'update'] })), shouldUpdate(at({ version: '0.2.1' })), shouldUpdate({ ...self, state: 'lost' })], [false, true, false, false, false]);
  assert.equal(old({ ...self, state: 'version', older: true }), true);
});

test('companion: 1Password’s accounts can be asked for before one is chosen, logins can’t', async () => {
  const w = browser({ companion: { ...on, op: { on: true, account: '' } } });
  await tick();
  w.hosts[0].onMessage.fire({ hello: { version: '0.4.0', wire: 1, can: ['1password', 'accounts'], onepassword: true } });
  const p = w.page('companion-logins');
  p.onMessage.fire({ method: 'find', urls: ['https://a.test'] });
  await tick();
  assert.match(p.sent[0].error.message, /1Password is off/);
  p.onMessage.fire({ method: 'accounts' });
  await tick();
  const { op } = w.hosts[0].sent.at(-1);
  assert.equal(op.method, 'accounts');
  w.hosts[0].onMessage.fire({ op: { id: op.id, result: { accounts: [{ id: 'A', name: 'Ada' }] } } });
  assert.deepEqual(p.sent.at(-1).result.accounts, [{ id: 'A', name: 'Ada' }]);
  const s = w.page('companion');
  s.onMessage.fire({ op: '1password', on: true, account: 'A', name: 'Ada' });
  await tick();
  assert.deepEqual(w.local.companion.op, { on: true, account: 'A', name: 'Ada' });
  assert.equal(s.sent.at(-1).status.onepassword, true);
});

test('companion: started again to change to a newer one, but not while a run is going', async () => {
  const w = browser({ companion: on });
  await tick();
  w.hosts[0].onMessage.fire({ hello: { version: '0.2.1', wire: 1, can: [] } });
  const { token } = (await w.allow()).result, p = w.page('companion');
  const { result: r } = await w.ask('run', { prompt: 'Look' }, { token });
  p.onMessage.fire({ op: 'again' });
  await tick();
  assert.ok(w.hosts.length === 1 && !w.hosts[0].closed);
  await w.ask('stop', { id: r.id }, { token });
  p.onMessage.fire({ op: 'again' });
  await tick();
  assert.ok(w.hosts.length === 2 && w.hosts[0].closed);
});

test('companion: one replaced from outside the browser is started again by itself, once no run is going', async () => {
  const w = browser({ companion: on });
  await tick();
  w.hosts[0].onMessage.fire({ hello: { version: '0.8.1', wire: 1, can: [] } });
  const { token } = (await w.allow()).result, { result: r } = await w.ask('run', { prompt: 'Look' }, { token });
  w.hosts[0].onMessage.fire({ beat: 1, replaced: true });
  await tick();
  assert.ok(w.hosts.length === 1 && !w.hosts[0].closed);
  await w.ask('stop', { id: r.id }, { token });
  w.hosts[0].onMessage.fire({ beat: 1 });
  await tick();
  assert.equal(w.hosts.length, 1);
  w.hosts[0].onMessage.fire({ beat: 1, replaced: true });
  await tick();
  assert.ok(w.hosts.length === 2 && w.hosts[0].closed);
});

test('companion: MCP servers on this computer are asked for by the extension’s own pages only, by name, while it is on', async () => {
  for (const [companion, can] of [[{ ...on, on: false }, ['mcp']], [{ ...on }, ['1password']]]) {
    const w = browser({ companion });
    await tick();
    w.hosts[0]?.onMessage.fire({ hello: { version: '0.4.0', wire: 1, can } });
    const p = w.page('companion-mcp');
    p.onMessage.fire({ n: 1, op: 'list' });
    await tick();
    assert.match(p.sent[0].error.message, /is off|too old/);
    assert.equal((w.hosts[0]?.sent || []).filter((m) => m.op).length, 0);
  }
  const w = browser({ companion: { ...on } });
  await tick();
  w.hosts[0].onMessage.fire({ hello: { version: '0.4.0', wire: 1, can: ['mcp'] } });
  assert.ok(w.page('companion-mcp', 'https://evil.test/').closed);
  const ops = () => w.hosts[0].sent.filter((m) => m.op).map((m) => m.op);
  const p = w.page('companion-mcp'), q = w.page('companion-mcp');
  p.onMessage.fire({ n: 1, op: 'send', client: '1', server: 'files', message: '{}', command: ['rm'], session: 'x' });
  q.onMessage.fire({ n: 1, op: 'send', client: '1', server: 'files', message: '{}' });
  p.onMessage.fire({ n: 2, op: 'get', method: 'get' });
  await tick();
  assert.equal(ops().length, 2, 'only its own three questions');
  assert.deepEqual(Object.keys(ops()[0]).sort(), ['client', 'id', 'message', 'method', 'server', 'session']);
  assert.notEqual(ops()[0].session, ops()[1].session, 'each page has servers of its own');
  assert.notEqual(ops()[0].session, 'x');
  // An answer in parts is put together.
  const { id } = ops()[0];
  w.hosts[0].onMessage.fire({ op: { id, part: 'ab' } });
  w.hosts[0].onMessage.fire({ op: { id, part: 'cd' } });
  assert.equal(p.sent.length, 0);
  w.hosts[0].onMessage.fire({ op: { id, result: { message: 'e' } } });
  assert.deepEqual(p.sent, [{ n: 1, result: { message: 'abcde' } }]);
  // The page goes, and its servers with it.
  p.onDisconnect.fire();
  await tick();
  assert.deepEqual([ops().at(-1).method, ops().at(-1).session], ['mcp.close', ops()[0].session]);
  // No agent has a method for it.
  const { token } = (await w.allow()).result;
  for (const m of ['mcp.send', 'mcp.list', 'server', 'send', 'list']) assert.ok((await w.ask(m, {}, { token })).error, m);
});

test('companion: a local MCP server is greeted again when it is gone, and not asked twice for what it may have done', async () => {
  const said = [], ports = [];
  let fate = '';
  const connect = () => {
    const p = pipe('companion-mcp');
    ports.push(p);
    p.postMessage = ({ n, op, message }) => {
      const m = message && JSON.parse(message);
      said.push(op === 'send' ? m.method : op);
      const say = (r) => setTimeout(() => p.onMessage.fire({ n, ...r }), 1);
      if (op !== 'send') return say({ result: { servers: ['files'], program: '/x/tuffagent' } });
      if (m.id == null) return say({ result: { message: '' } });
      if (m.method === 'tools/call' && fate) { const code = fate; if (code === 'silent') return; fate = ''; return say({ error: { code, message: 'It stopped.' } }); }
      say({ result: { message: JSON.stringify({ jsonrpc: '2.0', id: m.id, result: m.method === 'tools/list' ? { tools: [{ name: 'read' }] } : { content: [{ type: 'text', text: 'ok' }], capabilities: { tools: {} } } }) } });
    };
    return p;
  };
  assert.deepEqual((await localServers(connect)).servers, ['files']);
  const c = new McpClient({ local: localTransport('files', connect), url: 'companion:files', timeoutMs: 60 });
  assert.equal((await c.listTools())[0].name, 'read');
  said.length = 0;
  fate = 'gone';
  assert.equal((await c.callTool('read')).content[0].text, 'ok');
  assert.deepEqual(said, ['tools/call', 'initialize', 'notifications/initialized', 'tools/call']);
  said.length = 0;
  fate = 'ended';
  await assert.rejects(c.callTool('read'), /It stopped/);
  assert.deepEqual(said, ['tools/call']);
  await c.callTool('read');
  assert.deepEqual(said.slice(1), ['initialize', 'notifications/initialized', 'tools/call']);
  // Too slow, or stopped: it is told, so it can stop as well.
  said.length = 0;
  fate = 'silent';
  await assert.rejects(c.callTool('read'), /did not answer within/);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 10);
  await assert.rejects(c.callTool('read', {}, stop.signal), { name: 'AbortError' });
  assert.deepEqual(said, ['tools/call', 'notifications/cancelled', 'tools/call', 'notifications/cancelled']);
  // The background script goes: whoever waits hears, and the next one opens a new port.
  const waiting = c.callTool('read');
  waiting.catch(() => {});
  await tick(5);
  ports[0].onDisconnect.fire();
  await assert.rejects(waiting, /went away/);
  fate = '';
  await c.callTool('read');
  assert.equal(ports.length, 2);
  c.close();
  assert.equal(said.at(-1), 'close');
  assert.equal(addServerCommand('mac', '/a b/tuffagent'), '"/a b/tuffagent" server add NAME -- COMMAND');
  assert.match(addServerCommand('windows', 'C:\\t.exe'), /^& "C:/);
});

test('companion: the vaults the user picked go with every question about logins, and stay with the account', async () => {
  const w = browser({ companion: { ...on, op: { on: true, account: 'A', name: 'Ada' } } });
  await tick();
  w.hosts[0].onMessage.fire({ hello: { version: '0.4.0', wire: 1, can: ['1password', 'accounts', 'vaults'] } });
  const s = w.page('companion'), p = w.page('companion-logins');
  const asked = async (m = {}) => { p.onMessage.fire({ method: 'find', urls: ['https://a.test'], ...m }); await tick(); return w.hosts[0].sent.filter((x) => x.op).at(-1).op; };
  const set = async (m) => { s.onMessage.fire({ op: '1password', on: true, account: 'A', name: 'Ada', ...m }); await tick(); return w.local.companion.op.vaults; };
  assert.ok(!('vaults' in await asked({ vaults: ['x'] })), 'a page can’t say which');
  await set({ vaults: [{ id: 'v', name: 'Work' }, { name: 'no id' }] });
  assert.deepEqual((await asked()).vaults, ['v']);
  assert.deepEqual(await set({ on: false }), [{ id: 'v', name: 'Work' }], 'off and on again keeps them');
  assert.equal(await set({ vaults: null }), undefined);
  assert.deepEqual(await set({ vaults: [] }), [], 'none is none, not all');
  assert.equal(await set({ account: 'B' }), undefined, 'another account has other vaults');
  // A companion too old to know of them isn't asked at all.
  await set({ vaults: [{ id: 'v', name: 'Work' }] });
  w.hosts[0].onMessage.fire({ hello: { version: '0.3.0', wire: 1, can: ['1password', 'accounts'] } });
  const n = w.hosts[0].sent.filter((x) => x.op).length;
  p.onMessage.fire({ method: 'find', urls: ['https://a.test'] });
  await tick();
  assert.equal(w.hosts[0].sent.filter((x) => x.op).length, n);
  assert.match(p.sent.at(-1).error.message, /too old/);
});

test('companion: Bitwarden and Raycast are asked for by the extension’s own pages, only while on, and only what they know', async () => {
  const w = browser({ companion: { ...on } });
  await tick();
  w.hosts[0].onMessage.fire({ hello: { version: '0.4.0', wire: 1, can: ['1password', 'bitwarden', 'raycast'] } });
  const s = w.page('companion'), p = w.page('companion-logins');
  const ops = () => w.hosts[0].sent.filter((x) => x.op).map((x) => x.op);
  const ask = async (m) => { p.onMessage.fire(m); await tick(); return ops().length; };
  assert.equal(await ask({ from: 'bitwarden', method: 'status' }), 0, 'off');
  assert.match(p.sent.at(-1).error.message, /Bitwarden is off/);
  s.onMessage.fire({ op: 'bitwarden', on: true }); await tick();
  assert.deepEqual(w.local.companion.bw, { on: true });
  assert.equal(await ask({ from: 'bitwarden', method: 'export' }), 0);
  assert.equal(await ask({ from: 'bitwarden', method: 'unlock', password: 'master' }), 1);
  assert.deepEqual([ops()[0].method, ops()[0].password], ['bw.unlock', 'master']);
  assert.ok(!JSON.stringify([w.local, w.session]).includes('master'), 'the master password is stored nowhere');
  // Its switch isn't 1Password's.
  assert.equal(await ask({ method: 'find', urls: ['https://a.test'] }), 1);
  assert.equal(await ask({ from: 'raycast', method: 'add', folder: '/etc' }), 2);
  assert.deepEqual(Object.keys(ops()[1]).sort(), ['id', 'method'], 'a page can’t say where');
  assert.equal(await ask({ from: 'raycast', method: 'run' }), 2);
  s.onMessage.fire({ op: 'bitwarden', on: false }); await tick();
  assert.equal(ops().at(-1).method, 'bw.lock', 'off, the companion forgets the key');
  const { token } = (await w.allow()).result, n = ops().length;
  for (const m of ['bw.get', 'bw.unlock', 'bitwarden', 'raycast.add']) assert.ok((await w.ask(m, {}, { token })).error, m);
  assert.equal(ops().length, n, 'agents have no method for either');
});

test('banner: from the second launch on, until it is answered or the companion was on', () => {
  const first = adAfterLaunch(undefined);
  assert.deepEqual(first, { ad: { opens: 1 }, show: false });
  const second = adAfterLaunch(first.ad);
  assert.deepEqual(second, { ad: { opens: 2 }, show: true });
  assert.deepEqual(adAfterLaunch(second.ad), second);
  assert.equal(adAfterLaunch({ done: true }).show, false);
  assert.deepEqual(adAfterLaunch({ opens: 2 }, true), { ad: { done: true }, show: false });
  assert.deepEqual(adAfterLaunch({ opens: 'x' }), first);
});

test('a run’s log is one of its files: scrubbed, and cut shorter before a step is left out', () => {
  const entries = [{ type: 'run', prompt: 'x' }, ...Array.from({ length: 20 }, (_, i) => ({ type: 'tool', name: `t${i}`, result: `key-123 ${'y'.repeat(3000)}` }))];
  const f = logFile(entries, { version: '1.0.0' }, (v) => JSON.parse(JSON.stringify(v).replaceAll('key-123', '[removed]')));
  const whole = JSON.parse(f.content);
  assert.equal(f.name, LOG_FILE);
  assert.equal(f.bytes, Buffer.byteLength(f.content));
  assert.equal(whole.version, '1.0.0');
  assert.ok(!f.content.includes('key-123') && whole.log[1].result.length > 3000);
  const short = JSON.parse(logFile(entries, {}, undefined, 10000).content);
  assert.equal(short.log.length, entries.length);
  assert.match(short.log[1].result, /…\[\d+ chars\]$/);
});

test('a run’s page never goes in the pairing window, which closes on its own', async () => {
  const w = browser({ companion: on });
  await tick();
  const { result: { token } } = await w.allow();
  const other = w.ask('pair', {}, { name: 'Other' });
  await tick();
  w.front = 50 + w.windows.length;
  await w.ask('run', { prompt: 'x' }, { token });
  assert.equal(w.tabs.at(-1).windowId, 1);
  w.front = 7;
  await w.ask('run', { prompt: 'y' }, { token });
  assert.equal(w.tabs.at(-1).windowId, 7);
  void other;
});

test('reload: only for an agent the user allowed it to, in a copy run from a folder, and never under a run', async () => {
  const w = browser({ companion: on });
  await tick();
  w.hosts[0].onMessage.fire({ hello: { version: '0.4.0', wire: 1, can: [] } });
  const plain = (await w.allow()).result.token, { token } = (await w.allow('Bench', true, { reload: true })).result;
  assert.equal((await w.ask('reload', {}, { token: plain })).error.code, 'user');
  w.session['liveRun:mine'] = { at: Date.now() };
  assert.equal((await w.ask('reload', {}, { token })).error.code, 'busy');
  delete w.session['liveRun:mine'];
  const { id } = (await w.ask('run', { prompt: 'x' }, { token: plain })).result;
  assert.equal((await w.ask('reload', {}, { token })).error.code, 'busy');
  await w.ask('stop', { id }, { token: plain });
  assert.equal((await w.ask('reload', {}, { token })).result.reloading, true);
  await tick(400);
  assert.equal(w.reloads, 1);
  // A store's copy has nothing to reload from, whatever was asked.
  const s = browser({ companion: on, store: true });
  await tick();
  s.hosts[0].onMessage.fire({ hello: { version: '0.4.0', wire: 1, can: [] } });
  assert.equal((await s.ask('reload', {}, { token: (await s.allow('Bench', true, { reload: true })).result.token })).error.code, 'user');
});
