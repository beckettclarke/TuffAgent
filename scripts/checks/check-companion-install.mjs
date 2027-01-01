#!/usr/bin/env node
// The command the Companion page gives, run for real in this system's own shells, with the
// downloads coming from this computer. Needs Go. It works in a throwaway home folder; on Windows
// browsers look in the registry, so there an installed companion's entries are replaced, then removed.
//
//   node scripts/checks/check-companion-install.mjs [--published [--from <address>]]
//
// --published takes the real downloads from GitHub instead: the newest, or those at an address.
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { installCommand, isOlder, COMPANION_VERSION, DOWNLOADS } from '../../src/agent/companion.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const WIN = process.platform === 'win32', MAC = process.platform === 'darwin', system = WIN ? 'windows' : MAC ? 'mac' : 'linux';
const published = process.argv.includes('--published'), at = process.argv.indexOf('--from');
let failed = 0;
const check = (ok, what, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${!ok && detail ? `\n     ${String(detail).slice(0, 1500)}` : ''}`); };

const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'tuffinst-')));
const files = path.join(temp, 'files');
let spoil = false;
// As GitHub does it: a redirect, and everything as plain bytes.
const server = http.createServer((q, r) => {
  const name = path.basename(q.url), file = path.join(files, name);
  if (!q.url.startsWith('/there/')) { r.writeHead(302, { location: `/there/${name}` }); r.end(); return; }
  if (!fs.existsSync(file)) { r.writeHead(404); r.end('Not Found'); return; }
  r.writeHead(200, { 'content-type': 'application/octet-stream' });
  const data = fs.readFileSync(file);
  if (spoil && name.startsWith('tuffagent-')) data[data.length - 1] ^= 1;
  r.end(data);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const from = published ? (at > 0 ? process.argv[at + 1] : DOWNLOADS) : `http://127.0.0.1:${server.address().port}`;
if (!published) execFileSync(process.execPath, [path.join(ROOT, 'scripts/release/build-companion.mjs'), '--out', files, '--from', from, '--only', `${WIN ? 'windows' : process.platform}-${process.arch === 'arm64' ? 'arm64' : 'amd64'}`], { stdio: ['ignore', 'ignore', 'inherit'] });

// A home of its own, with a browser in it.
function newHome(name) {
  const home = path.join(temp, name), local = path.join(home, 'AppData', 'Local');
  const browser = WIN ? path.join(local, 'Google', 'Chrome') : MAC ? path.join(home, 'Library/Application Support/Google/Chrome') : path.join(home, '.config/google-chrome');
  fs.mkdirSync(browser, { recursive: true });
  const env = { ...process.env, HOME: home, ...(WIN ? { USERPROFILE: home, LOCALAPPDATA: local, APPDATA: path.join(home, 'AppData', 'Roaming') } : {}) };
  for (const k of ['TUFFAGENT_HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME']) delete env[k];
  const own = WIN ? path.join(local, 'TuffAgent') : MAC ? path.join(home, 'Library/Application Support/TuffAgent') : path.join(home, '.local/share/tuffagent');
  return { home, env, program: path.join(own, 'bin', WIN ? 'tuffagent.exe' : 'tuffagent'), manifest: WIN ? path.join(own, 'hosts', 'chrome.json') : path.join(browser, 'NativeMessagingHosts/ca.beckettclarke.tuffagent.json') };
}
const run = (file, args, options) => new Promise((done) => {
  const p = spawn(file, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options });
  let out = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  p.on('error', (e) => done({ code: -1, out: String(e) }));
  p.on('close', (code) => done({ code, out }));
});
const shells = WIN ? { cmd: (c, o) => run(c, [], { ...o, shell: 'cmd.exe' }), powershell: (c, o) => run('powershell', ['-NoProfile', '-Command', c], o), pwsh: (c, o) => run('pwsh', ['-NoProfile', '-Command', c], o) }
  : Object.fromEntries(['sh', 'bash', 'zsh', 'fish'].filter((s) => (process.env.PATH || '').split(':').some((d) => fs.existsSync(path.join(d, s)))).map((s) => [s, (c, o) => run(s, ['-c', c], o)]));
const ID = 'abcdefghijklmnopabcdefghijklmnop';
const STORE = 'nknnbegpmeogngiojobpmempjmjdbien';
const command = installCommand(system, ID, from), short = installCommand(system, STORE, from);
console.log(`${command}\n${short}\n`);

