// Uploads a zip to addons.mozilla.org (AMO) with the AMO API, no dependencies.
//
//   AMO_JWT_ISSUER=... AMO_JWT_SECRET=... node scripts/upload-amo.mjs dist/tuffagent-1.38.0-firefox.zip
//   add --submit to also create the version, which sends it to review
//
// Without --submit it only uploads the zip and waits for AMO's validation, so
// nothing is submitted and nothing shows up on the listing. (web-ext sign can't
// do that: it always creates the version.) The add-on id is read from the
// Firefox manifest inside the zip's source, i.e. manifest.json in this repo.
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const API = 'https://addons.mozilla.org/api/v5/addons';
const args = process.argv.slice(2);
const submit = args.includes('--submit');
const zip = args.find((a) => !a.startsWith('--'));
const { AMO_JWT_ISSUER: issuer, AMO_JWT_SECRET: secret } = process.env;
if (!zip || !issuer || !secret) {
  console.error('Usage: AMO_JWT_ISSUER=... AMO_JWT_SECRET=... node scripts/upload-amo.mjs <firefox.zip> [--submit]');
  process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
const addonId = manifest.browser_specific_settings?.gecko?.id;
if (!addonId) { console.error('manifest.json has no browser_specific_settings.gecko.id'); process.exit(1); }

const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
// AMO wants a fresh short-lived JWT (HS256) on each request.
function auth() {
  const iat = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64({ iss: issuer, jti: randomUUID(), iat, exp: iat + 60 });
  const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return { Authorization: `JWT ${head}.${body}.${sig}` };
}
async function call(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { ...auth(), ...(init.headers || {}) } });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${url} -> ${res.status}: ${typeof data === 'string' ? data : JSON.stringify(data)}`);
  return data;
}

const form = new FormData();
form.set('channel', 'listed');
form.set('upload', new Blob([readFileSync(zip)]), basename(zip));
let up = await call(`${API}/upload/`, { method: 'POST', body: form });
console.log(`Uploaded ${basename(zip)} (upload ${up.uuid}), waiting for validation...`);

for (let i = 0; !up.processed && i < 60; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  up = await call(`${API}/upload/${up.uuid}/`);
}
if (!up.processed) { console.error('AMO did not finish validating within 5 minutes.'); process.exit(1); }
const v = up.validation || {};
for (const m of (v.messages || []).filter((x) => x.type === 'error' || x.type === 'warning')) {
  console.log(`${m.type}: ${m.message}${m.file ? ` (${m.file})` : ''}`);
}
if (!up.valid) { console.error('AMO validation failed.'); process.exit(1); }
console.log(`Validation passed (${v.warnings ?? 0} warnings, ${v.notices ?? 0} notices).`);

if (!submit) {
  console.log('Draft mode: stopping here, no version created. Re-run with --submit to send it to review.');
  process.exit(0);
}
const ver = await call(`${API}/addon/${encodeURIComponent(addonId)}/versions/`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ upload: up.uuid }),
});
console.log(`Submitted version ${ver.version} (id ${ver.id}) to AMO for review.`);
