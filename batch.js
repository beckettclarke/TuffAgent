// The batch tool's plan: several known actions in one model call. Fast models
// at low reasoning reliably make one tool call per reply, so "several calls in
// one response" rarely happens; one call with a list of actions does. This
// module only checks and normalizes the list. tools.js runs it.
import { cleanExpect, validateExpect } from './expect.js';

export const BATCH_MAX = 20;
// Actions that work on what is already on screen. Reads are left out (the
// batch reports what changed), and so are menus, navigation and coordinates,
// which reveal or need a new view before the next step can be known.
export const BATCH_TOOLS = ['click', 'type', 'key', 'select_option', 'drag', 'scroll', 'hover', 'wait'];
const COORDS = ['x', 'y', 'start_x', 'start_y', 'from_x', 'from_y', 'to_x', 'to_y', 'space', 'view_id', 'points', 'paths'];
const aimed = (s) => s.ref != null || s.target != null || s.selector != null;

// Each step as { action, ...args }; {tool}, {op}, {name}, {action, args:{…}} and
// a JSON string are taken too, since models write all of them. `normalize` is
// tools.js's own argument repair. Returns [[name, args], …] or throws with
// "no actions ran".
export function planBatch(a = {}, normalize = (n, x) => [n, x]) {
  let list = a.actions ?? a.steps ?? a.calls;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { list = null; } }
  if (!Array.isArray(list) || !list.length) throw new Error('batch needs actions: a list like [{"action":"click","ref":"e5"},{"action":"click","target":"Submit"}]. No actions ran.');
  if (list.length > BATCH_MAX) throw new Error(`batch takes at most ${BATCH_MAX} actions (got ${list.length}). No actions ran.`);
  return list.map((raw, k) => {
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
    if (coord && !(name === 'scroll' && (coord === 'x' || coord === 'y'))) {
      throw new Error(`${at}: coordinates (${coord}) need their own view, so they can't go in a batch. Use refs or labels here, and click_points or single calls for canvas points. No actions ran.`);
    }
    delete s.view; delete s.tab_id;
    // What arrived, so a model whose arguments were cut can see it.
    const got = () => ` Got ${JSON.stringify({ action: name, ...s })}; put the action's own arguments in the same object, e.g. {"action":"click","ref":"e5"}.`;
    if ((name === 'click' || name === 'hover' || name === 'select_option') && !aimed(s)) throw new Error(`${at}: ${name} needs ref, target or selector.${got()} No actions ran.`);
    if (name === 'select_option' && s.value == null) throw new Error(`${at}: select_option needs value.${got()} No actions ran.`);
    if (name === 'type' && s.text == null) throw new Error(`${at}: type needs text.${got()} No actions ran.`);
    if (name === 'key' && !s.keys) throw new Error(`${at}: key needs keys.${got()} No actions ran.`);
    if (name === 'drag' && (!aimed(s) || (s.to_ref == null && s.to_target == null && s.dx == null && s.dy == null))) {
      throw new Error(`${at}: drag needs a start (ref or target) and a destination (to_ref, to_target, or to_dx/to_dy).${got()} No actions ran.`);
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
}

// The refs a plan aims at, checked against the page before anything runs.
export const batchRefs = (plan) => [...new Set(plan.flatMap(([, s]) => [s.ref, s.to_ref]).filter((r) => typeof r === 'string' && /^(?:f\d+)?e\d+$/.test(r)))];

// A step's result that means the rest of the plan may no longer fit the page.
// (An in-page URL change, like a tab or hash route, doesn't count.)
export const BATCH_BREAK = /\n(?:Page navigated →|Opened (?:a new tab|a background tab|link in this locked tab))/;
