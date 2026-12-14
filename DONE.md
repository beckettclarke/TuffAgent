# Done

Everything that has shipped, brought together from the planning documents this
file replaces: `IMPROVEMENT-PLAN.md`, `IMPROVEMENT-PLAN-2.md`,
`IMPROVEMENT-PLAN-3.md`, `CRAZYAGENT-PLAN.md` and `TUFF>CRAZY.md`. What is still
open is in [TODO.md](TODO.md), and the per-version detail is in
[CHANGELOG.md](CHANGELOG.md).

The hard requirements behind all of this work are in [HANDOFF.md](HANDOFF.md).
Its closing note says no implementation had been made when it was written, which
was true on 2026-11-21 and is not true now.

## Where things stand (1.35.0)

- Self-contained MV3 extension: trusted CDP input on Chrome, CDP-free fallbacks
  on Firefox, no build step, no npm dependencies.
- 34 standing core tools with vision on and no site pack active, and an
  18,500-character system-prompt budget for the heaviest setup. Both are
  contract tests in [test/unit.mjs](test/unit.mjs).
- All 12 browser fixture suites pass (run on 2026-12-12).
- Live Medium benchmark: 115/115 with no wrong submissions on 1.11.0, 1.17.0 and
  1.23.0. One other 1.11.0 run scored 107/115.
- Verification commands and the list of subsystem invariants are in
  [docs/STATUS.md](docs/STATUS.md).

## Visual-speed overhaul (`HANDOFF.md`, 2026-11-21)

All seven milestones of the handoff are in the code:

1. **Measurement and capture.** `detail: "fast" | "normal" | "high"` (640, 1440
   and 2048 px). Every viewport capture carries a `view_id` and its scale.
   `Page.captureScreenshot` captures a background tab without activating it.
   Only byte-identical consecutive images are dropped.
2. **Initial page context.** A run opens with the page's text and controls, or a
   labelled screenshot when a canvas app dominates, so the model does not spend
   a round discovering the page.
3. **Fresh views from spatial actions.** `view: "auto" | "full" | "compact" |
   "none"` on click, drag and scroll, with `pixel_changed: true | false | null`.
4. **Coordinate bursts.** Up to 20 points share one validation, one debugger
   session, one settle and one final view. Every point is checked before the
   first click.
5. **View identity.** A registry of the eight most recent captures per tab.
   `NO_VIEW`, `STALE_VIEW` and `AMBIGUOUS_VIEW` refusals stop stale coordinates
   before any input.
6. **Auto reasoning.** Effort follows the kind of request, rises for visual and
   analysis work and after repeated probes, and never overrides an explicit user
   setting. It has since been replaced by the classifier in item 10 of the next
   section.
7. **Canva pack overhead.** `canva_read` leaves font names out unless
   `fonts:true` is passed, `canva_set` verifies font changes itself, `clickAt`
   sends a single click, and `design()` caches reads within one operation while
   invalidating on every mutation (1.34.12). The optional batch operation for
   `canva_set` and `canva_arrange` was not built.

The benchmark comparison with crazyAgent that started this work is in
`HANDOFF.md`.

## Port from crazyAgent: 17 items (`CRAZYAGENT-PLAN.md`)

All 17 were implemented by 1.19.5:

1. `scripts/analyze-log.mjs`, which breaks a run's prompt tokens down by source.
2. A system-prompt size test.
3. Dialogs: `alert` is accepted. `confirm`, `prompt` and `beforeunload` are left
   open and reported, and a `dialog` tool answers them.
4. Rich-editor typing: focus is checked, the editor is cleared with select-all
   and Backspace, text goes in through `Input.insertText`, and chat composers
   get Shift+Enter.
5. A stale debugger attachment is detached and retried once, and another tool's
   debugger gives a clear error.
6. Checklist nudges only fire when the new message continues the task.
7. `/pin`, `/unpin` and `/rules` for rules scoped to one chat.
8. Memory: global and per-site entries, with secrets and prompt injections
   rejected.
9. Steering while a run is active: queued messages, each editable, delivered at
   the next round.
