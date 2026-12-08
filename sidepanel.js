import { CAN_DEBUG, FIREFOX } from './compat.js';
import { resetSnapshots, agent, bindRun, setLockedTab, exec, normalize, preLabel, toolsFor, overlayOff, detachAll, currentTabInfo, restoreChecklist, openChecklist, parseArgs, TOOLS, initialView } from './tools.js';
import { PACKS, packOf, packsForUrl } from './sites/index.js';
import { complete, checkBackend, listModels, listBackendModels, firstTokenLimit, requestClass, fetchHosts } from './llm.js';
import { BACKENDS, BACKEND_IDS, OPENROUTER, backendOf, modelRef, parseRef, catalogMatch, priceFor, priceKey, priceCap, usageCost, canReason, mergePerf, avgTps, avgLatency, addProvider, mergeProviders } from './backends.js';
import { DEFAULT_MAX_CALLS } from './consult.js';
import { md } from './md.js';
import { field } from './field.js';
import { fa, toolIcon, providerIcon } from './icons.js';
import { activity } from './activity.js';
import { systemPrompt as buildPrompt } from './prompt.js';
import { parseSlash, addRule, removeRule, rulesBlock, MAX_RULES } from './rules.js';
import { slashQuery, matchSlash, exactSlash, wrapIndex } from './slash.js';
import { StallWatch } from './stall.js';
import { validateFile, activeFiles, filesBlock, fileSummary, readStub, CONTEXT_MAX_FILES, CONTEXT_MAX_BYTES, CONTEXT_ACCEPT } from './context.js';
import { mergeOutputs, formatBytes, fileExtLabel, outputIcon, outputBlob, slimOutputsForExport, OUTPUT_PREVIEW_CHARS } from './outputs.js';
import { validateNote, memoryFor, hostOfUrl, MEMORY_RUN_BUDGET, MEMORY_MAX_ENTRIES, MEMORY_MAX_CHARS } from './memory.js';
import { reasoningEffort, escalateReasoning, effortAfter, fitEffort, summarizeRun, initialTurnMessages, admitImages, trimCutoffs, deltaFloor, MAX_SQUEEZE, isContinuation } from './visual.js';

const $ = (s) => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const DEFAULTS = {
  // Where the main model runs, and the keys and base-URL overrides for every provider.
  backend: OPENROUTER, model: 'deepseek/deepseek-v4.1-flash-1017', keys: {}, bases: {},
  // Prices typed in for models no catalog knows, as [input, output] USD per million tokens.
  prices: {},
  // A stronger model the agent can ask, on any provider.
  consult: { enabled: false, backend: OPENROUTER, model: 'anthropic/claude-sonnet-5.5', effort: 'medium', maxCalls: DEFAULT_MAX_CALLS },
  reasoning: 'auto', fast: true, capPrice: true, overlay: true, technical: false,
  trusted: true, confirm: false, mode: 'full', maxSteps: 100, unlimited: false, instructions: '', loader: 'line', theme: 'system', recent: [], v: 4,
};
// What the pill on the page says during a step. Typed text stays off the page,
// and steps that aren't about this page (lookups, opening tabs) just say Working.
function pageLabel(name, args) {
  const [n] = normalize(name, args);
  if (PARALLEL.has(n) || n === 'checklist' || n === 'consult') return '';
  if (n === 'type' || n === 'paste') return 'Typing';
  return preLabel(name, args);
}
// Retries per model call (rate limits, overloaded providers, dropped streams).
const RETRIES = 5;
// Calls that don't touch the page's state start together when the model sends
// several in a row: browser lookups, and reads of the page (a research round
// that reads, greps and finds would otherwise run them one after another).
// Captures stay in order: a capture draws its ref tags on the page first.
const PARALLEL = new Set(['tab_open', 'tabs_list', 'history_search', 'bookmarks', 'downloads', 'read_context', 'read_page', 'get_text', 'find', 'output_file']);
// Always listed first in the model picker.
const PINNED = ['deepseek/deepseek-v4.1-flash', 'deepseek/deepseek-v4.1-flash-1017', 'anthropic/claude-haiku-5.5', 'openai/gpt-6-luna'];
const FEATURED = ['anthropic/claude-sonnet-5.5', 'anthropic/claude-opus-5.5', 'openai/gpt-5.6-terra', 'google/gemini-3.8-flash', 'x-ai/grok-4.7', 'moonshotai/kimi-k3', 'qwen/qwen3.8-flash'];

let S = { ...DEFAULTS };
let messages = [];
let models = [];
let running = false;
let ctrl = null;
let runEnded = Promise.resolve();
// Cache breakpoint on the newest (tool) message; switched off if a provider rejects it.
let cacheTail = true;
// Cleared for the rest of a run if OpenRouter finds no host under the price cap.
let capActive = true;
// model → { prompt, completion } max_price (or null), looked up once per model.
const capCache = new Map();
async function loadCap() {
  if (!S.capPrice || mainBackend().id !== OPENROUTER || capCache.has(S.model)) return;
  capCache.set(S.model, priceCap(await fetchHosts(S.model)));
}
// How hard buildMessages trims history: raised when a request overflows the
// model's context window, reset when a new run starts.
let squeeze = 0;
let imgFloor = 0;
// This build's version, stamped on every run's log and its line in the chat.
const VERSION = chrome.runtime.getManifest().version;
const MAC = /Mac/i.test(navigator.userAgentData?.platform || navigator.platform);
// Shortcut text for this platform: ⌘⇧O on macOS, Ctrl+Shift+O elsewhere.
const keyCombo = (...k) => (MAC ? k.map((x) => ({ Mod: '⌘', Shift: '⇧', Alt: '⌥' })[x] || x).join('') : k.map((x) => (x === 'Mod' ? 'Ctrl' : x)).join('+'));
// Current chat: messages above, plus a debug log of every run.
let chatId = null;
let chatCreated = 0;
let chatLog = [];
// Site packs this chat has used. Sticky, so the tool list (and the prompt cache) stays put.
let chatPacks = new Set();
// Rules pinned with /pin, sent along with each of this chat's messages.
let chatRules = [];
// Context files attached to this chat (ids in the contextFiles library).
let chatFiles = [];
// Messages typed while a run works ("steer"), as { id, text }, delivered
// together before its next model call; steerCall aborts the model call in
// flight when the user sends them now.
let steerQueue = [];
let steerCall = null;
let steerUrgent = false;
let steerWake = null;

