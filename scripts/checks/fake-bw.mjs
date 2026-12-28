#!/usr/bin/env node
// Bitwarden's command-line tool as the companion sees it, for scripts/check-companion.mjs: the
// commands it uses, answering as version 2026.11.2 does with BW_RESPONSE set.
//
//   node scripts/fake-bw.mjs <state file> <bw's own words>
//
// The state file, { in, session, log }, is what the real one keeps in its data folder; the check
// writes `in`. log has the words each was started with, to see that nothing secret is among them.
import fs from 'node:fs';

const [file, ...words] = process.argv.slice(2), state = JSON.parse(fs.readFileSync(file, 'utf8'));
const MASTER = 'correct horse battery', open = !!state.session && process.env.BW_SESSION === state.session;
const site = (uri, match) => ({ uri, ...(match == null ? {} : { match }) });
const item = (n, name, username, password, uris, more = {}) => ({ type: 1, reprompt: 0, id: `22222222-2222-4222-8222-${String(n).padStart(12, '0')}`, collectionIds: [], object: 'item', name, fields: [], login: { uris, username, password, totp: null }, ...more });
const items = [
  item(1, 'Shop', 'ada@example.test', 'Corr3ct!horse&battery', [site('http://127.0.0.1', 0)]),
  item(2, 'Clinic', 'patient-7', 'cl1nic-Secret', [site('https://clinic.test')]),
  item(3, 'Guarded', 'guard@example.test', 'gu4rded-Secret', [site('http://127.0.0.1')], { reprompt: 1 }),
];
items[0].login.totp = 'JBSWY3DPEHPK3PXP';

const save = () => fs.writeFileSync(file, JSON.stringify(state));
const say = (o, code = 0) => { state.log.push(words.join(' ')); save(); console.log(JSON.stringify(o)); process.exit(code); };
const yes = (data) => say({ success: true, data }), no = (message) => say({ success: false, message }, 1);

if (process.env.BW_RESPONSE !== 'true') no('The companion always asks for JSON.');
if (words[0] === 'status') yes({ object: 'template', template: { serverUrl: null, lastSync: null, ...(state.in ? { userEmail: 'ada@example.test' } : {}), status: !state.in ? 'unauthenticated' : open ? 'unlocked' : 'locked' } });
if (!state.in) no('You are not logged in.');
if (words[0] === 'unlock') {
  // Without a password it looks for the desktop app, then asks: with nobody to ask it says nothing.
  if (words[1] !== '--passwordenv') { state.log.push('unlock'); save(); process.exit(0); }
  if (process.env[words[2]] !== MASTER) no('Cryptography error, The decryption operation failed');
  state.session = `key-${Date.now()}`;
  yes({ noColor: false, object: 'message', title: 'Your vault is now unlocked!', message: '\n…', raw: state.session });
}
if (!open) no('Vault is locked.');
if (words[0] === 'sync') yes({ noColor: false, object: 'message', title: 'Syncing complete.', message: null });
if (words[0] === 'list') {
  const host = new URL(words[3]).hostname;
  yes({ object: 'list', data: items.filter((i) => i.login.uris.some((u) => new URL(u.uri).hostname === host)) });
}
if (words[0] === 'get') {
  const i = items.find((x) => x.id === words[2]);
  if (!i) no('Not found.');
  if (words[1] === 'item') yes(i);
  if (words[1] === 'totp') yes({ object: 'string', data: '246810' });
}
no('Unknown command.');