10. Auto reasoning from a prompt classifier (minimal, low or medium), with a
    floor that keeps the next run off Minimal after an interrupted one.
11. Per-model reasoning levels, including `minimal`, `xhigh` and `max`. Off is
    disabled for models that always reason.
12. Stall signals: repeat, no-effect and grind advisories, with no extra model
    call.
13. Snapshot deltas, with a full snapshot every 20 views, on navigation and after
    the history is trimmed.
14. Coordinate aids: the last click is ringed on the next capture, and a grid is
    drawn when the page has few refs or a dominant canvas.
15. Lifetime usage in Settings.
16. "Ask before irreversible actions", with an Approve/Deny card.
17. `gdocs_table`, for editing existing tables.

## Port from crazyAgent: capability gaps (`TUFF>CRAZY.md`)

| Area | Shipped | Notes |
|---|---|---|
| 2.1 File upload (`upload`) | 1.20.0 | CDP `DOM.setFileInputFiles`. Hidden, shadow and iframe inputs, `download_id`, synthetic Firefox fallback |
| 2.2 Clipboard and image paste (`clipboard`, `paste`) | 1.20.0 | Isolated virtual clipboard, text, canvas and image PNG copy, image paste |
| 2.3 Download on request (`download`) | 1.20.0 | Direct URL or control click, completion polling, size verification |
| 2.4 HTML data tables (`table`) | 1.20.0 | Parallel read. Batch cell-addressed write with readback |
| 2.5 Full-page and multi-region screenshots | 1.20.0 | `scope:"full_page"`, `regions` (1–6), `to_clipboard`, `delay_ms` |
| 2.6 Postconditions (`expect`) | 1.20.0–1.21.0 | `text_landed`, `dialog`, `pixel_changed`, Docs `export_contains` and `toolbar_style` |
| 2.7 Plan with revisions, and the Plan bar | 1.20.0–1.21.0 | `expected_revision`, `blocked` with `reason`, `user_input_needed`, `PLAN_LIMITS` |
| 2.8 Smaller gaps (`request_help`, `wait`, `tab_switch`, pagination) | 1.20.0 | `recently_closed` left out to avoid the `sessions` permission. Range select is covered by drag, shift-click and triple-click |
| 3.1 Google Docs depth | 1.20.0–1.21.0 | `gdocs_page_setup`, multi-edit write and format, table count, merge, unmerge, format and background. Read `text`, `html` and pagination. Docs `expect` |
| 3.2 Hard loop guard and Docs circuit | 1.20.0 | `guard.js`: the 4th identical mutating call is refused (`LOOP_DETECTED`). 30 observation calls and 10 navigation keys are allowed. `DOCS_FAILURE_CIRCUIT` after 3 failures |
| 3.3 Menu suffix cleanup and viewport settle | 1.20.0 | Shortcut and badge stripping, `data-tooltip`, bounded viewport settle on first attach |
| 3.4 Bounded deltas, stats, UI polish, memory suggestions, routing | 1.20.0–1.21.0 | 20-line delta cap, `longestMs`, Compact/Verbose toggle, opt-in `:nitro` and `:floor`, opt-in post-run memory suggestions |
| 4.1–4.3 E2E runner, scenario eval, analyzers, invariants, turn recovery | 1.20.0–1.21.0 | `scripts/run-browser-checks.mjs`, `scripts/model-eval.mjs`, `e2e/scenarios.js`, `analyze-latency.mjs`, `analyze-failures.mjs` |
| 5 Companion-only features | Out of scope | No companion app or background daemon |

Decisions recorded in the same document:

- **Companion-only features stay out:** OS clipboard staging, reading the
  Downloads folder, Android remote access, the auto-updater and the server-side
  log store.
- **Runs that continue when the panel closes were not ported.** Moving the loop
  to an offscreen document is a decision of its own (TODO.md, C7).
- **Firefox paths keep working** for every port.
- **Turn recovery:** recovery from a dropped stream, a retry for leaked call
  markup, one free retry for a transport failure that did nothing, and a retry
  for a malformed reply in the middle of a run.

