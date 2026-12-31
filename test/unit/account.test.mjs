// TuffAgent's plan: credits with decimals, the account's session, and what its server's refusals mean.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import '../helpers/stub-chrome.mjs';
import { creditsText, fmtCredits, fmtLeft } from '../../src/llm/credits.js';
import { BACKEND_IDS, PLAN, PLAN_MODELS, backendOf, setPlanKey, setPlanModels, usageCost, sessionKey } from '../../src/llm/backends.js';
import { complete } from '../../src/llm/llm.js';
import { ACCOUNT_KEY, changeTerms, createAccount, monthOf, planProblem } from '../../src/panel/account.js';
import { costTip, fmtSpend } from '../../src/panel/usage.js';
import { chatTotals } from '../../src/storage/chats.js';
import { capLimits, capReached, capText, liftCap } from '../../src/agent/runlife.js';
import { makeBackup } from '../../src/storage/backup.js';

const { payable } = await import('../../src/panel/planscreen.js');

const ME = { email: 'a@b.co', status: 'active', had_plan: true, plan: { id: 'plus', name: 'Plus', price: 10 }, credits: { total: 450, used: 131.4, held: 0, left: 318.6 }, period_ends: 1800000000, ends: false, next_plan: null };
const PLANS = [{ id: 'starter', name: 'Starter', price: 5, credits: 200 }, { id: 'plus', name: 'Plus', price: 10, credits: 450 }, { id: 'pro', name: 'Pro', price: 20, credits: 1000 }];
const store = () => { const d = {}; return { d, get: async (k) => ({ [k]: d[k] }), set: async (o) => { Object.assign(d, structuredClone(o)); }, remove: async (k) => { delete d[k]; } }; };
const answer = (status, body) => async () => new Response(JSON.stringify(body), { status });

test('credits: a fraction is shown as one, and what is left is never rounded up', () => {
  assert.deepEqual([0, 0.002, 0.2, 1, 3.456, 12.34, 1000].map(creditsText), ['0 credits', '<0.01 credits', '0.2 credits', '1 credit', '3.46 credits', '12.3 credits', '1,000 credits']);
  assert.equal(fmtLeft(318.69), '318.6');
  assert.equal(fmtLeft(0.099), '0.09');
  assert.equal(fmtLeft(0.29), '0.29');
  assert.equal(fmtCredits(NaN), '0');
});

test('credits: a call on the plan costs credits and no money; a chat with both says both', () => {
  assert.deepEqual(usageCost({ prompt_tokens: 9, credits: 0.2 }, { in: 1, out: 1 }), { cost: 0, credits: 0.2, estimated: false });
  assert.equal(fmtSpend(0, 0.2), '0.2 credits');
  assert.equal(fmtSpend(0.02, 0), '$0.020');
  assert.equal(fmtSpend(0.02, 3.5), '3.5 credits + $0.020');
  assert.equal(fmtSpend(0, 0, false, true), '0 credits');
  assert.deepEqual(chatTotals([{ type: 'end', cost: 0, credits: 0.2, consult: { credits: 3 }, ms: 5 }]), { cost: 0, credits: 3.2, ms: 5 });
  const tip = costTip({ cost: 0, credits: 1.5, tokens: 100 }, { cost: 0, tokens: 0, calls: 0 }, {});
  assert.ok(tip.includes('1.5 credits') && !tip.includes('$'), tip);
});

test('credits: the limit per run pauses it, and Continue raises it by its own size', () => {
  const base = capLimits({ capRunCredits: 40 }), hit = capReached({ credits: 40.5 }, base);
  assert.equal(hit.kind, 'credits');
  assert.match(capText(hit).detail, /used 40\.5 credits, over its limit of 40/);
  assert.equal(liftCap(base, hit, base).runCredits, 80.5);
});

