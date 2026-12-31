# Development

There's no build step: the source is what the browser loads. After a change, click the reload icon on the TuffAgent card in `chrome://extensions` (or **Reload** in `about:debugging` in Firefox) and reopen the panel.

To run it in a fresh Firefox profile, or check it against Firefox's add-on rules:

```bash
npx web-ext run
```

```bash
npx web-ext lint --ignore-files 'test/**' '.github/**'
```

## Packaging

```bash
node scripts/release/pack.mjs
```

Writes `dist/tuffagent-<version>-chrome.zip`, `-edge.zip` and `-firefox.zip`, each with a manifest trimmed for its browser. [`STORE.md`](../STORE.md) has the listing copy, permission justifications, privacy answers and the review risks to expect.

## README images

```bash
node branding/src/render.mjs readme
```

Renders the artwork in `.github/assets`, in dark and light, from the layouts in `branding/src/compose.html` and the real panel images the website uses. It needs Playwright and network access for the Satoshi font. See [`branding/README.md`](../branding/README.md).

## Tests

```bash
node test/unit.mjs
```

That runs the unit tests for the streaming client (including resolved model identity), tool-argument repair, reasoning classification and escalation (plus the classifier's own suite in `test/unit/reasoning.test.mjs`), run metrics, view identity/crop origins, click and drag bursts, bounded repeat validation, initial messages, exact-only image deduplication, page dialogs, rich-editor typing, pinned rules, context files, the slash palette, batches, leaked tool-call markup, fixed-wait reasons, memory, stall signals, snapshot deltas, approvals, Docs tables, and a size budget for the system prompt.

To see where a run's prompt tokens go (snapshots, screenshots, tool definitions, reasoning…) and how many snapshot lines repeat between views, export a chat from History and run:

```bash
node scripts/analyze/analyze-log.mjs ~/Downloads/tuffagent-*.json
```

`node scripts/analyze/analyze-latency.mjs <export.json>` shows where the time went instead: waiting for the first token, the model writing, tools, and what a slow provider cost.

To time the engine itself, with no model in the way, replay a scripted run. The real panel drives a real tab, a mock model answers at once, and the page scores the result:

```bash
node scripts/bench/bench-replay.mjs --scenario office-flow                    # a local multi-step form
node scripts/bench/bench-replay.mjs --scenario office-flow --compare ../old   # turn about with an older build
node scripts/bench/bench-replay.mjs --scenario slow-host                      # the mock plays a slow provider host
node scripts/checks/run-browser-checks.mjs                                    # fixture suites, headless
node scripts/checks/check-two-panels.mjs                                      # two panels sharing storage and a tab
node scripts/checks/check-background-cdp.mjs                                  # trusted input on a locked background tab
```

Both need a Chromium that still takes `--load-extension` (Chrome for Testing, Chromium or Edge; set `CHROME_BIN` if it isn't found). A replay measures tool time, waits and round count. It says nothing about a model's speed or accuracy: that still takes a live run.

The page runtime and the Canva pack have browser fixtures. Serve the folder:

```bash
python3 -m http.server
```

| Fixture | Run in the console | Covers |
| --- | --- | --- |
| `/test/fixtures/fixture.html` | `await runChecks()` | Existing DOM/typing/drag checks plus major-update context, strict text queries, full-list reorder, SVG connector evidence, structured canvas/SVG inspection, prevalidated click/drag bursts, bounded DOM repeat, paint settling and wheel fallback. Synthetic fixture input complements, but does not replace, an unpacked-extension trusted-input check. |
| `/test/fixtures/canva.html` | `await runCanvaChecks()` | A stand-in for Canva's editor, built from the control names and DOM seen in a real run. Exercises read, select, set, arrange, background, rename and add. It tests the pack's logic, not Canva itself. |

## Project layout

| Path | Role |
| --- | --- |
| [`manifest.json`](../manifest.json) | MV3 manifest: permissions, side panel (Chrome) and sidebar (Firefox), shortcut |
| [`src/background/`](../src/background) | Background service worker (`background.js`) and optional companion bridge (`companionbg.js`) |
| [`src/content/`](../src/content) | Page runtime in the isolated world (`content.js`), shared key parsing (`keys.js`), and obstacle/banner handling (`obstacles.js`) |
| [`src/panel/`](../src/panel) | Side panel UI (`sidepanel.html`, `sidepanel.css`, `sidepanel.js`), mic/pairing pages, icons, markdown, slash palette, onboarding, and Firefox shims (`compat.js`) |
| [`src/llm/`](../src/llm) | Streaming client (`llm.js`), provider registry (`backends.js`), Claude Messages translation (`anthropic.js`), expert consult (`consult.js`), Auto reasoning (`reasoning.js`), and host routing (`routing.js`) |
| [`src/agent/`](../src/agent) | System prompt (`prompt.js`), safety policy, loop guard, plans, batches, expectations, stall signals, rules, memory, context files, schedules, MCP, companion client, and saved logins |
| [`src/tools/`](../src/tools) | Browser tools (`tools.js`), visual/view/burst helpers (`visual.js`), cross-origin frames (`frames.js`), table collector, background reader, and YouTube extraction |
| [`src/formats/`](../src/formats) | Zero-dependency parsers and generators for PDF (`pdftext.js`, `pdftab.js`, `fax.js`, `jbig2.js`), Office/e-books (`office.js`, `xlsx.js`), rich-editor HTML (`docmd.js`), and output files |
| [`src/storage/`](../src/storage) | Chat store, history/import, settings sync, list sync, backups, and multi-panel coordination |
| [`sites/`](../sites) | Site packs (Google Docs, Google Sheets, Google Slides, GitHub, Gmail, Notion, Canva) |
| [`companion/`](../companion) | Optional Go companion for macOS, Windows and Linux (1Password, Bitwarden, Raycast, and MCP for other local agents) |
| [`test/`](../test) | Unit test runner (`test/unit.mjs`), unit tests (`test/unit/`), browser fixtures (`test/fixtures/`), and test helpers (`test/helpers/`) |
| [`scripts/`](../scripts) | Release packaging (`release/`), headless browser & companion checks (`checks/`), benchmarks (`bench/`), log analyzers (`analyze/`), and the older README panel screenshots (`readme-shots/`) |
| [`e2e/`](../e2e) · [`bench/`](../bench) | Scripted replay scenarios and live benchmark tasks/verifiers |
| [`docs/`](.) | Architecture status and subsystem invariants |
| [`PRIVACY.md`](../PRIVACY.md) · [`STORE.md`](../STORE.md) | Privacy policy and store submission kit |