Where TuffAgent was already ahead of crazyAgent, and still is:

- Firefox support, and the Canva site pack.
- Site packs load only while their site is open. crazyAgent's eight Docs tools
  are in every prompt.
- The `consult` expert, native Anthropic support and per-provider speed
  statistics.
- `run_js`, Confined single-tab mode, `output_file`, context files, tab groups.
- Docs: `gdocs_read` (checklists, page and table geometry, on-screen cards),
  `gdocs_comment`, `gdocs_mode`, `gdocs_header`, `gdocs_image`, `gdocs_equation`.
- Form input: the last-character key event, reselecting after focus, natural
  date and time values.
- Reading: `get_text` with `query`, shadow DOM and iframe text, `scroll` with
  `text` for virtualized lists, `wait` with `gone`.
- SVG parts and icon names in snapshots, batch pre-flight ref checks, the full
  order after drags, network-quiet settling after actions, thrash signals, the
  20-round task reminder, and dropping stale screenshots on navigation.
- Aiming by free-text label with `near` and `nth`, `key` repeats, `reorder`,
  `click_points`, `drag_paths`, `surface_inspect`.
- Tools start while the model is still streaming.

crazyAgent also named TuffAgent features it would not copy: `run_js`, coordinate
snapping, stale-ref retargeting, clicking through a covered element, and
slow-start resends. They are deliberate trade-offs. Keep them unless a benchmark
shows a cost.

## Improvement plan 1: correctness, speed, visual accuracy (`IMPROVEMENT-PLAN.md`)

Shipped in 1.13.2–1.16.0, with later additions noted.

- **Phase 1, correctness (1.1–1.10).**
  - Placeholder arguments from constrained decoders are dropped.
  - A navigation that finishes before the check is still caught.
  - The stall watcher treats an unknown outcome as unknown, not as "no change".
  - `riskOf` works with coordinates, and `batch` keeps the dialog error.
  - A new tab counts as the agent's only when the agent opened it.
  - Stream recovery keeps screenshots.
  - The expert's captures, effort setting and call budget were fixed.
  - A second Enter cannot start an overlapping run, and closing the panel stops
    the run and detaches the debugger.
  - Drag cleanup, `unblock`, per-tab cleanup, Alt and Mac command keys, abortable
    pack sleeps and rounded coordinates were fixed.
  - Later: parallel calls get their own snapshot context, `canva_read` makes one
    `design()` call (both 1.32.0), and the expert's captures take no view slots.
- **Phase 2, speed.**
  - Slow-start resends are judged per request class.
  - The next heading is caught after a Submit.
  - `read_page` waits less, and a capture is attached when a canvas or SVG first
    appears.
  - Effort only rises within a run, old reasoning is dropped before the last
    user turn, and a task that gives known coordinates is not raised to medium.
  - Drags wait less. The change report is one call, an empty field is not
    re-selected, and long single-line values are inserted in bulk.
  - `tab_switch` returns a snapshot, and phantom views are gone.
  - The model stays on one host for a chat (`session_id`, 1.23.0).
  - The panel does less work per round. The no-op `field.js` was removed in
    1.27.0.
- **Phase 3, visual accuracy.**
  - Rulers are gone and the red-ring caption is in image pixels.
  - SVG parts named by `<title>` or `<text>` are exposed, any large visible SVG
    (`>= 100×100`, non-`aria-hidden`) counts as a surface without requiring
    `role="img"` (1.34.12), and a drag that adds a connector counts as moved.
  - The expert has guidance for map and pin tasks.
  - Pixel evidence is compared with a full-frame baseline.
  - `space:"image"` clicks are not snapped to a nearby control.
  - Relative drags and click bursts are validated, and bursts stop on
    navigation.
  - A covered target is not clicked unless `force:true` is passed (1.23.0).
  - `scroll(find)` centers inner scroll containers without calling
    `scrollIntoView` on the outer page and routes "On screen now" through
    snapshot deltas (1.34.12).
