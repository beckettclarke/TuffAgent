# E2E Scenario Baselines

Recorded outputs from [`scripts/bench/model-eval.mjs`](../../scripts/bench/model-eval.mjs) live here as `<scenario-id>-v<version>-<timestamp>.json`.

## Format

Each baseline JSON stores:
- `version`: TuffAgent `manifest.json` version that ran the scenario.
- `model`, `effort`: model ID and reasoning setting used.
- `scenario`: scenario ID from [`e2e/scenarios.js`](../scenarios.js).
- `runs`: array of individual run outcomes (`outcome`: `pass | partial | fail`, `score`, `maxScore`, `reasons`, `wallMs`, `rounds`, `toolCalls`, `failedCalls`, `tokens`, `finalText`).
- `summary`: aggregated pass rate and median metrics across runs.

## Commands

```bash
# List available scenarios
node scripts/bench/model-eval.mjs --list

# Score a live Chrome run or exported state JSON
node scripts/bench/model-eval.mjs --scenario table-inventory --state-json path/to/state.json --export path/to/chat-export.json

# Compare two recorded baselines
node scripts/bench/model-eval.mjs --compare e2e/baselines/old.json e2e/baselines/new.json
```
