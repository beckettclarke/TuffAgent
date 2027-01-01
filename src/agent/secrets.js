// Secrets the run may use and the model never sees: keys and passwords found on pages (content/secrets.js), and
// ones the user types into a private card (the ask_secret tool). Each has a name, and {{secret:name}} stands for it
// in everything the model reads; typed or pasted, that becomes the value (docs/invariants/secrets.md).
//
// The values are kept in this module and in chrome.storage.session, which is memory only and closed to pages, so a
// page that shows one later is still covered. It is empty again when the browser quits.
import '../content/secrets.js';
const T = globalThis.TuffSecrets;

const PLACE = /\{\{\s*secret:\s*([a-z0-9_]+)\s*\}\}/gi;
export const placeOf = (name) => `{{secret:${name}}}`;
export const holdsPlace = (v) => new RegExp(PLACE.source, 'i').test(typeof v === 'string' ? v : JSON.stringify(v) || '');
// As a person reads it: "client secret".
export const spoken = (name) => name.replace(/_/g, ' ');
export const speak = (text) => String(text ?? '').replace(PLACE, (_, n) => `${spoken(n.toLowerCase())} (hidden)`);

// name → { name, value, from, sites, typed }: from, the site it was first found on or given for; sites, every one it may show on.
const vault = new Map();
const box = globalThis.chrome?.storage?.session, KEY = 'secret:', MAX = 500;
const kept = typeof box?.get === 'function' && typeof box?.set === 'function';
const take = (e) => { if (e?.name && typeof e.value === 'string' && !vault.has(e.name)) vault.set(e.name, { from: '', sites: [], ...e }); };
export const ready = kept ? Promise.resolve(box.get(null)).then((all) => { for (const [k, e] of Object.entries(all || {})) if (k.startsWith(KEY)) take(e); }).catch(() => {}) : Promise.resolve();
// Another window's run found one.
if (kept) box.onChanged?.addListener?.((ch) => { for (const [k, c] of Object.entries(ch || {})) if (k.startsWith(KEY)) take(c.newValue); });
const save = (e) => { if (kept) Promise.resolve(box.set({ [KEY + e.name]: e })).catch(() => {}); };
export const _reset = () => { vault.clear(); told.clear(); };

const byValue = (value) => [...vault.values()].find((e) => e.value === value);
// Keeps a value and returns its entry. site: where it was found, or what the user gave it for.
export function keep(value, name, site = '') {
  let e = byValue(value);
  if (e) { if (site && !e.sites.includes(site)) { e.sites.push(site); save(e); } return e; }
  const base = T.slug(name);
  let n = base;
  for (let i = 2; vault.has(n); i++) n = `${base}_${i}`;
  e = { name: n, value, from: site, sites: site ? [site] : [] };
  vault.set(n, e);
  if (vault.size > MAX) { const old = vault.keys().next().value; vault.delete(old); if (kept) Promise.resolve(box.remove?.(KEY + old)).catch(() => {}); }
  save(e);
  return e;
}
// Typed into a page there: it may show there from now on.
export function typedInto(e, site) { e.typed = true; if (site && !e.sites.includes(site)) e.sites.push(site); save(e); }
export const valuesOn = (site) => (site ? [...vault.values()].filter((e) => !weak(e.value) && e.sites.includes(site)).map((e) => e.value) : []);
export const wasTyped = (value) => !!byValue(value)?.typed;

