// Settings › Usage and data › Sync › Sync settings (settingsync.js): what goes to chrome.storage.sync,
// what comes back, and what never leaves this browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncItems, changedItems, readSynced, applySynced, unsentKeys, ITEM_BYTES, LOCAL_ONLY } from '../../src/storage/settingsync.js';
import { importSettings, resetSettings, makeBackup } from '../../src/storage/backup.js';

const DEFAULTS = {
  backend: 'openrouter', model: 'a/b', keys: {}, bases: {}, prices: {}, fallback: '',
  consult: { enabled: false, model: 'm', effort: 'medium' }, theme: 'system', mode: 'full', maxSteps: 100,
  recent: [], v: 4, instructions: '', siteRules: [], profile: { name: '' }, syncSettings: false,
};

test('sync: keys, the model, the profile, the mode and the switch never go up', () => {
  const S = {
    ...DEFAULTS, keys: { openrouter: 'sk-secret' }, bases: { custom: 'http://x' }, backend: 'anthropic', model: 'claude',
    fallback: 'c/d', consult: { enabled: true, model: 'big', effort: 'high' }, profile: { name: 'Ada' }, mode: 'tab',
    recent: ['r'], syncSettings: true, theme: 'dark', siteRules: [{ host: 'bank.com', rule: 'blocked' }],
  };
  const { items, tooBig } = syncItems(S, DEFAULTS);
  const json = JSON.stringify(items);
  assert.ok(!/sk-secret|http:\/\/x|claude|Ada|big|"r"/.test(json), json);
  assert.deepEqual(Object.keys(items).sort(), ['s:instructions', 's:maxSteps', 's:prices', 's:siteRules', 's:theme']);
  assert.equal(items['s:theme'], 'dark');
  assert.deepEqual(tooBig, []);
  for (const k of ['keys', 'bases', 'backend', 'model', 'consult', 'profile', 'syncSettings', 'mode']) assert.ok(LOCAL_ONLY.has(k), k);
});

test('sync: a setting too big for one item stays here and is named', () => {
  const { items, tooBig } = syncItems({ ...DEFAULTS, instructions: 'x'.repeat(ITEM_BYTES) }, DEFAULTS);
  assert.ok(!('s:instructions' in items));
  assert.deepEqual(tooBig, ['instructions']);
  // Bytes, not characters: 3000 three-byte characters are 9000 bytes.
  assert.deepEqual(syncItems({ ...DEFAULTS, instructions: '€'.repeat(3000) }, DEFAULTS).tooBig, ['instructions']);
});

test('sync: only what changed since the last write goes up', () => {
  const { items } = syncItems({ ...DEFAULTS, theme: 'dark' }, DEFAULTS);
  const sent = Object.fromEntries(Object.entries(items).map(([k, v]) => [k, JSON.stringify(v)]));
  assert.deepEqual(changedItems(items, sent), {});
  const after = syncItems({ ...DEFAULTS, theme: 'light' }, DEFAULTS).items;
  assert.deepEqual(changedItems(after, sent), { 's:theme': 'light' });
  assert.deepEqual(Object.keys(changedItems(items, {})).length, Object.keys(items).length);
});

test('sync: what comes back is checked like a backup, and local-only settings are ignored', () => {
  const raw = {
    's:theme': 'dark', 's:maxSteps': 'seven', 's:unknown': 1, 's:keys': { openrouter: 'stolen' }, 's:model': 'x/y',
    's:syncSettings': false, 'theme': 'not ours', 's:prices': { 'a/b': [1, 2] },
  };
  assert.deepEqual(readSynced(raw, DEFAULTS), { theme: 'dark', prices: { 'a/b': [1, 2] } });
  assert.deepEqual(readSynced(null, DEFAULTS), {});
});

test('sync: applying keeps unsent local changes and reports only real changes', () => {
  const cur = { ...DEFAULTS, keys: { openrouter: 'k' }, theme: 'light', maxSteps: 50, syncSettings: true };
  const { next, changed } = applySynced(cur, { theme: 'dark', maxSteps: 80, instructions: '' }, DEFAULTS, { skip: new Set(['maxSteps']) });
  assert.deepEqual(changed, ['theme']);
  assert.equal(next.theme, 'dark');
  assert.equal(next.maxSteps, 50, 'changed here and not sent yet');
  assert.deepEqual(next.keys, { openrouter: 'k' });
  assert.equal(next.syncSettings, true);
  assert.equal(cur.theme, 'light', 'the current settings are not changed in place');
  assert.deepEqual(applySynced(next, { theme: 'dark' }, DEFAULTS).changed, []);
});

test('sync: at launch, a change that never got sent wins, and everything else comes from sync', () => {
  const sent = Object.fromEntries(Object.entries(syncItems(DEFAULTS, DEFAULTS).items).map(([k, v]) => [k, JSON.stringify(v)]));
  const rule = [{ host: 'mybank.com', rule: 'blocked' }];
  // Blocked a site, then closed the panel before it was sent; another browser went dark meanwhile.
  const here = { ...DEFAULTS, siteRules: rule };
  const skip = unsentKeys(here, DEFAULTS, sent, { known: true });
  assert.deepEqual([...skip], ['siteRules']);
  const { next, changed } = applySynced(here, { siteRules: [], theme: 'dark' }, DEFAULTS, { skip });
  assert.deepEqual([next.siteRules, next.theme, changed], [rule, 'dark', ['theme']]);
  // Never synced here (sync just turned on, or a build from before this was kept): sync wins.
  assert.equal(unsentKeys(here, DEFAULTS, {}, { known: true }).size, 0);
  assert.ok(unsentKeys(here, DEFAULTS, {}).has('siteRules'), 'while the panel is open, it is unsent');
  // Too long to send: still not replaced by the shorter one sync has.
  assert.deepEqual([...unsentKeys({ ...DEFAULTS, instructions: 'x'.repeat(ITEM_BYTES) }, DEFAULTS, sent, { known: true })], ['instructions']);
  assert.ok(!unsentKeys({ ...DEFAULTS, model: 'other' }, DEFAULTS, {}).has('model'));
});

test('sync: the switch is per device, so a backup or reset never turns it off', () => {
  const cur = { ...DEFAULTS, syncSettings: true };
  assert.ok(!('syncSettings' in makeBackup({ settings: cur }).settings));
  assert.equal(importSettings(cur, { theme: 'dark', syncSettings: false }, DEFAULTS).syncSettings, true);
  assert.equal(resetSettings(cur, DEFAULTS).syncSettings, true);
});
