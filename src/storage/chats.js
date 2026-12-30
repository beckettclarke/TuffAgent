// Saved chats as History shows them and as a Markdown export writes them:
// totals from a chat's run log, search over the messages' text, starred-first
// order, and the chat written out as Markdown. Pure helpers.

// Cost (with the expert's) and working time of every run in a chat's log.
export function chatTotals(log) {
  let cost = 0, credits = 0, ms = 0, runs = 0;
  for (const e of log || []) {
    if (e?.type !== 'end') continue;
    runs++;
    cost += (+e.cost || 0) + (+e.consult?.cost || 0);
    credits += (+e.credits || 0) + (+e.consult?.credits || 0);
    ms += +e.ms || 0;
  }
  return runs ? { cost, ...(credits ? { credits } : {}), ms } : {};
}

// The words a chat can be found by: what the user typed and what the agent said.
export function chatText(messages, max = 200_000) {
  let out = '';
  for (const m of messages || []) {
    if (m?._hidden || m?._img || m?.role === 'tool' || m?.role === 'system') continue;
    const t = m.role === 'user' ? (m._display ?? (typeof m.content === 'string' ? m.content : '')) : typeof m.content === 'string' ? m.content : '';
    if (t) out += ' ' + t;
    if (out.length > max) break;
  }
  return out.replace(/\s+/g, ' ').toLowerCase();
}

// Every term is in the title, site, model or name, or (when given) the messages' text.
export function chatMatches(meta, terms, text = '') {
  if (!terms?.length) return true;
  const hay = `${meta?.name || ''} ${meta?.autoName || ''} ${meta?.title || ''} ${meta?.site || ''} ${meta?.model || ''} ${text}`.toLowerCase();
  return terms.every((t) => hay.includes(t));
}

// Starred chats first; otherwise the order they came in (newest first).
export const sortChats = (chats) => [...(chats || [])].sort((a, b) => (b.starred ? 1 : 0) - (a.starred ? 1 : 0));

// The title a chat shows: a manual name, else the auto-generated name, else the first message.
export const shownTitle = (meta) => String(meta?.name || meta?.autoName || meta?.title || 'New chat');

