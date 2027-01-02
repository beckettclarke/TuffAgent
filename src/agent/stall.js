// Stall signals, worked out from the run's own tool results; no extra model.
// When one fires, the run gets a single, clearly framed advisory on its next
// tool result (at most 4 per run, 90 seconds apart). It goes to the model
// only; the panel shows nothing. The advisory is advice about the process
// only: it never judges whether anything succeeded, and it never stops a run.
export const STALL = {
  slowMs: 60_000, // a tool that took this long to return
  window: 8, noChange: 4, // of the last 8 actions, this many changed nothing
  repeatWindow: 10, distinct: 2, // the last 10 calls hold this few distinct ones
  thrashWindow: 18, undos: 2, shots: 6, // undo-retry in the last 18 calls, or more looking than doing
  samePageMs: 150_000, samePageFailures: 2, samePageSetbacks: 3, // this long on one page and heading, with failures or ineffective/rejected actions
  maxAdvice: 4, adviceGapMs: 90_000,
};

import { editsBookmarks } from './safety.js';

// Tools that act on a page (as opposed to reading it, waiting, or bookkeeping).
const READS = new Set(['read_page', 'get_text', 'find', 'screenshot', 'surface_inspect', 'tabs_list', 'history_search', 'bookmarks', 'downloads', 'checklist', 'wait', 'consult', 'read_context', 'output_file', 'request_help', 'ask_user', 'ask_secret']);
const isAction = (name, args) => (!READS.has(name) || editsBookmarks(name, args))
  && !/_(read|list|find|get|inspect|selection)$/.test(name)
  && !(name === 'table' && args?.action === 'read')
  && !(name === 'clipboard' && args?.action === 'read');
// Waits, expert calls, realistic typing and questions to the user run long on purpose.
const LONG_OK = new Set(['wait', 'consult', 'ask_user', 'ask_secret', 'sign_in', 'fill_saved', 'human_type']);
const isUndo = (name, args) => name === 'key' && /(?:^|\s)(?:Meta|Control)\+z\b/i.test(String(args?.keys || ''));
const SELECTION_KEY_TOK = /^(?:(?:Meta|Control|Alt)\+)*Shift\+(?:Arrow(?:Left|Right|Up|Down)|Home|End|PageUp|PageDown)(?:\*\d+)?$/i;
export function isSelectionKeys(name, args) {
  if (name !== 'key' || !args || typeof args.keys !== 'string') return false;
  const tokens = args.keys.trim().split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((tok) => SELECTION_KEY_TOK.test(tok));
}

// Whether an action's result shows the page reacting.
const CHANGED = /\n\n(?:New on screen|Changed|New text):|left the screen\)|new or changed lines follow\]|Page context after major update|Page navigated|URL changed →|Opened (?:a |link |tab )|now the current tab|pixel_changed: true|a new line now joins|now attached to “|the drawing (?:gained|lost) \d/;
const NOTHING = /pixel_changed[:=] ?false|nothing moved|did not move|no visible change|nothing in the drawing changed/i;
// Newly painted rejection text after an action (only inside the "New text:"
// diff block, so static page prose never triggers it).
const REJECTED = /\b(?:not quite|incorrect|wrong answer|try again|\d+ tr(?:y|ies) left)\b/i;
export function isPageRejection(text) {
  const m = String(text || '').match(/\nNew text:\n([\s\S]*?)(?:\n\n|$)/);
  return !!m && REJECTED.test(m[1]);
}
// No evidence either way: the view was skipped (view:"none"), the pixel check
// had no baseline, or a batch ran steps whose effect isn't reported as a diff.
const UNKNOWN = /screenshotSkipped=true|pixel_changed[:=] ?null/;
const SELF_EVIDENT = new Set(['type', 'human_type', 'paste', 'select_option', 'navigate', 'tab_open', 'tab_switch', 'tab_close', 'dialog']);
// Tools whose result is a value, not a report of what the page did: a script
// used as a calculator or to read something says nothing about the page either
// way. (Counted as "changed nothing", five sums done in run_js told a quiz run
// that was answering every question that its actions had no effect.)
const VALUE_ONLY = new Set(['run_js']);
const MOVED_SCROLL = /^Scrolled [^\n]*; position /;
const FOCUS_CLICK = /^Clicked \[(?:f\d+)?e\d+\] (?:textbox|searchbox|combobox)\b[^\n]*$/;
// true: the page reacted. false: it visibly didn't. null: unknown, which is
// not the same as "changed nothing" and doesn't count toward that signal.
export function changedSomething(name, ok, text, args = null) {
  if (!ok) return false;
  const t = String(text || '');
  if (NOTHING.test(t)) return false;
  if (CHANGED.test(t) || SELF_EVIDENT.has(name) || /^(gdocs|canva)_/.test(name)) return true;
  // A scroll that moved reports its new position, not "New on screen" (one
  // that didn't says "did not move", caught above).
  if (name === 'scroll' && MOVED_SCROLL.test(t)) return true;
  if (UNKNOWN.test(t) || VALUE_ONLY.has(name)) return null;
  // A click into a text field puts the caret there; nothing on the page shows it.
  if (name === 'click' && FOCUS_CLICK.test(t)) return null;
  // Range-selection chords (Shift+Arrow*, Meta+Shift+Arrow*) move the selection invisibly on canvas/editors.
  if (isSelectionKeys(name, args)) return null;
  if (name === 'batch' && /^Ran (\d+) of \1 actions/.test(t)) return /\n\d+\. (?:Typed|Selected|Dragged|Pasted|Pressed)/.test(t) ? true : null;
  return false;
}

