// Hard per-run loop guard and Google Docs failure circuit.
// Fingerprints every top-level tool call with canonical JSON (sorted keys) so
// key-order variations match the same call. Refuses the 4th identical mutating
// call (LOOP_DETECTED), allows up to 30 identical observation calls and 10
// identical unmodified navigation keys, and opens DOCS_FAILURE_CIRCUIT after
// 3 consecutive failed Docs edit calls.

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  const s = JSON.stringify(value);
  return s === undefined ? 'null' : s;
}

export const OBSERVATION_TOOLS = new Set([
  'screenshot', 'read_page', 'get_text', 'wait', 'downloads',
  'tabs_list', 'bookmarks', 'history_search', 'read_context',
  'surface_inspect', 'checklist', 'consult',
]);

export const NAVIGATION_KEYS = new Set([
  'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Home', 'End', 'PageUp', 'PageDown',
]);

export const DOCS_EDIT_TOOLS = new Set([
  'gdocs_write', 'gdocs_format', 'gdocs_table', 'gdocs_page_setup',
]);

export const READ_ONLY_TOOLS = new Set([
  'screenshot', 'read_page', 'get_text', 'downloads',
  'tabs_list', 'bookmarks', 'history_search', 'read_context',
  'surface_inspect',
]);

export function isReadOnlyCall(name, args = {}) {
  if (READ_ONLY_TOOLS.has(name)) return true;
  if (/_(read|list|find|get|inspect|selection)$/.test(name)) return true;
  if (name === 'table' && args?.action === 'read') return true;
  if (name === 'clipboard' && args?.action === 'read') return true;
  if (name === 'find' && args?.reveal !== true) return true;
  return false;
}

// Whether a queued sibling call in the same model response is provably independent of an
// earlier failure and safe to run instead of cascading a skip.
export function isIndependentAfterFailure(failed, nextName, nextArgs = {}) {
  if (!failed) return true;
  if (failed.dialog) return false;
  if (isReadOnlyCall(nextName, nextArgs)) return true;
  if (failed.tabId != null && nextArgs?.tab_id != null && Number(nextArgs.tab_id) !== Number(failed.tabId)) return true;
  if (nextName === 'gdocs_page_setup' && failed.name !== 'gdocs_page_setup') return true;
  if (nextName === 'gdocs_share' && failed.name !== 'gdocs_share') return true;
  if (failed.noSideEffects) {
    if (nextName === 'gdocs_header') return true;
    if (nextName === 'gdocs_image' && nextArgs?.before) return true;
    if (nextName === 'gdocs_select' && nextArgs?.page != null && !nextArgs?.text) return true;
    if (nextName === 'gdocs_rename' && nextArgs?.title && !nextArgs?.version_name) return true;
  }
  return false;
}

export function isObservationCall(name, args = {}) {
  if (OBSERVATION_TOOLS.has(name)) return true;
  return isReadOnlyCall(name, args);
}

export function isNavigationKeyCall(name, args = {}) {
  if (name !== 'key' || !args || typeof args.keys !== 'string') return false;
  const tokens = args.keys.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return false;
  return tokens.every((tok) => {
    const base = tok.replace(/\*\d+$/, '');
    if (base.includes('+')) return false; // modified chord (e.g. Shift+ArrowRight, Meta+z)
    return NAVIGATION_KEYS.has(base);
  });
}

export function createCallGuard({
  maxRepeatedCalls = 3,
  maxObservationRepeats = 30,
  maxNavigationRepeats = 10,
  maxDocsFailures = 3,
} = {}) {
  const maxMut = Math.max(1, Math.floor(+maxRepeatedCalls || 3));
  const maxObs = Math.max(maxMut, Math.floor(+maxObservationRepeats || 30));
  const maxNav = Math.max(maxMut, Math.floor(+maxNavigationRepeats || 10));
  const maxDocs = Math.max(1, Math.floor(+maxDocsFailures || 3));

  let obsCounts = new Map();
  let mutCounts = new Map();
  let lastMutFp = null;
  let lastMutOk = false;
  let docsFailures = 0;

  const reset = () => {
    obsCounts = new Map();
    mutCounts = new Map();
    lastMutFp = null;
    lastMutOk = false;
    docsFailures = 0;
  };

  const fingerprintOf = (name, args) => {
    // Normalize single-item Docs edits to the same semantic fingerprint as singular calls
    // so switching between edits:[{...}] and singular args cannot evade the loop guard.
    if (name === 'gdocs_write' && Array.isArray(args?.edits) && args.edits.length === 1 && args.edits[0] && typeof args.edits[0] === 'object') {
      const e = args.edits[0];
      return `gdocs_write\u0000${canonicalJson({ occurrence: e.occurrence, replace: e.replace, text: e.text })}`;
    }
    if (name === 'gdocs_format' && Array.isArray(args?.edits) && args.edits.length === 1 && args.edits[0] && typeof args.edits[0] === 'object') {
      return `gdocs_format\u0000${canonicalJson(args.edits[0])}`;
    }
    return `${name}\u0000${canonicalJson(args ?? {})}`;
  };

  const beginCall = (name, args = {}) => {
    const obs = isObservationCall(name, args);
    const nav = !obs && isNavigationKeyCall(name, args);
    const limit = obs ? maxObs : nav ? maxNav : maxMut;
    const fp = fingerprintOf(name, args);

    if (DOCS_EDIT_TOOLS.has(name) && docsFailures >= maxDocs) {
      throw Object.assign(
        new Error(`DOCS_FAILURE_CIRCUIT — ${docsFailures} consecutive Google Docs edit calls failed. Only Docs edit tools (gdocs_write, gdocs_format, gdocs_table, gdocs_page_setup) are paused. Call gdocs_read to inspect the document (resets this circuit), reload the tab with navigate if Docs' UI/find bar is wedged (also resets it), or report the blocked edit.`),
        { code: 'DOCS_FAILURE_CIRCUIT', tool: name, failures: docsFailures },
      );
    }

    // A different successful mutation starts a fresh repeat series.
    if (!obs && lastMutOk && fp !== lastMutFp) mutCounts.clear();

    const map = obs ? obsCounts : mutCounts;
    const count = (map.get(fp) || 0) + 1;
    map.set(fp, count);

    if (!obs) {
      lastMutFp = fp;
      lastMutOk = false;
    }

    if (count > limit) {
      const msg = obs
        ? `LOOP_DETECTED — ${name} was already called ${limit} times this run with identical arguments. Change what you are looking for (different query, offset, detail, or wait condition), scroll or switch tabs, or act on the page instead.`
        : `LOOP_DETECTED — ${name} was already called ${limit} times this run with identical arguments. Change your arguments or approach (different target, tool, or strategy), read the page, or report what is blocking you.`;
      throw Object.assign(new Error(msg), { code: 'LOOP_DETECTED', tool: name, repeats: count - 1, limit, observation: obs, navigation: nav });
    }
  };

  const endCall = (name, args = {}, ok = true) => {
    const obs = isObservationCall(name, args);
    if (!obs) lastMutOk = !!ok;
    if (DOCS_EDIT_TOOLS.has(name)) {
      docsFailures = ok ? 0 : docsFailures + 1;
    } else if ((name === 'gdocs_read' || name === 'navigate') && ok && docsFailures >= maxDocs) {
      // Reading the doc or reloading the tab after a tripped circuit lets the agent recover intentionally.
      docsFailures = 0;
    }
  };

  const state = () => ({ docsFailures, lastMutOk });

  return { reset, beginCall, endCall, state };
}
