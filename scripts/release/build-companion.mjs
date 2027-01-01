#!/usr/bin/env node
// Builds what the Companion page's command downloads (companion.js installCommand): the companion
// for every system, the two install scripts with its address and checksums written in, and
// companion.json, which an installed companion updates itself by (companion/update.go).
// Needs Go. The Release workflow adds the result to TuffAgent's GitHub release.
//
//   node scripts/release/build-companion.mjs [--out dist/companion] [--from <address>] [--only darwin-arm64,…]
import path from 'node:path';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { COMPANION_VERSION, releaseOf } from '../../src/agent/companion.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const opt = (k) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : null; };
const ALL = ['darwin-arm64', 'darwin-amd64', 'linux-amd64', 'linux-arm64', 'windows-amd64', 'windows-arm64'];
const out = path.resolve(opt('out') || path.join(ROOT, 'dist/companion')), from = opt('from') || releaseOf(JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).version);

const support = fs.readFileSync(path.join(ROOT, 'companion/support.go'), 'utf8'), said = /version += "([\d.]+)"/.exec(support)[1];
if (said !== COMPANION_VERSION) { console.error(`companion/support.go says ${said}, companion.js says ${COMPANION_VERSION}`); process.exit(1); }

fs.mkdirSync(out, { recursive: true });
const sums = [], programs = {};
for (const target of opt('only')?.split(',') || ALL) {
  const [GOOS, GOARCH] = target.split('-'), name = `companion-${target.replace('darwin', 'macos')}${GOOS === 'windows' ? '.exe' : ''}`, file = path.join(out, name);
  await promisify(execFile)('go', ['build', '-C', path.join(ROOT, 'companion'), '-trimpath', '-ldflags', '-s -w', '-o', file, '.'], { env: { ...process.env, GOOS, GOARCH, CGO_ENABLED: '0' } });
  const data = fs.readFileSync(file);
  programs[name] = createHash('sha256').update(data).digest('hex');
  sums.push(`${programs[name]}  ${name}`);
  console.log(`${name}  ${(data.length / 1e6).toFixed(1)} MB`);
}
fs.writeFileSync(path.join(out, 'companion.json'), `${JSON.stringify({ version: COMPANION_VERSION, wire: +/wire += (\d+)/.exec(support)[1], from, programs }, null, 2)}\n`);
for (const name of ['install.sh', 'install.ps1']) {
  const text = fs.readFileSync(path.join(ROOT, 'companion/install', name), 'utf8');
  fs.writeFileSync(path.join(out, name), text.replace('@FROM@', () => from).replace('@SUMS@', () => sums.join('\n')));
}
console.log(`${COMPANION_VERSION} is in ${out}`);
