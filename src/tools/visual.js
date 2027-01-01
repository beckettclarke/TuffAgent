// Pure visual-context, coordinate-safety and reasoning helpers.
import { classifyPrompt, autoEffort, applyInterruptedEffortFloor } from '../llm/reasoning.js';
import { readStub } from '../agent/context.js';

export class ViewRegistry {
  constructor(limit = 8) {
    this.limit = Math.max(1, limit);
    this.next = 1;
    this.tabs = new Map();
  }

  add(view, image) {
    const entry = { ...view, view_id: this.next++, image };
    const list = this.tabs.get(view.tabId) || [];
    list.push(entry);
    if (list.length > this.limit) list.splice(0, list.length - this.limit);
    this.tabs.set(view.tabId, list);
    return entry;
  }

  list(tabId) { return [...(this.tabs.get(tabId) || [])]; }
  get(tabId, id) { return this.list(tabId).find((v) => v.view_id === id) || null; }
  // full: only whole-viewport captures (no crop), e.g. as a pixel baseline.
  latest(tabId, meta, { full = false } = {}) {
    const list = this.list(tabId).filter((v) => !full || !v.origin);
    if (meta) return list.filter((v) => sameView(v, { ...meta, tabId })).at(-1) || null;
    return list.at(-1) || null;
  }
  clear(tabId) { this.tabs.delete(tabId); }
}

const sameNumber = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 0.01;
export function sameView(a, b) {
  if (!a || !b || a.tabId !== b.tabId || a.url !== b.url) return false;
  if (a.documentId && b.documentId && a.documentId !== b.documentId) return false;
  if (a.layout && b.layout && a.layout !== b.layout) return false;
  for (const k of ['w', 'h', 'dpr']) if (!sameNumber(a.viewport?.[k], b.viewport?.[k])) return false;
  // A crop (origin set, even at 0,0) is not the same view as a full capture (origin null).
  if (a.origin !== undefined && b.origin !== undefined) {
    if (!a.origin !== !b.origin) return false;
    if (a.origin && (!sameNumber(a.origin.x || 0, b.origin.x || 0) || !sameNumber(a.origin.y || 0, b.origin.y || 0))) return false;
  }
  return sameNumber(a.scroll?.x, b.scroll?.x) && sameNumber(a.scroll?.y, b.scroll?.y);
}
// Everything sameView checks except the layout fingerprint: the same page,
// document, viewport, scroll and crop, with something laid out differently.
export function sameViewExceptLayout(a, b) {
  return !!a && !!b && sameView({ ...a, layout: undefined }, { ...b, layout: undefined });
}

// A STALE_VIEW refusal can still let the input through when the only thing
// that moved is the layout fingerprint (any control in view shifting by 8 px,
// a caret, a comment card re-rendering) and the pixels around every target are
// unchanged in a fresh capture. Five refusals in Docs 1.24.0 and 1.25.0; in
// three of them the model sent the same coordinates again on the fresh view and
// the click worked. Fails closed: a crop, another page, document, viewport,
// scroll or image size, no pixel evidence, or any pixel change refuses.
// e: the coordinateView error; fresh: the new capture's view; pixel: the
// comparison of the old view's image with it around the targets.
export function staleButUnchanged(e, fresh, pixel) {
  const old = e?.view;
  return e?.code === 'STALE_VIEW' && e.layoutOnly === true && !!old && !old.origin && !!fresh && !fresh.origin
    && sameViewExceptLayout(old, fresh) && old.width === fresh.width && old.height === fresh.height
    && pixel?.changed === false;
}

export function visualError(code, message) {
  return Object.assign(new Error(`${code}: ${message}`), { code });
}

export function validateViewArgs(a = {}) {
  const hasCoord = a.x != null || a.y != null || a.to_x != null || a.to_y != null || a.dx != null || a.dy != null || a.points != null || a.paths != null || a.region != null;
  const space = a.space || (a.view_id != null && hasCoord ? 'image' : 'css');
  const view = a.view || 'auto';
  if (!['css', 'image'].includes(space)) throw visualError('INVALID_ARGUMENT', 'space must be "css" or "image".');
  if (!['auto', 'full', 'compact', 'none'].includes(view)) throw visualError('INVALID_ARGUMENT', 'view must be auto, full, compact or none.');
  if (a.view_id != null && (!Number.isInteger(+a.view_id) || +a.view_id <= 0)) throw visualError('INVALID_ARGUMENT', 'view_id must be a positive integer.');
  if (a.settle_ms != null && (!Number.isInteger(+a.settle_ms) || +a.settle_ms < 0 || +a.settle_ms > 400)) throw visualError('INVALID_ARGUMENT', 'settle_ms must be an integer from 0 to 400.');
  return { space, view, view_id: a.view_id == null ? null : +a.view_id, settle_ms: a.settle_ms == null ? null : +a.settle_ms };
}

export function validateBurstArgs(a = {}) {
  const common = validateViewArgs(a);
  const plural = Object.hasOwn(a, 'points');
  const singular = Object.hasOwn(a, 'x') || Object.hasOwn(a, 'y');
  if (plural && singular) throw visualError('INVALID_ARGUMENT', 'points is mutually exclusive with singular x/y.');
  if (!plural) {
    if (Object.hasOwn(a, 'x') !== Object.hasOwn(a, 'y')) throw visualError('INVALID_ARGUMENT', 'Both x and y are required for coordinate input.');
    return { ...common, points: null };
  }
  if (!Array.isArray(a.points) || a.points.length < 1 || a.points.length > 20) throw visualError('INVALID_ARGUMENT', 'points must be an array containing 1–20 coordinates.');
  if (['ref', 'target', 'selector', 'near', 'nth'].some((k) => a[k] != null)) throw visualError('INVALID_ARGUMENT', 'A coordinate burst cannot also name an element.');
  const points = a.points.map((p, i) => {
    if (Array.isArray(p) && p.length === 2 && typeof p[0] === 'number' && typeof p[1] === 'number' && Number.isFinite(p[0]) && Number.isFinite(p[1])) return { x: p[0], y: p[1] };
    if (!p || typeof p !== 'object' || Array.isArray(p) || typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) throw visualError('INVALID_ARGUMENT', `points[${i}] needs finite numeric x and y values.`);
    if (p.clicks != null) {
      if (!Number.isInteger(p.clicks) || p.clicks < 1 || p.clicks > 3) throw visualError('INVALID_ARGUMENT', `points[${i}].clicks must be an integer from 1 to 3.`);
      return { x: p.x, y: p.y, clicks: p.clicks };
    }
    return { x: p.x, y: p.y };
  });
  return { ...common, points };
}