try {
  // One after another on Windows, for the one registry they share.
  const each = async ([name, sh]) => {
    const at = newHome(name), got = await sh(command, { env: at.env });
    const version = fs.existsSync(at.program) ? execFileSync(at.program, ['version'], { encoding: 'utf8', env: at.env }).trim() : 'nothing';
    const allowed = fs.existsSync(at.manifest) ? fs.readFileSync(at.manifest, 'utf8') : '';
    check(got.code === 0 && (published ? /^\d/.test(version) && !isOlder(version, COMPANION_VERSION) : version === COMPANION_VERSION) && allowed.includes(ID) && JSON.parse(allowed).path === at.program && /Ready in: .*Chrome/.test(got.out), `pasted into ${name}, it is installed for this extension`, `${version}\n${got.out}`);
    const plain = newHome(`${name}-store`), none = await sh(short, { env: plain.env });
    check(none.code === 0 && fs.existsSync(plain.manifest) && fs.readFileSync(plain.manifest, 'utf8').includes(STORE), `and the store’s own needs no ID in ${name}`, none.out);
    if (!WIN) check(!fs.readdirSync(at.home).some((f) => f.startsWith('.tuffagent')), `and leaves nothing else behind`, fs.readdirSync(at.home));
  };
  const all = Object.entries(shells);
  if (WIN) for (const s of all) await each(s); else await Promise.all(all.map(each));

  // ── Again, over one that is running ──
  const [first, sh] = all[0], at = newHome(first);
  const busy = spawn(at.program, ['mcp'], { env: at.env, stdio: ['pipe', 'ignore', 'ignore'] });
  await new Promise((r) => setTimeout(r, 500));
  const again = await sh(command, { env: at.env });
  check(again.code === 0 && busy.exitCode === null, 'run again while the companion is in use, it replaces it', again.out);
  busy.kill();

  if (published && from === DOWNLOADS) {
    const look = await run(at.program, ['update'], { env: at.env });
    check(look.code === 0 && /is the newest/.test(look.out), 'it finds that it is the newest', look.out);
  }
  if (!published) {
    // ── A download that isn't right ──
    spoil = true;
    const bad = newHome('spoiled'), no = await sh(command, { env: bad.env });
    spoil = false;
    check(no.code !== 0 && /isn.t what it should be/.test(no.out) && !fs.existsSync(bad.program) && !fs.existsSync(bad.manifest), 'a download that was changed on the way is refused', no.out);
    fs.rmSync(path.join(files, WIN ? 'install.ps1' : 'install.sh'));
    const gone = newHome('gone'), none = await sh(command, { env: gone.env });
    check(!fs.existsSync(gone.program) && none.out.trim(), 'with nothing to download it says so', none.out);
  }
  if (MAC) {
    // Tuff's ID for an extension loaded from a folder can have brackets.
    check(/ '\{a-1\}'$/.test(installCommand('mac', '{a-1}', from)), 'an unusual ID is quoted');
  }
  if (system === 'linux' && !published) {
    // Ubuntu comes with wget and no curl.
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/release/build-companion.mjs'), '--out', files, '--from', from, '--only', `linux-${process.arch === 'arm64' ? 'arm64' : 'amd64'}`], { stdio: ['ignore', 'ignore', 'inherit'] });
    const bin = path.join(temp, 'bin');
    fs.mkdirSync(bin);
    for (const t of ['sh', 'wget', 'uname', 'awk', 'mktemp', 'rm', 'sha256sum', 'cut', 'chmod']) fs.symlinkSync(execFileSync('which', [t], { encoding: 'utf8' }).trim(), path.join(bin, t));
    const bare = newHome('wget'), got = await run(path.join(bin, 'sh'), ['-c', command], { env: { ...bare.env, PATH: bin } });
    check(got.code === 0 && fs.existsSync(bare.program), 'without curl it uses wget', got.out);
  }
} catch (e) {
  check(false, 'the check ran to its end', e.stack || e);
} finally {
  server.close();
  if (WIN) { const at = newHome(Object.keys(shells)[0]); await run(at.program, ['uninstall'], { env: at.env }); }
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  console.log(failed ? `\n${failed} failed` : '\nAll passed');
  process.exitCode = failed ? 1 : 0;
}
