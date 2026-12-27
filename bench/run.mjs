#!/usr/bin/env node
// Live benchmark: gives TuffAgent real tasks in the user's own browser, with its own model, then
// checks what came of them without asking the agent. Costs model credits. See bench/README.md.
//
//   node bench/run.mjs --list
//   node bench/run.mjs web                       a suite: web, docs, sheets, slides, or all
//   node bench/run.mjs gdocs-32 wiring --runs 3  tasks by name
//     --reload      load the extension from its folder first (after changing it)
//     --at-once N   runs at the same time, up to 3 (default 3)
//     --as NAME     use the pairing of an agent that is allowed already (it can't --reload)
//     --attended    also the tasks that ask the user something, to be answered in the browser
//     --label TEXT  a word on what is being tried, kept with the results
//   node bench/run.mjs --compare A B             two results folders, side by side
//   node bench/run.mjs --recheck DIR             check a results folder again, without running
import fs from 'node:fs';
import path from 'node:path';
import { browser, call, file, reload, sleep, LOCAL } from './companion.mjs';
import { serve } from './server.mjs';
import web from './tasks/web.mjs';
import google from './tasks/google.mjs';

const TASKS = [...google, ...web];
const RESULTS = path.join(LOCAL, 'results');
// Nobody is there to answer, as in a benchmark.
const NOBODY = 'Nobody is available to answer. Decide yourself, going by the task as it is written, and finish it.';
// How long an approval waits for the user before the run is given up.
const APPROVAL_MS = 120000;

const words = [], opts = {};
const TAKES = new Set(['runs', 'at-once', 'label', 'recheck', 'as']);
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith('--')) { words.push(a); continue; }
  const k = a.slice(2);
  opts[k] = TAKES.has(k) ? process.argv[++i] : true;
}

const live = (r) => ['starting', 'running', 'paused', 'approval', 'question', 'help'].includes(r.status);
const usd = (n) => `$${(n || 0).toFixed(4)}`;
const clock = (s) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
const median = (l) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
const secondsOf = (r) => r.run.seconds || r.wall;

// The points of a run: each check is worth `points` (1), and may have earned part of them (`got`).
function score(checks) {
  const counted = checks.filter((c) => !c.skip);
  return {
    max: counted.reduce((n, c) => n + (c.points ?? 1), 0),
    got: counted.reduce((n, c) => n + (c.got ?? (c.ok ? c.points ?? 1 : 0)), 0),
    failed: counted.filter((c) => !c.ok),
  };
}

async function judge(task, seen) {
  try { return await task.checks({ ...seen, state: seen.state || {}, answer: seen.run.answer || '' }); }
  catch (e) { return [{ name: 'the result could be checked', ok: false, points: task.points || 1, note: String(e?.message || e) }]; }
}

async function runOne(task, n, dir) {
  const page = task.page ? await serve(task.page, task.read) : null;
  const asked = [], t0 = Date.now();
  let run = { status: 'failed' }, waiting = 0;
  try {
    const url = page?.url || task.url;
    run = await call('run', { prompt: task.prompt, ...(url ? { url } : {}), max_cost: task.cost, max_minutes: task.minutes });
    // A little over its own limit: the browser ends it first.
    const until = Date.now() + (task.minutes + 3) * 60000;
    let answered = '';
    while (live(run)) {
      if (Date.now() > until) { run = await call('stop', { id: run.id }); break; }
      run = await call('wait', { id: run.id, seconds: 20 }, { ms: 40000 });
      const { ask } = run;
      if (run.status === 'approval') {
        // The user's to give, in the browser.
        if (!waiting) { waiting = Date.now(); asked.push({ kind: 'approval', text: ask?.text }); console.log(`  ${task.id}: waits for the user to approve “${ask?.text}”`); }
        if (Date.now() - waiting > APPROVAL_MS) { run = await call('stop', { id: run.id }); break; }
        await sleep(2000);
        continue;
      }
      waiting = 0;
      if ((run.status === 'question' || run.status === 'help') && ask && ask.key !== answered) {
        answered = ask.key;
        asked.push({ kind: run.status, text: ask.text || ask.questions?.map((q) => q.question).join(' / ') });
        await call('answer', { id: run.id, answers: run.status === 'question' ? ask.questions.map(() => NOBODY) : [NOBODY] }).catch((e) => asked.push({ kind: 'unanswered', text: e.message }));
      }
    }
  } catch (e) {
    // Never started: nothing to score.
    if (!run.id) { page?.close(); throw e; }
    run = { ...run, status: 'failed', error: e.message };
  }
  // Its last word is sent as its tab closes.
  await sleep(300);
  let log = null;
  if (run.files?.some((f) => f.name === 'run-log.json')) try { log = JSON.parse(await file(run.id, 'run-log.json')); } catch {}
  const seen = { task: task.id, n, run, asked, state: page?.seen.state || null, wall: (Date.now() - t0) / 1000, log };
  page?.close();
  const checks = await judge(task, seen);
  const out = { ...seen, checks, ...score(checks) };
  fs.writeFileSync(path.join(dir, `${task.id}-${n}.json`), JSON.stringify(out, null, 1));
  report(out);
  return out;
}