const save = () => chrome.storage.local.set({ settings: S });
// Step labels name elements as `[e12] button "Save"`. Unless technical details are on,
// show just the quoted name (or the bare role when the element has none).
const plainLabel = (t) => (S.technical || !t ? t : t.replace(/\[[a-z]*\d+\] ([\w-]+)(?: ("[^"]*"))?/g, (_, role, name) => name || role));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
// User turns the person typed (not screenshots or the agent's own nudges).
const typed = (m) => m.role === 'user' && !m._img && !m._hidden;
const firstUser = (msgs) => msgs.find(typed);
const chatTitle = (msgs) => { const u = firstUser(msgs); return String(u?._display ?? u?.content ?? 'New chat').replace(/\s+/g, ' ').slice(0, 90); };

async function saveThread() {
  if (!messages.length) return;
  chatId ||= newId();
  chatCreated ||= Date.now();
  const slim = messages.map((m) => (m._img ? { ...m, content: '[screenshot]' } : m));
  const meta = {
    id: chatId, title: chatTitle(messages), created: chatCreated, updated: Date.now(), model: S.model,
    steps: messages.filter((m) => m.role === 'tool').length,
  };
  const { chats = [] } = await chrome.storage.local.get('chats');
  await chrome.storage.local.set({
    chats: [meta, ...chats.filter((c) => c.id !== chatId)],
    ['chat:' + chatId]: { ...meta, messages: slim, log: chatLog, packs: [...chatPacks], rules: chatRules, files: chatFiles },
    currentChat: chatId,
  }).catch(() => {});
}

// A run cut short (panel closed mid-tool) leaves calls without results.
function repair(msgs) {
  const answered = new Set(msgs.filter((m) => m.role === 'tool').map((m) => m.tool_call_id));
  for (let i = msgs.length - 1; i >= 0; i--) {
    for (const tc of msgs[i].tool_calls || []) {
      if (!answered.has(tc.id)) msgs.splice(i + 1, 0, { role: 'tool', tool_call_id: tc.id, content: 'Interrupted.', _label: 'Interrupted', _ok: false });
    }
  }
  return msgs;
}

function loadChat(c) {
  chatId = c?.id || null;
  chatCreated = c?.created || 0;
  chatLog = c?.log || [];
  messages = repair(Array.isArray(c?.messages) ? c.messages : []);
  chatPacks = new Set(c?.packs || []);
  chatRules = Array.isArray(c?.rules) ? c.rules.slice(0, MAX_RULES) : [];
  chatFiles = Array.isArray(c?.files) ? c.files.filter((id) => typeof id === 'string') : [];
  restoreChecklist(messages);
  paintRules();
  paintFiles();
}

// ── Pinned rules (/pin, /unpin, /rules) ──
function paintRules() {
  const box = $('#rules');
  if (!box) return;
  box.innerHTML = '';
  box.hidden = !chatRules.length;
  chatRules.forEach((r, i) => {
    const pill = el('div', 'rule', `${fa('thumbtack')}<span></span><button type="button" aria-label="Unpin this rule" title="Unpin">${fa('xmark')}</button>`);
    pill.querySelector('span').textContent = r;
    pill.title = r;
    pill.querySelector('button').onclick = () => setRules(chatRules.filter((_, k) => k !== i), 'Rule unpinned');
    box.appendChild(pill);
  });
}
function setRules(next, msg) {
  chatRules = next;
  paintRules();
  if (msg) toast(msg);
  if (messages.length) saveThread();
}
// A slash command typed in the composer. Returns true when it was one.
function slashCommand(text) {
  const c = parseSlash(text);
  if (!c) return false;
  if (c.cmd === 'pin') {
    const r = addRule(chatRules, c.arg);
    if (r.error) toast(r.error); else setRules(r.rules, 'Pinned for this chat');
  } else if (c.cmd === 'unpin') {
    const r = removeRule(chatRules, c.arg);
    if (r.error) toast(r.error); else setRules(r.rules, r.removed.length > 1 ? `Unpinned ${r.removed.length} rules` : 'Rule unpinned');
  } else {
    if (!chatRules.length) toast('No rules pinned. Add one with /pin');
    else { paintRules(); field.at($('#rules'), 'ok'); toast(`${chatRules.length} rule${chatRules.length === 1 ? '' : 's'} pinned for this chat`); }
  }
  return true;
}

const waitingOn = () => `Waiting on ${modelInfo()?.name || S.model.split('/').pop()}`;
const log = (type, data) => chatLog.push({ t: Date.now(), type, ...data });

// ── Providers ──
// OpenRouter models come straight from its catalog; a model on any other provider
// borrows capabilities and prices from the catalog entry with the same name.
const infoFor = (backend, id) => (backend === OPENROUTER ? models.find((m) => m.id === id) : catalogMatch(models, id)) || undefined;
const modelInfo = (id = S.model, backend = S.backend) => infoFor(backend, id);
const isConnected = (id) => !!S.keys[id] || (id === 'custom' && !!S.bases.custom);
const anyConnected = () => BACKEND_IDS.some(isConnected);
const mainBackend = () => backendOf(S.backend, S);
const priceOf = (backend, model) => priceFor(backend, model, { catalog: models, overrides: S.prices });
const modelName = (id, backend = S.backend) => infoFor(backend, id)?.name || String(id).split('/').pop();
// Whether this provider takes Anthropic-style cache breakpoints.
const cachesPrompts = () => mainBackend().kind === 'anthropic' || (S.backend === OPENROUTER && S.model.includes('anthropic/'));

// The expert the consult tool asks, or null when it is off or not usable.
function consultInfo() {
  const c = S.consult;
  if (!c?.enabled || !c.model || !isConnected(c.backend)) return null;
  const be = backendOf(c.backend, S);
  if (!be.base) return null;
  const info = infoFor(c.backend, c.model);
  return { be, model: c.model, info, name: info?.name || modelName(c.model, c.backend), vision: info ? info.vision !== false : true,
    max: Math.max(1, Math.min(50, Math.round(+c.maxCalls) || DEFAULT_MAX_CALLS)) };
}
// What the tool list and system prompt say about it; fixed for the length of a run so the prompt cache stays put.
let runSpec = null;
const consultSpec = () => runSpec || (() => { const i = consultInfo(); return i && { name: i.name, vision: i.vision, max: i.max }; })();
// ── Icons & labels for tool steps ──
const consultModelId = (id) => id || agent.consult?.model || S.consult?.model || S.consult?.backend || '';
const consultLabel = () => {
  const name = agent.consult?.name || consultInfo()?.name;
  return name ? `Asking ${name}` : 'Consulting expert';
};
const stepLabel = (name, args) => (name === 'consult' ? consultLabel() : preLabel(name, args));
const icon = (name, args, modelId) => (name === 'consult' ? providerIcon(consultModelId(modelId)) : fa(toolIcon(name, args)));
const CHEV = '<i class="scaret fa-sharp fa-regular fa-chevron-right" aria-hidden="true"></i>';
const XMARK = '<i class="xmark fa-sharp fa-regular fa-xmark" aria-hidden="true"></i>';

// ── Scroll management: follow output unless the user scrolled up ──
const scroller = $('#scroll');
let stick = true;
scroller.addEventListener('scroll', () => {
  stick = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 60;
  $('#jump').classList.toggle('show', !stick);
}, { passive: true });
let scrollQueued = false;
function follow(force) {
  if (force) stick = true;
  if (!stick || scrollQueued) return;
  scrollQueued = true;
  requestAnimationFrame(() => { scrollQueued = false; scroller.scrollTop = scroller.scrollHeight; });
}
$('#jump').onclick = () => { scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' }); };

// ── Rendering ──
const thread = $('#thread');
const setEmpty = () => { $('#empty').hidden = thread.children.length > 0; };

// Copy button that sits under a message and shows on hover.
function copyBtn(text) {
  const b = el('button', 'copy', `${fa('copy')}<span>Copy</span>`);
  b.title = 'Copy';
  b.onclick = async () => {
    try { await navigator.clipboard.writeText(text); } catch { toast('Couldn’t copy'); return; }
    b.classList.add('done');
    b.innerHTML = `${fa('check')}<span>Copied</span>`;
    field.at(b, 'ok');
    setTimeout(() => { b.classList.remove('done'); b.innerHTML = `${fa('copy')}<span>Copy</span>`; }, 1400);
  };
  return b;
}

function userBubble(text) {
  const w = el('div', 'msg-user');
  w.appendChild(el('div', 'bubble')).textContent = text;
  w.appendChild(copyBtn(text));
  thread.appendChild(w);
  setEmpty();
}

function fmtMs(ms) { return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)}s`; }
const fmtTok = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const fmtCost = (c, est) => `${est ? '≈' : ''}$${c === 0 ? '0' : c < 0.01 ? c.toFixed(4) : c < 1 ? c.toFixed(3) : c.toFixed(2)}`;
const fmtCount = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}k` : n.toLocaleString());
function fmtDur(ms) {
  const s = Math.floor(ms / 1000), m = Math.floor(s / 60), h = Math.floor(m / 60);
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}h ${pad(m % 60)}m` : m ? `${m}m ${pad(s % 60)}s` : `${s}s`;
}

// One combined figure, with the split on hover. p and x are the primary model's and the
// expert's { cost, tokens, est, calls }; the expert row only shows once it exists or is on.
// pv is the primary model's spend per OpenRouter provider (what each one charged).
function costTip(p, x, pv) {
  const row = (name, o, extra = '') => `<div class="tip-row"><em>${esc(name)}</em><b>${fmtCost(o.cost, o.est)}</b><small>${fmtTok(o.tokens)} tok${extra}</small></div>`;
  const showX = x && (x.calls > 0 || S.consult?.enabled);
  const via = Object.entries(pv || {}).sort((a, b) => b[1].cost - a[1].cost)
    .map(([name, o]) => row(name, o, ` · ${o.calls} call${o.calls === 1 ? '' : 's'}`)).join('');
  return `<div class="tip" role="tooltip">${row('Primary', p)}${showX ? row('Expert', x, ` · ${x.calls || 0} call${x.calls === 1 ? '' : 's'}`) : ''}${via ? `<div class="tip-sub">via provider</div>${via}` : ''}</div>`;
}
// How the provider performed: generation speed from its first streamed piece to its last,
// and latency to that first piece. Speed averages are weighted by tokens.
const fmtRate = (r) => (r >= 100 ? String(Math.round(r)) : r.toFixed(1));
function perfTip(p) {
  if (!p) return '';
  const cells = (...v) => v.map((c) => `<b>${c}</b>`).join('');
  const speed = p.n ? `<em>Speed</em>${cells(fmtRate(avgTps(p)), fmtRate(p.min), fmtRate(p.max))}<small>tok/s</small>` : '';
  const lat = p.ln ? `<em>Latency</em>${cells(fmtMs(avgLatency(p)), fmtMs(p.latMin), fmtMs(p.latMax))}<small>first token</small>` : '';
  const n = Math.max(p.n || 0, p.ln || 0);
  return `<div class="tip" role="tooltip"><div class="tip-grid"><span></span><i>avg</i><i>min</i><i>max</i><span></span>${speed}${lat}</div><div class="tip-foot">${n} call${n === 1 ? '' : 's'} · ${p.n || 0} timed for speed</div></div>`;
}
// A token count that shows provider speed and latency on hover (plain when nothing was timed).
const tokHtml = (text, pf) => (pf ? `<span class="has-tip" tabindex="0">${text}${perfTip(pf)}</span>` : text);
// Sets a tooltip's content only when it changed, so hovering it doesn't flicker while totals tick.
function setTip(el, html) { if (el.dataset.tip !== html) { el.dataset.tip = html; el.innerHTML = html; } }

// ── Lifetime stats (persisted across chats; seeded once from saved history) ──
// cost and tokens are the primary model's. The expert's calls, tokens and cost (ccalls,
// ctokens, ccost) are stored apart; the panel shows them together and splits them on hover.
// input/cached/output/reasoning split the main model's tokens (cached is part of
// input, reasoning part of output); since is when counting began. Deleting chat
// history leaves all of this alone.
const EMPTY_STATS = { tokens: 0, cost: 0, steps: 0, ms: 0, runs: 0, ccalls: 0, ctokens: 0, ccost: 0, cms: 0, input: 0, cached: 0, output: 0, reasoning: 0, since: 0, perf: undefined };
let stats = { ...EMPTY_STATS };
function paintStats() {
  const r = stats.runs || 0;
  $('#lsRuns').textContent = `${r.toLocaleString()} run${r === 1 ? '' : 's'}`;
  $('#lsTok').textContent = fmtTok((stats.tokens || 0) + (stats.ctokens || 0));
  setTip($('#lsPerfTip'), perfTip(stats.perf));
  $('#lsTokCell').classList.toggle('has-tip', !!stats.perf);
  $('#lsCost').textContent = fmtCost((stats.cost || 0) + (stats.ccost || 0));
  $('#lsSteps').textContent = fmtCount(stats.steps || 0);
  $('#lsTime').textContent = fmtDur(stats.ms || 0);
  setTip($('#lsTip'), costTip({ cost: stats.cost || 0, tokens: stats.tokens || 0 }, { cost: stats.ccost || 0, tokens: stats.ctokens || 0, calls: stats.ccalls || 0 }));
  paintUsage();
}
// Settings › Data: the lifetime totals in full.
function paintUsage() {
  const box = $('#usageGrid');
  if (!box) return;
  const since = stats.since ? new Date(stats.since).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) : 'today';
  const cell = (v, k) => `<div class="life-cell"><b>${v}</b><span>${k}</span></div>`;
  $('#usageSince').textContent = `Since ${since} · ${(stats.runs || 0).toLocaleString()} run${stats.runs === 1 ? '' : 's'}`;
  box.innerHTML = cell(fmtTok(stats.input || 0), 'Input') + cell(fmtTok(stats.cached || 0), 'Cached') + cell(fmtTok(stats.output || 0), 'Output') +
    cell(fmtTok(stats.reasoning || 0), 'Reasoning') + cell(fmtCost(stats.cost || 0), 'Cost') + cell(fmtTok(stats.tokens || 0), 'Total');
  $('#usageExpert').textContent = stats.ccalls ? `Expert: ${stats.ccalls.toLocaleString()} call${stats.ccalls === 1 ? '' : 's'}, ${fmtTok(stats.ctokens || 0)} tokens, ${fmtCost(stats.ccost || 0)}` : 'Expert: not used yet';
}
async function loadStats() {
  const { stats: saved, chats = [] } = await chrome.storage.local.get(['stats', 'chats']);
  if (saved && typeof saved.tokens === 'number') {
    stats = { ...EMPTY_STATS, ...saved };
    // Totals from before the split by kind began: date them from the oldest chat.
    if (!stats.since) {
      stats.since = chats.reduce((m, c) => Math.min(m, c.created || c.updated || Date.now()), Date.now());
      chrome.storage.local.set({ stats }).catch(() => {});
    }
    paintStats();
    return;
  }
  const acc = { ...EMPTY_STATS };
  if (chats.length) {
    const got = await chrome.storage.local.get(chats.map((c) => 'chat:' + c.id));
    for (const c of chats) {
      const rec = got['chat:' + c.id];
      const ends = (rec?.log || []).filter((e) => e.type === 'end');
      if (ends.length) {
        for (const e of ends) {
          acc.runs += 1;
          acc.steps += e.steps || 0;
          acc.ms += e.ms || 0;
          acc.cost += e.cost || 0;
          acc.tokens += e.tokens || 0;
          acc.ccalls += e.consult?.calls || 0;
          acc.ctokens += e.consult?.tokens || 0;
          acc.ccost += e.consult?.cost || 0;
          acc.cms += e.consult?.ms || 0;
          acc.perf = mergePerf(acc.perf, e.perf);
        }
      } else if (rec?.messages) {
        const metas = rec.messages.map((m) => m._meta).filter(Boolean);
        for (const m of metas) {
          acc.runs += 1;
          acc.steps += m.steps || 0;
          acc.ms += m.ms || 0;
          acc.cost += m.cost || 0;
          acc.tokens += m.tokens || 0;
          acc.perf = mergePerf(acc.perf, m.perf);
        }
      }
    }
  }
  acc.since = chats.reduce((m, c) => Math.min(m, c.created || c.updated || Date.now()), Date.now());
  stats = acc;
  chrome.storage.local.set({ stats }).catch(() => {});
  paintStats();
}
function recordStats({ steps = 0, ms = 0, cost = 0, tokens = 0, consult, usage, perf }) {
  stats = {
    perf: mergePerf(stats.perf, perf),
    since: stats.since || Date.now(),
    input: (stats.input || 0) + (usage?.input || 0),
    cached: (stats.cached || 0) + (usage?.cached || 0),
    output: (stats.output || 0) + (usage?.output || 0),
    reasoning: (stats.reasoning || 0) + (usage?.reasoning || 0),
    ccalls: (stats.ccalls || 0) + (consult?.calls || 0),
    ctokens: (stats.ctokens || 0) + (consult?.tokens || 0),
    ccost: (stats.ccost || 0) + (consult?.cost || 0),
    cms: (stats.cms || 0) + Math.round(consult?.ms || 0),
    runs: (stats.runs || 0) + 1,
    steps: (stats.steps || 0) + steps,
    ms: (stats.ms || 0) + Math.round(ms),
    cost: (stats.cost || 0) + cost,
    tokens: (stats.tokens || 0) + tokens,
  };
  chrome.storage.local.set({ stats }).catch(() => {});
  paintStats();
}

// ── Chat totals: agent working time (not time waiting on the user), tokens and
// cost across every run in this chat. Finished runs come from the log's "end"
// entries; the run in progress is added live.
let live = null;
let liveTick = 0;
function paintTotals() {
  let ms = 0, cost = 0, tokens = 0, est = false, ccalls = 0, ccost = 0, ctokens = 0, cest = false, perf, via = {};
  for (const e of chatLog) {
    if (e.type !== 'end') continue;
    ms += e.ms || 0; cost += e.cost || 0; tokens += e.tokens || 0; est ||= !!e.estimated;
    perf = mergePerf(perf, e.perf); via = mergeProviders(via, e.providers);
    ccalls += e.consult?.calls || 0; ccost += e.consult?.cost || 0; ctokens += e.consult?.tokens || 0; cest ||= !!e.consult?.estimated;
  }
  if (live) {
    ms += performance.now() - live.t0; cost += live.cost; tokens += live.tokens;
    perf = mergePerf(perf, live.perf); via = mergeProviders(via, live.providers);
    ccalls += live.consult.calls; ccost += live.consult.cost; ctokens += live.consult.tokens; cest ||= !!live.consult.estimated;
  }
  $('#totals').hidden = !live && !ms;
  $('#totTime').textContent = fmtDur(ms);
  $('#totTok').textContent = fmtTok(tokens + ctokens);
  setTip($('#totPerfTip'), perfTip(perf));
  $('#totTokWrap').classList.toggle('has-tip', !!perf);
  $('#totCost').textContent = fmtCost(cost + ccost, est || cest);
  setTip($('#totTip'), costTip({ cost, tokens, est }, { cost: ccost, tokens: ctokens, est: cest, calls: ccalls }, via));
}
function liveTotals(on) {
  clearInterval(liveTick);
  live = on ? { t0: performance.now(), cost: 0, tokens: 0, perf: undefined, providers: {}, consult: { calls: 0, cost: 0, tokens: 0 } } : null;
  if (on) liveTick = setInterval(paintTotals, 1000);
  paintTotals();
}

class Turn {
  constructor() {
    this.root = thread.appendChild(el('div', 'turn'));
    this.steps = null;
    setEmpty();
  }
  stepsGroup() {
    const last = this.root.lastElementChild;
    if (last?.classList.contains('steps')) return (this.steps = last);
    return (this.steps = this.root.appendChild(el('div', 'steps')));
  }
  waiting(label = 'Thinking') {
    this.clearWait();
    activity.set('wait', /^(Thinking|Working)$/.test(label) ? waitingOn() : label);
    this.wait = this.root.appendChild(el('div', 'wait', `<span class="orb"></span><span class="shimmer">${label}</span>`));
    follow();
  }
  clearWait() { this.wait?.remove(); this.wait = null; }

  // One LLM response: thinking, streaming text, then tool steps.
  response() {
    const t = this;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let thinkEl, thinkBody, textEl, rafT = 0, thinkOpenRaf = 0, thinkScrollRaf = 0, thinkRaf = 0, pendingThink = '';
    // Reasoning streams in many small deltas: write it to the page once a frame.
    const paintThink = () => {
      thinkRaf = 0;
      if (!thinkBody) return;
      thinkBody.textContent = pendingThink;
      if (thinkStick && !thinkScrollRaf) thinkScrollRaf = requestAnimationFrame(scrollThink);
      follow();
    };
    let pendingText = '', thinkStart = 0, thinkStick = true, lastThinkTop = 0;
    const pending = new Map();
    const setThinkOpen = (open) => {
      if (!thinkEl) return;
      thinkEl.classList.toggle('open', open);
      thinkEl.querySelector('.think-head')?.setAttribute('aria-expanded', String(open));
    };
    const scrollThink = () => {
      thinkScrollRaf = 0;
      if (!thinkEl || !thinkBody || !thinkStick || thinkEl.dataset.done || !thinkEl.classList.contains('open')) return;
      const target = thinkBody.scrollHeight - thinkBody.clientHeight;
      const diff = target - thinkBody.scrollTop;
      if (diff <= 0.5 || reducedMotion) {
        if (diff > 0) { thinkBody.scrollTop = target; lastThinkTop = thinkBody.scrollTop; }
        return;
      }
      // Glide smoothly toward the newest reasoning lines instead of snapping per chunk.
      thinkBody.scrollTop += Math.max(1.5, diff * 0.18);
      lastThinkTop = thinkBody.scrollTop;
      follow();
      thinkScrollRaf = requestAnimationFrame(scrollThink);
    };
    return {
      reasoning(r) {
        if (!r.trim()) return;
        t.clearWait();
        activity.set('think');
        if (!thinkEl) {
          thinkStart = performance.now();
          thinkStick = true;
          lastThinkTop = 0;
          thinkEl = t.root.appendChild(el('div', 'think', `<button type="button" class="think-head" aria-expanded="false">${fa('chevron-right')}<span class="shimmer">Thinking</span></button><div class="think-body"><div><div class="tbody"></div></div></div>`));
          thinkBody = thinkEl.querySelector('.tbody');
          const head = thinkEl.querySelector('.think-head');
          head.onclick = () => setThinkOpen(!thinkEl.classList.contains('open'));
          thinkBody.addEventListener('scroll', () => {
            const top = thinkBody.scrollTop;
            const atBottom = thinkBody.scrollHeight - top - thinkBody.clientHeight < 16;
            if (top < lastThinkTop - 2) thinkStick = false;
            else if (atBottom) thinkStick = true;
            lastThinkTop = top;
          }, { passive: true });
          thinkOpenRaf = requestAnimationFrame(() => {
            thinkOpenRaf = 0;
            if (!thinkEl || thinkEl.dataset.done) return;
            void thinkEl.offsetHeight;
            setThinkOpen(true);
            follow();
            if (!thinkScrollRaf) thinkScrollRaf = requestAnimationFrame(scrollThink);
          });
        }
        pendingThink = r;
        if (!thinkRaf) thinkRaf = requestAnimationFrame(paintThink);
      },
      text(s) {
        if (!s.trim()) return;
        t.clearWait();
        activity.set('write');
        this.endThinking();
        if (!textEl) textEl = t.root.appendChild(el('div', 'md streaming'));
        pendingText = s;
        if (!rafT) rafT = requestAnimationFrame(() => { rafT = 0; textEl.innerHTML = md(pendingText); follow(); });
      },
      endThinking() {
        if (thinkRaf) { cancelAnimationFrame(thinkRaf); paintThink(); }
        if (thinkOpenRaf) cancelAnimationFrame(thinkOpenRaf), thinkOpenRaf = 0;
        if (thinkScrollRaf) cancelAnimationFrame(thinkScrollRaf), thinkScrollRaf = 0;
        if (thinkEl && !thinkEl.dataset.done) {
          thinkEl.dataset.done = 1;
          const s = thinkEl.querySelector('.think-head span');
          s.className = '';
          s.textContent = `Thought for ${fmtMs(performance.now() - thinkStart)}`;
          setThinkOpen(false);
        }
      },
      toolStart(i, name) {
        t.clearWait();
        activity.set('plan', stepLabel(name), icon(name));
        this.endThinking();
        pending.set(i, t.step(name, stepLabel(name)));
      },
      stepAt(i, name) {
        if (!pending.has(i)) pending.set(i, t.step(name, stepLabel(name)));
        return pending.get(i);
      },
      finish(msg) {
        t.clearWait();
        this.endThinking();
        if (rafT) cancelAnimationFrame(rafT), rafT = 0;
        const text = (msg.content || '').trim();
        if (textEl && text) {
          textEl.classList.remove('streaming');
          textEl.innerHTML = md(text);
          textEl.after(copyBtn(text));
        } else if (textEl) {
          textEl.remove();
          textEl = null;
        } else if (text) {
          const d = t.root.appendChild(el('div', 'md', md(text)));
          d.after(copyBtn(text));
        }
        return (msg.tool_calls || []).map((tc, i) => this.stepAt(i, tc.function.name));
      },
      // A failed attempt that will be retried: take its partial output off screen.
      discard() {
        if (rafT) cancelAnimationFrame(rafT), rafT = 0;
        if (thinkOpenRaf) cancelAnimationFrame(thinkOpenRaf), thinkOpenRaf = 0;
        if (thinkScrollRaf) cancelAnimationFrame(thinkScrollRaf), thinkScrollRaf = 0;
        thinkEl?.remove(); textEl?.remove();
        for (const s of pending.values()) s.el.remove();
        if (t.steps && !t.steps.children.length) { t.steps.remove(); t.steps = null; }
        thinkEl = thinkBody = textEl = null;
        pending.clear();
      },
    };
  }

  step(name, label, { model } = {}) {
    this.clearWait();
    const isConsult = name === 'consult';
    const s = el('div', isConsult ? 'step consult running' : 'step running');
    const tracer = isConsult ? '<svg class="consult-tracer" aria-hidden="true"><rect class="ct3" pathLength="100"/><rect class="ct2" pathLength="100"/><rect class="ct1" pathLength="100"/></svg>' : '';
    s.innerHTML = `${tracer}<button type="button" class="step-head" aria-expanded="false"><span class="sicon">${icon(name, undefined, model)}</span><span class="slabel"></span><span class="stime"></span><span class="sstate"><i class="ring"></i></span></button><div class="step-body"><div></div></div>`;
    const setLabel = (l) => {
      const txt = plainLabel(l);
      const elLab = s.querySelector('.slabel');
      const m = isConsult && txt.match(/^(.+?)(\s·\s≈?\$[\d.]+)$/);
      if (m) elLab.innerHTML = `${esc(m[1])}<span class="consult-cost">${esc(m[2])}</span>`;
      else elLab.textContent = txt;
    };
    setLabel(label);
    const head = s.querySelector('.step-head');
    head.onclick = () => head.setAttribute('aria-expanded', String(s.classList.toggle('open')));
    this.stepsGroup().appendChild(s);
    follow();
    field.at(s.querySelector('.sicon'), 'step');
    // Output streamed by a tool that thinks as it goes (the expert): shown live if the user opens the step.
    let streamed = { reasoning: '', text: '' }, streamRaf = 0, streamEl = null;
    const paintStream = () => {
      streamRaf = 0;
      const body = s.querySelector('.step-body > div');
      if (!streamEl) streamEl = body.appendChild(el('div', 'live', '<span class="k lk-think">Thinking</span><pre class="lv-think"></pre><span class="k lk-text">Answer</span><pre class="lv-text"></pre>'));
      for (const [k, v] of [['think', streamed.reasoning], ['text', streamed.text]]) {
        const pre = streamEl.querySelector(`.lv-${k}`);
        const stick = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 24;
        pre.textContent = v;
        pre.hidden = streamEl.querySelector(`.lk-${k}`).hidden = !v;
        if (stick) pre.scrollTop = pre.scrollHeight;
      }
      follow();
    };
    const api = {
      el: s,
      stream(p) {
        streamed = { reasoning: p.reasoning || '', text: p.text || '' };
        if (!streamRaf) streamRaf = requestAnimationFrame(paintStream);
      },
      label(l, args) {
        setLabel(l);
        if (args) s.querySelector('.sicon').innerHTML = icon(name, args, model);
      },
      done(ok, { label, args, result, ms, image }) {
        if (streamRaf) cancelAnimationFrame(streamRaf), streamRaf = 0;
        s.classList.remove('running');
        s.classList.add(ok ? 'ok' : 'fail');
        if (label || args) api.label(label || s.querySelector('.slabel').textContent, args);
        const rawLab = plainLabel(label) || '';
        s.querySelector('.slabel').title = isConsult ? rawLab.replace(/\s·\s≈?\$[\d.]+$/, '') : rawLab;
        s.querySelector('.sstate').innerHTML = ok ? CHEV : XMARK;
        field.at(s.querySelector('.sicon'), ok ? 'ok' : 'fail');
        if (ms != null) s.querySelector('.stime').textContent = fmtMs(ms);
        const body = s.querySelector('.step-body > div');
        const argStr = args && Object.keys(args).length ? JSON.stringify(args, null, 1) : '';
        streamEl = null;
        body.innerHTML = (argStr ? `<span class="k">Input</span><pre>${esc(argStr)}</pre>` : '') +
          (streamed.reasoning ? `<span class="k">Thinking</span><pre>${esc(streamed.reasoning)}</pre>` : '') +
          (result ? `<span class="k">${ok ? 'Result' : 'Error'}</span><pre>${esc(result.length > 6000 ? result.slice(0, 6000) + '\n…' : result)}</pre>` : '');
        if (image) {
          body.appendChild(el('span', 'k', 'View'));
          const img = body.appendChild(el('img', 'shot'));
          img.src = image;
          img.alt = label || 'Captured view';
        }
        follow();
      },
    };
    return api;
  }

  outputs(files, { silent = false } = {}) {
    if (!Array.isArray(files) || !files.length) return;
    const wrap = el('div', 'outputs');
    if (silent) wrap.style.animation = 'none';
    if (files.length > 1) {
      const bar = el('div', 'out-bar', `<span>${files.length} output files</span><button type="button" class="btn ghost sm out-all">${fa('download')}<span>Download all</span></button>`);
      bar.querySelector('.out-all').onclick = (e) => {
        const btn = e.currentTarget;
        files.forEach((f, idx) => setTimeout(() => downloadFile(f), idx * 120));
        flashSaved(btn, 'Saved all', 'Download all');
      };
      wrap.appendChild(bar);
    }
    for (const f of files) wrap.appendChild(renderOutputCard(f));
    this.root.appendChild(wrap);
    if (!silent) field.at(wrap, 'done');
    follow();
  }

  meta({ steps, ms, cost, tokens, est, consult, perf, providers, version }) {
    const parts = [];
    if (steps) parts.push(`${steps} step${steps === 1 ? '' : 's'}`);
    parts.push(fmtMs(ms));
    const all = tokens + (consult?.tokens || 0);
    if (all) parts.push(tokHtml(`${fmtTok(all)} tok`, perf));
    if (cost || consult?.cost) {
      const tip = costTip({ cost, tokens, est }, consult ? { ...consult, est: consult.estimated } : null, providers);
      parts.push(`<span class="has-tip" tabindex="0">${fmtCost(cost + (consult?.cost || 0), est || consult?.estimated)}${tip}</span>`);
    }
    // The build that ran it (runs saved before 1.8.2 don't have one).
    if (version) parts.push(`<span class="meta-ver" title="TuffAgent version that ran this">v${esc(version)}</span>`);
    this.root.appendChild(el('div', 'meta', parts.map((p) => `<span>${p}</span>`).join('')));
    follow();
  }
  notice(text) { this.root.appendChild(el('div', 'notice', esc(text))); follow(); }
  error(text, retry, status) {
    const help = errorHelp(status, text);
    const c = el('div', 'err-card', `<div class="et"><b>${fa('triangle-exclamation')}${esc(help.title)}</b>${help.hint ? `${esc(help.hint)}<br><small class="raw">${esc(text)}</small>` : esc(text)}</div>`);
    const acts = el('div', 'err-acts');
    for (const a of help.actions) {
      const b = a.href ? el('a', 'btn ghost sm', esc(a.label)) : el('button', 'btn ghost sm', esc(a.label));
      if (a.href) Object.assign(b, { href: a.href, target: '_blank', rel: 'noopener' });
      else b.onclick = () => { if (a.keep !== true) c.remove(); a.run(); };
      acts.appendChild(b);
    }
    if (retry && help.retry !== false) {
      const b = el('button', 'btn ghost sm', 'Retry');
      b.onclick = () => { c.remove(); retry(); };
      acts.appendChild(b);
    }
    if (acts.children.length) c.appendChild(acts);
    this.root.appendChild(c);
    follow();
    field.at(c, 'fail');
  }
}

// Plain-language help for the errors people can fix themselves (key, credits, model).
function errorHelp(status, text) {
  const be = BACKENDS[S.backend] || BACKENDS.openrouter;
  if (status === 401 || /\b401\b|invalid api key|no auth/i.test(text)) {
    return { title: 'Key rejected', hint: `${be.name} didn’t accept your key. It may have been revoked or deleted.`, retry: false,
      actions: [{ label: 'Update key', run: () => openProviders() }] };
  }
  if (status === 402 || /\b402\b|insufficient (credits|balance|quota)|more credits|exceeded your current quota/i.test(text)) {
    return { title: 'Out of credits', hint: `Your ${be.name} account needs more credit for this model. Add some, or switch to a free or cheaper model.`,
      actions: [...(be.billUrl ? [{ label: 'Add credits', href: be.billUrl }] : []), { label: 'Change model', keep: true, run: () => openPicker() }] };
  }
  if (status === 404 || /no endpoints found|not a valid model|model.{0,20}not (found|available)/i.test(text)) {
    return { title: 'Model unavailable', hint: 'This model can’t take the request right now (or doesn’t support tools). Pick another one.',
      actions: [{ label: 'Change model', keep: true, run: () => openPicker() }] };
  }
  if (status === 429) return { title: 'Rate limited', hint: 'The provider is busy. Wait a moment and retry, or try another model.', actions: [] };
  if (/Connection to .{1,40} failed/.test(text) && !navigator.onLine) return { title: 'You’re offline', hint: 'Reconnect, then retry.', actions: [] };
  return { title: 'Something went wrong', actions: [] };
}

// Rebuild the transcript from saved messages.
function replay() {
  thread.innerHTML = '';
  const results = new Map(messages.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, m]));
  let turn = null;
  for (const m of messages) {
    if (typed(m)) { userBubble(m._display ?? m.content); turn = null; continue; }
    if (m.role !== 'assistant') continue;
    turn ||= new Turn();
    turn.root.style.animation = 'none';
    const text = (m.content || '').trim();
    if (text) turn.root.append(el('div', 'md', md(text)), copyBtn(text));
    for (const tc of m.tool_calls || []) {
      const r = results.get(tc.id);
      let args = {};
      try { args = JSON.parse(tc.function.arguments || '{}'); } catch {}
      const st = turn.step(tc.function.name, r?._label || stepLabel(tc.function.name, args), { model: r?._model });
      st.el.style.animation = 'none';
      const stepArgs = tc.function.name === 'output_file' && typeof args?.content === 'string' && args.content.length > 600
        ? { ...args, content: args.content.slice(0, 600) + `\n…(${args.content.length} chars)` } : args;
      st.done(r?._ok !== false, { label: r?._label, args: stepArgs, result: r?.content, ms: r?._ms });
    }
    if (m._outputs?.length) turn.outputs(m._outputs, { silent: true });
    if (m._meta) turn.meta(m._meta);
  }
  setEmpty();
  paintTotals();
  follow(true);
}

// ── Prompt + request assembly ──
const activePacks = () => PACKS.filter((p) => chatPacks.has(p.id));
const isSingleTab = () => agent.lockedTabId != null;

function systemPrompt() {
  return buildPrompt({
    single: isSingleTab(), follow: S.mode === 'monitor', firefox: FIREFOX, mac: MAC, vision: modelInfo()?.vision !== false,
    consult: consultSpec(), packs: activePacks(), instructions: S.instructions, confirm: !!S.confirm,
    files: agent.contextFiles.length > 0,
  });
}

// Tool results and screenshots are trimmed in coarse cache-aligned batches so
// earlier messages stay byte-identical between rounds and provider prompt caches
// keep hitting. After a context overflow (squeeze 1–3) cutoffs tighten.
function buildMessages() {
  const isAnthropic = cachesPrompts();
  // A message sent mid-run (steer) doesn't start a new turn: the run's results
  // before it stay in full.
  const lastUser = messages.findLastIndex((m) => typed(m) && !m._steer);
  const toolOrd = new Map(), imgOrd = new Map();
  messages.forEach((m, i) => {
    if (m.role === 'tool') toolOrd.set(i, toolOrd.size);
    if (m._img) imgOrd.set(i, imgOrd.size);
  });
  const { fullFrom, briefFrom, midCap, imgFrom } = trimCutoffs(toolOrd.size, imgOrd.size, squeeze, imgFloor);
  // Old reasoning is most of the context on long runs (and invites the model to
  // re-argue settled steps). Drop plain reasoning text before the same cut-off as
  // tool results so the cache breaks at the same moment; signed or encrypted
  // reasoning (Anthropic, Gemini, OpenAI) is kept because providers need it back.
  const reasonFrom = fullFrom ? [...toolOrd].find(([, n]) => n === fullFrom)[0] : 0;
  const signed = (d) => d.signature || d.data || d.type === 'reasoning.encrypted';
  const out = messages.map((m, i) => {
    const c = {};
    for (const k in m) if (k[0] !== '_') c[k] = m[k];
    // Copy content parts (and drop any stale markers) so cache breakpoints set
    // below never leak into stored history and pile up past Anthropic's limit of 4.
    if (Array.isArray(c.content)) c.content = c.content.map(({ cache_control, ...p }) => p);
    // Echoed reasoning is only needed inside the current tool loop.
    if (c.reasoning_content && (i < lastUser || i < reasonFrom)) delete c.reasoning_content;
    // Plain reasoning_details go at the same cut-off as reasoning_content.
    if (c.reasoning_details && (i < lastUser || i < reasonFrom)) {
      const keep = c.reasoning_details.filter(signed);
      if (keep.length) c.reasoning_details = keep; else delete c.reasoning_details;
    }
    // A context file stays whole for the run that read it (it is what the agent
    // writes by); an earlier turn keeps only a pointer to read it again.
    if (m._ctx && m.role === 'tool') {
      if (i < lastUser) c.content = readStub(m._ctx);
    } else if (m.role === 'tool' && typeof c.content === 'string') {
      const n = toolOrd.get(i);
      const cap = i < lastUser || n < briefFrom ? 300 : n < fullFrom ? midCap : Infinity;
      if (c.content.length > cap) c.content = c.content.slice(0, cap) + '\n…[trimmed]';
    }
    if (m._img && imgOrd.get(i) < imgFrom) c.content = '[earlier screenshot omitted]';
    return c;
  });
  if (isAnthropic) {
    // Breakpoints: the system prompt, the user's turn, and the newest message, so
    // each round reads everything before it from cache.
    const mark = (i) => {
      const c = out[i];
      if (!c || c.role === 'assistant') return;
      if (typeof c.content === 'string') c.content = [{ type: 'text', text: c.content, cache_control: { type: 'ephemeral' } }];
      else if (Array.isArray(c.content) && c.content.length) c.content[c.content.length - 1] = { ...c.content[c.content.length - 1], cache_control: { type: 'ephemeral' } };
    };
    mark(lastUser);
    if (cacheTail && out.length - 1 !== lastUser) mark(out.length - 1);
  }
  const sys = isAnthropic
    ? { role: 'system', content: [{ type: 'text', text: systemPrompt(), cache_control: { type: 'ephemeral' } }] }
    : { role: 'system', content: systemPrompt() };
  return [sys, ...out];
}

// Section headings in snapshot text: h1/h2, or h3 when there are none.
function headingsIn(text) {
  const main = [...text.matchAll(/\] h[12] "([^"]+)"/g)].map((m) => m[1]);
  return main.length ? main : [...text.matchAll(/\] h3 "([^"]+)"/g)].map((m) => m[1]);
}
const FINAL_CHECKS = 2;
// Core tools that read the page as it is (a later edit makes the page stale
// again), and those that put content into it (the final summary is checked
// against a fresh read after them, as it is after a site pack's edits).
const READ_TOOLS = new Set(['read_page', 'get_text', 'find', 'screenshot', 'navigate', 'tab_switch', 'tab_open']);
const EDIT_TOOLS = new Set(['type', 'paste', 'select_option', 'key', 'batch', 'menu', 'dialog', 'run_js', 'drag', 'drag_paths', 'reorder', 'click_points']);
// Screenshots a request carries (they slow its first token).
const countImages = (msgs = []) => msgs.reduce((n, m) => n + (Array.isArray(m.content) ? m.content.filter((p) => p?.type === 'image_url' || p?.type === 'image').length : 0), 0);
function requestBody(effort = S.reasoning) {
  const info = modelInfo();
  const be = mainBackend();
  const body = {
    model: S.model,
    messages: buildMessages(),
    tools: toolsFor(info ? info.vision : true, [...chatPacks], { singleTab: isSingleTab(), consult: consultSpec(), context: agent.contextFiles.map((f) => f.name) }),
    tool_choice: 'auto',
    parallel_tool_calls: true,
    // Room for reasoning plus a long paste or a batch of calls: some providers
    // turn reasoning effort into a share of max_tokens, which left too little
    // at 8k. Not more, since that share is also how long the model may think.
    max_tokens: info?.maxOut ? Math.min(info.maxOut, 16000) : 8192,
    usage: { include: true },
  };
  // Agent turns are short (a few tool calls), so time to first token decides the
  // speed, not tokens per second.
  // Sorting by latency can land on a fast host that charges many times the usual
  // price, so hosts above PRICE_CAP_FACTOR x the model's median host price are skipped.
  if (be.id === OPENROUTER) {
    const provider = {};
    if (S.fast) provider.sort = 'latency';
    const cap = S.capPrice && capActive ? capCache.get(S.model) : null;
    if (cap) provider.max_price = cap;
    if (Object.keys(provider).length) body.provider = provider;
  }
  // Providers that can't take an effort setting get none. The rest get the
  // level asked for, fitted to what the model supports (OpenRouter lists it).
  if (canReason(be, S.model, info)) {
    const e = fitEffort(S.reasoning !== 'auto' ? S.reasoning : effort, info || {});
    if (e) body.reasoning = { effort: e === 'off' ? 'none' : e };
  }
  return body;
}

async function contextLine() {
  const t = await currentTabInfo();
  if (!t) return '';
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (isSingleTab()) {
    return `\n\n<context>Time: ${time}. Locked tab [${t.id}]: ${t.title || ''} — ${t.url || ''}\nSingle-tab mode: you can only see and control this tab${t.active ? '' : ' (currently in the background while the user works in another tab)'}.</context>`;
  }
  const count = (await chrome.tabs.query({ windowId: agent.windowId })).length;
  return `\n\n<context>Time: ${time}. Current tab [${t.id}]: ${t.title || ''} — ${t.url || ''}\n${count} tab${count === 1 ? '' : 's'} open in this window.</context>`;
}

// Firefox lets people switch off (or never grant) "all websites" access, which
// leaves the agent unable to read or click anything. Ask while we still hold the
// click or keypress that sent the message: Firefox only shows the prompt then.
// Firefox's clipboard fallback for paste (tools.js) is asked for once, alongside.
const ALL_SITES = ['<all_urls>'];
const CLIPBOARD = ['clipboardRead', 'clipboardWrite'];
let hostOk = true;
let clipOk = true;
function checkHost() {
  chrome.permissions.contains({ origins: ALL_SITES }).then((ok) => { hostOk = ok; }, () => {});
  chrome.permissions.contains({ permissions: CLIPBOARD }).then((ok) => { clipOk = ok; }, () => {});
}
if (FIREFOX) {
  chrome.permissions.onAdded.addListener(checkHost);
  chrome.permissions.onRemoved.addListener(checkHost);
  checkHost();
}
function askHostAccess() {
  if (!FIREFOX) return;
  const want = {};
  if (!hostOk) want.origins = ALL_SITES;
  if (!clipOk && !S.clipAsked) want.permissions = CLIPBOARD;
  if (!want.origins && !want.permissions) return;
  chrome.permissions.request(want).then(checkHost, () => {});
  if (want.permissions) { S.clipAsked = true; save(); }
}

// ── Agent loop ──
// Set from the moment a send is accepted until run() takes over, so a second
// Enter during the awaits below can't start an overlapping run.
let starting = false;
async function send(text) {
  text = text.trim();
  if (!text || running || starting) return;
  if (!isConnected(S.backend) || !S.model) {
    input.value = text; autosize(); updateSend();
    if (!isConnected(S.backend)) { toast(`Connect ${BACKENDS[S.backend].name} first`); openProviders(); } else openPicker('main');
    return;
  }
  // Firefox only grants permission prompts from inside the user's input handler: before any await.
  askHostAccess();
  starting = true;
  try { await prepareSend(text); }
  finally { starting = false; }
}
async function prepareSend(text) {
  // The last run's cleanup (debugger detach, overlay) lands before this one attaches.
  await runEnded;
  if (S.mode === 'tab' && agent.lockedTabId == null) await setMode('tab', { silent: true });
  agent.shown = null;
  remember(text);
  userBubble(text);
  follow(true);
  field.at(sendBtn, 'send');
  runMemory = { given: new Set(), used: 0 };
  const url = (await currentTabInfo())?.url;
  const mem = memoryNow(url);
  if (mem) {
    log('memory', { host: hostOfUrl(url), ids: mem.ids, chars: mem.used });
    thread.appendChild(el('div', 'notice', esc(`Memory: ${mem.ids.length} note${mem.ids.length === 1 ? '' : 's'} for ${hostOfUrl(url)}`)));
  }
  const files = activeFiles(contextFiles, chatFiles);
  if (files.length) log('files', { names: files.map((f) => f.name), chars: files.reduce((n, f) => n + f.content.length, 0) });
  messages.push({ role: 'user', content: text + rulesBlock(chatRules) + filesBlock(files) + (mem?.text || '') + (await contextLine()), _display: text, ...(mem ? { _memory: mem.ids.length } : {}) });
  saveThread();
  run();
}

async function run() {
  let ended;
  runEnded = new Promise((r) => (ended = r));
  running = true;
  document.body.classList.add('running');
  activity.set('wait', waitingOn());
  updateSend();
  paintMode();
  let turn = new Turn();
  ctrl = new AbortController();
  const signal = ctrl.signal;
  bindRun(signal);
  agent.trusted = S.trusted && CAN_DEBUG;
  agent.overlay = S.overlay;
  agent.vision = modelInfo()?.vision !== false;
  // Ask before irreversible actions: the click waits here for Approve or Deny.
  agent.approve = S.confirm ? async (req) => {
    watch.hold();
    activity.set('wait', 'Waiting for your approval');
    const ok = await askApproval(turn, req, signal);
    log('approval', { action: req.action, site: req.site, ok });
    activity.set('act', ok ? 'Approved' : 'Denied');
    return ok;
  } : null;
  const t0 = performance.now(), logStart = chatLog.length;
  liveTotals(true);
  let steps = 0, cost = 0, tokens = 0, estimated = false, lastAssistant = null, hitLimit = true, stopped = false;
  let turnOutputs = [];
  const runUsage = { input: 0, cached: 0, output: 0, reasoning: 0 };
  let perf;
  const providers = {};
  const be = mainBackend();
  const price = priceOf(S.backend, S.model);
  // Recoveries left this run: retried model calls, and nudges back to work
  // (cut-off replies, quitting with checklist items open).
  let recoveries = 12, nudges = 3, nudgedFor = '';
  // First-token waits of this run's replies ({ ms, cls }), for spotting one stuck
  // in a queue; slow-start resends and the time they cost. Once a resend turns
  // out no faster than the wait it cut, the run stops resending.
  const ttfts = [];
  const slowStats = { resends: 0, lostMs: 0, off: false };
  // Recent calls, to notice the model repeating one that keeps giving the same result.
  const recent = [];
  // Broader stall signals (slow tools, actions that change nothing, a few
  // calls on repeat, a long stretch failing on one page): model-only advice,
  // never a stop or popup banner.
  const watch = new StallWatch({ consult: !!consultInfo() });
  // Small steps repeated toward one goal (arrow-key nudges, drags that move
  // nothing, probing the page with run_js), counted since the checklist last
  // changed. Past a limit the model is told to change approach.
  const grind = { keys: 0, drags: 0, js: 0, next: {} };
  const GRIND = {
    keys: [20, 'key presses', 'Tapping keys to nudge or step through things is the slow path: type the value into the app\'s number field, or use a menu command.'],
    drags: [5, 'drags that moved nothing', 'Dragging is not working here: use the app\'s size and position fields, or a site tool.'],
    js: [10, 'run_js calls', 'Probing the page with run_js is not converging: use read_page, find, screenshot, a site tool, or act on what you already know.'],
  };
  // Edits and reads, for the check before the final answer: a site pack's own
  // tools, and the core tools that put content into the page. A plain click is
  // left out: its result already reports what it changed. It runs again if the
  // model edits after it (at most FINAL_CHECKS times a run, so it can't loop).
  let seq = 0, lastEdit = 0, lastRead = 0, finalChecks = 0;
  const task = messages.findLast((m) => typed(m) && !m._steer)?._display || '';
  // The checklist is rebuilt from the whole chat, so items an earlier, stopped
  // run left open are still there. They only drive nudges and reminders when
  // this message continues that work, or this run uses the checklist itself.
  let checklistLive = isContinuation(task);
  const openItems = () => (checklistLive ? openChecklist() : []);
  squeeze = 0;
  capActive = true;
  await loadCap();
  imgFloor = 0;
  // Earlier results are cut short once a new message starts a run, so no
  // snapshot from before can be a base for a delta.
  resetSnapshots();
  // A site's tools stay for the run that needed them (the tool list is part of
  // the cached prefix, so it doesn't change mid-run), not for the rest of the
  // chat: a chat that once opened a document would otherwise send those tools
  // on every later request, on any site. A run that returns to the site gets
  // them back within a round (packsForUrl, at the top of each round).
  chatPacks = new Set(packsForUrl((await currentTabInfo())?.url).map((p) => p.id));
  let initial = { visual: false, text: '' };
  try {
    initial = await Promise.race([
      initialView({ tabId: agent.tabId, vision: modelInfo()?.vision !== false }),
      new Promise((_, j) => signal.addEventListener('abort', () => j(new DOMException('Stopped', 'AbortError')), { once: true })),
    ]);
  } catch (e) { initial = { visual: false, text: signal.aborted ? '' : `Initial page context unavailable: ${e.message}` }; }
  const typedMessage = messages.findLast(typed);
  if (initial.visual && initial.image) messages.push(initialTurnMessages(task, '', initial)[1]);
  else if (typedMessage && initial.text) typedMessage.content += `\n\n${initial.text}`;
  let lastModelImage = initial.image || null;
  let lastModelImageText = initial.imageText || '';
  // The expert for this run: its own key, model, price and running totals.
  const ci = consultInfo();
  const consultCfg = ci && {
    name: ci.name, model: ci.model, backend: ci.be, vision: ci.vision, maxCalls: ci.max, complete,
    canReason: !!canReason(ci.be, ci.model, ci.info), maxOut: ci.info?.maxOut || 0,
    effort: S.consult.effort && S.consult.effort !== 'auto' && canReason(ci.be, ci.model, ci.info) ? S.consult.effort : null,
    price: priceOf(S.consult.backend, ci.model),
    lastImage: () => (lastModelImage ? { url: lastModelImage, caption: lastModelImageText } : null),
    stats: { calls: 0, cost: 0, tokens: 0, ms: 0 },
  };
  agent.consult = consultCfg;
  // The files read_context offers this run. Fixed for the run so the tool list
  // (and the prompt cache) doesn't change if a file is attached mid-run.
  agent.contextFiles = activeFiles(contextFiles, chatFiles).map(({ id, name, content }) => ({ id, name, content }));
  agent.contextRead = new Set();
  runSpec = ci && { name: ci.name, vision: ci.vision, max: ci.max };
  // Auto: from the prompt, but not back down to minimal right after a run that
  // was stopped or left unfinished while reasoning hard.
  const prevRun = chatLog.slice(0, logStart).findLast((e) => e.type === 'end');
  let effort = reasoningEffort(task, S.reasoning, { visual: initial.visual });
  if (S.reasoning === 'auto' && prevRun) effort = effortAfter({ unfinished: prevRun.stopped || prevRun.hitLimit || prevRun.error, stopped: prevRun.stopped, effort: prevRun.effort }, effort, task);
  const baseEffort = effort;
  let errored = false;
  // Seeded from the initial view, so the first task's heading change is seen.
  let lastHeading = headingsIn(initial.text || '').at(-1) || '', perceptionProbes = 0;
  if (initial.text) log('tool', { name: 'initial_view', auto: true, ok: true, visual: initial.visual, ...initial.metrics,
    result: initial.visual && initial.image ? `Initial visual context, view_id ${initial.view_id}` : initial.text.slice(0, 4000) });
  const limit = S.unlimited ? Infinity : S.maxSteps;
  log('run', {
    prompt: messages.findLast(typed)?._display, model: S.model, backend: S.backend, version: VERSION,
    consult: consultCfg ? { backend: S.consult.backend, model: ci.model, effort: consultCfg.effort, maxCalls: ci.max } : null,
    settings: { reasoning: S.reasoning, resolvedReasoning: effort, fast: S.fast, capPrice: S.capPrice, trusted: S.trusted, overlay: S.overlay, mode: S.mode, maxSteps: S.unlimited ? 'unlimited' : S.maxSteps },
  });
  const nudge = (text) => { messages.push({ role: 'user', content: text, _hidden: true }); nudges--; };
  // Abortable pause between retries (also wakes immediately on "Send now").
  const pause = (ms) => new Promise((r) => {
    const done = () => { clearTimeout(t); signal.removeEventListener('abort', done); if (steerWake === done) steerWake = null; r(); };
    const t = setTimeout(done, ms);
    steerWake = done;
    signal.addEventListener('abort', done, { once: true });
  });

  try {
    for (let i = 0; i < limit; i++) {
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
      // Something the user typed while the agent worked: it goes in now, as
      // their own message, so the next step already follows it.
      if (steerQueue.length) {
        const count = steerQueue.length;
        const said = takeQueue();
        steerUrgent = false;
        paintQueue();
        messages.push({ role: 'user', _display: said, _steer: true,
          content: said + rulesBlock(chatRules) + '\n\n<context>Sent while you were working. Adjust to it from your next action; where it conflicts with the earlier request, it wins.</context>' });
        log('steer', { round: i, chars: said.length, messages: count });
        if (turnOutputs.length) {
          turn.outputs(turnOutputs);
          if (lastAssistant) lastAssistant._outputs = turnOutputs;
          turnOutputs = [];
        }
        userBubble(said);
        turn = new Turn();
        follow(true);
        saveThread();
      }
      turn.waiting(i === 0 ? 'Thinking' : 'Working');
      // Offer a site's tools once its page is open (and keep them for the rest of the chat).
      for (const p of packsForUrl((await currentTabInfo())?.url)) chatPacks.add(p.id);
      let view = turn.response();
      // Each tool call starts as soon as its arguments finish streaming, so the
      // browser works while the model is still writing the next call. Calls run
      // in order, except that a run of independent ones (opening tabs, lookups)
      // starts together.
      const calls = [], results = [], images = [];
      // The calls in one response are a plan; once one fails, the rest act on a
      // page that isn't what the model expected (typing into the wrong place).
      let chain = Promise.resolve(), group = null, started = 0, failed = null, cutOff = false, acting = 0;
      const parses = (tc) => { try { JSON.parse(tc.function.arguments?.trim() || '{}'); return true; } catch { return false; } };
      const pump = (final) => {
        while (started < calls.length && calls[started] && (final || parses(calls[started]))) {
          const k = started++;
          if (PARALLEL.has(normalize(calls[k].function.name, {})[0])) {
            group ||= { before: chain, all: [] };
            group.all.push(group.before.then(() => runTool(k, calls[k])));
            chain = Promise.all(group.all);
          } else {
            group = null;
            chain = chain.then(() => runTool(k, calls[k]));
          }
        }
      };
      const runTool = async (k, tc) => {
        const name = tc.function.name;
        const sv = view.stepAt(k, name);
        if (signal.aborted) {
          results[k] = { role: 'tool', tool_call_id: tc.id, content: 'Cancelled: the user stopped the agent.', _label: 'Cancelled', _ok: false };
          sv.done(false, { label: 'Cancelled' });
          return;
        }
        if (failed) {
          results[k] = { role: 'tool', tool_call_id: tc.id, content: `Skipped: ${failed}, so this call did not run.`, _label: 'Skipped', _ok: false };
          sv.done(false, { label: 'Skipped' });
          return;
        }
        if (steerUrgent && steerQueue.length) {
          results[k] = { role: 'tool', tool_call_id: tc.id, content: 'Skipped: the user sent a steering message, so remaining queued calls were skipped.', _label: 'Skipped (steered)', _ok: false };
          sv.done(false, { label: 'Skipped (steered)' });
          return;
        }
        const args = parseArgs(tc.function.arguments);
        sv.label(stepLabel(name, args || {}), args);
        watch.start(name, args);
        acting++;
        activity.set('act', stepLabel(name, args || {}), icon(name, args || {}));
        agent.label = pageLabel(name, args || {});
        const s0 = performance.now();
        let content, label, ok = true, image, imageText, metrics, preview, ctxName, outputFile;
        try {
          if (!args) {
            throw new Error(`Invalid JSON arguments: ${tc.function.arguments?.slice(0, 200)}` +
              (cutOff ? ' — your response hit the output token limit mid-call. Send long content in smaller pieces.' : ''));
          }
          const r = await exec(name, args, { onProgress: (p) => sv.stream?.(p), view: viewSlot(k) });
          content = r.text; label = r.label; image = r.image; imageText = r.imageText; metrics = r.metrics; preview = r.preview; ctxName = r.context; outputFile = r.outputFile;
        } catch (e) {
          // A confirm or prompt the action opened: not a failure, but the page is
          // frozen until it is answered, so the rest of the plan waits too.
          const dialog = e.code === 'DIALOG_OPEN' && !signal.aborted;
          ok = dialog;
          failed = dialog ? 'a page dialog opened earlier in this response' : `${name} failed earlier in this response`;
          content = signal.aborted ? 'Cancelled: the user stopped the agent.' : dialog ? e.message : `Error: ${e.message}`;
          label = signal.aborted ? 'Cancelled' : dialog ? `${stepLabel(name, args || {})} — page opened a ${e.dialog?.type === 'beforeunload' ? 'leave-page' : e.dialog?.type || ''} dialog` : `${stepLabel(name, args || {})} — failed`;
          image = e.image; imageText = e.imageText; metrics = e.metrics; preview = e.preview;
        }
        const ms = performance.now() - s0;
        // The expert's bill, kept apart from the main model's, shows up as soon as it lands.
        if (name === 'consult' && consultCfg && live) { live.consult = { ...consultCfg.stats }; paintTotals(); }
        if (ok && outputFile) turnOutputs = mergeOutputs(turnOutputs, outputFile);
        // The step shows the clean capture; the model gets the one with coordinate aids.
        const stepArgs = name === 'output_file' && typeof args?.content === 'string' && args.content.length > 600
          ? { ...args, content: args.content.slice(0, 600) + `\n…(${args.content.length} chars)` } : args;
        sv.done(ok, { label, args: stepArgs, result: content, ms, image: preview || image });
        if (!--acting) activity.set('wait', waitingOn());
        // Same call, same result, again: the model is stuck in a loop. Say so (to the
        // model only) so it changes approach instead of burning rounds.
        const sig = name + ' ' + JSON.stringify(args);
        const same = recent.filter((r) => r.sig === sig && r.content === content).length;
        recent.push({ sig, content });
        if (recent.length > 12) recent.shift();
        let said = content;
        if (((!ok && same >= 1) || same >= 2) && name !== 'wait' && name !== 'checklist') {
          said += !ok
            ? `\n\nNote: ${name} failed ${same + 1} times with these exact arguments. Fix the missing/invalid parameter or switch approach instead of repeating the same call.`
            : `\n\nNote: this is call number ${same + 1} of ${name} with these exact arguments and the same result. Repeating it won't help: take a different approach (another element, find, scroll, keyboard, run_js, or another route to the goal).`;
        }
        if (name === 'checklist' && ok) checklistLive = true;
        if (name === 'checklist' && ok && (args?.set || args?.done?.length || args?.failed?.length)) Object.assign(grind, { keys: 0, drags: 0, js: 0, next: {} });
        if (name === 'key' && args?.keys) grind.keys += globalThis.TuffKeys.parse(String(args.keys)).reduce((n, k) => n + (k.text ? 0 : k.n), 0);
        if (name === 'drag' && /nothing moved|did not move/.test(content)) grind.drags++;
        if (name === 'run_js') grind.js++;
        if (['run_js', 'screenshot', 'surface_inspect'].includes(name)) perceptionProbes++;
        else if (name === 'drag' && !ok) perceptionProbes += 2;
        for (const [k, [max, what, tip]] of Object.entries(GRIND)) {
          if (grind[k] <= Math.max(max, grind.next[k] || 0)) continue;
          said += `\n\nNote: ${grind[k]} ${what} since the checklist last changed. ${tip} Stop and take a different approach.`;
          grind.next[k] = grind[k] + max;
        }
        seq++;
        const pack = packOf(name);
        // A result that ends with a fresh read of the page (the context after a
        // major update, a fresh view) already showed the model what is there.
        const read = ok && (READ_TOOLS.has(name) || /Page context after major update|Fresh view:/.test(content));
        if (pack?.finalCheck === name || read) lastRead = seq;
        else if (ok && (pack || EDIT_TOOLS.has(name))) lastEdit = seq;
        const tab = agent.tabId != null ? await chrome.tabs.get(agent.tabId).catch(() => null) : null;
        const stall = watch.finish({ name, args, ok, text: content, page: tab?.url, heading: lastHeading });
        const advice = watch.advice();
        if (advice) { said += advice; log('stall', { kind: stall?.kind || 'slow', round: steps }); }
        const logArgs = name === 'output_file' && typeof args?.content === 'string' && args.content.length > 1000
          ? { ...args, content: `[${args.content.length} chars]` } : (args ?? tc.function.arguments);
        log('tool', {
          name, args: logArgs, ok, ms: Math.round(ms), label, url: tab?.url, ...metrics,
          ...(outputFile ? { output: { name: outputFile.name, kind: outputFile.kind, mime: outputFile.mime, bytes: outputFile.bytes, ...(outputFile.width ? { width: outputFile.width, height: outputFile.height } : {}) } } : {}),
          // A context file is the user's own writing: the log notes it, not its text.
          result: ctxName ? `[context file "${ctxName}", ${content.length} chars]` : content.length > 4000 ? content.slice(0, 4000) + `…[${content.length} chars]` : content,
        });
        if (image) images.push({ url: image, text: imageText || `${name} returned a viewport image.`, view_id: metrics?.view_id });
        results[k] = { role: 'tool', tool_call_id: tc.id, content: said, _label: label, _ok: ok, _ms: Math.round(ms), ...(ctxName ? { _ctx: ctxName } : {}), ...(metrics?.consult_model ? { _model: metrics.consult_model } : {}) };
        steps++;
      };

      // Where this round's k-th result will sit among the run's tool results, and
      // the oldest result a snapshot delta in it may lean on (visual.js deltaFloor).
      function viewSlot(k) {
        const lastUser = messages.findLastIndex((m) => typed(m) && !m._steer);
        let done = 0, before = 0;
        messages.forEach((m, j) => { if (m.role === 'tool') { done++; if (j < lastUser) before++; } });
        const ordinal = done + k;
        return { ordinal, floor: deltaFloor(ordinal, squeeze, before) };
      }

      // The round's tool screenshots as one user turn (exact repeats left out).
      const imageTurn = () => {
        const admitted = admitImages(images, lastModelImage);
        lastModelImage = admitted.previous;
        if (admitted.admitted.length) lastModelImageText = admitted.admitted.at(-1).text || '';
        const content = [];
        for (const item of admitted.admitted) content.push({ type: 'text', text: item.text }, { type: 'image_url', image_url: { url: item.url } });
        for (const note of admitted.notes) content.push({ type: 'text', text: note });
        return admitted.admitted.length ? { role: 'user', _img: true, content } : { role: 'user', _hidden: true, content: content.map((c) => c.text).join('\n\n') };
      };
      // A reply cut short after some of its actions ran: keep those calls, their
      // results and any screenshots they returned, as a finished reply would.
      const commitPartial = async (err) => {
        await chain;
        const partial = err?.partial || { role: 'assistant', content: '' };
        partial.tool_calls = calls.slice(0, started);
        view.finish(partial);
        lastAssistant = partial;
        messages.push(partial, ...results.slice(0, started));
        if (images.length) messages.push(imageTurn());
      };

      // One model call, retried on rate limits, provider errors, dropped or stalled
      // streams, empty replies and context overflow (with a tighter history).
      let res, resumed = false;
      // A reply that is far slower than usual to start is resent (twice at most,
      // waiting twice as long each time; the last try has no limit).
      let slowResends = 0, lastSlowLimit = 0, lastImages = 0;
      for (let attempt = 0; ; attempt++) {
        let err = null;
        const call = steerCall = new AbortController();
        const body = requestBody(effort);
        const reqClass = { images: countImages(body.messages), effort };
        lastImages = reqClass.images;
        const firstTokenMs = slowResends < 2 && !slowStats.off ? firstTokenLimit(ttfts, reqClass) * 2 ** slowResends : 0;
        try {
          res = await complete({
            backend: be, body, firstTokenMs, signal: AbortSignal.any ? AbortSignal.any([signal, call.signal]) : signal,
            onText: (s) => view.text(s), onReasoning: (r) => view.reasoning(r), onToolStart: (idx, name) => view.toolStart(idx, name),
            onToolReady: (idx, tc) => { calls[idx] = tc; pump(false); },
          });
          const u = res.usage;
          if (u) {
            const c = usageCost(u, price, { anthropic: be.kind === 'anthropic' });
            cost += c.cost; tokens += u.total_tokens || 0; if (c.estimated) estimated = true;
            runUsage.input += u.prompt_tokens || 0; runUsage.cached += u.cached_tokens || 0; runUsage.output += u.completion_tokens || 0;
            runUsage.reasoning += +(u.completion_tokens_details?.reasoning_tokens ?? u.reasoning_tokens ?? 0) || 0;
            perf = mergePerf(perf, { ...res.speed, ttft: res.ttft });
            if (res.ttft > 0) ttfts.push({ ms: res.ttft, cls: requestClass(reqClass) });
            // The resend took as long to start as the wait it cut: resending doesn't help here.
            if (slowResends && res.ttft >= lastSlowLimit) slowStats.off = true;
            // Only OpenRouter routes between providers, each with its own price.
            if (be.id === OPENROUTER) addProvider(providers, res.provider, c.cost, u.total_tokens);
            live.cost = cost; live.tokens = tokens; live.perf = perf; live.providers = providers; paintTotals();
          }
          const m = res.msg;
          if (m.content?.trim() || m.tool_calls?.length || signal.aborted) break;
          err = Object.assign(new Error('The model sent an empty reply'), { retriable: true });
        } catch (e) {
          err = e;
          // A reply thrown away (call markup as text) still cost its tokens.
          if (e?.usage) {
            const c = usageCost(e.usage, price, { anthropic: be.kind === 'anthropic' });
            cost += c.cost; tokens += e.usage.total_tokens || 0; if (c.estimated) estimated = true;
            runUsage.input += e.usage.prompt_tokens || 0; runUsage.cached += e.usage.cached_tokens || 0; runUsage.output += e.usage.completion_tokens || 0;
            live.cost = cost; live.tokens = tokens; paintTotals();
          }
        }
        finally { if (steerCall === call) steerCall = null; }
        if ((call.signal.aborted || steerUrgent) && !signal.aborted && steerQueue.length) {
          // "Send now": drop this reply and start the next round with the
          // user's message. Actions that already started finish and are kept.
          if (started) await commitPartial(err);
          else view.discard();
          log('steer', { round: i, interrupted: true, kept: started });
          resumed = true;
          break;
        }
        if (started) {
          // Some actions already ran: keep history consistent with what happened
          // (screenshots included), then let the model pick up from those results.
          await commitPartial(err);
          if (!err.retriable || recoveries-- <= 0) throw err;
          log('retry', { round: i, message: err.message, resumed: true });
          resumed = true;
          break;
        }
        if (signal.aborted) throw err;
        const anthropicCache = cacheTail && /^400\b/.test(err.message) && /cache/i.test(err.message) && cachesPrompts();
        // No host is within the price cap: run on without it rather than fail.
        // Also after two failed tries, in case the cap is what keeps the call from working.
        const noCapHost = capActive && be.id === OPENROUTER && S.capPrice && !!requestBody().provider?.max_price && (/no endpoints|max.?price/i.test(err.message) || attempt >= 1);
        if (noCapHost) { capActive = false; toast('No cheap provider available, price cap off for this run'); }
        if (anthropicCache) cacheTail = false;
        else if (noCapHost) { /* resend below */ }
        else if (err.overflow && squeeze < MAX_SQUEEZE) { squeeze++; resetSnapshots(); }
        // A slow start is the provider queueing, not failing: resend right away
        // without spending the run's recoveries.
        else if (err.slowStart) { slowResends++; slowStats.resends++; slowStats.lostMs += firstTokenMs; lastSlowLimit = firstTokenMs; }
        else if (!err.retriable || attempt - slowResends >= RETRIES || recoveries-- <= 0) throw err;
        const tries = attempt - slowResends;
        const wait = anthropicCache || noCapHost || err.overflow || err.slowStart || err.leaked ? 0
          : err.retryAfter ? Math.min(err.retryAfter * 1000, 30000) : Math.min(1000 * 2 ** tries, 16000) * (0.75 + Math.random() / 2);
        log('retry', { round: i, attempt: attempt + 1, message: err.message, overflow: !!err.overflow, slow: !!err.slowStart, squeeze, wait: Math.round(wait) });
        view.discard();
        calls.length = 0;
        turn.waiting(err.overflow ? 'Trimming context' : err.slowStart ? 'Slow to start, resending' : `Retrying (${tries + 1}/${RETRIES})`);
        if (wait) await pause(wait);
        if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
        if (steerUrgent && steerQueue.length) { resumed = true; break; }
        view = turn.response();
      }
      if (resumed) continue;
      const { msg, usage, finish, ttft, ms: llmMs, provider, genId, model: resolvedModel } = res;
      cutOff = finish === 'length';
      log('llm', {
        round: i, backend: S.backend, requested_model: S.model, model: resolvedModel || null, reasoning: effort, provider, id: genId, finish, ms: Math.round(llmMs), ttft: Math.round(ttft), usage, squeeze,
        images: lastImages, slow_resends: slowResends || undefined,
        text: msg.content || '', toolCalls: (msg.tool_calls || []).map((tc) => tc.function.name),
      });
      view.finish(msg);
      lastAssistant = msg;
      (msg.tool_calls || []).forEach((tc, k) => { calls[k] = tc; });
      calls.length = msg.tool_calls?.length || 0;
      pump(true);
      await chain;
      const resultText = results.filter(Boolean).map((r) => r.content).join('\n');
      const mainHeadings = [...resultText.matchAll(/\] h[12] "([^"]+)"/g)].map((m) => m[1]);
      const headings = headingsIn(resultText);
      const heading = headings.at(-1) || lastHeading;
      if (heading && lastHeading && heading !== lastHeading) perceptionProbes = 0;
      const hasSurface = images.length > 0 || /\] (?:canvas|svg)\b/i.test(resultText);
      // Moving to a new non-visual section makes earlier screenshots dead weight:
      // drop them so later DOM rounds don't pay vision-encoding latency on every call.
      // Only a new h1/h2 counts: an h3 (a toast, a card title) is not a new task.
      if (mainHeadings.length && heading && lastHeading && heading !== lastHeading && !hasSurface) {
        imgFloor = Math.max(imgFloor, messages.filter((m) => m._img).length);
      }
      const nextEffort = escalateReasoning(effort, S.reasoning, { heading, prevHeading: lastHeading, visual: hasSurface, probes: perceptionProbes, base: baseEffort });
      if (nextEffort !== effort) {
        log('reasoning', { from: effort, to: nextEffort, heading, probes: perceptionProbes });
        effort = nextEffort;
      }
      lastHeading = heading;
      // The run moved to a site with notes it hasn't been given yet: add them to
      // the newest result, where the model reads next.
      if (results.length) {
        const url = (await currentTabInfo())?.url;
        const mem = memoryNow(url);
        if (mem) {
          results[results.length - 1].content += mem.text;
          log('memory', { host: hostOfUrl(url), ids: mem.ids, chars: mem.used, round: i });
          turn.notice(`Memory: ${mem.ids.length} note${mem.ids.length === 1 ? '' : 's'} for ${hostOfUrl(url)}`);
        }
      }
      // Every 20 rounds, the request again, at the end of the newest message (the
      // cached prefix stays put): long runs drift away from what was asked.
      if (i && i % 20 === 0 && results.length) {
        const open = openItems();
        results[results.length - 1].content += `\n\nReminder of the task: "${task.length > 800 ? task.slice(0, 799) + '…' : task}"` +
          (open.length ? `\nOpen checklist items: ${open.map((x) => `${x.id}: ${x.text}`).join('; ')}` : '');
      }
      messages.push(msg, ...results);
      if (!msg.tool_calls?.length) {
        if (signal.aborted) { hitLimit = false; stopped = true; turn.notice('Stopped.'); break; }
        if (steerQueue.length) continue;
        // A reply cut off by the output limit isn't an answer.
        if (cutOff && nudges > 0) {
          nudge('Your last reply was cut off by the output token limit. Continue from where it stopped, in shorter pieces.');
          continue;
        }
        // Quitting with requirements still open is the usual way long tasks fail.
        // Once per set of open items: a second stop on the same ones is deliberate.
        const open = openItems();
        const openIds = open.map((x) => x.id).join(',');
        if (open.length && nudges > 0 && openIds !== nudgedFor) {
          nudgedFor = openIds;
          nudge(`The checklist still has ${open.length} open item${open.length === 1 ? '' : 's'}: ${open.map((x) => x.id).join(', ')}. ` +
            'Keep working on them. If one truly cannot be done, mark it failed with a note saying why. If you need the user to decide or provide something, say so and stop.');
          continue;
        }
        // Edits since the last read: read the page once more before accepting the
        // answer, so the summary is checked against what is there. A site with a
        // pack is read with its own tool; any other page with a viewport snapshot.
        const url = lastEdit > lastRead && finalChecks < FINAL_CHECKS ? (await currentTabInfo())?.url || '' : '';
        const site = url && activePacks().find((p) => p.match(url));
        const checkTool = site ? site.finalCheck : 'read_page';
        if (url && checkTool && !signal.aborted) {
          finalChecks++;
          lastRead = ++seq;
          const sv = turn.step(checkTool, 'Final check');
          const s0 = performance.now();
          let out, ok = true;
          try { out = (await exec(checkTool, site ? {} : { viewport_only: true, max_chars: 3000 })).text; } catch (e) { ok = false; out = `Error: ${e.message}`; }
          sv.done(ok, { label: ok ? 'Final check' : 'Final check — failed', result: out, ms: performance.now() - s0 });
          log('tool', { name: checkTool, auto: true, ok, ms: Math.round(performance.now() - s0), result: out.length > 4000 ? out.slice(0, 4000) + '…' : out });
          messages.push({
            role: 'user', _hidden: true,
            content: `Automatic final check (${checkTool}${site ? '' : ', what is on screen now'}):\n${out}\n\nCompare every requirement with this. If something is off, fix it. Otherwise give the final summary, with every number taken from this read or another tool result.`,
          });
          continue;
        }
        hitLimit = false;
        break;
      }
      if (images.length) messages.push(imageTurn());
      refreshTab();
      if (signal.aborted) { hitLimit = false; stopped = true; turn.notice('Stopped.'); break; }
    }
    if (hitLimit) turn.notice(`Paused after ${S.maxSteps} rounds. Say “continue” to keep going, or turn off the step limit in settings.`);
  } catch (e) {
    turn.clearWait();
    hitLimit = false;
    if (e.name === 'AbortError' || signal.aborted) { stopped = true; turn.notice('Stopped.'); }
    else { errored = true; log('error', { message: e.message, status: e.status, stack: e.stack }); turn.error(e.message, retryRun, e.status); }
  } finally {
    const consult = consultCfg && consultCfg.stats.calls ? { ...consultCfg.stats, ms: Math.round(consultCfg.stats.ms), estimated: !!consultCfg.stats.estimated || undefined } : null;
    log('end', { version: VERSION, steps, ms: Math.round(performance.now() - t0), cost, tokens, estimated: estimated || undefined, perf, providers: Object.keys(providers).length ? providers : undefined, consult, stopped, hitLimit, error: errored || undefined, effort,
      slow_resends: slowStats.resends || undefined, slow_lost_ms: slowStats.lostMs ? Math.round(slowStats.lostMs) : undefined, tasks: summarizeRun(chatLog.slice(logStart)) });
    agent.consult = null;
    agent.contextFiles = [];
    agent.approve = null;
    runSpec = null;
    liveTotals(false);
    steerUrgent = false;
    steerWake = null;
    running = false;
    ctrl = null;
    document.body.classList.remove('running');
    activity.stop();
    updateSend();
    const meta = { version: VERSION, steps, ms: performance.now() - t0, cost, tokens, est: estimated || undefined, consult: consult || undefined, perf, providers: Object.keys(providers).length ? providers : undefined };
    if (turnOutputs.length) {
      turn.outputs(turnOutputs);
      if (lastAssistant) lastAssistant._outputs = turnOutputs;
      turnOutputs = [];
    }
    turn.meta(meta);
    recordStats({ ...meta, usage: runUsage });
    field.at($('#composer'), stopped ? 'ok' : 'done');
    if (lastAssistant) lastAssistant._meta = meta;
    await saveThread();
    await Promise.all([overlayOff(), detachAll()]).catch(() => {});
    if (S.mode === 'tab') {
      const alive = agent.lockedTabId != null ? await chrome.tabs.get(agent.lockedTabId).catch(() => null) : null;
      if (!alive) {
        const [active] = await chrome.tabs.query({ active: true, windowId: agent.windowId ?? undefined }).catch(() => []);
        await setLockedTab(active?.id ?? null);
      }
    } else if (activeTabId != null) {
      agent.tabId = activeTabId;
    }
    paintMode();
    refreshTab();
    ended();
    // Typed while it worked but never delivered: send it as the next request,
    // or, after a stop, hand it back to the composer.
    if (steerQueue.length) {
      const left = takeQueue();
      if (stopped) { input.value = input.value.trim() ? `${left}\n${input.value}` : left; autosize(); updateSend(); }
      else send(left);
    }
  }
}

