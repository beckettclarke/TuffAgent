#!/usr/bin/env node
// Failure analyzer for exported TuffAgent chat JSON files.
// Summarizes failed tool calls by tool & error category, stall signals, retries,
// context overflows, slow resends, and stopped/unfinished runs.
//
// Usage:
//   node scripts/analyze/analyze-failures.mjs <export1.json> [export2.json ...]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function classifyError(resultText = '') {
  const s = String(resultText || '');
  if (/LOOP_DETECTED/.test(s)) return 'LOOP_DETECTED';
  if (/DOCS_FAILURE_CIRCUIT/.test(s)) return 'DOCS_FAILURE_CIRCUIT';
  if (/STALE_VIEW|NO_VIEW|AMBIGUOUS_VIEW/.test(s)) return 'STALE_OR_NO_VIEW';
  if (/OFF_SCREEN/.test(s)) return 'OFF_SCREEN';
  if (/PLAN_REVISION_CONFLICT|PLAN_OPEN_REMOVAL|PLAN_BLOCKED_REASON/.test(s)) return 'PLAN_CONFLICT';
  if (/Invalid JSON arguments/.test(s)) return 'INVALID_ARGS';
  if (/not on the page|not found|No visible|No matches/i.test(s)) return 'TARGET_NOT_FOUND';
  if (/did not respond|Timed out/i.test(s)) return 'TIMEOUT';
  if (/denied/i.test(s)) return 'USER_DENIED';
  return 'OTHER';
}

export function analyzeFailures(exportsList = []) {
  const versions = new Set();
  const byTool = new Map();
  const byCategory = new Map();
  const stalls = new Map();
  let runs = 0, stoppedRuns = 0, hitLimitRuns = 0, errorRuns = 0;
  let totalCalls = 0, failedCalls = 0, retries = 0, overflows = 0, slowResends = 0;

  for (const data of exportsList) {
    // An exported file holds its chats' logs ({ chats: [{ log }] }); a bare { log } is taken too.
    const log = [...(Array.isArray(data?.chats) ? data.chats.flatMap((c) => (Array.isArray(c?.log) ? c.log : [])) : []), ...(Array.isArray(data?.log) ? data.log : [])];
    for (const ev of log) {
      if (ev.type === 'run') {
        runs++;
        if (ev.version) versions.add(ev.version);
      } else if (ev.type === 'end') {
        if (ev.version) versions.add(ev.version);
        if (ev.stopped) stoppedRuns++;
        if (ev.hitLimit) hitLimitRuns++;
        if (ev.error) errorRuns++;
      } else if (ev.type === 'retry') {
        retries++;
        if (ev.overflow) overflows++;
        if (ev.slow) slowResends++;
      } else if (ev.type === 'stall') {
        const k = ev.kind || 'unknown';
        stalls.set(k, (stalls.get(k) || 0) + 1);
      } else if (ev.type === 'tool') {
        totalCalls++;
        if (ev.ok === false) {
          failedCalls++;
          const tool = ev.name || 'unknown';
          byTool.set(tool, (byTool.get(tool) || 0) + 1);
          const cat = classifyError(ev.result);
          byCategory.set(cat, (byCategory.get(cat) || 0) + 1);
        }
      }
    }
  }

  return {
    versions: [...versions],
    runs,
    stoppedRuns,
    hitLimitRuns,
    errorRuns,
    totalCalls,
    failedCalls,
    failRate: totalCalls ? +((failedCalls / totalCalls) * 100).toFixed(1) : 0,
    retries,
    overflows,
    slowResends,
    stalls: Object.fromEntries([...stalls.entries()].sort((a, b) => b[1] - a[1])),
    byTool: [...byTool.entries()].sort((a, b) => b[1] - a[1]),
    byCategory: [...byCategory.entries()].sort((a, b) => b[1] - a[1]),
  };
}

export function formatFailureReport(r) {
  const lines = [
    `Failure report — ${r.runs} run(s), versions: ${r.versions.join(', ') || 'unknown'}`,
    `Tool calls: ${r.failedCalls}/${r.totalCalls} failed (${r.failRate}%) | Retries: ${r.retries} (overflow: ${r.overflows}, slow-resend: ${r.slowResends})`,
    `Unfinished runs: stopped=${r.stoppedRuns}, hitLimit=${r.hitLimitRuns}, error=${r.errorRuns}`,
  ];
  if (r.byCategory.length) {
    lines.push('\nFailures by category:');
    for (const [k, n] of r.byCategory) lines.push(`  ${k.padEnd(24)} ${n}`);
  }
  if (r.byTool.length) {
    lines.push('\nFailures by tool:');
    for (const [k, n] of r.byTool) lines.push(`  ${k.padEnd(24)} ${n}`);
  }
  const stallEntries = Object.entries(r.stalls);
  if (stallEntries.length) {
    lines.push('\nStall signals:');
    for (const [k, n] of stallEntries) lines.push(`  ${k.padEnd(24)} ${n}`);
  }
  return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('Usage: node scripts/analyze/analyze-failures.mjs <export1.json> [export2.json ...]');
    process.exit(1);
  }
  const exportsList = files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
  console.log(formatFailureReport(analyzeFailures(exportsList)));
}
