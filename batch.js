// The batch tool's plan: several known actions in one model call. Fast models
// at low reasoning reliably make one tool call per reply, so "several calls in
// one response" rarely happens; one call with a list of actions does. This
// module only checks and normalizes the list. tools.js runs it.
import { cleanExpect, validateExpect } from './expect.js';

export const BATCH_MAX = 20;
// Actions that work on what is already on screen. Reads are left out (the
// batch reports what changed), and so are menus and navigation, which reveal or
// need a new view before the next step can be known. Coordinates are too, but for
// one case: a batch of drags only, all measured on the same view (independent
// connections or moves on a canvas), which tools.js maps before the first runs.
export const BATCH_TOOLS = ['click', 'type', 'key', 'select_option', 'drag', 'scroll', 'hover', 'wait'];
const COORDS = ['x', 'y', 'start_x', 'start_y', 'from_x', 'from_y', 'to_x', 'to_y', 'space', 'view_id', 'points', 'paths'];
const aimed = (s) => s.ref != null || s.target != null || s.selector != null;
// A coordinate drag's points: which arguments hold them, and what the model calls them.
const DRAG_POINTS = [['x', 'y', ['start_x', 'start_y']], ['to_x', 'to_y', ['to_x', 'to_y']]];
export const dragPoints = (s) => DRAG_POINTS.filter(([x, y]) => s[x] != null || s[y] != null);

// Each step as { action, ...args }; {tool}, {op}, {name}, {action, args:{…}} and
// a JSON string are taken too, since models write all of them. `normalize` is
// tools.js's own argument repair. Returns [[name, args], …] or throws with
// "no actions ran".
export function planBatch(a = {}, normalize = (n, x) => [n, x]) {
  let list = a.actions ?? a.steps ?? a.calls;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { list = null; } }
  if (!Array.isArray(list) || !list.length) throw new Error('batch needs actions: a list like [{"action":"click","ref":"e5"},{"action":"click","target":"Submit"}]. No actions ran.');
  if (list.length > BATCH_MAX) throw new Error(`batch takes at most ${BATCH_MAX} actions (got ${list.length}). No actions ran.`);
  const plan = list.map((raw, k) => {
    const at = `batch step ${k + 1}`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${at} must be an object like {"action":"click","ref":"e5"}. No actions ran.`);
    const { action, tool, op, name: nm, args, arguments: args2, params, ...rest } = raw;
    let inner = args ?? args2 ?? params;
    if (typeof inner === 'string') { try { inner = JSON.parse(inner); } catch { inner = null; } }
    const [name, s] = normalize(String(action ?? tool ?? op ?? nm ?? '').trim(), { ...rest, ...(inner && typeof inner === 'object' ? inner : {}) });
    if (name === 'batch') throw new Error(`${at}: a batch can't contain another batch. No actions ran.`);
    if (!BATCH_TOOLS.includes(name)) {
      throw new Error(`${at}: "${name || '(no action)'}" can't go in a batch (allowed: ${BATCH_TOOLS.join(', ')}). Call it on its own. No actions ran.`);
    }
    const coord = COORDS.find((c) => s[c] != null);
    if (coord && name !== 'drag' && !(name === 'scroll' && (coord === 'x' || coord === 'y'))) {
      throw new Error(`${at}: coordinates (${coord}) need their own view, so only drags can use them in a batch. Use refs or labels here, and click_points or single calls for canvas points. No actions ran.`);
    }
    if (name === 'drag') {
      for (const [x, y, names] of dragPoints(s)) {
        if (![s[x], s[y]].every((v) => v != null && v !== '' && Number.isFinite(+v))) throw new Error(`${at}: a coordinate needs both ${names[0]} and ${names[1]} as numbers. No actions ran.`);
      }
    }
    delete s.view; delete s.tab_id;
    // What arrived, so a model whose arguments were cut can see it.
    const got = () => ` Got ${JSON.stringify({ action: name, ...s })}; put the action's own arguments in the same object, e.g. {"action":"click","ref":"e5"}.`;
    if ((name === 'click' || name === 'hover' || name === 'select_option') && !aimed(s)) throw new Error(`${at}: ${name} needs ref, target or selector.${got()} No actions ran.`);
    if (name === 'select_option' && s.value == null) throw new Error(`${at}: select_option needs value.${got()} No actions ran.`);
    if (name === 'type' && s.text == null) throw new Error(`${at}: type needs text.${got()} No actions ran.`);
    if (name === 'key' && !s.keys) throw new Error(`${at}: key needs keys.${got()} No actions ran.`);
    if (name === 'drag' && ((!aimed(s) && s.x == null) || (s.to_ref == null && s.to_target == null && s.to_x == null && s.dx == null && s.dy == null))) {
      throw new Error(`${at}: drag needs a start (ref, target, or start_x/start_y) and a destination (to_ref, to_target, to_x/to_y, or to_dx/to_dy).${got()} No actions ran.`);
    }
    if (name === 'wait' && s.text == null && s.selector == null && s.ms == null && s.url == null && !s.idle && !s.stable) throw new Error(`${at}: wait needs text, selector, url, idle, stable or ms.${got()} No actions ran.`);
    if (s.expect != null) {
      const cleaned = cleanExpect(s.expect);
      if (cleaned === undefined) delete s.expect;
      else {
        try { s.expect = validateExpect(cleaned, name, { batch: true }); }
        catch (e) { throw new Error(`${at}: ${e.message} No actions ran.`); }
      }
    }
    return [name, s];
  });
  const measured = plan.filter(([n, s]) => n === 'drag' && (dragPoints(s).length || s.view_id != null || s.space != null));
  if (measured.some(([, s]) => dragPoints(s).length)) {
    // A point is only good on the view it was measured on, so a coordinate drag goes before
    // any other kind of step. One that comes after is cut off, with what follows it: the
    // steps before it run and answer with the new view. (Refusing the whole batch cost a
    // Medium run a round just to press Zoom out, before it could measure again.)
    const other = plan.findIndex(([n]) => n !== 'drag');
    const late = other < 0 ? -1 : plan.findIndex(([n, s], i) => i > other && n === 'drag' && dragPoints(s).length > 0);
    if (late > 0) {
      const { length: total } = plan;
      plan.splice(late);
      plan.cut = { from: late + 1, total };
    }
    const basis = new Set(measured.filter((p) => plan.includes(p)).map(([, s]) => `${s.view_id ?? a.view_id ?? ''}|${s.space ?? a.space ?? ''}`));
    if (basis.size > 1) throw new Error('batch: measure every coordinate drag on the same view (one view_id, one space). No actions ran.');
  }
  return plan;
}

