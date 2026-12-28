#!/usr/bin/env node
// upload on drop areas through the real extension (test/drop.html): a file the
// agent made goes in as a drag sent from the page's side; a downloaded file
// (a disk path) as a real drag through the DevTools protocol (Chrome). Each
// result is checked against what the area itself received (window.D).
//
//   node test/check-drop-upload.mjs [--chrome /path] [--headed]
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser, launch, waitFor, extensionId, targets, openPanelWindow } from '../scripts/bench-replay.mjs';
import { startStaticServer } from '../scripts/run-browser-checks.mjs';

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def; };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = findBrowser(opt('chrome', null));
if (!bin) { console.error('No Chromium found. Set CHROME_BIN or pass --chrome.'); process.exit(2); }
const { server, baseUrl } = await startStaticServer(ROOT);
const b = await launch(bin, ROOT, { headed: argv.includes('--headed'), size: [1300, 900], realThrottling: true });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { b.close(); server.close(); process.exit(1); });
const open = [];
let failed = false;
try {
  const id = extensionId(ROOT);
  await waitFor(async () => (await targets(b.port)).some((t) => t.url.includes(id)), { what: 'the extension to load', timeout: 90000 });
  const { root, panel } = await openPanelWindow(b.port, id); open.push(root, panel);
  await panel.send('Runtime.enable');
  panel.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'info') console.log(p.args.map((a) => a.value).join(' ')); });

  const inPanel = async ({ base, root }) => {
    const t = await import('/src/tools/tools.js');
    t.bindRun(new AbortController().signal);
    Object.assign(t.agent, { trusted: false, overlay: false, approve: null });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const mine = (await chrome.tabs.getCurrent()).windowId;
    const win = (await chrome.windows.getAll()).find((w) => w.id !== mine).id;
    const work = (await chrome.tabs.create({ url: `${base}/test/fixtures/drop.html`, active: true, windowId: win })).id;
    await t.setLockedTab(work);
    await sleep(2000);
    const D = async () => (await chrome.scripting.executeScript({ target: { tabId: work }, world: 'MAIN', func: () => JSON.parse(JSON.stringify(window.D)) }))[0].result;
    const out = [];
    const ok = (name, pass, detail = '') => { out.push({ name, pass: !!pass, detail }); console.info(`${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : `\n     ${detail}`}`); };
    // A call that never comes back is reported as one, not left to hang the check.
    const capped = (p, ms = 90000) => Promise.race([p, sleep(ms).then(() => { throw new Error(`no answer in ${ms / 1000} s`); })]);
    const run = async (args) => { try { return { text: (await capped(t.exec('upload', { tab_id: work, ...args }))).text }; } catch (e) { return { error: e.message }; } };

    let r = await run({ target: 'Drop files here to attach', content: 'hi', filename: 'a.txt' });
    let d = await D();
    ok('a made file dropped on an area with no input', /^Dropped "a\.txt" on .*sent from the page's side.*the page took the drag and handled the drop\..*can't be read back like a file input/s.test(r.text || '') && d.pure.includes('a.txt (2 B)'), `${r.text || r.error} / area: ${d.pure}`);

    r = await run({ target: 'Release to upload (does nothing)', content: 'hi', filename: 'b.txt' });
    d = await D();
    ok('an area that takes no drag: an error that names the browser picker case, and no drop sent', /did not take a dragged file \(its dragover was not cancelled\), so nothing was dropped\..*browser's own file picker/.test(r.error || '') && d.dead === 0, r.text || r.error);

    r = await run({ target: 'Drag a resume here, or click to choose', content: 'cv', filename: 'cv.txt' });
    d = await D();
    ok('an area with a hidden file input inside: the input is used', /^Attached "cv\.txt"/.test(r.text || '') && d.rdz.includes('cv.txt (2 B)'), `${r.text || r.error} / area: ${d.rdz}`);

    // A file on disk, by path. (chrome.downloads hangs in a headless browser.) The
    // path is approved by a stand-in for the user, and every approval asked is logged.
    const asked = [];
    t.agent.approve = async (q) => { asked.push(q.action); return true; };
    const size = await (await fetch(`${base}/test/fixtures/drop-checks.js`)).text().then((x) => new Blob([x]).size);
    r = await run({ target: 'Drop files here to attach', path: `${root}/test/fixtures/drop-checks.js` });
    d = await D();
    ok('a file on disk dropped through DevTools, after the user approved the path', /^Dropped "drop-checks\.js" on .*sent as a real drag through DevTools.*handled the drop/s.test(r.text || '') && d.pure.includes(`drop-checks.js (${size} B)`) && asked.some((x) => /^Upload the file .*drop-checks\.js/.test(x)), `${r.text || r.error} / area: ${d.pure} / asked: ${asked}`);
    r = await run({ target: 'Release to upload (does nothing)', path: `${root}/test/fixtures/drop-checks.js` });
    d = await D();
    ok('a file on disk on an area that takes no drag: refused, no drop', /did not take a dragged file/.test(r.error || '') && d.dead === 0, r.text || r.error);
    t.agent.approve = async () => false;
    const n = (await D()).pure.length;
    r = await run({ target: 'Drop files here to attach', path: `${root}/test/fixtures/drop-checks.js` });
    ok('a disk path the user turns down drops nothing', /denied uploading/.test(r.error || '') && (await D()).pure.length === n, r.text || r.error);
    return out;
  };
  const res = await panel.evaluate(`return (${inPanel})(${JSON.stringify({ base: baseUrl, root: ROOT })});`, { timeout: 400000 });
  const bad = res.filter((r) => !r.pass);
  console.log(`\n${res.length - bad.length} of ${res.length} passed · load ${os.loadavg()[0].toFixed(1)}`);
  if (bad.length) failed = true;
} catch (e) {
  failed = true;
  console.error(`FAIL: ${e.message || e}`);
} finally {
  for (const c of open) c.close();
  b.close(); server.close();
}
process.exit(failed ? 1 : 0);
