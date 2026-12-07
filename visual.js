// Pure visual-context, coordinate-safety and reasoning helpers.
import { classifyPrompt, autoEffort, applyInterruptedEffortFloor } from './reasoning.js';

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
    return out;
  });
  return { ...common, paths };
}

export function coordinateView(registry, { tabId, view_id, space = 'css', meta }) {
  if (view_id != null) {
    const view = registry.get(tabId, view_id);
    if (!view) throw visualError('NO_VIEW', `View ${view_id} is unknown or no longer retained. Measure a fresh screenshot.`);
    if (!meta || !sameView(view, { ...meta, tabId })) throw visualError('STALE_VIEW', `View ${view_id} belongs to an earlier navigation, viewport, scroll or layout. Re-measure using a fresh view_id.`);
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

export function mapPoint(point, view, space = 'css', meta) {
  if (!point || !Number.isFinite(+point.x) || !Number.isFinite(+point.y)) throw visualError('INVALID_ARGUMENT', 'A coordinate needs finite numeric x and y values.');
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

export function admitImages(items, previous = null) {
  const admitted = [], notes = [];
  for (const item of items) {
    if (item.url && item.url === previous) {
      notes.push(`${item.text || `View ${item.view_id || ''}`.trim()}\nImage omitted: byte-identical to the immediately preceding model image. Capture metadata is retained above.`);
      continue;
    }
    admitted.push(item);
    if (item.url) previous = item.url;
  }
  return { admitted, notes, previous };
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
const needsMedium = (text, visual) => ANALYSIS.test(text) || (visual && !KNOWN_POINTS.test(text));

export function reasoningEffort(task, selected = 'auto', { visual = false } = {}) {
  if (explicit(selected)) return selected;
  const t = String(task || '');
  const auto = autoEffort(classifyPrompt(t));
  return needsMedium(t, visual) ? maxEffort(auto, 'medium') : auto;
}

// Within a run, effort only goes up: to medium for visual or analysis work, or
// after repeated probing. Dropping back at each new heading broke the prompt
// cache (7 of 12 mid-run switches had under 50% cache hits), which cost more
// than the extra thinking saved. Headings are not prompts, so they only ever
// raise effort to medium. base is the effort the run started at.
export function escalateReasoning(current, selected = 'auto', { heading = '', visual = false, probes = 0, base = 'low' } = {}) {
  if (explicit(selected)) return selected;
  const now = current || base;
  if (effortRank(now) >= effortRank('medium')) return now;
  if (probes >= 3 || needsMedium(heading, visual)) return 'medium';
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
export const DELTA = { every: 20, churn: 0.65, minLines: 12 };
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
        const note = `[view #${id}: ${same} line${same === 1 ? '' : 's'} unchanged since view #${base.id}, not repeated` +
          (gone ? `; ${gone} gone${goneRefs.length ? ` (${goneRefs.slice(0, 30).join(', ')}${goneRefs.length > 30 ? ', …' : ''})` : ''}` : '') +
          `${added.length ? '; new or changed lines follow' : '; nothing new'}]`;
        return [...header, note, ...added].join('\n');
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
const KEEP_MID = [60, 25, 10, 4], MID_STEP = [20, 20, 10, 4];
const MID_CAP = [1200, 900, 600, 300];
// Screenshots: 2–4 kept at squeeze 0. Every image in history is reprocessed on
// each call by some providers even on a cache hit, so holding 7 of them (or
// keeping old shots after leaving a visual section) slows TTFT by 3–5×.
const KEEP_IMG = [2, 1, 0, 0], IMG_STEP = [3, 2, 2, 1];
export const MAX_SQUEEZE = KEEP_FULL.length - 1;
// The cut-off for full tool results moves in blocks of this many results, so a
// snapshot delta and its full base stay readable together only within one block.
export const trimStep = (squeeze = 0) => FULL_STEP[Math.max(0, Math.min(3, squeeze | 0))];
// Where a tool result sits, and the lowest ordinal a delta's base may have:
// the start of the result's trim block, and never before the user's message.
export function deltaFloor(ordinal, squeeze = 0, userFloor = 0) {
  const step = trimStep(squeeze);
  return Math.max(userFloor, Math.floor(ordinal / step) * step);
}
export function trimCutoffs(toolCount, imgCount, squeeze = 0, minImgFrom = 0) {
  const s = Math.max(0, Math.min(3, squeeze | 0));
  const fullFrom = Math.max(0, Math.floor((toolCount - KEEP_FULL[s]) / FULL_STEP[s]) * FULL_STEP[s]);
  const briefFrom = Math.max(0, Math.floor((toolCount - KEEP_MID[s]) / MID_STEP[s]) * MID_STEP[s]);
  const baseImg = s >= 2 ? imgCount : Math.max(0, Math.floor((imgCount - KEEP_IMG[s]) / IMG_STEP[s]) * IMG_STEP[s]);
  const imgFrom = Math.min(imgCount, Math.max(baseImg, minImgFrom | 0));
  return { fullFrom, briefFrom, midCap: MID_CAP[s], imgFrom };
}

export function validateRegion(region) {
  if (region == null) return null;
  let x, y, w, h;
  if (Array.isArray(region)) {
    if (region.length !== 4) throw visualError('INVALID_ARGUMENT', 'region must be [x, y, w, h] with 4 finite numbers.');
    [x, y, w, h] = region;
  } else if (typeof region === 'object') {
    ({ x, y, w, h } = region);
  } else {
    throw visualError('INVALID_ARGUMENT', 'region must be [x, y, w, h].');
  }
  if (![x, y, w, h].every((v) => typeof v === 'number' && Number.isFinite(v)) || w < 4 || h < 4) {
    throw visualError('INVALID_ARGUMENT', 'region needs finite numbers [x, y, w, h] with w >= 4 and h >= 4.');
  }
  return { x, y, w, h };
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