function report(r) {
  console.log(`${r.got === r.max ? '✓' : '✗'} ${r.task} #${r.n}: ${r.got}/${r.max}, ${r.run.status}, ${clock(secondsOf(r))}, ${r.run.steps || 0} steps, ${usd(r.run.cost)}${r.run.error ? `, ${r.run.error}` : ''}`);
  for (const c of r.failed) console.log(`    ✗ ${c.name}${c.note ? `  (${String(c.note).slice(0, 220)})` : ''}`);
  for (const c of r.checks.filter((x) => x.skip)) console.log(`    – ${c.name}: not checked, ${c.note}`);
  for (const a of r.asked) console.log(`    ? ${a.kind}: ${String(a.text).slice(0, 160)}`);
}

function load(name) {
  const dir = fs.existsSync(name) ? name : path.join(RESULTS, name);
  return fs.readdirSync(dir).filter((f) => /-\d+\.json$/.test(f)).map((f) => ({ ...JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), file: path.join(dir, f) }));
}
const byTask = (all) => Map.groupBy(all, (r) => r.task);
const sum = (all, f) => all.reduce((n, r) => n + (f(r) || 0), 0);
function line(all) {
  const got = sum(all, (r) => r.got), max = sum(all, (r) => r.max);
  const seconds = sum([...byTask(all).values()], (l) => median(l.map(secondsOf)));
  return `${got}/${max} points (${((100 * got) / (max || 1)).toFixed(1)}%), ${all.filter((r) => r.got === r.max).length}/${all.length} runs perfect, ${clock(seconds)} (medians added up), ${usd(sum(all, (r) => r.run.cost))}`;
}

function compare(names) {
  const sets = names.map(load), tables = sets.map(byTask);
  const cell = (l) => (l ? `${sum(l, (r) => r.got)}/${sum(l, (r) => r.max)}  ${clock(median(l.map(secondsOf)))}  ${usd(sum(l, (r) => r.run.cost) / l.length)}` : '–');
  for (const id of new Set(tables.flatMap((t) => [...t.keys()]))) console.log(`${id.padEnd(20)} ${tables.map((t) => cell(t.get(id)).padEnd(26)).join('')}`);
  console.log('');
  names.forEach((n, i) => console.log(`${n}: ${line(sets[i])}`));
}

async function recheck(name) {
  for (const { file: at, ...r } of load(name)) {
    const checks = await judge(TASKS.find((t) => t.id === r.task), r);
    const out = { ...r, checks, ...score(checks) };
    fs.writeFileSync(at, JSON.stringify(out, null, 1));
    report(out);
  }
}

async function runAll() {
  const chosen = TASKS.filter((t) => words.some((w) => w === t.id || ((w === 'all' || w === t.suite) && (!t.attended || opts.attended))));
  const unknown = words.filter((w) => w !== 'all' && !TASKS.some((t) => t.suite === w || t.id === w));
  if (unknown.length || !chosen.length) {
    console.error(unknown.length ? `No such task or suite: ${unknown.join(', ')}. See --list.` : 'Say what to run. See --list.');
    process.exitCode = 2;
    return;
  }
  const b = opts.reload ? await reload() : await browser();
  const label = opts.label ? `-${String(opts.label).replace(/[^\w-]+/g, '-')}` : '';
  const dir = path.join(RESULTS, `${new Date().toLocaleString('sv').replace(/[: ]/g, '-')}${label}`);
  fs.mkdirSync(dir, { recursive: true });
  const queue = Array.from({ length: Math.max(1, +opts.runs || 1) }, (_, i) => chosen.map((t) => [t, i + 1])).flat();
  const all = [];
  let alone = false;
  console.log(`TuffAgent ${b.version} in ${b.browser}: ${queue.length} run${queue.length === 1 ? '' : 's'}`);
  await Promise.all(Array.from({ length: Math.min(3, Math.max(1, +opts['at-once'] || 3)) }, async () => {
    while (queue.length) {
      // Google's tasks paste, and work in the user's account: one of them at a time.
      const at = queue.findIndex(([t]) => !(t.alone && alone));
      if (at < 0) { await sleep(1000); continue; }
      const [[t, n]] = queue.splice(at, 1);
      if (t.alone) alone = true;
      try { all.push(await runOne(t, n, dir)); } finally { if (t.alone) alone = false; }
    }
  }));
  console.log(`\n${line(all)}\n${dir}`);
}

if (opts.list) for (const t of TASKS) console.log(`${t.suite.padEnd(7)} ${t.id.padEnd(20)} ${t.title}${t.attended ? ' (asks you)' : ''}`);
else if (opts.compare) compare(words);
else if (opts.recheck) await recheck(opts.recheck);
else await runAll();
