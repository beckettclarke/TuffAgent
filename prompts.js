// Saved prompts: named prompts the user reuses, with {param} slots, listed in
// the "/" palette after the built-in commands (slash.js) and managed in
// Settings › Instructions and library, with JSON import and export. Stored in chrome.storage.local
// "savedPrompts" as [{ id, name, text, created, sites }]; sites: where the empty chat
// offers it (a click sends it, nothing runs by itself). Pure helpers.
import { hostOfUrl, normalizeSite, siteMatches } from './memory.js';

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
// {{word}} is the same slot, except the PAGE_VARS, which are filled in from the open page.
const SLOT = /\{\{\s*([A-Za-z][\w -]{0,30}?)\s*\}\}|\{([A-Za-z][\w -]{0,30})\}/g;
const slotName = (m) => (m[1] ?? m[2]).trim();
export const PAGE_VARS = ['url', 'title', 'site', 'date'];
// {{url}}, {{title}}, {{site}} and {{date}} for a tab. A title is the page's own words:
// one short line, without what could pass for the panel's own markup.
export function fillPageVars(text, tab = {}, now = new Date()) {
  const url = /^https?:/i.test(tab?.url || '') ? tab.url : '';
  const vars = {
    url, site: hostOfUrl(url) || '', date: now.toLocaleDateString('en-CA'),
    title: url ? String(tab.title || '').replace(/[<>{}\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) : '',
  };
  return String(text ?? '').replace(/\{\{\s*(\w+)\s*\}\}/g, (all, name) => vars[name.toLowerCase()] || all);
}
export function promptParams(text) {
  return [...new Set([...String(text ?? '').matchAll(SLOT)].map(slotName))];
}

// The next slot at or after `from` (wrapping to the start): { start, end, name } or null.
export function nextSlot(text, from = 0) {
  const s = String(text ?? '');
  const all = [...s.matchAll(SLOT)].map((m) => ({ start: m.index, end: m.index + m[0].length, name: slotName(m) }));
  if (!all.length) return null;
  return all.find((x) => x.start >= from) || all[0];
}

// Fills slots from { name: value }; slots without a value stay as they are.
export function fillPrompt(text, values = {}) {
  return String(text ?? '').replace(SLOT, (all, a, b) => {
    const v = values[(a ?? b).trim()];
    return v == null || v === '' ? all : String(v);
  });
}

// "/run weekly-report topic=AI in schools, week=12": { name, args }, or null when it isn't one.
export function parseRun(text) {
  const m = /^\/run(?:\s+\/?([a-z][a-z0-9-]*)(?:\s+([\s\S]*))?)?\s*$/i.exec(String(text ?? '').trim());
  return m ? { name: (m[1] || '').toLowerCase(), args: (m[2] || '').trim() } : null;
}
// A prompt's text with what /run was given. Slots are given as name=value or name: value,
// each up to the next one: named slots first, then, with one slot
// left, all the text is that slot's; with none, it is added at the end.
export function applyRun(text, args) {
  let rest = String(args ?? '').trim();
  if (!rest) return String(text);
  const names = promptParams(text), values = {};
  const by = new Map(names.map((n) => [n.toLowerCase(), n]));
  const key = names.map((n) => n.replace(/[-]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|');
  if (key) {
    const marks = [...rest.matchAll(new RegExp(`(?:^|[,\\n]\\s*|\\s)(${key})\\s*(?:=|:(?!//))\\s*`, 'gi'))];
    marks.forEach((m, i) => { values[by.get(m[1].toLowerCase())] = rest.slice(m.index + m[0].length, marks[i + 1]?.index ?? rest.length).replace(/^"([\s\S]*)"$/, '$1').trim(); });
    if (marks.length) rest = rest.slice(0, marks[0].index).trim();
  }
  const left = names.filter((n) => !values[n]);
  if (rest && left.length === 1) { values[left[0]] = rest; rest = ''; }
  return fillPrompt(text, values) + (rest ? `\n\n${rest}` : '');
}

// The prompts offered on a page: the ones kept for its site, three at most.
export function promptsForUrl(prompts, url) {
  const host = hostOfUrl(url);
  return host ? (prompts || []).filter((p) => p.sites?.some((s) => siteMatches(s, host))).slice(0, 3) : [];
}

// Checks a prompt before saving. `builtins`: the command names it can't take.
// Returns { entry } or { error }.
export function validatePrompt({ name, text, sites = '' } = {}, prompts = [], { builtins = [], id = null } = {}) {
  const n = String(name ?? '').trim().replace(/^\//, '');
  if (!n) return { error: 'Give the prompt a name.' };
  if (!PROMPT_NAME.test(n)) return { error: 'Names use lowercase letters, digits and dashes, and start with a letter (e.g. weekly-report).' };
  if (builtins.includes(n)) return { error: `/${n} is a built-in command. Pick another name.` };
  const t = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  if (!t) return { error: 'The prompt is empty.' };
  if (t.length > PROMPT_MAX_CHARS) return { error: `Prompts are at most ${PROMPT_MAX_CHARS.toLocaleString('en-US')} characters.` };
  if (prompts.some((p) => p.name === n && p.id !== id)) return { error: `There is already a prompt called /${n}.` };
  if (!id && prompts.length >= PROMPT_MAX) return { error: `At most ${PROMPT_MAX} prompts. Delete one first.` };
  const given = (Array.isArray(sites) ? sites : String(sites ?? '').split(/[\s,]+/)).filter(Boolean);
  const hosts = [...new Set(given.map(normalizeSite))];
  if (hosts.includes(null)) return { error: `“${given.find((s) => !normalizeSite(s))}” isn’t a site. Try something like mail.google.com.` };
  if (hosts.length > 10) return { error: 'At most 10 sites for a prompt.' };
  return { entry: { name: n, text: t, ...(hosts.length ? { sites: hosts } : {}) } };
}

// What Export writes, and Import reads back.
export function exportPrompts(prompts) {
  return { app: 'TuffAgent', kind: 'prompts', version: 1, prompts: (prompts || []).map(({ name, text, sites }) => ({ name, text, ...(sites?.length ? { sites } : {}) })) };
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
    const r = validatePrompt({ name, text: p?.text, sites: Array.isArray(p?.sites) ? p.sites.filter((s) => normalizeSite(s)).slice(0, 10) : [] }, out, { builtins, id: at >= 0 ? out[at].id : null });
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