// A value that is also an ordinary word or number. Taken out everywhere it would blank half of a page, so only its
// field is covered (seal), and what scripts return.
export const weak = (v) => v.length < 6 || (v.length < 12 && /^[a-z]+$/.test(v));
// Only as a word of its own: a code of digits is part of many longer numbers.
const alone = (v) => v.length < 8 || /^\d+$/.test(v);
const safe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const b64 = (s) => { try { return btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/=+$/, ''); } catch { return ''; } };
// The ways a page, an address or a script's result may write it.
function forms(v) {
  const url = encodeURIComponent(v), html = v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), json = JSON.stringify(v).slice(1, -1);
  const pass = /^[a-z][a-z\d+]*:\/\/[^\s:@/]*:([^\s@/]{6,})@/i.exec(v)?.[1];
  return [...new Set([v, v.trim(), v.replace(/\s+/g, ' ').trim(), url, url.replace(/%20/g, '+'), html, html.replace(/"/g, '&quot;'), json, b64(v), ...(pass ? [pass] : [])])].filter((x) => x.length >= 4);
}
const RUN = 12; // a piece this long is taken out too (a page cut into parts, a longer one shown in two)

// The text with every secret in it replaced by its placeholder, and a piece of one, or one nobody could place, by •••.
// script: it is what a script returned.
export function mask(text, { script = false, find = true } = {}) {
  if (typeof text !== 'string' || !text) return text;
  const all = [...vault.values()].sort((a, b) => b.value.length - a.value.length), holders = [];
  // Out of reach of the next ones while the work goes on.
  const hold = (s) => `\uE000${holders.push(s) - 1}\uE001`;
  for (const e of all) {
    if (weak(e.value) && !script) continue;
    for (const f of forms(e.value)) {
      if (alone(e.value)) text = text.replace(new RegExp(`(?<![\\w.])${safe(f)}(?!\\w|\\.\\d)`, 'g'), () => hold(placeOf(e.name)));
      else if (text.includes(f)) text = text.split(f).join(hold(placeOf(e.name)));
    }
  }
  for (const e of all) {
    if (weak(e.value)) continue;
    const v = e.value.replace(/\s+/g, ' ');
    // Its beginning, cut short: "sk-abc…".
    for (const at of [...[...text.matchAll(/\s{0,2}(?:…|\.\.\.)/g)].map((m) => m.index), text.length].reverse()) {
      if (!text[at - 1] || !v.includes(text[at - 1])) continue;
      for (let n = Math.min(at, v.length); n >= 6; n--) if (text.startsWith(v.slice(0, n), at - n)) { text = text.slice(0, at - n) + hold(placeOf(e.name)) + text.slice(at); break; }
    }
    if (v.length <= RUN || v.includes('://')) continue;
    for (let i = 0; i + RUN <= v.length; i++) {
      const piece = v.slice(i, i + RUN);
      for (let at = /\d/.test(piece) ? text.indexOf(piece) : -1; at >= 0; at = text.indexOf(piece)) {
        let end = at + RUN, j = i + RUN;
        while (j < v.length && text[end] === v[j]) { end++; j++; }
        text = text.slice(0, at) + hold('•••') + text.slice(end);
      }
    }
  }
  if (find) for (const h of T.find(text).reverse()) text = text.slice(0, h.start) + hold('•••') + text.slice(h.end);
  return text.replace(/\uE000(\d+)\uE001/g, (_, i) => holders[i]);
}
// Secrets in a text that aren't kept yet.
export const fresh = (text) => (typeof text === 'string' ? T.find(mask(text, { find: false })) : []);

// Real values in place of the placeholders: { text, used }. As markup when html.
export function fill(text, { html = false } = {}) {
  const used = new Set();
  const out = String(text ?? '').replace(PLACE, (_, n) => {
    const e = vault.get(n.toLowerCase());
    if (!e) throw new Error(`There is no secret called “${n}”${vault.size ? '' : ': none has been found or given since the browser was opened'}. Nothing was typed. Look at the page it is on again, or ask_secret for it.`);
    used.add(e);
    return html ? e.value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : e.value;
  });
  // Also one that came by the agent's clipboard, as it is.
  for (const e of vault.values()) if (!weak(e.value) && out.includes(e.value)) used.add(e);
  return { text: out, used: [...used] };
}

// Said once a run for each placeholder that comes up.
const told = new Set();
export const forgetTold = () => told.clear();
export function explain(text) {
  const names = [...new Set([...String(text ?? '').matchAll(PLACE)].map((m) => m[1].toLowerCase()))].filter((n) => vault.has(n) && !told.has(n));
  if (!names.length) return '';
  const first = !told.size;
  names.forEach((n) => told.add(n));
  const list = names.slice(0, 8).map(placeOf).join(', ');
  return first ? `\n\n(Hidden from you: ${list} ${names.length > 1 ? 'each stand' : 'stands'} for a secret's real value. To put it in a field, type or paste the placeholder exactly as written; the real value goes in. Don't try to read it another way.)` : `\n\n(Also hidden: ${list}.)`;
}

// ── ask_secret ──
export const askSecretTool = (tabId) => ({
  type: 'function',
  function: {
    name: 'ask_secret',
    description: 'Ask the user for a password, API key, code or other secret in a private card, and wait. You get a placeholder like {{secret:api_key}} to type or paste into the field, never the value. Use this, not ask_user or the chat, for anything secret. Not for one a page shows: that gets a placeholder by itself.',
    parameters: {
      type: 'object',
      properties: {
        reason: { type: 'string', description: 'What it is for, one short sentence the user reads' },
        secrets: { type: 'array', minItems: 1, maxItems: 6, items: { type: 'string' }, description: 'A 1-4 word name for each: "GitHub password"' },
        tab_id: tabId,
      },
      required: ['reason', 'secrets'],
    },
  },
});
export function cleanAsk(a = {}) {
  const line = (s, n) => String(s ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, n);
  const raw = Array.isArray(a.secrets) ? a.secrets : a.secrets ? [a.secrets] : [];
  const secrets = [...new Set(raw.map((s) => line(typeof s === 'string' ? s : s?.label || s?.name, 60)).filter(Boolean))].slice(0, 6);
  if (!secrets.length) throw new Error('ask_secret needs secrets: a short name for each one, such as ["GitHub password"]. Nobody was asked.');
  return { reason: line(a.reason, 300), secrets };
}
