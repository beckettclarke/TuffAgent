// Signing in to an MCP server with OAuth (the MCP authorization spec, 2025-06-18):
// find the server's authorization server, register there, send the user to its
// sign-in page with PKCE, and trade the code it returns for tokens.
//
// No server of ours and no `identity` permission: the page returns to a loopback
// address nobody listens on, and the panel reads the code from the address of the
// tab it opened (sidepanel.js, which passes that in as `open`). The code is worth
// nothing without the PKCE verifier, which never leaves the panel.
//
// A sign-in is kept with its server: { access, refresh, expires, client, secret,
// basic, endpoint, resource }.

export const REDIRECT = 'http://127.0.0.1:47391/tuffagent-oauth';
const TIMEOUT_MS = 20000;

const b64url = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const challengeOf = async (verifier) => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));

// The parameters of a WWW-Authenticate: Bearer header.
export function parseChallenge(header) {
  const out = {};
  for (const m of String(header || '').matchAll(/([a-z_]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,"]+))/gi)) out[m[1].toLowerCase()] = m[2] != null ? m[2].replace(/\\(.)/g, '$1') : m[3];
  return out;
}

// Codes and tokens only travel over https, or to this machine.
function safeUrl(u, what) {
  let url;
  try { url = new URL(u); } catch { throw new Error(`The server gave no usable ${what}.`); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname))) throw new Error(`The server's ${what} is not a secure (https) address.`);
  return url;
}

async function ask(f, url, init = {}) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await f(String(url), { ...init, credentials: 'omit', headers: { Accept: 'application/json', ...init.headers }, signal: ctl.signal });
    const body = await res.text();
    let json = null;
    try { json = JSON.parse(body); } catch {}
    return { ok: res.ok, status: res.status, json: json && typeof json === 'object' ? json : null };
  } catch (e) {
    throw ctl.signal.aborted ? new Error(`${new URL(url).host} did not answer.`) : e;
  } finally { clearTimeout(t); }
}
const said = (r) => [r.json?.error_description || r.json?.error || r.json?.message || '', `(${r.status})`].filter(Boolean).join(' ').slice(0, 200);

// A well-known document for an address that may have a path: the name goes between the two.
const wellKnown = (url, name) => { const path = url.pathname.replace(/\/+$/, ''); return [...new Set([`${url.origin}/.well-known/${name}${path}`, `${url.origin}/.well-known/${name}`])]; };

// Where to sign in for a server: { resource, scope, issuer, authorize, endpoint, register }.
export async function discover(serverUrl, header, f) {
  const server = safeUrl(serverUrl, 'address'), challenge = parseChallenge(header);
  const first = async (urls, wants) => {
    for (const u of urls) { const r = await ask(f, safeUrl(u, 'sign-in description')).catch(() => null); if (r?.ok && r.json && wants(r.json)) return r.json; }
    return null;
  };
  const about = await first([...(challenge.resource_metadata ? [challenge.resource_metadata] : []), ...wellKnown(server, 'oauth-protected-resource')], (j) => Array.isArray(j.authorization_servers) && j.authorization_servers.length);
  // The description must be about this server, or a token meant for another could be asked for.
  if (about?.resource && safeUrl(about.resource, 'resource').origin !== server.origin) throw new Error('The server describes the sign-in of a different server.');
  const issuer = safeUrl(about ? about.authorization_servers[0] : server.origin, 'sign-in server');
  const path = issuer.pathname.replace(/\/+$/, '');
  const meta = await first([...wellKnown(issuer, 'oauth-authorization-server'), ...wellKnown(issuer, 'openid-configuration'), ...(path ? [`${issuer.origin}${path}/.well-known/openid-configuration`] : [])], (j) => j.authorization_endpoint && j.token_endpoint);
  if (!about && !meta) throw new Error('The server doesn’t say how to sign in. If it takes a token, paste one.');
  if (meta?.code_challenge_methods_supported && !meta.code_challenge_methods_supported.includes('S256')) throw new Error('The sign-in server doesn’t support PKCE (S256).');
  const scopes = challenge.scope ? challenge.scope.split(/\s+/) : [...(about?.scopes_supported || [])];
  // What lets a sign-in be renewed without the user, where it has to be asked for.
  if (scopes.length && meta?.scopes_supported?.includes('offline_access') && !scopes.includes('offline_access')) scopes.push('offline_access');
  server.hash = '';
  return {
    resource: about?.resource || server.href, scope: scopes.join(' '), issuer: meta?.issuer || '',
    // A server without the document keeps to the usual paths (the 2025-03-26 spec).
    authorize: safeUrl(meta?.authorization_endpoint || `${issuer.origin}/authorize`, 'sign-in page').href,
    endpoint: safeUrl(meta?.token_endpoint || `${issuer.origin}/token`, 'token address').href,
    register: meta && !meta.registration_endpoint ? '' : safeUrl(meta?.registration_endpoint || `${issuer.origin}/register`, 'registration address').href,
  };
}