// The refs a plan aims at, checked against the page before anything runs.
export const batchRefs = (plan) => [...new Set(plan.flatMap(([, s]) => [s.ref, s.to_ref]).filter((r) => typeof r === 'string' && /^(?:f\d+)?e\d+$/.test(r)))];

// A step's result that means the rest of the plan may no longer fit the page.
// (An in-page URL change, like a tab or hash route, doesn't count.)
export const BATCH_BREAK = /\n(?:Page navigated →|Opened (?:a new tab|a background tab|link in this locked tab))/;

// A run that sends one action per reply although the next one was already in view
// (151 of 1,421 rounds in the exports, about 4 s each) is told so, twice at most.
// Pure: the panel's loop feeds it each finished round and adds the note it may
// return to the end of that round's newest result, hidden from the user.
export class BatchHint {
  #known = new Set(); #fresh = new Set(); #last = false; #pairs = 0; #notes = 0;
  // Refs a text lists: "[e12]" and "[link](e12)".
  static #refs = (t) => [...String(t || '').matchAll(/[[(]((?:f\d+)?e\d+)[\])]/g)].map((m) => m[1]);
  see(text) { for (const r of BatchHint.#refs(text)) this.#known.add(r); }
  // calls: [{ name, args, ok, text }] of one finished round.
  round(calls = []) {
    const acts = calls.filter((c) => c.name !== 'checklist'), c = acts.length === 1 ? acts[0] : null;
    const one = !!c && c.ok !== false && BATCH_TOOLS.includes(c.name) && c.name !== 'wait' && c.name !== 'scroll';
    // Known now = listed before the previous action's own result came back.
    if (one && this.#last && this.#known.has(String(c.args?.ref || ''))) this.#pairs++;
    if (calls.some((x) => x.name === 'batch')) this.#pairs = 0;
    for (const r of this.#fresh) this.#known.add(r);
    this.#fresh = new Set(calls.flatMap((x) => BatchHint.#refs(x.text)));
    this.#last = one;
    // Another page: its refs start again.
    if (calls.some((x) => ['navigate', 'tab_open', 'tab_switch'].includes(x.name) || BATCH_BREAK.test(x.text || ''))) {
      this.#known = this.#fresh; this.#fresh = new Set(); this.#last = false;
    }
    if (this.#notes >= 2 || this.#pairs < (this.#notes ? 4 : 2)) return '';
    this.#notes++; this.#pairs = 0;
    return '\n\n<batch_tip>Your last action aimed at a control that was already listed before the one before it ran, so both could have gone in one batch call. Each separate call costs a full round trip: send every step you already know together, and stop only where a step reveals what comes next.</batch_tip>';
  }
}