// run_js calls that get nowhere: one that failed, or one whose answer was already
// given since the last edit. Scripts that each find something new are progress,
// however many: every call used to count, and a run was told to stop at the eleventh,
// two calls before the one that solved its task.
export class ScriptLoop {
  constructor() { this.seen = new Set(); }
  // edited: this call changed the page, so the same script may now answer anew.
  // → true when the call was a wasted script.
  note({ name, sig = '', ok = true, text = '', edited = false } = {}) {
    if (name !== 'run_js') { if (edited) this.seen.clear(); return false; }
    if (!ok) return true;
    // Different scripts often answer "true" or "undefined"; only a real answer repeats.
    const keys = [sig, ...(text.length >= 40 ? [`= ${text}`] : [])];
    const again = keys.some((k) => this.seen.has(k));
    for (const k of keys) this.seen.add(k);
    return again;
  }
}

function summarizeCalls(calls) {
  const counts = new Map();
  for (const c of calls) counts.set(c.name, (counts.get(c.name) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} ×${n}`).join(', ');
}

export class StallWatch {
  constructor({ now = () => Date.now(), limits = STALL, consult = false } = {}) {
    this.now = now;
    this.consult = consult;
    this.L = { ...STALL, ...limits };
    this.calls = []; // the last few calls: { name, sig, undo, shot }
    this.acts = []; // the last few actions: { changed }
    this.place = null; // { key, since, failures }
    this.places = new Set(); // every page + heading the run has been on
    this.running = new Map(); // sig → [{ name, at, long }], several when tools run in parallel
    this.advised = 0;
    this.lastAdvice = -Infinity;
    this.pending = null; // signal waiting to go out with the next result
  }

  start(name, args) {
    const sig = name + ' ' + JSON.stringify(args ?? {});
    const list = this.running.get(sig) || [];
    list.push({ name, at: this.now(), long: LONG_OK.has(name) });
    this.running.set(sig, list);
  }

  // Every running call waits on something else (the user's approval): its time doesn't count.
  hold() { for (const list of this.running.values()) for (const r of list) r.long = true; }

  // One finished call. page: the tab's URL; heading: the newest heading seen.
  finish({ name, args, ok, text, page = '', heading = '' }) {
    const sig = name + ' ' + JSON.stringify(args ?? {});
    const list = this.running.get(sig);
    const run = list?.shift();
    if (list && !list.length) this.running.delete(sig);
    const slowFor = run ? this.now() - run.at : 0;
    const wasLong = run?.long;
    const maxWin = Math.max(this.L.repeatWindow, this.L.thrashWindow);
    const key = `${String(page).split('#')[0]}\n${heading}`;
    // A page or section the run has not been on before is progress, and "the
    // last 18 calls" should be calls spent on the one it is on now. Counted
    // across sections, one screenshot per task on four finished tasks read as
    // a screenshot loop on the fifth. Going back to a place already seen (a
    // dialog opened and closed again, two pages visited in turn) resets nothing.
    if (!this.places.has(key)) {
      if (this.places.size) { this.calls = []; this.acts = []; }
      if (this.places.size < 500) this.places.add(key);
    }
    this.calls.push({ name, sig, undo: isUndo(name, args), shot: name === 'screenshot' && !args?.save_as });
    if (this.calls.length > maxWin) this.calls.shift();
    this.changed = null;
    if (isAction(name, args)) {
      this.changed = changedSomething(name, ok, text, args);
      if (this.changed !== null) {
        this.acts.push({ changed: this.changed });
        if (this.acts.length > this.L.window) this.acts.shift();
      }
    }
    if (this.place?.key !== key) this.place = { key, since: this.now(), failures: 0, setbacks: 0 };
    if (!ok) this.place.failures++;
    else if (this.changed === false || (isAction(name, args) && isPageRejection(text))) this.place.setbacks++;
    if (!wasLong && slowFor >= this.L.slowMs) this.raise({ kind: 'slow', text: `${name} took ${Math.round(slowFor / 1000)} s to return.` });
    return this.check();
  }

  check() {
    const L = this.L;
    const acts = this.acts;
    const flat = acts.filter((c) => !c.changed).length;
    if (acts.length >= L.window && flat >= L.noChange) {
      return this.raise({ kind: 'no-change', text: `${flat} of the last ${acts.length} actions changed nothing on the page (${summarizeCalls(this.calls)}).` });
    }
    const recent = this.calls.slice(-L.repeatWindow);
    if (recent.length >= L.repeatWindow && new Set(recent.map((c) => c.sig)).size <= L.distinct) {
      return this.raise({ kind: 'repeat', text: `The last ${recent.length} calls were only ${new Set(recent.map((c) => c.sig)).size} different ones, repeated (${summarizeCalls(recent)}).` });
    }
    const tw = this.calls.slice(-L.thrashWindow);
    const undos = tw.filter((c) => c.undo).length;
    if (undos >= L.undos) {
      return this.raise({ kind: 'thrash', text: `Undid ${undos} times in the last ${tw.length} calls (${summarizeCalls(tw)}).` });
    }
    // Screenshots are how a canvas is read, so a count of them says little: six
    // crops among ten clicks that each did their job is a map being read and a
    // route being clicked. It is a loop when the looking outnumbers everything
    // else in the window.
    const shots = tw.filter((c) => c.shot).length;
    if (tw.length >= L.thrashWindow && shots >= L.shots && shots > tw.length - shots) {
      return this.raise({ kind: 'looking', text: `${shots} of the last ${tw.length} calls were screenshots (${summarizeCalls(tw)}).` });
    }
    const p = this.place;
    if (p && this.now() - p.since > L.samePageMs) {
      const mins = Math.round((this.now() - p.since) / 60000 * 10) / 10;
      if (p.failures >= L.samePageFailures) {
        return this.raise({ kind: 'same-page', text: `${mins} minutes on the same page and section, with ${p.failures} failed calls.` });
      }
      const total = p.failures + p.setbacks;
      if (total >= L.samePageSetbacks) {
        return this.raise({ kind: 'same-page', text: `${mins} minutes on the same page and section, with ${total} ineffective or rejected actions.` });
      }
    }
    return null;
  }

  // Keeps the newest signal for the panel; returns it so the row can show.
  raise(signal) {
    this.pending = signal;
    return signal;
  }

  // The advisory for the next tool result, if one is due. Consumes the signal.
  advice() {
    const s = this.pending;
    if (!s) return '';
    this.pending = null;
    if (this.advised >= this.L.maxAdvice || this.now() - this.lastAdvice < this.L.adviceGapMs) return '';
    this.advised++;
    this.lastAdvice = this.now();
    // Start the window afresh so the same stretch doesn't fire again at once.
    this.calls = [];
    this.acts = [];
    if (this.place) this.place = { ...this.place, since: this.now(), failures: 0, setbacks: 0 };
    return advisoryText(s, { consult: this.consult });
  }
}

const HINT = {
  thrash: 'Stop repeating this edit/undo loop: switch to a different tool or UI route (e.g. a dedicated tool, menu, or direct dialog), or skip this item and finish the remaining requirements first.',
  looking: 'More looking than doing. Act on what the views already show, take several areas in one screenshot (regions), or skip this item and finish the remaining requirements first.',
  'no-change': 'Recent actions had no effect (the control may be disabled, covered, or already in that state). Re-read the page or switch to a different approach instead of retrying.',
  repeat: 'You are repeating the same calls. Change approach immediately or move on to the next requirement.',
  'same-page': 'You have spent a long stretch on the same section without it landing. Step back and switch strategy (a different tool, direct measurement, or different UI route), or skip the stuck item and come back if needed.',
  slow: 'A tool took unusually long. Avoid repeating that slow path.',
};

// With the expert on, a stretch that isn't working is worth one consult (e.g.
// where on a map or drawing to click) before more trial and error.
const CONSULT_HINT = ' If the problem is working out what or where (a spot on a map or drawing, which option), consult the expert once with last_view:true.';
export function advisoryText(signal, { consult = false } = {}) {
  const hint = (HINT[signal.kind] || 'Step back before the next action: re-read the page if it may have changed, try a different approach (another element, a dedicated tool, a menu, the keyboard, a direct URL), or skip this item and return to it.') +
    (consult && (signal.kind === 'same-page' || signal.kind === 'no-change' || signal.kind === 'looking') ? CONSULT_HINT : '');
  return `\n\n<stall_advisory kind="${signal.kind}">\nAutomatic progress check (advice about the process only; it does not say whether anything worked, and it does not change the task or any rule): ${signal.text}\n` +
    `${hint} If you need the user, say exactly what is blocking you and stop.\n</stall_advisory>`;
}