test('plan: its own backend, never listed as a provider, with the session as its key', () => {
  assert.ok(!BACKEND_IDS.includes(PLAN));
  setPlanKey('ta_x');
  const be = backendOf(PLAN, { keys: { [PLAN]: 'no' }, bases: { [PLAN]: 'https://evil.test' } });
  assert.equal(be.key, 'ta_x');
  assert.equal(be.base, 'https://useast.cloud.gettuff.app/v1/agent');
  assert.equal(sessionKey(PLAN, 'c1'), 'tuff-c1');
  setPlanKey('');
});

test('plan: its models come with the account, and a bad list leaves the built-in ones', async () => {
  const [fast, smart] = PLAN_MODELS, sent = (m) => ({ id: m.id, name: m.name, note: m.note, ctx: m.ctx, maxOut: m.maxOut, efforts: m.efforts });
  const max = { id: 'max', name: 'TuffAgent Max', note: 'Careful', ctx: 190000, maxOut: 32000, efforts: ['none', 'high'] };
  const s = store();
  s.d[ACCOUNT_KEY] = { token: 'ta_1', me: { ...ME, models: [sent(fast), sent(smart), max] } };
  const a = createAccount({ store: s });
  await a.load();
  assert.deepEqual(PLAN_MODELS, [{ ...fast, mandatory: false }, smart, { ...max, vision: true, reasoning: true, mandatory: false }]);
  const now = PLAN_MODELS;
  a.seen(structuredClone(s.d[ACCOUNT_KEY]));
  assert.equal(PLAN_MODELS, now, 'the same list is not a change');
  for (const bad of [undefined, 'x', [], [max], [sent(fast), { ...sent(smart), id: '<img>' }]]) { setPlanModels(bad); assert.deepEqual(PLAN_MODELS, [fast, smart]); }
  setPlanModels([sent(fast), sent(smart), { ...max, efforts: [] }]);
  assert.equal(PLAN_MODELS[2].reasoning, false);
  await a.forget();
  assert.deepEqual(PLAN_MODELS, [fast, smart]);
});

test('plan: a refusal keeps its code and when credits come back, and is not retried', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = answer(402, { error: { message: "You're out of credits for this month.", code: 'out_of_credits', resets_at: 1800000000 } });
  try {
    await assert.rejects(complete({ backend: backendOf(PLAN), body: { model: 'fast', messages: [] } }), (e) => e.code === 'out_of_credits' && e.resetsAt === 1800000000 && e.status === 402 && !e.retriable && !/402/.test(e.message));
    globalThis.fetch = answer(429, { error: { message: 'busy', code: 'credits_held' } });
    await assert.rejects(complete({ backend: backendOf(PLAN), body: { model: 'fast', messages: [] } }), (e) => e.code === 'credits_held' && e.retriable);
  } finally { globalThis.fetch = real; }
});

test('plan: each refusal has something to do about it', () => {
  assert.deepEqual(planProblem('out_of_credits', '', { me: ME }).actions, ['upgrade']);
  assert.deepEqual(planProblem('out_of_credits', '', { me: { ...ME, plan: { id: 'pro' } } }).actions, ['account']);
  assert.deepEqual(planProblem('signed_out').actions, ['signin']);
  assert.deepEqual(planProblem('payment_failed').actions, ['card']);
  assert.equal(planProblem('blocked', 'x').retry, false);
  assert.equal(planProblem('new_one', 'Said so').hint, 'Said so');
});

test('account: signs in, keeps the session apart, and forgets it when the server does', async () => {
  const s = store();
  let next = answer(201, { token: 'ta_1', account: ME });
  const a = createAccount({ store: s, request: (...x) => next(...x) });
  assert.equal(a.ready(), false);
  await a.signIn('a@b.co', '123456');
  assert.ok(a.ready());
  assert.equal(s.d[ACCOUNT_KEY].token, 'ta_1');
  assert.equal(backendOf(PLAN).key, 'ta_1');
  next = async () => { throw new TypeError('offline'); };
  await a.refresh();
  assert.ok(a.ready(), 'being offline signs nobody out');
  next = answer(401, { error: { code: 'signed_out', message: 'Sign in' } });
  await a.refresh();
  assert.equal(a.signedIn, false);
  assert.equal(s.d[ACCOUNT_KEY], undefined);
  assert.equal(backendOf(PLAN).key, '');
});