// Retry after an error, once the failed run has finished cleaning up.
async function retryRun() {
  if (running || starting) return;
  starting = true;
  try { await runEnded; } finally { starting = false; }
  if (!running) run();
}
// Closing the panel mid-run: stop, and don't leave the debugger attached or
// the overlay up (detaching also lets go of a held mouse button).
addEventListener('pagehide', () => { stop(); overlayOff(); detachAll(); });

function stop() { ctrl?.abort(); }
// Abort and let the run finish writing to its own chat before switching.
async function halt() { if (running) { stop(); await runEnded; } }

// ── Composer ──
const input = $('#input');
const sendBtn = $('#sendBtn');
function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 180) + 'px'; }
function updateSend() {
  const has = !!input.value.trim();
  const steer = running && has;
  sendBtn.disabled = !running && !has;
  sendBtn.classList.toggle('steer', steer);
  sendBtn.title = steer ? 'Add to the run (⏎)' : running ? 'Stop (Esc)' : 'Send (⏎)';
  input.placeholder = running ? 'Steer: type to redirect the agent' : 'Tell it what to do';
}
// ── Approve / Deny for an irreversible action (Settings › Agent) ──
function askApproval(turn, { action, site }, signal) {
  return new Promise((resolve) => {
    const card = el('div', 'approve-card', `<div class="ap-text"><b>${fa('hand')}Approve this action?</b><span></span><small></small></div>
      <div class="ap-acts"><button type="button" class="btn ghost sm ap-deny">Deny</button><button type="button" class="btn sm ap-ok">Approve</button></div>`);
    card.querySelector('span').textContent = action;
    card.querySelector('small').textContent = site ? `on ${site}` : '';
    const done = (ok) => {
      signal.removeEventListener('abort', onAbort);
      card.classList.add(ok ? 'approved' : 'denied');
      card.querySelector('.ap-acts').innerHTML = `<span class="ap-state">${ok ? 'Approved' : 'Denied'}</span>`;
      resolve(ok);
    };
    const onAbort = () => done(false);
    signal.addEventListener('abort', onAbort, { once: true });
    card.querySelector('.ap-ok').onclick = () => done(true);
    card.querySelector('.ap-deny').onclick = () => done(false);
    turn.root.appendChild(card);
    follow(true);
    field.at(card, 'step');
    card.querySelector('.ap-ok').focus();
  });
}

