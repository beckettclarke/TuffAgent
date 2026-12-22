// Which OpenRouter host a run starts on (pickHosts), and when it gives up on one. OpenRouter
// keeps a run on the host that holds its prompt cache, so a host that starts
// queueing keeps the run: on a bad day every round waited two to three times
// its usual first-token time, and a resend went straight back into the same
// queue (6 s, then 12 s, then 25 s for one reply). The run's own first-token
// times say when that is happening; the host is then left out of the following
// requests (provider.ignore), which costs one cold prompt cache.
// Pure logic, no browser APIs.

export const ROUTE = {
  // Hosts a run may leave before it stops trying: past this the model is slow everywhere.
  MAX_AVOID: 3,
  // Replies from one host before its typical first-token time is judged.
  MIN_SAMPLES: 4,
  // Slow = this many times the model's usual first-token time, and at least this much over it.
  SLOW_FACTOR: 2,
  SLOW_MARGIN_MS: 700,
  // First-token time grows with the prompt, so only requests up to this size are
  // compared (every run starts under it); a long run's late rounds are not "slow".
  SMALL_PROMPT: 25000,
  // Replies a run needs before it may move the stored baseline.
  BASE_MIN_SAMPLES: 6,
  // A baseline under this is noise (a local model, a cached reply).
  BASE_FLOOR_MS: 150,
  // A host that lists a cache-read price but reads (almost) nothing from cache on
  // this many requests in a row, each repeating the one before it word for word,
  // is left: Makora served one DeepSeek run 22 such requests uncached, 89% of
  // its $0.23. Only prompts this size and up count (hosts cache from ~1k tokens).
  CACHE_MISSES: 3,
  CACHE_MIN_PROMPT: 4000,
  // Under this share of the previous prompt read from cache counts as a miss.
  CACHE_HIT_SHARE: 0.25,
  // Streamed tokens from a host before its writing speed is judged.
  MIN_WRITTEN: 400,
};

// Choosing the host a run starts on. A round is the wait for the first token plus
// the writing, and the logs split them 38% to 44% of a run: sorting on the wait
// alone kept runs on a host that started in 1.2 s and wrote 171 tok/s while
// another started in 0.8 s, wrote 227 tok/s and charged a fifth less.
export const PICK = {
  // Tokens a typical round writes (280 on average over 1,516 logged rounds), and reads.
  OUT: 280, FRESH: 3000, CACHED: 34000,
  // This browser's own replies from a host weigh as much as its published figures at this many.
  OWN: 6,
  // Own figures older than this say little about today.
  OWN_MAX_AGE_MS: 14 * 864e5, OWN_MAX_N: 40,
  // The host the chat was just on holds its prompt cache: another has to be clearly faster.
  STAY: 0.85, STAY_MS: 10 * 60e3,
  // Hosts this close to the fastest count as equal, and the cheapest round goes first.
  TIE: 1.1,
  MIN_UP: 90,
  // Hosts named in order; OpenRouter falls through to the rest by itself.
  MAX: 3,
};

const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// OpenRouter names a host in replies ("InferenceNet") and by slug in requests
// ("inference-net"). hosts: [{ name, slug }] from the model's endpoint list.
// Without the list the name itself is sent, which OpenRouter also takes.
export function hostSlug(hosts, name) {
  if (!name) return '';
  const want = String(name).trim().toLowerCase();
  const hit = (hosts || []).find((h) => String(h.name || '').trim().toLowerCase() === want && h.slug);
  return hit ? hit.slug : String(name).trim();
}

