// The sign_in tool (signin.js): what it asks, where it stops, and that nothing it is given
// gets out. In a real browser with a stand-in vault: scripts/check-companion.mjs --part logins.
import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { signIn, scrub, forgetSecrets, offered, pickLogin, settled, loginName, findIn, whose } from '../../src/agent/signin.js';
import { mutates } from '../../src/agent/safety.js';

const { toolsFor, agent, exec } = await import('../../src/tools/tools.js');
const PASS = 'hunter2-Hunter2', ADA = { id: 'v/a', title: 'Shop', username: 'ada' }, BOB = { id: 'v/b', title: 'Shop', username: 'bob' };

// A site as a list of what each look at it finds. Submitting goes on to the next; { stay } holds.
function site(screens, { logins = [ADA], choose = (l) => l[0].id, values = { username: 'ada', password: PASS, code: '123456' }, urls = ['https://a.test/login'], onFill } = {}) {
  const w = { at: 0, calls: [], asked: [], got: [], cleared: 0, allowed: new Set() };
  const form = (kind) => ({ kind, user: kind === 'username' || kind === 'password', pass: kind === 'password', code: kind === 'code', sent: false, held: false, alert: '' });
  w.api = {
    allowed: w.allowed, sleep: async () => {}, loading: async () => false, places: async () => [1],
    urls: async () => { const s = screens[w.at]; return s?.urls || urls; },
    page: async (at, method, ...args) => {
      if (method === 'signInForm') { const s = screens[w.at]; return !s ? { kind: '' } : typeof s === 'string' ? form(s) : { ...form(s.kind), ...s }; }
      w.calls.push(method);
      if (method === 'signInFill') { onFill?.(); w.filled = args; return true; }
      if (method === 'signInSubmit') { if (screens[w.at]?.off) return 'off'; if (!screens[w.at]?.stay) w.at++; return 'sent'; }
      if (method === 'signInClear') { w.cleared++; return true; }
      return null;
    },
    logins: {
      find: async (u) => { w.found = u; return logins; },
      get: async (id, u, want) => { w.got.push({ id, u, want }); return Object.fromEntries(want.filter((k) => values[k]).map((k) => [k, values[k]])); },
      choose: async (l, where) => { w.asked.push({ l, where }); return choose(l); },
    },
  };
  return w;
}

test('sign_in is offered only with 1Password on, and counts as an action', async () => {
  const names = (o) => toolsFor(true, [], o).map((t) => t.function.name);
  assert.ok(!names({}).includes('sign_in'));
  assert.ok(names({ signIn: true }).includes('sign_in'));
  assert.equal(JSON.stringify(toolsFor(true)), JSON.stringify(toolsFor(true, [], { signIn: false })), 'off, the tools are as they were');
  assert.ok(mutates('sign_in'), 'so not on a Read-only site');
  agent.logins = null;
  await assert.rejects(exec('sign_in', {}), /sign_in is off/);
});

test('sign_in goes through the steps, asking 1Password for just what each one needs', async () => {
  const w = site(['username', { kind: 'password', user: false }, 'code']);
  const r = await signIn({}, w.api);
  assert.ok(r.done);
  assert.deepEqual(w.got.map((g) => g.want), [['username'], ['password'], ['code']]);
  assert.equal(w.asked.length, 1, 'asked once');
  assert.ok(w.cleared, 'nothing is left behind, even in a form that was only hidden');
  assert.ok(!JSON.stringify(r).includes(PASS) && !JSON.stringify(r).includes('123456'));
  // The same login on the same site in the same run: agreed already.
  w.at = 0;
  await signIn({}, w.api);
  assert.equal(w.asked.length, 1);
});

test('sign_in fills in nothing without the user’s yes, for a new account, or with no login saved', async () => {
  const cases = [
    [site(['password'], { choose: () => null }), /didn't allow/], [site(['password'], { choose: () => 'v/made-up' }), /didn't allow/],
    [site(['new']), /creates an account/], [site(['password'], { logins: [] }), /no login saved for a\.test/], [site([]), /No sign-in form/],
    [site(['password'], { values: { username: 'ada' } }), /no password/],
  ];
  for (const [w, why] of cases) {
    await assert.rejects(signIn({}, w.api), why);
    assert.ok(!w.calls.includes('signInFill'), String(why));
  }
});

