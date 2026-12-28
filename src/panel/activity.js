// What the agent is doing right now. A strip at the top of the composer shows
// the phase's (or the tool's) icon and label, and how long the phase has run.
// The phase is also mirrored to the header status and to body[data-phase],
// which the composer ring and the field key off.
import { fa } from './icons.js';

const NAMES = { wait: 'Waiting', think: 'Thinking', write: 'Writing', plan: 'Planning', act: 'Acting' };
const ICONS = { wait: 'hourglass-half', think: 'brain', write: 'pen-nib', plan: 'route', act: 'bolt' };

const $ = (s) => document.querySelector(s);

// The line loaders (the trace round the composer, the bar that bounces under
// its rim) are CSS animations that never end. Shown or
// not, they made the panel style, lay out and paint 60 times a second, with no
// run going on at all. Each one now rests while it is out of sight: a class on
// body pauses it (sidepanel.css), added a moment after the loader has faded out
// (its fade is .35s) and taken off before it fades back in, so a loader that
// can be seen is always moving.
const REST_AFTER_MS = 500;
const TRACE = ['write', 'plan', 'act'], BOUNCE = ['wait', 'think'];
const resting = { tracer: 0, bouncer: 0 };
function rest(name, off) {
  const cls = `${name}-off`, list = document.body.classList;
  if (!off) { clearTimeout(resting[name]); resting[name] = 0; list.remove(cls); return; }
  if (resting[name] || list.contains(cls)) return;
  resting[name] = setTimeout(() => { resting[name] = 0; list.add(cls); }, REST_AFTER_MS);
}
// phase: the one being shown, '' when nothing runs. A timed wait has its bar
// instead of the line round the box.
function loaders(phase) {
  document.body.classList.toggle('timed', timed);
  rest('tracer', timed || !TRACE.includes(phase));
  rest('bouncer', !BOUNCE.includes(phase));
}
// Nothing runs when the panel opens.
document.body.classList.add('tracer-off', 'bouncer-off');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let kind = '', key = '', timed = false, t0 = 0, tick = 0;

function paint() {
  const s = (performance.now() - t0) / 1000;
  $('#actTime').textContent = s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}m ${String(Math.floor(s % 60)).padStart(2, '0')}s`;
}

// A bar along the bottom of box that fills over ms; 0 takes it away.
export function waitBar(box, ms) {
  box.querySelector(':scope > .wait-bar')?.remove();
  if (!ms) return;
  const bar = document.createElement('i');
  bar.className = 'wait-bar';
  bar.setAttribute('aria-hidden', 'true');
  bar.style.setProperty('--wait', `${ms}ms`);
  box.appendChild(bar);
}

export const activity = {
  // kind: wait | think | write | plan | act. label replaces the phase name;
  // iconHtml replaces the phase icon (a tool's own icon while it runs); span is
  // how long a wait can run (ms), shown as a bar filling along the strip.
  set(next, label = '', iconHtml = '', span = 0) {
    const k = `${next}|${label}|${iconHtml}|${span}`;
    if (k === key) return;
    key = k;
    if (next !== kind) t0 = performance.now();
    kind = next;
    timed = span > 0;
    document.body.dataset.phase = kind;
    loaders(kind);
    $('#actLabel').textContent = label || NAMES[kind];
    $('#actIcon').innerHTML = iconHtml || fa(ICONS[kind]);
    waitBar($('#activity .act-in'), span);
    this.tick();
  },
  tick() {
    clearInterval(tick);
    paint();
    if (!reduce.matches) tick = setInterval(paint, 100);
  },
  stop() {
    clearInterval(tick);
    kind = key = '';
    timed = false;
    waitBar($('#activity .act-in'), 0);
    delete document.body.dataset.phase;
    loaders('');
  },
};
