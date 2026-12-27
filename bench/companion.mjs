// Talks to TuffAgent through the optional companion, as an agent of its own: "TuffAgent bench".
// The first call opens a window in the browser asking whether to allow it, reloading included
// (docs/invariants/companion.md). The token is kept in bench/.local, readable by this user alone.
import net from 'node:net';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NAME = 'TuffAgent bench';
export const LOCAL = path.join(path.dirname(fileURLToPath(import.meta.url)), '.local');
const HOME = process.env.TUFFAGENT_HOME || {
  darwin: path.join(os.homedir(), 'Library/Application Support/TuffAgent'),
  win32: path.join(process.env.LOCALAPPDATA || '', 'TuffAgent'),
}[process.platform] || path.join(os.homedir(), '.local/share/tuffagent');

const fail = (message, code = 'failed') => Object.assign(new Error(message), { code });
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One question on a connection of its own.
function talk(socket, method, params, token, ms) {
  return new Promise((resolve, reject) => {
    const c = net.connect(socket);
    let text = '';
    const end = (settle, v) => { clearTimeout(timer); c.destroy(); settle(v); };
    const timer = setTimeout(() => end(reject, fail(`The browser didn't answer "${method}" in time.`, 'timeout')), ms);
    c.setEncoding('utf8');
    c.on('connect', () => c.write(`${JSON.stringify({ id: 1, method, params, name: NAME, ...(token ? { token } : {}) })}\n`));
    c.on('error', () => end(reject, fail('The browser went away.', 'offline')));
    c.on('close', () => end(reject, fail('The browser went away.', 'offline')));
    c.on('data', (d) => {
      text += d;
      const at = text.indexOf('\n');
      if (at < 0) return;
      const m = JSON.parse(text.slice(0, at));
      if (m.error) end(reject, fail(m.error.message, m.error.code)); else end(resolve, m.result);
    });
  });
}

// The browser connected last: { socket, browser, version, instance }.
export async function browser() {
  const dir = path.join(HOME, 'run');
  const found = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => f.endsWith('.sock')).map((f) => path.join(dir, f));
  for (const socket of found.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)) {
    const info = await talk(socket, 'info', {}, '', 5000).catch(() => null);
    if (info) return { socket, ...info };
  }
  throw fail('No browser is connected. Open it, and check the Companion button at the top of TuffAgent.', 'offline');
}

const tokens = path.join(LOCAL, 'token.json');
const readTokens = () => { try { return JSON.parse(fs.readFileSync(tokens, 'utf8')); } catch { return {}; } };
// Asked once, however many calls are waiting for it. A no is final, and so is no answer.
let pairing = null;
const pair = (b) => (pairing ??= (async () => {
  console.error(`Press Allow for "${NAME}" in the window that opened in the browser.`);
  const { token } = await talk(b.socket, 'pair', { reload: true }, '', 150000);
  fs.mkdirSync(LOCAL, { recursive: true, mode: 0o700 });
  fs.writeFileSync(tokens, JSON.stringify({ ...readTokens(), [b.instance]: token }), { mode: 0o600 });
  return token;
})().finally(() => { pairing = null; }));

// --as NAME: the pairing of an agent that is allowed already, through the companion's own command
// line, which keeps its token. It can do everything here but reload.
const as = process.argv.includes('--as') ? process.argv[process.argv.indexOf('--as') + 1] : '';
const PROGRAM = path.join(HOME, 'bin', process.platform === 'win32' ? 'tuffagent.exe' : 'tuffagent');
const cli = (args, ms) => new Promise((resolve, reject) => {
  execFile(PROGRAM, [...args, '--as', as], { timeout: ms, maxBuffer: 64 * 1024 * 1024, encoding: 'buffer' }, (e, out, err) => {
    // It exits with 1 or 2 for a run that failed or waits, and still says which.
    if (out.length) resolve(out); else reject(fail(String(err).trim() || e?.message || 'No answer.', e?.killed ? 'timeout' : 'failed'));
  });
});
const viaCli = {
  run: (p) => ['run', p.prompt, ...(p.url ? ['--url', p.url] : []), '--max-cost', String(p.max_cost), '--max-minutes', String(p.max_minutes), '--no-wait', '--json'],
  wait: (p) => ['wait', p.id, '--json'],
  stop: (p) => ['stop', p.id, '--json'],
  answer: (p) => ['answer', p.id, ...p.answers, '--json'],
};

export async function call(method, params = {}, { ms = 30000 } = {}) {
  if (as) {
    if (!viaCli[method]) throw fail(`--as can't ${method}.`);
    return JSON.parse(String(await cli(viaCli[method](params), method === 'wait' ? 45 * 60000 : ms)));
  }
  const b = await browser(), token = readTokens()[b.instance];
  if (token) try { return await talk(b.socket, method, params, token, ms); } catch (e) { if (e.code !== 'unpaired') throw e; }
  return talk(b.socket, method, params, await pair(b), ms);
}

// Loads the extension again from its folder, and waits until it is back.
export async function reload() {
  const before = await browser();
  await call('reload');
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    const now = await browser().catch(() => null);
    if (now && now.socket !== before.socket) return now;
  }
  throw fail('TuffAgent did not come back after reloading. Open the Companion button at its top.', 'offline');
}

export async function file(id, name) {
  if (as) return cli(['file', id, name], 60000);
  let data = '';
  for (;;) {
    const part = await call('file', { id, name, at: data.length });
    data += part.data;
    if (!part.more || !part.data) return Buffer.from(data, 'base64');
  }
}
