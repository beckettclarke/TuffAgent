// Replay script for scripts/bench-replay.mjs: the office-flow run again, with the
// mock model playing OpenRouter and two of its hosts. "SlowHost" takes 1.5 s to
// start every reply and sits on one of them for 30 s; "FastHost" starts in 80 ms
// and only answers once SlowHost has been left out of the request
// (provider.ignore). The stored baseline says this model usually starts in
// 400 ms. A build that routes around a slow host should finish on FastHost; one
// that doesn't waits SlowHost out. A made-up provider: it shows the routing
// works end to end, not how often a real host is slow.
import flow from './office-flow.mjs';

const STUCK_AT = 6; // the reply SlowHost never starts (0-based among the ones it is sent)
export default {
  ...flow,
  name: 'slow-host',
  timeout: 240000,
  patch(seed, base) {
    seed.settings = { ...seed.settings, backend: 'openrouter', keys: { openrouter: 'replay' }, bases: { openrouter: base }, capPrice: false };
    seed.routeBase = { 'replay-model': { ms: 400, at: Date.now() } };
  },
  host(body, k, state) {
    if ((body.provider?.ignore || []).some((s) => /slowhost/i.test(s))) return { name: 'FastHost', delay: 80 };
    const sent = (state.slowSent = (state.slowSent || 0) + 1) - 1;
    return { name: 'SlowHost', delay: sent === STUCK_AT ? 30000 : 1500 };
  },
};
