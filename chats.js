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
