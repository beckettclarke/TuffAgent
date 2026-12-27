// The panel's side of the optional companion (companionbg.js, docs/invariants/companion.md):
// a run started by another agent, as its page (sidepanel.html?run=<id>) reports it, and
// questions to 1Password for the sign_in tool.
import { capLimits } from './runlife.js';

// The companion that comes with this version of TuffAgent; the same as `version` in companion/support.go.
export const COMPANION_VERSION = '0.4.0';

// Where the ready-made companion is: in the GitHub release of TuffAgent itself, beside the zips
// (.github/workflows/release.yml). A build between releases (four numbers) takes the latest one's.
export const downloadsFor = (version) => `https://github.com/beckettclarke/TuffAgent/releases/${/^\d+\.\d+\.\d+$/.test(version) ? `download/v${version}` : 'latest/download'}`;

export const systemOf = (ua) => (/Windows/.test(ua) ? 'windows' : /Mac OS X|Macintosh/.test(ua) ? 'mac' : 'linux');

// One line that downloads the companion from there, checks it and sets it up for the extension `id`. Each uses
// only what its system comes with, in whatever shell it is pasted into: PowerShell or Command
// Prompt on Windows, and on Linux curl or wget, as many have just one of the two.
export function installCommand(system, id, from) {
  const plain = /^[\w.@-]+$/.test(id);
  if (system === 'windows') return `powershell -c "& ([scriptblock]::Create((irm ${from}/install.ps1))) ${plain ? id : `'${id}'`}"`;
  if (system === 'mac') return `curl -fsSL ${from}/install.sh | sh -s -- ${plain ? id : `'${id}'`}`;
  return `sh -c '(curl -fsSL ${from}/install.sh || wget -qO- ${from}/install.sh) | sh -s -- ${plain ? id : `"${id}"`}'`;
}

// Whether version a came before b.
export function isOlder(a, b) {
  const [x, y] = [a, b].map((v) => String(v).split('.').map(Number));
  const i = y.findIndex((n, k) => n !== (x[k] || 0));
  return i >= 0 && (x[i] || 0) < y[i];
}

// How long a run may work when the user has set no time cap: nobody may be watching it.
export const RUN_MINUTES = 60;
// How long a run that needs something keeps its page open for the answer.
export const HELP_MS = 30 * 60e3;

// The user's caps, lowered to what the agent asked for: never raised.
export function tighten(settings, limits = {}) {
  const own = capLimits(settings), least = (...v) => { const set = v.filter((x) => Number.isFinite(x) && x > 0); return set.length ? Math.min(...set) : 0; };
  return { capRunCost: least(own.runCost, limits.cost), capRunMinutes: least(own.runMs / 60e3, limits.minutes) || RUN_MINUTES };
}

// Added to the task: who gave it, and who answers what.
export function runNote(spec) {
  const by = String(spec.by || 'another agent').replace(/[<>]/g, '');
  return `\n\n<context>This task was given by “${by}”, an agent working for the user, and runs in a background tab. That agent answers ask_user and request_help; the user approves payments, sending and deleting. Neither sees the page, so put everything asked for in your final answer.</context>`;
}

// An agent's answers, one text per question, as the question card gives them.
export function answersFrom(questions, given) {
  const list = (Array.isArray(given) ? given : [given]).map((x) => String(x ?? '').trim());
  if (list.length !== questions.length || !list.every(Boolean)) throw new Error(`There ${questions.length === 1 ? 'is 1 question' : `are ${questions.length} questions`}: give one answer each, in order.`);
  return questions.map((q, i) => {
    const label = (t) => q.options.find((o) => o.label.toLowerCase() === t.trim().toLowerCase())?.label;
    const whole = label(list[i]);
    if (whole) return { picked: [whole], other: '' };
    const parts = q.multi ? list[i].split(/[,;\n]/).filter((t) => t.trim()).map(label) : [];
    return parts.length && parts.every(Boolean) ? { picked: [...new Set(parts)], other: '' } : { picked: [], other: list[i] };
  });
}

// The connection from a run's page to the background script. order(o) carries out an
// order, and throws when it can't. Reconnects if the background script is restarted.
export function runLink(id, order, { connect = () => chrome.runtime.connect({ name: `companion-run:${id}` }), later = setTimeout } = {}) {
  let port = null, last = null, sent = '', over = false, got;
  const spec = new Promise((r) => { got = r; });
  const post = (m) => { try { port?.postMessage(m); } catch {} };
  const open = () => {
    if (over) return;
    port = connect();
    port.onMessage.addListener((m) => {
      if (m.spec) { got(m.spec); if (last) post({ state: last }); return; }
      // The browser doesn't know this run (any more).
      if (m.op === 'gone') { got(null); if (last) order({ op: 'stop' }); return; }
      Promise.resolve().then(() => order(m)).then(() => post({ n: m.n }), (e) => post({ n: m.n, error: String(e?.message || e) }));
    });
    port.onDisconnect.addListener(() => { port = null; later(open, 300); });
  };
  open();
  return {
    spec,
    // The time alone passing isn't news.
    say(state) {
      const now = JSON.stringify({ ...state, seconds: 0 });
      last = state;
      if (now === sent) return;
      sent = now;
      post({ state });
    },
    close() { over = true; },
  };
}

// One question about logins: accounts, check, find { urls } or get { login, urls, want }. The user may
// have to unlock 1Password first, so it can take a while.
export function askLogins(method, params = {}, signal, connect = () => chrome.runtime.connect({ name: 'companion-logins' })) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Stopped', 'AbortError')); return; }
    const port = connect();
    let over = false;
    const end = (settle, v) => { if (over) return; over = true; signal?.removeEventListener('abort', stopped); try { port.disconnect(); } catch {} settle(v); };
    const stopped = () => end(reject, new DOMException('Stopped', 'AbortError'));
    signal?.addEventListener('abort', stopped);
    port.onMessage.addListener((m) => (m.error ? end(reject, Object.assign(new Error(String(m.error.message || 'It failed.')), { code: m.error.code })) : end(resolve, m.result)));
    port.onDisconnect.addListener(() => end(reject, new Error('The companion went away.')));
    port.postMessage({ ...params, method });
  });
}
