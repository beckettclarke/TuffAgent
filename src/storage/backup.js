// Settings › Usage and data › Backup: settings, site notes, saved prompts and context
// files to one JSON file and back, and Reset to defaults. Provider keys and
// base URLs never go into a backup and are never replaced by one: they stay
// on this device (as in a chat export). Pure helpers; the panel reads and
// writes chrome.storage.local.
import { fallbackRef, parseRef } from '../llm/backends.js';

// Settings that are about the provider connection, not preferences.
const CONNECTION = ['keys', 'apiKey', 'bases', 'mcp'];
// Kept out of a backup: the connection, and per-device state (the sync switch is per device too).
const NOT_BACKED_UP = new Set([...CONNECTION, 'recent', 'v', 'syncSettings', 'syncLists']);

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const kindOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);

// Only settings the panel knows, of the type its default has.
export function cleanSettings(raw, defaults) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (NOT_BACKED_UP.has(k) || !(k in defaults)) continue;
    const d = defaults[k];
    if (kindOf(v) !== kindOf(d)) continue;
    out[k] = isObj(d) ? { ...v } : v;
  }
  return out;
}

export function makeBackup({ settings = {}, memory = [], savedPrompts = [], contextFiles = [] } = {}, { version = '', now = Date.now() } = {}) {
  const s = {};
  for (const [k, v] of Object.entries(settings)) if (!NOT_BACKED_UP.has(k)) s[k] = v;
  return {
    app: 'TuffAgent', kind: 'backup', format: 1, version, exportedAt: new Date(now).toISOString(),
    settings: s,
    fallbackRefs: true,
    memory: (memory || []).map(({ id, sites, content, enabled, created }) => ({ id, sites, content, enabled, created })),
    savedPrompts: (savedPrompts || []).map(({ id, name, text, created, sites }) => ({ id, name, text, created, ...(sites?.length ? { sites } : {}) })),
    contextFiles: (contextFiles || []).map(({ id, name, content, chars, always, created }) => ({ id, name, content, chars, always, created })),
  };
}

// A backup file, checked. Each section is null when the file doesn't have it.
// Returns { settings, memory, savedPrompts, contextFiles, exportedAt, version } or { error }.
export function readBackup(data, defaults) {
  if (!isObj(data) || data.app !== 'TuffAgent' || data.kind !== 'backup') {
    return { error: isObj(data) && Array.isArray(data.chats) ? 'That is a chat export, not a settings backup. Import it under Chat history, above.' : 'That isn’t a TuffAgent backup file.' };
  }
  const list = (v, ok) => (Array.isArray(v) ? v.filter(ok) : null);
  const str = (v) => typeof v === 'string';
  const settings = isObj(data.settings) ? cleanSettings(data.settings, defaults) : null;
  // A backup from before a fallback named its provider: it was on the backup's main one.
  if (settings?.fallback) settings.fallback = fallbackRef(settings.fallback, settings.backend, data.fallbackRefs ? 5 : 4);
  return {
    settings,
    memory: list(data.memory, (m) => isObj(m) && Array.isArray(m.sites) && m.sites.every(str) && str(m.content) && m.content.trim()),
    savedPrompts: list(data.savedPrompts, (p) => isObj(p) && str(p.name) && str(p.text))?.map(({ sites, ...p }) => (Array.isArray(sites) && sites.length && sites.every(str) ? { ...p, sites } : p)),
    contextFiles: list(data.contextFiles, (f) => isObj(f) && str(f.name) && str(f.content)),
    exportedAt: str(data.exportedAt) ? data.exportedAt : '',
    version: str(data.version) ? data.version : '',
  };
}