- **Phase 4, site packs and recovery.** The final check re-arms after an edit.
  Docs checklist toggles and `gdocs_command` effects are read back (1.27.0);
  `gdocs_image` width readback, `gdocs_mode` toolbar mode, and `exportDoc`
  waiting while saving were added in 1.34.12. The Canva pack reports what it
  could not verify (1.32.0) and caches `design()` reads per operation (1.34.12).
  Rich-editor typing checks that the editor took focus and verifies the full
  typed text (1.34.11). Auto reasoning rises at a new heading.
- **Phase 5, tooling and hardening.** Prompt and tool examples are in alphabetical
  key order, with a test. Schemas were reordered for providers with strict
  grammars. Cross-origin iframes are read and used (1.23.0). Clipboard calls,
  frozen tabs and PDF probes are bounded (1.27.0). In 1.34.11: `menuHas`
  returns the located point (avoiding a second lookup), discarded Docs `settle`
  calls use `quiet`, `pixelEvidence` reuses cached RGBA thumbnails on full-frame
  views, `cdpCall` bounds DevTools commands at 10s (`CDP_TIMEOUT_MS`), fallback
  CDP captures re-measure the viewport after attaching the debugger, the
  debugger detaches after idle (`IDLE_DETACH_MS`, 30s) instead of at the end of
  every run, and `scripts/analyze-log.mjs` pairs by `call_id` with `img_floor`,
  failed-attempt counts, and C6 round-1 page re-read reporting.
- **Tests added.** Placeholder arguments, the stall watcher with unknown
  outcomes, `batch` with an open dialog, opener-only tab attribution, old
  reasoning dropped from the history, the slow-start cut, alphabetical key
  order, plus (1.34.11) navigation epoch, consult capture view-slot isolation,
  `menuHas` point reuse, rich-editor full-content checks, thumbnail
  `pixelEvidence`, CDP timeouts, fallback viewport re-measurement, idle detach,
  and `analyze-log.mjs` pairing / C6 metrics (`test/engine-hardening.test.mjs`).

## Improvement plan 2: speed and cost (`IMPROVEMENT-PLAN-2.md`)

Shipped in 1.17.0 unless noted.

- **A1 Settle noise filter.** Style and class changes no longer reset the settle
  timer. Narrowed in 1.18.1 so that drawn elements still count.
- **A2 Pipelined keystrokes.** `cdpType` sends keys in short runs.
- **A3 Parallel reads.** `read_page`, `get_text` and `find` run in parallel.
- **A5 `wait` polling.** The page's text is checked before every labelled
  element is walked.
- **B1 Site packs expire** at the start of a run, not at the end of a chat.
- **B3 Screenshot legend** capped at 3,000 characters (was 6,000).
- **C1 Final check** for every editing task, not only site packs.
- **C2 Downloads** that start during an action are reported with that action.
- **C3 File upload** (1.20.0).
- **C4 `get_text query`** scores long unbroken paragraphs by sentence.
- **C5 Stale refs** fall back to the candidate nearest the old position.

## Improvement plan 3: product gaps (`IMPROVEMENT-PLAN-3.md`)

Shipped in 1.27.0 unless noted.

- **Bugs (A1–A8).**
  - Site-note suggestions appear, and their Save button works.
  - The approval card leaves focus in the composer, or moves it to Deny.
  - Esc clears a draft before it stops a run. New chat and opening another chat
    ask before stopping a run.
  - A failed model-list fetch shows an error with a Retry button.
  - "Delete all" no longer erases prompt history.
  - The no-op `field.js` is gone.
  - The README, `stall.js` and `docs/STATUS.md` were brought in line with the
    code (1.32.0).
  - A reopened chat shows the error it ended on.
- **Safety (B1–B9).**
  - `upload` takes a disk path only with approval. A `download_id`, `content`,
    `output_file` or a file attached in the panel goes without asking.
  - "Ask before acting" has three levels: Off, Pay, send, delete (the default)
    and Everything.
  - One system-prompt rule says tool results are data, not instructions, and a
    result that looks like an injection gets a warning.
  - `get_text urls` sends no cookies to sites the run has not opened.
  - Site rules: a Blocked site can't be read or acted on. A Read-only site can
    be read but not changed. One-click suggested banking (Blocked) and email
    (Read-only) rules are offered in Settings (`SUGGESTED_SITE_RULES` in
    `safety.js`).
  - Typing into password, card and one-time-code fields asks first.
  - Caps pause a run with Continue or Stop: $0.25 a run, 30 minutes of work and
    $2 a day.
  - Private windows keep chats, drafts, prompt history and files in memory only
    (1.32.0).
  - A "What changed" list sits under each answer.