async function register(at, f) {
  if (!at.register) throw new Error('Its sign-in server doesn’t let new apps register themselves. Use a token instead.');
  const r = await ask(f, at.register, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'TuffAgent', redirect_uris: [REDIRECT], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
      token_endpoint_auth_method: 'none', application_type: 'native', ...(at.scope ? { scope: at.scope } : {}),
    }),
  });
  if (!r.ok || !r.json?.client_id) throw new Error(`Its sign-in server refused to register TuffAgent ${said(r)}. Use a token instead.`);
  return { client: String(r.json.client_id), secret: String(r.json.client_secret || ''), basic: r.json.token_endpoint_auth_method === 'client_secret_basic' };
}

// One request to the token endpoint, as the sign-in to keep.
async function tokens(auth, params, f) {
  const body = new URLSearchParams({ ...params, resource: auth.resource }), headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  if (auth.secret && auth.basic) headers.Authorization = `Basic ${btoa(`${encodeURIComponent(auth.client)}:${encodeURIComponent(auth.secret)}`)}`;
  else { body.set('client_id', auth.client); if (auth.secret) body.set('client_secret', auth.secret); }
  const r = await ask(f, safeUrl(auth.endpoint, 'token address'), { method: 'POST', headers, body: body.toString() });
  if (!r.ok || !r.json?.access_token) throw Object.assign(new Error(`The sign-in was not accepted ${said(r)}.`), { refused: r.status >= 400 && r.status < 500 && r.status !== 429 });
  const life = Number(r.json.expires_in);
  return { ...auth, access: String(r.json.access_token), refresh: String(r.json.refresh_token || auth.refresh || ''), expires: life > 0 ? Date.now() + life * 1000 : 0 };
}

/**
 * Signs in. header: the server's WWW-Authenticate, if it sent one. open(url,
 * { redirect, state }) shows the page and resolves to the address it returned to.
 */
export async function signIn({ url, header = '', open, fetch: f = globalThis.fetch.bind(globalThis) }) {
  const at = await discover(url, header, f);
  const app = await register(at, f);
  const verifier = random(48), state = random(24), page = new URL(at.authorize);
  const q = { response_type: 'code', client_id: app.client, redirect_uri: REDIRECT, code_challenge: await challengeOf(verifier), code_challenge_method: 'S256', state, resource: at.resource, ...(at.scope ? { scope: at.scope } : {}) };
  for (const [k, v] of Object.entries(q)) page.searchParams.set(k, v);
  const back = new URL(await open(page.href, { redirect: REDIRECT, state })).searchParams;
  if (back.get('state') !== state) throw new Error('The sign-in page returned an answer to a different request.');
  if (back.get('iss') && at.issuer && back.get('iss') !== at.issuer) throw new Error('A different sign-in server answered.');
  if (back.get('error')) throw new Error(back.get('error') === 'access_denied' ? 'The sign-in was declined.' : `The sign-in failed: ${(back.get('error_description') || back.get('error')).slice(0, 200)}`);
  if (!back.get('code')) throw new Error('The sign-in page returned no code.');
  return tokens({ ...app, endpoint: at.endpoint, resource: at.resource }, { grant_type: 'authorization_code', code: back.get('code'), code_verifier: verifier, redirect_uri: REDIRECT }, f);
}

// New tokens for a sign-in that ran out. An error with `refused` means signing in again.
export const renew = (auth, f) => tokens(auth, { grant_type: 'refresh_token', refresh_token: auth.refresh }, f);

// A sign-in as the settings keep it, or null.
export function cleanAuth(a) {
  if (!a || typeof a !== 'object' || !a.access || !a.client || !a.endpoint) return null;
  const s = (k) => String(a[k] || '');
  return { access: s('access'), refresh: s('refresh'), expires: Number(a.expires) || 0, client: s('client'), secret: s('secret'), basic: !!a.basic, endpoint: s('endpoint'), resource: s('resource') };
}
