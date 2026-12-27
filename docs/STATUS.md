# TuffAgent Status

- **Current version:** `version_name` in [`manifest.json`](../manifest.json); what each build changed is in [`BUILDS.md`](../BUILDS.md).
- **Architecture:** Self-contained MV3 extension (Chrome trusted CDP + Firefox CDP-free fallbacks, zero build step, zero npm dependencies).
- **Standing core tool count:** `37`, 28,965 characters of schema at 1.39.0i (with vision enabled, no site packs active, no MCP servers added; held under 29,000 by [`test/tool-size.test.mjs`](../test/tool-size.test.mjs)). `surface_inspect` exists but is off (`DISABLED_TOOLS` in `tools.js`). The companion adds none, except `sign_in` while its 1Password or Bitwarden switch is on. Tools from MCP servers the user adds join the run as `mcp_<server>__<tool>`.
- **System prompt budget:** `18,800` characters for the heaviest setup (vision + expert + largest site pack + context files + ask-first; enforced by [`test/unit.mjs`](../test/unit.mjs)).

- **Site packs:** Google Docs, Google Sheets, Google Slides, GitHub, Gmail, Notion and Canva (`sites/`). In Firefox, those for Google Docs, Sheets, Slides and Canva only read (`packsFor`).
- **Scheduled tasks:** `schedules.js` and one alarm in `background.js`; a task runs in a background tab at `sidepanel.html?task=<id>`.

## Subsystem Invariants

- [`docs/invariants/targeting-and-views.md`](invariants/targeting-and-views.md) — `ViewRegistry`, stale-view refusal, full-page caps, multi-region geometry revalidation, bounded deltas, debugger viewport settle.
- [`docs/invariants/site-packs.md`](invariants/site-packs.md) — run-scoped pack activation, Docs readback/multi-edit/page-setup/table depth, Docs `expect`, alphabetical key-order discipline.
- [`docs/invariants/agent-loop.md`](invariants/agent-loop.md) — `guard.js` loop guard & Docs failure circuit, streaming tool starts, `plan.js` revisions & nudge budgets, `request_help`, turn recovery, slow-host routing (`routing.js`), next-step waits, final-check confirmation, expert time budget.
- [`docs/invariants/companion.md`](invariants/companion.md) — the optional companion: off means off, pairing, whose approval counts, what other agents may see, logins from 1Password and Bitwarden, and Raycast.
- [`docs/invariants/context-trimming.md`](invariants/context-trimming.md) — byte-stable system prompt, `trimCutoffs`, exact-only image deduplication, upward-only Auto reasoning escalation.

## `TUFF>CRAZY.md` Port Status

| Area | Status | Notes |
|---|---|---|
| 2.1 File upload (`upload`) | Shipped (1.20.0) | CDP `DOM.setFileInputFiles`, hidden/shadow/iframe inputs, `download_id`, synthetic Firefox fallback |
| 2.2 Clipboard & image paste (`clipboard`, `paste`) | Shipped (1.20.0) | Isolated virtual clipboard, text/canvas/img PNG copy, image paste |
| 2.3 Download on request (`download`) | Shipped (1.20.0) | Direct URL or control click, completion polling, size verification |
| 2.4 HTML data tables (`table`) | Shipped (1.20.0) | Parallel read; batch cell-addressed write with readback |
| 2.5 Full-page & multi-region screenshots | Shipped (1.20.0) | `scope:"full_page"`, `regions` (1–6), `to_clipboard`, `delay_ms` |
| 2.6 Postconditions (`expect`) | Shipped (1.20.0–1.21.0) | `text_landed`, `dialog`, `pixel_changed`, Docs `export_contains` & `toolbar_style` |
| 2.7 Plan with revisions + live Plan bar | Shipped (1.20.0–1.21.0) | `expected_revision`, `blocked` + `reason`, `user_input_needed`, `PLAN_LIMITS`, dockbar UI |
| 2.8 Smaller gaps (`request_help`, `wait`, `tab_switch`, pagination) | Shipped (1.20.0) | `recently_closed` omitted to avoid adding `sessions` manifest permission; range select covered by drag/shift/triple-click |
| 3.1 Google Docs depth | Shipped (1.20.0–1.21.0) | `gdocs_page_setup`, multi-edit write/format, table count/merge/unmerge/format/bg, read `text`/`html`/pagination, Docs `expect` |
| 3.2 Hard loop guard & Docs circuit | Shipped (1.20.0) | `guard.js`: 4th identical mutation with no new effect `LOOP_DETECTED` (30 for ones that keep changing the page), 30 obs, 10 nav keys, 3-failure `DOCS_FAILURE_CIRCUIT` |
| 3.3 Menu suffix cleanup & viewport settle | Shipped (1.20.0) | Shortcut/badge stripping, `data-tooltip`, bounded `viewport()` settle on first attach |
| 3.4 Bounded deltas, stats, UI polish, memory suggestions, routing | Shipped (1.20.0–1.21.0) | Popup-first 20-line delta cap, `longestMs`, Compact/Verbose toggle, opt-in `:nitro`/`:floor`, opt-in post-run memory suggestions |
| 4.1–4.3 E2E runner, scenario eval, analyzers, invariants, turn recovery | Shipped (1.20.0–1.21.0) | `run-browser-checks.mjs`, `model-eval.mjs`, `e2e/scenarios.js`, `analyze-latency.mjs`, `analyze-failures.mjs` |
| 5 Companion-only features | Out of scope | The optional companion ([`docs/invariants/companion.md`](invariants/companion.md)) lets other agents in and logins from 1Password and Bitwarden; it takes over none of the extension's work |