// ── Steering: messages typed while the agent works ──
// One row per message; they all go in together at the next step.
const queueBox = $('#queued');
const queueList = queueBox.querySelector('.q-list');
function paintQueue() {
  const n = steerQueue.length;
  queueBox.hidden = !n;
  queueBox.querySelector('.q-head small').textContent = n > 1 ? `${n} queued for the next step` : 'Queued for the next step';
  const nowBtn = queueBox.querySelector('.q-now');
  nowBtn.disabled = !n || steerUrgent;
  nowBtn.textContent = steerUrgent ? 'Sending…' : 'Send now';
  queueList.innerHTML = '';
  for (const q of steerQueue) {
    const row = el('li', 'q-item', `<span class="q-text"></span>
      <button type="button" class="q-edit" title="Edit" aria-label="Edit this queued message">${fa('pen')}</button>
      <button type="button" class="q-drop" title="Remove" aria-label="Remove this queued message">${fa('xmark')}</button>`);
    row.querySelector('.q-text').textContent = q.text;
    row.title = q.text;
    // Once it's on its way it can't be taken back.
    for (const b of row.querySelectorAll('button')) b.disabled = steerUrgent;
    row.querySelector('.q-edit').onclick = () => editQueued(q.id);
    row.querySelector('.q-drop').onclick = () => { dropQueued(q.id); input.focus(); };
    queueList.appendChild(row);
  }
}
// Empties the queue and returns its messages as one.
function takeQueue() {
  const text = steerQueue.map((q) => q.text).join('\n\n');
  steerQueue = [];
  paintQueue();
  return text;
}
function queueSteer(text) {
  steerQueue.push({ id: newId(), text: text.trim() });
  paintQueue();
  field.at(queueList.lastElementChild || queueBox, 'send');
}
function dropQueued(id) {
  steerQueue = steerQueue.filter((q) => q.id !== id);
  paintQueue();
}
// Back into the composer, ahead of anything already typed there.
function editQueued(id) {
  const q = steerQueue.find((x) => x.id === id);
  if (!q) return;
  dropQueued(id);
  input.value = input.value.trim() ? `${q.text}\n\n${input.value}` : q.text;
  autosize(); updateSend();
  input.focus();
  input.setSelectionRange(q.text.length, q.text.length);
}
// Deliver the queue now: stops the model reply being written, skips remaining
// queued calls in the current batch, or wakes a retry pause.
function steerNow() {
  if (!steerQueue.length) return;
  steerUrgent = true;
  paintQueue();
  if (steerCall && !steerCall.signal.aborted) steerCall.abort();
  steerWake?.();
}
queueBox.querySelector('.q-now').onclick = steerNow;

