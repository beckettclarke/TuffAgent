// Which OpenRouter host a run stays on, and when it gives up on one. OpenRouter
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

/**
 * One run's view of its hosts.
 *   base   the model's usual first-token time in ms on small text requests, from
 *          earlier runs (0 = not known yet: only a stuck reply can move the run)
 *   hosts  [{ name, slug }] for the model, to turn reply names into request slugs
 */
export class HostRouter {
  constructor({ base = 0, hosts = [] } = {}) {
    this.base = base >= ROUTE.BASE_FLOOR_MS ? base : 0;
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

  #leave(name, why, ms, { comeBack = true } = {}) {
    const slug = hostSlug(this.hosts, name);
    if (!slug || this.avoid.includes(slug)) return null;
    this.avoid.push(slug);
    const was = { name, slug, ms: ms ?? median(this.samples.get(name) || []) };
    // A host left for its cache is no place to go back to when the next one is no faster.
    this.left = comeBack ? was : null;
    const ev = { action: 'avoid', host: name, slug, why, ms: Math.round(was.ms || 0), base: Math.round(this.base) };
    this.events.push(ev);
    return ev;
  }

  /**
   * A reply came back. honest: its first-token time is the host's own (the model
   * streamed its reasoning, or did none) and not thinking done out of sight.
   * Returns { action: 'avoid' | 'back' | 'stay', ... } when the run changes host, else null.
   */
  note({ provider, ttft, promptTokens = 0, images = 0, honest = true } = {}) {
    if (!provider) return null;
    this.current = provider;
    if (!(ttft > 0) || images > 0 || !honest || promptTokens > ROUTE.SMALL_PROMPT) return null;
    const list = this.samples.get(provider) || [];
    list.push(ttft);
    this.samples.set(provider, list);
    if (this.off) return null;
    // After a move: is the new host any better? If not, go back to the first
    // one and stop moving: the model is slow everywhere right now.
    if (this.left && provider !== this.left.name && list.length === 3 && this.left.ms > 0) {
      const now = median(list);
      if (now >= this.left.ms) {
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
    if (!this.current || !this.active) return null;
    return this.#leave(this.current, 'no reply', Math.max(waited, median(this.samples.get(this.current) || [])));
  }

  // The request was refused with hosts left out (none left under a price cap,
  // or a field the provider would not take): send without them, and stop.
  giveUp(why = 'request refused') {
    if (!this.avoid.length && this.off) return null;
    this.avoid = [];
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
}

// The stored baseline after a run. A faster run is believed quickly, a slower
// one slowly, so one bad afternoon doesn't become the new normal.
export function nextBase(base, typical) {
  if (!(typical >= ROUTE.BASE_FLOOR_MS)) return base || 0;
  if (!(base >= ROUTE.BASE_FLOOR_MS)) return Math.round(typical);
  const w = typical < base ? 0.5 : 0.1;
  return Math.round(base * (1 - w) + typical * w);
}
