// Saved chats as History shows them and as a Markdown export writes them:
// totals from a chat's run log, search over the messages' text, starred-first
// order, and the chat written out as Markdown. Pure helpers.

// Cost (with the expert's) and working time of every run in a chat's log.
export function chatTotals(log) {
  let cost = 0, ms = 0, runs = 0;
  for (const e of log || []) {
    if (e?.type !== 'end') continue;
    runs++;
    cost += (+e.cost || 0) + (+e.consult?.cost || 0);
    ms += +e.ms || 0;
  }
  return runs ? { cost, ms } : {};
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

// Every term is in the title, model or name, or (when given) the messages' text.
export function chatMatches(meta, terms, text = '') {
  if (!terms?.length) return true;
  const hay = `${meta?.name || ''} ${meta?.title || ''} ${meta?.model || ''} ${text}`.toLowerCase();
  return terms.every((t) => hay.includes(t));
}

// Starred chats first; otherwise the order they came in (newest first).
export const sortChats = (chats) => [...(chats || [])].sort((a, b) => (b.starred ? 1 : 0) - (a.starred ? 1 : 0));

// The title a chat shows: the name it was given, else the first message.
export const shownTitle = (meta) => String(meta?.name || meta?.title || 'New chat');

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
    let out = m;
    if (m._img && !m._userImg) out = { ...out, content: '[screenshot]' };
    if (m._thumb && i < dropBefore) {
      const { _thumb, ...rest } = out;
      out = rest;
    }
    return out;
  });
}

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
    if (isTyped(m)) {
      cur = { kind: 'user', start: i, end: i + 1, indices: [i], steps: 0 };
      slices.push(cur);
    } else if (m._userImg && cur?.kind === 'user') {
      cur.indices.push(i);
      cur.end = i + 1;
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
