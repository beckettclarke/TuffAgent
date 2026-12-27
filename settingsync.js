// Settings › Usage and data › Sync › Sync settings (D10): preferences mirrored to
// chrome.storage.sync, so the same choices follow the user to their other
// browsers signed in to the same account. On by default. Notes, prompts and
// scheduled tasks have a switch of their own (listsync.js).
//
// One sync item per setting ("s:<name>"), so a change writes only what changed
// and two browsers changing different settings don't overwrite each other.
// Never synced: provider keys and base URLs (backup.js CONNECTION); the
// provider and model choices (main, fallback and expert), which only work
// with this device's keys; the form-fill profile (personal details); the
// panel mode (it locks a tab in this window); per-device state; and the
// switch itself. Pure helpers; the panel does the
// storage calls.

import { cleanSettings } from './backup.js';

export const SYNC_PREFIX = 's:';
// Stays on this device.
export const LOCAL_ONLY = new Set(['keys', 'apiKey', 'bases', 'mcp', 'backend', 'model', 'fallback', 'consult', 'mode', 'recent', 'v', 'profile', 'syncSettings', 'syncLists']);
// chrome.storage.sync limits: QUOTA_BYTES_PER_ITEM counts the key plus its value as JSON.
export const ITEM_BYTES = 8192;
export const TOTAL_BYTES = 102400;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const bytes = (s) => new TextEncoder().encode(s).length;

// The sync items for these settings: { items: { 's:theme': 'dark', … }, tooBig: ['instructions'] }.
// A setting too large for one item stays on this device and is named in tooBig.
export function syncItems(settings, defaults) {
  const items = {};
  const tooBig = [];
  let total = 0;
  for (const k of Object.keys(defaults)) {
    if (LOCAL_ONLY.has(k) || !(k in settings) || settings[k] === undefined) continue;
    const key = SYNC_PREFIX + k;
    const size = bytes(key) + bytes(JSON.stringify(settings[k]));
    if (size > ITEM_BYTES || total + size > TOTAL_BYTES) { tooBig.push(k); continue; }
    total += size;
    items[key] = settings[k];
  }
  return { items, tooBig };
}

// The items that differ from what was last written to (or read from) sync.
// sent: { 's:theme': '"dark"', … } as JSON text.
export function changedItems(items, sent = {}) {
  const out = {};
  for (const [k, v] of Object.entries(items)) if (sent[k] !== JSON.stringify(v)) out[k] = v;
  return out;
}

// The settings changed here that sync doesn't have yet, by name. sent: what sync last had for each,
// as above. known: only count those sync has had before. That is for a launch, where a setting
// it never had from this browser says nothing about which side is newer, so sync's goes in.
// Too big to send counts too: it stays here, and an older one from sync mustn't replace it.
export function unsentKeys(settings, defaults, sent = {}, { known = false } = {}) {
  const out = new Set();
  for (const k of Object.keys(defaults)) {
    if (LOCAL_ONLY.has(k) || settings[k] === undefined) continue;
    const had = sent[SYNC_PREFIX + k];
    if (had === undefined ? !known : had !== JSON.stringify(settings[k])) out.add(k);
  }
  return out;
}
// Settings from sync storage, checked: only known settings of the right type,
// never a LOCAL_ONLY one. raw is everything chrome.storage.sync.get(null) gave.
export function readSynced(raw, defaults) {
  const plain = {};
  if (!isObj(raw)) return plain;
  for (const [k, v] of Object.entries(raw)) {
    if (!k.startsWith(SYNC_PREFIX)) continue;
    const name = k.slice(SYNC_PREFIX.length);
    if (!LOCAL_ONLY.has(name)) plain[name] = v;
  }
  return cleanSettings(plain, defaults);
}

// The settings after what another browser synced: { next, changed }.
// skip: settings changed here that haven't been sent yet (they win).
export function applySynced(current, synced, defaults, { skip = new Set() } = {}) {
  const next = { ...current };
  const changed = [];
  for (const [k, v] of Object.entries(synced)) {
    if (skip.has(k) || LOCAL_ONLY.has(k)) continue;
    // Objects (prices) are merged over their defaults, as at boot.
    const value = isObj(defaults[k]) ? { ...defaults[k], ...v } : v;
    if (JSON.stringify(value) === JSON.stringify(current[k])) continue;
    next[k] = value;
    changed.push(k);
  }
  return { next, changed };
}
