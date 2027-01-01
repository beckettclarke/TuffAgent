// The panel's side of the optional companion (companionbg.js, docs/invariants/companion.md):
// a run started by another agent, as its page (sidepanel.html?run=<id>) reports it, and
// questions to 1Password and Bitwarden for the sign_in tool, and the MCP servers it runs on this computer.
import { capLimits } from './runlife.js';

// The companion that comes with this version of TuffAgent; the same as `version` in companion/support.go.
export const COMPANION_VERSION = '0.9.0';

// The banner for the companion on the empty chat, as `companionAd` in local storage: how often the
// panel was opened, once it was set up, and `done` when the user has answered it. It shows from the
// second time on. Never to someone who has had the companion on.
export const AD_FROM = 2;
export function adAfterLaunch(ad, hadIt = false) {
  if (ad?.done || hadIt) return { ad: { done: true }, show: false };
  const opens = Math.min((+ad?.opens || 0) + 1, AD_FROM);
  return { ad: { opens }, show: opens >= AD_FROM };
}

// Where the ready-made companion is. Each version has a GitHub release of its own (releaseOf), apart from
// TuffAgent's, and this address always has the install scripts of the newest (.github/workflows/companion.yml).
const RELEASES = 'https://github.com/beckettclarke/TuffAgent/releases/download';
export const DOWNLOADS = `${RELEASES}/companion`;
export const releaseOf = (version) => `${RELEASES}/companion-v${version}`;
// The companion lets these in without being told: the Chrome Web Store's and Firefox's (companion/support.go).
const KNOWN_IDS = ['nknnbegpmeogngiojobpmempjmjdbien', 'tuffagent@beckettclarke.ca'];

export const systemOf = (ua) => (/Windows/.test(ua) ? 'windows' : /Mac OS X|Macintosh/.test(ua) ? 'mac' : 'linux');

