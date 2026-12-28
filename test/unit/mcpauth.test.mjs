// Signing in to an MCP server with OAuth (mcpauth.js), against a fake server and
// a fake sign-in server, and the client renewing a sign-in (mcp.js).
import '../helpers/stub-chrome.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { signIn, discover, parseChallenge, cleanAuth, REDIRECT } from '../../src/agent/mcpauth.js';
import { McpClient, cleanServers } from '../../src/agent/mcp.js';
import { settingSecrets, exportSettings } from '../../src/storage/backup.js';

const MCP = 'https://mcp.test/v1/mcp', AS = 'https://login.test/tenant';
// The MCP server and its sign-in server as one fetch. Options change what they say.
function world({ about = {}, meta = {}, client = {}, life = 3600, noMeta = false, noAbout = false } = {}) {
  const w = { log: [], valid: new Set(), refresh: 'R1', n: 0, challenge: '' };
  const reply = (status, json, headers = {}) => { const h = { 'content-type': 'application/json', ...headers }; return { status, ok: status < 300, headers: { get: (k) => h[k.toLowerCase()] ?? null }, text: async () => (json == null ? '' : JSON.stringify(json)) }; };
  const issue = () => { const access = `A${++w.n}`; w.valid.add(access); w.refresh = `R${w.n}`; return reply(200, { access_token: access, refresh_token: w.refresh, token_type: 'Bearer', expires_in: life }); };
  w.fetch = async (url, { method = 'GET', headers = {}, body } = {}) => {
    w.log.push(`${method} ${url}`);
    if (url === MCP) {
      if (!w.valid.has((headers.Authorization || '').replace('Bearer ', ''))) return reply(401, null, { 'www-authenticate': 'Bearer resource_metadata="https://mcp.test/.well-known/oauth-protected-resource/v1/mcp", scope="read write"' });
      const m = JSON.parse(body);
      return m.id == null ? reply(202) : reply(200, { jsonrpc: '2.0', id: m.id, result: m.method === 'tools/list' ? { tools: [{ name: 'hello' }] } : {} });
    }
    if (url === 'https://mcp.test/.well-known/oauth-protected-resource/v1/mcp' && !noAbout) return reply(200, { resource: MCP, authorization_servers: [AS], scopes_supported: ['all'], ...about });
    if (url === 'https://login.test/.well-known/oauth-authorization-server/tenant' && !noMeta) {
      return reply(200, { issuer: AS, authorization_endpoint: `${AS}/authorize?x=1`, token_endpoint: `${AS}/token`, registration_endpoint: `${AS}/register`, code_challenge_methods_supported: ['S256'], scopes_supported: ['read', 'offline_access'], ...meta });
    }
    if (url === `${AS}/register`) { w.registered = JSON.parse(body); return reply(201, { client_id: 'c1', ...client }); }
    if (url === `${AS}/token`) {
      const p = new URLSearchParams(body);
      w.token = p; w.tokenAuth = headers.Authorization || '';
      if (p.get('grant_type') === 'refresh_token') return p.get('refresh_token') === w.refresh ? issue() : reply(400, { error: 'invalid_grant' });
      const ok = p.get('code') === 'CODE' && createHash('sha256').update(p.get('code_verifier')).digest('base64url') === w.challenge;
      return ok ? issue() : reply(400, { error: 'invalid_grant' });
    }
    return reply(404, { error: 'not found' });
  };
  // The user signing in: the page's address in, the address it returns to out.
  w.open = async (href, { redirect, state }) => {
    w.page = new URL(href); w.challenge = w.page.searchParams.get('code_challenge');
    assert.equal(w.page.searchParams.get('state'), state);
    return `${redirect}?${new URLSearchParams({ code: 'CODE', state, ...(w.answer || {}) })}`;
  };
  return w;
}
const go = (w) => signIn({ url: MCP, header: 'Bearer resource_metadata="https://mcp.test/.well-known/oauth-protected-resource/v1/mcp", scope="read write"', open: w.open, fetch: w.fetch });

