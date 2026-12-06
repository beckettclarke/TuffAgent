// Streaming model client. Speaks the OpenAI chat-completions protocol (OpenRouter
// and every OpenAI-compatible provider) and Anthropic's Messages protocol, and
// hands the rest of the panel one message shape either way.
import { BACKENDS, OPENROUTER, backendOf, normUsage } from './backends.js';
import { toAnthropic, anthropicParser } from './anthropic.js';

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

// Which first-token times a request is compared with: one with screenshots, or
// at a higher effort, starts slower than a text-only Minimal call, so a baseline
// from the fast ones would cut healthy slow ones.
export const requestClass = ({ images = 0, effort = '' } = {}) => `${images > 0 ? 'img' : 'txt'}:${effort || 'auto'}`;

/**
 * How long to wait for a reply's first token before resending, from the run's
 * recent first-token times of the same request class (samples are numbers, or
 * { ms, cls }). 0 (no limit) until there are enough samples of the class to know
 * what normal looks like, since a cold or slow-thinking model can take a while.
 */
export function firstTokenLimit(samples = [], req = null) {
  const cls = req ? requestClass(req) : null;
  const recent = samples.map((v) => (typeof v === 'number' ? { ms: v, cls: null } : v))
    .filter((v) => v.ms > 0 && (!cls || v.cls === cls)).map((v) => v.ms).slice(-SLOW_WINDOW).sort((a, b) => a - b);
  if (recent.length < SLOW_MIN_SAMPLES) return 0;
  const mid = recent.length >> 1;
  const median = recent.length % 2 ? recent[mid] : (recent[mid - 1] + recent[mid]) / 2;
  const floor = req?.images > 0 ? Math.max(SLOW_FLOOR_MS, SLOW_IMAGE_FLOOR_MS + SLOW_PER_IMAGE_MS * req.images) : SLOW_FLOOR_MS;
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

// Rate limits, overloaded providers, dropped connections and stalled streams
// are worth retrying. A prompt over the context window is flagged separately:
// the caller has to shrink it, not resend it.
const OVERFLOW = /context.{0,24}(length|window|limit|size)|maximum context|too many (input )?tokens|prompt is too long|reduce the length|input.{0,24}too (long|large)/i;
export function apiError(message, { status = 0, retryAfter = 0, partial, slowStart = false, leaked = false } = {}) {
  const e = new Error(message);
  e.status = status;
  if (slowStart) e.slowStart = true;
  if (leaked) e.leaked = true;
  e.overflow = OVERFLOW.test(message);
  e.retriable = !e.overflow && (!status || [408, 409, 425, 429].includes(status) || status >= 500);
  e.retryAfter = retryAfter;
  if (partial) e.partial = partial;
  return e;
}

const orBackend = (apiKey) => backendOf(OPENROUTER, { keys: { [OPENROUTER]: apiKey } });

// ── Requests ──
function authHeaders(be) {
  if (be.kind === 'anthropic') {
    return { 'x-api-key': be.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
  }
  return { ...(be.key ? { Authorization: `Bearer ${be.key}` } : {}), ...(be.id === OPENROUTER ? OR_HEADERS : {}) };
}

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
  b.stream_options = { include_usage: true };
  const effort = b.reasoning?.effort;
  delete b.reasoning;
  // OpenAI takes none…xhigh; "max" is OpenRouter's top level.
  if (effort && effort !== 'auto' && be.effort === 'reasoning_effort') b.reasoning_effort = effort === 'max' ? 'xhigh' : effort;
  if (be.noParallel) delete b.parallel_tool_calls;
  if (be.maxParam && be.maxParam !== 'max_tokens' && b.max_tokens != null) { b[be.maxParam] = b.max_tokens; delete b.max_tokens; }
  b.messages = (b.messages || []).map((m) => {
    if (m.role !== 'assistant') return m;
    const { reasoning_details, reasoning_content, ...rest } = m;
    // Thinking models that need their reasoning back on tool-call turns.
    return be.echoReasoning && reasoning_content && m.tool_calls?.length ? { ...rest, reasoning_content } : rest;
  });
  return b;
}

function request(be, body) {
  if (be.kind === 'anthropic') return { url: `${be.base}/messages`, payload: toAnthropic(body) };
  return { url: `${be.base}/chat/completions`, payload: openaiBody(be, body) };
}

// ── Model lists and key checks ──
const NOT_CHAT = /embed|whisper|tts|dall-e|moderation|transcri|rerank|image|audio|realtime|speech|ocr/i;

async function readError(r, be) {
  const t = await r.text().catch(() => '');
  let msg = t;
  try { const j = JSON.parse(t); msg = j.error?.metadata?.raw || j.error?.message || j.message || t; } catch {}
  return apiError(`${r.status} · ${String(msg).slice(0, 400)}`, { status: r.status, retryAfter: +r.headers.get('retry-after') || 0 });
}

// What each host charges for an OpenRouter model (public, no key): [{ pin, pout, up }]
// per token with uptime %. Empty when it can't be fetched.
export async function fetchHosts(model) {
  try {
    const r = await fetch(`${BACKENDS.openrouter.base}/models/${model}/endpoints`);
    if (!r.ok) return [];
    const { data } = await r.json();
    return (data?.endpoints || []).map((e) => ({ pin: +e.pricing?.prompt || 0, pout: +e.pricing?.completion || 0, up: e.uptime_last_30m ?? null }));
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
    .map((m) => ({ id: m.id, name: m.display_name || m.id, created: m.created || (m.created_at ? Date.parse(m.created_at) / 1000 : 0) || 0 }))
    .filter((m) => m.id && !NOT_CHAT.test(m.id))
    .sort((a, b) => b.created - a.created);
}

export async function checkBackend(be) {
  if (be.id === OPENROUTER) return checkKey(be.key);
  if (!be.base) throw new Error('Set the base URL first.');
  const list = await listBackendModels(be);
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

// OpenAI-style chunks → one assistant message. onToolReady(i, call) fires once a
// tool call's arguments are complete (they parse, or the next call began).
export function openaiParser(h = {}, be = BACKENDS.openrouter, fail = (m, o) => apiError(m, o)) {
  const msg = { role: 'assistant', content: '', tool_calls: [] };
  const details = [];
  let reasoning = '', usage = null, finish = null, provider = null, genId = null, responseModel = null, ready = 0;
  return {
    event(j) {
      if (j.error) throw fail(`Provider error: ${j.error.metadata?.raw || j.error.message || 'unknown'}`.slice(0, 400), { status: +j.error.code || 0 });
      if (j.usage) usage = j.usage;
      if (j.provider) provider = j.provider;
      if (j.id) genId = j.id;
      if (j.model) responseModel = j.model;
      const ch = j.choices?.[0];
      if (!ch) return;
      if (ch.finish_reason) finish = ch.finish_reason;
      const d = ch.delta || {};
      const think = d.reasoning ?? d.reasoning_content;
      if (think) { reasoning += think; h.onReasoning?.(reasoning); }
      if (d.reasoning_details?.length) mergeDetails(details, d.reasoning_details);
      if (d.content) { msg.content += d.content; h.onText?.(msg.content); }
      for (const tc of d.tool_calls || []) {
        const i = tc.index ?? msg.tool_calls.length;
        let cur = msg.tool_calls[i];
        if (!cur) {
          cur = msg.tool_calls[i] = { id: tc.id || `call_${Date.now()}_${i}`, type: 'function', function: { name: '', arguments: '' } };
          for (; ready < i; ready++) if (msg.tool_calls[ready]) h.onToolReady?.(ready, msg.tool_calls[ready]);
        }
        if (tc.id) cur.id = tc.id;
        if (tc.extra_content) cur.extra_content = tc.extra_content;
        if (tc.function?.name) { const fresh = !cur.function.name; cur.function.name += tc.function.name; if (fresh) h.onToolStart?.(i, cur.function.name); }
        if (tc.function?.arguments) {
          cur.function.arguments += tc.function.arguments;
          // A complete JSON object can't grow, so the call is ready now.
          if (i === ready && cur.function.arguments.trimEnd().endsWith('}')) {
            try { JSON.parse(cur.function.arguments); h.onToolReady?.(ready, cur); ready++; } catch {}
          }
        }
      }
    },
    partial() { return { ...msg, tool_calls: msg.tool_calls.filter(Boolean) }; },
    result() {
      // A provider that gives up mid-answer says so in finish_reason only.
      if (finish === 'error') throw fail('The provider ended the response with an error');
      const out = { role: 'assistant', content: msg.content };
      const calls = msg.tool_calls.filter(Boolean);
      if (calls.length) out.tool_calls = calls;
      if (details.length) out.reasoning_details = details.filter(Boolean);
      if (be.echoReasoning && reasoning) out.reasoning_content = reasoning;
      return { msg: out, reasoning, usage: normUsage(usage), finish, provider, id: genId, model: responseModel };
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
 * error flagged `slowStart`.
 */
export async function complete({ backend, apiKey, body, signal, onText, onReasoning, onToolStart, onToolReady, firstTokenMs = 0 }) {
  const be = backend || orBackend(apiKey);
  const started = performance.now();
  // Our own controller, so a stalled stream can be cut without the caller's signal.
  const ac = new AbortController();
  const stop = () => ac.abort();
  signal?.addEventListener('abort', stop, { once: true });
  if (signal?.aborted) ac.abort();
  let idle = 0, stalled = false, ttft = 0, genFirst = 0, genLast = 0, reasoned = false;
  let slow = false;
  const slowTimer = firstTokenMs > 0 ? setTimeout(() => { if (!ttft) { slow = true; ac.abort(); } }, firstTokenMs) : 0;
  const poke = () => { clearTimeout(idle); idle = setTimeout(() => { stalled = true; ac.abort(); }, IDLE_MS); };
  const first = () => { if (!ttft) { ttft = performance.now() - started; clearTimeout(slowTimer); } };
  let parser = null;
  const fail = (e, partial) => {
    if (signal?.aborted) { if (partial && e && typeof e === 'object') e.partial = partial; return e; }
    if (slow) return apiError(`No reply from the model after ${(firstTokenMs / 1000).toFixed(1)}s (slow start)`, { partial, slowStart: true });
    if (stalled) return apiError(`No data from the model for ${IDLE_MS / 1000}s (stream stalled)`, { partial });
    if (e?.status != null) { if (partial) e.partial = partial; return e; }
    // fetch/read TypeErrors: the connection dropped.
    return apiError(`Connection to ${be.name} failed: ${e?.message || e}`, { partial });
  };
  // Once the reply (passed whole, not as a delta) turns out to be call markup, stop showing it.
  let leaked = false;
  const handlers = {
    onText: (s) => { first(); if (!leaked && leakedToolCall(s)) leaked = true; if (!leaked) onText?.(s); },
    onReasoning: (r) => { first(); reasoned = true; onReasoning?.(r); },
    onToolStart: (i, n) => { first(); onToolStart?.(i, n); },
    onToolReady,
  };

  poke();
  let res;
  try {
    const { url, payload } = request(be, body);
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(be) },
      body: JSON.stringify(payload),
      signal: ac.signal,
    });
    if (!res.ok) throw await readError(res, be);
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
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      poke();
      buf += dec.decode(value, { stream: true });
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
  const speed = genSpeed(out.usage, { first: genFirst, last: genLast, reasoned });
  return { ...out, provider: out.provider || (be.id === OPENROUTER ? null : be.name), genId: out.id, ttft, ms: performance.now() - started, speed };
}
