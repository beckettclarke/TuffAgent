// Where model calls can go. Every backend speaks either the OpenAI chat-completions
// protocol (OpenRouter, OpenAI, Gemini, Kimi, Qwen, DeepSeek, SubQ, xAI, Mistral, or any custom
// base URL) or Anthropic's Messages protocol. Pure data and helpers, no browser APIs.

export const OPENROUTER = 'openrouter';
// TuffAgent's own plan: its account pays, in credits (account.js). Its server takes OpenRouter's shapes.
export const PLAN = 'tuffagent';

// kind: wire protocol.
// effort: how a reasoning-effort choice is sent ('reasoning' = OpenRouter's object,
//   'reasoning_effort' = OpenAI's string, 'anthropic' = output_config.effort,
//   'enable_thinking' = Qwen's switch and token budget, null = not sent).
// efforts: [[models, levels], …], first match wins, for a provider whose models differ in the
//   levels they take ('none' = reasoning can be turned off). A model that matches none gets no setting.
// effortAsked: the setting is sent only when the user picked a level: nothing says what the model takes.
// effortModels: model ids that take the setting when the catalog doesn't say (direct APIs).
// effortMax: the name of the backend's top level, where it isn't OpenAI's "xhigh".
// effortMin: lowest effort accepted when reasoning cannot be turned off ("none" is rejected).
// maxParam: name of the output-token limit field.
// echoReasoning: send the model's reasoning_content back on tool-call turns (required there).
// noParallel: the provider rejects or ignores parallel_tool_calls, so it is left out.
// signsCalls: tool calls carry a signature (extra_content) that has to come back with them.
// managed: TuffAgent's plan. No key or base URL of the user's, so it is never listed as a provider.
// publicModels: GET /models answers without checking auth, so checkBackend probes auth separately.
export const BACKENDS = {
  tuffagent: {
    id: PLAN, name: 'TuffAgent', kind: 'openai', base: 'https://useast.cloud.gettuff.app/v1/agent',
    effort: 'reasoning', maxParam: 'max_tokens', managed: true,
    blurb: 'Your plan, with nothing to set up.',
  },
  openrouter: {
    id: 'openrouter', name: 'OpenRouter', kind: 'openai', base: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/keys', billUrl: 'https://openrouter.ai/settings/credits', keyHint: 'sk-or-v1-…',
    effort: 'reasoning', maxParam: 'max_tokens', hosted: true,
    blurb: 'One key for Claude, GPT, Gemini, Grok, Qwen, Kimi and hundreds more.',
  },
  anthropic: {
    id: 'anthropic', name: 'Claude (Anthropic)', kind: 'anthropic', base: 'https://api.anthropic.com/v1',
    keyUrl: 'https://platform.claude.com/settings/keys', billUrl: 'https://platform.claude.com/settings/billing', keyHint: 'sk-ant-…',
    effort: 'anthropic', maxParam: 'max_tokens',
    suggest: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-2'],
    blurb: 'Direct Claude API. An API key is separate from a Claude Pro or Max subscription.',
  },
  openai: {
    id: 'openai', name: 'OpenAI', kind: 'openai', base: 'https://api.openai.com/v1',
    keyUrl: 'https://platform.openai.com/api-keys', billUrl: 'https://platform.openai.com/settings/organization/billing', keyHint: 'sk-…',
    effort: 'reasoning_effort', effortModels: /^(o[1-9]|gpt-[5-9])/, maxParam: 'max_completion_tokens',
    suggest: ['gpt-6.1-terra', 'gpt-6.1-sol'],
    blurb: 'GPT models straight from OpenAI.',
  },
  google: {
    id: 'google', name: 'Google Gemini', kind: 'openai', base: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyUrl: 'https://aistudio.google.com/apikey', billUrl: 'https://aistudio.google.com/usage', keyHint: 'AIza…',
    // Only 2.5 can turn thinking off; a level a model doesn't have is a 400 (aistudio.google.com/docs/openai, read 2026-12-26).
    effort: 'reasoning_effort', efforts: [
      [/^gemini-helium/, ['minimal', 'low', 'medium', 'high', 'xhigh']], [/^gemini-4-(neon|hydrogen)/, ['low', 'medium', 'high', 'xhigh']], [/^gemini-4/, ['low', 'medium', 'high']],
      [/^gemini-3.*flash/, ['minimal', 'low', 'medium', 'high']], [/^gemini-3/, ['low', 'medium', 'high']],
      [/^gemini-2[.-]5-pro/, ['low', 'medium', 'high']], [/^gemini-2[.-]5/, ['none', 'low', 'medium', 'high']],
    ], maxParam: 'max_tokens', noParallel: true, signsCalls: true,
    suggest: ['gemini-3.8-flash', 'gemini-4-neon'],
    blurb: 'Gemini models straight from Google, with a key from AI Studio.',
  },
  moonshot: {
    id: 'moonshot', name: 'Kimi (Moonshot)', kind: 'openai', base: 'https://api.moonshot.ai/v1',
    keyUrl: 'https://platform.moonshot.ai', billUrl: 'https://platform.moonshot.ai', keyHint: 'sk-…',
    // Always reasons, at "max" when nothing is sent (platform.kimi.ai, read 2026-12-26).
    effort: 'reasoning_effort', efforts: [[/^kimi-k3[.-]2-flash/, ['low', 'medium', 'high', 'xhigh', 'max']], [/^kimi-k3/, ['low', 'high', 'max']]], effortMax: 'max',
    maxParam: 'max_tokens', echoReasoning: true, noParallel: true,
    suggest: ['kimi-k3'],
    blurb: 'Kimi models from Moonshot AI (global endpoint).',
  },
  qwen: {
    id: 'qwen', name: 'Qwen Cloud', kind: 'openai', base: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
    keyUrl: 'https://www.alibabacloud.com/help/en/model-studio/get-api-key', billUrl: 'https://www.alibabacloud.com/help/en/model-studio/get-api-key', keyHint: 'sk-…',
    // The thinking-only models refuse enable_thinking: false (Model Studio, "Deep thinking", read 2026-12-26).
    effort: 'enable_thinking', efforts: [
      [/^qwen3[.-]7-max-(preview|2026-05-17)|^qwen3[.-]8-2[.-]4t|^qwq/, ['low', 'medium', 'high']],
      [/^qwen(4|3[.-][5-8])-(?!.*omni)|^qwen-(plus|flash)/, ['none', 'low', 'medium', 'high']],
    ], maxParam: 'max_tokens',
    suggest: ['qwen3.8-flash'],
    blurb: 'Qwen through Alibaba Cloud Model Studio. Keys are tied to a region: change the base URL if yours is not Singapore.',
  },
  deepseek: {
    id: 'deepseek', name: 'DeepSeek', kind: 'openai', base: 'https://api.deepseek.com/v1',
    keyUrl: 'https://platform.deepseek.com/api_keys', billUrl: 'https://platform.deepseek.com/top_up', keyHint: 'sk-…',
    // reasoning_effort: none | low | high | max, default high, and thinking on when nothing
    // is sent; minimal, medium and xhigh are taken too and mapped (api-docs.deepseek.com,
    // read 2026-12-08). Sent nothing, every request thought at High whatever was chosen.
    effort: 'reasoning_effort', effortModels: /^deepseek/, effortMax: 'max', maxParam: 'max_tokens', echoReasoning: true, noParallel: true,
    suggest: ['deepseek-v4.1-flash'],
    blurb: 'DeepSeek models from the official API.',
  },
  subq: {
    id: 'subq', name: 'SubQ', kind: 'openai', base: 'https://api.subq.ai/v1',
    keyUrl: 'https://console.subq.ai/api-keys', billUrl: 'https://console.subq.ai', keyHint: 'sk-…',
    // reasoning_effort: low | high | max (default high; minimal/medium/xhigh are mapped).
    // Reasoning cannot be turned off ("none" returns 400). docs.subq.ai, read 2026-12-10.
    effort: 'reasoning_effort', effortModels: /^subq-savant/, effortMin: 'low', effortMax: 'max', maxParam: 'max_tokens', noParallel: true, publicModels: true,
    suggest: ['subq-savant-latest', 'subq-savant-1.4'],
    blurb: 'SubQ Savant from Subquadratic, a reasoning model with 4M tokens of context.',
  },
  xai: {
    id: 'xai', name: 'xAI (Grok)', kind: 'openai', base: 'https://api.x.ai/v1',
    keyUrl: 'https://console.x.ai', billUrl: 'https://console.x.ai', keyHint: 'xai-…',
    // Only 4.3 can turn reasoning off; "none" is a 400 on the others (docs.grok.com, read 2026-12-26).
    effort: 'reasoning_effort', efforts: [
      [/^grok-4[.-][67]/, ['low', 'medium', 'high', 'xhigh']], [/^grok-4[.-]5/, ['low', 'medium', 'high']], [/^grok-4[.-]3/, ['none', 'low', 'medium']],
    ], maxParam: 'max_tokens',
    blurb: 'Grok models from xAI.',
  },
  mistral: {
    id: 'mistral', name: 'Mistral', kind: 'openai', base: 'https://api.mistral.ai/v1',
    keyUrl: 'https://console.mistral.ai/api-keys', billUrl: 'https://console.mistral.ai/billing', keyHint: '…',
    // docs.mistral.ai "Reasoning", read 2026-12-26. Small and Medium only have off and high.
    effort: 'reasoning_effort', efforts: [
      [/^mistral-large-4/, ['low', 'medium', 'high']], [/^mistral-(small-(2603|latest)|medium-(3[.-]5|latest))/, ['none', 'high']],
    ], maxParam: 'max_tokens',
    blurb: 'Mistral models from La Plateforme.',
  },
  custom: {
    id: 'custom', name: 'Custom endpoint', kind: 'openai', base: '',
    keyUrl: '', billUrl: '', keyHint: 'API key',
    effort: 'reasoning_effort', effortAsked: true, maxParam: 'max_tokens', noParallel: true, editableBase: true,
    blurb: 'Any OpenAI-compatible server: Ollama, LM Studio, vLLM, Together, Groq and so on. Set its base URL.',
  },
};
// The ones a person connects with a key of their own.
export const BACKEND_IDS = Object.keys(BACKENDS).filter((id) => !BACKENDS[id].managed);
// The plan's models, for a server that hasn't sent its list yet. The first runs tasks and the second is the expert.
const BUILT_IN = [
  { id: 'fast', name: 'TuffAgent Fast', note: 'Quick and light on credits. For most tasks', ctx: 900000, vision: true, reasoning: true, efforts: ['none', 'low', 'high', 'max'], maxOut: 64000 },
  { id: 'smart', name: 'TuffAgent Smart', note: 'For hard problems. Uses credits much faster', ctx: 260000, vision: true, reasoning: true, efforts: ['low', 'medium', 'high', 'xhigh', 'max'], mandatory: true, maxOut: 32000 },
];
// The plan's models now. The server lists them with the account, and decides what runs behind each name.
export let PLAN_MODELS = BUILT_IN;
export function setPlanModels(list) {
  const next = (Array.isArray(list) ? list : []).filter((m) => /^[a-z0-9][a-z0-9-]{0,29}$/.test(m?.id) && m.name && +m.ctx > 0 && +m.maxOut > 0).map((m) => {
    // null: the server doesn't know which levels it takes.
    const efforts = Array.isArray(m.efforts) ? m.efforts.map(String) : ['low', 'medium', 'high'];
    return { id: m.id, name: String(m.name), note: String(m.note || ''), ctx: +m.ctx, vision: true, reasoning: !!efforts.length, efforts, mandatory: !!efforts.length && !efforts.includes('none'), maxOut: +m.maxOut };
  });
  const now = BUILT_IN.every((b) => next.some((m) => m.id === b.id)) ? next : BUILT_IN;
  if (JSON.stringify(now) !== JSON.stringify(PLAN_MODELS)) PLAN_MODELS = now;
}
// The session of the signed-in account. Kept out of the settings, which are backed up, synced and exported.
let planKey = '';
export const setPlanKey = (key) => { planKey = String(key || ''); };
// Whether a backend takes OpenRouter's own request fields and reports its own charges.
export const speaksOpenRouter = (be) => be?.id === OPENROUTER || !!be?.managed;

