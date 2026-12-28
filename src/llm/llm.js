// Streaming model client. Speaks the OpenAI chat-completions protocol (OpenRouter
// and every OpenAI-compatible provider) and Anthropic's Messages protocol, and
// hands the rest of the panel one message shape either way.
import { BACKENDS, OPENROUTER, backendOf, normUsage } from './backends.js';
import { toAnthropic, anthropicParser } from './anthropic.js';
import { encodeBody } from './wire.js';

const OR_HEADERS = { 'HTTP-Referer': 'https://github.com/beckettclarke/TuffAgent', 'X-Title': 'TuffAgent' };
// Providers send keep-alive comments while a model thinks, so this long a
// silence means the stream is dead, not slow.
const IDLE_MS = 120000;
// Generation speed is only trusted over a stretch long enough to time: a reply that
// arrives in one burst, or a handful of tokens, says nothing about the provider.
const MIN_GEN_MS = 150, MIN_GEN_TOKENS = 8;
// A provider that queues a request can sit for many times its usual wait before the
// first token while still sending keep-alives, so the idle timer never fires.
// Past this many times the run's typical wait (within these bounds) the request
// is resent: a fresh one is usually served at normal speed.
const SLOW_FACTOR = 3, SLOW_FLOOR_MS = 6000, SLOW_CAP_MS = 60000, SLOW_MIN_SAMPLES = 3, SLOW_WINDOW = 12;
// Images take the provider longer to encode before the first token: a higher floor.
const SLOW_IMAGE_FLOOR_MS = 15000, SLOW_PER_IMAGE_MS = 3000;
// When every recent first-token time is the host's own (the model streams its
// reasoning, or does none), a long wait is queueing and not thinking done out of
// sight, so the floors can sit closer to what a healthy host takes (first
// tokens within 0.3–3.5 s in the runs this was set from).
const HONEST_FLOOR_MS = 4000, HONEST_IMAGE_FLOOR_MS = 8000, HONEST_PER_IMAGE_MS = 2000;
// A run's first replies have nothing of their own to be compared with: the model's
// usual wait from earlier runs stands in, more loosely, since nothing is in the
// prompt cache yet. First replies took 0.4–1.8 s in 19 of 20 logged runs, and 25 s
// in the other, which sat through it.
const FIRST_FACTOR = 6, FIRST_FLOOR_MS = 8000;
// Reasoning counts this small that never streamed are no thinking worth the name:
// providers report 1 for a reply with none, and one such reply in the window kept a
// run's limit at the 18 s floor, so a 13 s stall went uncut.
export const HIDDEN_THOUGHT_MAX = 16;
// Was a reply's first-token wait the host's own? Yes when its reasoning streamed,
// or it reported (next to) none. A provider that reports nothing may have been thinking.
export const honestWait = ({ streamed = false, thought } = {}) => !!streamed || (thought != null && +thought <= HIDDEN_THOUGHT_MAX);

// Which first-token times a request is compared with: one with screenshots, or
// at a higher effort, starts slower than a text-only Minimal call, so a baseline
// from the fast ones would cut healthy slow ones.
export const requestClass = ({ images = 0, effort = '' } = {}) => `${images > 0 ? 'img' : 'txt'}:${effort || 'auto'}`;

/**
 * How long to wait for a reply's first token before resending, from the run's
 * recent first-token times of the same request class (samples are numbers, or
 * { ms, cls, honest }). Until there are enough samples of the class to know what
 * normal looks like, usual decides: the model's typical wait in earlier runs, or 0
 * for no limit, since a slow-thinking model can take a while (only waits that were
 * the host's own are stored, so a model that thinks out of sight has none).
 * honest: that reply's wait was the host's alone (see HONEST_FLOOR_MS).
 */
export function firstTokenLimit(samples = [], req = null, usual = 0) {
  const cls = req ? requestClass(req) : null;
  const all = samples.map((v) => (typeof v === 'number' ? { ms: v, cls: null } : v)).filter((v) => v.ms > 0);
  let mine = all.filter((v) => !cls || v.cls === cls).slice(-SLOW_WINDOW);
  // Too few of its own class (the reasoning level just changed): the same kind of
  // request at other levels stands in, if each of those waits was the host's own,
  // since then the level never showed in the wait. One run's first medium call
  // after eight low ones waited 23 s for a host that usually took 1 s.
  if (mine.length < SLOW_MIN_SAMPLES && cls) {
    const kind = cls.split(':')[0];
    const near = all.filter((v) => String(v.cls || '').split(':')[0] === kind).slice(-SLOW_WINDOW);
    if (near.length >= SLOW_MIN_SAMPLES && near.every((v) => v.honest === true)) mine = near;
  }
  if (mine.length < SLOW_MIN_SAMPLES) {
    // A run whose own replies showed hidden thinking is not held to other runs' waits.
    if (!(usual > 0) || all.some((v) => v.honest === false)) return 0;
    return Math.round(Math.min(SLOW_CAP_MS, Math.max(FIRST_FLOOR_MS, usual * FIRST_FACTOR) + HONEST_PER_IMAGE_MS * (req?.images || 0)));
  }
  const recent = mine.map((v) => v.ms).sort((a, b) => a - b);
  const mid = recent.length >> 1;
  const median = recent.length % 2 ? recent[mid] : (recent[mid - 1] + recent[mid]) / 2;
  const honest = mine.every((v) => v.honest === true);
  const text = honest ? HONEST_FLOOR_MS : SLOW_FLOOR_MS;
  const floor = req?.images > 0
    ? Math.max(text, (honest ? HONEST_IMAGE_FLOOR_MS : SLOW_IMAGE_FLOOR_MS) + (honest ? HONEST_PER_IMAGE_MS : SLOW_PER_IMAGE_MS) * req.images)
    : text;
  return Math.round(Math.min(SLOW_CAP_MS, Math.max(floor, median * SLOW_FACTOR)));
}