// ── Slash palette: "/" at the start of the composer (slash.js) ──
const slashMenu = $('#slashMenu');
const slashList = slashMenu.querySelector('.slash-list');
const slash = { open: false, items: [], i: 0, q: null };
function closeSlash() {
  if (!slash.open) return;
  Object.assign(slash, { open: false, items: [], i: 0, q: null });
  slashMenu.hidden = true;
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
}
function paintSlash() {
  const q = slashQuery(input.value);
  const items = q == null ? [] : matchSlash(q);
  if (!items.length) return closeSlash();
  if (!slash.open || q !== slash.q) slash.i = 0;
  Object.assign(slash, { open: true, items, q, i: Math.min(slash.i, items.length - 1) });
  slashList.innerHTML = '';
  items.forEach((c, k) => {
    const o = el('div', 'slash-opt', `${fa(c.icon)}<b>/${c.id}${c.arg ? ` <em>${esc(c.arg)}</em>` : ''}</b><span>${esc(c.desc)}</span>`);
    o.id = 'slash-' + c.id;
    o.setAttribute('role', 'option');
    // Keep focus in the composer, and keep the click from reaching the
    // document's outside-click handlers (it would close /mode's menu at once).
    o.onpointerdown = (e) => e.preventDefault();
    o.onclick = (e) => { e.stopPropagation(); runSlash(c); };
    o.onpointermove = () => { if (slash.i !== k) { slash.i = k; markSlash(); } };
    slashList.appendChild(o);
  });
  slashMenu.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  markSlash();
}
function markSlash() {
  [...slashList.children].forEach((o, k) => o.setAttribute('aria-selected', String(k === slash.i)));
  const cur = slashList.children[slash.i];
  if (cur) { input.setAttribute('aria-activedescendant', cur.id); cur.scrollIntoView({ block: 'nearest' }); }
}
// Commands that take text fill the composer for the rest; the others run now.
function runSlash(c) {
  closeSlash();
  if (c.arg) {
    input.value = `/${c.id} `;
    autosize(); updateSend();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    return;
  }
  input.value = '';
  autosize(); updateSend();
  if (c.id === 'new') newChat();
  else if (c.id === 'model') openPicker('main');
  else if (c.id === 'rules') slashCommand('/rules');
  else if (c.id === 'attach') openAttach();
  else if (c.id === 'mode') openModeMenu(true);
  else if (c.id === 'history') $('#historyBtn').click();
  else if (c.id === 'settings') openSettings();
  else if (c.id === 'export') { if (chatId) exportChats([chatId]); else toast('Nothing to export yet'); }
}
input.addEventListener('blur', closeSlash);
input.addEventListener('input', () => { autosize(); updateSend(); recall.i = -1; paintSlash(); });

// ↑ / ↓ in an empty composer (or at its first / last line) steps through earlier prompts.
const recall = { list: [], i: -1, draft: '' };
chrome.storage.local.get('prompts').then(({ prompts }) => { if (Array.isArray(prompts)) recall.list = prompts; });
function remember(text) {
  recall.list = [text, ...recall.list.filter((p) => p !== text)].slice(0, 50);
  recall.i = -1;
  chrome.storage.local.set({ prompts: recall.list }).catch(() => {});
}
function stepRecall(dir) {
  const next = recall.i + dir;
  if (next < -1 || next >= recall.list.length) return false;
  if (recall.i === -1) recall.draft = input.value;
  recall.i = next;
  input.value = next === -1 ? recall.draft : recall.list[next];
  autosize(); updateSend();
  const end = input.value.length;
  input.setSelectionRange(end, end);
  return true;
}
input.addEventListener('keydown', (e) => {
  if (slash.open && !e.isComposing) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      slash.i = wrapIndex(slash.i, slash.items.length, e.key === 'ArrowDown' ? 1 : -1);
      markSlash();
      return;
    }
    if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); runSlash(slash.items[slash.i]); return; }
    // Esc closes the menu, not the run.
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSlash(); return; }
  }
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && !e.isComposing) {
    const v = input.value, at = input.selectionStart, to = input.selectionEnd;
    const edge = at === to && (e.key === 'ArrowUp' ? !v.slice(0, at).includes('\n') : !v.slice(at).includes('\n'));
    if ((!v || recall.i !== -1 || (e.key === 'ArrowUp' && at === 0)) && edge && stepRecall(e.key === 'ArrowUp' ? 1 : -1)) { e.preventDefault(); return; }
  }
  if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
    const b = input.getBoundingClientRect();
    field.ripple(b.left + Math.min(b.width - 8, 8 + (input.value.length % 64) * 6.5), b.top + 10, 'key');
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    submit();
  }
});
function submit() {
  const v = input.value;
  // Enter on an empty composer with a message queued: deliver it now.
  if (!v.trim()) { if (running) steerNow(); return; }
  closeSlash();
  // A command typed out in full and sent with the menu closed still runs.
  // ("/pin " with the space is already filled in: rules.js answers it.)
  const c = exactSlash(v);
  if (c && (!c.arg || v === v.trimEnd())) { runSlash(c); return; }
  if (slashCommand(v)) { input.value = ''; autosize(); updateSend(); return; }
  if (running || starting) { input.value = ''; autosize(); updateSend(); queueSteer(v); return; }
  input.value = '';
  autosize(); updateSend();
  send(v);
}
sendBtn.onclick = () => (running && !input.value.trim() ? stop() : submit());
document.querySelectorAll('.sugg').forEach((b) => { b.onclick = () => send(b.dataset.prompt); });

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const lb = document.querySelector('.lightbox');
    if (lb) lb.remove();
    else if (document.querySelector('.sheet.show')) closeSheets();
    else if (running) stop();
  }
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); newChat(); }
});

async function newChat() {
  await halt();
  loadChat(null);
  chrome.storage.local.set({ currentChat: null });
  thread.innerHTML = '';
  paintTotals();
  field.ripple(innerWidth / 2, innerHeight * .4, 'done');
  const em = $('#empty');
  em.hidden = false;
  em.style.animation = 'none'; void em.offsetWidth; em.style.animation = '';
  em.querySelectorAll('.sugg').forEach((s) => { s.style.animation = 'none'; void s.offsetWidth; s.style.animation = ''; });
  input.focus();
}
$('#newBtn').onclick = newChat;

// ── Tab access mode (Full Access / Monitored / Confined) & current tab chip ──
// S.mode keeps its stored values: 'full', 'monitor', and 'tab' (Confined).
let activeTabId = null;

const MODES = {
  full: { icon: 'browsers', label: 'Full', name: 'Full Access', desc: 'Works across all your tabs, opening and switching as it needs.' },
  monitor: { icon: 'eye', label: 'Monitored', name: 'Monitored', desc: 'Full access, and brings you along to whichever tab it is working in.' },
  tab: { icon: 'lock', label: 'Confined', name: 'Confined', desc: 'Locked to one tab. Keeps working there if you switch away.' },
};

const SUGGESTIONS = {
  full: {
    sub: 'Reads pages, clicks, types, works your tabs and bookmarks, runs JavaScript.',
    items: [
      ['Summarize this page', 'Summarize this page in a few bullet points.', 'file-lines'],
      ['Open the top 3 Hacker News stories', 'Open the top 3 stories on Hacker News in new background tabs and tell me what each is about.', 'newspaper'],
      ['Group my tabs by topic', 'Look at all my open tabs and group them by topic with short, clear names.', 'object-group'],
      ['Bookmark something interesting here', "Find links on this page I haven't visited before and bookmark the most interesting one into a folder called TuffAgent.", 'bookmark'],
    ],
  },
  monitor: {
    sub: 'Works across your tabs and brings you along, so you always see the tab it is working in.',
    items: [
      ['Summarize this page', 'Summarize this page in a few bullet points.', 'file-lines'],
      ['Open the top 3 Hacker News stories', 'Open the top 3 stories on Hacker News in new background tabs and tell me what each is about.', 'newspaper'],
      ['Group my tabs by topic', 'Look at all my open tabs and group them by topic with short, clear names.', 'object-group'],
      ['Bookmark something interesting here', "Find links on this page I haven't visited before and bookmark the most interesting one into a folder called TuffAgent.", 'bookmark'],
    ],
  },
  tab: {
    sub: 'Locked to one tab — keeps working in the background while you use other tabs.',
    items: [
      ['Summarize this page', 'Summarize this page in a few bullet points.', 'file-lines'],
      ['Extract key data into a table', 'Extract the main items, numbers, or facts on this page into a clean markdown table.', 'table'],
      ['List key takeaways & action items', 'List the main takeaways and any action items from this page.', 'list-check'],
      ['Map out sections & useful links', 'List the main sections and most useful links on this page.', 'compass'],
    ],
  },
};

function paintMode() {
  const locked = isSingleTab();
  const inBg = locked && activeTabId != null && activeTabId !== agent.lockedTabId;
  const mode = MODES[S.mode] ? S.mode : 'full';
  const m = MODES[mode];
  const btn = $('#modeBtn');
  btn.classList.toggle('locked', locked);
  btn.classList.toggle('monitor', mode === 'monitor');
  btn.querySelector('.mode-ic').className = `mode-ic fa-sharp fa-regular fa-${m.icon}`;
  $('#modeLabel').textContent = m.label;
  btn.title = `${m.name}: ${m.desc} Click to change.`;
  btn.setAttribute('aria-label', `Tab access: ${m.name}`);
  document.querySelectorAll('#modeMenu .mode-opt').forEach((o) => o.setAttribute('aria-checked', String(o.dataset.mode === mode)));
  const chip = $('#tabChip');
  chip.classList.toggle('locked', locked);
  chip.classList.toggle('bg', inBg);
  $('#tabBg').hidden = !inBg;
  $('#pinBtn').hidden = !inBg || running;
  const set = $('#setMode');
  if (set) set.value = mode;
  const copy = SUGGESTIONS[mode];
  const sub = $('#empty .sub');
  if (sub && sub.textContent !== copy.sub) {
    sub.textContent = copy.sub;
    document.querySelectorAll('#empty .sugg').forEach((b, i) => {
      const it = copy.items[i];
      if (!it) return;
      b.dataset.prompt = it[1];
      b.querySelector('.st').textContent = it[0];
      b.querySelector('.go').innerHTML = fa(it[2]);
    });
  }
}

