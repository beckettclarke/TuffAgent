// What the agent is doing right now. A strip at the top of the composer shows
// an ASCII meter whose pattern follows the phase, the phase's (or the tool's)
// icon and label, and how long the phase has run. The phase is also mirrored to
// the header status and to body[data-phase], which the composer ring and the
// field key off.
import { fa } from './icons.js';

const NAMES = { wait: 'Waiting', think: 'Thinking', write: 'Writing', plan: 'Planning', act: 'Acting' };
const ICONS = { wait: 'hourglass-half', think: 'brain', write: 'pen-nib', plan: 'route', act: 'bolt' };
const W = 12;
const BRAILLE = '⠁⠂⠄⡀⢀⠠⠐⠈⠃⠅⠘⠨⠰⡁⢁⠑⠡⠊⠌⡂⢂⠆⠰⠔';
const BARS = '▁▂▃▄▅▆▇█';
const cells = (f) => Array.from({ length: W }, (_, i) => f(i)).join('');

const METERS = {
  // A head sweeping back and forth.
  wait: (f) => {
    const p = W - 1 - Math.abs((f % (2 * W - 2)) - (W - 1));
    return cells((i) => ['█', '▓', '░'][Math.abs(i - p)] || '·');
  },
  // Sparse braille that never settles.
  think: (f) => cells((i) => (Math.random() < .55 + .45 * Math.sin(i * .7 + f * .35)
    ? BRAILLE[(Math.random() * BRAILLE.length) | 0] : ' ')),
  // A level meter rolling left to right.
  write: (f) => cells((i) => BARS[Math.round((Math.sin(f * .45 - i * .8) * .5 + .5) * (Math.random() * .3 + .7) * (BARS.length - 1))]),
  // Cells filling in as the call is written out.
  plan: (f) => { const n = f % (W + 4); return cells((i) => (i < n ? '▰' : '▱')); },
  // Hatching sliding right.
  act: (f) => cells((i) => ((i - f) % 4 + 4) % 4 < 2 ? '╱' : ' '),
};
const FPS = { wait: 14, think: 10, write: 14, plan: 9, act: 16 };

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
  const line = document.body.dataset.loader === 'line';
  rest('tracer', !(line && !timed && TRACE.includes(phase)));
  rest('bouncer', !(line && BOUNCE.includes(phase)));
}
// Nothing runs when the panel opens.
document.body.classList.add('tracer-off', 'bouncer-off');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let kind = '', key = '', timed = false, t0 = 0, frame = 0, tick = 0;

// The ASCII meter is out of sight with the line loader: only the time is kept up then.
const metered = () => document.body.dataset.loader !== 'line';
function paint() {
  if (metered()) $('#actMeter').textContent = METERS[kind](reduce.matches ? 0 : frame++);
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
    if (next !== kind) { t0 = performance.now(); frame = 0; }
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
    if (!reduce.matches) tick = setInterval(paint, metered() ? 1000 / FPS[kind] : 100);
  },
  stop() {
    clearInterval(tick);
    kind = key = '';
    timed = false;
    waitBar($('#activity .act-in'), 0);
    delete document.body.dataset.phase;
    loaders('');
  },
  // The loader setting changed: the one now in use must not be left resting.
  sync() { loaders(kind); if (kind) this.tick(); },
};