## Verification Gate

- `node test/unit.mjs` — unit + contract + reasoning classifier tests.
- `node scripts/run-browser-checks.mjs [--chrome /path/to/chrome]` — headless Chrome fixture gate (`/test/fixture.html` + `/test/canva.html`).
- `node scripts/check-companion.mjs` — the optional companion end to end: the real `tuffagent` program, MCP, pairing, signing in, local MCP servers and Raycast's commands against headless Chrome with a stand-in model, 1Password and Bitwarden, in seven parallel parts (macOS, Windows and Linux; needs Go and a C compiler; about 40 s; `--part logins` runs one). The Tests workflow runs it on all three.
- `node scripts/check-companion-install.mjs` — the command on the Companion page, pasted into this system's own shells with the downloads served locally (needs Go; a few seconds; `--published` takes the real ones). Same workflow.
- `go test -C companion .` — the companion's own unit tests.
- `node scripts/model-eval.mjs --list` — independent scenario evaluation harness.
- `node scripts/check-two-panels.mjs` — two panels sharing storage, the chats index lock and debugger claims, and that a run in one panel never offers Resume in the other (live, headless).
- `node scripts/check-takeover.mjs [--shots /dir]` — the pill's Stop and Take over buttons: the agent's own clicks, drags and reads never touch them, a real press pauses and Continue resumes with stale refs refused, across navigation, a second panel and with the overlay off (headless, stand-in model).
- `node scripts/check-background-cdp.mjs [--headed] [--harness-flags]` — trusted input on a locked background tab stays bounded (live, headless). Runs with hidden tabs throttled as in a user's browser, and fails unless the tab really is hidden.
- `node scripts/check-hidden-tab.mjs [--rounds 3] [--max-ms 5000] [--long [75]] [--trusted]` — `read_page`, `get_text`, `click` and `wait` timed on a hidden tab against the active one, throttled as in a user's browser; `--long` adds a tab hidden long enough for Chrome's once-a-minute timer limit. Fails only when a hidden median passes `--max-ms`.
- The timing benches (`bench-replay.mjs`, `bench-page.mjs`, `run-browser-checks.mjs`) keep hidden-tab throttling off by default so results stay comparable; `--real-throttling` turns it on.
- `node scripts/bench-replay.mjs --scenario office-flow [--compare /path/to/older/build]` — engine replay: the real panel drives a real tab against a scripted mock model, and the page scores the result (`office-flow` is local; `gauntlet-medium` replays one seed of the Gauntlet). Measures the engine's own time and round count, not a model.
- Live Medium benchmark (`115/115`, zero wrong submissions, zero skipped tasks) — run manually against Chrome + model credits.
