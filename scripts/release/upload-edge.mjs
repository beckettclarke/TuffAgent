// Uploads a zip to Microsoft Edge Add-ons with the Partner Center publish API
// (v1, API key), no dependencies.
//
//   EDGE_PRODUCT_ID=... EDGE_CLIENT_ID=... EDGE_API_KEY=... node scripts/release/upload-edge.mjs dist/tuffagent-1.39.0-edge.zip
//   add --submit to also publish the draft, which sends it to review
//
// Without --submit it only replaces the draft's package, so you press Publish
// in Partner Center yourself. The API refuses an upload while an earlier
// submission is still in review.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const args = process.argv.slice(2);
const submit = args.includes('--submit');
const zip = args.find((a) => !a.startsWith('--'));
const { EDGE_PRODUCT_ID: product, EDGE_CLIENT_ID: clientId, EDGE_API_KEY: apiKey } = process.env;
if (!zip || !product || !clientId || !apiKey) {
  console.error('Usage: EDGE_PRODUCT_ID=... EDGE_CLIENT_ID=... EDGE_API_KEY=... node scripts/release/upload-edge.mjs <edge.zip> [--submit]');
  process.exit(1);
}
const base = `https://api.addons.microsoftedge.microsoft.com/v1/products/${encodeURIComponent(product)}/submissions`;
const headers = { Authorization: `ApiKey ${apiKey}`, 'X-ClientID': clientId };

async function call(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { ...headers, ...(init.headers || {}) } });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${url} -> ${res.status}: ${text}`);
  return { res, text };
}
// Both calls answer 202 with the operation to poll in the Location header.
async function wait(url, what) {
  for (let i = 0; i < 60; i++) {
    const { text } = await call(url);
    const op = text ? JSON.parse(text) : {};
    if (op.status === 'Succeeded') return op;
    if (op.status === 'Failed') {
      console.error(`${what} failed: ${op.message || ''} ${op.errorCode || ''} ${JSON.stringify(op.errors || '')}`);
      process.exit(1);
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  console.error(`${what} did not finish within 5 minutes.`);
  process.exit(1);
}
const operationId = (res) => (res.headers.get('location') || '').split('/').pop();

const up = await call(`${base}/draft/package`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/zip' },
  body: readFileSync(zip),
});
await wait(`${base}/draft/package/operations/${operationId(up.res)}`, 'Upload');
console.log(`Uploaded ${basename(zip)} to the draft.`);

if (!submit) {
  console.log('Draft mode: stopping here, nothing sent to review. Publish it in Partner Center, or re-run with --submit.');
  process.exit(0);
}
const pub = await call(base, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ notes: `Automated release of ${basename(zip)}` }),
});
await wait(`${base}/operations/${operationId(pub.res)}`, 'Publish');
console.log('Submitted to Edge Add-ons for review.');
