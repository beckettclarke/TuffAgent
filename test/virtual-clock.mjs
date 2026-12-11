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
