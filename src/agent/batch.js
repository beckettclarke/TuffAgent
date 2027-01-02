// The batch tool's plan: several known actions in one model call. Fast models
// at low reasoning reliably make one tool call per reply, so "several calls in
// one response" rarely happens; one call with a list of actions does. This
// module only checks and normalizes the list. tools.js runs it.
import { cleanExpect, validateExpect } from './expect.js';

export const BATCH_MAX = 20;
// Actions that work on what is already on screen. Reads are left out (the
// batch reports what changed), and so are menus and navigation, which reveal or
// need a new view before the next step can be known. Coordinates are allowed
// only on leading clicks or drags all measured on the same view, which tools.js
// maps before the first runs.
export const BATCH_TOOLS = ['click', 'type', 'key', 'select_option', 'drag', 'scroll', 'hover', 'wait'];
const COORDS = ['x', 'y', 'start_x', 'start_y', 'from_x', 'from_y', 'to_x', 'to_y', 'space', 'view_id', 'points', 'paths'];
const CLICK_COORDS = new Set(['x', 'y', 'space', 'view_id']);
const aimed = (s) => s.ref != null || s.target != null || s.selector != null;
// A coordinate click or drag's points: which arguments hold them, and what the model calls them.
const CLICK_POINTS = [['x', 'y', ['x', 'y']]];
const DRAG_POINTS = [['x', 'y', ['start_x', 'start_y']], ['to_x', 'to_y', ['to_x', 'to_y']]];
export const dragPoints = (s) => DRAG_POINTS.filter(([x, y]) => s[x] != null || s[y] != null);
export const stepPoints = (name, s) => (name === 'drag' ? DRAG_POINTS : name === 'click' ? CLICK_POINTS : []).filter(([x, y]) => s[x] != null || s[y] != null);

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
    const badCoord = COORDS.find((c) => s[c] != null && (name === 'click' ? !CLICK_COORDS.has(c) : name === 'scroll' ? c !== 'x' && c !== 'y' : name !== 'drag'));
    if (badCoord) {
      throw new Error(`${at}: coordinates (${badCoord}) can only be used on leading clicks or drags in a batch. Use refs or labels here. No actions ran.`);
    }
    if (name === 'drag' || name === 'click') {
      for (const [x, y, names] of stepPoints(name, s)) {
        if (![s[x], s[y]].every((v) => v != null && v !== '' && Number.isFinite(+v))) throw new Error(`${at}: a coordinate needs both ${names[0]} and ${names[1]} as numbers. No actions ran.`);
      }
    }
    delete s.view; delete s.tab_id;
    // What arrived, so a model whose arguments were cut can see it.
    const got = () => ` Got ${JSON.stringify({ action: name, ...s })}; put the action's own arguments in the same object, e.g. {"action":"click","ref":"e5"}.`;
    if (name === 'click' && !aimed(s) && s.x == null) throw new Error(`${at}: click needs ref, target, selector, or x/y.${got()} No actions ran.`);
    if ((name === 'hover' || name === 'select_option') && !aimed(s)) throw new Error(`${at}: ${name} needs ref, target or selector.${got()} No actions ran.`);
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
  const isCoordStep = ([n, s]) => stepPoints(n, s).length > 0;
  const measured = plan.filter(([n, s]) => stepPoints(n, s).length || ((n === 'drag' || n === 'click') && (s.view_id != null || s.space != null)));
  if (measured.some(isCoordStep)) {
    // A point is only good on the view it was measured on, so coordinate clicks/drags
    // go before any other kind of step. One that comes after is cut off, with what follows
    // it: the steps before it run and answer with the new view. (Refusing the whole batch
    // cost a Medium run a round just to press Zoom out, before it could measure again.)
    const other = plan.findIndex((p) => !isCoordStep(p));
    const late = other < 0 ? -1 : plan.findIndex((p, i) => i > other && isCoordStep(p));
    if (late > 0) {
      // Words typed into a part of a drawing (a block's field, a shape's label), or an option
      // picked from the menu it opened, move nothing else in it, so the next aimed step may
      // follow them there. Whether every point is on a drawing, and whether a click did pick
      // an option, is the page's to say: tools.js asks, and cuts the plan here if not.
      const intoFocus = ([n, s]) => (n === 'type' && !s.submit || n === 'key') && !aimed(s) || n === 'click' && aimed(s);
      const rest = plan.findIndex((p, i) => i >= other && !isCoordStep(p) && !intoFocus(p));
      const next = rest < 0 ? -1 : plan.findIndex((p, i) => i > rest && isCoordStep(p));
      if (isCoordStep(plan[0]) && intoFocus(plan[other])) {
        if (next > 0) cutPlan(plan, next);
        plan.onDrawing = late;
      } else cutPlan(plan, late);
    }
    const basis = new Set(measured.filter((p) => plan.includes(p)).map(([, s]) => `${s.view_id ?? a.view_id ?? ''}|${s.space ?? a.space ?? ''}`));
    if (basis.size > 1) throw new Error('batch: measure every coordinate step on the same view (one view_id, one space). No actions ran.');
  }
  return plan;
}

// A click that picked from an open menu, by its result.
export const PICKED = /^Clicked \[\w+\] (?:option|menuitem\w*) /;
// Leaves out the steps from index k on, and remembers it.
export function cutPlan(plan, k) {
  const total = plan.cut?.total ?? plan.length, kind = plan[k][0];
  plan.splice(k);
  plan.cut = { from: k + 1, total, kind };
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

// A run building in a block editor (parts that snap together, told by what its drags
// answer) one drag per reply: 54 drags over 219 calls in one logged run, for a program
// that takes about a dozen batches. It is told how to do several from one picture, at the
// first such drag and once more if it goes on singly. Same feed as BatchHint.
export class BlockHint {
  #notes = 0; #single = 0;
  round(calls = []) {
    const c = calls.find((x) => x.ok !== false && /^(?:Dragged|Ran \d+ of \d+ actions)[\s\S]*(?: attached to “|it lies loose|so nothing was picked up)/.test(x.text || ''));
    if (!c) return '';
    if (c.name === 'batch' && (c.text.match(/^\d+\. Dragged/gm) || []).length > 1) { this.#single = 0; return ''; }
    this.#single++;
    if (this.#notes >= 2 || this.#single < (this.#notes ? 4 : 1)) return '';
    this.#notes++; this.#single = 0;
    return `\n\n<blocks_tip>Parts snap together here, so plan the whole stack and place many per call. In ONE batch, all measured on this view: drag every part you need from the palette as shown (the same one as often as you need it), then click each field and type its text, or click a dropdown and click its option by label, and last click the next palette category by label: the result brings its picture.
- A part lands where its top-left corner goes, shifted by where you grabbed it. Grab by the left edge or first word, and release with that corner at the bottom-left of the part above, in the mouth of a C-shaped part, or at the left end of the slot.
- Each part in a stack sits one part-height below the last, so work out the later drops from the picture. A C-shaped part dropped above others swallows them: add those in order, top to bottom. Fill mouths and slots from the bottom of the stack up, so what grows doesn't move the next target.
- Dragging a part takes everything below it along. After a wrong drop, undo it (key) instead of dragging pieces back.</blocks_tip>`;
  }
}