export function validateRepeatArgs(a = {}) {
  if (a.repeat == null) return 1;
  if (!Number.isInteger(+a.repeat) || +a.repeat < 2 || +a.repeat > 20) throw visualError('INVALID_ARGUMENT', 'repeat must be an integer from 2 to 20.');
  if (['points', 'x', 'y', 'view_id'].some((k) => a[k] != null)) throw visualError('INVALID_ARGUMENT', 'repeat requires one ordinary element target, not coordinates or a point burst.');
  if (!['ref', 'target', 'selector'].some((k) => a[k] != null)) throw visualError('INVALID_ARGUMENT', 'repeat needs a ref, target or selector.');
  if (+a.clicks > 1 || a.double) throw visualError('INVALID_ARGUMENT', 'repeat cannot be combined with double/triple-click.');
  return +a.repeat;
}

// The bends of one stroke (via), between its two ends: [[x, y], …] or [{x, y}, …].
export const VIA_MAX = 60;
function viaPoints(via, at) {
  if (!Array.isArray(via) || via.length > VIA_MAX) throw visualError('INVALID_ARGUMENT', `${at}.via must be a list of up to ${VIA_MAX} points [x, y], in order.`);
  return via.map((q, k) => {
    const [x, y] = Array.isArray(q) ? q : [q?.x, q?.y];
    if (![x, y].every((v) => typeof v === 'number' && Number.isFinite(v))) throw visualError('INVALID_ARGUMENT', `${at}.via[${k}] needs finite numeric x and y values.`);
    return { x, y };
  });
}

export function validateDragPathsArgs(a = {}) {
  const common = validateViewArgs(a);
  if (a.paths == null) return { ...common, paths: null };
  if (!Array.isArray(a.paths) || a.paths.length < 1 || a.paths.length > 20) throw visualError('INVALID_ARGUMENT', 'paths must be an array containing 1–20 independent drags.');
  if (['ref', 'target', 'selector', 'near', 'nth', 'x', 'y', 'to_ref', 'to_target', 'to_near', 'to_x', 'to_y', 'dx', 'dy'].some((k) => a[k] != null)) throw visualError('INVALID_ARGUMENT', 'paths cannot be combined with singular drag endpoints or targets.');
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  const paths = a.paths.map((p, i) => {
    if (Array.isArray(p)) {
      if (p.length === 4 && p.every(num)) return { x: p[0], y: p[1], to_x: p[2], to_y: p[3] };
      throw visualError('INVALID_ARGUMENT', `paths[${i}] tuple needs 4 finite numbers [x, y, to_x, to_y].`);
    }
    if (!p || typeof p !== 'object') throw visualError('INVALID_ARGUMENT', `paths[${i}] must be an object or [x, y, to_x, to_y] tuple.`);
    const hasRef = p.ref != null && String(p.ref).trim() !== '';
    const hasFromXY = p.x !== undefined || p.y !== undefined;
    const hasToRef = p.to_ref != null && String(p.to_ref).trim() !== '';
    const hasToXY = p.to_x !== undefined || p.to_y !== undefined;
    if (hasRef && hasFromXY) throw visualError('INVALID_ARGUMENT', `paths[${i}] cannot combine ref with x/y.`);
    if (hasToRef && hasToXY) throw visualError('INVALID_ARGUMENT', `paths[${i}] cannot combine to_ref with to_x/to_y.`);
    if (!hasRef && !(num(p.x) && num(p.y))) throw visualError('INVALID_ARGUMENT', `paths[${i}] needs ref or finite numeric x and y values.`);
    if (!hasToRef && !(num(p.to_x) && num(p.to_y))) throw visualError('INVALID_ARGUMENT', `paths[${i}] needs to_ref or finite numeric to_x and to_y values.`);
    const out = {};
    if (hasRef) out.ref = String(p.ref).trim(); else { out.x = p.x; out.y = p.y; }
    if (hasToRef) out.to_ref = String(p.to_ref).trim(); else { out.to_x = p.to_x; out.to_y = p.to_y; }
    if (p.via != null) { const via = viaPoints(p.via, `paths[${i}]`); if (via.length) out.via = via; }
    return out;
  });
  return { ...common, paths };
}

export function coordinateView(registry, { tabId, view_id, space = 'css', meta }) {
  if (view_id != null) {
    const view = registry.get(tabId, view_id);
    if (!view) throw visualError('NO_VIEW', `View ${view_id} is unknown or no longer retained. Measure a fresh screenshot.`);
    if (!meta || !sameView(view, { ...meta, tabId })) {
      // view and layoutOnly let the caller check the pixels before refusing (staleButUnchanged).
      throw Object.assign(visualError('STALE_VIEW', `View ${view_id} belongs to an earlier navigation, viewport, scroll or layout. Re-measure using a fresh view_id.`),
        { view, layoutOnly: !!meta && sameViewExceptLayout(view, { ...meta, tabId }) });
    }
    return view;
  }
  if (space === 'image') throw visualError('NO_VIEW', 'Image-space coordinates require the positive view_id of the screenshot being measured.');
  const list = registry.list(tabId);
  if (!meta) {
    if (list.length > 1) throw visualError('AMBIGUOUS_VIEW', 'The current viewport could not be identified and more than one capture is retained. Take a fresh screenshot.');
    return list[0] || null;
  }
  return registry.latest(tabId, meta);
}

