// Secrets the model never sees (content/secrets.js, agent/secrets.js): what counts as one, what the model gets
// in its place, and where the placeholder turns back into the value.
import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const S = await import('../../src/agent/secrets.js');
const { toolsFor, exec, agent } = await import('../../src/tools/tools.js');
const { systemPrompt } = await import('../../src/agent/prompt.js');
const T = globalThis.TuffSecrets;
const HEX = '9f2c41d07be84a6fb3d5e1c8a7724b90', ID = '5b1e0c77a9d34f2e8c6041bb9f3ad218';
const names = (text) => T.find(text).map((x) => x.name);

test('find: by what it is called, and not the ID beside it', () => {
  const [one, ...rest] = T.find(`Client ID\n${ID}\nClient secret\n${HEX}\nHide client secret`);
  assert.deepEqual([one.value, one.name, rest.length], [HEX, 'client_secret', 0]);
  assert.deepEqual(names(`SPOTIFY_CLIENT_SECRET=${HEX}`), ['client_secret']);
  assert.equal(T.find(`SPOTIFY_CLIENT_SECRET=${HEX}`)[0].value, HEX);
  assert.deepEqual(names(`{"clientSecret": "${HEX}"}`), ['client_secret']);
  assert.deepEqual(names(`[e4] textbox "API key" value="${HEX}"`), ['api_key']);
  assert.deepEqual(names('Database password: x8Kq2!pZ'), ['password']);
});
test('find: by how it looks', () => {
  for (const [v, name] of [['ghp_' + 'a1B2'.repeat(9), 'github_token'], ['sk-proj-' + 'Ab3_'.repeat(20), 'api_key'], ['sk_live_' + '4eC39HqL'.repeat(3), 'stripe_key'],
    ['postgres://app:s3cr3tpw@db.example.com:5432/main', 'connection_string'], ['-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0B\nAQEFAASC\n-----END PRIVATE KEY-----', 'private_key']]) {
    const got = T.find(`before ${v} after`);
    assert.deepEqual([got.length, got[0]?.value, got[0]?.name], [1, v, name]);
  }
});
test('find: nothing in ordinary text', () => {
  for (const t of [`Client ID ${ID}`, `commit ${ID}`, 'Your password must have 8 characters or more, 1 number', 'Password\n8+ characters', 'API key docs: https://example.com/docs/api-keys/v2/a1b2c3d4e5f6a7b8c9',
    `Open https://example.com/verify?access_token=${HEX}`, `[e3] link "Reset" → /reset?token=${HEX}`, 'API key created 2026-12-31T10:00:00Z', 'Access token usage: 120000 of 500000', 'API key: YOUR_API_KEY_GOES_HERE',
    'postgres://user:password@localhost/db', 'postgres://user:[YOUR-PASSWORD]@db.example.com/x', 'the sk-learn-contrib-packages-list', 'Password value=•••']) assert.deepEqual(names(t), [], t);
});
test('find says when only the beginning is there', () => {
  assert.equal(T.find(`API key ${HEX}…`)[0].cut, true);
  assert.equal(T.find(`API key ${HEX} …more`)[0].cut, true);
  assert.equal(T.find(`API key ${HEX} next`)[0].cut, false);
});