async function setMode(mode, { tabId, silent = false } = {}) {
  if (mode === 'tab') {
    let target = tabId ?? (running ? agent.tabId : activeTabId ?? agent.tabId);
    if (target == null) {
      const [active] = await chrome.tabs.query({ active: true, windowId: agent.windowId ?? undefined }).catch(() => []);
      target = active?.id ?? null;
    }
    if (target == null) { if (!silent) toast('No tab to lock'); return; }
    await setLockedTab(target);
    agent.follow = false;
    S.mode = 'tab';
    save();
    paintMode();
    refreshTab();
    if (!silent) { toast('Confined to this tab'); field.at($('#modeBtn'), 'ok'); }
    return;
  }
  mode = mode === 'monitor' ? 'monitor' : 'full';
  await setLockedTab(null);
  if (!running && activeTabId != null) agent.tabId = activeTabId;
  agent.follow = mode === 'monitor';
  // Starting to monitor mid-run: show the tab the agent is in on its next step.
  agent.shown = null;
  S.mode = mode;
  save();
  paintMode();
  refreshTab();
  if (!silent) { toast(mode === 'monitor' ? 'Monitored: you\'ll follow the agent\'s tab' : 'Full Access'); field.at($('#modeBtn'), 'ok'); }
}

async function pinActiveTab() {
  if (running || S.mode !== 'tab' || activeTabId == null || activeTabId === agent.lockedTabId) return;
  await setLockedTab(activeTabId);
  paintMode();
  refreshTab();
  toast('Locked to active tab');
  field.at($('#tabChip'), 'ok');
}

// Mode selector: a small menu above the composer.
const modeMenu = $('#modeMenu');
modeMenu.innerHTML = Object.entries(MODES).map(([id, m]) =>
  `<button type="button" class="mode-opt" role="menuitemradio" aria-checked="false" data-mode="${id}">${fa(m.icon)}<span><b>${esc(m.name)}</b><small>${esc(m.desc)}</small></span><i class="ck fa-sharp fa-regular fa-check" aria-hidden="true"></i></button>`).join('');
const modeOpts = () => [...modeMenu.querySelectorAll('.mode-opt')];
function openModeMenu(open = modeMenu.hidden) {
  modeMenu.hidden = !open;
  $('#modeBtn').setAttribute('aria-expanded', String(open));
  if (open) (modeOpts().find((o) => o.getAttribute('aria-checked') === 'true') || modeOpts()[0]).focus();
}
$('#modeBtn').onclick = (e) => { e.stopPropagation(); openModeMenu(); };
modeMenu.onclick = async (e) => {
  const o = e.target.closest('.mode-opt');
  if (!o) return;
  openModeMenu(false);
  $('#modeBtn').focus();
  if (o.dataset.mode !== S.mode) await setMode(o.dataset.mode);
};
modeMenu.onkeydown = (e) => {
  const opts = modeOpts();
  const i = opts.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    opts[(i + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length].focus();
  } else if (e.key === 'Escape') {
    e.stopPropagation();
    openModeMenu(false);
    $('#modeBtn').focus();
  } else if (e.key === 'Tab') openModeMenu(false);
};
document.addEventListener('click', (e) => {
  if (!modeMenu.hidden && !e.target.closest('#modeMenu')) openModeMenu(false);
});
$('#pinBtn').onclick = () => pinActiveTab();
$('#tabChip').onclick = () => {
  if (isSingleTab() && activeTabId !== agent.lockedTabId && agent.lockedTabId != null) {
    chrome.tabs.update(agent.lockedTabId, { active: true }).catch(() => {});
  }
};

async function refreshTab() {
  const t = await currentTabInfo();
  const chip = $('#tabChip');
  const title = t ? t.title || t.url || 'Untitled' : 'No tab';
  const span = $('#tabTitle');
  if (span.textContent !== title) {
    span.textContent = title;
    chip.classList.remove('flash'); void chip.offsetWidth; chip.classList.add('flash');
    field.at(chip, 'ok');
  }
  const img = $('#tabIcon');
  const src = t?.favIconUrl && !t.favIconUrl.startsWith('chrome://') ? t.favIconUrl : '';
  if (src) img.src = src; else img.removeAttribute('src');
  const inBg = isSingleTab() && activeTabId != null && activeTabId !== agent.lockedTabId;
  chip.title = inBg
    ? `Locked background tab — click to view\n${t?.url || ''}`.trim()
    : isSingleTab()
      ? `Locked tab\n${t?.url || ''}`.trim()
      : (t?.url || '');
  paintMode();
}
chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  if (windowId !== agent.windowId) return;
  activeTabId = tabId;
  if (!running && !isSingleTab()) agent.tabId = tabId;
  paintMode();
  refreshTab();
});
chrome.tabs.onUpdated.addListener((id, info) => {
  if (id === (agent.lockedTabId ?? agent.tabId) && (info.title || info.favIconUrl || info.url)) refreshTab();
});
chrome.tabs.onRemoved.addListener(async (id) => {
  if (id !== agent.lockedTabId || running) return;
  const [next] = await chrome.tabs.query({ active: true, windowId: agent.windowId ?? undefined }).catch(() => []);
  activeTabId = next?.id ?? null;
  await setLockedTab(next?.id ?? null);
  paintMode();
  refreshTab();
  if (next) toast('Locked tab closed — pinned to active tab');
});

// ── Sheets ──
const scrim = $('#scrim');
function openSheet(id) {
  closeSheets(true);
  scrim.classList.add('show');
  const s = $(id);
  s.classList.add('show');
  s.setAttribute('aria-hidden', 'false');
}
function closeSheets(silent) {
  const fromProviders = $('#providers').classList.contains('show');
  document.querySelectorAll('.sheet.show').forEach((s) => { s.classList.remove('show'); s.setAttribute('aria-hidden', 'true'); });
  if (!silent) {
    scrim.classList.remove('show');
    if (fromProviders && !anyConnected()) showOnboard(); else input.focus();
  }
}
scrim.onclick = () => closeSheets();

// Model picker. One sheet picks two things: the main model (role "main") and the
// expert the consult tool asks (role "consult"). Each can sit on any connected provider.
const pickQ = $('#pickQ');
const pickList = $('#pickList');
let kbIndex = -1;
const pick = { role: 'main', backend: OPENROUTER };
const roleModel = () => (pick.role === 'consult' ? { backend: S.consult.backend, model: S.consult.model } : { backend: S.backend, model: S.model });
const price = (p) => (p == null ? '—' : p === 0 ? 'free' : p * 1e6 < 0.1 ? `$${(p * 1e6).toFixed(3)}` : `$${(p * 1e6).toFixed(2)}`);
const ctxFmt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M` : `${Math.round(n / 1000)}K`);
const shortName = (id) => BACKENDS[id].name.replace(/ \(.*\)$/, '').replace(/ endpoint$/, '');

// What each direct provider says it offers, fetched when its tab first opens and kept six hours.
const backendModels = {};
async function loadBackendModels(id, force = false) {
  const st = (backendModels[id] ||= {});
  if (st.loading) return;
  if (!st.list) {
    const got = (await chrome.storage.local.get('bm:' + id))['bm:' + id];
    if (got?.list) { st.list = got.list; st.at = got.at; }
  }
  if (st.list && !force && Date.now() - st.at < 6 * 3600e3) return;
  st.loading = true;
  st.error = '';
  const repaint = () => { if (pick.backend === id && $('#picker').classList.contains('show')) renderPicker(); };
  repaint();
  try {
    st.list = await listBackendModels(backendOf(id, S));
    st.at = Date.now();
    chrome.storage.local.set({ ['bm:' + id]: { at: st.at, list: st.list } }).catch(() => {});
  } catch (e) { st.error = e.message; }
  st.loading = false;
  repaint();
}

function modelRow(backend, m) {
  const cur = roleModel();
  const info = backend === OPENROUTER ? m : catalogMatch(models, m.id);
  const p = backend === OPENROUTER ? { in: m.pin, out: m.pout } : priceOf(backend, m.id);
  const name = backend === OPENROUTER ? m.name : info?.name || m.name || m.id;
  const b = el('button', 'pick' + (cur.backend === backend && cur.model === m.id ? ' sel' : ''));
  b.innerHTML = `<span class="pav">${providerIcon(m.id)}</span>
    <span class="pmain"><div class="pname">${esc(name)}</div><div class="pid">${esc(m.id)}</div></span>
    <span class="pside"><div class="badges">${info?.vision ? '<span class="badge">vision</span>' : ''}${info?.ctx ? `<span class="badge">${ctxFmt(info.ctx)}</span>` : ''}</div><div>${p ? `${price(p.in)} · ${price(p.out)}` : 'no price'}</div></span>`;
  b.onclick = () => chooseModel(backend, m.id);
  return b;
}

function renderBackendTabs() {
  const box = $('#pickBackends');
  box.innerHTML = '';
  for (const id of BACKEND_IDS.filter(isConnected)) {
    const b = el('button', 'chip' + (id === pick.backend ? ' on' : ''), `<span class="chip-ic">${providerIcon(id)}</span><span>${esc(shortName(id))}</span>`);
    b.type = 'button';
    b.onclick = () => {
      pick.backend = id;
      pickQ.value = '';
      renderPicker();
      pickList.scrollTop = 0;
      if (id !== OPENROUTER) loadBackendModels(id);
    };
    box.appendChild(b);
  }
  const add = el('button', 'chip add', `${fa('plus')}<span>Provider</span>`);
  add.type = 'button';
  add.title = 'Connect another provider';
  add.onclick = () => openProviders();
  box.appendChild(add);
}

function renderPicker() {
  if (!isConnected(pick.backend)) pick.backend = BACKEND_IDS.find(isConnected) || OPENROUTER;
  const bid = pick.backend;
  const q = pickQ.value.trim();
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  pickList.innerHTML = '';
  kbIndex = -1;
  renderBackendTabs();
  pickQ.placeholder = bid === OPENROUTER ? 'Search 300+ models…' : 'Search, or type a model id…';
  const sec = (title, list) => {
    if (!list.length) return;
    pickList.appendChild(el('div', 'pick-sec', title));
    list.forEach((m) => pickList.appendChild(modelRow(bid, m)));
  };
  const match = (m) => terms.every((t) => (m.id + ' ' + (m.name || '')).toLowerCase().includes(t));
  const st = backendModels[bid] || {};
  const all = bid === OPENROUTER ? models : st.list || [];
  if (bid === OPENROUTER && !models.length) { pickList.appendChild(el('div', 'pick-empty', 'Loading models…')); return; }
  if (bid !== OPENROUTER) {
    if (st.loading && !all.length) pickList.appendChild(el('div', 'pick-empty', `Loading ${esc(shortName(bid))} models…`));
    else if (st.error) {
      const e = pickList.appendChild(el('div', 'pick-empty', `${esc(st.error)}<br>Type a model id above to use it anyway.`));
      e.style.lineHeight = '1.6';
    }
  }
  if (!q) {
    if (bid === OPENROUTER) {
      const taken = (id) => PINNED.includes(id);
      const recents = S.recent.map(parseRef).filter((r) => r.backend === OPENROUTER).map((r) => r.model);
      sec('Pinned', PINNED.map((id) => models.find((m) => m.id === id)).filter(Boolean));
      sec('Recent', recents.filter((id) => !taken(id)).map((id) => models.find((m) => m.id === id)).filter(Boolean));
      sec('Fast & capable', FEATURED.map((id) => models.find((m) => m.id === id)).filter((m) => m && !taken(m.id) && !recents.includes(m.id)));
      sec('All models', [...models].sort((a, b) => b.created - a.created));
    } else {
      const byId = new Map(all.map((m) => [m.id, m]));
      const mk = (id) => byId.get(id) || { id, name: id };
      const suggested = (BACKENDS[bid].suggest || []).filter((id) => !all.length || byId.has(id));
      const recents = S.recent.map(parseRef).filter((r) => r.backend === bid).map((r) => r.model).filter((id) => !suggested.includes(id));
      sec('Suggested', suggested.map(mk));
      sec('Recent', recents.map(mk));
      sec('All models', all);
    }
    return;
  }
  const hits = all.filter(match).sort((a, b) => (b.created || 0) - (a.created || 0));
  if (bid === OPENROUTER && !hits.length) pickList.appendChild(el('div', 'pick-empty', `No models match “${esc(q)}”`));
  sec(`${hits.length} result${hits.length === 1 ? '' : 's'}`, hits);
  // Direct providers: any id the list leaves out can still be typed in.
  if (bid !== OPENROUTER && !hits.some((m) => m.id.toLowerCase() === q.toLowerCase())) {
    const b = el('button', 'pick', `<span class="pav">${fa('keyboard')}</span><span class="pmain"><div class="pname">Use “${esc(q)}”</div><div class="pid">Model id on ${esc(BACKENDS[bid].name)}</div></span>`);
    b.onclick = () => chooseModel(bid, q);
    pickList.appendChild(b);
  }
}
pickQ.addEventListener('input', renderPicker);
pickQ.addEventListener('keydown', (e) => {
  const rows = [...pickList.querySelectorAll('.pick')];
  if (!rows.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    rows[kbIndex]?.classList.remove('kb');
    kbIndex = (kbIndex + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
    rows[kbIndex].classList.add('kb');
    rows[kbIndex].scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter') {
    e.preventDefault();
    (rows[kbIndex] || rows[0]).click();
  }
});

const EFFORT_LABEL = { auto: 'Auto', off: 'Off', minimal: 'Min', low: 'Low', medium: 'Med', high: 'High', xhigh: 'XHigh', max: 'Max' };
const EFFORT_NAME = { auto: 'Auto', off: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
// The levels a model offers (OpenRouter lists them), Off shown but disabled when
// it can't stop reasoning. Unknown models, and the expert, get the classic three.
function effortChoices(info, role = 'main') {
  if (role === 'consult' || !info?.efforts?.length) return [['auto'], ['low'], ['medium'], ['high']];
  const list = info.efforts.map((e) => (e === 'none' ? 'off' : e));
  const off = list.includes('off') && !info.mandatory;
  return [['auto'], ['off', !off], ...['minimal', 'low', 'medium', 'high', 'xhigh', 'max'].filter((l) => list.includes(l)).map((l) => [l])];
}
function paintEffort() {
  const info = pick.role === 'consult' ? infoFor(S.consult.backend, S.consult.model) : modelInfo();
  const cur = pick.role === 'consult' ? S.consult.effort : S.reasoning;
  // A level this model doesn't take is sent as its nearest one; show that one.
  const shown = cur === 'auto' || pick.role === 'consult' ? cur : fitEffort(cur, info || {}) || cur;
  const tag = $('#effortTag');
  if (tag) tag.textContent = EFFORT_LABEL[S.reasoning === 'auto' ? 'auto' : fitEffort(S.reasoning, modelInfo() || {}) || S.reasoning] || 'Auto';
  const seg = $('#pickEffort');
  const choices = effortChoices(info, pick.role);
  seg.style.setProperty('--n', choices.length);
  seg.innerHTML = '';
  for (const [level, disabled] of choices) {
    const b = el('button', level === shown ? 'on' : '', EFFORT_LABEL[level]);
    b.type = 'button';
    b.dataset.effort = level;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(level === shown));
    b.title = disabled ? 'This model always reasons, so it can’t be turned off' : EFFORT_NAME[level];
    b.disabled = !!disabled;
    b.onclick = () => {
      if (pick.role === 'consult') S.consult = { ...S.consult, effort: level };
      else S.reasoning = level;
      save(); paintEffort(); paintConsult();
    };
    seg.appendChild(b);
  }
  const sel = $('#setReasoning');
  if (sel) {
    const main = effortChoices(modelInfo());
    const val = S.reasoning === 'auto' ? 'auto' : fitEffort(S.reasoning, modelInfo() || {}) || S.reasoning;
    sel.innerHTML = main.map(([l, off]) => `<option value="${l}"${off ? ' disabled' : ''}>${EFFORT_NAME[l]}</option>`).join('');
    if (!main.some(([l]) => l === val)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(val)}">${esc(EFFORT_NAME[val] || val)}</option>`);
    sel.value = val;
  }
}

function chooseModel(backend, id) {
  const ref = modelRef(backend, id);
  if (pick.role === 'consult') S.consult = { ...S.consult, backend, model: id };
  else { S.backend = backend; S.model = id; }
  S.recent = [ref, ...S.recent.filter((x) => x !== ref)].slice(0, 8);
  save();
  paintModel();
  closeSheets();
}
function paintModel() {
  const m = modelInfo();
  $('#modelIcon').innerHTML = providerIcon(S.model);
  $('#modelName').textContent = m?.name || S.model.split('/').pop();
  const where = S.backend === OPENROUTER ? '' : `${BACKENDS[S.backend].name} · `;
  $('#modelBtn').title = `${where}${S.model} · Reasoning: ${S.reasoning}`;
  $('#setModel').textContent = `${where}${S.model}`;
  $('#setModelIcon').innerHTML = providerIcon(S.model);
  paintEffort();
  paintConsult();
}
function openPicker(role = 'main') {
  pick.role = role === 'consult' ? 'consult' : 'main';
  const cur = roleModel();
  pick.backend = isConnected(cur.backend) ? cur.backend : BACKEND_IDS.find(isConnected) || OPENROUTER;
  openSheet('#picker');
  pickQ.value = '';
  $('#pickTitle').textContent = pick.role === 'consult' ? 'Expert model for hard questions' : 'Main model';
  paintEffort();
  renderPicker();
  pickList.scrollTop = 0;
  if (pick.backend !== OPENROUTER) loadBackendModels(pick.backend);
  setTimeout(() => pickQ.focus(), 60);
}
$('#modelBtn').onclick = () => openPicker('main');
$('#setModelBtn').onclick = () => openPicker('main');

async function loadModels() {
  const { modelCache } = await chrome.storage.local.get('modelCache');
  // v2 added cache-read and cache-write prices, v3 each model's reasoning levels.
  if (modelCache?.list?.length) { models = modelCache.list; paintModel(); }
  if (!modelCache || modelCache.v !== 3 || Date.now() - modelCache.at > 6 * 3600e3) {
    try {
      models = await listModels();
      chrome.storage.local.set({ modelCache: { at: Date.now(), v: 3, list: models } });
      paintModel();
      paintPrices();
      if ($('#picker').classList.contains('show')) renderPicker();
    } catch {}
  }
}

// History + export
const histList = $('#histList');
const when = (ms) => {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });
};
const DL = fa('file-export');
const TRASH = fa('trash-can');

let toastT;
function toast(text) {
  let t = $('.toast');
  if (!t) t = document.body.appendChild(el('div', 'toast'));
  t.textContent = text;
  requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), 1800);
}

// Title text with the search terms marked.
const reEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function marked(text, terms) {
  if (!terms.length) return esc(text);
  const re = new RegExp('(' + terms.map(reEsc).join('|') + ')', 'gi');
  return text.split(re).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
}

const histQ = $('#histQ');
histQ.addEventListener('input', () => renderHistory());
histQ.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); histList.querySelector('.hmain')?.click(); }
});

async function renderHistory() {
  const { chats: all = [] } = await chrome.storage.local.get('chats');
  const terms = histQ.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const chats = terms.length ? all.filter((c) => terms.every((t) => `${c.title} ${c.model || ''}`.toLowerCase().includes(t))) : all;
  histList.innerHTML = '';
  $('#exportAll').disabled = !all.length;
  if (!all.length) { histList.appendChild(el('div', 'pick-empty', 'No chats yet.')); return; }
  if (!chats.length) { histList.appendChild(el('div', 'pick-empty', `No chats match “${esc(histQ.value.trim())}”`)); return; }
  const day = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return +d; };
  const today = day(Date.now());
  let lastSec = '';
  chats.forEach((c, i) => {
    const d = day(c.updated);
    const sec = d === today ? 'Today' : d === today - 864e5 ? 'Yesterday' : d > today - 7 * 864e5 ? 'This week' : 'Earlier';
    if (sec !== lastSec) { histList.appendChild(el('div', 'pick-sec', sec)); lastSec = sec; }
    const row = el('div', 'hist' + (c.id === chatId ? ' cur' : ''));
    row.style.animationDelay = `${Math.min(i, 12) * 18}ms`;
    row.innerHTML = `<button class="hmain"><div class="htitle"></div><div class="hsub"></div></button>
      <button class="hact" title="Export log">${DL}</button><button class="hact del" title="Delete">${TRASH}</button>`;
    row.querySelector('.htitle').innerHTML = marked(c.title, terms);
    row.querySelector('.hsub').innerHTML = `<span>${esc(when(c.updated))}</span><span>·</span><span class="hprov">${providerIcon(c.model)}<span>${esc(c.model?.split('/').pop() || '')}</span></span><span>·</span><span>${c.steps} step${c.steps === 1 ? '' : 's'}</span>`;
    row.querySelector('.hmain').onclick = () => openChat(c.id);
    row.querySelector('.hact').onclick = () => exportChats([c.id]);
    const del = row.querySelector('.del');
    del.onclick = async () => {
      if (!del.classList.contains('confirm')) {
        del.classList.add('confirm'); del.textContent = 'Delete?';
        setTimeout(() => { if (del.isConnected) { del.classList.remove('confirm'); del.innerHTML = TRASH; } }, 2500);
        return;
      }
      row.classList.add('gone');
      await deleteChat(c.id);
      setTimeout(renderHistory, 220);
    };
    histList.appendChild(row);
  });
}

