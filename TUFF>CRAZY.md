# TUFF>CRAZY — What crazyAgent does better than TuffAgent, and what to bring over

- **Date:** 2026-12-08
- **Target repo (writable):** TuffAgent, branch `redesign`, `manifest.json` version **1.19.5**
- **Reference repo (READ-ONLY):** `/Users/beckett/Developer/crazyAgent`, local clone at **v2.6.0**. Versions **v2.7.0 → v2.7.3** (Nov 30 – Dec 8, 2026) were reviewed from the GitHub release notes of `conan-8/crazyAgent`; their code is not in the local clone. Never change, install, start or update it (`HANDOFF.md`).
- **Companion document:** [`CRAZYAGENT-PLAN.md`](CRAZYAGENT-PLAN.md) lists what TuffAgent already ported *from* crazyAgent (v2.3.0 → v2.7.0). As of 1.19.5 all 17 of its items are implemented: dialogs, rich-editor typing, debugger recovery, `/pin` rules, memory, steering, Auto effort, stall signals, snapshot deltas, coordinate aids, lifetime stats, ask-first and `gdocs_table`. This document covers what remains.
- **Status:** a plan and investigation, not shipped behavior. Nothing below has been benchmarked in TuffAgent. Each port is a separate change with its own version bump and `CHANGELOG.md` entry (`AGENTS.md`).
- **Shell note:** the file name contains `>`, so always quote it: `"TUFF>CRAZY.md"`.
- **Mirror:** crazyAgent's own reverse plan is `CRAZY>TUFF-PLAN.md` in its v2.7.3 release. Section 6 draws on it for what TuffAgent already leads on.

Paths below are relative to each repo's root unless they start with `/`. Line numbers are from crazyAgent v2.6.0 and TuffAgent 1.19.5.

---

## 1. Summary

- **Things TuffAgent cannot do at all:** upload a file, copy or read the clipboard (and paste an image), download a file on request, read or write an HTML data table by cell address, take a full-page or multi-region screenshot, declare a postcondition on an action (`expect`), keep a real plan with revisions.
- **Shared features where crazyAgent's version is stronger:** Google Docs editing depth (page setup, many edits per call, table formatting and merges), a hard loop guard that refuses the fourth identical mutating call, and role/name menu clicks.
- **The biggest overall lead is infrastructure:** 2,002 unit tests, 16 headless real-browser suites that load the unpacked extension, and a real-model scenario harness with independent checkers and recorded baselines. This is why crazyAgent can quote "live-confirmed 4/4" for a fix; TuffAgent's only benchmark is a manual Medium run.
- **Not portable under `HANDOFF.md`:** anything that needs the companion service — runs that continue when the panel closes, OS clipboard staging, reading the Downloads folder, the Android app, the auto-updater.

---

## 2. Capability gaps: things TuffAgent cannot do today

### 2.1 File upload
- **crazyAgent:** `browser_upload` (`packages/dsh-browser-extension/lib/index.js#L3413`, `extension/sidepanel/files.js`) attaches one file to a file input, including hidden inputs, inputs inside iframes and open shadow roots. It selects the input by visible label, accessible name or a one-based index returned on ambiguity, assigns through trusted CDP (`DOM.setFileInputFiles`), never opens the native picker, and verifies the input's `File` name and size by readback. If the page took the file and then emptied or replaced the input, the result says so instead of reporting a stale upload.
- **TuffAgent:** nothing. `setFileInputFiles` appears nowhere in the repo, so "attach my CV to this form" cannot be done.
- **Port, inside the extension:**
  - Chrome: resolve the input through the existing label/ref resolution in `content.js`, then `DOM.setFileInputFiles` through the persistent debugger in `tools.js` (the `cdp()` helper and `DOM.getDocument`/`querySelector` are already used there).
  - The file has to come from disk. `chrome.downloads.search` returns each download's full local `filename`, so "upload the file I just downloaded" needs only the `downloads` permission the `downloads` tool already uses. A `download` tool (2.3) makes the pair complete.
  - Firefox has no DevTools protocol: assign a `DataTransfer` from the page script. It is not trusted input, so say so in the result.
  - Keep crazyAgent's wording: attachment is verified, server upload is not.

