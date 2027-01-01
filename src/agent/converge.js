// Knowing when to stop (C4). Pure: the panel's loop sorts each tool call
// (callKind; also what PlanStore.noteEdit counts for C5), feeds every finished
// round to verifyRound, and adds the short note it may return to the end of
// that round's newest result, hidden from the user. Nothing here stops a run.
import '../content/keys.js';
import { editsBookmarks } from './safety.js';

export const CONVERGE = Object.freeze({
  // C4. Rounds that only read or checked, after the work looks finished, before
  // the model is told to answer. In the exports a finished run's own closing
  // checks took 1–6 such rounds (Medium 1.23.0: 4; Docs 1.24.0: 7 with its
  // answer); the 1.25.0 Docs run spent 24 on scrolling to the top, screenshots
  // and a PDF export after its last edit, and 52 rounds (83% of its cost) on
  // checking overall.
  verifyBudget: 8,
  // More of them after that note, before a firmer one. Two notes a run at most.
  verifyFirm: 6,
  // With no checklist, or one still showing open items: the finished state
  // can't be seen, so the stretch is longer and the note says "if it is done".
  // The longest stretch of reads between two edits in the exports was 9
  // rounds (Docs 1.25.0, an alt-text hunt; research rounds in Hard 1.19.1 ran
  // to 5).
  openBudget: 12,
  // ...and only once the run has made edits at all: a research task is reads
  // from start to end.
  minEdits: 3,
  // C5 (asking for checklist ticks after edits) is PlanStore.tickNudge, with
  // its limits in PLAN_LIMITS (plan.js).
});

// Calls that only look: they read the page, move around it or wait on it.
const LOOK = new Set(['read_page', 'get_text', 'find', 'screenshot', 'scroll', 'wait', 'hover', 'tabs_list', 'tab_switch', 'tab_open', 'navigate',
  'history_search', 'bookmarks', 'downloads', 'download', 'consult', 'read_context', 'surface_inspect']);
// Bookkeeping, and calls whose result says nothing either way (a script can be
// a calculator, a read or an edit).
const NEUTRAL = new Set(['checklist', 'request_help', 'ask_user', 'ask_secret', 'run_js', 'tab_close']);
const MOVE_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Escape', 'Tab']);
// Shortcuts that select, copy or search, and change nothing.
const LOOK_SHORTCUTS = new Set(['a', 'c', 'f', 'g']);
const CHANGED_NOTHING = /pixel_changed: false|nothing moved|did not move|no visible change|nothing in the drawing changed/i;

// Keys that only move the caret or the view, select, copy or close something.
export function keysOnlyLook(keys) {
  const list = globalThis.TuffKeys.parse(String(keys || ''));
  return list.length > 0 && list.every((k) => !k.text && (MOVE_KEYS.has(k.key) || ((k.meta || k.ctrl) && LOOK_SHORTCUTS.has(String(k.key).toLowerCase()))));
}

// 'edit': a call that changed (or tried to change) what the task is about;
// 'look': a read, a check or moving around; 'neutral': neither. A failed edit
// is neutral (it is still the editing phase, not progress), a failed read is
// still looking. Unknown tools count as edits, so a new tool never makes an
// editing run look finished.
export function callKind(name, args = {}, ok = true, text = '') {
  const a = args || {};
  if (NEUTRAL.has(name)) return 'neutral';
  if (name === 'table') return a.action === 'read' ? 'look' : ok ? 'edit' : 'neutral';
  if (name === 'clipboard') return a.action === 'read' || a.action === 'copy' ? 'look' : a.action === 'clear' ? 'neutral' : ok ? 'edit' : 'neutral';
  if (editsBookmarks(name, a)) return ok ? 'edit' : 'neutral';
  if (LOOK.has(name) || /_(read|list|find|get|inspect|selection|search)$/.test(name)) return 'look';
  if (/_more$/.test(name)) return 'neutral';
  if (name === 'key') return keysOnlyLook(a.keys) ? 'look' : ok ? 'edit' : 'neutral';
  if (name === 'batch' && Array.isArray(a.actions) && a.actions.length) {
    const looks = a.actions.every((s) => ['scroll', 'wait', 'hover', 'screenshot'].includes(s?.action) || (s?.action === 'key' && keysOnlyLook(s.keys)));
    return looks ? 'look' : ok ? 'edit' : 'neutral';
  }
  if (!ok) return 'neutral';
  // A click whose result shows nothing happened did not move the task on.
  if ((name === 'click' || name === 'click_points') && CHANGED_NOTHING.test(String(text || ''))) return 'look';
  return 'edit';
}

export function verifyStart() {
  return { quiet: 0, edits: 0, notes: 0, closed: false };
}

// The work looks done and is only being checked: every checklist item closed, or
// edits made and the last two rounds only looking.
export const closingStretch = (s) => !!s && (s.closed || (s.edits >= CONVERGE.minEdits && s.quiet >= 2));

const tag = (s) => `\n\n<verify_budget>${s}</verify_budget>`;

// One finished round in, the next state and at most one note out.
// round: { kinds: [callKind, …] for its calls, plan: { total, open } (or null:
// no checklist in use), steered: a user message arrived before it }.
// quiet counts rounds that only looked, since the later of the last edit and
// the checklist closing; a round with an edit sets it back to 0, so an editing
// phase is never cut short.
export function verifyRound(state, round = {}, L = CONVERGE) {
  const s = { ...verifyStart(), ...state };
  if (round.steered) { s.quiet = 0; s.notes = 0; }
  const kinds = round.kinds || [];
  const total = round.plan?.total || 0, open = round.plan?.open || 0;
  const closed = total > 0 && open === 0;
  // The checklist just closed: checking done while items were open was still work.
  if (closed && !s.closed) s.quiet = 0;
  s.closed = closed;
  const edits = kinds.filter((k) => k === 'edit').length;
  if (edits) { s.edits += edits; s.quiet = 0; }
  else if (kinds.includes('look')) s.quiet++;
  let budget;
  if (closed) budget = L.verifyBudget;
  else if (s.edits >= L.minEdits) budget = L.openBudget;
  else return { state: s, note: '' };
  if (s.notes === 0 && s.quiet >= budget) {
    s.notes = 1;
    return { state: s, note: tag(closed
      ? `Every checklist item is closed, and the last ${s.quiet} rounds only read or checked. Stop checking: give your final answer now from what the tools have shown, and list anything you could not verify.`
      : `No edit in the last ${s.quiet} rounds, only reads and checks${open ? ` (the checklist still shows ${open} open)` : ''}. If the task is done, ${open ? 'mark the finished items done, then ' : ''}give your final answer now and list anything you could not verify. If part of it is still undone, do that instead of checking again.`) };
  }
  if (s.notes === 1 && s.quiet >= budget + L.verifyFirm) {
    s.notes = 2;
    return { state: s, note: tag(`Still only checking, ${s.quiet} rounds since the last edit. Answer now${closed ? '' : ' unless something the task asked for is still undone'}: no more reads, screenshots or re-checks. Name anything unverified in the answer.`) };
  }
  return { state: s, note: '' };
}