// One line that downloads the companion from there, checks it and sets it up for the extension `id`. Each uses
// only what its system comes with, in whatever shell it is pasted into: PowerShell or Command
// Prompt on Windows, and on Linux curl or wget, as many have just one of the two.
export function installCommand(system, id, from = DOWNLOADS) {
  if (KNOWN_IDS.includes(id)) {
    if (system === 'windows') return `powershell -c "irm ${from}/install.ps1 | iex"`;
    if (system === 'mac') return `curl -fsSL ${from}/install.sh | sh`;
    return `sh -c '(curl -fsSL ${from}/install.sh || wget -qO- ${from}/install.sh) | sh'`;
  }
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

// What this version's companion can do, as its hello lists it (companion/host.go).
// Builds between releases share a version, so an older one is also known by what it lacks.
export const COMPANION_CAN = ['1password', 'accounts', 'vaults', 'mcp', 'bitwarden', 'raycast', 'checkout'];
// Whether the companion here (s, companionbg.js status) has to be updated with the command. One that
// says it can 'update' does so by itself; it leaves that out when it couldn't, or was told not to.
export function isOutdated(s, system) {
  if (!s?.on) return false;
  if (s.state === 'version') return !!s.older;
  if (s.state !== 'connected' || s.can?.includes('update') || isOlder(COMPANION_VERSION, s.version)) return false;
  // There is no Raycast for Linux.
  return isOlder(s.version, COMPANION_VERSION) || COMPANION_CAN.some((k) => !s.can?.includes(k) && !(k === 'raycast' && system === 'linux'));
}
// Whether it should look for the newer one now, and not when it next would.
export const shouldUpdate = (s) => s?.on === true && s.state === 'connected' && !!s.can?.includes('update') && isOlder(s.version, COMPANION_VERSION);

// How long a run may work when the user has set no time cap: nobody may be watching it.
export const RUN_MINUTES = 60;
// How long a run that needs something keeps its page open for the answer.
export const HELP_MS = 30 * 60e3;

// The user's caps, lowered to what the agent asked for: never raised.
export function tighten(settings, limits = {}) {
  const own = capLimits(settings), least = (...v) => { const set = v.filter((x) => Number.isFinite(x) && x > 0); return set.length ? Math.min(...set) : 0; };
  return { capRunCost: least(own.runCost, limits.cost), capRunMinutes: least(own.runMs / 60e3, limits.minutes) || RUN_MINUTES };
}

// Added to the task: who gave it, and who answers what. free: the user trusts it and has Full Access on.
export function runNote(spec, free = false) {
  const by = String(spec.by || 'another agent').replace(/[<>]/g, '');
  return `\n\n<context>This task was given by “${by}”, an agent working for the user, and runs in a background tab. That agent answers ask_user and request_help; the user approves payments${free ? '' : ', sending and deleting'}. Neither sees the page, so put everything asked for in your final answer.</context>`;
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

// What a run made, for the agent that started it: `files` to list, and `kept` by name, as
// base64, for the background script to hand out once this page is gone. A big one is only listed.
const FILES_CHARS = 5_000_000;
export async function filesFor(outputs, room = FILES_CHARS) {
  const files = [], kept = {};
  for (const f of outputs) {
    const own = /^data:[^,]*;base64,/.test(f.dataUrl || '') ? f.dataUrl.slice(f.dataUrl.indexOf(',') + 1) : null;
    const data = own ?? toBase64(new TextEncoder().encode(String(f.content ?? '')));
    const left = data.length > room;
    if (!left) { room -= data.length; kept[f.name] = { mime: f.mime || 'text/plain', data }; }
    files.push({ name: f.name, mime: f.mime || 'text/plain', bytes: f.bytes || 0, ...(left ? { left: true } : {}) });
  }
  return { files, kept };
}
// What a run did, step by step, as one more file of the run's: for the agent that started it to
// find out why it went wrong or was slow. `scrub` takes keys and the like out of it, as in an export.
export const LOG_FILE = 'run-log.json';
const LOG_CHARS = 2_000_000;
export function logFile(entries, about, scrub = (v) => v, max = LOG_CHARS) {
  let log = scrub(entries), content = '';
  // Too long: results are cut shorter before any step is left out.
  for (const most of [Infinity, 1000, 200]) {
    const cut = (t) => (typeof t === 'string' && t.length > most ? `${t.slice(0, most)}…[${t.length} chars]` : t);
    content = JSON.stringify({ ...about, log: log.map((e) => ({ ...e, ...(e.result === undefined ? {} : { result: cut(e.result) }) })) });
    if (content.length <= max) break;
  }
  return { name: LOG_FILE, mime: 'application/json', content, bytes: new TextEncoder().encode(content).length };
}
const toBase64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };

// The connection from a run's page to the background script. order(o) carries out an
// order, and throws when it can't; what it returns goes back. Reconnects if the background script is restarted.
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
      Promise.resolve().then(() => order(m)).then((value) => post({ n: m.n, ...(value === undefined ? {} : { value }) }), (e) => post({ n: m.n, error: String(e?.message || e) }));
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

// One question about logins: accounts, check, find { urls } or get { login, urls, want }; or about cards and
// addresses: saved { urls } or details { login, urls }. The user may
// have to unlock 1Password first, so it can take a while. With from: 'bitwarden', it is asked instead:
// status, unlock { password? }, lock, find or get. With from: 'raycast': status, add or remove.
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

// ── MCP servers that are programs on this computer (companion/servers.go) ──
// One port for the page: with it go the servers the page started.
let serversPort = null, asked = 0, clients = 0;
const answers = new Map(); // n → { ok, no }
function askServers(m, signal, connect = () => chrome.runtime.connect({ name: 'companion-mcp' })) {
  return new Promise((resolve, reject) => {
    const stop = () => new DOMException('Stopped', 'AbortError');
    if (signal?.aborted) { reject(stop()); return; }
    if (!serversPort) {
      const port = serversPort = connect();
      port.onMessage.addListener((r) => answers.get(r.n)?.(r));
      port.onDisconnect.addListener(() => {
        if (serversPort === port) serversPort = null;
        for (const a of [...answers.values()]) if (a.port === port) a({ error: { code: 'lost', message: 'The companion went away.' } });
      });
    }
    const n = ++asked;
    const got = (r) => {
      answers.delete(n);
      signal?.removeEventListener('abort', stopped);
      if (r.stopped) reject(stop());
      else if (r.error) reject(Object.assign(new Error(String(r.error.message || 'It failed.')), { code: r.error.code }));
      else resolve(r.result);
    };
    const stopped = () => got({ stopped: true });
    answers.set(n, Object.assign(got, { port: serversPort }));
    signal?.addEventListener('abort', stopped);
    try { serversPort.postMessage({ ...m, n }); } catch { serversPort = null; got({ error: { code: 'gone', message: 'The companion went away.' } }); }
  });
}
// { servers: the names of those the user gave the companion, program: where the companion is }.
export const localServers = (connect) => askServers({ op: 'list' }, undefined, connect);
// What to type to give it one.
export const addServerCommand = (system, program) => `${system === 'windows' ? '& ' : ''}"${program || 'tuffagent'}" server add NAME -- COMMAND`;
// How an McpClient (mcp.js) talks to one of them: send(message text) → the answer's text.
export function localTransport(server, connect) {
  const client = String(++clients);
  return {
    send: async (message, signal) => (await askServers({ op: 'send', client, server, message }, signal, connect))?.message || '',
    close: () => { if (serversPort) askServers({ op: 'close', client }, undefined, connect).catch(() => {}); },
  };
}