// How long a typical round takes on a host, in ms (0 = not known). lat, tps: its
// published first-token time (ms) and tokens per second. own: { ttft, tps, n, at }
// from this browser's earlier runs.
export function roundMs({ lat = 0, tps = 0 } = {}, own = null, now = Date.now()) {
  const mine = own && own.ttft > 0 && own.tps > 0 && own.n > 0 && !(now - (own.at || 0) > PICK.OWN_MAX_AGE_MS) ? own : null;
  const w = mine ? (lat > 0 && tps > 0 ? mine.n / (mine.n + PICK.OWN) : 1) : 0;
  const t = (mine ? mine.ttft * w : 0) + (w < 1 ? lat * (1 - w) : 0);
  const r = (mine ? mine.tps * w : 0) + (w < 1 ? tps * (1 - w) : 0);
  return t > 0 && r > 0 ? t + (PICK.OUT / r) * 1000 : 0;
}
// What a typical round costs on a host, for ties.
const roundCost = (h) => PICK.FRESH * (h.pin || 0) + PICK.CACHED * (h.pcr || h.pin || 0) + PICK.OUT * (h.pout || 0);

/**
 * The hosts a run should be sent to first, fastest whole round first, as slugs
 * for provider.order ([] when too little is known to rank them: at least two).
 *   hosts  [{ name, slug, pin, pout, pcr, up, lat, tps }] the model's endpoints
 *   own    { [name]: { ttft, tps, n, at } } from earlier runs
 *   cap    { prompt, completion } max price per million, or null
 *   stay   name of the host the chat was just on (it holds the prompt cache)
 */
export function pickHosts({ hosts = [], own = {}, cap = null, stay = '', now = Date.now() } = {}) {
  const best = new Map();
  for (const h of hosts || []) {
    if (!h?.slug || (h.up != null && h.up < PICK.MIN_UP)) continue;
    if (cap && ((h.pin || 0) * 1e6 > cap.prompt * 1.0001 || (h.pout || 0) * 1e6 > cap.completion * 1.0001)) continue;
    let ms = roundMs(h, own?.[h.name], now);
    if (!ms) continue;
    if (stay && h.name === stay) ms *= PICK.STAY;
    const was = best.get(h.slug), cost = roundCost(h);
    if (!was || ms < was.ms || (ms === was.ms && cost < was.cost)) best.set(h.slug, { slug: h.slug, ms, cost });
  }
  const list = [...best.values()].sort((a, b) => a.ms - b.ms);
  if (list.length < 2) return [];
  const near = list.filter((h) => h.ms <= list[0].ms * PICK.TIE).sort((a, b) => a.cost - b.cost);
  return [...near, ...list.slice(near.length)].slice(0, PICK.MAX).map((h) => h.slug);
}

// A run's per-host figures folded into the stored ones, each weighted by its replies.
export function mergeHostStats(stored = {}, run = {}, at = Date.now()) {
  const out = { ...stored };
  for (const [name, r] of Object.entries(run)) {
    const o = out[name], n0 = o?.n > 0 ? Math.min(o.n, PICK.OWN_MAX_N) : 0;
    const mix = (a, b) => (n0 && a > 0 ? (a * n0 + b * r.n) / (n0 + r.n) : b);
    out[name] = { ttft: Math.round(mix(o?.ttft, r.ttft)), tps: +mix(o?.tps, r.tps).toFixed(1), n: Math.min(PICK.OWN_MAX_N, n0 + r.n), at };
  }
  return out;
}

/**
 * One run's view of its hosts.
 *   base   the model's usual first-token time in ms on small text requests, from
 *          earlier runs (0 = not known yet: only a stuck reply can move the run)
 *   tps    the model's usual writing speed, from the same runs (0 = not known yet)
 *   hosts  [{ name, slug }] for the model, to turn reply names into request slugs
 */
export class HostRouter {
  constructor({ base = 0, tps = 0, hosts = [] } = {}) {
    this.base = base >= ROUTE.BASE_FLOOR_MS ? base : 0;
    this.tps = tps > 0 ? tps : 0;
    this.order = []; // slugs to try first (pickHosts), fixed once the run starts
    this.written = new Map(); // host name → { tok, ms, n } streamed
    this.hosts = hosts;
    this.avoid = []; // slugs left out of this run's requests
    this.samples = new Map(); // host name → first-token times that count
    this.current = '';
    this.left = null; // { name, slug, ms }: the host last moved away from
    this.off = false;
    this.events = [];
    this.prev = null; // { provider, prompt }: the last reply, for the cache check
    this.misses = 0; // requests in a row its host served without its cache
  }