// names: what the caller's arguments are called (start_x/start_y, to_x/to_y), so
// a refusal says which half is missing. "A coordinate needs finite numeric x and
// y values" was sent back four times running for a drag whose fault was a to_y
// with no to_x: nothing in it said which coordinate, or what had arrived.
export function mapPoint(point, view, space = 'css', meta, names = ['x', 'y']) {
  if (!point || !Number.isFinite(+point.x) || !Number.isFinite(+point.y) || point.x == null || point.y == null) {
    const got = (v) => (v == null ? 'missing' : JSON.stringify(v));
    throw visualError('INVALID_ARGUMENT', `A coordinate needs finite numeric x and y values: ${names[0]} is ${got(point?.x)}, ${names[1]} is ${got(point?.y)}. Pass both, or neither when aiming by ref or target. No input was sent.`);
  }
  let x = +point.x, y = +point.y;
  if (space === 'image') {
    if (!view) throw visualError('NO_VIEW', 'Image-space coordinates need a retained view.');
    const sx = view.scale?.x, sy = view.scale?.y;
    if (!(sx > 0 && sy > 0 && Number.isFinite(sx) && Number.isFinite(sy))) throw visualError('INCOMPATIBLE_SCALE', `View ${view.view_id} has no usable image-to-CSS scale.`);
    x *= sx; y *= sy;
    x += view.origin?.x || 0; y += view.origin?.y || 0;
    // 0.1 CSS px is finer than any input lands, and results stay readable ("1017.98" not "1017.9791666666667").
    x = Math.round(x * 10) / 10; y = Math.round(y * 10) / 10;
  }
  const vp = meta?.viewport || view?.viewport;
  if (!(vp?.w > 0 && vp?.h > 0)) throw visualError('NO_VIEW', 'The current CSS viewport is unknown; take a fresh screenshot.');
  if (x < 0 || y < 0 || x > vp.w || y > vp.h) {
    const imgHint = space === 'css' && view?.view_id && view.width > 0 && view.height > 0 && x >= 0 && y >= 0 && x <= view.width && y <= view.height
      ? ` If these are pixel coordinates from view_id ${view.view_id} (${view.width}×${view.height}), pass space:"image" and view_id:${view.view_id}.`
      : '';
    throw visualError('OFF_SCREEN', `(${x}, ${y}) is outside the current ${vp.w}×${vp.h} CSS viewport.${imgHint}`);
  }
  return { x, y };
}

export function mapRegion(reg, view, space = 'css', meta) {
  if (!reg) return null;
  if (space !== 'image') return reg;
  if (!view) throw visualError('NO_VIEW', 'Image-space region needs a retained view.');
  const sx = view.scale?.x, sy = view.scale?.y;
  if (!(sx > 0 && sy > 0 && Number.isFinite(sx) && Number.isFinite(sy))) throw visualError('INCOMPATIBLE_SCALE', `View ${view.view_id} has no usable image-to-CSS scale.`);
  const ox = view.origin?.x || 0, oy = view.origin?.y || 0;
  const x = Math.round((ox + reg.x * sx) * 10) / 10;
  const y = Math.round((oy + reg.y * sy) * 10) / 10;
  const w = Math.round(reg.w * sx * 10) / 10;
  const h = Math.round(reg.h * sy * 10) / 10;
  const vp = meta?.viewport || view?.viewport;
  if (vp?.w > 0 && vp?.h > 0 && (x >= vp.w || y >= vp.h || x + w <= 0 || y + h <= 0)) {
    throw visualError('OFF_SCREEN', `Region (${x}, ${y}, ${w}×${h}) is outside the current ${vp.w}×${vp.h} CSS viewport.`);
  }
  return { x, y, w, h };
}

export function initialTurnMessages(text, context, initial) {
  const visual = initial?.visual && initial.image;
  const user = {
    role: 'user',
    content: text + (context || '') + (!visual && initial?.text ? `\n\n${initial.text}` : ''),
    _display: text,
  };
  if (!visual) return [user];
  return [user, {
    role: 'user', _img: true,
    content: [
      { type: 'text', text: initial.text || 'Initial page view.' },
      { type: 'image_url', image_url: { url: initial.image } },
    ],
  }];
}

// vision: false for a model the catalog says takes no images. A coordinate click or
// drag still comes back with a capture; sent on, the provider refuses the whole request
// (and every one after it, while the image is in history), so only its text goes.
export function admitImages(items, previous = null, { vision = true } = {}) {
  const admitted = [], notes = [];
  for (const item of items) {
    const caption = item.text || `View ${item.view_id || ''}`.trim();
    if (!vision) {
      notes.push(`${caption}\nImage not sent: this model takes no image input. Work from the page text and refs.`);
      if (item.url) previous = item.url;
      continue;
    }
    if (item.url && item.url === previous) {
      notes.push(`${caption}\nImage omitted: byte-identical to the immediately preceding model image. Capture metadata is retained above.`);
      continue;
    }
    admitted.push(item);
    if (item.url) previous = item.url;
  }
  return { admitted, notes, previous };
}