test('mask: every way it is written, its beginning, and a piece of it', () => {
  S._reset();
  const long = 'sk-proj-' + 'Ab3_x9Q'.repeat(12), e = S.keep(long, 'API key', 'a.com'), at = '{{secret:api_key}}';
  assert.equal(S.keep(long, 'other name'), e, 'one value has one name');
  assert.equal(S.mask(`x ${long} y`), `x ${at} y`);
  assert.equal(S.mask(`value="${long.slice(0, 59)}…"`), `value="${at}…"`);
  assert.equal(S.mask(`${long.slice(0, 30)}\n… (900 more chars; pass offset:12000)`), `${at}\n… (900 more chars; pass offset:12000)`);
  assert.ok(!S.mask(`rest: ${long.slice(40)}`).includes(long.slice(40, 52)));
  assert.equal(S.mask(btoa(long), { script: true }).includes(btoa(long).slice(0, 20)), false);
  const odd = S.keep('p&ss "w0rd" 77', 'Site password');
  for (const f of ['p&ss "w0rd" 77', 'p&amp;ss "w0rd" 77', 'p&amp;ss &quot;w0rd&quot; 77', 'p%26ss%20%22w0rd%22%2077', 'p%26ss+%22w0rd%22+77', 'p&ss \\"w0rd\\" 77']) assert.equal(S.mask(`[${f}]`), `[{{secret:${odd.name}}}]`, f);
});
test('mask: a code is taken out as a number of its own, a plain word only from a script', () => {
  S._reset();
  S.keep('482913', 'Login code'); S.keep('sunshine', 'Old password');
  assert.equal(S.mask('Code 482913, order 94829130, $482913.50'), 'Code {{secret:login_code}}, order 94829130, $482913.50');
  assert.equal(S.mask('a day of sunshine'), 'a day of sunshine');
  assert.equal(S.mask('"sunshine"', { script: true }), '"{{secret:old_password}}"');
});
test('mask: one nobody has the whole of is still taken out', () => {
  S._reset();
  assert.equal(S.mask(`Client secret ${HEX.slice(0, 20)}…`), 'Client secret •••…');
});
test('fill: the value for its placeholder, and an unknown one stops', () => {
  S._reset();
  S.keep(HEX, 'Client secret', 'spotify.com');
  const r = S.fill('SECRET={{secret:client_secret}}\n');
  assert.equal(r.text, `SECRET=${HEX}\n`);
  assert.deepEqual(r.used.map((e) => e.name), ['client_secret']);
  assert.deepEqual(S.fill(`plain ${HEX}`).used.length, 1, 'also when it came by the clipboard');
  assert.throws(() => S.fill('{{secret:nope}}'), /no secret called “nope”/);
  assert.equal(S.speak('Typing {{secret:client_secret}}'), 'Typing client secret (hidden)');
});
test('explain: what a placeholder is, once a run', () => {
  S._reset();
  S.keep(HEX, 'Client secret');
  assert.match(S.explain('{{secret:client_secret}}'), /type or paste the placeholder/);
  assert.equal(S.explain('{{secret:client_secret}}'), '');
});

test('ask_secret is offered only with someone to ask, and gives placeholders', async () => {
  S._reset();
  const has = (o) => toolsFor(true, [], o).some((t) => t.function.name === 'ask_secret');
  assert.ok(!has({}) && has({ secrets: true }));
  agent.askSecret = null;
  await assert.rejects(exec('ask_secret', { reason: 'x', secrets: ['API key'] }), /no one to ask/);
  let asked;
  agent.askSecret = async (q) => { asked = q; return [HEX, '']; };
  const r = await exec('ask_secret', { reason: 'To connect', secrets: ['OpenAI key', 'Org password'] });
  assert.deepEqual(asked.secrets, ['OpenAI key', 'Org password']);
  assert.match(r.text, /^OpenAI key: \{\{secret:openai_key\}\}/);
  assert.ok(!JSON.stringify(r).includes(HEX));
  agent.askSecret = async () => null;
  assert.match((await exec('ask_secret', { reason: 'x', secrets: ['Key'] })).text, /gave nothing/);
  agent.askSecret = null;
});
test('a placeholder is refused where it would go in as written', async () => {
  for (const [n, a] of [['run_js', { code: 'f("{{secret:k}}")' }], ['navigate', { url: 'https://x.com/?k={{secret:k}}' }], ['output_file', { filename: 'a.env', content: '{{secret:k}}' }], ['clipboard', { action: 'write', text: '{{secret:k}}', system: true }]]) {
    await assert.rejects(exec(n, a), /only goes in with type or paste/, n);
  }
});
test('the system prompt is left as it was: what a placeholder is comes with the first one', () => {
  assert.ok(!/secret:/.test(systemPrompt({})));
});