  get active() { return !this.off && this.avoid.length < ROUTE.MAX_AVOID; }
  // The order requests carry: the picked hosts, without any this run has left.
  get prefer() { return this.order.filter((s) => !this.avoid.includes(s)); }

  // A host's writing speed so far this run (0 until it has written enough to time).
  #speed(name) {
    const w = this.written.get(name);
    return w && w.n >= 3 && w.tok >= ROUTE.MIN_WRITTEN && w.ms > 0 ? (w.tok / w.ms) * 1000 : 0;
  }
  // Its typical round: the wait, plus the writing when both hosts compared have a speed.
  #round(ms, tps, other) { return ms + (tps > 0 && other > 0 ? (PICK.OUT / tps) * 1000 : 0); }

  #leave(name, why, ms, { comeBack = true } = {}) {
    const slug = hostSlug(this.hosts, name);
    if (!slug || this.avoid.includes(slug)) return null;
    this.avoid.push(slug);
    const was = { name, slug, ms: ms ?? median(this.samples.get(name) || []), tps: this.#speed(name) };
    // A host left for its cache is no place to go back to when the next one is no faster.
    this.left = comeBack ? was : null;
    const ev = { action: 'avoid', host: name, slug, why, ms: Math.round(was.ms || 0), base: Math.round(this.base) };
    this.events.push(ev);
    return ev;
  }

  /**
   * A reply came back. honest: its first-token time is the host's own (the model
   * streamed its reasoning, or did none) and not thinking done out of sight.
   * speed: { tok, ms } the reply streamed, or null when it was too short to time.
   * Returns { action: 'avoid' | 'back' | 'stay', ... } when the run changes host, else null.
   */
  note({ speed = null, ...reply } = {}) {
    const { provider } = reply;
    if (!provider) return null;
    this.current = provider;
    if (speed?.tok > 0 && speed.ms > 0) {
      const w = this.written.get(provider) || { tok: 0, ms: 0, n: 0 };
      this.written.set(provider, { tok: w.tok + speed.tok, ms: w.ms + speed.ms, n: w.n + 1 });
    }
    return this.#noteWait(reply) || this.#noteWriting(provider);
  }

  // Writing is as much of a round as the wait for it: a host that starts on time
  // and then writes at half the model's usual speed is left the same way. Pictures
  // and long prompts don't slow writing, so every reply counts.
  #noteWriting(provider) {
    const w = this.written.get(provider);
    if (!this.tps || !this.active || !w || w.n < ROUTE.MIN_SAMPLES) return null;
    const tps = this.#speed(provider);
    if (!tps || tps >= this.tps / ROUTE.SLOW_FACTOR) return null;
    const ev = this.#leave(provider, 'slow writing');
    if (ev) Object.assign(ev, { tps: Math.round(tps), usual: Math.round(this.tps) });
    return ev;
  }

  #noteWait({ provider, ttft, promptTokens = 0, images = 0, honest = true }) {
    if (!(ttft > 0) || images > 0 || !honest || promptTokens > ROUTE.SMALL_PROMPT) return null;
    const list = this.samples.get(provider) || [];
    list.push(ttft);
    this.samples.set(provider, list);
    if (this.off) return null;
    // After a move: is the new host any better? If not, go back to the first
    // one and stop moving: the model is slow everywhere right now.
    if (this.left && provider !== this.left.name && list.length === 3 && this.left.ms > 0) {
      const now = median(list), tps = this.#speed(provider);
      if (this.#round(now, tps, this.left.tps) >= this.#round(this.left.ms, this.left.tps, tps)) {
        this.avoid = this.avoid.filter((s) => s !== this.left.slug);
        this.off = true;
        const ev = { action: 'back', host: this.left.name, why: 'the next host was no faster', ms: Math.round(now), was: Math.round(this.left.ms) };
        this.events.push(ev);
        return ev;
      }
    }
    if (!this.base || !this.active || list.length < ROUTE.MIN_SAMPLES) return null;
    const typical = median(list.slice(-8));
    if (typical > Math.max(this.base * ROUTE.SLOW_FACTOR, this.base + ROUTE.SLOW_MARGIN_MS)) {
      return this.#leave(provider, 'slow', typical);
    }
    return null;
  }

  /**
   * A reply's cache use. reused: this request sent the previous one's messages
   * unchanged with more on the end (buildHistory found no rewrite), so a host
   * that caches should have read about the previous prompt from cache. Returns
   * an 'avoid' event when the host keeps missing, else null.
   */
  noteCache({ provider, prompt = 0, cached = 0, reused = false } = {}) {
    const prev = this.prev;
    this.prev = provider ? { provider, prompt } : null;
    if (!provider || !prev || prev.provider !== provider || !reused || prev.prompt < ROUTE.CACHE_MIN_PROMPT) return null;
    if (cached >= prev.prompt * ROUTE.CACHE_HIT_SHARE) { this.misses = 0; return null; }
    // A host with no cache price doesn't cache at all: its list price is what it costs.
    const host = (this.hosts || []).find((h) => String(h.name || '').trim().toLowerCase() === String(provider).trim().toLowerCase());
    if (!(host?.pcr > 0)) return null;
    if (++this.misses < ROUTE.CACHE_MISSES || !this.active) return null;
    this.misses = 0;
    return this.#leave(provider, 'no cache', undefined, { comeBack: false });
  }

  // A reply was cut for not starting: the host most likely holding it is the one
  // the run is on. waited: how long the cut reply had been given.
  slowStart(waited = 0) {
    if (!this.active) return null;
    // The run's very first request: it went to the first host picked.
    if (!this.current) {
      const slug = this.prefer[0];
      if (!slug) return null;
      this.avoid.push(slug);
      const ev = { action: 'avoid', host: this.hosts.find?.((h) => h.slug === slug)?.name || slug, slug, why: 'no reply', ms: Math.round(waited), base: Math.round(this.base) };
      this.events.push(ev);
      return ev;
    }
    return this.#leave(this.current, 'no reply', Math.max(waited, median(this.samples.get(this.current) || [])));
  }

  // The request was refused with hosts left out (none left under a price cap,
  // or a field the provider would not take): send without them, and stop.
  giveUp(why = 'request refused') {
    if (!this.avoid.length && !this.order.length && this.off) return null;
    this.avoid = [];
    this.order = [];
    this.off = true;
    const ev = { action: 'off', why };
    this.events.push(ev);
    return ev;
  }

  // This run's typical first-token time, for the stored baseline: its best host
  // with enough replies to judge. 0 when the run has too few to say.
  typical() {
    const lists = [...this.samples.values()];
    if (lists.flat().length < ROUTE.BASE_MIN_SAMPLES) return 0;
    const judged = lists.filter((l) => l.length >= 3).map(median);
    return judged.length ? Math.min(...judged) : median(lists.flat());
  }

  // This run's writing speed, for the stored one: its fastest host with enough to judge.
  typicalTps() { return Math.max(0, ...[...this.written.keys()].map((n) => this.#speed(n))); }

  // { [name]: { ttft, tps, n } } for each host with enough replies to say both.
  stats() {
    const out = {};
    for (const [name, list] of this.samples) {
      const tps = this.#speed(name);
      if (list.length >= 3 && tps) out[name] = { ttft: Math.round(median(list)), tps: +tps.toFixed(1), n: list.length };
    }
    return out;
  }
}

// The stored baseline after a run. A faster run is believed quickly, a slower
// one slowly, so one bad afternoon doesn't become the new normal.
export function nextBase(base, typical) {
  if (!(typical >= ROUTE.BASE_FLOOR_MS)) return base || 0;
  if (!(base >= ROUTE.BASE_FLOOR_MS)) return Math.round(typical);
  const w = typical < base ? 0.5 : 0.1;
  return Math.round(base * (1 - w) + typical * w);
}
// The same for writing speed, where faster is the higher number.
export function nextTps(base, typical) {
  if (!(typical > 0)) return base || 0;
  if (!(base > 0)) return Math.round(typical);
  const w = typical > base ? 0.5 : 0.1;
  return Math.round(base * (1 - w) + typical * w);
}