// Where panning a map or board has been: which edges it has met and how far the view is
// from them. Runs crossed the same map five times over, trying an edge again they had
// already met. A drag that moved nothing met the edge it was heading for; nothing is
// said before one has, so an app that draws on a drag hears nothing of this.
export class PanLog {
  #at = new Map(); // tab → { surface, edges: { top, bottom, left, right } } (CSS px, null = not met)
  clear(tab) { if (tab == null) this.#at.clear(); else this.#at.delete(tab); }
  // Content follows the pointer: dragging down (dy > 0) shows what is above.
  note(tab, surface, { dx = 0, dy = 0, changed = null } = {}) {
    let s = this.#at.get(tab);
    if (s?.surface !== surface) this.#at.set(tab, s = { surface, edges: { top: null, bottom: null, left: null, right: null } });
    const e = s.edges;
    for (const [edge, d] of [['top', dy], ['bottom', -dy], ['left', dx], ['right', -dx]]) {
      if (changed === false) { if (d >= 20) e[edge] = 0; }
      else if (e[edge] != null) e[edge] = Math.max(0, Math.round(e[edge] - d));
    }
    const met = Object.keys(e).filter((k) => e[k] != null), left = Object.keys(e).filter((k) => e[k] == null);
    if (!met.length) return '';
    const DRAG = { top: 'down', bottom: 'up', left: 'right', right: 'left' };
    return `\nIf you are panning, edges met so far: ${met.map((k) => `${k} (${e[k] ? `now about ${e[k]}px away` : 'you are at it'})`).join(', ')}. ${left.length ? `Not met yet: ${left.map((k) => `${k} (drag ${DRAG[k]})`).join(', ')}.` : 'All four are known: what you have not seen lies between them.'}`;
  }
}

export function skippedView(points = []) {
  return {
    screenshotSkipped: true,
    pixel_changed: null,
    points: points.map((p) => ({ x: p.x, y: p.y, pixel_changed: null })),
  };
}

// ── Reasoning effort ──
// Auto starts from the prompt's class (reasoning.js): minimal for trivial,
// navigate, act and rapid prompts, low for inspect, medium for synthesize.
// TuffAgent adds its own step-ups on top: visual analysis (counting, reading a
// canvas) starts at medium, and within a run effort steps up on visual
// surfaces and repeated probing (and stays up, for the prompt cache).
export const EFFORTS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
export const effortRank = (e) => EFFORTS.indexOf(e);
const maxEffort = (a, b) => (effortRank(a) >= effortRank(b) ? a : b);
const explicit = (selected) => EFFORTS.includes(selected);
const ANALYSIS = /\b(count|how many|tally|identify|what (?:do you see|is shown)|describe the (?:image|picture|chart|map|diagram))\b/i;
const KNOWN_POINTS = /\b(?:click|tap|press)\b[^.\n]*\(\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*\)/i;
// With an expert that can see (consult), looking is the expert's job: raising
// the agent's own effort for it only bought thinking before the consult and
// re-checking its answer after (Count the shapes 00:08 → 00:19 / 00:20).
const needsMedium = (text, visual, expert = false) => !expert && (ANALYSIS.test(text) || (visual && !KNOWN_POINTS.test(text)));
// Work that will be on a drawing surface whatever page it starts from: its first
// capture raises the effort anyway, so the run starts there. 18 of 20 raises in the
// logged runs lost much or all of the prompt cache (20–35k tokens read again).
const VISUAL_TASK = /\b(?:canva|figma|excalidraw|tldraw|miro|photopea|draw\.io|whiteboard|flow ?charts?|diagrams?|posters?|flyers?|infographics?|(?:draw|sketch) (?:an?|the|me|some)|design (?:an?|the|me|some))\b/i;
// Writing that is asked for by what it is, not by a word the ported classifier knows
// (reasoning.js, kept as it is upstream): "write some notes on cellular respiration,
// make it look good" was a page edit at minimal. "The study notes" are there already.
const WRITING_TASK = /\b(?:write|make|create|draft|prepare|produce|generate|build|put together|give me|need|want|turn (?:this|it|that|these|them))\b(?:(?!\bthe\b)[^.?!\n]){0,60}?\b(?:(?:study|revision|review|lecture|class|reading|exam|cornell|chapter|unit|detailed) (?:notes|guides?)|notes (?:on|about|for|from|of|covering|explaining)|cheat ?sheets?|flash ?cards?|lesson plans?|worksheets?|practice (?:questions|problems|tests?|quiz(?:zes)?)|slide ?decks?|presentations? (?:on|about|for)|speech(?:es)?|newsletters?|brochures?)\b/i;

export function reasoningEffort(task, selected = 'auto', { visual = false, expert = false } = {}) {
  if (explicit(selected)) return selected;
  const t = String(task || '');
  const auto = maxEffort(autoEffort(classifyPrompt(t)), WRITING_TASK.test(t) ? 'medium' : 'off');
  return needsMedium(t, visual || VISUAL_TASK.test(t), expert) ? maxEffort(auto, 'medium') : auto;
}

// Looks that got nowhere, counted since the page's heading last changed. Every
// run_js and screenshot used to count, so three that each found what they were
// for raised the effort: one run read 35k tokens again over three good run_js
// calls, another 32k at round 13 of 15 over three captures spread through it.
// Counted now: a look that failed, one that repeats a call or an answer already
// seen with nothing done in between, every look past ROW in a row, a drag that
// failed (twice), a click or drag that changed nothing, and an answer the page
// turned down (twice).
const LOOKS = new Set(['run_js', 'screenshot', 'surface_inspect']);
const AIMED = new Set(['click', 'click_points', 'drag', 'drag_paths']);
export const NO_CHANGE = /pixel_changed[:=] ?false|nothing moved|did not move|nothing in the drawing changed/i;
const TURNED_DOWN = /\nNew text:[\s\S]*\b(?:incorrect|not quite|wrong answer)\b/i;
export class ProbeCount {
  static ROW = 5;
  constructor() { this.reset(); }
  reset() { this.n = 0; this.row = 0; this.seen = new Set(); }
  // sig: the call and its arguments. text: its result. kind: converge.js callKind.
  note({ name, sig = '', ok = true, text = '', kind = 'neutral' } = {}) {
    if ((name === 'drag' || name === 'drag_paths') && !ok) { this.n += 2; return this.n; }
    if (!LOOKS.has(name)) {
      if (AIMED.has(name) && NO_CHANGE.test(text)) this.n++;
      if (ok && kind === 'edit' && TURNED_DOWN.test(text)) this.n += 2;
      if (kind === 'edit') { this.row = 0; this.seen.clear(); }
      return this.n;
    }
    this.row++;
    // A capture's text names its own view, so only a script's answer can repeat.
    const said = name === 'run_js' ? `= ${text}` : '';
    if (!ok || this.seen.has(sig) || (said && this.seen.has(said)) || this.row > ProbeCount.ROW) this.n++;
    if (sig) this.seen.add(sig);
    if (said) this.seen.add(said);
    return this.n;
  }
}

// Within a run, effort only goes up: to medium for visual or analysis work, or
// after repeated probing. Dropping back at each new heading broke the prompt
// cache (7 of 12 mid-run switches had under 50% cache hits), which cost more
// than the extra thinking saved. Headings are not prompts, so they only ever
// raise effort to medium. base is the effort the run started at. expert: a
// seeing expert with calls left, which takes the visual step-up's place;
// probing that gets nowhere (ProbeCount) still raises effort, unless the work is
// done and only being checked (closing): there is little left to think about, and
// the whole history would be read again for it.
export function escalateReasoning(current, selected = 'auto', { heading = '', visual = false, probes = 0, base = 'low', expert = false, closing = false } = {}) {
  if (explicit(selected)) return selected;
  const now = current || base;
  if (effortRank(now) >= effortRank('medium')) return now;
  if ((probes >= 3 && !closing) || needsMedium(heading, visual, expert)) return 'medium';
  return now;
}

// After a run that was stopped or ended unfinished at medium or above, the
// next Auto run doesn't start at minimal (see applyInterruptedEffortFloor).
export function effortAfter(previous, effort, task) {
  if (!previous || !previous.unfinished || effortRank(previous.effort) < effortRank('medium')) return effort;
  return applyInterruptedEffortFloor(effort, classifyPrompt(task), previous.effort, task, previous.stopped ? 'aborted' : 'partial');
}

// The effort to send for a wanted level on a model that lists what it supports
// (OpenRouter: reasoning.supported_efforts, "none" = off). Unsupported levels go
// to the nearest supported one, rounding up on a tie; off only where the model
// can turn reasoning off. Returns null to send nothing.
export function fitEffort(want, { efforts, mandatory } = {}) {
  if (!want || want === 'auto') return null;
  const list = Array.isArray(efforts) && efforts.length ? efforts.map((e) => (e === 'none' ? 'off' : e)).filter((e) => EFFORTS.includes(e)) : null;
  if (!list) {
    if (want === 'off') return mandatory ? 'minimal' : 'off';
    return want === 'xhigh' || want === 'max' ? 'high' : want;
  }
  if (list.includes(want) && !(want === 'off' && mandatory)) return want;
  const on = list.filter((e) => e !== 'off');
  if (!on.length) return null;
  const r = effortRank(want === 'off' ? 'minimal' : want);
  return on.reduce((best, e) => {
    const d = Math.abs(effortRank(e) - r), db = Math.abs(effortRank(best) - r);
    return d < db || (d === db && effortRank(e) > effortRank(best)) ? e : best;
  });
}

// ── Snapshot deltas ──
// Snapshots of the same page repeat most of their lines from one view to the
// next. After a full snapshot, later ones of the same page (same tab, URL and
// kind) print only their header, the lines that are new or changed, and a
// count of the lines unchanged since that full view, plus the refs that left.
// A full one is printed again: every 20 views, on navigation, after history
// was trimmed for an overflow (the panel resets), when more than 65% of lines
// changed, and whenever the last full one is about to fall behind the point
// where old tool results are cut to 300 characters (floor, from the panel), so
// a delta never points at text the model can no longer see.
export const DELTA = { every: 20, churn: 0.65, minLines: 12, maxAdded: 30 };
const POPUP_LINE = /^\s*\[(?:f\d+)?e\d+\]\s+(?:dialog|alertdialog|menu|menuitem|menuitemcheckbox|menuitemradio|listbox|option|tooltip|alert|status)\b|\b(?:dialog|popup|modal|menu)\b/i;
const offless = (l) => l.replace(/ ·off\b/g, '');
// Google Docs moves its #heading= fragment with the caret; the page is the same.
export function viewPageUrl(url) {
  const u = String(url || '');
  return /^https:\/\/docs\.google\.com\/document\//.test(u) ? u.split('#')[0] : u;
}
export function splitSnapshot(text) {
  const s = String(text ?? '');
  const i = s.indexOf('\n\n');
  const head = i < 0 ? [] : s.slice(0, i).split('\n');
  // The header is a few short lines (title — url, viewport, focused, dialog).
  if (i < 0 || head.length > 5) return { header: [], body: s.split('\n') };
  return { header: head, body: s.slice(i + 2).split('\n') };
}
export class SnapshotDeltas {
  constructor(limits = DELTA) { this.L = limits; this.reset(); }
  reset() { this.bases = new Map(); this.seq = 0; }
  // text: a snapshot. ordinal: where its tool result sits among the run's tool
  // results (Infinity for the run's opening message, never trimmed). floor: the
  // lowest ordinal still shown in full in the next request. full: force a full one.
  apply(key, text, { ordinal, floor = 0, full = false } = {}) {
    const { header, body } = splitSnapshot(text);
    if (body.length < this.L.minLines) return text;
    const id = ++this.seq;
    const base = this.bases.get(key);
    if (!full && base && ordinal != null && base.ordinal != null && base.ordinal >= floor && base.views < this.L.every - 1) {
      const left = new Map();
      for (const l of base.body) { const k = offless(l); left.set(k, (left.get(k) || 0) + 1); }
      const added = [];
      let same = 0;
      for (const l of body) {
        const k = offless(l);
        if (left.get(k) > 0) { left.set(k, left.get(k) - 1); same++; } else added.push(l);
      }
      if (added.length <= this.L.churn * body.length) {
        base.views++;
        const goneRefs = [...left].filter(([, n]) => n > 0).map(([l]) => l.match(/^\s*\[((?:f\d+)?e\d+)\]/)?.[1]).filter(Boolean);
        const gone = [...left.values()].reduce((a, n) => a + n, 0);
        // Put newly opened popup/dialog/menu controls first, then cap added lines.
        const maxAdded = this.L.maxAdded ?? DELTA.maxAdded;
        const popup = [], rest = [];
        for (const l of added) (POPUP_LINE.test(l) ? popup : rest).push(l);
        const ordered = [...popup, ...rest];
        const shown = ordered.length > maxAdded ? ordered.slice(0, maxAdded) : ordered;
        const omitted = ordered.length - shown.length;
        const note = `[view #${id}: ${same} line${same === 1 ? '' : 's'} unchanged since view #${base.id}, not repeated` +
          (gone ? `; ${gone} gone${goneRefs.length ? ` (${goneRefs.slice(0, 30).join(', ')}${goneRefs.length > 30 ? ', …' : ''})` : ''}` : '') +
          `${added.length ? '; new or changed lines follow' : '; nothing new'}]`;
        return [...header, note, ...shown, ...(omitted ? [`… (${omitted} more new/changed line${omitted === 1 ? '' : 's'} omitted)`] : [])].join('\n');
      }
    }
    this.bases.set(key, { id, body, ordinal, views: 0 });
    return header.length ? [...header, `[view #${id}]`, '', ...body].join('\n') : [`[view #${id}]`, ...body].join('\n');
  }
}

// Whether a new message carries on from the last run ("continue", "keep going",
// or a short instruction with no question in it), as opposed to a fresh
// question. Checklist items left open by an earlier run only matter for a
// continuation; an unrelated follow-up must not be nudged about them.
const CONTINUE = /^(?:(?:ok(?:ay)?|yes|yeah|yep|sure|please|now|so|and|then|alright)[\s,.!]+)*(?:continue|keep going|go on|go ahead|carry on|resume|proceed|finish(?: it| up| the rest| the job)?|do the rest|try again|retry|one more time|keep at it|don'?t stop|you'?re not done|not done)\b/i;
const QUESTION = /^(?:what|which|who|whom|whose|why|when|where|how|is|are|was|were|do|does|did|can|could|would|should|will|tell me|explain|summari[sz]e)\b/i;
export function isContinuation(text) {
  const t = String(text || '').trim();
  if (!t) return false;
  if (CONTINUE.test(t)) return true;
  const words = t.split(/\s+/).length;
  return words <= 8 && !t.includes('?') && !QUESTION.test(t);
}

export function summarizeRun(events = []) {
  const tasks = [], byTask = new Map();
  let name = 'Run start';
  const segment = () => {
    if (!byTask.has(name)) {
      const row = { task: name, rounds: 0, model_ms: 0, ttft_ms: 0, tool_ms: 0, captures: 0, failures: 0, cost: 0, tokens: 0, tools: {} };
      byTask.set(name, row); tasks.push(row);
    }
    return byTask.get(name);
  };
  for (const e of events) {
    if (e.type === 'tool') {
      const headings = [...String(e.result || '').matchAll(/\] h[1-3] "([^"]+)"/g)];
      if (headings.length) name = headings.at(-1)[1];
      const row = segment();
      row.tools[e.name || 'unknown'] = (row.tools[e.name || 'unknown'] || 0) + 1;
      row.tool_ms += e.ms || 0;
      if (e.capture_ms != null) row.captures++;
      if (e.ok === false) row.failures++;
    } else if (e.type === 'llm') {
      const row = segment();
      row.rounds++; row.model_ms += e.ms || 0; row.ttft_ms += e.ttft || 0;
      row.cost += e.usage?.cost || 0; row.tokens += e.usage?.total_tokens || 0;
    }
  }
  return tasks;
}