// The heading a chat is listed under in History, by the calendar day it was last used.
const dayStart = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d; };
const daysAgo = (ms, now) => Math.round((dayStart(now) - dayStart(ms)) / 864e5); // rounded: a clock change makes a 23 or 25 hour day
export function chatSection(meta, now = Date.now()) {
  if (meta?.starred) return 'Starred';
  const n = daysAgo(meta?.updated || 0, now);
  return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : n < 7 ? 'This week' : 'Earlier';
}
// When a chat was last used, as short as its heading allows: the time under
// Yesterday, the weekday this week, else the date.
export function chatWhen(ms, section = '', now = Date.now()) {
  const n = daysAgo(ms, now), min = Math.floor((now - ms) / 60e3);
  const show = (o) => new Date(ms).toLocaleString([], o);
  if (n <= 0) return min < 1 ? 'Just now' : min < 60 ? `${min}m ago` : `${Math.floor(min / 60)}h ago`;
  if (n === 1) return section === 'Yesterday' ? show({ hour: 'numeric', minute: '2-digit' }) : 'Yesterday';
  if (n < 7) return show({ weekday: 'long' });
  const sameYear = new Date(ms).getFullYear() === new Date(now).getFullYear();
  return show({ month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

const quote = (s) => String(s).split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');
const argsOf = (tc) => { try { return JSON.parse(tc?.function?.arguments || '{}'); } catch { return {}; } };
const brief = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

// The chat as a readable Markdown file: the user's messages as quotes, the
// agent's replies as written, and (steps: true) each tool step as a list line.
export function chatMarkdown(chat, { steps = true, version = '' } = {}) {
  const msgs = chat?.messages || [];
  const results = new Map(msgs.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, m]));
  const lines = [`# ${shownTitle(chat).replace(/\n/g, ' ')}`, ''];
  const when = chat?.created ? new Date(chat.created).toISOString().slice(0, 16).replace('T', ' ') : '';
  const meta = [when && `Started ${when} UTC`, chat?.model && `Model: ${chat.model}`, version && `TuffAgent v${version}`].filter(Boolean);
  if (meta.length) lines.push(`*${meta.join(' · ')}*`, '');
  for (const m of msgs) {
    if (m._hidden) continue;
    if (m.role === 'user') {
      if (m._userImg) { lines.push(`*Attached: ${(m._names || []).join(', ') || 'image'}*`, ''); continue; }
      if (m._img) continue;
      const t = String(m._display ?? (typeof m.content === 'string' ? m.content : '')).trim();
      if (t) lines.push('**You**', '', quote(t), '');
    } else if (m.role === 'assistant') {
      const calls = steps ? (m.tool_calls || []) : [];
      const text = String(m.content || '').trim();
      if (!text && !calls.length) continue;
      lines.push('**TuffAgent**', '');
      for (const tc of calls) {
        const r = results.get(tc.id);
        const a = argsOf(tc);
        const what = r?._label || brief(a.url || a.target || a.text || a.query || a.name || '', 80);
        lines.push(`- ${r?._ok === false ? '✗' : '✓'} \`${tc.function?.name || 'tool'}\`${what ? ` ${brief(what, 120)}` : ''}`);
      }
      if (calls.length) lines.push('');
      if (text) lines.push(text, '');
      for (const f of m._outputs || []) lines.push(`*File: ${f.name}*`, '');
    }
    if (m._error?.text) lines.push(`**Error:** ${brief(m._error.text, 500)}`, '');
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

// A file name from a chat's title.
export const chatSlug = (title) => String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'chat';

// ── Reopened chat thumbnails (A8) ──
// Full model-turn screenshots are stripped to '[screenshot]' on save, while up
// to MAX_SAVED_THUMBS recent small JPEG thumbnails (_thumb) stay on tool results
// so reopened chats still show a preview for visual steps.
export const MAX_SAVED_THUMBS = 24;
export function slimMessagesForStorage(messages = [], { maxThumbs = MAX_SAVED_THUMBS } = {}) {
  const thumbIdx = [];
  for (let i = 0; i < messages.length; i++) {
    if (typeof messages[i]?._thumb === 'string' && messages[i]._thumb.startsWith('data:image/')) thumbIdx.push(i);
  }
  const dropBefore = thumbIdx.length > maxThumbs ? thumbIdx[thumbIdx.length - maxThumbs] : -1;
  return messages.map((m, i) => {
    if (!m || typeof m !== 'object') return m;
    const shot = m._img && !m._userImg && m.content !== '[screenshot]';
    const thumb = !!m._thumb && i < dropBefore;
    if (!shot && !thumb) return m;
    // The same copy each save, so storage can tell an unchanged message by identity (chatstore.js).
    const memo = slimMemo.get(m);
    if (memo?.thumb === thumb) return memo.out;
    let out = m;
    if (shot) out = { ...out, content: '[screenshot]' };
    if (thumb) {
      const { _thumb, ...rest } = out;
      out = rest;
    }
    slimMemo.set(m, { thumb, out });
    return out;
  });
}
const slimMemo = new WeakMap();

// ── Virtualized long-chat replay (G5) ──
// Partitions messages into renderable slices so long chats mount only the tail
// upfront and prepend earlier slices on demand (scroll-near-top or button click).
export const REPLAY_DEFAULTS = { maxPerSlice: 12, maxSlices: 16, maxSteps: 48, minSlices: 4 };
export function replaySlices(messages = [], { maxPerSlice = REPLAY_DEFAULTS.maxPerSlice } = {}) {
  const isTyped = (m) => m?.role === 'user' && !m._img && !m._hidden;
  const slices = [];
  let cur = null;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (!m) continue;
    // The user's message an image message belongs to (past an error card drawn after it).
    const owner = cur?.kind === 'user' ? cur : cur?.of;
    if (isTyped(m) || (m._userImg && owner)) {
      let user = owner;
      if (isTyped(m)) {
        user = { kind: 'user', start: i, end: i + 1, indices: [i], steps: 0 };
        slices.push(user);
      } else {
        user.indices.push(i);
        user.end = i + 1;
      }
      cur = user;
      // A run that failed on its first call leaves its error on the user's own
      // message (or the images after it): the error card follows it.
      if (m._error) {
        cur = { kind: 'turn', start: i, end: i + 1, indices: [i], steps: 0, of: user };
        slices.push(cur);
      }
    } else if (m.role === 'assistant' || m._error) {
      const steps = Array.isArray(m.tool_calls) ? m.tool_calls.length : 0;
      if (!cur || cur.kind !== 'turn' || cur.indices.length >= maxPerSlice) {
        cur = { kind: 'turn', start: i, end: i + 1, indices: [i], steps };
        slices.push(cur);
      } else {
        cur.indices.push(i);
        cur.end = i + 1;
        cur.steps += steps;
      }
    }
  }
  return slices;
}

export function replayWindowStart(slices = [], end = slices.length, { maxSlices = REPLAY_DEFAULTS.maxSlices, maxSteps = REPLAY_DEFAULTS.maxSteps, minSlices = REPLAY_DEFAULTS.minSlices } = {}) {
  let i = Math.min(end, slices.length);
  let count = 0, steps = 0;
  while (i > 0) {
    if (count >= maxSlices) break;
    if (count >= minSlices && steps >= maxSteps) break;
    i--;
    count++;
    steps += slices[i]?.steps || 0;
  }
  return i;
}

export function hiddenReplaySummary(slices = [], cursor = 0) {
  let turns = 0, steps = 0;
  for (let i = 0; i < cursor && i < slices.length; i++) {
    if (slices[i].kind === 'user') turns++;
    steps += slices[i].steps || 0;
  }
  const parts = [];
  if (turns) parts.push(`${turns} earlier message${turns === 1 ? '' : 's'}`);
  if (steps) parts.push(`${steps} step${steps === 1 ? '' : 's'}`);
  return parts.length ? parts.join(' · ') : `${cursor} earlier block${cursor === 1 ? '' : 's'}`;
}

// ── Recall of past chats (D12) ──
// history_search with source "chats": the agent looks up earlier chats, to pick
// up what was decided or reuse a way through a site that worked. A chat matches
// on at least half the query's words (in its title or text). Each match shows
// what was asked, the start of the last answer, and the steps its runs took,
// by site, from the run log (✓ worked, ✗ failed). Newest first.
const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'my', 'me', 'i', 'it', 'is', 'that', 'this', 'how', 'what', 'did', 'do']);
export function recallChats(chats, query, { max = 5, steps = 12 } = {}) {
  const words = String(query || '').toLowerCase().split(/[^\p{L}\p{N}.@-]+/u).filter((w) => w.length > 1 && !STOP.has(w));
  const need = Math.max(1, Math.ceil(words.length / 2));
  const hits = [];
  for (const c of chats || []) {
    const hay = `${c?.name || ''} ${c?.autoName || ''} ${c?.title || ''} ${c?.site || ''} ${chatText(c?.messages)}`.toLowerCase();
    const n = words.filter((w) => hay.includes(w)).length;
    if (words.length && n < need) continue;
    hits.push({ c, n });
  }
  hits.sort((a, b) => b.n - a.n || (b.c.updated || 0) - (a.c.updated || 0));
  const day = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : '');
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  return hits.slice(0, max).map(({ c }) => {
    const asked = (c.messages || []).filter((m) => m.role === 'user' && !m._img && !m._hidden).map((m) => brief(m._display ?? m.content, 160)).slice(-3);
    const answer = [...(c.messages || [])].reverse().find((m) => m.role === 'assistant' && typeof m.content === 'string' && m.content.trim());
    const bySite = new Map();
    for (const e of c.log || []) {
      if (e?.type !== 'tool' || e.auto || !e.name) continue;
      const site = host(e.url) || '(no page)';
      const list = bySite.get(site) || [];
      list.push(`${e.ok === false ? '✗' : '✓'} ${e.name}${e.label ? `: ${brief(e.label, 80)}` : ''}`);
      bySite.set(site, list);
    }
    const lines = [`• "${brief(shownTitle(c), 90)}" (${day(c.updated || c.created)})`];
    for (const a of asked) lines.push(`  Asked: ${a}`);
    if (answer) lines.push(`  Answer: ${brief(answer.content, 300)}`);
    for (const [site, list] of bySite) {
      const shown = list.length > steps ? [...list.slice(0, steps - 1), `… ${list.length - steps + 1} more`] : list;
      lines.push(`  Steps on ${site}:`, ...shown.map((s) => `    ${s}`));
    }
    return lines.join('\n');
  });
}