### 2.2 Clipboard copy, read and image paste
- **crazyAgent:** `browser_clipboard` (`lib/index.js#L3104`) copies the selection or a labelled element's text, copies a page image, canvas or downloaded image as PNG, reads and writes text, and pastes text or images. Its virtual clipboard is the agent's own; the system clipboard is opt-in.
- **TuffAgent:** `paste` of text, markdown or HTML only (`tools.js#L842`, `clipboardPaste`).
- **Port, inside the extension:**
  - Copy text: read `window.getSelection()` from the content script and write it from the panel with `navigator.clipboard.writeText`. The `clipboardWrite` permission is already requested for the Firefox paste path (`tools.js#L859`).
  - Copy an image: `canvas.toDataURL` for canvases; `screenshot` with `save_as` already produces a clean PNG (`outputs.js`), so a copied page image can reuse that capture.
  - Paste an image: `clipboardPaste` already builds `ClipboardItem`s from text and HTML. Add an `image/png` entry and dispatch the paste the same way.

### 2.3 Download on request
- **crazyAgent:** `browser_download` (`lib/index.js#L3362`) downloads an http(s) URL, a labelled direct link or a labelled Download control, optionally under a relative file name, waits for completion within a budget, and verifies the saved file's size. Zero or multiple downloads fail closed instead of guessing.
- **TuffAgent:** the `downloads` tool lists recent files (`tools.js#L1835`). A download that starts during an action is reported with that action's result, but the model cannot ask for one.
- **Port, inside the extension:** `chrome.downloads.download({ url, filename })`, then poll `chrome.downloads.search({ id })` until it completes. For a labelled control, click it and match the new item through the existing `chrome.downloads.onCreated` listener.

### 2.4 HTML data tables by cell address
- **crazyAgent:** `browser_table` (`lib/index.js#L2827`). `action:"read"` returns table indexes, headers, row labels, values and read-only state. `action:"write"` takes 1–100 edits `{row, column, value}`, where row and column are one-based indexes or exact header/row-label names, resolves the real cell controls, leaves untouched cells alone, verifies every edit by readback and stops at the first failure.
- **TuffAgent:** nothing. A grid of inputs can only be filled with a `batch` of `type` calls aimed at refs, one ref per cell.
- **Port, inside the extension:** a content-script helper in `content.js` that enumerates `table`, `[role=table]` and `[role=grid]` with their headers and row labels, and a writer that focuses each cell's control and reuses the `type` logic (value read-back included). Read-only: runs in `PARALLEL`.

### 2.5 Full-page and multi-region screenshots
- **crazyAgent:** `browser_screenshot` has `scope:"viewport" | "full_page" | "region"` (`extension/sidepanel/capture.js`, capped at 16,384 px per side and 32 MP). v2.7.1 added `regions:[…]`, up to six zoomed crops taken from one captured bitmap with the viewport geometry revalidated around the capture. `to_clipboard` stores the clean PNG for `browser_clipboard`, and `delay_ms` waits in the page (≤ 5 s) before capturing.
- **TuffAgent:** `screenshot` takes the viewport, one `region`, `detail` and `save_as`. There is no way to see a whole document in one image or to compare several small areas in one round.
- **Port, inside the extension:** `Page.captureScreenshot` with `captureBeyondViewport: true` and a document-sized `clip`, with the same caps. `regions` is a client-side crop of one capture; `finishView` and `pixelEvidence` in `tools.js` already crop boxes from a frame. `delay_ms` is a bounded in-page wait before capture.

### 2.6 Model-declared postconditions (`expect`)
- **crazyAgent:** `click`, `click_at`, `type`, `press_key` and `batch` accept `expect` (`lib/action-expect.js`): `text_landed` (an exact substring that was absent and now appears at the target), `export_contains` (Docs), `toolbar_style` (Docs), `dialog: "open" | "closed"`, and `pixel_changed: true`. The executor checks them after dispatch and reports which were met. Text checks require an absent-to-present transition, so pre-existing text can never verify an input.
- **TuffAgent:** built-in checks only (typed value read-back, `pixel_changed` on coordinate actions). The model cannot say "fail unless the confirmation text appears".
- **Port, inside the extension:** an `expect` object on `click`, `type`, `key` and each `batch` step, with every sub-key declared and `additionalProperties: false` (constrained decoders drop undeclared keys; 1.9.1). Start with `text_landed`, `dialog` and `pixel_changed`, which map onto evidence `changeReport` and `pixelEvidence` already produce. `export_contains` fits the Docs pack, whose tools already verify against the export. An unmet expectation is a report, not proof that the action failed.

