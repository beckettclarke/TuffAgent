// Settings › Data › Backup: settings, site notes, saved prompts and context
// files to one JSON file and back, and Reset to defaults. Provider keys and
// base URLs never go into a backup and are never replaced by one: they stay
// on this device (as in a chat export). Pure helpers; the panel reads and
// writes chrome.storage.local.

// Settings that are about the provider connection, not preferences.
const CONNECTION = ['keys', 'apiKey', 'bases', 'mcp'];
// Kept out of a backup: the connection, and per-device state (the sync switch is per device too).
const NOT_BACKED_UP = new Set([...CONNECTION, 'recent', 'v', 'syncSettings']);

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
    memory: (memory || []).map(({ id, sites, content, enabled, created }) => ({ id, sites, content, enabled, created })),
    savedPrompts: (savedPrompts || []).map(({ id, name, text, created }) => ({ id, name, text, created })),
    contextFiles: (contextFiles || []).map(({ id, name, content, chars, always, created }) => ({ id, name, content, chars, always, created })),
  };
}

// A backup file, checked. Each section is null when the file doesn't have it.
// Returns { settings, memory, savedPrompts, contextFiles, exportedAt, version } or { error }.
export function readBackup(data, defaults) {
  if (!isObj(data) || data.app !== 'TuffAgent' || data.kind !== 'backup') {
    return { error: isObj(data) && Array.isArray(data.chats) ? 'That is a chat export, not a settings backup.' : 'That isn’t a TuffAgent backup file.' };
  }
  const list = (v, ok) => (Array.isArray(v) ? v.filter(ok) : null);
  const str = (v) => typeof v === 'string';
  return {
    settings: isObj(data.settings) ? cleanSettings(data.settings, defaults) : null,
    memory: list(data.memory, (m) => isObj(m) && Array.isArray(m.sites) && m.sites.every(str) && str(m.content) && m.content.trim()),
    savedPrompts: list(data.savedPrompts, (p) => isObj(p) && str(p.name) && str(p.text)),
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
  for (const k of ['recent', 'v', 'syncSettings']) if (k in current) next[k] = current[k];
  const connected = (id) => !!current.keys?.[id] || (id === 'custom' && !!current.bases?.custom);
  if (!connected(next.backend)) { next.backend = current.backend; next.model = current.model; }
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
  if ('syncSettings' in current) next.syncSettings = current.syncSettings;
  return next;
}