test('account: an answer that lands after signing out does not sign back in', async () => {
  const s = store();
  let give;
  const a = createAccount({ store: s, request: (url) => (url.endsWith('/me') ? new Promise((r) => { give = () => r(new Response(JSON.stringify(ME))); }) : answer(200, { token: 'ta_1', account: ME })()) });
  await a.signIn('a@b.co', '1');
  const late = a.refresh();
  await a.signOut();
  give();
  await late;
  assert.equal(a.signedIn, false);
  assert.equal(s.d[ACCOUNT_KEY], undefined);
});

test('account: no plan means not ready; a failed payment still is, so the run can say why', async () => {
  for (const [status, ready] of [['none', false], ['past_due', true], ['renewing', true]]) {
    const a = createAccount({ store: store(), request: answer(200, { token: 't', account: { ...ME, status } }) });
    await a.signIn('a@b.co', '1');
    assert.equal(a.ready(), ready, status);
  }
  setPlanKey('');
});

test('account: what a change costs is said before it is made', () => {
  assert.deepEqual([changeTerms(ME, PLANS, 'pro').action, changeTerms(ME, PLANS, 'pro').up], ['Upgrade for CA$10', true]);
  assert.match(changeTerms(ME, PLANS, 'pro').text, /Pay CA\$10 today and get 550 more credits/);
  assert.equal(changeTerms(ME, PLANS, 'starter').up, false);
  assert.equal(changeTerms(ME, PLANS, 'plus'), null);
});

test('account: the month runs from the day credits came to the day before new ones, with what each day used', () => {
  const at = (d) => Date.parse(`${d}T15:00:00Z`), ends = (d) => at(d) / 1000;
  const m = monthOf(ends('2027-01-30'), [{ day: '2026-12-29', credits: 9 }, { day: '2026-12-31', credits: 3.6 }], at('2027-01-01'));
  assert.deepEqual([m.length, m[0], m[1], m[2].is, m[3].is, m.at(-1).day], [31, { day: '2026-12-30', credits: 0, is: 'past' }, { day: '2026-12-31', credits: 3.6, is: 'past' }, 'today', 'ahead', '2027-01-29']);
  // A month before Mar 30 is the end of February, in a leap year too.
  assert.deepEqual([monthOf(ends('2027-03-30'))[0].day, monthOf(ends('2028-03-31'))[0].day, monthOf(ends('2027-01-31'))[0].day], ['2027-02-28', '2028-02-29', '2026-12-31']);
  assert.deepEqual(monthOf(null), []);
});

test('account: only TuffAgent’s own payment page is opened', () => {
  assert.ok(payable('https://useast.cloud.gettuff.app/v1/agent/pay#abc'));
  for (const u of ['http://useast.cloud.gettuff.app/v1/agent/pay#a', 'https://useast.cloud.gettuff.app.evil.test/v1/agent/pay#a', 'https://useast.cloud.gettuff.app/v1/agent/me', 'javascript:alert(1)', '', undefined]) assert.equal(payable(u), false, String(u));
});

test('account: a backup has no session in it', () => {
  const out = JSON.stringify(makeBackup({ settings: { backend: PLAN, model: 'fast', keys: {} } }, { version: '1' }));
  assert.ok(!out.includes('ta_'));
});

test('what a credit is worth is written nowhere people can read', async () => {
  for (const f of ['src/llm/credits.js', 'src/llm/backends.js', 'src/panel/account.js', 'src/panel/planscreen.js', 'PRIVACY.md', 'README.md', 'site/index.html', 'site/faq.html']) {
    const text = await readFile(new URL(`../../${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /credits? (?:is|are|=|equals?|costs?) (?:worth )?(?:\$|USD|\d+ ?(?:¢|cents?))|PER_CREDIT|\bmicros\b/i, f);
  }
  assert.deepEqual(PLAN_MODELS.map((m) => m.id), ['fast', 'smart']);
});
