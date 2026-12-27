// Import chats (Settings › Usage and data, History): the app's own chat exports ("Export
// log (JSON)", /export) read back into History. The file is untrusted: only chats
// are taken from it (never its settings, system prompt, rules or tools), every
// field is checked for type and size and anything unknown is dropped, and what
// belonged to the machine it came from (a run still marked live, pinned rules,
// attached files, picked files, step thumbnails) doesn't come alive here.
// Imported chats get new ids, so nothing saved is overwritten; one imported
// before (the same chat, by content) is recognised and skipped. Pure helpers.

export const IMPORT_LIMITS = {
  fileBytes: 64 * 1024 * 1024, chats: 200, messages: 10_000, log: 20_000,
  text: 2_000_000, logEntry: 50_000, title: 200, versions: 50,
};

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, max = IMPORT_LIMITS.text) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const bool = (v) => (typeof v === 'boolean' ? v : undefined);
const plainStr = (v, max) => { const s = str(v, max); return s === undefined ? undefined : s.replace(/[\u0000-\u001f]/g, ' '); };
const compact = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; };

// A provider rejects tool call ids outside this (Anthropic); others are renamed, consistently.
const ID_OK = /^[A-Za-z0-9_-]{1,64}$/;

function cleanContent(c) {
  if (typeof c === 'string') return c.slice(0, IMPORT_LIMITS.text);
  if (c == null) return '';
  if (!Array.isArray(c)) return null;
  const parts = [];
  for (const p of c.slice(0, 50)) {
    if (!isObj(p)) continue;
    if (p.type === 'text' && typeof p.text === 'string') parts.push({ type: 'text', text: p.text.slice(0, IMPORT_LIMITS.text) });
    // Only images carried in the file itself; a remote address would load from the network.
    else if (p.type === 'image_url' && typeof p.image_url?.url === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(p.image_url.url) && p.image_url.url.length <= 4_000_000) parts.push({ type: 'image_url', image_url: { url: p.image_url.url } });
  }
  return parts;
}

const META_NUM = ['steps', 'ms', 'cost', 'tokens'];
function cleanMeta(m) {
  if (!isObj(m)) return undefined;
  const out = {};
  for (const k of META_NUM) if (num(m[k]) !== undefined) out[k] = m[k];
  if (m.est === true) out.est = true;
  if (isObj(m.consult)) {
    const c = compact({ tokens: num(m.consult.tokens), cost: num(m.consult.cost), calls: num(m.consult.calls), ms: num(m.consult.ms), estimated: bool(m.consult.estimated) });
    if (Object.keys(c).length) out.consult = c;
  }
  const v = plainStr(m.version, 40);
  if (v) out.version = v;
  return Object.keys(out).length ? out : undefined;
}

function cleanOutputs(list) {
  if (!Array.isArray(list)) return undefined;
  const out = [];
  for (const f of list.slice(0, 50)) {
    if (!isObj(f) || typeof f.name !== 'string') continue;
    const o = compact({ kind: f.kind === 'image' ? 'image' : 'text', name: plainStr(f.name, 200), mime: plainStr(f.mime, 100), bytes: num(f.bytes), lines: num(f.lines), description: str(f.description, 2000) });
    if (o.kind === 'image') {
      // An export leaves the pixels out; one that kept them may keep them if they are inline.
      if (typeof f.dataUrl === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(f.dataUrl)) o.dataUrl = f.dataUrl;
      else continue;
    } else o.content = str(f.content) ?? '';
    out.push(o);
  }
  return out.length ? out : undefined;
}