- **Runs (C1–C6).**
  - The toolbar badge shows ! waiting, ✓ done and × failed.
  - Chats save every round, and an interrupted run offers Resume.
  - A dropped connection waits for the network without spending retries. A
    failed run lists what the checklist says is done and left.
  - A verification budget ends open-ended checking: 8 check-only rounds after
    the checklist closes, then a note, then a firmer one 6 rounds later.
  - After 6 edits with no checklist change, the model is asked to tick what is
    done.
  - `/explain` builds a run report from the log, with no model call.
- **Inputs, reuse, outputs (D1–D13).**
  - Images can be pasted, dropped or attached to a message.
  - Right-click: "Ask TuffAgent about this selection, link, image or page".
  - Saved prompts with `{slots}` in the `/` menu.
  - Edit and resend, and Run again.
  - A file attached in the panel can be given to `upload`.
  - Drafts are kept per chat.
  - The page's selected text is passed to the run.
  - `/markdown` exports a chat as Markdown.
  - History has full-text search, rename, star, cost and time on each row, and
    Undo after delete.
  - Settings backup can export, import and reset.
  - D10: opt-in settings sync through `chrome.storage.sync` (Settings › Data),
    one item per setting. Keys, the provider and model, the form-fill profile
    and the panel mode stay per device ([settingsync.js](settingsync.js)).
  - A9 (partly): two panels in two windows take in each other's settings and
    shared lists instead of writing an old copy back ([shared.js](shared.js),
    `scripts/check-two-panels.mjs`).
  - `.xlsx` export and a Google Sheets site pack (1.33.0).
  - A form-fill profile (1.33.0).
  - `@` tab mentions and a page element picker (1.32.0).
- **Model layer (E1–E4).**
  - A fallback model takes over mid-run on unsupported tools, an unavailable
    model or repeated 5xx errors.
  - Choosing a text-only model shows a warning.
  - Custom endpoints have "Test connection" (`endpoint.js`), reporting model
    tool-calling support where advertised, with an `OLLAMA_ORIGINS` note.
  - A search engine setting.
- **Reading and site packs (F1–F5).**
  - All nine Docs gaps from the 1.24.0 and 1.25.0 runs: the scroll area is
    labelled "Document pages", `gdocs_select` takes `page:N`, `top` and
    `bottom`, `gdocs_read format:"pages"` reads the PDF export, `gdocs_image`
    sets alt text, bookmarks and other commands are checked in the export, table
    formatting goes cell by cell, comments fall back to clicking "Post Comment",
    and occurrence errors give the count and range.
  - A Google Sheets site pack (1.33.0).
  - YouTube transcripts (1.32.0).
  - A stale-view coordinate click, click burst, or coordinate drag goes ahead
    when only the layout changed and the area around every target/endpoint is
    unchanged (clicks 1.27.0; bursts and drags 1.34.12).
  - Clipboard calls, frozen tabs and PDF probes fail within a bound.
- **Panel (G1–G10, A8).**
  - Icons are bundled (Lucide) instead of loaded from a remote stylesheet.
  - "Waiting for you" is a card with a reply box.
  - Screen-reader announcements, error cards as alerts, sheets that trap and
    return focus, darker secondary text, and `dir="auto"` on messages.
  - Nested lists render nested, code blocks have copy and a language label, and
    answers render safe images and inline/display TeX math (G4, 1.35.0).
  - Earlier steps fold, step screenshots open full size, reopened chats keep up
    to 24 downscaled step thumbnails (A8, 1.35.0), and long chats mount only the
    tail window upfront with scroll/button loading for earlier slices (G5, 1.35.0).
  - Cross-origin frame support also covers `upload`, `reorder`, and `wait stable`,
    and hover detects delayed tooltips inside shadow roots (1.35.0).
  - The settings tab strip scrolls, and run details don't wrap at narrow widths.
  - Lifetime stats stay hidden until the first run. Page suggestions are greyed
    out where the agent can't act and adapt to the site (1.32.0). A what's-new
    note appears after updates.
  - The model picker has stars, sorting and "in / out per 1M" price labels.
  - Error card titles are larger.
  - Settings search, and a switch for `run_js`.