test('mcp sign-in: discovery, registration, PKCE and tokens', async () => {
  const w = world();
  const auth = await go(w);
  assert.deepEqual({ ...auth, expires: 0 }, { access: 'A1', refresh: 'R1', expires: 0, client: 'c1', secret: '', basic: false, endpoint: `${AS}/token`, resource: MCP });
  assert.ok(Math.abs(auth.expires - Date.now() - 3600e3) < 5000);
  assert.deepEqual(w.registered.redirect_uris, [REDIRECT]);
  const q = Object.fromEntries(w.page.searchParams);
  assert.equal(q.x, '1', 'the page keeps its own parameters');
  assert.deepEqual([q.response_type, q.client_id, q.code_challenge_method, q.resource, q.scope, q.redirect_uri], ['code', 'c1', 'S256', MCP, 'read write offline_access', REDIRECT]);
  assert.deepEqual([w.token.get('client_id'), w.token.get('resource'), w.token.get('redirect_uri')], ['c1', MCP, REDIRECT]);
  assert.deepEqual(cleanServers([{ name: 'A', url: MCP, oauth: auth }])[0].oauth, auth);
});

test('mcp sign-in: a client given a secret uses it the way it was told to', async () => {
  const w = world({ client: { client_secret: 's&1', token_endpoint_auth_method: 'client_secret_basic' } });
  assert.equal((await go(w)).basic, true);
  assert.equal(w.tokenAuth, `Basic ${Buffer.from('c1:s%261').toString('base64')}`);
  assert.equal(w.token.get('client_secret'), null);
  const p = world({ client: { client_secret: 's2' } });
  await go(p);
  assert.equal(p.token.get('client_secret'), 's2');
});

test('mcp sign-in: refusals and unsafe answers stop it', async () => {
  const no = (w, re) => assert.rejects(go(w), re);
  await no(world({ about: { resource: 'https://other.test/' } }), /a different server/);
  await no(world({ meta: { token_endpoint: 'http://login.test/token' } }), /not a secure/);
  await no(world({ meta: { authorization_endpoint: 'javascript:alert(1)' } }), /not a secure/);
  await no(world({ meta: { code_challenge_methods_supported: ['plain'] } }), /PKCE/);
  await no(world({ meta: { registration_endpoint: undefined } }), /Use a token instead/);
  await no(Object.assign(world(), { answer: { state: 'other' } }), /a different request/);
  await no(Object.assign(world(), { answer: { iss: 'https://evil.test' } }), /different sign-in server/);
  await no(Object.assign(world(), { answer: { error: 'access_denied', code: '' } }), /declined/);
  await no(Object.assign(world(), { answer: { code: 'WRONG' } }), /not accepted invalid_grant \(400\)/);
  await assert.rejects(discover(MCP, '', world({ noAbout: true }).fetch), /doesn’t say how to sign in/);
  assert.equal((await discover(MCP, '', world({ noMeta: true }).fetch)).authorize, 'https://login.test/authorize', 'the usual paths');
});

test('mcp client: renews a sign-in before it runs out or when it is refused, and says when it can’t', async () => {
  const w = world(), auth = await go(w), kept = [];
  const c = new McpClient({ url: MCP, fetch: w.fetch, oauth: { ...auth, expires: Date.now() + 1000 }, onOauth: (o) => kept.push(o) });
  assert.equal((await c.listTools())[0].name, 'hello');
  assert.deepEqual(kept.map((o) => o.access), ['A2']);
  w.valid.clear();
  // Two calls refused together renew once.
  await Promise.all([c.call('tools/list', {}), c.call('tools/list', {})]);
  assert.deepEqual(kept.map((o) => o.access), ['A2', 'A3']);
  w.valid.clear(); w.refresh = 'gone';
  await assert.rejects(c.call('tools/list', {}), (e) => /sign in again in Settings/.test(e.message) && /resource_metadata/.test(e.auth.header));
  await assert.rejects(new McpClient({ url: MCP, fetch: w.fetch }).listTools(), (e) => /needs a token or a sign-in/.test(e.message) && !!e.auth);
});

test('mcp sign-in: tokens stay out of exports; challenges and stored sign-ins are read safely', () => {
  const s = { mcp: [{ name: 'A', url: MCP, oauth: { access: 'access-token-1', refresh: 'refresh-token-1', secret: 'secret-value-1', client: 'c', endpoint: AS } }] };
  for (const v of ['access-token-1', 'refresh-token-1', 'secret-value-1']) { assert.ok(settingSecrets(s).includes(v)); assert.ok(!JSON.stringify(exportSettings(s)).includes(v)); }
  assert.deepEqual(parseChallenge('Bearer realm="a, \\"b\\"", error=invalid_token,scope="x y"'), { realm: 'a, "b"', error: 'invalid_token', scope: 'x y' });
  for (const a of [null, 'x', {}, { access: 'a' }]) assert.equal(cleanAuth(a), null);
});