// Does this stream event carry model output (text, reasoning or tool arguments)?
// The final usage chunk and keep-alives do not.
function carriesOutput(j) {
  if (j.type === 'content_block_delta') return true;
  const d = j.choices?.[0]?.delta;
  return !!d && !!(d.content || d.reasoning || d.reasoning_content || d.tool_calls?.length || d.reasoning_details?.length);
}

/**
 * How fast the provider produced a reply: output tokens over the time between its
 * first and last streamed piece, so waiting for the first token (queueing, prompt
 * processing) and anything after the stream ends are left out. Reasoning that never
 * streamed is taken off the count, because its time was spent before the first
 * visible piece. Returns { tok, ms } or null when the call was too short to time.
 */
export function genSpeed(usage, { first, last, reasoned = true } = {}) {
  if (!usage || !first || !last) return null;
  const ms = last - first;
  const hidden = reasoned ? 0 : +(usage.completion_tokens_details?.reasoning_tokens ?? usage.reasoning_tokens ?? 0) || 0;
  // The first token marks the start of the window, so n tokens span n - 1 intervals.
  const tok = (usage.completion_tokens || 0) - hidden - 1;
  return ms >= MIN_GEN_MS && tok >= MIN_GEN_TOKENS ? { tok, ms } : null;
}

// A tool call the model wrote out as text instead of making it. DeepSeek models
// sometimes emit their DSML call markup as the reply; taken as the answer, the
// run would end without the action. Fullwidth-bar tags never occur in prose;
// the ASCII form counts only at the very start (crazyAgent's rule).
export const leakedToolCall = (text) => typeof text === 'string'
  && (/<\/?｜\s*DSML\s*｜\s*(?:calls|invoke|function_calls|parameter)\b/.test(text) || /^\s*<\/?\|\s*DSML\s*\|/.test(text)
    || /<｜tool▁calls?▁begin｜>|<｜tool▁call▁begin｜>/.test(text));

// The same test while a reply streams. The text so far arrives whole with every
// piece, and testing (or even slicing) all of it each time copies a long answer
// over and over: only the new piece is read, behind enough of what came before
// to cover a tag split across pieces. Call with (text so far, new piece).
const LEAK_ANYWHERE = /<\/?｜\s*DSML\s*｜\s*(?:calls|invoke|function_calls|parameter)\b|<｜tool▁calls?▁begin｜>|<｜tool▁call▁begin｜>/;
const LEAK_AT_START = /^\s*<\/?\|\s*DSML\s*\|/;
export function leakScanner() {
  let tail = '', head = '', opening = true, seen = 0;
  return (text, piece) => {
    if (typeof text !== 'string') return false;
    // No piece given: what is new since the last call, taken from the whole.
    if (typeof piece !== 'string') piece = text.slice(seen);
    seen = text.length;
    const probe = tail + piece;
    tail = probe.slice(-64);
    if (LEAK_ANYWHERE.test(probe)) return true;
    if (!opening) return false;
    head += piece;
    if (LEAK_AT_START.test(head)) return true;
    // Past its first words a reply can no longer open with the tag.
    if (head.length > 64 && head.trimStart().length > 24) { opening = false; head = ''; }
    return false;
  };
}