### 2.7 A plan with revisions
- **crazyAgent:** `browser_plan` (`lib/plan.js`) replaces the complete plan in one call and requires `expected_revision`, so a stale update is refused instead of overwriting a newer plan. Items are `pending | in_progress | completed | blocked`, a `blocked` item carries a `reason`, and `user_input_needed:true` is an honest stop. Removing or rewriting an open item needs `acknowledge_open_removal:true` with a reason. Stale-plan reminders and completion nudges have per-stretch and per-turn budgets (`PLAN_LIMITS`). The plan carries across turns and shows in a panel.
- **TuffAgent:** `checklist` with `set`, `done`, `failed` and `note`.
- **Port, inside the extension:** extend `checklist` rather than adding a tool, so the standing tool count stays the same. Add `blocked` with a reason, `user_input_needed`, a revision check, and the reminder budgets. The companion-side watcher that drives revisions in crazyAgent is not needed.

### 2.8 Smaller gaps
- **`agent_request_help`** (`lib/help.js`): a structured "I am blocked and the user must act" signal that puts the chat into a waiting-for-you state. TuffAgent's model simply ends with a message. The ask-first Approve/Deny card is the same plumbing.
- **`wait` conditions:** crazyAgent's `browser_wait_for` also accepts `url` (wait until the URL contains a string) and `idle` (no recent DOM or network activity) (`lib/index.js#L92`). TuffAgent's `wait` has text, selector, `gone` and a fixed `ms`.
- **`tab_switch` by title:** crazyAgent accepts `query` (a title or URL substring) as well as an id.
- **Places:** `browser_places` (`lib/index.js#L2958`) searches new-tab shortcuts, bookmarks and history in one call, and `source:"recently_closed"` reads recently closed tabs. TuffAgent has `bookmarks` and `history_search`, which run in parallel, but no shortcuts or recently-closed list.
- **Text range selection:** `browser_select` returns a character count and preview. TuffAgent covers this with `drag`, shift-click and triple-click; low priority.
- **Pagination:** `browser_read_text` has `offset`/`max_chars`; `browser_find` has `occurrence` and `reveal`. TuffAgent's `get_text` has `max_chars` and `query`, and `click` has `nth`.

---

## 3. Shared features where crazyAgent's version is stronger

### 3.1 Google Docs editing depth
TuffAgent's Docs pack is strong in other places (see section 6). In these it is behind:

| Operation | crazyAgent | TuffAgent 1.19.5 |
|---|---|---|
| Page setup | `browser_docs_page_setup` sets paper size, orientation and margins, changes only mismatched fields and verifies each in the dialog before OK | `gdocs_command "Page setup"` opens the dialog; `gdocs_read` reports margins, but they cannot be set |
| Replace | `browser_docs_replace` applies 1–200 exact edits in one Find & Replace session, rechecks uniqueness after earlier edits, and reports `appliedCount` | `gdocs_write` with `replace` and `occurrence` replaces one match per call |
| Format | `browser_docs_format` applies 1–50 edits per call | `gdocs_format` formats one match per call |
| Existing tables | `browser_docs_table` writes 1–100 cells, formats cell/row/column/table regions including native cell background, inserts or deletes rows and columns in counts, and merges or unmerges cells | `gdocs_table` sets cell text, inserts or deletes one row or column, and deletes the table (`sites/gdocs.js#L1530`). Tables are created through `gdocs_write` |
| Read | `browser_docs_read` returns `outline`, `text` or `html`, with `offset` and `max_chars` | `gdocs_read` returns one structured outline |

Port notes: TuffAgent already verifies against the export and already reports "Nothing was changed" versus "may be partly edited" (`sites/gdocs.js#L1609`), so multi-edit tools can reuse that. Keep each new argument alphabetically ordered in the schema (1.11.0).

### 3.2 A hard loop guard
- **crazyAgent:** `createCallGuard` (`lib/repeat-guards.js`) fingerprints every call with canonical JSON (object keys sorted). It refuses an identical *mutating* call on its fourth occurrence with `LOOP_DETECTED`, allows 30 identical observation calls and 10 unmodified navigation keys (Escape, Tab, arrows, Home, End, PageUp, PageDown), and opens a Docs failure circuit after three consecutive failed replacements. There is deliberately no per-call budget.
- **TuffAgent:** `stall.js` appends an advisory to the next tool result. A weak model can ignore it, and a repeated click or a re-typed paragraph is a correctness bug, not a style issue.
- **Port, inside the extension:** fingerprint in `tools.js` just before dispatch, per run. Fingerprint a `batch` as a whole. Treat `screenshot`, `read_page`, `get_text`, `find`, `wait` and `downloads` as observation, and unmodified navigation keys as navigation. Add the Docs circuit around the `gdocs_*` edit tools.

