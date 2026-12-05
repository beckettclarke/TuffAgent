// Stall signals, worked out from the run's own tool results; no extra model.
// When one fires, the run gets a single, clearly framed advisory on its next
// tool result (at most 4 per run, 90 seconds apart) and the panel shows a
// "Stuck?" row with Stop and Steer. The advisory is advice about the process
// only: it never judges whether anything succeeded, and it never stops a run.
export const STALL = {
  slowMs: 60_000, // a tool that hasn't returned after this long
  window: 8, noChange: 4, // of the last 8 actions, this many changed nothing
  repeatWindow: 10, distinct: 2, // the last 10 calls hold this few distinct ones
  thrashWindow: 18, undos: 2, shots: 6, // undo-retry or screenshot churn in the last 18 calls
  samePageMs: 150_000, samePageFailures: 2, // this long on one page and heading, with failures
  maxAdvice: 4, adviceGapMs: 90_000,
};

// Tools that act on a page (as opposed to reading it, waiting, or bookkeeping).
const READS = new Set(['read_page', 'get_text', 'find', 'screenshot', 'surface_inspect', 'tabs_list', 'history_search', 'bookmarks', 'downloads', 'checklist', 'wait', 'consult']);
const isAction = (name) => !READS.has(name) && !/_(read|list|find|get|inspect|selection)$/.test(name);
// Waits and expert calls run long on purpose.
const LONG_OK = new Set(['wait', 'consult']);
const isUndo = (name, args) => name === 'key' && /(?:^|\s)(?:Meta|Control)\+z\b/i.test(String(args?.keys || ''));

// Whether an action's result shows the page reacting.
const CHANGED = /\n\n(?:New on screen|Changed|New text):|left the screen\)|new or changed lines follow\]|Page context after major update|Page navigated|URL changed →|Opened (?:a |link |tab )|now the current tab|pixel_changed: true/;
const NOTHING = /pixel_changed: false|nothing moved|did not move|no visible change/i;
const SELF_EVIDENT = new Set(['type', 'paste', 'select_option', 'navigate', 'tab_open', 'tab_switch', 'tab_close', 'dialog']);
export function changedSomething(name, ok, text) {
  if (!ok) return false;
  const t = String(text || '');
  if (NOTHING.test(t)) return false;
  return CHANGED.test(t) || SELF_EVIDENT.has(name) || /^(gdocs|canva)_/.test(name);
}

function summarizeCalls(calls) {
  const counts = new Map();
  for (const c of calls) counts.set(c.name, (counts.get(c.name) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} ×${n}`).join(', ');
}

export class StallWatch {
  constructor({ now = () => Date.now(), limits = STALL } = {}) {
    this.now = now;
    this.L = { ...STALL, ...limits };
    this.calls = []; // the last few calls: { name, sig, undo, shot }
    this.acts = []; // the last few actions: { changed }
    this.place = null; // { key, since, failures }
    this.running = null; // { name, at }
    this.advised = 0;
    this.lastAdvice = -Infinity;
    this.pending = null; // signal waiting to go out with the next result
  }

  start(name, args) { this.running = { name, at: this.now(), long: LONG_OK.has(name) }; }

  // A tool still running past the limit (checked on a timer while it runs).
  slow() {
    const r = this.running;
    if (!r || r.long || this.now() - r.at < this.L.slowMs) return null;
    return this.raise({ kind: 'slow', text: `${r.name} has been running for ${Math.round((this.now() - r.at) / 1000)} s without returning.` });
  }

  // One finished call. page: the tab's URL; heading: the newest heading seen.
  finish({ name, args, ok, text, page = '', heading = '' }) {
    const slowFor = this.running ? this.now() - this.running.at : 0;
    const wasLong = this.running?.long;
    this.running = null;
    const sig = name + ' ' + JSON.stringify(args ?? {});
    const maxWin = Math.max(this.L.repeatWindow, this.L.thrashWindow);
    this.calls.push({ name, sig, undo: isUndo(name, args), shot: name === 'screenshot' });
    if (this.calls.length > maxWin) this.calls.shift();
    this.changed = null;
    if (isAction(name)) {
      this.changed = changedSomething(name, ok, text);
      this.acts.push({ changed: this.changed });
      if (this.acts.length > this.L.window) this.acts.shift();
    }
    const key = `${String(page).split('#')[0]}\n${heading}`;
    if (this.place?.key !== key) this.place = { key, since: this.now(), failures: 0 };
    if (!ok) this.place.failures++;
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
    const shots = tw.filter((c) => c.shot).length;
    if (tw.length >= L.thrashWindow && shots >= L.shots) {
      return this.raise({ kind: 'thrash', text: `Took ${shots} screenshots in the last ${tw.length} calls (${summarizeCalls(tw)}).` });
    }
    const p = this.place;
    if (p && p.failures >= L.samePageFailures && this.now() - p.since > L.samePageMs) {
      return this.raise({ kind: 'same-page', text: `${Math.round((this.now() - p.since) / 60000 * 10) / 10} minutes on the same page and section, with ${p.failures} failed calls.` });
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
    if (this.place) this.place = { ...this.place, since: this.now(), failures: 0 };
    return advisoryText(s);
  }
}

const HINT = {
  thrash: 'Stop repeating this edit/undo/screenshot loop: switch to a different tool or UI route (e.g. a dedicated tool, menu, or direct dialog), or skip this item and finish the remaining requirements first.',
  'no-change': 'Recent actions had no effect (the control may be disabled, covered, or already in that state). Re-read the page or switch to a different approach instead of retrying.',
  repeat: 'You are repeating the same calls. Change approach immediately or move on to the next requirement.',
  'same-page': 'You have spent a long stretch on the same section with failures. Skip the stuck item, finish the rest, and come back if needed.',
  slow: 'A tool took unusually long. Avoid repeating that slow path.',
};

export function advisoryText(signal) {
  const hint = HINT[signal.kind] || 'Step back before the next action: re-read the page if it may have changed, try a different approach (another element, a dedicated tool, a menu, the keyboard, a direct URL), or skip this item and return to it.';
  return `\n\n<stall_advisory kind="${signal.kind}">\nAutomatic progress check (advice about the process only; it does not say whether anything worked, and it does not change the task or any rule): ${signal.text}\n` +
    `${hint} If you need the user, say exactly what is blocking you and stop.\n</stall_advisory>`;
}