// A backend as the transport needs it: static facts, the user's base-URL override and key.
export function backendOf(id, settings = {}) {
  const b = BACKENDS[id] || BACKENDS[OPENROUTER];
  if (b.managed) return { ...b, key: planKey };
  const base = String(settings.bases?.[b.id] || b.base || '').trim().replace(/\/+$/, '');
  return { ...b, base, key: String(settings.keys?.[b.id] || '').trim() };
}

// A model reference as stored in settings and recents: OpenRouter ids stay bare
// (they already carry a vendor prefix); everything else is "backend::model".
export const modelRef = (backend, model) => (backend === OPENROUTER ? model : `${backend}::${model}`);
export function parseRef(ref = '') {
  const i = String(ref).indexOf('::');
  return i < 0 ? { backend: OPENROUTER, model: String(ref) } : { backend: ref.slice(0, i), model: ref.slice(i + 2) };
}

// The fallback setting as a reference. Before settings v5 it was a bare model id on the
// main provider, whichever that was.
export const fallbackRef = (fallback, backend, v = 5) => (fallback && (+v || 1) < 5 && !String(fallback).includes('::') ? modelRef(backend, fallback) : fallback || '');

// ── Matching a provider's own model id to the OpenRouter catalog ──
// "claude-sonnet-5-5", "claude-sonnet-5.5" and "anthropic/claude-sonnet-5.5" all
// normalize alike, so a direct model borrows OpenRouter's capability and price data.
export const normId = (id = '') => String(id).toLowerCase().replace(/^[^/]*\//, '').replace(/^~/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export function catalogMatch(catalog, model) {
  if (!Array.isArray(catalog) || !model) return null;
  const want = normId(model);
  return catalog.find((m) => normId(m.id) === want) || null;
}