### 3.3 Role and name menu clicks
- **crazyAgent:** `browser_click_role` (`extension/sidepanel/role-click.js`) clicks an exact ARIA role/name path of 1–4 steps, strips trailing shortcut and badge text from menu labels, reads `data-tooltip`, handles hover and click submenus, and waits briefly for the viewport to settle, because the debugger infobar shrinks the page (`ROLE_CLICK_VIEWPORT_SETTLE_MS`).
- **TuffAgent:** `menu` with visible labels and `target`/`near`/`nth` cover most of this.
- **Worth taking:** stripping shortcut and badge suffixes when matching menu item names, and settling the viewport after the first debugger attach in a tab.

### 3.4 Minor
- **Bounded deltas:** a view delta keeps at most 20 added labels and puts newly opened popup and dialog controls first. TuffAgent prints every new line (bounded by 65% churn in `visual.js`, `DELTA`).
- **Routing suffixes:** `:nitro` and `:floor` on a model id. TuffAgent already sends `provider.sort = 'latency'` and a price cap (`sidepanel.js#L874`); Nitro is opt-in and cost 1.76× per step in crazyAgent's A/B.
- **Settings and stats:** settings save on every change; a Compact/Verbose toggle for activity rows; lifetime stats add total running time and longest run.
- **Memory suggestions:** one extra model call after a run proposes memory entries (on by default there). TuffAgent's `memory.js` has no suggestions.

---

## 4. Engineering infrastructure: the biggest overall lead

### 4.1 Tests and evaluation harness
- **crazyAgent:**
  - 87 test files; `npm test` passes 2,002/2,002 at v2.7.3.
  - `scripts/run-e2e-gates.mjs` starts a fixture server and one isolated headless Edge with the unpacked extension, then runs 16 suites: click, drag, canvas, capture, dialog, clipboard, files, find, table, docs, tabs, work, expect, cursor and background.
  - `scripts/model-eval.mjs` runs a named scenario N times with a real model against an isolated profile, companion and home directory, and scores it with an independent checker, never the agent's own report. It reports pass/partial/fail, wall time, model steps, tool calls, failed calls, tokens and the final text. There are 27 scenarios.
  - Recorded runs live in `e2e/baselines/`; `scripts/analyze-latency.mjs` and `scripts/analyze-failures.mjs` break them down.
- **TuffAgent:** `test/unit.mjs`, `test/reasoning.test.mjs`, two in-browser fixtures (`test/fixture.html`, `test/canva.html`) and `scripts/analyze-log.mjs` for exported chats.
- **What to build, in order:**
  1. A headless runner that launches Chrome with `--load-extension` and a remote-debugging port, opens `test/fixture.html` and reports `runChecks()` and `runCanvaChecks()` results from one command.
  2. A scenario harness: a fixture page, a prompt and an independent checker that reads the page state without asking the agent. Run each scenario three times and store the results as a baseline.
  3. Latency and failure analyzers over TuffAgent's exported chat JSON, which already records TTFT, generation speed, provider, tokens and the build version on `run` and `end`.

### 4.2 Invariant documents
- **crazyAgent:** `docs/invariants/targeting-and-views.md`, `google-docs.md`, `marathon-and-watcher.md` and `companion-and-ui.md`, a live `docs/STATUS.md`, and contract tests for the 17,100-character guidance budget and the standing tool count. Any change to a subsystem updates its invariant file in the same change.
- **TuffAgent:** the prompt size test in `test/unit.mjs` and the rules in `AGENTS.md`. Adding `docs/invariants/` for targeting and views, site packs, the agent loop and context trimming would make the fail-closed rules (stale views, off-screen refusal, no proof from pixels) explicit for every future change.

### 4.3 Turn recovery
Most of this is companion-specific. TuffAgent already has the interrupted-effort floor (`reasoning.js`, `applyInterruptedEffortFloor`), stream-drop recovery and a retry for leaked call markup. Two ideas transfer: retrying a zero-action transport failure once without counting it against the run's retries, and retrying a malformed reply mid-run rather than ending the run.

---

## 5. Architectural differences that are not ports

- **Runs that survive the panel closing.** crazyAgent's loop is in the companion, so a turn keeps running when the panel closes. TuffAgent's loop is the panel: `pagehide` calls `stop()` (`sidepanel.js#L1534`). Moving the loop to the service worker with an offscreen document for streaming is possible without a companion, but it adds message hops and changes the latency-first design. It is a decision to make on its own, not a port.
- **Companion-only features** stay out under `HANDOFF.md`: OS clipboard staging, reading the Downloads folder, Android remote access, the auto-updater and the server-side log store. TuffAgent gets the store updates and exports chat JSON from the panel.
- **Firefox.** crazyAgent has none. TuffAgent's CDP-free paths must keep working for every port above.

