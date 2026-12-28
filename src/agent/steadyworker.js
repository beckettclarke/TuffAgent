// The timers behind schedules.js steadyTimers: { id, ms, repeat } starts one,
// { id, stop } ends it, and its id is posted back each time it goes off.
const timers = new Map();
onmessage = ({ data: { id, ms, repeat, stop } }) => {
  if (stop) { clearTimeout(timers.get(id)); timers.delete(id); return; }
  timers.set(id, repeat ? setInterval(postMessage, ms, id) : setTimeout(() => { timers.delete(id); postMessage(id); }, ms));
};
