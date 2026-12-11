// Replay script for scripts/bench-replay.mjs: the office-flow run with the mock
// playing an OpenRouter host that works (300 ms to start) for five replies and
// then begins to queue: every later reply takes 20 s to start. No baseline is
// stored, so the only signal is a reply that doesn't start. "FastHost" answers
// in 80 ms once SlowHost is left out of the request. On 2026-12-01 a real host
// did this in bursts: resends went back into its queue (6 s, 12 s, then 25 s for
// one reply). A made-up provider: it checks the resend goes elsewhere.
import flow from './office-flow.mjs';

const HEALTHY = 5;
export default {
  ...flow,
  name: 'stuck-host',
  timeout: 400000,
  patch(seed, base) {
    seed.settings = { ...seed.settings, backend: 'openrouter', keys: { openrouter: 'replay' }, bases: { openrouter: base }, capPrice: false };
  },
  host(body, k, state) {
    if ((body.provider?.ignore || []).some((s) => /slowhost/i.test(s))) return { name: 'FastHost', delay: 80 };
    const sent = (state.slowSent = (state.slowSent || 0) + 1) - 1;
    return { name: 'SlowHost', delay: sent < HEALTHY ? 300 : 20000 };
  },
};