- **Platform (H1, H4).** A CI workflow runs the unit tests and browser checks.
  Error cards have "Copy diagnostics".

### Closed in 1.35.0e (2026-12-13)

No live model runs were made for any of these. Each has unit tests; the ones
marked live were also checked in headless Chrome for Testing with the extension.

- **A9 Two panels at once (rest).** Every read-then-write of the `chats` index
  holds a Web Lock (`lockFor` in [shared.js](shared.js)), so two panels saving at
  once keep both rows. A panel holds a lock per tab it has the debugger on
  (`debuggerClaims`), so a second panel refuses that tab instead of detaching the
  first one's session. Live: `scripts/check-two-panels.mjs` (40 of 40 rows kept).
- **B3 Cross-site data.** Page text a run reads is kept by site
  (`crossSiteTracker` in [safety.js](safety.js)). Typing, a script, an address
  query or an MCP call that carries a verbatim run of 40+ characters read on
  another site asks first, once per pair of sites a run ('risky' and 'all').
  Text the user typed, and text the destination itself shows, never ask.
- **B5 First-run site rules.** A one-time note above the empty chat offers the
  suggested banking (Blocked) and email (Read-only) rules once a provider is
  connected (`ruleOffered`). Live: shown, and Add rules stores 28 rules.
- **C1 Desktop notification.** Optional `notifications` permission, asked for
  when Settings › Misc › Notify when a run ends is turned on. Same moments as
  the badge, only while the panel isn't focused (`runNotification` in
  [runlife.js](runlife.js)).
- **C6 Round 1.** `scripts/analyze-log.mjs` on every export in ~/Downloads
  (33 runs with initial context, builds up to 1.35.0d): 0 round-1 re-reads of
  the supplied page. Under the 10% threshold, so the nudge was left as it is.
- **D12 Recall of past chats.** `history_search` with `source: "chats"` searches
  saved chats (the one being run is left out) and returns what was asked, the
  answer and the steps by site with ✓/✗ (`recallChats` in [chats.js](chats.js)).
  No new tool: the standing tool count stays 34.
- **D13 Voice input.** A mic button in the composer (where the browser has
  speech recognition: Chrome, not Firefox). The first time, `mic.html` opens in a
  tab to ask for the microphone, since a side panel can't. Live: interim text,
  final text at the caret, and the permission tab.
- **E5 MCP client.** [mcp.js](mcp.js): Streamable HTTP (JSON or event-stream
  answers, session ids, bearer token). Servers are added in Settings › Agent and
  listed once per panel session; their tools join the run as
  `mcp_<server>__<tool>`. 'risky' asks once per tool unless it is marked
  read-only or not destructive. Tokens are per device (never synced or backed
  up). OAuth servers are not supported. Live: connected to a local server.
- **F3 Scanned PDFs (attached files).** `pdfScans` in [pdftext.js](pdftext.js)
  takes the largest picture on each scanned page (JPEG as stored, or 8-bit
  grey/RGB samples); up to 6 pages go to the model as JPEGs at most 1600 px.
  CCITT, JBIG2 and JPEG 2000 scans are named as not readable. PDFs in a tab
  already said to take a screenshot. Live: a 2400×3000 scan came back 1280×1600.
- **Phase 5 CDP live check.** `scripts/check-background-cdp.mjs`: type, click,
  key, scroll and screenshot on a locked background tab, all under 250 ms
  headless, with the user's tab left in front.
