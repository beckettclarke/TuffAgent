// Motion that CSS alone can't do: folding a finished run's steps, and moving
// list rows from where they were to where they are now.

const still = matchMedia('(prefers-reduced-motion: reduce)');
const OUT = 'cubic-bezier(.16, 1, .3, 1)';
export const calm = () => still.matches;

// Starts gently, so the words have gone before the space closes over them.
const FOLD_MS = 340, GAP = 9, FOLD = 'cubic-bezier(.45, 0, .1, 1)';
const folds = new WeakMap();
// Opens or closes `parts` (blocks in a column with GAP between them) as one: what
// they say goes first and comes back last, the space they take eases in between.
// Turned round halfway, it goes back from where it is. The caller's own class says
// which way it is meant to be; .easing keeps the parts in view until it is done.
// Only what is on screen moves: parts outside `view` are hidden for the time being.
export function fold(root, parts, on, view) {
  const going = folds.get(root);
  if (going) { going.on = on; for (const a of going.anims) a.reverse(); return; }
  if (calm() || !parts.length) return;
  root.classList.add('easing');
  const box = view.getBoundingClientRect();
  // Measured before anything is written.
  const all = parts.map((e) => { const r = e.getBoundingClientRect(); return { e, r, h: r.height, m: parseFloat(getComputedStyle(e).marginTop) || 0 }; });
  const seen = all.filter(({ r }) => r.height && r.bottom > box.top && r.top < box.bottom);
  const rest = all.filter((x) => !seen.includes(x));
  for (const { e } of rest) e.classList.add('fold-rest');
  const anims = [];
  for (const { e, h, m } of seen) {
    e.classList.add('fold-part');
    const open = { height: `${h}px`, marginTop: `${m}px` }, shut = { height: '0px', marginTop: `${-GAP}px` };
    const opts = { duration: FOLD_MS, easing: FOLD, fill: 'both' };
    anims.push(e.animate(on ? [shut, open] : [open, shut], opts));
    anims.push(e.animate(on ? [{ opacity: 0 }, { opacity: 0, offset: .25 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0, offset: .35 }, { opacity: 0 }], { duration: FOLD_MS, fill: 'both' }));
  }
  const state = { on, anims };
  folds.set(root, state);
  const end = () => {
    if (folds.get(root) !== state) return;
    folds.delete(root);
    root.classList.remove('easing');
    for (const { e } of all) e.classList.remove('fold-part', 'fold-rest');
    for (const a of anims) a.cancel();
  };
  if (!anims.length) return end();
  anims[0].onfinish = end;
}

// Where each row is in its list (by key) and how tall the sheet around it is,
// before the list is drawn again.
const inList = (e, list) => e.getBoundingClientRect().top - list.getBoundingClientRect().top;
export const places = (rows, key, list, sheet) => ({ at: new Map([...rows].map((e) => [key(e), inList(e, list)])), tall: sheet.offsetHeight });
// After it: rows that were there glide from their old place, new ones fade in, and
// a sheet as tall as its list grows or shrinks along with them.
export function glide(rows, key, list, sheet, before) {
  if (calm()) return;
  const opts = { duration: 340, easing: OUT };
  const now = [...rows].map((e) => ({ e, was: before.at.get(key(e)), top: inList(e, list) }));
  const tall = sheet.offsetHeight;
  if (before.tall && tall && before.tall !== tall) sheet.animate([{ height: `${before.tall}px` }, { height: `${tall}px` }], opts);
  for (const { e, was, top } of now) {
    if (was == null) e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease' });
    else if (Math.abs(was - top) > .5) e.animate([{ transform: `translateY(${was - top}px)` }, { transform: 'none' }], opts);
  }
}

// A thumbnail taken off: it shrinks away and the ones after it close up. The last
// one takes the row's height with it.
export function closeThumb(box, t) {
  const gone = () => { t.remove(); if (!box.children.length) box.hidden = true; };
  if (calm()) return gone();
  t.inert = true;
  const w = t.offsetWidth, h = t.offsetHeight, last = box.children.length === 1;
  t.animate([
    { width: `${w}px`, height: `${h}px`, marginRight: '0px', opacity: 1, transform: 'none' },
    { opacity: 0, offset: .55 },
    { width: '0px', height: last ? '0px' : `${h}px`, marginRight: '-6px', opacity: 0, transform: 'scale(.7)' },
  ], { duration: 220, easing: FOLD, fill: 'forwards' }).onfinish = gone;
}