async function openChat(id) {
  await halt();
  const key = 'chat:' + id;
  const c = (await chrome.storage.local.get(key))[key];
  if (!c) { toast('Chat not found'); return renderHistory(); }
  loadChat(c);
  chrome.storage.local.set({ currentChat: id });
  replay();
  closeSheets();
}

async function deleteChat(id) {
  const { chats = [] } = await chrome.storage.local.get('chats');
  await chrome.storage.local.set({ chats: chats.filter((c) => c.id !== id) });
  await chrome.storage.local.remove('chat:' + id);
  if (id === chatId) newChat();
}

function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = el('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function downloadFile(file) {
  const url = URL.createObjectURL(outputBlob(file));
  const a = el('a');
  a.href = url; a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function flashSaved(btn, doneText = 'Saved', idleText = 'Download') {
  btn.classList.add('done');
  btn.innerHTML = `${fa('check')}<span>${esc(doneText)}</span>`;
  field.at(btn, 'ok');
  clearTimeout(btn._t);
  btn._t = setTimeout(() => {
    btn.classList.remove('done');
    btn.innerHTML = `${fa('download')}<span>${esc(idleText)}</span>`;
  }, 1500);
}

function openLightbox(file) {
  document.querySelector('.lightbox')?.remove();
  const lb = el('div', 'lightbox');
  lb.setAttribute('role', 'dialog');
  lb.setAttribute('aria-modal', 'true');
  lb.setAttribute('aria-label', file.name);
  const sub = `${file.width && file.height ? `${file.width}×${file.height} · ` : ''}${fileExtLabel(file.name, file.mime)} · ${formatBytes(file.bytes)}`;
  lb.innerHTML = `<div class="lb-top"><div class="lb-id"><b></b><small></small></div>
    <div class="lb-acts"><button type="button" class="btn ghost sm out-dl">${fa('download')}<span>Download</span></button>
    <button type="button" class="icon-btn lb-close" title="Close (Esc)" aria-label="Close">${fa('xmark')}</button></div></div>
    <div class="lb-stage"><img alt=""></div>`;
  lb.querySelector('.lb-id b').textContent = file.name;
  lb.querySelector('.lb-id small').textContent = sub;
  const img = lb.querySelector('img');
  img.src = file.dataUrl;
  img.alt = file.description || file.name;
  lb.querySelector('.out-dl').onclick = (e) => { downloadFile(file); flashSaved(e.currentTarget); };
  lb.querySelector('.lb-close').onclick = () => lb.remove();
  lb.querySelector('.lb-stage').onclick = (e) => { if (e.target === e.currentTarget) lb.remove(); };
  document.body.appendChild(lb);
}

function renderOutputCard(file) {
  const card = el('div', `out-card ${file.kind === 'image' ? 'out-img' : 'out-text'}`);
  const ext = fileExtLabel(file.name, file.mime);
  if (file.kind === 'image') {
    const shotBtn = el('button', 'out-shot-btn', `<img class="out-shot" alt=""><span class="out-zoom" aria-hidden="true">${fa('expand')}</span>`);
    shotBtn.type = 'button';
    shotBtn.title = 'View full size';
    const img = shotBtn.querySelector('img');
    img.src = file.dataUrl;
    img.alt = file.description || file.name;
    shotBtn.onclick = () => openLightbox(file);
    card.appendChild(shotBtn);

    const head = el('div', 'out-head', `<span class="out-ic">${fa('image')}</span>
      <div class="out-info"><div class="out-name"></div><div class="out-meta"></div></div>
      <div class="out-acts"><button type="button" class="btn ghost sm out-dl">${fa('download')}<span>Download</span></button></div>`);
    head.querySelector('.out-name').textContent = file.name;
    head.querySelector('.out-name').title = file.name;
    const dims = file.width && file.height ? `${file.width}×${file.height} · ` : '';
    head.querySelector('.out-meta').textContent = `${dims}${ext} · ${formatBytes(file.bytes)}`;
    head.querySelector('.out-dl').onclick = (e) => { downloadFile(file); flashSaved(e.currentTarget); };
    card.appendChild(head);
    if (file.description) {
      const desc = el('div', 'out-desc');
      desc.textContent = file.description;
      card.appendChild(desc);
    }
    return card;
  }

  const head = el('div', 'out-head', `<button type="button" class="out-toggle" aria-expanded="false">
      <span class="out-ic">${fa(outputIcon(file))}</span>
      <div class="out-info"><div class="out-name"></div><div class="out-meta"></div></div>
    </button>
    <div class="out-acts">
      <button type="button" class="out-act out-eye" title="Preview" aria-label="Preview" aria-expanded="false">${fa('eye')}</button>
      <button type="button" class="out-act out-cp" title="Copy contents" aria-label="Copy contents">${fa('copy')}</button>
      <button type="button" class="btn ghost sm out-dl">${fa('download')}<span>Download</span></button>
    </div>`);
  head.querySelector('.out-name').textContent = file.name;
  head.querySelector('.out-name').title = file.name;
  const linesText = file.lines ? ` · ${file.lines.toLocaleString()} line${file.lines === 1 ? '' : 's'}` : '';
  head.querySelector('.out-meta').textContent = `${ext} · ${formatBytes(file.bytes)}${linesText}`;
  card.appendChild(head);
  if (file.description) {
    const desc = el('div', 'out-desc');
    desc.textContent = file.description;
    card.appendChild(desc);
  }
  const drawer = el('div', 'out-preview', '<div></div>');
  card.appendChild(drawer);
  let rendered = false;
  const togglePreview = () => {
    const open = card.classList.toggle('open');
    head.querySelector('.out-toggle').setAttribute('aria-expanded', String(open));
    head.querySelector('.out-eye').setAttribute('aria-expanded', String(open));
    if (open && !rendered) {
      rendered = true;
      const body = drawer.firstElementChild;
      const raw = String(file.content ?? '');
      const clipped = raw.length > OUTPUT_PREVIEW_CHARS;
      const pre = el('pre');
      pre.textContent = clipped ? raw.slice(0, OUTPUT_PREVIEW_CHARS) + '\n…' : raw;
      body.appendChild(pre);
      if (clipped) {
        const note = el('div', 'out-clip');
        note.textContent = `Showing first ${OUTPUT_PREVIEW_CHARS.toLocaleString()} of ${raw.length.toLocaleString()} chars — full file included in download.`;
        body.appendChild(note);
      }
    }
  };
  head.querySelector('.out-toggle').onclick = togglePreview;
  head.querySelector('.out-eye').onclick = togglePreview;
  head.querySelector('.out-cp').onclick = async (e) => {
    const b = e.currentTarget;
    try { await navigator.clipboard.writeText(String(file.content ?? '')); } catch { toast('Couldn’t copy'); return; }
    b.classList.add('done');
    b.innerHTML = fa('check');
    field.at(b, 'ok');
    clearTimeout(b._t);
    b._t = setTimeout(() => { b.classList.remove('done'); b.innerHTML = fa('copy'); }, 1400);
  };
  head.querySelector('.out-dl').onclick = (e) => { downloadFile(file); flashSaved(e.currentTarget); };
  return card;
}

async function exportChats(ids) {
  if (ids.includes(chatId)) await saveThread();
  const keys = ids.map((id) => 'chat:' + id);
  const got = await chrome.storage.local.get(keys);
  const chats = keys.map((k) => got[k]).filter(Boolean);
  if (!chats.length) return toast('Nothing to export');
  // Keys never leave the device: neither the provider keys nor a legacy apiKey go into the export.
  const { keys: providerKeys, apiKey, recent, ...settings } = S;
  const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
  const slug = ids.length === 1 ? chats[0].title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'chat' : `${chats.length}-chats`;
  download(`tuffagent-${slug}-${stamp}.json`, {
    app: 'TuffAgent',
    version: VERSION,
    exportedAt: new Date().toISOString(),
    browser: navigator.userAgent,
    settings,
    systemPrompt: systemPrompt(),
    tools: [...TOOLS, ...PACKS.flatMap((p) => p.tools)].map((t) => t.function.name),
    chats: chats.map(({ messages: msgs, log: lg, ...meta }) => ({
      ...meta,
      log: lg || [],
      messages: (msgs || []).map((m) => (m._outputs ? { ...m, _outputs: slimOutputsForExport(m._outputs) } : m)),
    })),
  });
  toast(ids.length === 1 ? 'Log exported' : `Exported ${chats.length} chats`);
}

$('#historyBtn').onclick = () => {
  openSheet('#history');
  histQ.value = '';
  renderHistory();
  histList.scrollTop = 0;
  setTimeout(() => histQ.focus(), 60);
};
$('#exportAll').onclick = async () => {
  const { chats = [] } = await chrome.storage.local.get('chats');
  exportChats(chats.map((c) => c.id));
};

// Settings
function openSettings() {
  $('#setFast').checked = S.fast;
  $('#setCapPrice').checked = S.capPrice;
  $('#setMode').value = MODES[S.mode] ? S.mode : 'full';
  $('#setOverlay').checked = S.overlay;
  $('#setTechnical').checked = S.technical;
  $('#setTrusted').checked = S.trusted;
  $('#setConfirm').checked = !!S.confirm;
  $('#setTrusted').closest('.set-row').style.display = CAN_DEBUG ? '' : 'none';
  $('#setSteps').value = S.maxSteps;
  $('#setUnlimited').checked = S.unlimited;
  $('#stepsRow').classList.toggle('off', S.unlimited);
  $('#setInstr').value = S.instructions;
  paintMemory();
  paintFiles();
  $('#setLoader').value = S.loader;
  $('#setTheme').value = S.theme;
  paintStorage();
  paintProviderSummary();
  paintModel();
  let cat = 'model';
  try { cat = sessionStorage.getItem('setCat') || cat; } catch {}
  setCat(cat);
  openSheet('#settings');
}
$('#settingsBtn').onclick = openSettings;
function setCat(cat) {
  try { sessionStorage.setItem('setCat', cat); } catch {}
  document.querySelectorAll('#setTabs .chip').forEach((b) => {
    const on = b.dataset.cat === cat;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on);
    // Scroll the tab row itself; scrollIntoView would also scroll the (overflow:hidden) app shell
    // while the sheet is still translated off-screen, leaving the whole window shifted up.
    if (on) { const t = $('#setTabs'); t.scrollLeft = Math.max(0, b.offsetLeft - (t.clientWidth - b.offsetWidth) / 2); }
  });
  document.querySelectorAll('#settings .set-pane').forEach((p) => { p.hidden = p.dataset.cat !== cat; });
  $('#settings .set-body').scrollTop = 0;
}
$('#setTabs').onclick = (e) => { const b = e.target.closest('.chip'); if (b) setCat(b.dataset.cat); };
$('#setReasoning').onchange = (e) => { S.reasoning = e.target.value; paintEffort(); save(); };
$('#setFast').onchange = (e) => { S.fast = e.target.checked; save(); };
$('#setCapPrice').onchange = (e) => { S.capPrice = e.target.checked; save(); };
$('#setMode').onchange = (e) => { setMode(e.target.value); };
$('#setOverlay').onchange = (e) => { S.overlay = e.target.checked; save(); };
$('#setTechnical').onchange = (e) => { S.technical = e.target.checked; save(); };
$('#setTrusted').onchange = (e) => { S.trusted = e.target.checked; save(); };
$('#setConfirm').onchange = (e) => { S.confirm = e.target.checked; save(); };
$('#setSteps').onchange = (e) => { S.maxSteps = Math.max(1, Math.min(500, +e.target.value || DEFAULTS.maxSteps)); e.target.value = S.maxSteps; save(); };
$('#setUnlimited').onchange = (e) => { S.unlimited = e.target.checked; $('#stepsRow').classList.toggle('off', S.unlimited); save(); };
$('#setInstr').oninput = (e) => { S.instructions = e.target.value; save(); };
$('#setLoader').onchange = (e) => { S.loader = e.target.value; paintLoader(); save(); };
$('#setTheme').onchange = (e) => { S.theme = e.target.value; paintTheme(); save(); };
function paintTheme() {
  document.documentElement.dataset.theme = S.theme;
  field.rebuild();
}

// ── Memory: site notes ──
// { id, sites, content, enabled, created } in chrome.storage.local "memory".
let memory = [];
// What memory has given the current run: note ids and characters used.
let runMemory = null;
const saveMemory = () => chrome.storage.local.set({ memory }).catch(() => {});
async function loadMemory() {
  const { memory: saved } = await chrome.storage.local.get('memory');
  memory = Array.isArray(saved) ? saved : [];
}
function paintMemory() {
  const box = $('#memList');
  if (!box) return;
  box.innerHTML = '';
  for (const m of memory) {
    const row = el('div', 'mem' + (m.enabled === false ? ' off' : ''), `<div class="mem-body"><div class="mem-sites"></div><div class="mem-text"></div></div>
      <input type="checkbox" class="switch" aria-label="Use this note"${m.enabled === false ? '' : ' checked'}><button type="button" class="mem-del" title="Delete note" aria-label="Delete note">${fa('trash-can')}</button>`);
    row.querySelector('.mem-sites').textContent = m.sites.join(', ');
    row.querySelector('.mem-text').textContent = m.content;
    row.querySelector('.switch').onchange = (e) => { m.enabled = e.target.checked; row.classList.toggle('off', !m.enabled); saveMemory(); };
    row.querySelector('.mem-del').onclick = () => { memory = memory.filter((x) => x !== m); saveMemory(); paintMemory(); toast('Note deleted'); };
    box.appendChild(row);
  }
}
$('#memText').oninput = (e) => { $('#memCount').textContent = `${e.target.value.length}/${MEMORY_MAX_CHARS}`; };
$('#memForm').onsubmit = (e) => {
  e.preventDefault();
  const err = $('#memErr');
  const r = memory.length >= MEMORY_MAX_ENTRIES ? { error: `At most ${MEMORY_MAX_ENTRIES} notes. Delete one first.` } : validateNote({ content: $('#memText').value, sites: $('#memSites').value });
  err.textContent = r.error || '';
  err.hidden = !r.error;
  if (r.error) return;
  memory = [...memory, { id: newId(), ...r.entry, enabled: true, created: Date.now() }];
  saveMemory();
  paintMemory();
  $('#memText').value = ''; $('#memCount').textContent = `0/${MEMORY_MAX_CHARS}`;
  toast('Note saved');
};
// Site notes for a URL not yet given to this run, within the run's budget.
function memoryNow(url) {
  if (!runMemory) return null;
  const m = memoryFor(memory, url, { given: runMemory.given, budget: MEMORY_RUN_BUDGET - runMemory.used });
  if (!m.text) return null;
  m.ids.forEach((id) => runMemory.given.add(id));
  runMemory.used += m.used;
  return m;
}

// ── Context files ──
// { id, name, content, chars, always, created } in chrome.storage.local
// "contextFiles". context.js has the rules; this draws the paperclip menu, the
// pills above the composer and the list in Settings › Memory.
let contextFiles = [];
const saveContextFiles = () => chrome.storage.local.set({ contextFiles }).catch(() => {});
async function loadContextFiles() {
  const { contextFiles: saved } = await chrome.storage.local.get('contextFiles');
  contextFiles = Array.isArray(saved) ? saved.filter((f) => f && f.id && f.name && typeof f.content === 'string') : [];
  paintFiles();
}
const charCount = (n) => (n < 1000 ? `${n} chars` : `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k chars`);
function setChatFiles(next) {
  chatFiles = next;
  paintFiles();
  if (messages.length) saveThread();
}
function paintFiles() {
  const box = $('#files');
  if (box) {
    box.innerHTML = '';
    const on = activeFiles(contextFiles, chatFiles);
    box.hidden = !on.length;
    for (const f of on) {
      const pill = el('div', 'rule file', `${fa(f.always ? 'file-check' : 'file-lines')}<span></span>${f.always ? '' : `<button type="button" aria-label="Detach this file" title="Detach">${fa('xmark')}</button>`}`);
      pill.querySelector('span').textContent = f.name;
      pill.title = f.always ? `${f.name}: on for every chat (Settings › Memory)` : `${f.name}: attached to this chat`;
      pill.querySelector('button')?.addEventListener('click', () => { setChatFiles(chatFiles.filter((id) => id !== f.id)); toast(`Detached ${f.name}`); });
      box.appendChild(pill);
    }
    $('#attachBtn')?.classList.toggle('on', on.length > 0);
  }
  const list = $('#ctxList');
  if (!list) return;
  list.innerHTML = '';
  for (const f of contextFiles) {
    const row = el('div', 'mem ctx', `<div class="mem-body"><div class="mem-sites"></div><div class="mem-text"><b></b><span></span></div></div>
      <label class="ctx-every" title="Give it to every chat"><small>Every chat</small><input type="checkbox" class="switch" aria-label="Use in every chat"${f.always ? ' checked' : ''}></label>
      <button type="button" class="mem-del" title="Delete file" aria-label="Delete file">${fa('trash-can')}</button>`);
    row.querySelector('.mem-sites').textContent = charCount(f.content.length);
    row.querySelector('.mem-text b').textContent = f.name;
    row.querySelector('.mem-text span').textContent = fileSummary(f.content) ? ` · ${fileSummary(f.content)}` : '';
    row.querySelector('.switch').onchange = (e) => { f.always = e.target.checked; saveContextFiles(); paintFiles(); };
    row.querySelector('.mem-del').onclick = () => {
      contextFiles = contextFiles.filter((x) => x !== f);
      saveContextFiles();
      if (chatFiles.includes(f.id)) setChatFiles(chatFiles.filter((id) => id !== f.id)); else paintFiles();
      toast(`Deleted ${f.name}`);
    };
    list.appendChild(row);
  }
  $('#ctxCount').textContent = contextFiles.length ? `${contextFiles.length}/${CONTEXT_MAX_FILES}` : '';
}
// Reads picked or dropped files into the library. From the composer they are
// attached to this chat; from Settings they are on for every chat.
async function addContextFiles(list, { everyChat = false } = {}) {
  const errs = [], done = [];
  for (const file of list) {
    const content = file.size > CONTEXT_MAX_BYTES ? '' : await file.text().catch(() => '');
    const r = validateFile({ name: file.name, content, size: file.size }, contextFiles);
    if (r.error) { errs.push(r.error); continue; }
    let f = r.replaces && contextFiles.find((x) => x.id === r.replaces);
    if (f) Object.assign(f, r.entry, { updated: Date.now() }, everyChat ? { always: true } : {});
    else contextFiles = [...contextFiles, f = { id: newId(), ...r.entry, always: everyChat, created: Date.now() }];
    if (!everyChat && !f.always && !chatFiles.includes(f.id)) chatFiles = [...chatFiles, f.id];
    done.push(f.name);
  }
  if (done.length) {
    saveContextFiles();
    setChatFiles(chatFiles);
    toast(`${everyChat ? 'Added' : 'Attached'} ${done.length === 1 ? done[0] : `${done.length} files`}`);
  }
  if (everyChat) { const e = $('#ctxErr'); e.textContent = errs.join(' '); e.hidden = !errs.length; }
  else if (errs.length) toast(errs[0]);
}
const ctxInput = $('#ctxFile');
ctxInput.accept = CONTEXT_ACCEPT;
let ctxEveryChat = false;
function pickFiles(everyChat) { ctxEveryChat = everyChat; ctxInput.value = ''; ctxInput.click(); }
ctxInput.onchange = () => { if (ctxInput.files?.length) addContextFiles([...ctxInput.files], { everyChat: ctxEveryChat }); };
$('#ctxAdd').onclick = () => pickFiles(true);

