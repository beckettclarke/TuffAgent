export function virtualClock() {
  const start = performance.now();
  let elapsed = 0;
  return {
    now: () => start + elapsed,
    sleep: (ms) => {
      elapsed += Math.max(0, Number(ms) || 0);
      return Promise.resolve();
    },
  };
}

// Timers on a clock that moves only when a test says so: setTimeout and
// clearTimeout to hand to the code under test, now() for its performance.now,
// and advance(ms), which fires every timer due in that span in time order and
// lets each one's promise chains run before the next. A test that counts what
// happens in a span then counts the same on a loaded machine as on an idle one.
export function timerClock() {
  let now = 0, seq = 0;
  const due = new Map();
  const settle = () => new Promise((r) => setImmediate(r));
  return {
    now: () => now,
    setTimeout: (fn, ms = 0) => { const id = ++seq; due.set(id, { id, fn, at: now + Math.max(0, +ms || 0) }); return id; },
    clearTimeout: (id) => { due.delete(id); },
    async advance(ms) {
      const end = now + Math.max(0, +ms || 0);
      await settle();
      for (;;) {
        let next = null;
        for (const t of due.values()) if (t.at <= end && (!next || t.at < next.at)) next = t;
        if (!next) break;
        due.delete(next.id);
        now = next.at;
        next.fn();
        await settle();
      }
      now = end;
    },
  };
}