// Rate limits, overloaded providers, dropped connections and stalled streams
// are worth retrying. A prompt over the context window is flagged separately:
// the caller has to shrink it, not resend it. So is a request over a
// tokens-per-minute or size limit: the same one can never fit.
const OVERFLOW = /context.{0,24}(length|window|limit|size)|maximum context|maximum prompt length|too many (input )?tokens|prompt is too long|reduce the length|input.{0,24}too (long|large)|token count.{0,40}exceeds|exceed(?:s|ed)? (?:the )?model token limit|range of input length|request too large|request_too_large/i;
// Out of credit or over a monthly cap: waiting does not bring it back.
const QUOTA = /insufficient_quota|exceeded your current quota|insufficient (?:credits?|balance|funds)|credit balance is too low|billing hard limit/i;
// The provider asked for a wait this long or longer: the retries would all land inside it.
export const RETRY_AFTER_MAX_S = 120;
export function apiError(message, { status = 0, retryAfter = 0, partial, slowStart = false, leaked = false, overflow = false } = {}) {
  const e = new Error(message);
  e.status = status;
  if (slowStart) e.slowStart = true;
  if (leaked) e.leaked = true;
  e.overflow = overflow || OVERFLOW.test(message);
  e.transport = !status && !slowStart && !leaked && !e.overflow;
  // "Please try again in 7m12s" / "in 1.5s" when no header said so.
  if (!retryAfter && status === 429) retryAfter = waitIn(message);
  e.retriable = !e.overflow && (!status || [408, 409, 425, 429].includes(status) || status >= 500)
    && !(status === 429 && QUOTA.test(message)) && !(retryAfter > RETRY_AFTER_MAX_S);
  e.retryAfter = retryAfter;
  if (partial) e.partial = partial;
  return e;
}
function waitIn(message) {
  const m = /try again in\s+(?:(\d+)h)?\s*(?:(\d+)m(?!s))?\s*(?:([\d.]+)\s*(ms|s)\b)?/i.exec(String(message));
  if (!m || (m[1] == null && m[2] == null && m[3] == null)) return 0;
  return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (m[3] ? (m[4] === 'ms' ? +m[3] / 1000 : +m[3]) : 0);
}
// Seconds to wait from a refusal's headers: Retry-After as seconds or a date, or
// OpenAI's retry-after-ms.
export function retryAfterOf(headers) {
  const get = (k) => { try { return headers?.get?.(k) ?? null; } catch { return null; } };
  const ms = +get('retry-after-ms');
  if (ms > 0) return ms / 1000;
  const v = get('retry-after');
  if (v == null || v === '') return 0;
  if (Number.isFinite(+v)) return Math.max(0, +v);
  const at = Date.parse(v);
  return Number.isFinite(at) ? Math.max(0, (at - Date.now()) / 1000) : 0;
}
// A provider's own name for what went wrong, as the HTTP status that class has
// (an error inside a stream carries no status of its own).
const CODE_STATUS = {
  rate_limit_exceeded: 429, rate_limit_error: 429, overloaded_error: 529, overloaded: 529, server_error: 500, internal_server_error: 500, api_error: 500,
  timeout: 408, insufficient_quota: 402, context_length_exceeded: 400, invalid_request_error: 400, invalid_prompt: 400,
  content_filter: 403, content_policy_violation: 403, refusal: 403, authentication_error: 401, permission_error: 403, not_found_error: 404, model_not_found: 404,
};
export function streamErrorStatus(error = {}) {
  if (+error.code > 0) return +error.code;
  for (const k of [error.code, error.metadata?.error_type, error.type]) if (CODE_STATUS[k] != null) return CODE_STATUS[k];
  return 0;
}

const orBackend = (apiKey) => backendOf(OPENROUTER, { keys: { [OPENROUTER]: apiKey } });