// Cache-aligned message trimming cutoffs: tool results and screenshots are
// evicted in coarse batches so earlier messages stay byte-identical between
// rounds and provider prompt caches keep hitting.
const KEEP_FULL = [12, 6, 2, 1], FULL_STEP = [20, 10, 5, 1];
// Each cut makes the provider read everything after it again at the full input price,
// while leaving old results in costs their cache-read price on every call. Which is
// cheaper depends on how far apart the two prices are. Replayed on the logged chats,
// cuts every 40 results instead of 20 took input cost down 9% where a cache read is 50
// times cheaper (DeepSeek 1214) and 5% at 25 times (Opus 5.5, cache writes included),
// and changed nothing at 10–12 times (Haiku 5.5, and DeepSeek 1017 on InferenceNet). It also keeps more of
// the run in front of the model: at most 82,000 tokens instead of 73,000, so a model
// with a small context stays at 20.
export const LONG_STEP = 40;
const LONG_RATIO = 20, LONG_CONTEXT = 200_000;
// price: per token, as backends.js priceFor gives it (null when unknown).
export function trimBlock(price, context = 0) {
  const { in: input, cr, cw } = price || {};
  return cr > 0 && Math.max(+input || 0, +cw || 0) / cr >= LONG_RATIO && context >= LONG_CONTEXT ? LONG_STEP : FULL_STEP[0];
}
// Results this many behind the full cut-off are cut to 300 characters. Counted
// from the full cut-off in whole MID_STEPs, so the two cut-offs only move in the
// same request. Counted from the newest result instead (60 back) they moved 12
// results apart: a long run rewrote nearly its whole history twice per 20 results
// (a Hard run at results 72 and 80: 27% and 18% of the prompt read from cache).
const MID_GAP = [60, 20, 10, 3], MID_STEP = [20, 20, 10, 4];
const MID_CAP = [1200, 900, 600, 300];
// Steps this many results behind the brief cut-off are left out altogether, call and
// result, counted from it in whole DROP_STEPs so that this too moves only in a request
// that rewrites the history anyway. Short stubs and the calls that made them still
// add up: by step 380 of a 40-task run they were 170,000 of its 270,000 characters,
// sent again with every request. Replayed on that run, leaving them out ends it at
// about 60,000 tokens a request instead of 116,000, for 14% to 26% less by host.
const DROP_GAP = [20, 20, 10, 5], DROP_STEP = [40, 20, 10, 4];
// Calls whose result still matters later: the plan, the user's own answers, the files made.
const NEVER_DROP = new Set(['checklist', 'ask_user', 'ask_secret', 'request_help', 'output_file']);
const DROPPED = '[The oldest steps of this chat are left out here to keep the request short. They were carried out; look at the page again for anything you still need from them.]';
// Screenshots: 1–2 kept at squeeze 0. Every image in history is reprocessed on
// each call by some providers even on a cache hit: about 160 ms of first-token
// wait apiece in 1,505 logged calls, 83% of which carried at least one. A canvas
// action brings its own fresh view, so the older ones show a page that is gone.
const KEEP_IMG = [1, 1, 0, 0], IMG_STEP = [2, 2, 2, 1];
// One left behind goes too, this many replies after it: work that has moved on to
// text (a Docs run carried its opening capture through all 35 rounds) stops paying
// for it. Replayed on the logged chats, the two together take the average from 2.2
// images a call to 0.7 and input cost down 6–9%, cache breaks included.
export const IMG_STALE = 6;
// How many of the oldest screenshots are stale: worked out from the messages alone,
// so building them again gives the same answer and it never moves back.
export function staleImages(messages) {
  let floor = 0, seen = 0, replies = 0;
  for (const m of messages) {
    if (m._img) { seen++; replies = 0; }
    else if (m.role === 'assistant' && ++replies >= IMG_STALE) floor = seen;
  }
  return floor;
}
// Whether the newest screenshot is still in front of the model, and will be for a
// few replies yet: a new capture identical to it may be left out only then.
export function imageInView(messages, { squeeze = 0, imgFloor = 0 } = {}) {
  const at = messages.findLastIndex((m) => m._img);
  if (at < 0 || messages.slice(at).filter((m) => m.role === 'assistant').length > IMG_STALE / 2) return false;
  const imgs = messages.filter((m) => m._img).length;
  return trimCutoffs(0, imgs, squeeze, imgFloor).imgFrom < imgs;
}
export const MAX_SQUEEZE = KEEP_FULL.length - 1;
// The cut-off for full tool results moves in blocks of this many results, so a
// snapshot delta and its full base stay readable together only within one block.
// block: the run's trimBlock, for as long as nothing had to be squeezed.
export const trimStep = (squeeze = 0, block = FULL_STEP[0]) => (squeeze > 0 ? FULL_STEP[Math.min(3, squeeze | 0)] : block);
// Where a tool result sits, and the lowest ordinal a delta's base may have:
// the start of the result's trim block, and never before the user's message.
export function deltaFloor(ordinal, squeeze = 0, userFloor = 0, block = FULL_STEP[0]) {
  const step = trimStep(squeeze, block);
  return Math.max(userFloor, Math.floor(ordinal / step) * step);
}
export function trimCutoffs(toolCount, imgCount, squeeze = 0, minImgFrom = 0, block = FULL_STEP[0]) {
  const s = Math.max(0, Math.min(3, squeeze | 0));
  const step = trimStep(s, block);
  const fullFrom = Math.max(0, Math.floor((toolCount - KEEP_FULL[s]) / step) * step);
  const briefFrom = Math.floor(Math.max(0, fullFrom - MID_GAP[s]) / MID_STEP[s]) * MID_STEP[s];
  const baseImg = s >= 2 ? imgCount : Math.max(0, Math.floor((imgCount - KEEP_IMG[s]) / IMG_STEP[s]) * IMG_STEP[s]);
  const imgFrom = Math.min(imgCount, Math.max(baseImg, minImgFrom | 0));
  const dropFrom = Math.floor(Math.max(0, briefFrom - DROP_GAP[s]) / DROP_STEP[s]) * DROP_STEP[s];
  return { fullFrom, briefFrom, dropFrom, midCap: MID_CAP[s], imgFrom };
}
// The messages a request leaves out: every reply that only made calls, with its results
// and screenshots, before the result `dropFrom`. What the user wrote or attached stays,
// and so do the agent's own words, context files and structured document reads.
function droppedSteps(messages, toolOrd, dropFrom) {
  const out = new Set();
  if (!dropFrom) return out;
  const end = [...toolOrd].find(([, n]) => n === dropFrom)?.[0] ?? 0;
  for (let i = 0; i < end; i++) {
    const m = messages[i];
    if (m.role !== 'assistant' || !m.tool_calls?.length) continue;
    // A reply and all its results go together or not at all: providers refuse one without the other.
    let j = i + 1;
    while (j < messages.length && (messages[j].role === 'tool' || (messages[j].role === 'user' && messages[j]._img && !messages[j]._userImg))) j++;
    if (j > end) break;
    const own = messages.slice(i + 1, j);
    if (m.tool_calls.some((t) => NEVER_DROP.has(t.function?.name)) || own.some((r) => r._ctx || r._keepCap > 0)) continue;
    if (typeof m.content === 'string' ? m.content.trim() : m.content) continue;
    for (let k = i; k < j; k++) out.add(k);
  }
  return out;
}

