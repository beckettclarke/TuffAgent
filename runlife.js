// A run's life around the model loop: spending and time caps, going offline,
// what a run changed, what to say when it ends early, the toolbar badge, the
// fallback model and the diagnostics a bug report needs. Pure helpers only:
// sidepanel.js does the waiting and the drawing.

// ── Caps (Settings › Permissions and limits) ──
// A run that reaches one pauses with Continue / Stop. Defaults: every finished
// run in the exports cost $0.015–$0.147 and took 1–19 minutes; the runaway
// Docs run on 1.25.0 cost $0.455 over 105 minutes (the time cap stops that one).
// 0 turns a cap off.
import { editsBookmarks } from './safety.js';

export const CAP_DEFAULTS = { capRunCost: 0.5, capRunMinutes: 30, capDayCost: 5 };

const positive = (v) => (Number.isFinite(+v) && +v > 0 ? +v : 0);
// The limits a run starts with, from the settings.
export function capLimits(s = {}) {
  return { runCost: positive(s.capRunCost), runMs: positive(s.capRunMinutes) * 60_000, dayCost: positive(s.capDayCost) };
}
// The cap this run has reached, or null. cost and ms are the run's own (ms
// without time spent waiting on the user or offline); today is what earlier
// runs spent today.
export function capReached({ cost = 0, ms = 0, today = 0 } = {}, limits = {}) {
  if (limits.runCost && cost >= limits.runCost) return { kind: 'cost', limit: limits.runCost, value: cost };
  if (limits.dayCost && today + cost >= limits.dayCost) return { kind: 'day', limit: limits.dayCost, value: today + cost };
  if (limits.runMs && ms >= limits.runMs) return { kind: 'time', limit: limits.runMs, value: ms };
  return null;
}
// Continue: the cap that was hit goes up by its own size for the rest of this
// run (from where the run is now); the day cap is off for the rest of it.
export function liftCap(limits, hit, base = limits) {
  if (hit?.kind === 'cost') return { ...limits, runCost: hit.value + (base.runCost || hit.limit) };
  if (hit?.kind === 'time') return { ...limits, runMs: hit.value + (base.runMs || hit.limit) };
  if (hit?.kind === 'day') return { ...limits, dayCost: 0 };
  return limits;
}
const usd = (c) => `$${c < 1 ? c.toFixed(c < 0.1 ? 3 : 2) : c.toFixed(2)}`;
const mins = (ms) => { const m = Math.round(ms / 60_000); return `${m} minute${m === 1 ? '' : 's'}`; };
// What the pause card says.
export function capText(hit) {
  if (hit?.kind === 'cost') return { title: 'Spending cap reached', detail: `This run has cost ${usd(hit.value)}, over its ${usd(hit.limit)} cap.` };
  if (hit?.kind === 'day') return { title: 'Daily spending cap reached', detail: `Runs have cost ${usd(hit.value)} today, over the ${usd(hit.limit)} daily cap.` };
  if (hit?.kind === 'time') return { title: 'Time cap reached', detail: `This run has worked for ${mins(hit.value)}, over its ${mins(hit.limit)} cap.` };
  return { title: 'Paused', detail: '' };
}

// Today's spend, kept as { day: 'YYYY-MM-DD', cost } in local time.
export const dayKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const spentToday = (rec, now = Date.now()) => (rec?.day === dayKey(now) ? +rec.cost || 0 : 0);
export const addDaySpend = (rec, cost, now = Date.now()) => ({ day: dayKey(now), cost: spentToday(rec, now) + (+cost || 0) });

// ── Offline ──
// What a dropped connection says in each browser ("Load failed" is Safari's and
// Firefox's fetch, "Failed to fetch" Chrome's) and in Chrome's network errors.
const NET = /load failed|failed to fetch|networkerror|network ?error|network changed|internet connection|ERR_(?:INTERNET_DISCONNECTED|NETWORK_CHANGED|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE|CONNECTION_(?:RESET|REFUSED|CLOSED|FAILED|TIMED_OUT))|offline/i;
// Whether a failed model call looks like the network (or the machine) went
// away, rather than the provider failing: such a run waits instead of spending
// its retries. With the browser saying it is online, the panel still probes
// before it waits.
export function looksOffline(err, onLine = true) {
  if (!err || err.name === 'AbortError' || err.status) return false;
  if (onLine === false) return true;
  return !!err.transport && NET.test(String(err.message || ''));
}
// How long between connection probes while offline: 2 s, doubling, at most 30 s.
export const probeDelay = (n) => Math.min(2000 * 2 ** Math.max(0, n), 30_000);