// Capabilities for first-party models not listed on OpenRouter, so vision, context
// size, output headroom and reasoning limits (e.g. mandatory reasoning) still work.
const SUBQ_SAVANT = { ctx: 4000000, vision: true, reasoning: true, efforts: ['low', 'high', 'max'], mandatory: true, maxOut: 65536 };
export function knownModel(model = '') {
  const n = normId(model);
  if (n === 'subq-savant-latest') return { ...SUBQ_SAVANT, name: 'SubQ Savant Latest' };
  const v = /^subq-savant-(\d+(?:-\d+)*)$/.exec(n);
  if (v) return { ...SUBQ_SAVANT, name: `SubQ Savant ${v[1].replace(/-/g, '.')}` };
  if (n.startsWith('subq-savant')) return { ...SUBQ_SAVANT, name: 'SubQ Savant' };
  return null;
}

// Leading provider or brand name already shown by the model chip's icon, dropped
// only when the chip runs out of room for the full name (e.g. "DeepSeek V4.1
// Flash 1017" → "V4.1 Flash 1017", "Claude Opus 5.6" → "Opus 5.6").
const PROVIDER_PREFIX = /^(?:anthropic|claude|deepseek|openai|google|gemini|x[\s-]?ai|grok|meta|mistral(?:\s*ai)?|alibaba|qwen|moonshot(?:\s*ai)?|kimi|perplexity|cohere|nvidia|microsoft|amazon|z[\s.-]?ai|zhipu(?:\s*ai)?|thudm|minimax|subquadratic|subq|openrouter)(?:[\s\-_/]+|(?=\d))/i;
export function shortModelName(name, id = '') {
  let s = String(name || '').trim();
  if (!s) return '';
  const colon = s.replace(/^[^:]+:\s+/, '').trim();
  if (colon) s = colon;
  const strip = (re) => {
    const next = s.replace(re, '').trim();
    if (next && next !== s) { s = next; return true; }
    return false;
  };
  for (let i = 0; i < 2; i++) if (!strip(PROVIDER_PREFIX)) break;
  const rawProv = String(id || '').includes('/') ? String(id).split('/')[0].replace(/^~/, '') : '';
  if (rawProv.length >= 2) {
    const variants = [rawProv, rawProv.replace(/[-_.]?ai$/i, '')].filter((p) => p.length >= 2);
    for (const p of variants) {
      const parts = p.split(/[^a-z0-9]+/i).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      if (!parts.length) continue;
      if (strip(new RegExp(`^${parts.join('[\\s\\-_.]*')}[\\s\\-_/]+`, 'i'))) break;
    }
  }
  return s;
}