- **Known limit: consent banners in cross-origin frames.** The panel scans the
  page's readable frames for the banner (`consentInFrame` in tools.js) and clicks
  inside the frame. Sourcepoint's message frame is recognised by its buttons.

## Evidence behind the plans

### Exports from real runs (`IMPROVEMENT-PLAN-3.md`)

All runs used DeepSeek V4.1 Flash through OpenRouter. "Build" is the version on
the run entry.

| Export | Build | Wall | Rounds | Tool calls | Failed | Cost | Cache read | Ended |
|---|---|---|---|---|---|---|---|---|
| Docs 12-10 16:30 | 1.25.0 | 105.4 min (19.1 active) | 165 | 180 | 21 | $0.455 | 89% | error, no answer |
| Docs 12-10 14:16 | 1.24.0 | 6.4 min | 74 | 86 | 9 | $0.041 | 91% | finished, "All 32" |
| Docs 12-10 13:49 | 1.23.1 | 3.1 min | 66 | 72 | 24 | $0.226 | 50% | user stopped |
| Medium 12-09 | 1.23.0 | 3.1 min | 34 | 33 | 0 | $0.022 | 87% | 115/115 |
| Hard 12-07 | 1.19.1 | 19.1 min | 46 | 89 | 1 | $0.089 | 85% | user stopped, no answer |
| Medium 12-06 | 1.17.0 | 2.0 min | 42 | 40 | 0 | $0.017 | — | 115/115 |
| Medium 12-05 18:22 | 1.11.0 | 1.3 min | 44 | 44 | 2 | $0.017 | — | 115/115 |
| Medium 12-05 18:20 | 1.11.0 | 4.0 min | 89 | 88 | 7 | $0.046 | — | 107/115 |
| Docs 11-30 16:30 | 1.8.1 | 7.9 min | 103 | 145 | 5 | $0.072 | 94% | finished |
| Exam 11-23 | 1.7.0 | 1.3 min | 36 | 35 | 0 | $0.015 | 96% | finished |
| Claude-chat quiz 11-10 | 1.6.0 | 11.2 min | 223 | 229 | 6 | $0.147 | 94% | finished |

- **Wasted rounds** (`scripts/analyze-rounds.mjs`): Docs 1.23.1 47%, 1.24.0 32%,
  1.25.0 42%. Hard 1.19.1 33%. Medium 1.23.0 18%.
- **Where the time went:**

  | Run | Waiting for first token | Model writing | Tools |
  |---|---|---|---|
  | Docs 1.24.0 | 26% | 49% | 27% |
  | Medium 1.23.0 | 14% | 70% | 16% |
  | Docs 1.25.0 (active time) | 20% | 13% | 51% |

- Reasoning is 69–77% of the model's output. Tool definitions plus the system
  prompt are 39% of the prompt.
- **Limits of this evidence:** one model, one user and four task types. The Hard
  benchmark has not been run since 1.22.0.

### Earlier measurements

- From the Medium exports of 2026-12-01 and 2026-12-05 (1.10.0–1.11.0), model
  rounds were about 80% of wall time, with about half of each round spent waiting
  for the first token. The cache hit rate was about 89%. The slowest tasks were
  Wire the flowchart (13–20 rounds), Drop a pin (10–34 rounds) and Count the
  shapes.
- At 1.16.0, a plain request opened with about 30k characters (~8k tokens) before
  any history. A chat that had once opened Google Docs paid about 43k characters
  (~12k tokens) on every later request, which is why site packs now expire at
  the start of a run.

## Working well: leave alone

- Steering while it runs: queued messages you can edit or remove, Send now,
  Enter on an empty box.
- Error cards with plain-language help and the right action for 401, 402, 404 and
  429.
- The slash palette's keyboard handling and ARIA.
- Lazily built step bodies, and the Compact / Verbose and Technical-details
  settings.
- Output-file cards: preview, copy, download and an image lightbox.
- Testing a key before saving it.
- One `gdocs_write` for a whole document body, batched `gdocs_format`, comments
  with reply and resolve, sharing, and edits in Suggesting mode.
- The cache router and the loop guard (no repeated identical failing calls since
  1.24.0).