// One message, or null when it isn't one.
function cleanMessage(m, ids) {
  if (!isObj(m) || !['user', 'assistant', 'tool'].includes(m.role)) return null;
  const content = cleanContent(m.content);
  if (content === null) return null;
  const out = { role: m.role, content };
  if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
    const calls = [];
    for (const tc of m.tool_calls.slice(0, 64)) {
      if (!isObj(tc) || typeof tc.id !== 'string' || typeof tc.function?.name !== 'string') continue;
      ids.used ??= new Set();
      const id = ids.get(tc.id) || (ID_OK.test(tc.id) && !ids.used.has(tc.id) ? tc.id : `imp_${ids.size + 1}`);
      ids.set(tc.id, id);
      ids.used.add(id);
      calls.push({ id, type: 'function', function: { name: tc.function.name.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 64), arguments: str(tc.function.arguments, 200_000) ?? '{}' } });
    }
    if (calls.length) out.tool_calls = calls;
  }
  if (m.role === 'tool') {
    if (typeof m.tool_call_id !== 'string' || !ids.has(m.tool_call_id)) return null;
    out.tool_call_id = ids.get(m.tool_call_id);
    if (typeof out.content !== 'string') out.content = '';
    const label = plainStr(m._label, 300);
    if (label) out._label = label;
    if (m._ok === false) out._ok = false;
    if (num(m._ms) !== undefined) out._ms = m._ms;
  }
  if (m.role === 'user') {
    // An edited message's versions (checked against the chat's alts afterwards).
    if (isObj(m._alt) && Array.isArray(m._alt.list) && m._alt.list.length <= IMPORT_LIMITS.versions && Number.isInteger(m._alt.cur) && m._alt.list[m._alt.cur] === null
      && m._alt.list.every((v, i) => (i === m._alt.cur ? v === null : typeof v === 'string'))) out._alt = { list: [...m._alt.list], cur: m._alt.cur };
    const d = str(m._display);
    if (d !== undefined) out._display = d;
    if (m._hidden === true) out._hidden = true;
    if (m._steer === true) out._steer = true;
    if (m._img === true) out._img = true;
    // The user's own images: an export keeps their names, not the pixels.
    if (m._userImg === true) {
      if (Array.isArray(content) && content.some((p) => p.type === 'image_url')) { out._userImg = true; out._img = true; }
      else { out._hidden = true; delete out._img; }
      if (Array.isArray(m._names)) out._names = m._names.filter((n) => typeof n === 'string').slice(0, 20).map((n) => n.slice(0, 200));
    }
  }
  if (m.role === 'assistant') {
    if (isObj(m._think) && typeof m._think.text === 'string') out._think = compact({ text: m._think.text.slice(0, IMPORT_LIMITS.text), ms: num(m._think.ms) });
    const meta = cleanMeta(m._meta);
    if (meta) out._meta = meta;
    const outs = cleanOutputs(m._outputs);
    if (outs) out._outputs = outs;
    if (isObj(m._changes) && Array.isArray(m._changes.lines)) out._changes = { lines: m._changes.lines.filter((l) => typeof l === 'string').slice(0, 200).map((l) => l.slice(0, 500)), more: num(m._changes.more) || 0 };
    if (isObj(m._wait)) {
      const w = compact({ needed_from_user: str(m._wait.needed_from_user, 2000), reason: str(m._wait.reason, 2000) });
      if (Object.keys(w).length) out._wait = w;
    }
  }
  if (isObj(m._error) && typeof m._error.text === 'string') out._error = compact({ text: m._error.text.slice(0, 4000), status: num(m._error.status), progress: str(m._error.progress, 2000) });
  return out;
}

// A list of messages: cleaned, tool results without their call dropped. ids: the
// chat's tool call ids (shared by its earlier versions, which run on from the same start).
function cleanMessages(list, dropped, ids) {
  const out = [];
  for (const m of list.slice(0, IMPORT_LIMITS.messages)) {
    const c = cleanMessage(m, ids);
    if (c) out.push(c); else dropped.n++;
  }
  dropped.n += Math.max(0, list.length - IMPORT_LIMITS.messages);
  return out;
}