// ── Requests ──
function authHeaders(be) {
  if (be.kind === 'anthropic') {
    return { 'x-api-key': be.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
  }
  return { ...(be.key ? { Authorization: `Bearer ${be.key}` } : {}), ...(be.id === OPENROUTER ? OR_HEADERS : {}) };
}

// Gemini refuses a history whose tool calls lost their signature (it is on the first call of a
// reply). One made by another model, before the chat or the run moved here, never had one: Google's
// stand-in says so (aistudio.google.com/docs/thought-signatures). Other providers don't know the field.
const NO_SIGNATURE = { google: { thought_signature: 'skip_thought_signature_validator' } };
const signedCalls = (calls, signs) => calls.map((c, i) => {
  if (signs) return i || c.extra_content?.google?.thought_signature ? c : { ...c, extra_content: NO_SIGNATURE };
  if (!c.extra_content) return c;
  const { extra_content, ...rest } = c;
  return rest;
});
// Qwen's levels are how many tokens it may think; High is its own limit.
const THINKING_BUDGET = { minimal: 1024, low: 2048, medium: 8192 };

// The panel builds one OpenRouter-flavoured body; direct providers get only
// the parts they accept.
function openaiBody(be, body) {
  const b = { ...body, stream: true };
  if (be.id === OPENROUTER) {
    // reasoning_content belongs to other providers' histories; OpenRouter has reasoning_details.
    if (b.messages?.some((m) => m.reasoning_content != null)) b.messages = b.messages.map(({ reasoning_content, ...m }) => m);
    return b;
  }
  delete b.usage;
  delete b.provider;
  delete b.session_id;
  b.stream_options = { include_usage: true };
  const effort = b.reasoning?.effort;
  delete b.reasoning;
  // The top level is "max" on OpenRouter; a backend whose own top is named otherwise says so (effortMax).
  // Backends that cannot turn reasoning off map "none" up to effortMin instead of triggering a 400.
  if (effort && effort !== 'auto' && be.effort === 'reasoning_effort') {
    b.reasoning_effort = effort === 'max' ? (be.effortMax || 'xhigh') : effort === 'none' && be.effortMin ? be.effortMin : effort;
  }
  if (effort && effort !== 'auto' && be.effort === 'enable_thinking') {
    // A thinking-only model wants the switch left out; the panel never asks one for "none".
    b.enable_thinking = effort !== 'none';
    if (THINKING_BUDGET[effort]) b.thinking_budget = THINKING_BUDGET[effort];
  }
  if (be.noParallel) delete b.parallel_tool_calls;
  if (be.maxParam && be.maxParam !== 'max_tokens' && b.max_tokens != null) { b[be.maxParam] = b.max_tokens; delete b.max_tokens; }
  b.messages = (b.messages || []).map((m) => {
    if (m.role !== 'assistant') return m;
    const { reasoning_details, reasoning_content, ...rest } = m;
    if (rest.tool_calls?.length && be.id !== 'custom') rest.tool_calls = signedCalls(rest.tool_calls, be.signsCalls);
    // Thinking models that need their reasoning back on tool-call turns.
    return be.echoReasoning && reasoning_content && m.tool_calls?.length ? { ...rest, reasoning_content } : rest;
  });
  return b;
}

function request(be, body) {
  const built = be.kind === 'anthropic'
    ? { url: `${be.base}/messages`, payload: toAnthropic(body) }
    : { url: `${be.base}/chat/completions`, payload: openaiBody(be, body) };
  applyRefusal(built.payload, refusals.get(refusalKey(be, body?.model)));
  return built;
}

// ── What a provider would not take ──
// Fields the engine adds on its own account (hints and accounting, never the
// user's choices). A provider that answers 400 naming one gets the request again
// without it, and the rest of the session's requests to that model leave it out.
// reasoning_effort is here for the backends that are sent it on the strength of
// their documentation: refused, the model runs at its own default, as before.
const OPTIONAL_FIELDS = ['parallel_tool_calls', 'stream_options', 'session_id', 'reasoning_effort', 'thinking_budget', 'enable_thinking'];
const OUTPUT_LIMITS = ['max_tokens', 'max_completion_tokens'];
const NOT_TAKEN = /unrecognized|unknown|unsupported|not supported|unexpected|not permitted|not allowed|extra (?:inputs?|fields?|param)|invalid (?:param|argument|field)|does(?:n't| not) support/i;
const refusals = new Map(); // backend + model → { drop: Set, rename: [from, to] | null, max: number }
const refusalKey = (be, model) => `${be.id}|${be.base}|${model || ''}`;
export const forgetRefusals = () => refusals.clear();
const named = (msg, field) => new RegExp(`(?:^|[^a-z_])${field}(?:[^a-z_]|$)`, 'i').test(msg);

/**
 * What to change in a refused request so it can go again, or null when the refusal
 * is not about something the engine may change: { drop } an optional field,
 * { rename: [from, to] } the output limit's other spelling, or { max } a lower
 * output limit the provider named.
 */
export function refusalFix(payload, err, be = null) {
  if (!payload || ![400, 422].includes(err?.status)) return null;
  const msg = String(err.message || '');
  for (const f of OPTIONAL_FIELDS) if (payload[f] !== undefined && named(msg, f)) return { drop: f };
  // The expert's thinking summary (consult.js) is only for show: never worth a failed call.
  if (payload.reasoning?.summary && /summar(?:y|ies)/i.test(msg)) return { drop: 'reasoning.summary' };
  const limit = OUTPUT_LIMITS.find((f) => payload[f] != null);
  if (!limit) return null;
  // Claude's API knows one spelling (its error may name the other field all the same).
  const other = be?.kind === 'anthropic' ? null : OUTPUT_LIMITS.find((f) => f !== limit);
  const sent = +payload[limit];
  const num = (v) => +String(v).replace(/,/g, '');
  // "(1808 in the messages, 8192 in the completion)" against a window of 8192:
  // the reply's share is what doesn't fit, and a shorter history would not help.
  const split = /(\d[\d,]*)\s+(?:in|of)\s+(?:the\s+)?(?:messages|text input|prompt|input)\b[^)]{0,80}?(\d[\d,]*)\s+in\s+the\s+(?:completion|output)/i.exec(msg);
  const window = /maximum context length (?:is|of)\s+(\d[\d,]*)/i.exec(msg);
  if (split && window) {
    const room = num(window[1]) - num(split[1]) - 64;
    return room >= 256 && room < sent && num(split[1]) < num(window[1]) * 0.75 ? { max: room } : null;
  }
  if (err.overflow) return null;
  // "supports at most 8192 completion tokens": numbers standing alone, not the ones in a model's name.
  if (/max_tokens|max_completion_tokens|max_output_tokens|(?:output|completion) tokens/i.test(msg)) {
    const fits = (msg.match(/(?<![\w.-])\d[\d,]*(?![\w-])/g) || []).map(num).filter((n) => n >= 256 && n < sent);
    if (fits.length) return { max: Math.max(...fits) };
  }
  // "Use 'max_completion_tokens' instead", or the limit's own name not known here.
  if (other && (named(msg, other) || (named(msg, limit) && NOT_TAKEN.test(msg)))) return { rename: [limit, other] };
  return null;
}
function applyRefusal(payload, r) {
  if (!r || !payload) return;
  for (const f of r.drop) delete payload[f];
  if (r.drop.has('reasoning.summary') && payload.reasoning) {
    // A copy: the object is the caller's own.
    const { summary, ...rest } = payload.reasoning;
    if (Object.keys(rest).length) payload.reasoning = rest; else delete payload.reasoning;
  }
  if (r.rename && payload[r.rename[0]] != null) { payload[r.rename[1]] = payload[r.rename[0]]; delete payload[r.rename[0]]; }
  if (r.max) for (const f of OUTPUT_LIMITS) if (payload[f] > r.max) payload[f] = r.max;
}
function rememberRefusal(be, model, fix) {
  const key = refusalKey(be, model);
  const r = refusals.get(key) || { drop: new Set(), rename: null, max: 0 };
  if (fix.drop) r.drop.add(fix.drop);
  if (fix.rename) r.rename = fix.rename;
  if (fix.max) r.max = r.max ? Math.min(r.max, fix.max) : fix.max;
  refusals.set(key, r);
  return fix.drop ? `-${fix.drop}` : fix.rename ? `${fix.rename[0]}>${fix.rename[1]}` : `max=${fix.max}`;
}

// ── Connection warm-up ──
// The origin a backend's requests go to, or '' when its base URL is not a web address.
export function originOf(be) {
  try { const u = new URL(String(be?.base || '')); return /^https?:$/.test(u.protocol) ? u.origin : ''; } catch { return ''; }
}
// The browser drops a warmed connection it hasn't used after about ten seconds, so
// a hint is renewed this often while the user types (EVERY), and one older than
// FRESH is renewed when the message is sent, as the page read that follows can
// outlast what is left of it.
export const WARM = { EVERY_MS: 8000, FRESH_MS: 4000 };
/**
 * The origin to open a connection to now, or '' for none: only the backend the
 * model is set to, only while it has what it needs to be called, never during a
 * run (its connection is in use), and not again within maxAge of the last hint to
 * the same origin. last: { origin, at } of that hint.
 */
export function warmTarget(be, { connected = true, running = false, last = null, now = Date.now(), maxAge = WARM.EVERY_MS } = {}) {
  if (running || !connected) return '';
  const origin = originOf(be);
  if (!origin || (last && last.origin === origin && now - last.at < maxAge)) return '';
  return origin;
}
// Opens the connection: a preconnect hint in the page's head, replacing the last
// one. No request is made and nothing is sent but the handshake. No crossorigin
// attribute: a request from an extension page to a host the extension may reach
// uses the browser's credentialed connections, and one warmed as anonymous was
// left unused while a second was opened (scripts/check-warmup.mjs shows which
// connection the request takes).
export function warmConnection(doc, origin) {
  if (!doc?.head || !origin) return null;
  doc.head.querySelector('link[data-warm]')?.remove();
  const link = doc.createElement('link');
  link.rel = 'preconnect';
  link.href = origin;
  link.dataset.warm = '1';
  doc.head.appendChild(link);
  return link;
}

// ── Model lists and key checks ──
const NOT_CHAT = /embed|whisper|tts|dall-e|moderation|transcri|rerank|image|audio|realtime|speech|ocr|^subq-snap/i;

async function readError(r, be) {
  const t = await r.text().catch(() => '');
  let msg = t;
  try { const j = JSON.parse(t); msg = j.error?.metadata?.raw || j.error?.message || j.message || t; } catch {}
  // Some servers put an object where the message goes (a list of field errors): keep what it says.
  if (msg && typeof msg === 'object') { try { msg = JSON.stringify(msg); } catch { msg = t; } }
  return apiError(`${r.status} · ${String(msg).slice(0, 400)}`, { status: r.status, retryAfter: retryAfterOf(r.headers) });
}

// The hosts of an OpenRouter model: [{ name, slug, pin, pout, pcr, up, lat, tps }],
// prices per token (pcr: cache read, 0 = no cache) with uptime %. slug is what a request names the host by
// (provider.ignore, provider.order). lat, tps: the last half hour's median first-token time (ms) and tokens
// per second, which OpenRouter gives only to a request with a key (0 without).
// The list itself is public, so a refused key is asked for again without it. Empty when it can't be fetched.
export async function fetchHosts(model, key = '') {
  try {
    const url = `${BACKENDS.openrouter.base}/models/${model}/endpoints`;
    let r = await fetch(url, key ? { headers: { Authorization: `Bearer ${key}` } } : undefined);
    if (!r.ok && key) r = await fetch(url);
    if (!r.ok) return [];
    const { data } = await r.json();
    const p50 = (v) => +(v?.p50 ?? v) || 0;
    const list = (data?.endpoints || []).map((e) => ({
      name: e.provider_name || '', slug: String(e.tag || '').split('/')[0],
      pin: +e.pricing?.prompt || 0, pout: +e.pricing?.completion || 0, pcr: +e.pricing?.input_cache_read || 0, up: e.uptime_last_30m ?? null,
      lat: p50(e.latency_last_30m), tps: p50(e.throughput_last_30m),
    }));
    // Documented as milliseconds, with an example in seconds. No model anywhere
    // starts in under 50 ms on every host, so a list that small is in seconds.
    const waits = list.map((h) => h.lat).filter((v) => v > 0);
    if (waits.length && Math.max(...waits) < 50) for (const h of list) h.lat *= 1000;
    return list;
  } catch { return []; }
}

// Models a direct provider offers (ids only; names, prices and vision flags are matched from OpenRouter's catalog).
export async function listBackendModels(be) {
  const url = be.kind === 'anthropic' ? `${be.base}/models?limit=1000` : `${be.base}/models`;
  let r;
  try { r = await fetch(url, { headers: authHeaders(be) }); }
  catch (e) { throw apiError(`Connection to ${be.name} failed: ${e?.message || e}`); }
  if (!r.ok) {
    const err = await readError(r, be);
    if (r.status === 401 || r.status === 403) err.message = `That key was rejected by ${be.name}.`;
    throw err;
  }
  const { data = [] } = await r.json();
  return data
    // Google's list writes "models/gemini-…"; its chat endpoint takes the bare id its docs use.
    .map((m) => ({ ...m, id: String(m.id || '').replace(/^models\//, '') }))
    .map((m) => ({ id: m.id, name: m.display_name || m.name || m.id, created: m.created || (m.created_at ? Date.parse(m.created_at) / 1000 : 0) || 0 }))
    .filter((m) => m.id && !NOT_CHAT.test(m.id))
    .sort((a, b) => b.created - a.created);
}

export async function checkBackend(be) {
  if (be.id === OPENROUTER) return checkKey(be.key);
  if (!be.base) throw new Error('Set the base URL first.');
  const list = await listBackendModels(be);
  // Providers whose /models list is public (e.g. SubQ) never reject a bad key there:
  // probe the chat endpoint with an empty body so auth fails with 401 before validation.
  if (be.publicModels && be.key) {
    let r;
    try {
      r = await fetch(`${be.base}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(be) },
        body: '{}',
      });
    } catch (e) { throw apiError(`Connection to ${be.name} failed: ${e?.message || e}`); }
    if (r.status === 401 || r.status === 403) throw apiError(`That key was rejected by ${be.name}.`, { status: r.status });
  }
  return { models: list.length };
}

export async function checkKey(apiKey) {
  const r = await fetch(`${BACKENDS.openrouter.base}/key`, { headers: authHeaders(orBackend(apiKey)) });
  if (!r.ok) throw new Error(r.status === 401 ? 'That key was rejected by OpenRouter.' : `OpenRouter returned ${r.status}`);
  return (await r.json()).data;
}

export async function listModels() {
  const r = await fetch(`${BACKENDS.openrouter.base}/models`);
  if (!r.ok) throw new Error(`Could not load models (${r.status})`);
  const { data } = await r.json();
  const opt = (v) => (v != null && v !== '' && Number.isFinite(+v) ? +v : undefined);
  return data
    .filter((m) => !m.id.endsWith(':batch') && (m.supported_parameters || []).includes('tools'))
    .map((m) => ({
      id: m.id,
      name: m.name.replace(/^[^:]+:\s*/, ''),
      provider: m.id.split('/')[0].replace(/^~/, ''),
      ctx: m.context_length,
      vision: (m.architecture?.input_modalities || []).includes('image'),
      reasoning: (m.supported_parameters || []).includes('reasoning'),
      // Levels this model takes ("none" = reasoning off) and whether it always reasons.
      efforts: Array.isArray(m.reasoning?.supported_efforts) ? m.reasoning.supported_efforts : undefined,
      mandatory: m.reasoning?.mandatory === true || undefined,
      pin: +m.pricing?.prompt || 0,
      pout: +m.pricing?.completion || 0,
      pcr: opt(m.pricing?.input_cache_read),
      pcw: opt(m.pricing?.input_cache_write),
      maxOut: m.top_provider?.max_completion_tokens || 0,
      created: m.created || 0,
    }));
}

// ── Stream parsing ──
// Merge streamed reasoning_details fragments by index so they can be sent
// back verbatim (Gemini/Anthropic need signatures preserved across turns).
function mergeDetails(acc, items) {
  for (const it of items) {
    const i = it.index ?? acc.length;
    const cur = acc[i];
    if (!cur) { acc[i] = { ...it }; continue; }
    for (const [k, v] of Object.entries(it)) {
      if (k === 'index') continue;
      if (typeof v === 'string' && (k === 'text' || k === 'summary' || k === 'data') && typeof cur[k] === 'string') cur[k] += v;
      else if (v != null) cur[k] = v;
    }
  }
}

// Whether the text of a tool call's arguments has just closed its outermost
// brace, read piece by piece: a streamed call was tested for "ends with }" and
// parsed again from the start on each piece, which on a long argument (a file
// written through a tool) read it over and over (400k characters: 5 s of CPU).
function jsonCloser() {
  let depth = 0, inString = false, escaped = false, object = false, closed = false;
  return (piece) => {
    for (let i = 0; i < piece.length; i++) {
      const ch = piece.charCodeAt(i);
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === 92) escaped = true;
        else if (ch === 34) inString = false;
      } else if (ch === 34) { inString = true; closed = false; }
      else if (ch === 123 || ch === 91) { if (!depth) object = ch === 123; depth++; closed = false; }
      else if (ch === 125 || ch === 93) { depth--; closed = object && depth === 0; }
      else if (ch > 32) closed = false;
    }
    return closed;
  };
}

// Reasoning that can go back to the provider from a reply that was cut short.
// Plain text is harmless cut anywhere; signed or encrypted reasoning only whole.
const wholeDetail = (d, done) => !(d.signature != null || d.data != null || d.type === 'reasoning.encrypted' || d.format === 'anthropic-claude-v1') || done;

// OpenAI-style chunks → one assistant message. onToolReady(i, call) fires once a
// tool call's arguments are complete (they parse, or the next call began).
export function openaiParser(h = {}, be = BACKENDS.openrouter, fail = (m, o) => apiError(m, o)) {
  const msg = { role: 'assistant', content: '', tool_calls: [] };
  const details = [], closers = [];
  // Events counted, to know which reasoning had finished streaming before a tool call began.
  let seq = 0, toolSeq = 0;
  const touched = [];
  let reasoning = '', refusal = '', usage = null, finish = null, provider = null, genId = null, responseModel = null, ready = 0;
  return {
    event(j) {
      if (j.error) {
        const status = streamErrorStatus(j.error);
        throw fail(`Provider error: ${j.error.metadata?.raw || j.error.message || 'unknown'}`.slice(0, 400), { status, overflow: [j.error.code, j.error.type, j.error.metadata?.error_type].includes('context_length_exceeded') });
      }
      seq++;
      if (j.usage) usage = j.usage;
      if (j.provider) provider = j.provider;
      if (j.id) genId = j.id;
      if (j.model) responseModel = j.model;
      const ch = j.choices?.[0];
      if (!ch) return;
      if (ch.finish_reason) finish = ch.finish_reason;
      const d = ch.delta || {};
      // Mistral streams its thinking as parts of the content: [{ type: 'thinking', thinking: [{ text }] }, { type: 'text', text }].
      if (Array.isArray(d.content)) {
        const text = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map((p) => text(p?.text)).join('') : '');
        const thought = d.content.map((p) => (p?.type === 'thinking' ? text(p.thinking) : '')).join('');
        if (thought) { reasoning += thought; h.onReasoning?.(reasoning); }
        d.content = d.content.map((p) => (p?.type === 'text' ? text(p.text) : '')).join('');
      }
      const think = d.reasoning ?? d.reasoning_content;
      if (think) { reasoning += think; h.onReasoning?.(reasoning); }
      if (d.reasoning_details?.length) {
        mergeDetails(details, d.reasoning_details);
        for (const it of d.reasoning_details) touched[it.index ?? details.length - 1] = seq;
      }
      if (d.content) { msg.content += d.content; h.onText?.(msg.content, d.content); }
      if (typeof d.refusal === 'string') refusal += d.refusal;
      for (const tc of d.tool_calls || []) {
        const i = tc.index ?? msg.tool_calls.length;
        let cur = msg.tool_calls[i];
        if (!cur) {
          cur = msg.tool_calls[i] = { id: tc.id || `call_${Date.now()}_${i}`, type: 'function', function: { name: '', arguments: '' } };
          closers[i] = jsonCloser();
          toolSeq = seq;
          for (; ready < i; ready++) if (msg.tool_calls[ready]) h.onToolReady?.(ready, msg.tool_calls[ready]);
        }
        if (tc.id) cur.id = tc.id;
        if (tc.extra_content) cur.extra_content = tc.extra_content;
        if (tc.function?.name) { const fresh = !cur.function.name; cur.function.name += tc.function.name; if (fresh) h.onToolStart?.(i, cur.function.name); }
        if (tc.function?.arguments) {
          cur.function.arguments += tc.function.arguments;
          // A complete JSON object can't grow, so the call is ready now.
          const closed = closers[i](tc.function.arguments);
          if (i === ready && closed) {
            try { JSON.parse(cur.function.arguments); h.onToolReady?.(ready, cur); ready++; } catch {}
          }
        }
      }
    },
    // What arrived before a stream broke. The reasoning goes with it: a provider that
    // wants its thinking back with the tool calls refuses the next request without.
    partial() {
      const out = { ...msg, tool_calls: msg.tool_calls.filter(Boolean) };
      const kept = details.filter((d, i) => d && wholeDetail(d, toolSeq > 0 && (touched[i] || 0) < toolSeq));
      if (kept.length) out.reasoning_details = kept;
      if (be.echoReasoning && reasoning) out.reasoning_content = reasoning;
      return out;
    },
    result() {
      // A provider that gives up mid-answer says so in finish_reason only.
      if (finish === 'error') throw fail('The provider ended the response with an error');
      const out = { role: 'assistant', content: msg.content };
      const calls = msg.tool_calls.filter(Boolean);
      if (calls.length) out.tool_calls = calls;
      if (details.length) out.reasoning_details = details.filter(Boolean);
      if (be.echoReasoning && reasoning) out.reasoning_content = reasoning;
      return { msg: out, reasoning, refusal, usage: normUsage(usage), finish, provider, id: genId, model: responseModel };
    },
  };
}

/**
 * Streams one completion. Calls handlers as data arrives and resolves with the
 * assembled assistant message plus usage. onToolReady(i, call) fires once a
 * tool call's arguments are complete, so it can run while the rest of the
 * response streams. Errors come from apiError(): a mid-stream one carries the
 * partial message as err.partial. Stopping through `signal` rejects with an
 * AbortError. `backend` (from backendOf, with its key) picks the provider;
 * without it the call goes to OpenRouter with `apiKey`. With `firstTokenMs`, a reply
 * whose first token hasn't arrived by then is cut and rejected with a retriable
 * error flagged `slowStart`. `idleMs` replaces the silence after which a stream
 * counts as dead (IDLE_MS): a caller with a time budget of its own, whose model may
 * think out of sight on a provider that sends no keep-alives, passes that budget.
 * A request refused over a field the engine added, or
 * an output limit the provider names, is sent again without it (refusalFix); what
 * was changed comes back as `adjusted`.
 */
export async function complete({ backend, apiKey, body, signal, onText, onReasoning, onToolStart, onToolReady, firstTokenMs = 0, idleMs = 0 }) {
  const be = backend || orBackend(apiKey);
  let started = performance.now();
  // Our own controller, so a stalled stream can be cut without the caller's signal.
  const ac = new AbortController();
  const stop = () => ac.abort();
  signal?.addEventListener('abort', stop, { once: true });
  if (signal?.aborted) ac.abort();
  let idle = 0, stalled = false, ttft = 0, genFirst = 0, genLast = 0, reasoned = false;
  let slow = false;
  let slowTimer = 0;
  const awaitFirst = () => {
    clearTimeout(slowTimer);
    if (firstTokenMs > 0) slowTimer = setTimeout(() => { if (!ttft) { slow = true; ac.abort(); } }, firstTokenMs);
  };
  awaitFirst();
  const idleLimit = idleMs > 0 ? idleMs : IDLE_MS;
  const poke = () => { clearTimeout(idle); idle = setTimeout(() => { stalled = true; ac.abort(); }, idleLimit); };
  const first = () => { if (!ttft) { ttft = performance.now() - started; clearTimeout(slowTimer); } };
  let parser = null;
  const fail = (e, partial) => {
    if (signal?.aborted) { if (partial && e && typeof e === 'object') e.partial = partial; return e; }
    if (slow) return apiError(`No reply from the model after ${(firstTokenMs / 1000).toFixed(1)}s (slow start)`, { partial, slowStart: true });
    if (stalled) return apiError(`No data from the model for ${Math.round(idleLimit / 1000)}s (stream stalled)`, { partial });
    if (e?.status != null) { if (partial) e.partial = partial; return e; }
    // fetch/read TypeErrors: the connection dropped.
    return apiError(`Connection to ${be.name} failed: ${e?.message || e}`, { partial });
  };
  // Once the reply (passed whole, not as a delta) turns out to be call markup, stop showing it.
  let leaked = false;
  const leaks = leakScanner();
  const handlers = {
    onText: (s, piece) => { first(); if (!leaked && leaks(s, piece)) leaked = true; if (!leaked) onText?.(s); },
    onReasoning: (r) => { first(); reasoned = true; onReasoning?.(r); },
    onToolStart: (i, n) => { first(); onToolStart?.(i, n); },
    onToolReady,
  };

  poke();
  let res;
  const adjusted = [];
  try {
    const { url, payload } = request(be, body);
    for (;;) {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(be) },
        // The same bytes as JSON.stringify(payload), without re-reading the screenshots (wire.js).
        body: encodeBody(payload),
        signal: ac.signal,
      });
      if (res.ok) break;
      const err = await readError(res, be);
      // Refused over something of the engine's own: once more without it. Nothing has
      // streamed, so the caller sees one request. Three fields at most, each once.
      const fix = adjusted.length < 3 && !ac.signal.aborted ? refusalFix(payload, err, be) : null;
      if (!fix) throw err;
      adjusted.push(rememberRefusal(be, body?.model, fix));
      applyRefusal(payload, refusals.get(refusalKey(be, body?.model)));
      // A request of its own: the time the refused one took is not its first token's.
      started = performance.now();
      awaitFirst();
      poke();
    }
  } catch (e) {
    clearTimeout(idle);
    clearTimeout(slowTimer);
    signal?.removeEventListener('abort', stop);
    throw fail(e);
  }

  const mkError = (m, o = {}) => apiError(m, typeof o === 'number' ? { status: o } : o);
  parser = be.kind === 'anthropic' ? anthropicParser(handlers, mkError) : openaiParser(handlers, be, mkError);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';

  try {
    for (let ended = false; !ended;) {
      const { value, done } = await reader.read();
      ended = done;
      if (!done) poke();
      // The last line may come without a line break after it.
      buf += done ? `${dec.decode()}\n` : dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;
        let j;
        try { j = JSON.parse(data); } catch { continue; }
        parser.event(j);
        // Any output counts as started, including reasoning sent only as reasoning_details.
        if (carriesOutput(j)) { first(); genLast = performance.now(); genFirst ||= genLast; }
      }
    }
  } catch (e) {
    throw fail(e, parser.partial());
  } finally {
    clearTimeout(idle);
    clearTimeout(slowTimer);
    signal?.removeEventListener('abort', stop);
  }

  let out;
  try { out = parser.result(); } catch (e) { throw fail(e, parser.partial()); }
  // Retriable: a fresh reply almost always makes the call properly.
  if (!out.msg?.tool_calls?.length && leakedToolCall(out.msg?.content)) {
    // The reply was still generated and billed: its usage goes with the error.
    throw Object.assign(apiError('The model wrote its tool call as text instead of making it', { leaked: true }), { usage: out.usage, provider: out.provider });
  }
  // The provider's filter stopped the reply before it said anything. Taken as an
  // empty reply it was sent again five times, each stopped the same way.
  if (out.finish === 'content_filter' && !out.msg?.tool_calls?.length && !out.msg?.content?.trim()) {
    throw Object.assign(apiError(`The provider's content filter stopped this reply${out.refusal?.trim() ? `: ${out.refusal.trim()}` : ''}`.slice(0, 400), { status: 403 }), { usage: out.usage, provider: out.provider, filtered: true });
  }
  const speed = genSpeed(out.usage, { first: genFirst, last: genLast, reasoned });
  return { ...out, provider: out.provider || (be.id === OPENROUTER ? null : be.name), genId: out.id, ttft, ms: performance.now() - started, speed, ...(adjusted.length ? { adjusted } : {}) };
}
