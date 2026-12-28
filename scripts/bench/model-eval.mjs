#!/usr/bin/env node
// Scenario evaluation harness for TuffAgent.
// Scores named scenarios from e2e/scenarios.js using independent page-state
// checkers (never trusting the agent's own report), aggregates pass/partial/fail
// and median latency/steps/tokens across N runs, saves recorded baselines to
// e2e/baselines/, and compares two baselines side-by-side.
//
// Usage:
//   node scripts/bench/model-eval.mjs --list
//   node scripts/bench/model-eval.mjs --scenario <id> --state-json <state.json> [--export <chat.json>] [--save-baseline]
//   node scripts/bench/model-eval.mjs --compare <baselineA.json> <baselineB.json>

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENARIOS, scenarioById } from '../../e2e/scenarios.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function median(values) {
  const nums = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return 0;
  const mid = nums.length >> 1;
  return nums.length % 2 ? nums[mid] : Math.round((nums[mid - 1] + nums[mid]) / 2);
}

export function extractExportMetrics(chatExport = null) {
  if (!chatExport) return { version: null, model: null, effort: null, wallMs: 0, rounds: 0, toolCalls: 0, failedCalls: 0, tokens: 0, finalText: '' };
  const log = Array.isArray(chatExport.log) ? chatExport.log : [];
  const runEv = log.findLast((e) => e.type === 'run') || {};
  const endEv = log.findLast((e) => e.type === 'end') || {};
  const llmEvs = log.filter((e) => e.type === 'llm');
  const toolEvs = log.filter((e) => e.type === 'tool');
  const msgs = Array.isArray(chatExport.messages) ? chatExport.messages : [];
  const lastAsst = msgs.findLast((m) => m.role === 'assistant' && typeof m.content === 'string' && m.content.trim());
  return {
    version: endEv.version || runEv.version || null,
    model: runEv.model || null,
    effort: endEv.effort || runEv.settings?.resolvedReasoning || null,
    wallMs: Math.round(endEv.ms || 0),
    rounds: llmEvs.length,
    toolCalls: toolEvs.length,
    failedCalls: toolEvs.filter((e) => e.ok === false).length,
    tokens: endEv.tokens || llmEvs.reduce((a, e) => a + (e.usage?.total_tokens || 0), 0),
    finalText: String(lastAsst?.content || '').slice(0, 800),
  };
}

export function evaluateScenarioRun(scenarioId, pageState, chatExport = null) {
  const sc = scenarioById(scenarioId);
  if (!sc) throw new Error(`Unknown scenario "${scenarioId}". Available: ${SCENARIOS.map((s) => s.id).join(', ')}`);
  const scored = sc.score(pageState);
  const metrics = extractExportMetrics(chatExport);
  return {
    scenario: sc.id,
    ...scored,
    ...metrics,
  };
}

export function aggregateRuns(runs = []) {
  const n = runs.length;
  const pass = runs.filter((r) => r.outcome === 'pass').length;
  const partial = runs.filter((r) => r.outcome === 'partial').length;
  const fail = runs.filter((r) => r.outcome === 'fail').length;
  return {
    totalRuns: n,
    pass,
    partial,
    fail,
    passRate: n ? +((pass / n) * 100).toFixed(1) : 0,
    medianWallMs: median(runs.map((r) => r.wallMs)),
    medianRounds: median(runs.map((r) => r.rounds)),
    medianToolCalls: median(runs.map((r) => r.toolCalls)),
    medianFailedCalls: median(runs.map((r) => r.failedCalls)),
    medianTokens: median(runs.map((r) => r.tokens)),
  };
}

export function compareBaselines(baseA, baseB) {
  const a = baseA.summary || aggregateRuns(baseA.runs || []);
  const b = baseB.summary || aggregateRuns(baseB.runs || []);
  const delta = (x, y) => (y - x);
  return {
    scenario: baseB.scenario || baseA.scenario,
    fromVersion: baseA.version || 'unknown',
    toVersion: baseB.version || 'unknown',
    passRateDelta: +(b.passRate - a.passRate).toFixed(1),
    wallMsDelta: delta(a.medianWallMs, b.medianWallMs),
    roundsDelta: delta(a.medianRounds, b.medianRounds),
    failedCallsDelta: delta(a.medianFailedCalls, b.medianFailedCalls),
    tokensDelta: delta(a.medianTokens, b.medianTokens),
    before: a,
    after: b,
  };
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--list') || !args.length) {
    console.log('Available TuffAgent E2E scenarios:');
    for (const s of SCENARIOS) console.log(`  ${s.id.padEnd(22)} ${s.title} (${s.fixture})`);
    return;
  }
  if (args.includes('--compare')) {
    const i = args.indexOf('--compare');
    const a = JSON.parse(fs.readFileSync(args[i + 1], 'utf8'));
    const b = JSON.parse(fs.readFileSync(args[i + 2], 'utf8'));
    const cmp = compareBaselines(a, b);
    console.log(`Scenario ${cmp.scenario}: v${cmp.fromVersion} → v${cmp.toVersion}`);
    console.log(`  Pass rate: ${cmp.before.passRate}% → ${cmp.after.passRate}% (${cmp.passRateDelta >= 0 ? '+' : ''}${cmp.passRateDelta}pp)`);
    console.log(`  Median wall time: ${cmp.before.medianWallMs}ms → ${cmp.after.medianWallMs}ms (${cmp.wallMsDelta >= 0 ? '+' : ''}${cmp.wallMsDelta}ms)`);
    console.log(`  Median rounds: ${cmp.before.medianRounds} → ${cmp.after.medianRounds}`);
    console.log(`  Median failed calls: ${cmp.before.medianFailedCalls} → ${cmp.after.medianFailedCalls}`);
    console.log(`  Median tokens: ${cmp.before.medianTokens} → ${cmp.after.medianTokens}`);
    return;
  }
  const argVal = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
  const scenarioId = argVal('--scenario');
  const statePath = argVal('--state-json');
  const exportPath = argVal('--export');
  if (!scenarioId || !statePath) {
    console.error('Usage: node scripts/bench/model-eval.mjs --scenario <id> --state-json <state.json> [--export <chat.json>] [--save-baseline]');
    process.exit(1);
  }
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const chatExport = exportPath ? JSON.parse(fs.readFileSync(exportPath, 'utf8')) : null;
  const run = evaluateScenarioRun(scenarioId, state, chatExport);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const record = {
    scenario: scenarioId,
    version: run.version || manifest.version_name || manifest.version,
    model: run.model,
    effort: run.effort,
    recordedAt: new Date().toISOString(),
    runs: [run],
    summary: aggregateRuns([run]),
  };
  console.log(JSON.stringify(record, null, 2));
  if (args.includes('--save-baseline')) {
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const outPath = path.join(ROOT, 'e2e', 'baselines', `${scenarioId}-v${record.version}-${ts}.json`);
    fs.writeFileSync(outPath, JSON.stringify(record, null, 2) + '\n');
    console.log(`Saved baseline to ${outPath}`);
  }
  if (run.outcome !== 'pass') process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