// ── The history a request carries ──
// The stored chat as the model gets it: old tool results cut down and old
// screenshots left out at the cut-offs above, reasoning the provider doesn't
// need back removed, and (marks) cache breakpoints for providers that read
// their cache only at marked positions.
//   squeeze, imgFloor, block   as trimCutoffs takes them
//   marks               the provider takes Anthropic-style cache_control marks
//   tail                mark the newest message too (off once a provider refused it)
//   last                the state the previous call returned (null at first)
// Returns { out, state }. Building the same messages again gives the same result.
const typedTurn = (m) => m.role === 'user' && !m._img && !m._hidden;
const TRIMMED = '\n…[trimmed]';
// What a built message looked like, cheaply: enough to see where the next
// request's copy of it differs (a trim, a dropped screenshot, dropped reasoning).
function shapeOf(c) {
  const body = typeof c.content === 'string'
    ? `s${c.content.length}${c.content.slice(-12)}`
    : Array.isArray(c.content) ? `a${c.content.map((p) => (p?.text?.length || 0) + (p?.image_url?.url?.length || 0)).join(',')}` : '-';
  return `${c.role[0]}${body}|${c.reasoning_details?.length || 0}|${c.reasoning_content?.length || 0}|${c.tool_calls?.length || 0}`;
}
export function buildHistory(messages, { squeeze = 0, imgFloor = 0, block = FULL_STEP[0], marks = false, tail = true, last = null } = {}) {
  // A message sent mid-run (steer) doesn't start a new turn: the run's results
  // before it stay in full.
  const lastUser = messages.findLastIndex((m) => typedTurn(m) && !m._steer);
  const toolOrd = new Map(), imgOrd = new Map();
  let lastPriorKeep = -1;
  messages.forEach((m, i) => {
    if (m.role === 'tool') {
      toolOrd.set(i, toolOrd.size);
      if (m._keepCap > 0 && i < lastUser) lastPriorKeep = i;
    }
    if (m._img) imgOrd.set(i, imgOrd.size);
  });
  const { fullFrom, briefFrom, dropFrom, midCap, imgFrom } = trimCutoffs(toolOrd.size, imgOrd.size, squeeze, Math.max(imgFloor, staleImages(messages)), block);
  const gone = droppedSteps(messages, toolOrd, dropFrom);
  const note = gone.size ? Math.min(...gone) : -1; // where the line standing in for them goes
  // Old reasoning is most of the context on long runs (and invites the model to
  // re-argue settled steps). Drop plain reasoning text before the same cut-off as
  // tool results so the cache breaks at the same moment; signed or encrypted
  // reasoning (Anthropic, Gemini, OpenAI) is kept because providers need it back.
  const reasonFrom = fullFrom ? [...toolOrd].find(([, n]) => n === fullFrom)[0] : 0;
  let cut = 0; // tool results and images this request shortens or leaves out
  const signed = (d) => d.signature || d.data || d.type === 'reasoning.encrypted';
  const out = messages.map((m, i) => {
    const c = {};
    for (const k in m) if (k[0] !== '_') c[k] = m[k];
    // Copy content parts (and drop any stale markers) so cache breakpoints set
    // below never leak into stored history and pile up past Anthropic's limit of 4.
    if (Array.isArray(c.content)) c.content = c.content.map(({ cache_control, ...p }) => p);
    // Echoed reasoning is only needed inside the current tool loop.
    if (c.reasoning_content && (i < lastUser || i < reasonFrom)) delete c.reasoning_content;
    // Plain reasoning_details go at the same cut-off as reasoning_content.
    if (c.reasoning_details && (i < lastUser || i < reasonFrom)) {
      const keep = c.reasoning_details.filter(signed);
      if (keep.length) c.reasoning_details = keep; else delete c.reasoning_details;
    }
    // A context file stays whole for the run that read it (it is what the agent
    // writes by); an earlier turn keeps only a pointer to read it again.
    if (m._ctx && m.role === 'tool') {
      if (i < lastUser) c.content = readStub(m._ctx);
    } else if (m.role === 'tool' && typeof c.content === 'string') {
      const n = toolOrd.get(i);
      const baseCap = i < lastUser || n < briefFrom ? 300 : n < fullFrom ? midCap : Infinity;
      // Structured document reads (e.g. gdocs_read outline/audit/verify) keep at least _keepCap
      // characters while squeeze is 0 so per-paragraph run formatting isn't lost mid-run.
      const keepFloor = m._keepCap > 0 && (i >= lastUser || i === lastPriorKeep)
        ? (squeeze === 0 ? m._keepCap : squeeze === 1 ? Math.round(m._keepCap / 2) : 0)
        : 0;
      const cap = Math.max(baseCap, keepFloor);
      if (c.content.length > cap) { c.content = c.content.slice(0, cap) + TRIMMED; cut++; }
    }
    // Images the user attached stay for the run they came with; after it they go as screenshots do.
    if (m._img && imgOrd.get(i) < imgFrom && !(m._userImg && i > lastUser)) { c.content = m._userImg ? '[earlier image from the user omitted]' : '[earlier screenshot omitted]'; cut++; }
    return c;
  });
  if (note >= 0) out[note] = { role: 'user', content: DROPPED };
  const left = (i) => gone.has(i) && i !== note;
  const shape = out.map((c, i) => (left(i) ? '' : shapeOf(c)));
  // Where this request stops being the last one with more on the end: the first
  // message it sends differently (a cut-off moved), or -1.
  let first = -1;
  if (last?.shape) {
    const n = Math.min(last.shape.length, shape.length);
    for (let i = 0; i < n && first < 0; i++) if (last.shape[i] !== shape[i]) first = i;
    if (first < 0 && shape.length < last.shape.length) first = shape.length;
  }
  // A cache that is read only at marks (Anthropic) looks back 20 blocks from each
  // one for an entry an earlier request wrote. A rewrite usually starts further
  // back than that, and the only mark before it was the user's message: the whole
  // run since was written again. The last message this request did not change gets
  // a mark for that request, so the read lands just before the rewrite.
  let anchor = -1;
  if (first >= 0) {
    anchor = first - 1;
    while (anchor > 0 && (left(anchor) || out[anchor]?.role === 'assistant')) anchor--;
  } else if (last && last.len === messages.length) anchor = last.anchor ?? -1; // the same request again (a resend)
  if (anchor <= 0 || anchor === lastUser || anchor >= out.length - 1 || out[anchor].role === 'assistant') anchor = -1;
  if (marks) {
    // Breakpoints: the system prompt (the caller's), the user's turn, the newest
    // message, and on a rewrite the anchor above: four at most, Anthropic's limit.
    const mark = (i) => {
      const c = out[i];
      if (!c || c.role === 'assistant') return;
      if (typeof c.content === 'string') { if (c.content) c.content = [{ type: 'text', text: c.content, cache_control: { type: 'ephemeral' } }]; }
      else if (Array.isArray(c.content) && c.content.length) c.content[c.content.length - 1] = { ...c.content[c.content.length - 1], cache_control: { type: 'ephemeral' } };
    };
    mark(lastUser);
    if (tail && anchor > 0) mark(anchor);
    if (tail && out.length - 1 !== lastUser) mark(out.length - 1);
  }
  // Only now, so that every position above is the message's own.
  return { out: gone.size ? out.filter((_, i) => !left(i)) : out, state: { shape, len: messages.length, anchor }, first, anchor, cut };
}