// ── Fallback model ──
// Why the run should go on with the fallback model, or '' to fail as before.
// exhausted: the call's retries (or the run's recoveries) are used up.
// elsewhere: the fallback is on another provider, with a key and limits of its own.
export function fallbackReason(err, { exhausted = false, elsewhere = false } = {}) {
  if (!err || err.name === 'AbortError' || err.overflow || err.slowStart) return '';
  const m = String(err.message || ''), s = +err.status || 0;
  // A key, credit or rate problem is the account's: another model on it won't help, another provider does.
  if (elsewhere && s === 401) return 'its provider refused the key';
  if (elsewhere && s === 402) return 'its account is out of credits';
  if (elsewhere && exhausted && s === 429) return 'its provider is limiting requests';
  if (s === 401 || s === 402 || s === 429) return '';
  if (/(?:no endpoints? found that support|does(?:n['’]t| not) support) tool|tool(?:s| use| calling| calls)? (?:is |are )?(?:not supported|unsupported)/i.test(m)) return 'it doesn’t support tools';
  if (/(?:does(?:n['’]t| not) support|not support(?:ed)? for) (?:image|vision|multimodal)|image input (?:is )?not supported/i.test(m)) return 'it can’t take this request';
  if (s === 404 || /no endpoints found|not a valid model|model.{0,30}(?:not (?:found|available)|does not exist|unavailable)/i.test(m)) return 'it isn’t available';
  if (exhausted && s >= 500) return 'its provider keeps failing';
  if (elsewhere && exhausted && !s && err.transport) return 'its provider can’t be reached';
  return '';
}

// ── What changed ──
// Core tools that change the page or the disk. run_js, navigate and scrolling
// are left out: they are mostly looking, and their labels say little.
const CHANGE_TOOLS = new Set(['click', 'type', 'paste', 'select_option', 'key', 'batch', 'menu', 'dialog', 'drag', 'drag_paths', 'reorder', 'click_points', 'upload', 'download']);
// A site pack's tools change things unless they only read or select.
const PACK_READS = /_(?:read|select)$/;
// One line per successful change, in order, repeats dropped, at most `max`.
// pack(name): whether a tool is a site pack's. label: turns a step label into
// what the user sees (refs stripped).
export function changeList(log = [], { max = 12, pack = () => false, label = (s) => s } = {}) {
  const seen = new Set(), lines = [];
  for (const e of log) {
    if (e?.type !== 'tool' || e.ok === false || e.auto) continue;
    const n = String(e.name || '');
    const counts = CHANGE_TOOLS.has(n) || (n === 'table' && e.args?.action === 'write') || (pack(n) && !PACK_READS.test(n));
    if (!counts) continue;
    let line = String(label(String(e.label || '').split('\n')[0]) || '').replace(/\s+/g, ' ').trim();
    if (!line || /^(?:cancelled|skipped)/i.test(line)) continue;
    if (line.length > 140) line = line.slice(0, 139) + '…';
    if (seen.has(line)) continue;
    seen.add(line);
    lines.push(line);
  }
  return { lines: lines.slice(0, max), more: Math.max(0, lines.length - max) };
}

// ── Progress when a run ends early ──
const LEFT = { todo: 'not started', in_progress: 'in progress', failed: 'failed', blocked: 'blocked' };
// What the checklist says is done and what is left, as plain lines ('' when
// there is no checklist).
export function progressReport(items = [], { max = 10 } = {}) {
  if (!Array.isArray(items) || !items.length) return '';
  const done = items.filter((x) => x.status === 'done');
  const left = items.filter((x) => x.status !== 'done');
  const list = (xs, f) => xs.slice(0, max).map(f).join('\n') + (xs.length > max ? `\n…and ${xs.length - max} more` : '');
  let out = `Checklist: ${done.length} of ${items.length} done.`;
  if (done.length) out += `\nDone:\n${list(done, (x) => `✓ ${x.id}: ${x.text}`)}`;
  if (left.length) out += `\nLeft:\n${list(left, (x) => `○ ${x.id}: ${x.text} (${LEFT[x.status] || x.status})`)}`;
  return out;
}

// The hidden message Resume sends: pick the task up where the run stopped.
export function resumeMessage(open = []) {
  const items = open.length ? `\nOpen checklist items: ${open.slice(0, 20).map((x) => `${x.id}: ${x.text}`).join('; ')}` : '';
  return 'The previous run was interrupted before it finished (the panel closed or the browser stopped). ' +
    'Continue the task from where you left off: check what the page shows now, then carry on with what is not done yet. Don’t redo work that is already done.' + items;
}

// ── Toolbar badge ──
export const BADGE = {
  wait: { text: '!', color: '#d97706' },
  done: { text: '✓', color: '#16a34a' },
  fail: { text: '×', color: '#dc2626' },
};

// ── Desktop notification (C1, optional) ──
// The same three moments as the badge, for someone in another app. `about` is
// the chat's title; `detail` the start of the answer, or what the card asks.
const NOTE_TITLE = { wait: 'TuffAgent needs you', done: 'TuffAgent finished', fail: 'TuffAgent stopped with an error' };
export function runNotification(kind, { about = '', detail = '' } = {}) {
  if (!NOTE_TITLE[kind]) return null;
  const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
  const message = clip(detail, 180) || clip(about, 180) || (kind === 'wait' ? 'A step is waiting for your answer.' : 'Open the panel to see the result.');
  return { type: 'basic', iconUrl: 'icons/128.png', title: NOTE_TITLE[kind], message, ...(about && detail ? { contextMessage: clip(about, 80) } : {}) };
}

// ── Diagnostics for a bug report ──
// No keys, and none of the user's own text: tool arguments and results are left
// out, except the first line of a failure (what went wrong).
const KEYLIKE = /\b(?:sk|pk|rk|or|key|api)[-_][A-Za-z0-9_-]{12,}|\bBearer\s+[A-Za-z0-9._-]{12,}|\bAIza[0-9A-Za-z_-]{20,}/g;
export function redact(text, secrets = []) {
  let s = String(text ?? '');
  for (const k of secrets) if (typeof k === 'string' && k.length >= 8) s = s.split(k).join('[key]');
  return s.replace(KEYLIKE, '[key]');
}
const clip = (s, n) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
function logLine(e) {
  const at = e.t ? new Date(e.t).toISOString().slice(11, 19) : '--:--:--';
  const parts = [at, e.type];
  if (e.type === 'tool') {
    parts.push(e.name, e.ok === false ? 'FAILED' : 'ok');
    if (e.ms != null) parts.push(`${e.ms}ms`);
    if (e.ok === false && e.result) parts.push(clip(String(e.result).split('\n')[0], 160));
  } else if (e.type === 'llm') {
    parts.push(e.model || e.requested_model || '', e.provider || '', `finish=${e.finish ?? ''}`, `${e.ms ?? '?'}ms`, `ttft=${e.ttft ?? '?'}ms`);
    if (e.toolCalls?.length) parts.push(`calls=${e.toolCalls.join(',')}`);
  } else if (e.type === 'retry' || e.type === 'error' || e.type === 'fallback' || e.type === 'offline' || e.type === 'cap') {
    for (const k of ['attempt', 'status', 'kind', 'from', 'to', 'ms', 'wait']) if (e[k] != null) parts.push(`${k}=${e[k]}`);
    if (e.message) parts.push(clip(e.message, 200));
  } else if (e.type === 'end') {
    for (const k of ['steps', 'ms', 'stopped', 'hitLimit', 'error']) if (e[k] != null) parts.push(`${k}=${e[k]}`);
    if (e.cost != null) parts.push(`cost=${(+e.cost).toFixed(4)}`);
  } else if (e.type === 'run') {
    parts.push(e.version ? `v${e.version}` : '', e.model || '');
  }
  return parts.filter(Boolean).join(' ');
}
export function diagnostics({ version = '', browser = '', backend = '', model = '', fallback = '', settings = {}, error = '', status = 0, log = [], last = 12, secrets = [] } = {}) {
  const lines = [
    'TuffAgent diagnostics',
    `Version: ${version}`,
    `Browser: ${browser}`,
    `Provider: ${backend} · Model: ${model}${fallback ? ` · Fallback: ${fallback}` : ''}`,
    `Settings: ${Object.entries(settings).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' ')}`,
    `Error: ${status ? `[${status}] ` : ''}${clip(error, 600)}`,
    `Last ${Math.min(last, log.length)} log entries:`,
    ...log.slice(-last).map(logLine),
  ];
  return redact(lines.join('\n'), secrets);
}

// ── One reply's calls: which start together ──
// Calls that don't touch the page's state start together when the model sends
// several in a row: browser lookups, and reads of the page (a research round
// that reads, greps and finds would otherwise run them one after another).
// Captures stay in order: a capture draws its ref tags on the page first.
// get_text urls (other pages, read by the panel itself) touches no tab at all.
export const PARALLEL = new Set(['tab_open', 'tabs_list', 'history_search', 'bookmarks', 'downloads', 'read_context', 'read_page', 'get_text', 'find', 'output_file', 'gdocs_read', 'gsheets_read']);
// n, a: the call's normalized name and arguments.
export function startsTogether(n, a = {}) {
  // reveal scrolls the page, and so does a table read from_row (it scrolls the
  // grid and puts it back): actions, in order with the rest.
  if (n === 'find' && a.reveal) return false;
  if (editsBookmarks(n, a)) return false;
  if (PARALLEL.has(n)) return true;
  if (n === 'table' && a.action === 'read') return a.from_row == null;
  if (n === 'clipboard' && a.action === 'read') return true;
  return false;
}
// Within a run of parallel calls (lookups, page reads), a tab_open that makes
// its tab the current one goes first for any later read of "the current tab"
// (no tab_id): started together, the read got the tab the agent was leaving.
// Reads before it, other tab_opens and lookups still start at once.
// n, a: the call's normalized name and arguments.
const PAGE_READS = new Set(['read_page', 'get_text', 'find', 'gdocs_read', 'gsheets_read', 'table']);
export const opensCurrentTab = (n, a = {}) => n === 'tab_open' && a.active !== false;
export const readsCurrentTab = (n, a = {}) => PAGE_READS.has(n) && a.tab_id == null && !(n === 'get_text' && Array.isArray(a.urls) && a.urls.length);
// Starts one parallel call in its group ({ before, all, opens }); returns its promise.
export function startInGroup(group, n, a, start) {
  const after = group.opens.length && readsCurrentTab(n, a) ? Promise.all([group.before, ...group.opens]) : group.before;
  const p = after.then(start);
  group.all.push(p);
  if (opensCurrentTab(n, a)) group.opens.push(p.catch(() => {}));
  return p;
}

// ── Messages typed while a run works (steering) ──
// Each queued message keeps what a normal message carries: pasted images, @tab
// mentions and a picked element. Taken together they become one message: the
// texts joined, every image, each tab once, and the latest picked element.
export function mergeSteers(queue = []) {
  const tabs = [];
  for (const q of queue) for (const t of q.tabs || []) if (t && !tabs.some((x) => x.id === t.id)) tabs.push(t);
  // The composer's parts (text and pills), to put a message back as it was typed.
  const parts = queue.flatMap((q, i) => [...(i ? [{ type: 'text', text: '\n\n' }] : []), ...(q.parts || [{ type: 'text', text: q.text }])]);
  return {
    text: queue.map((q) => q.text).join('\n\n'),
    parts,
    images: queue.flatMap((q) => q.images || []),
    tabs,
    picked: queue.reduce((p, q) => q.picked || p, null),
  };
}
// What a queued row says it carries besides its text ('' for nothing).
export function steerExtras(q = {}) {
  const parts = [];
  const n = (q.images || []).length;
  if (n) parts.push(`${n} image${n === 1 ? '' : 's'}`);
  const t = (q.tabs || []).length;
  if (t) parts.push(`${t} tab${t === 1 ? '' : 's'}`);
  if (q.picked) parts.push('element');
  return parts.join(', ');
}