---

## 6. Where TuffAgent already leads

crazyAgent's `CRAZY>TUFF-PLAN.md` (v2.7.3) lists most of these as its own roadmap:

- Firefox support, and the Canva site pack.
- Site packs: crazyAgent's eight Docs tools are in every prompt, about 28% of its tool schema weight.
- The `consult` expert, native Anthropic support and per-provider speed statistics.
- `run_js`, Confined single-tab mode, `output_file`, context files, tab groups.
- Docs: `gdocs_read` (checklists, page and table geometry, on-screen cards), `gdocs_comment`, `gdocs_mode`, `gdocs_header`, `gdocs_image`, `gdocs_equation`.
- Form input: the last-character key event, reselecting after focus, natural date and time values.
- Reading: `get_text` with `query`, shadow DOM and iframe text, `scroll` with `text` for virtualized lists, `wait` with `gone`.
- SVG parts and icon names in snapshots, batch pre-flight ref checks, sortable full order after drags, network-quiet settling after actions, thrash signals, the 20-round task reminder, and dropping stale screenshots on navigation (`imgFloor`).
- Aiming by free-text label with `near` and `nth`, `key` repeats, `reorder`, `click_points`, `drag_paths`, `surface_inspect`.
- Starting tools while the model is still streaming. crazyAgent refuses this on purpose.

crazyAgent also names TuffAgent features it will not copy: `run_js`, coordinate snapping, stale-ref retargeting, clicking through a covered element and slow-start resends. Those are deliberate speed and robustness trade-offs in TuffAgent; keep them unless a benchmark shows a cost.

---

## 7. Suggested order

| # | Change | Size | Why here |
|---|---|---|---|
| 1 | File upload (2.1) | Medium | The largest task TuffAgent cannot perform at all |
| 2 | Clipboard copy/read and image paste (2.2), then download on request (2.3) | Small | Most of the code exists in `clipboardPaste` and the downloads listener |
| 3 | HTML table read/write (2.4) | Medium | Common in web apps; one call replaces a batch per cell |
| 4 | Hard loop guard and Docs failure circuit (3.2) | Small | Correctness on weak models |
| 5 | Full-page and multi-region screenshots (2.5), then `expect` (2.6) | Medium | Fewer rounds on long pages; explicit postconditions |
| 6 | Headless browser gates and a scenario harness (4.1) | Large | Every later change gets measured |
| 7 | Docs page setup, many-edit replace and format, table formatting and merges (3.1) | Medium | Only after 6 can the gain be shown |
| 8 | `checklist` upgrades: `blocked`, `user_input_needed`, revisions (2.7) | Small | Long tasks |

For each change, follow the repo rule: change one thing, run the same scenario before and after from the same starting state, compare success, steps, failed calls and tokens, and treat the agent saying "done" as a claim. Run `node test/unit.mjs` and the browser fixtures before handing back. Anything that touches the loop must still pass the Medium benchmark at 115/115 with no wrong submissions and no skipped tasks.

---

## 8. Reference index

- crazyAgent tool definitions: `packages/dsh-browser-extension/lib/index.js` (`browser_screenshot` L2316, `browser_click_role` L2443, `browser_table` L2827, `browser_places` L2958, `browser_type` L3030, `browser_clipboard` L3104, `browser_download` L3362, `browser_upload` L3413, Docs tools L3562–L3891, `browser_wait_for` L3974, `browser_batch` L4002).
- crazyAgent agent libraries: `lib/reasoning.js`, `confirm.js`, `help.js`, `plan.js`, `action-expect.js`, `repeat-guards.js`, `image-budget.js`, `image-dedupe.js`, `validate.js`.
- crazyAgent executor: `extension/sidepanel/views.js`, `capture.js`, `role-click.js`, `drag.js`, `files.js`, `dialogs.js`, `labels.js`, `action-evidence.js`, `leaked-markup.js`.
- crazyAgent companion (not portable): `companion/watcher.mjs`, `watch-judge.mjs`, `watch-ledger.mjs`, `marathon.mjs`, `session-controller.mjs`.
- crazyAgent scripts: `scripts/run-e2e-gates.mjs`, `model-eval.mjs`, `analyze-latency.mjs`, `analyze-failures.mjs`.
- TuffAgent: `tools.js` (`TOOLS` L1710, `DISABLED_TOOLS` L1858), `content.js`, `visual.js`, `stall.js`, `reasoning.js`, `sidepanel.js`, `sites/gdocs.js`, `scripts/analyze-log.mjs`, `test/`.
