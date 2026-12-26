// Saved prompts: named prompts the user reuses, with {param} slots, listed in
// the "/" palette after the built-in commands (slash.js) and managed in
// Settings › Prompts and schedules, with JSON import and export. Stored in chrome.storage.local
// "savedPrompts" as [{ id, name, text, created }]. Pure helpers.
export const PROMPT_MAX = 50;
export const PROMPT_MAX_CHARS = 4000;
// Names are typed after "/": lowercase letters, digits and dashes, starting with a letter.
export const PROMPT_NAME = /^[a-z][a-z0-9-]{0,31}$/;

// "Weekly Report!" → "weekly-report".
export function promptName(raw) {
  return String(raw ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/^[^a-z]+/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32).replace(/-+$/, '');
}

// A slot is {word}, {two words} or {with-dash}: letters first, no quotes or
// colons, so JSON and code braces in a prompt are left alone.
const SLOT = /\{([A-Za-z][\w -]{0,30})\}/g;
export function promptParams(text) {
  return [...new Set([...String(text ?? '').matchAll(SLOT)].map((m) => m[1].trim()))];
}

// The next slot at or after `from` (wrapping to the start): { start, end, name } or null.
export function nextSlot(text, from = 0) {
  const s = String(text ?? '');
  const all = [...s.matchAll(SLOT)].map((m) => ({ start: m.index, end: m.index + m[0].length, name: m[1].trim() }));
  if (!all.length) return null;
  return all.find((x) => x.start >= from) || all[0];
}

// Fills slots from { name: value }; slots without a value stay as they are.
export function fillPrompt(text, values = {}) {
  return String(text ?? '').replace(SLOT, (all, name) => {
    const v = values[name.trim()];
    return v == null || v === '' ? all : String(v);
  });
}

// Checks a prompt before saving. `builtins`: the command names it can't take.
// Returns { entry } or { error }.
export function validatePrompt({ name, text } = {}, prompts = [], { builtins = [], id = null } = {}) {
  const n = String(name ?? '').trim().replace(/^\//, '');
  if (!n) return { error: 'Give the prompt a name.' };
  if (!PROMPT_NAME.test(n)) return { error: 'Names use lowercase letters, digits and dashes, and start with a letter (e.g. weekly-report).' };
  if (builtins.includes(n)) return { error: `/${n} is a built-in command. Pick another name.` };
  const t = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  if (!t) return { error: 'The prompt is empty.' };
  if (t.length > PROMPT_MAX_CHARS) return { error: `Prompts are at most ${PROMPT_MAX_CHARS.toLocaleString('en-US')} characters.` };
  if (prompts.some((p) => p.name === n && p.id !== id)) return { error: `There is already a prompt called /${n}.` };
  if (!id && prompts.length >= PROMPT_MAX) return { error: `At most ${PROMPT_MAX} prompts. Delete one first.` };
  return { entry: { name: n, text: t } };
}

// What Export writes, and Import reads back.
export function exportPrompts(prompts) {
  return { app: 'TuffAgent', kind: 'prompts', version: 1, prompts: (prompts || []).map(({ name, text }) => ({ name, text })) };
}

// Import: a file from exportPrompts, a backup (backup.js), or a bare array of
// { name, text }. Same-named prompts are replaced. Returns { prompts, added,
// replaced, skipped } or { error }.
export function importPrompts(data, current = [], { builtins = [], newId = () => Math.random().toString(36).slice(2) } = {}) {
  const list = Array.isArray(data) ? data : Array.isArray(data?.prompts) ? data.prompts : Array.isArray(data?.savedPrompts) ? data.savedPrompts : null;
  if (!list) return { error: 'That file has no prompts in it.' };
  let out = [...(current || [])];
  let added = 0, replaced = 0, skipped = 0;
  for (const p of list) {
    const name = promptName(p?.name);
    const at = out.findIndex((x) => x.name === name);
    const r = validatePrompt({ name, text: p?.text }, out, { builtins, id: at >= 0 ? out[at].id : null });
    if (r.error) { skipped++; continue; }
    if (at >= 0) { out[at] = { ...out[at], ...r.entry, updated: Date.now() }; replaced++; }
    else { out = [...out, { id: newId(), ...r.entry, created: Date.now() }]; added++; }
  }
  return { prompts: out, added, replaced, skipped };
}

// Saved prompts whose name starts with the "/" query, as palette rows.
export function matchPrompts(prompts, query) {
  const q = String(query ?? '').toLowerCase();
  return (prompts || []).filter((p) => p?.name?.startsWith(q)).map((p) => ({
    id: p.name, icon: 'bookmark', prompt: p,
    desc: String(p.text).replace(/\s+/g, ' ').slice(0, 80) + (p.text.length > 80 ? '…' : ''),
  }));
}