// The paperclip: with nothing saved yet it opens the file picker; otherwise a
// menu to attach saved files to this chat, or upload another.
const attachMenu = $('#attachMenu');
const attachOpts = () => [...attachMenu.querySelectorAll('.mode-opt:not([aria-disabled="true"])')];
function openAttach(open = attachMenu.hidden) {
  if (open && !contextFiles.length) { pickFiles(false); return; }
  attachMenu.hidden = !open;
  $('#attachBtn').setAttribute('aria-expanded', String(open));
  if (!open) return;
  attachMenu.innerHTML = '';
  for (const f of contextFiles) {
    const on = f.always || chatFiles.includes(f.id);
    const o = el('button', 'mode-opt', `${fa('file-lines')}<span><b></b><small></small></span><i class="ck fa-sharp fa-regular fa-check" aria-hidden="true"></i>`);
    o.type = 'button';
    o.setAttribute('role', 'menuitemcheckbox');
    o.setAttribute('aria-checked', String(on));
    o.querySelector('b').textContent = f.name;
    o.querySelector('small').textContent = f.always ? 'On for every chat' : `${charCount(f.content.length)}${fileSummary(f.content) ? ` · ${fileSummary(f.content)}` : ''}`;
    if (f.always) o.setAttribute('aria-disabled', 'true');
    o.dataset.id = f.id;
    attachMenu.appendChild(o);
  }
  const up = el('button', 'mode-opt', `${fa('arrow-up-from-bracket')}<span><b>Upload a file…</b><small>Markdown or text, e.g. a guide to how you write</small></span>`);
  up.type = 'button';
  up.setAttribute('role', 'menuitem');
  up.dataset.upload = '1';
  attachMenu.appendChild(up);
  attachOpts()[0]?.focus();
}
$('#attachBtn').onclick = (e) => { e.stopPropagation(); openAttach(); };
attachMenu.onclick = (e) => {
  e.stopPropagation();
  const o = e.target.closest('.mode-opt');
  if (!o || o.getAttribute('aria-disabled') === 'true') return;
  if (o.dataset.upload) { openAttach(false); pickFiles(false); return; }
  const f = contextFiles.find((x) => x.id === o.dataset.id);
  if (!f) return;
  const on = !chatFiles.includes(f.id);
  setChatFiles(on ? [...chatFiles, f.id] : chatFiles.filter((id) => id !== f.id));
  o.setAttribute('aria-checked', String(on));
};
attachMenu.onkeydown = (e) => {
  const opts = attachOpts();
  const i = opts.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    opts[(i + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length].focus();
  } else if (e.key === 'Escape') {
    e.stopPropagation();
    openAttach(false);
    $('#attachBtn').focus();
  } else if (e.key === 'Tab') openAttach(false);
};
document.addEventListener('click', (e) => {
  if (!attachMenu.hidden && !e.target.closest('#attachMenu')) openAttach(false);
});
// A file dropped anywhere on the panel is attached to this chat (in Settings:
// added for every chat), rather than the panel navigating away to show it.
{
  const box = $('#composer');
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  document.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); box.classList.add('drop'); });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) box.classList.remove('drop'); });
  document.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    box.classList.remove('drop');
    addContextFiles([...e.dataTransfer.files], { everyChat: !!e.target.closest?.('#settings') });
  });
}

// ── Expert consult ──
function paintConsult() {
  const c = S.consult;
  const on = $('#setConsult');
  if (!on) return;
  on.checked = !!c.enabled;
  $('#consultRows').classList.toggle('off', !c.enabled);
  $('#setConsultIcon').innerHTML = providerIcon(c.model || c.backend);
  const where = c.backend === OPENROUTER ? '' : `${BACKENDS[c.backend]?.name || c.backend} · `;
  $('#setConsultModel').textContent = c.model ? `${where}${c.model}` : 'Not chosen';
  $('#setConsultEffort').value = c.effort;
  $('#setConsultMax').value = c.maxCalls;
  const warn = $('#consultWarn');
  warn.textContent = !c.enabled ? '' : !c.model ? 'Choose an expert model.' : !isConnected(c.backend) ? `${BACKENDS[c.backend]?.name} isn’t connected, so consult is off until it is.` : '';
  warn.hidden = !warn.textContent;
  paintPrices();
}
$('#setConsult').onchange = (e) => {
  S.consult = { ...S.consult, enabled: e.target.checked };
  if (S.consult.enabled && !isConnected(S.consult.backend)) {
    // Land on the strongest model the connected providers can reach.
    if (isConnected('anthropic')) S.consult = { ...S.consult, backend: 'anthropic', model: 'claude-sonnet-5-5' };
    else if (isConnected(OPENROUTER)) S.consult = { ...S.consult, backend: OPENROUTER, model: 'anthropic/claude-sonnet-5.5' };
    else if (!anyConnected()) { S.consult = { ...S.consult, enabled: false }; toast('Connect a provider first'); openProviders(); }
  }
  save();
  paintConsult();
};
$('#setConsultModelBtn').onclick = () => openPicker('consult');
$('#setConsultEffort').onchange = (e) => { S.consult = { ...S.consult, effort: e.target.value }; save(); paintEffort(); };
$('#setConsultMax').onchange = (e) => {
  const n = Math.max(1, Math.min(50, Math.round(+e.target.value) || DEFAULT_MAX_CALLS));
  e.target.value = n;
  S.consult = { ...S.consult, maxCalls: n };
  save();
};

// Prices for models no catalog knows. OpenRouter reports its own cost, so only
// direct providers get fields. Typed prices are USD per million tokens.
function paintPrices() {
  const box = $('#priceList');
  if (!box) return;
  box.innerHTML = '';
  const rows = [['Main', S.backend, S.model]];
  if (S.consult.enabled && S.consult.model) rows.push(['Expert', S.consult.backend, S.consult.model]);
  const direct = rows.filter(([, b]) => b !== OPENROUTER);
  $('#priceBox').hidden = !direct.length;
  for (const [role, backend, model] of direct) {
    const p = priceOf(backend, model);
    const key = priceKey(backend, model);
    const ov = S.prices[key];
    const per = (v) => (v == null ? '' : +(v * 1e6).toFixed(4));
    const note = ov ? 'Using your price.' : p ? 'From the catalog. Type a price to override.' : 'No price known: cost counts as $0 until you add one.';
    const row = el('div', 'price-row', `<div class="price-name"><b>${esc(role)}</b><small>${esc(modelName(model, backend))}</small></div>
      <label>in<input class="num pr-in" type="number" min="0" step="any" inputmode="decimal" placeholder="${p ? per(p.in) : '0.00'}" value="${ov ? ov[0] : ''}"></label>
      <label>out<input class="num pr-out" type="number" min="0" step="any" inputmode="decimal" placeholder="${p ? per(p.out) : '0.00'}" value="${ov ? ov[1] : ''}"></label>
      <small class="price-note">${esc(note)} USD per million tokens.</small>`);
    const [pin, pout] = [row.querySelector('.pr-in'), row.querySelector('.pr-out')];
    const commit = () => {
      const a = pin.value.trim(), b = pout.value.trim();
      const next = { ...S.prices };
      if (a === '' && b === '') delete next[key];
      else if (a !== '' && b !== '' && +a >= 0 && +b >= 0) next[key] = [+a, +b];
      else return;
      S.prices = next;
      save();
    };
    pin.oninput = commit;
    pout.oninput = commit;
    box.appendChild(row);
  }
}

// ── Providers ──
function paintProviderSummary() {
  const on = BACKEND_IDS.filter(isConnected);
  $('#setProviders').textContent = on.length ? on.map(shortName).join(', ') : 'None connected';
}
function openProviders() {
  $('#onboard').hidden = true;
  renderProviders();
  openSheet('#providers');
}
function renderProviders() {
  const box = $('#provList');
  const keep = box.scrollTop;
  box.innerHTML = '';
  for (const id of BACKEND_IDS) box.appendChild(providerCard(id));
  box.scrollTop = keep;
}
function providerCard(id) {
  const b = BACKENDS[id];
  const on = isConnected(id);
  const saved = S.keys[id];
  const card = el('div', 'prov-card' + (on ? ' on' : ''));
  card.innerHTML = `<div class="prov-top"><span class="set-prov">${providerIcon(id)}</span>
      <div class="prov-id"><b>${esc(b.name)}</b><small>${esc(b.blurb)}</small></div>
      <span class="prov-state">${on ? 'Connected' : ''}</span></div>
    <div class="prov-form">
      <div class="field"><i class="fa-sharp fa-regular fa-key" aria-hidden="true"></i><input class="pk" type="password" autocomplete="off" spellcheck="false" aria-label="${esc(b.name)} API key" placeholder="${saved ? `${esc(saved.slice(0, 6))}…${esc(saved.slice(-4))}  (saved)` : esc(b.keyHint)}"></div>
      <details class="prov-adv"${b.editableBase ? ' open' : ''}><summary>Base URL${b.editableBase ? '' : ' (optional)'}</summary>
        <input class="pb" type="text" spellcheck="false" autocomplete="off" aria-label="${esc(b.name)} base URL" placeholder="${esc(b.base || 'https://your-server/v1')}" value="${esc(S.bases[id] || '')}"></details>
      <div class="prov-acts"></div>
      <p class="prov-err"></p>
    </div>`;
  const acts = card.querySelector('.prov-acts');
  const err = card.querySelector('.prov-err');
  const say = (t) => { err.textContent = t; };
  const connect = el('button', 'btn ghost sm', `<span>${on ? 'Update' : 'Connect'}</span><i class="spin"></i>`);
  connect.type = 'button';
  acts.appendChild(connect);
  if (b.keyUrl) {
    const get = el('a', 'btn ghost sm', 'Get a key ↗');
    Object.assign(get, { href: b.keyUrl, target: '_blank', rel: 'noopener' });
    acts.appendChild(get);
  }
  if (on) {
    const drop = el('button', 'btn ghost sm danger', 'Disconnect');
    drop.type = 'button';
    drop.onclick = async () => {
      if (!drop.classList.contains('confirm')) {
        drop.classList.add('confirm'); drop.textContent = 'Sure?';
        setTimeout(() => { if (drop.isConnected) { drop.classList.remove('confirm'); drop.textContent = 'Disconnect'; } }, 2500);
        return;
      }
      const keys = { ...S.keys }, bases = { ...S.bases };
      delete keys[id]; delete bases[id];
      S.keys = keys; S.bases = bases;
      delete backendModels[id];
      chrome.storage.local.remove('bm:' + id).catch(() => {});
      save();
      paintProviderSummary(); paintModel(); renderProviders();
      toast(`${shortName(id)} disconnected`);
    };
    acts.appendChild(drop);
  }
  connect.onclick = async () => {
    const key = card.querySelector('.pk').value.trim() || saved || '';
    const base = card.querySelector('.pb').value.trim().replace(/\/+$/, '');
    say('');
    if (!key && !(id === 'custom' && base)) { say('Paste an API key.'); return; }
    const trial = backendOf(id, { keys: { [id]: key }, bases: { ...S.bases, [id]: base } });
    if (!trial.base) { say('Set the base URL.'); return; }
    connect.classList.add('loading');
    try { await checkBackend(trial); }
    catch (e) { say(e.message); field.at(connect, 'fail'); connect.classList.remove('loading'); return; }
    connect.classList.remove('loading');
    const bases = { ...S.bases };
    if (base && base !== b.base) bases[id] = base; else delete bases[id];
    S.keys = { ...S.keys, [id]: key };
    S.bases = bases;
    delete backendModels[id];
    chrome.storage.local.remove('bm:' + id).catch(() => {});
    // First provider connected: make it the main one.
    let pickMain = false;
    if (!isConnected(S.backend) || S.backend === id && !S.model) {
      S.backend = id;
      S.model = b.suggest?.[0] || '';
      pickMain = !S.model;
    }
    save();
    paintProviderSummary(); paintModel(); renderProviders();
    field.at(connect, 'done');
    toast(`${shortName(id)} connected`);
    if (pickMain) { closeSheets(true); openPicker('main'); }
  };
  return card;
}
$('#setProvBtn').onclick = () => openProviders();

// How many chats are saved and how much room they take.
async function paintStorage() {
  const { chats = [] } = await chrome.storage.local.get('chats');
  let size = '';
  try {
    const bytes = await chrome.storage.local.getBytesInUse(null);
    size = bytes >= 1048576 ? ` · ${(bytes / 1048576).toFixed(1)} MB` : ` · ${Math.max(1, Math.round(bytes / 1024))} KB`;
  } catch {}
  $('#setChats').textContent = chats.length ? `${chats.length} chat${chats.length === 1 ? '' : 's'} saved on this device${size}` : 'Nothing saved yet';
  $('#clearChats').disabled = !chats.length;
}
const clearBtn = $('#clearChats');
clearBtn.onclick = async () => {
  if (!clearBtn.classList.contains('confirm')) {
    clearBtn.classList.add('confirm'); clearBtn.textContent = 'Sure?';
    setTimeout(() => { if (clearBtn.classList.contains('confirm')) { clearBtn.classList.remove('confirm'); clearBtn.textContent = 'Delete all'; } }, 2500);
    return;
  }
  clearBtn.classList.remove('confirm'); clearBtn.textContent = 'Delete all';
  await halt();
  const { chats = [] } = await chrome.storage.local.get('chats');
  await chrome.storage.local.remove(['chats', 'prompts', ...chats.map((c) => 'chat:' + c.id)]);
  recall.list = []; recall.i = -1;
  await newChat();
  paintStorage();
  toast(`Deleted ${chats.length} chat${chats.length === 1 ? '' : 's'}`);
};

// Shortcut list, using the browser's own binding for opening the panel (people can change it).
async function paintKeys() {
  let open = keyCombo('Mod', 'Shift', 'Y');
  try {
    const cmd = (await chrome.commands.getAll()).find((c) => c.name === '_execute_action' || c.name === '_execute_sidebar_action');
    if (cmd) open = cmd.shortcut ? (MAC ? cmd.shortcut.replace(/Command|MacCtrl/g, (m) => (m === 'Command' ? '⌘' : '⌃')).replace('Shift', '⇧').replace('Alt', '⌥').replace(/\+/g, '') : cmd.shortcut) : 'Not set';
  } catch {}
  const rows = [
    [open, FIREFOX ? 'Show or hide the sidebar' : 'Open the panel'],
    ['⏎', 'Send'], [MAC ? '⇧⏎' : 'Shift+⏎', 'New line'], ['↑ ↓', 'Earlier prompts'],
    ['Esc', 'Stop the agent, or close a sheet'], [keyCombo('Mod', 'Shift', 'O'), 'New chat'],
    ['/', 'Commands: new chat, model, tab access, history, export, settings'],
    ['/pin', 'Pin a rule for this chat'], ['/unpin', 'Remove one (number, words, or all)'], ['/rules', 'Show the pinned rules'],
    ['/attach', 'Attach a file (style guide, notes) to this chat'],
  ];
  // "⌘⇧O" → one key cap per symbol; "Ctrl+Shift+O", "↑ ↓" → one per part.
  const kbd = (k) => {
    if (k === 'Not set') return `<span>${k}</span>`;
    if (k.startsWith('/')) return `<kbd>${esc(k)}</kbd>`;
    const caps = /[+ ]/.test(k) || /^[A-Za-z]{2,}$/.test(k) ? k.split(/\+| /) : [...k];
    return caps.map((c) => `<kbd>${esc(c)}</kbd>`).join('');
  };
  $('#keyList').innerHTML = rows.map(([k, what]) => `<dt>${kbd(k)}</dt><dd>${esc(what)}</dd>`).join('');
}
// Line or text (ASCII meter) loader in the composer while the agent works.
function paintLoader() { document.body.dataset.loader = S.loader; }
// Onboarding
function showOnboard() {
  closeSheets(true);
  scrim.classList.remove('show');
  $('#onboard').hidden = false;
  $('#obErr').textContent = '';
  setTimeout(() => $('#obKey').focus(), 50);
}
$('#obReveal').onclick = () => {
  const k = $('#obKey'), b = $('#obReveal'), show = k.type === 'password';
  k.type = show ? 'text' : 'password';
  b.setAttribute('aria-pressed', String(show));
  b.title = show ? 'Hide key' : 'Show key';
  b.setAttribute('aria-label', b.title);
  b.innerHTML = fa(show ? 'eye-slash' : 'eye');
  k.focus();
};
$('#obOther').onclick = () => openProviders();
$('#obForm').onsubmit = async (e) => {
  e.preventDefault();
  const key = $('#obKey').value.trim();
  const btn = $('#obGo');
  const err = $('#obErr');
  const card = $('.ob-card');
  err.textContent = '';
  if (!key) { card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake'); return; }
  btn.classList.add('loading');
  try {
    await checkBackend(backendOf(OPENROUTER, { keys: { [OPENROUTER]: key } }));
    S.keys = { ...S.keys, [OPENROUTER]: key };
    if (S.backend !== OPENROUTER) { S.backend = OPENROUTER; S.model = DEFAULTS.model; }
    save();
    paintModel();
    field.at(btn, 'done');
    const ob = $('#onboard');
    ob.style.transition = 'opacity .3s ease, transform .35s cubic-bezier(.2,.8,.2,1)';
    ob.style.opacity = '0'; ob.style.transform = 'scale(1.02)';
    setTimeout(() => { ob.hidden = true; ob.style.cssText = ''; $('#obKey').value = ''; $('#obKey').type = 'password'; input.focus(); }, 320);
  } catch (ex) {
    err.textContent = ex.message;
    field.at(btn, 'fail');
    card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
  } finally {
    btn.classList.remove('loading');
  }
};

// ── Boot ──
(async () => {
  const [{ settings, thread: legacy, currentChat }, win] = await Promise.all([
    chrome.storage.local.get(['settings', 'thread', 'currentChat']),
    chrome.windows.getCurrent(),
  ]);
  S = { ...DEFAULTS, ...(settings || {}) };
  // Settings written before providers existed kept one OpenRouter key in apiKey.
  S.keys = { ...(settings?.keys || {}) };
  if (settings?.apiKey && !S.keys[OPENROUTER]) S.keys[OPENROUTER] = settings.apiKey;
  delete S.apiKey;
  S.bases = { ...(settings?.bases || {}) };
  S.prices = { ...(settings?.prices || {}) };
  S.consult = { ...DEFAULTS.consult, ...(settings?.consult || {}) };
  if (!BACKENDS[S.backend]) S.backend = OPENROUTER;
  paintLoader();
  paintTheme();
  paintKeys();
  $('#ver').textContent = 'v' + VERSION;
  $('#newBtn').title = `New chat (${keyCombo('Mod', 'Shift', 'O')})`;
  if ((settings?.v || 1) < 2) S.trusted = true;
  // 40 rounds was the old default and cut long tasks off mid-way.
  if ((settings?.v || 1) < 3 && S.maxSteps === 40) S.maxSteps = 100;
  if (S.v !== DEFAULTS.v) { S.v = DEFAULTS.v; save(); }
  agent.windowId = win.id;
  const [active] = await chrome.tabs.query({ active: true, windowId: win.id });
  activeTabId = active?.id ?? null;
  agent.tabId = activeTabId;
  if (!MODES[S.mode]) S.mode = 'full';
  agent.follow = S.mode === 'monitor';
  if (S.mode === 'tab' && activeTabId != null) await setLockedTab(activeTabId);
  if (currentChat) loadChat((await chrome.storage.local.get('chat:' + currentChat))['chat:' + currentChat]);
  else if (Array.isArray(legacy) && legacy.length) {
    loadChat({ messages: legacy });
    await saveThread();
  }
  chrome.storage.local.remove('thread');
  paintModel();
  paintMode();
  refreshTab();
  replay();
  loadStats();
  loadMemory();
  loadContextFiles();
  loadModels();
  if (!anyConnected()) showOnboard();
  else input.focus();
  updateSend();
})();