// ── Prices (USD per token) ──
// First-party Claude rates, so costs are right even before the catalog loads.
// cr = cache read per token when it differs from the default of a tenth of input.
const per = (n) => n / 1e6;
export const KNOWN_PRICES = {
  'claude-fable-5-2': { in: per(8), out: per(40), cr: per(0.2) },
  'claude-fable-5-1': { in: per(10), out: per(50) },
  'claude-fable-5': { in: per(10), out: per(50) },
  'claude-opus-5-5': { in: per(4), out: per(20), cr: per(0.2) },
  'claude-opus-5': { in: per(5), out: per(25) },
  'claude-opus-4-8': { in: per(5), out: per(25) },
  'claude-opus-4-7': { in: per(5), out: per(25) },
  'claude-opus-4-6': { in: per(5), out: per(25) },
  'claude-sonnet-5-5': { in: per(2), out: per(10), cr: per(0.1) },
  'claude-sonnet-5': { in: per(2), out: per(10) },
  'claude-sonnet-4-6': { in: per(3), out: per(15) },
  'claude-haiku-5-5': { in: per(0.1), out: per(0.5) },
  'claude-haiku-4-5': { in: per(1), out: per(5) },
  // SubQ Savant preview rates (docs.subq.ai/using-the-api/models/, read 2026-12-10: free in preview).
  'subq-savant-1-4': { in: 0, out: 0 },
  'subq-savant-latest': { in: 0, out: 0 },
};