// The panel's context meter, from a round's log entry (the prompt it sent, as the
// provider counted it) and the model's window: { used, window, share, level, lines }, or
// null before the first answer. lines say what is being left out of the request.
export function contextUse(entry, window = 0) {
  const used = entry?.usage?.prompt_tokens || 0;
  if (!used) return null;
  const share = window > 0 ? Math.min(1, used / window) : null;
  const lines = [];
  if (entry.trimmed) lines.push(`${entry.trimmed} older result${entry.trimmed === 1 ? '' : 's'} shortened`);
  if (entry.squeeze) lines.push('The model’s window ran out, so more was cut');
  return { used, window: window || null, share, level: entry.squeeze || share >= 0.9 ? 'full' : share >= 0.7 ? 'high' : '', lines };
}

export const FULL_PAGE_MAX_DIMENSION = 16384;
export const FULL_PAGE_MAX_PIXELS = 32_000_000;
export const MAX_SCREENSHOT_REGIONS = 6;

export function checkedFullPageSize(width, height) {
  const cssW = Math.ceil(Number(width) || 0);
  const cssH = Math.ceil(Number(height) || 0);
  if (cssW <= 0 || cssH <= 0) throw visualError('CAPTURE_EMPTY', 'The page reported an empty full-page size.');
  if (cssW > FULL_PAGE_MAX_DIMENSION || cssH > FULL_PAGE_MAX_DIMENSION || cssW * cssH > FULL_PAGE_MAX_PIXELS) {
    throw visualError(
      'CAPTURE_TOO_LARGE',
      `The full page is ${cssW}×${cssH} CSS px, exceeding the limit of ${FULL_PAGE_MAX_DIMENSION}px per side and ${(FULL_PAGE_MAX_PIXELS / 1e6).toFixed(0)}MP total. Capture a smaller region instead.`,
    );
  }
  return { width: cssW, height: cssH };
}