function cleanLog(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const e of list.slice(0, IMPORT_LIMITS.log)) {
    if (!isObj(e) || typeof e.type !== 'string') continue;
    let json;
    try { json = JSON.stringify(e); } catch { continue; }
    if (json.length > IMPORT_LIMITS.logEntry) continue;
    // Data only: a copy through JSON (no prototypes, no functions).
    const c = JSON.parse(json);
    c.type = c.type.slice(0, 40);
    c.t = num(c.t) ?? 0;
    if (c.type === 'end') cleanEnd(c);
    if (c.type === 'tool') for (const k of ['name', 'label', 'url']) if (k in c && typeof c[k] !== 'string') delete c[k];
    out.push(c);
  }
  return out;
}
// A run's 'end' entry is summed and drawn by the panel (totals, tooltips, stats):
// its figures must be numbers, its nested parts only numbers too.
const nums = (o, keys) => (isObj(o) ? compact(Object.fromEntries(keys.map((k) => [k, num(o[k])]))) : undefined);
function cleanEnd(e) {
  for (const k of ['cost', 'ms', 'tokens', 'steps', 'slow_resends']) if (k in e && num(e[k]) === undefined) delete e[k];
  for (const k of ['estimated', 'stopped', 'hitLimit']) if (k in e && typeof e[k] !== 'boolean') delete e[k];
  if ('effort' in e && !['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'auto', 'none'].includes(e.effort)) delete e.effort;
  if ('version' in e) e.version = plainStr(e.version, 40);
  if ('consult' in e) e.consult = nums(e.consult, ['calls', 'cost', 'tokens', 'ms']);
  if ('perf' in e) e.perf = nums(e.perf, ['n', 'ln', 'tok', 'ms', 'min', 'max', 'lat', 'latMin', 'latMax', 'ttft']);
  if ('providers' in e) {
    const p = {};
    for (const [k, v] of Object.entries(isObj(e.providers) ? e.providers : {}).slice(0, 20)) { const o = nums(v, ['calls', 'cost', 'tokens']); if (o) p[plainStr(k, 80)] = o; }
    e.providers = p;
  }
  compact(e);
}

// Earlier versions of edited messages (versions.js): the chat's alts, { vid: [the
// version's message and everything after it] }, and an _alt { list, cur } on the
// message each group shows. A version that didn't check out is left out of its
// list; a list left with one entry is no longer a group.
function cleanVersions(messages, raw, dropped, ids) {
  const alts = {};
  if (isObj(raw)) {
    for (const k of Object.keys(raw).filter((k) => /^[A-Za-z0-9_-]{1,40}$/.test(k)).slice(0, IMPORT_LIMITS.versions)) {
      if (!Array.isArray(raw[k])) continue;
      const tail = cleanMessages(raw[k], dropped, ids);
      if (tail[0]?.role === 'user' && !tail[0]._hidden) alts[k] = tail;
    }
  }
  const used = new Set();
  const fix = (list) => {
    for (const m of list) {
      if (!m._alt) continue;
      const { list: l, cur } = m._alt;
      const kept = l.filter((v, i) => i === cur || (alts[v] && !used.has(v)));
      kept.forEach((v) => v && used.add(v));
      if (kept.length > 1) m._alt = { list: kept, cur: kept.indexOf(null) };
      else delete m._alt;
    }
  };
  fix(messages);
  for (const k of Object.keys(alts)) fix(alts[k]);
  for (const k of Object.keys(alts)) if (!used.has(k)) delete alts[k];
  return alts;
}

// A string hash (cyrb53) of a chat's content, to recognise the same chat imported twice.
export function chatPrint(chat) {
  const s = JSON.stringify([chat.title || '', (chat.messages || []).map((m) => [m.role, typeof m.content === 'string' ? m.content : JSON.stringify(m.content), m._display || ''])]);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// The chats in an export file, checked: { chats, skipped: [{ title, why }], dropped }
// or { error } for a file that isn't one. existing: the chats index rows here
// (id, updated, print); newId: makes the new ids; packs: site pack ids this build has.
export function readChatExport(data, { existing = [], newId, packs = [], now = Date.now() } = {}) {
  if (!isObj(data)) return { error: 'That isn’t a TuffAgent chat export.' };
  if (data.kind === 'backup') return { error: 'That is a settings backup. Import it under Backup, below.' };
  if (!Array.isArray(data.chats) || (data.app !== undefined && data.app !== 'TuffAgent')) return { error: 'That isn’t a TuffAgent chat export. Use a file from Export log (JSON) or Export all.' };
  if (!data.chats.length) return { error: 'That export has no chats in it.' };
  const prints = new Set(existing.map((c) => c.print).filter(Boolean));
  const here = new Set(existing.map((c) => `${c.id}|${c.updated}`));
  const known = new Set(packs);
  const chats = [], skipped = [];
  const dropped = { n: 0 };
  const list = data.chats.slice(0, IMPORT_LIMITS.chats);
  if (data.chats.length > list.length) skipped.push({ title: `${data.chats.length - list.length} more`, why: `only ${IMPORT_LIMITS.chats} chats are read from one file` });
  for (const raw of list) {
    const title0 = isObj(raw) ? plainStr(raw.name || raw.title, IMPORT_LIMITS.title) : '';
    if (!isObj(raw) || !Array.isArray(raw.messages)) { skipped.push({ title: title0 || 'A chat', why: 'it has no messages' }); continue; }
    const ids = new Map();
    const messages = cleanMessages(raw.messages, dropped, ids);
    const alts = cleanVersions(messages, raw.alts, dropped, ids);
    if (!messages.some((m) => m.role === 'user' && !m._hidden && !m._img)) { skipped.push({ title: title0 || 'A chat', why: 'nothing the user wrote could be read' }); continue; }
    const title = plainStr(raw.title, IMPORT_LIMITS.title) || String(messages.find((m) => m.role === 'user' && !m._hidden)?._display ?? messages.find((m) => m.role === 'user' && !m._hidden)?.content ?? 'Imported chat').replace(/\s+/g, ' ').slice(0, 90);
    const chat = {
      title,
      ...(plainStr(raw.name, 90) ? { name: plainStr(raw.name, 90) } : {}),
      ...(raw.starred === true ? { starred: true } : {}),
      model: plainStr(raw.model, 200) || '',
      created: num(raw.created) && raw.created > 0 && raw.created <= now ? raw.created : now,
      updated: num(raw.updated) && raw.updated > 0 && raw.updated <= now ? raw.updated : now,
      packs: Array.isArray(raw.packs) ? raw.packs.filter((p) => typeof p === 'string' && known.has(p)) : [],
      messages, log: cleanLog(raw.log), alts,
    };
    chat.steps = messages.filter((m) => m.role === 'tool').length;
    chat.print = chatPrint(chat);
    if (prints.has(chat.print) || (typeof raw.id === 'string' && here.has(`${raw.id}|${raw.updated}`))) { skipped.push({ title, why: 'it is already in your history' }); continue; }
    prints.add(chat.print);
    chat.id = newId();
    chat.imported = compact({ at: now, from: plainStr(data.version, 40) });
    chats.push(chat);
  }
  return { chats, skipped, dropped: dropped.n };
}

// What the import did, in one or two plain sentences.
export function importSummary({ chats = [], skipped = [], dropped = 0 }) {
  const n = chats.length;
  const parts = [n ? `Imported ${n} chat${n === 1 ? '' : 's'}.` : 'Nothing was imported.'];
  const dup = skipped.filter((s) => /already/.test(s.why)).length;
  const bad = skipped.length - dup;
  if (dup) parts.push(`${dup} ${dup === 1 ? 'was' : 'were'} already in your history.`);
  if (bad) parts.push(`${bad} skipped: ${skipped.filter((s) => !/already/.test(s.why)).slice(0, 3).map((s) => `“${s.title}” (${s.why})`).join(', ')}${bad > 3 ? '…' : ''}.`);
  if (dropped) parts.push(`${dropped} unreadable message${dropped === 1 ? ' was' : 's were'} left out.`);
  return parts.join(' ');
}