test('sign_in takes the password out when the site refuses it, and asks again before another try', async () => {
  const w = site([{ kind: 'password', stay: true }]);
  await assert.rejects(signIn({}, w.api), (e) => /didn't accept/.test(e.message) && !e.message.includes(PASS));
  assert.equal(w.cleared, 1);
  assert.equal(w.calls.filter((c) => c === 'signInSubmit').length, 1, 'tried once');
  await assert.rejects(signIn({}, w.api));
  assert.equal(w.asked.length, 2);
  // Back to an earlier step is a refusal too, not a reason to send it all again.
  const back = site(['code', 'password']);
  await assert.rejects(signIn({}, back.api), /didn't accept the code/);
  assert.equal(back.got.length, 1);
  const off = site([{ kind: 'password', off: true }]);
  await assert.rejects(signIn({}, off.api), /button stayed off/);
  assert.equal(off.cleared, 1);
});

test('sign_in clears up after a stop part-way', async () => {
  const w = site(['password'], { onFill: () => { w.api.sleep = async () => { throw new DOMException('Stopped', 'AbortError'); }; } });
  await assert.rejects(signIn({}, w.api), { name: 'AbortError' });
  assert.deepEqual(w.calls, ['signInFill', 'signInClear']);
});

test('sign_in stops where the user hasn’t agreed to go, and at codes it doesn’t have', async () => {
  const moved = site(['username', { kind: 'password', urls: ['https://b.test/'] }]);
  const r = await signIn({}, moved.api);
  assert.match(r.text, /moved from a\.test to b\.test/);
  assert.deepEqual(moved.got.map((g) => g.want), [['username']]);
  for (const w of [site(['password', { kind: 'code', sent: true }]), site(['password', 'code'], { values: { username: 'ada', password: PASS } })]) {
    const c = await signIn({}, w.api);
    assert.match(c.text, /ask_user/);
    assert.equal(w.calls.filter((x) => x === 'signInFill').length, 1);
  }
  // A form in a frame: 1Password is asked about the page and the frame, and so is the user.
  const framed = site(['password'], { urls: ['https://shop.test/', 'https://a.test/f'] });
  await signIn({}, framed.api);
  assert.deepEqual(framed.found, ['https://shop.test/', 'https://a.test/f']);
  assert.deepEqual(framed.asked[0].where, { site: 'a.test', inside: 'shop.test' });
});

test('sign_in: a code the site sent can come from an agent, and goes only into the form that waited for it', async () => {
  forgetSecrets();
  const mailed = (code, screens = ['password', { kind: 'code', sent: true }], o) => { const w = site(screens, o); w.api.sleep = () => new Promise((r) => setTimeout(r, 1)); w.wanted = []; w.api.logins.code = async (about, signal) => { w.wanted.push(about); return code(w, signal); }; return w; };
  const before = Date.now(), w = mailed(async () => '7391');
  const r = await signIn({}, w.api);
  assert.ok(r.done);
  assert.deepEqual(w.filled[0], { code: '7391' });
  assert.deepEqual([w.wanted[0].site, w.wanted[0].urls], ['a.test', ['https://a.test/login']]);
  assert.ok(w.wanted[0].since >= before && w.wanted[0].since <= Date.now(), 'since the form that made the site send it');
  assert.ok(!JSON.stringify(r).includes('7391'));
  assert.equal(scrub('it was 7391'), 'it was •••');
  const none = mailed(async () => '');
  assert.match((await signIn({}, none.api)).text, /The site sent the user a code/);
  // A login without a code of its own: asked for too.
  const own = mailed(async () => '445566', ['password', 'code'], { values: { username: 'ada', password: PASS } });
  assert.ok((await signIn({}, own.api)).done);
  // Already on the code's page: nothing was submitted here, so there is no time to go by.
  const late = mailed(async () => '445566', [{ kind: 'code', sent: true }]);
  await signIn({}, late.api);
  assert.equal(late.wanted[0].since, 0);
  // The user typed it: no longer waited for, and nothing is filled in elsewhere.
  const typed = mailed((x, signal) => new Promise((done) => { x.at++; signal.addEventListener('abort', () => done('')); }));
  assert.match((await signIn({}, typed.api)).text, /sent the user a code/);
  for (const next of [undefined, { kind: 'password' }, { kind: 'code', urls: ['https://b.test/'] }]) {
    const moved = mailed(async (x) => { x.at++; return '7391'; }, ['password', { kind: 'code', sent: true }, next].filter(Boolean));
    assert.match((await signIn({}, moved.api)).text, /went away/);
    assert.equal(moved.calls.filter((x) => x === 'signInFill').length, 1);
  }
  forgetSecrets();
});

test('sign_in: a named account narrows the choice, and never makes it', () => {
  assert.deepEqual(offered([ADA, BOB], 'Bob'), [BOB]);
  assert.deepEqual(offered([ADA, BOB], 'nobody'), [ADA, BOB]);
  assert.deepEqual(offered([ADA, BOB], ''), [ADA, BOB]);
});

test('Full Access: every login listed can be named', () => {
  const three = [ADA, { id: 'v/c', title: 'Mail', username: 'ada' }, BOB];
  assert.equal(settled(three, ''), null);
  assert.equal(settled(three, 'ada'), null, 'two of them');
  assert.deepEqual(settled(three, 'ADA (shop)'), [ADA]);
  assert.deepEqual(settled(three, 'mail'), [three[1]]);
  assert.deepEqual(settled(three, 'bo'), [BOB]);
  assert.equal(settled([ADA], 'bob'), null, 'the only login isn’t the one named');
  const long = [1, 2].map((n) => ({ id: `v/${n}`, title: `${'t'.repeat(100)}${n}`, username: 'u'.repeat(100) }));
  assert.deepEqual(settled(long, loginName(long[1])), [long[1]]);
  const copies = [ADA, { ...ADA, id: 'v/z' }];
  assert.deepEqual(settled(copies, ''), copies);
});

test('Full Access: the model picks from the names, and a refused login isn’t tried into a lockout', async () => {
  const auto = (screens, o) => { const w = site(screens, o), tries = new Map(); w.api.unattended = true; w.api.logins.choose = async (l, where) => pickLogin(l, where.site, tries); return w; };
  const w = auto(['password'], { logins: [ADA, BOB] });
  const list = await signIn({}, w.api);
  assert.ok(!list.done);
  assert.match(list.text, /- ada \(Shop\)\n- bob \(Shop\)/);
  assert.ok(!w.got.length && !w.calls.includes('signInFill') && !w.allowed.size, 'nothing read or filled in to list them');
  assert.match((await signIn({ account: 'nobody' }, w.api)).text, /“nobody” doesn't settle.*\n- ada/);
  const r = await signIn({ account: 'bob (Shop)' }, w.api);
  assert.ok(r.done);
  assert.match(r.text, /Used “bob \(Shop\)”, one of 2 logins/);
  assert.equal(w.got[0].id, 'v/b');
  // Asked to sign in here again: the same login, unless another is named.
  w.at = 0;
  assert.ok((await signIn({}, w.api)).done);
  w.at = 0;
  await signIn({ account: 'ada' }, w.api);
  assert.deepEqual(w.got.map((g) => g.id), ['v/b', 'v/b', 'v/a']);
  assert.ok((await signIn({}, auto(['password']).api)).done, 'one login needs no choice');
  const no = auto([{ kind: 'password', stay: true }], { logins: [ADA, BOB] });
  for (let i = 0; i < 3; i++) await assert.rejects(signIn({ account: 'ada' }, no.api), i < 2 ? /didn't accept/ : /already tried twice.*another account/);
  await assert.rejects(signIn({ account: 'bob' }, no.api), /didn't accept/);
  assert.deepEqual(no.got.map((g) => g.id), ['v/a', 'v/a', 'v/b']);
  const sent = await signIn({}, auto(['password', { kind: 'code', sent: true }]).api);
  assert.match(sent.text, /mailbox/);
  assert.doesNotMatch(sent.text, /ask_user/);
});

test('sign_in: a password that turns up in a result is taken out, until the next run', async () => {
  forgetSecrets();
  assert.equal(scrub(`it is ${PASS}`), `it is ${PASS}`);
  await signIn({}, site(['password']).api);
  assert.equal(scrub(`it is ${PASS}, ${PASS}`), 'it is •••, •••');
  assert.equal(scrub(undefined), undefined);
  forgetSecrets();
  await signIn({}, site(['code']).api);
  assert.equal(scrub('code=123456 order 91234567'), 'code=••• order 91234567');
  forgetSecrets();
  // A password that is a plain word would take that word out of every page.
  await signIn({}, site(['password'], { values: { username: 'ada', password: 'password' } }).api);
  assert.equal(scrub('Forgot password?'), 'Forgot password?');
  // One nobody would write by chance goes, letters alone or not, and as an address holds it.
  for (const [password, shown] of [['correcthorsebattery', 'q=correcthorsebattery'], ['aGreenHat', 'aGreenHat'], ['p&ss w/rd', 'q=p%26ss%20w%2Frd'], ['p&ss w/rd', 'q=p%26ss+w%2frd'.replace('%2f', '%2F')], ['p&ss w/rd', '<i>p&amp;ss w/rd</i>']]) {
    forgetSecrets();
    await signIn({}, site(['password'], { values: { username: 'ada', password } }).api);
    assert.match(scrub(shown), /•••/, shown);
  }
});

test('sign_in names the password managers that are on', async () => {
  const about = (signIn) => toolsFor(true, [], { signIn }).find((t) => t.function.name === 'sign_in').function.description;
  assert.match(about('Bitwarden'), /this site in Bitwarden: /);
  assert.match(about('1Password or Bitwarden'), /in 1Password or Bitwarden: /);
  const w = site(['password'], { logins: [{ ...ADA, from: 'Bitwarden' }], values: { username: 'ada' } });
  w.api.logins.name = '1Password or Bitwarden';
  await assert.rejects(signIn({}, w.api), /The login in Bitwarden has no password/);
  const none = site(['password'], { logins: [] });
  none.api.logins.name = '1Password or Bitwarden';
  await assert.rejects(signIn({}, none.api), /no login saved for a\.test in 1Password or Bitwarden\./);
});

test('logins come from every manager that is on, and one is unlocked only when nothing else has any', async () => {
  const ONE = { id: '1password', name: '1Password' }, BIT = { id: 'bitwarden', name: 'Bitwarden' }, both = [ONE, BIT];
  const locked = () => { throw Object.assign(new Error('is locked'), { code: 'locked' }); };
  const run = async (has, opens = false) => {
    const w = { asked: 0, calls: [] };
    w.got = await findIn(both, ['https://a.test'], async (m, method, p) => { w.calls.push([m.id, method, p.urls[0]]); const r = has[m.id]; return { logins: typeof r === 'function' ? r() : r }; },
      async (m) => { w.asked++; assert.equal(m, BIT); if (opens) has.bitwarden = opens; return !!opens; }).catch((e) => { w.error = e; });
    return w;
  };
  let w = await run({ '1password': [{ id: 'v/a', title: 'A' }], bitwarden: [{ id: 'x-1', title: 'B' }] });
  assert.deepEqual(w.got.map((l) => [l.id, l.from]), [['1password:v/a', '1Password'], ['bitwarden:x-1', 'Bitwarden']]);
  assert.deepEqual(whose(both, w.got[1].id), { manager: BIT, login: 'x-1' });
  assert.equal(whose(both, 'other:x').manager, undefined);
  w = await run({ '1password': [{ id: 'v/a' }], bitwarden: locked });
  assert.ok(w.got.length === 1 && !w.asked, 'what is there is enough');
  w = await run({ '1password': [], bitwarden: locked }, [{ id: 'x' }]);
  assert.ok(w.asked === 1 && w.got[0].id === 'bitwarden:x');
  w = await run({ '1password': [], bitwarden: locked });
  assert.match(w.error.message, /locked/);
  // One that failed isn't passed off as having none.
  w = await run({ '1password': () => { throw new Error('is off'); }, bitwarden: locked }, []);
  assert.match(w.error.message, /is off/);
  w = await run({ '1password': [], bitwarden: () => { throw new DOMException('Stopped', 'AbortError'); } });
  assert.equal(w.error.name, 'AbortError');
});