export function validateRegion(region) {
  if (region == null) return null;
  let x, y, w, h;
  if (Array.isArray(region)) {
    if (region.length !== 4) throw visualError('INVALID_ARGUMENT', 'region must be [x, y, w, h] with 4 finite numbers.');
    [x, y, w, h] = region;
  } else if (typeof region === 'object') {
    x = region.x; y = region.y; w = region.w ?? region.width; h = region.h ?? region.height;
  } else {
    throw visualError('INVALID_ARGUMENT', 'region must be [x, y, w, h].');
  }
  if (![x, y, w, h].every((v) => typeof v === 'number' && Number.isFinite(v)) || w < 4 || h < 4) {
    throw visualError('INVALID_ARGUMENT', 'region needs finite numbers [x, y, w, h] with w >= 4 and h >= 4.');
  }
  return { x, y, w, h };
}

export function validateRegions(regions) {
  if (regions == null) return null;
  if (!Array.isArray(regions) || regions.length < 1 || regions.length > MAX_SCREENSHOT_REGIONS) {
    throw visualError('INVALID_ARGUMENT', `regions must be an array of 1–${MAX_SCREENSHOT_REGIONS} [x, y, w, h] boxes.`);
  }
  return regions.map((r, i) => {
    try { return validateRegion(r); }
    catch (e) { throw visualError('INVALID_ARGUMENT', `regions[${i}]: ${e.message.replace(/^INVALID_ARGUMENT:\s*/, '')}`); }
  });
}

// Compute output bitmap size for full-viewport vs cropped area captures.
// Cropped captures preserve physical DPR detail and upscale small regions cleanly
// so fine text/shapes are legible without mutating the page.
export function captureOutputSize(rw, rh, { originW = rw, specWidth = 1280, detail = 'normal', cropped = false } = {}) {
  if (!(rw > 0 && rh > 0)) return { w: 1, h: 1 };
  let w;
  if (cropped) {
    const zoomCap = detail === 'high' ? 1024 : detail === 'fast' ? 512 : 768;
    const natural = Math.min(specWidth, rw);
    const zoomed = rw < zoomCap ? Math.min(zoomCap, rw * 4) : natural;
    w = Math.min(specWidth, Math.max(natural, zoomed));
    const hRaw = rh * (w / rw);
    if (hRaw > specWidth) w = w * (specWidth / hRaw);
  } else {
    w = Math.min(specWidth, rw);
  }
  w = Math.max(1, Math.round(w));
  const h = Math.max(1, Math.round(rh * (w / rw)));
  return { w, h };
}