// How far above the median host price a host may charge before it is skipped. The
// catalog lists the cheapest host, which is often tiny or down, so it is no base.
// 1.5 let "fast" (sort by latency) settle on a host at 7.5x the cheapest input
// price for DeepSeek V4.1 Flash; an agent's bill is almost all input tokens.
export const PRICE_CAP_FACTOR = 1;
// OpenRouter's provider.max_price (USD per million tokens) from a model's hosts
// ([{ pin, pout, up }] per token, up = uptime %), or null when too few hosts report.
export function priceCap(hosts, factor = PRICE_CAP_FACTOR) {
  const ok = (hosts || []).filter((h) => +h.pin > 0 && +h.pout > 0 && (h.up == null || +h.up >= 90));
  if (ok.length < 4) return null;
  const med = (k) => { const v = ok.map((h) => +h[k]).sort((a, b) => a - b); return (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2; };
  const r = (v) => +(v * 1e6 * factor).toPrecision(4);
  return { prompt: r(med('pin')), completion: r(med('pout')) };
}

export const priceKey = (backend, model) => `${backend}:${model}`;

// The price to bill a model at, and where it came from: 'override' (typed in
// settings), 'reported' (OpenRouter bills the real cost itself), 'known',
// 'catalog' or null when nothing is known.
export function priceFor(backend, model, { catalog = [], overrides = {} } = {}) {
  const o = overrides[priceKey(backend, model)];
  if (Array.isArray(o) && o.length === 2 && o.every((n) => Number.isFinite(+n) && +n >= 0)) {
    return { in: per(+o[0]), out: per(+o[1]), source: 'override' };
  }
  if (backend === PLAN) return null;
  if (backend === OPENROUTER) {
    const m = catalog.find((x) => x.id === model);
    return m ? { in: m.pin || 0, out: m.pout || 0, cr: m.pcr, cw: m.pcw, source: 'reported' } : null;
  }
  const known = KNOWN_PRICES[normId(model)];
  if (known) return { ...known, source: 'known' };
  const m = catalogMatch(catalog, model);
  return m ? { in: m.pin || 0, out: m.pout || 0, cr: m.pcr, cw: m.pcw, source: 'catalog' } : null;
}

// Token counts in one shape, whatever the provider called them.
export function normUsage(u) {
  if (!u || typeof u !== 'object') return null;
  const num = (v) => (Number.isFinite(+v) ? +v : 0);
  const cached = num(u.cached_tokens ?? u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? u.cache_read_input_tokens);
  const written = num(u.cache_write_tokens ?? u.prompt_tokens_details?.cache_write_tokens ?? u.cache_creation_input_tokens);
  const prompt = num(u.prompt_tokens ?? u.input_tokens);
  const completion = num(u.completion_tokens ?? u.output_tokens);
  return { ...u, prompt_tokens: prompt, completion_tokens: completion, total_tokens: num(u.total_tokens) || prompt + completion, cached_tokens: cached, cache_write_tokens: written };
}

// Provider performance over many calls. A call is { tok, ms, ttft }: output tokens over
// the milliseconds the provider spent streaming them, and the wait for the first piece.
// Either half may be missing (a reply too short to time still has a latency). A summary
// is { tok, ms, min, max, n, lat, latMin, latMax, ln }: tok/ms are summed, so the average
// speed is weighted by tokens rather than by call; min/max are tok/s; lat is summed ms.
// Either side may be a call, a summary or missing.
export function mergePerf(a, b) {
  const one = (s) => {
    if (!s) return null;
    if (s.n != null || s.ln != null) return s;
    const rate = s.tok > 0 && s.ms > 0 ? (s.tok / s.ms) * 1000 : 0;
    const lat = s.ttft > 0 ? s.ttft : 0;
    if (!rate && !lat) return null;
    return { tok: rate ? s.tok : 0, ms: rate ? s.ms : 0, min: rate || undefined, max: rate || undefined, n: rate ? 1 : 0, lat, latMin: lat || undefined, latMax: lat || undefined, ln: lat ? 1 : 0 };
  };
  const lo = (x, y) => (x == null ? y : y == null ? x : Math.min(x, y));
  const hi = (x, y) => (x == null ? y : y == null ? x : Math.max(x, y));
  const x = one(a), y = one(b);
  if (!x || !y) return x || y || undefined;
  return {
    tok: (x.tok || 0) + (y.tok || 0), ms: (x.ms || 0) + (y.ms || 0), min: lo(x.min, y.min), max: hi(x.max, y.max), n: (x.n || 0) + (y.n || 0),
    lat: (x.lat || 0) + (y.lat || 0), latMin: lo(x.latMin, y.latMin), latMax: hi(x.latMax, y.latMax), ln: (x.ln || 0) + (y.ln || 0),
  };
}
export const avgTps = (p) => (p && p.ms > 0 ? (p.tok / p.ms) * 1000 : 0);
export const avgLatency = (p) => (p && p.ln > 0 ? p.lat / p.ln : 0);

// Per-provider spend within a run: { [provider]: { calls, cost, tokens } }.
export function addProvider(acc, name, cost, tokens) {
  if (!name) return acc;
  const cur = acc[name] || { calls: 0, cost: 0, tokens: 0 };
  acc[name] = { calls: cur.calls + 1, cost: cur.cost + (cost || 0), tokens: cur.tokens + (tokens || 0) };
  return acc;
}
export function mergeProviders(a = {}, b = {}) {
  const out = {};
  for (const src of [a, b]) for (const [k, v] of Object.entries(src || {})) {
    const cur = out[k] || { calls: 0, cost: 0, tokens: 0 };
    out[k] = { calls: cur.calls + (v.calls || 0), cost: cur.cost + (v.cost || 0), tokens: cur.tokens + (v.tokens || 0) };
  }
  return out;
}

// What a call cost. A cost the provider reported (OpenRouter) wins; otherwise it is
// worked out from token counts and the model's price. Returns { cost, estimated }.
export function usageCost(usage, price, { anthropic = false } = {}) {
  if (!usage) return { cost: 0, estimated: false };
  // On the plan: credits, never money.
  if (Number.isFinite(usage.credits)) return { cost: 0, credits: usage.credits, estimated: false };
  if (Number.isFinite(usage.cost)) return { cost: usage.cost, estimated: false };
  if (!price) return { cost: 0, estimated: true, unpriced: true };
  const cr = usage.cached_tokens || 0, cw = usage.cache_write_tokens || 0;
  const fresh = Math.max(0, (usage.prompt_tokens || 0) - cr - cw);
  const cost = fresh * price.in + cr * (price.cr ?? price.in * 0.1) + cw * (price.cw ?? price.in * (anthropic ? 1.25 : 1)) + (usage.completion_tokens || 0) * price.out;
  return { cost, estimated: true };
}

// The effort levels a direct provider's model takes, from its `efforts`, or null.
export const effortsOf = (backend, model) => backend?.efforts?.find(([re]) => re.test(String(model).toLowerCase()))?.[1] || null;
// What is known of a model, with the levels its own provider documents in place of the
// catalog's (OpenRouter can take levels the provider itself refuses).
export function withEfforts(backend, model, info) {
  if (!backend?.efforts) return info;
  const efforts = effortsOf(backend, model);
  return efforts ? { ...info, reasoning: true, efforts, mandatory: !efforts.includes('none') || undefined } : info && { ...info, efforts: undefined };
}

// Whether to send a reasoning-effort setting for this model. Unknown models on a
// direct API get none, because a model without reasoning rejects the field.
// asked: the user picked a level, rather than leaving it on Auto.
export function canReason(backend, model, info, asked = false) {
  if (backend.efforts) return !!effortsOf(backend, model);
  if (backend.effortAsked) return asked;
  if (backend.kind === 'anthropic') return /claude-(opus|sonnet|haiku|fable|mythos)-(5|4-[6-9])/.test(String(model));
  if (!backend.effort) return false;
  if (speaksOpenRouter(backend)) return info?.reasoning !== false;
  return info?.reasoning === true || !!backend.effortModels?.test(String(model));
}

// Whether requests for this model carry Anthropic-style cache_control marks: Claude
// reads its cache only at marks, direct or through OpenRouter. The other families
// cache a matching prefix on their own and get none.
export function cacheMarks(backend, model = '') {
  if (backend?.kind === 'anthropic') return true;
  return backend?.id === OPENROUTER && String(model).includes('anthropic/');
}

// OpenRouter keeps a conversation on the host that holds its prompt cache, but
// without a session id only once it has seen a cache hit: a run's first reply and
// its second could come from two hosts, the second reading nothing from cache
// (2 of 14 Medium runs). With one, the first host is kept from the first reply
// (openrouter.ai/docs/features/prompt-caching, read 2026-12-08). One per chat;
// it also groups the chat's requests in the account's own Logs. At most 256 chars.
export function sessionKey(backendId, chatId) {
  const id = String(chatId || '').replace(/[^\w-]/g, '').slice(0, 64);
  return (backendId === OPENROUTER || backendId === PLAN) && id ? `tuff-${id}` : undefined;
}

// The output limit to ask for. Room for reasoning plus a long paste or a batch of
// calls: some providers turn reasoning effort into a share of max_tokens, which left
// too little at 8k. Not more, since that share is also how long the model may think.
// more: a reply came back cut off with nothing in it (the limit went on reasoning),
// so the rest of the run gets the room, up to what the model allows.
export const OUTPUT_CAP = { known: 16000, unknown: 8192, moreKnown: 64000, moreUnknown: 16384 };
export function outputCap(info, more = false) {
  if (info?.maxOut) return Math.min(info.maxOut, more ? OUTPUT_CAP.moreKnown : OUTPUT_CAP.known);
  return more ? OUTPUT_CAP.moreUnknown : OUTPUT_CAP.unknown;
}

// OpenRouter's provider object for a request, or undefined when there is nothing
// to say. One sort only: a :nitro or :floor suffix on the model is itself a
// sort (throughput, price), and sending sort:"latency" beside it left it to
// OpenRouter which of the two it followed. routing:"latency" asks OpenRouter
// directly for the lowest-latency host (within max_price when capped), without
// ranking hosts by whole-round time. Otherwise, when fast is on, order (host
// slugs from routing.js pickHosts) stands in for the sort, falling back to
// sort:"latency" until enough hosts are known. OpenRouter goes on to other
// hosts when none of them answers. avoid: host slugs this run has left. cap:
// { prompt, completion } max price, or null.
export function providerRouting({ backendId, model = '', fast = false, routing = 'default', cap = null, avoid = [], order = [] } = {}) {
  if (backendId !== OPENROUTER) return undefined;
  const p = {};
  const suffixed = String(model).includes(':') || routing === 'nitro' || routing === 'floor';
  if (!suffixed) {
    if (routing === 'latency') p.sort = 'latency';
    else if (fast) { if (order?.length) p.order = [...order]; else p.sort = 'latency'; }
  }
  if (cap) p.max_price = cap;
  if (avoid?.length) p.ignore = [...avoid];
  return Object.keys(p).length ? p : undefined;
}

// Opt-in OpenRouter routing suffix (:nitro for speed, :floor for lowest price).
// Leaves explicit suffixes and non-OpenRouter models untouched.
export function applyRoutingSuffix(backendId, model, routing = 'default') {
  const m = String(model || '').trim();
  if (backendId !== OPENROUTER || !m || m.includes(':')) return m;
  if (routing === 'nitro' || routing === 'floor') return `${m}:${routing}`;
  return m;
}
