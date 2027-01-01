# TuffAgent Status

- **Current version:** `version_name` in [`manifest.json`](../manifest.json); what each build changed is in [`BUILDS.md`](../BUILDS.md).
- **Architecture:** Self-contained MV3 extension (Chrome trusted CDP + Firefox CDP-free fallbacks, zero build step, zero npm dependencies). Extension source lives in [`src/`](../src) and site packs in [`sites/`](../sites).
- **Standing core tool budget:** held under `29,000` characters of schema by [`test/unit/tool-size.test.mjs`](../test/unit/tool-size.test.mjs) (with vision enabled, no site packs active, no MCP servers added). `surface_inspect` exists but is off (`DISABLED_TOOLS` in [`src/tools/tools.js`](../src/tools/tools.js)). The companion adds none, except `sign_in` while its 1Password or Bitwarden switch is on, and `fill_saved` while 1Password is or an agent's app may approve payments. `ask_secret` (about 700) is added whenever there is someone to ask, so in all but scheduled tasks. Tools from MCP servers the user adds join the run as `mcp_<server>__<tool>`.
- **System prompt budget:** `18,800` characters for the heaviest setup (vision + expert + largest site pack + context files + ask-first; enforced by [`test/unit.mjs`](../test/unit.mjs)).
- **Site packs:** Google Docs, Google Sheets, Google Slides, GitHub, Gmail, Notion and Canva (`sites/`). In Firefox, those for Google Docs, Sheets, Slides and Canva only read (`packsFor`).
- **Plans:** backend `tuffagent` (`PLAN` in [`src/llm/backends.js`](../src/llm/backends.js)), account in [`src/panel/account.js`](../src/panel/account.js), screens in [`src/panel/planscreen.js`](../src/panel/planscreen.js). The server sends the plan's models with the account (`setPlanModels`); `fast` and `smart` are always among them and are built in for when it hasn't. The session token lives under its own `account` storage key, never in settings, sync, backups or exports. Usage is only ever shown in credits, to one decimal or finer. A plan and a personal key never stand in for each other. `scripts/checks/check-plan.mjs` runs the whole flow against a stand-in server.
- **Scheduled tasks:** [`src/agent/schedules.js`](../src/agent/schedules.js) and one alarm in [`src/background/background.js`](../src/background/background.js); a task runs in a background tab at `src/panel/sidepanel.html?task=<id>`.

## Subsystem Invariants

- [`docs/invariants/targeting-and-views.md`](invariants/targeting-and-views.md) — `ViewRegistry`, stale-view refusal, full-page caps, multi-region geometry revalidation, bounded deltas, debugger viewport settle.
- [`docs/invariants/frames.md`](invariants/frames.md) — cross-origin iframe probing, prefixed frame refs, focus/click/type routing, and synthetic Firefox fallbacks.
- [`docs/invariants/site-packs.md`](invariants/site-packs.md) — run-scoped pack activation, Docs readback/multi-edit/page-setup/table depth, Docs `expect`, alphabetical key-order discipline.
- [`docs/invariants/agent-loop.md`](invariants/agent-loop.md) — `guard.js` loop guard & Docs failure circuit, streaming tool starts, `plan.js` revisions & nudge budgets, `request_help`, turn recovery, slow-host routing (`routing.js`), next-step waits, final-check confirmation, expert time budget.
- [`docs/invariants/companion.md`](invariants/companion.md) — the optional companion: off means off, pairing, whose approval counts, what other agents may see, logins from 1Password and Bitwarden, and Raycast.
- [`docs/invariants/secrets.md`](invariants/secrets.md) — keys and passwords the model never sees: placeholders, where they turn into values, pictures, and the `ask_secret` card.
- [`docs/invariants/context-trimming.md`](invariants/context-trimming.md) — byte-stable system prompt, `trimCutoffs`, exact-only image deduplication, upward-only Auto reasoning escalation.

## Verification Gate

- `node test/unit.mjs` — unit + contract + reasoning classifier tests (`test/unit/*.test.mjs`).
- `node scripts/checks/run-browser-checks.mjs [--chrome /path/to/chrome]` — headless Chrome fixture gate (`test/fixtures/*.html`).
- `node scripts/checks/run-firefox-checks.mjs [--firefox /path/to/firefox]` — headless Firefox fixture gate.
- `node scripts/checks/check-companion.mjs` — the optional companion end to end: the real `tuffagent` program, MCP, pairing, signing in, local MCP servers and Raycast's commands against headless Chrome with a stand-in model, 1Password and Bitwarden, in nine parallel parts (macOS, Windows and Linux; needs Go and a C compiler; about 40 s; `--part logins` runs one). The Tests workflow runs it on all three.
- `node scripts/checks/check-companion-install.mjs` — the command on the Companion page, pasted into this system's own shells with the downloads served locally (needs Go; a few seconds; `--published` takes the real ones). Same workflow; the Companion and Release workflows run it on the real ones.
- `go test -C companion .` — the companion's own unit tests.
- `node scripts/bench/model-eval.mjs --list` — independent scenario evaluation harness.
- `node scripts/checks/check-two-panels.mjs` — two panels sharing storage, the chats index lock and debugger claims, and that a run in one panel never offers Resume in the other (live, headless).
- `node scripts/checks/check-takeover.mjs [--shots /dir]` — the pill's Stop and Take over buttons: the agent's own clicks, drags and reads never touch them, a real press pauses and Continue resumes with stale refs refused, across navigation, a second panel and with the overlay off (headless, stand-in model).
- `node scripts/checks/check-secrets.mjs [--part move|ask|full] [--shots /dir]` — a key moved from one site to another and secrets given by the user, with the model, its pictures and the saved chat searched for the values (headless, stand-in model; about 15 s).
- `node scripts/checks/check-background-cdp.mjs [--headed] [--harness-flags]` — trusted input on a locked background tab stays bounded (live, headless). Runs with hidden tabs throttled as in a user's browser, and fails unless the tab really is hidden.
- `node scripts/checks/check-hidden-tab.mjs [--rounds 3] [--max-ms 5000] [--long [75]] [--trusted]` — `read_page`, `get_text`, `click` and `wait` timed on a hidden tab against the active one, throttled as in a user's browser; `--long` adds a tab hidden long enough for Chrome's once-a-minute timer limit. Fails only when a hidden median passes `--max-ms`.
- The timing benches (`scripts/bench/bench-replay.mjs`, `scripts/bench/bench-page.mjs`, `scripts/checks/run-browser-checks.mjs`) keep hidden-tab throttling off by default so results stay comparable; `--real-throttling` turns it on.
- `node scripts/bench/bench-replay.mjs --scenario office-flow [--compare /path/to/older/build]` — engine replay: the real panel drives a real tab against a scripted mock model, and the page scores the result (`office-flow` is local; `gauntlet-medium` replays one seed of the Gauntlet). Measures the engine's own time and round count, not a model.
- `node bench/run.mjs --list` — live benchmark suite against real Chrome + model credits (see [`bench/README.md`](../bench/README.md)).