// The settings after an import: the file's preferences over the defaults, with
// this device's provider connection (keys, base URLs, chosen provider and model
// when the file's provider isn't connected here) kept.
export function importSettings(current, imported, defaults) {
  const next = structuredClone(defaults);
  // Objects (the expert's settings, prices) are merged over their defaults, as at boot.
  for (const [k, v] of Object.entries(cleanSettings(imported, defaults))) next[k] = isObj(v) ? { ...next[k], ...v } : v;
  for (const k of CONNECTION) if (k in current) next[k] = current[k];
  for (const k of ['recent', 'v', 'syncSettings', 'syncLists']) if (k in current) next[k] = current[k];
  const connected = (id) => !!current.keys?.[id] || (id === 'custom' && !!current.bases?.custom);
  if (!connected(next.backend)) { next.backend = current.backend; next.model = current.model; next.fallback = current.fallback || ''; }
  if (next.fallback && !connected(parseRef(next.fallback).backend)) next.fallback = current.fallback || '';
  if (next.consult?.backend && !connected(next.consult.backend) && current.consult) next.consult = { ...next.consult, backend: current.consult.backend, model: current.consult.model };
  return next;
}

// Reset to defaults. keepKeys: the provider connection and the model chosen on
// it stay (otherwise the next message would ask to connect again).
export function resetSettings(current, defaults, { keepKeys = true } = {}) {
  // A copy: the panel changes some settings in place, which must not reach the defaults.
  const next = structuredClone(defaults);
  if (keepKeys) {
    for (const k of CONNECTION) if (k in current) next[k] = current[k];
    next.backend = current.backend ?? defaults.backend;
    next.model = current.model ?? defaults.model;
  } else {
    next.keys = {};
    next.bases = {};
  }
  if (Array.isArray(current.recent)) next.recent = current.recent;
  for (const k of ['syncSettings', 'syncLists']) if (k in current) next[k] = current[k];
  return next;
}

// ── Chat export ("Export log", /export) ──
// A chat export is meant to be shared in a bug report, so it carries no
// connection details and nothing typed into the form-fill profile: provider
// keys are dropped, base URLs, MCP servers and the profile become a marker.
export const REMOVED = '[removed from export]';
const PROFILE_BLOCK = /<user_profile>[\s\S]*?(?:<\/user_profile>|$)/g;

// The strings typed into the connection settings, longest first, so none of
// them can leave in an error message, a log entry or the system prompt either.
export function settingSecrets(s = {}) {
  const out = new Set();
  const add = (v) => { v = String(v ?? '').trim(); if (v.length >= 6) { out.add(v); out.add(v.replace(/\/+$/, '')); } };
  for (const v of Object.values(isObj(s.keys) ? s.keys : {})) add(v);
  add(s.apiKey);
  for (const v of Object.values(isObj(s.bases) ? s.bases : {})) add(v);
  for (const m of Array.isArray(s.mcp) ? s.mcp : []) { add(m?.url); add(m?.token); add(m?.oauth?.access); add(m?.oauth?.refresh); add(m?.oauth?.secret); for (const v of Object.values(isObj(m?.headers) ? m.headers : {})) { add(v); add(String(v).split(' ').pop()); } }
  return [...out].filter((v) => v.length >= 6).sort((a, b) => b.length - a.length);
}

// The settings as an export shows them.
export function exportSettings(s = {}) {
  const { keys, apiKey, recent, bases, mcp, profile, ...rest } = s;
  const out = { ...rest };
  if (isObj(bases) && Object.keys(bases).length) out.bases = REMOVED;
  if (Array.isArray(mcp) && mcp.length) out.mcp = `${REMOVED} (${mcp.length} server${mcp.length === 1 ? '' : 's'})`;
  if (profile) out.profile = REMOVED;
  return out;
}

// One string with the profile block and every secret taken out.
export function scrubText(t, secrets = []) {
  let s = String(t);
  if (s.includes('<user_profile>')) s = s.replace(PROFILE_BLOCK, `<user_profile>${REMOVED}</user_profile>`);
  for (const v of secrets) if (s.includes(v)) s = s.split(v).join(REMOVED);
  return s;
}

// Every string in an export (messages, log, system prompt) scrubbed.
export function scrubExport(value, secrets = []) {
  if (typeof value === 'string') return scrubText(value, secrets);
  if (Array.isArray(value)) return value.map((v) => scrubExport(v, secrets));
  if (isObj(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = scrubExport(v, secrets);
    return out;
  }
  return value;
}
