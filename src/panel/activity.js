// What the agent is doing right now. A strip at the top of the composer shows
// the 3x3 phase matrix, the phase's (or tool's) shimmering label, and how long
// the phase has run. The phase is mirrored to body[data-phase], which drives
// the matrix choreography and shimmer cadence.

const NAMES = { wait: 'Waiting', think: 'Thinking', write: 'Writing', plan: 'Planning', act: 'Acting' };

export const MATRIX_HTML = '<span class="mtx" aria-hidden="true"><i class="mtx-d mtx-1"></i><i class="mtx-d mtx-2"></i><i class="mtx-d mtx-3"></i><i class="mtx-d mtx-4"></i><i class="mtx-d mtx-5"></i><i class="mtx-d mtx-6"></i><i class="mtx-d mtx-7"></i><i class="mtx-d mtx-8"></i><i class="mtx-d mtx-9"></i></span>';

const $ = (s) => document.querySelector(s);

// The matrix and label shimmer are CSS animations that never end. Shown or not,
// they would keep the panel animating at 60 fps while idle. A class on body
// pauses them (sidepanel.css), added a moment after the activity strip has
// collapsed (.35s) and lifted immediately before a run starts.
const REST_AFTER_MS = 500;
let restTimer = 0;
function rest(off) {
  const list = document.body.classList;
  if (!off) { clearTimeout(restTimer); restTimer = 0; list.remove('loader-off'); return; }
  if (restTimer || list.contains('loader-off')) return;
  restTimer = setTimeout(() => { restTimer = 0; list.add('loader-off'); }, REST_AFTER_MS);
}
// Nothing runs when the panel opens.
document.body.classList.add('loader-off');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let kind = '', key = '', t0 = 0, tick = 0;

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
  // span is how long a wait can run (ms), shown as a bar filling along the strip.
  set(next, label = '', _iconHtml = '', span = 0) {
    const k = `${next}|${label}|${span}`;
    if (k === key) return;
    key = k;
    if (next !== kind) t0 = performance.now();
    kind = next;
    document.body.dataset.phase = kind;
    rest(false);
    $('#actLabel').textContent = label || NAMES[kind];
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
    waitBar($('#activity .act-in'), 0);
    delete document.body.dataset.phase;
    rest(true);
  },
};
