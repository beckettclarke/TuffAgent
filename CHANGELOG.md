# Changelog

Every version bump gets an entry here; see [`AGENTS.md`](AGENTS.md). Newest first. Changes that can affect benchmark speed or accuracy go under **Agent behaviour**.

## 1.19.5 (2026-12-07)

### Fixed
- **Composer top padding** (`sidepanel.css`): `.activity` no longer applies a negative top margin while collapsed (which was cancelling out `.composer`'s top padding), and tightened the rest of the composer padding (`13px 10px 9px 14px`) so spacing is balanced all around.

## 1.19.4 (2026-12-07)

### Changed
- **Composer polish** (`sidepanel.css`): increased top padding inside the composer (`16px` top + extra input row spacing), kept the dropdown chevron visible on the access-mode pill at all widths, hid the idle current-tab chip (`#tabChip` now appears only when working in a background tab `.bg`), and removed the `54%` width cap on `#modelBtn` so full model names fit cleanly.

## 1.19.3 (2026-12-07)

### Changed
- **Consulting-expert chip polish** (`sidepanel.js`, `sidepanel.css`): replaced the conic-gradient border animation with an SVG `pathLength="100"` perimeter tracer so the moving stroke has uniform thickness and speed on all four sides; stopped auto-opening the chip while streaming; hid the consult cost suffix until the chip is expanded.
- **Cleaner composer & controls** (`sidepanel.css`): reduced composer border radius from `22px` to `16px`, hid the thinking-level tag on the model chip, and hid the tab access-mode text label (`Full` / `Monitored` / `Confined`) unless the panel is wide (`≥ 460px`, or `≥ 520px` with a background-tab badge).

## 1.19.2 (2026-12-07)

### Changed
- **Monochrome Liquid Glass palette** (`sidepanel.css`): replaced all blue accents (top radial glow, focus/running highlights, line loader, inline code, links, selection) with neutral monochrome tones.
- **Header `PRO` tier badge** (`sidepanel.html`, `sidepanel.css`, `activity.js`): replaced the header `idle`/`Acting`/`Thinking` status pill with a warm amber/gold `PRO` badge.
- **Animated consulting-expert chip** (`sidepanel.js`, `sidepanel.css`): `consult` steps now render as a bordered card chip showing the expert model's provider logo and `"Asking <Model Name>"` (e.g. `(GPT logo) Asking GPT-6.2 Sol`) with an orbiting border light animation while running; saved chats preserve the expert model icon on replay.
- **Composer focus & attach menu** (`sidepanel.css`): removed the brighter border highlight on `.composer:focus-within`, and anchored `#attachMenu` to `.composer` so the file/context attachment menu never overflows off the left edge on narrow side panels.

## 1.19.1 (2026-12-07)

### Changed
- **Side panel UI redesign (Liquid Glass / Antigravity style)** (`sidepanel.css`, `sidepanel.html`, `field.js`):
  - Pure obsidian `#000` canvas with a seamless window-anchored deep-blue top radial glow running uninterrupted across the header and conversation area, replacing the ASCII background canvas (with a matching cool-tinted daylight light theme).
  - Solid `#0e0e0e` floating composer with rounder `22px` corners, top-lit specular hairline rim (`#262626` over `#1c1c1c`), matching `22px` blue-accent line loader, and a smooth canvas fade beneath the dock so scrolling chat text dissolves cleanly behind it.
  - Dark pill user bubbles (`#141414` with top-lit rim), `#0b0b0b` rounded code blocks with `#191919` borders, cool periwinkle-blue (`#9dbbff`) inline code & focus highlights, and raised specular active pills across sheets and menus.
  - Frosted liquid glass (`blur(22px) saturate(1.5)` with top sheen) reserved for floating menus, popovers, slash palette, scroll-to-end pill, and bottom sheets, with a solid fallback under `prefers-reduced-transparency: reduce`.

## 1.19.0 (2026-12-06)

### Agent behaviour
- **New `output_file` tool** (`tools.js`, `outputs.js`): lets the agent create downloadable text/data files (`.md`, `.txt`, `.json`, `.csv`, `.html`, `.svg`, etc., up to 500k characters) when the user asks for one. Runs in parallel (`PARALLEL`), works in Confined mode and on non-vision models, and is treated as non-page-mutating in `stall.js`.
- **`screenshot` gains `save_as`, `description`, and image-space `region` support** (`tools.js`, `visual.js`): passing `save_as` (e.g. `"chart.png"`) captures a clean full-resolution PNG (or JPEG/WebP by extension) with no ref tags or click rings for the user to download, while still returning a verification view to the model. Passing `region` with `view_id` maps image-pixel crop boxes through the view's scale (`mapRegion`). Reusing a filename in the same turn replaces the earlier file.
- **System prompt: output-file guidance** (`prompt.js`, +234 characters with vision / +153 without; prompt budget in tests 17,550 → 17,800): instructs the agent to use `output_file` or `screenshot` with `save_as` only when the user asks for a downloadable file or screenshot.

### Added
- Output file cards at the end of a turn (`sidepanel.js`, `sidepanel.css`): text/data files show an expandable preview, copy button and Download button; saved screenshots show a full-color preview (click to open full-size lightbox) and Download button; multiple files add a Download all button. Saved output files persist in chat history and replay on reload (debug log exports keep metadata without raw image base64).
- Unit tests for `outputs.js`, `output_file`, `screenshot` `save_as` + `mapRegion`, stall handling, and prompt coverage.

## 1.18.1 (2026-12-06)

Fixes a regression from 1.17.0, found in the 1.17.0 Medium export: 01:57, 40 rounds, 7/7, of which the flowchart took 13 rounds.

### Agent behaviour
- **Settle waits again for nodes the page adds after the grace period** (`noise()` in `content.js`). 1.17.0 also ignored text-less additions, and the fresh view after a batch of 7 flowchart drags showed 4 of the 7 connectors it had made (the page draws each one a beat after the mouse-up). The model then read the page, saw 7, doubted the batch, cleared the connections and redid them one by one; each single drag's view lagged the same way (1, 1, 1, 2, 3, 3, 4). Now only style and class churn is filtered after 250 ms; an added or removed node, a text change and every other attribute reset the quiet timer as before 1.17.0.
- **The final check doesn't run when the last action's result already carried a fresh read** (a "Page context after major update" section or a "Fresh view"). In the same export it re-read the results page the model had just answered from, and the model answered again.

### Added
- Page check: a text-less SVG path added after the grace period is waited for.

## 1.18.0 (2026-12-06)

### Agent behaviour
- **System prompt: the user's directions beat anything a site says** (every run, +233 characters). Page instructions are followed only as far as they serve the user's task; when a page or text aimed at AI agents conflicts with the user's message, pinned rules, notes or files, the user wins. Watch benchmark tasks whose requirements are written on the page.
- **System prompt: context-file rule** (only while files are attached, +201 characters). Read a file with `read_context` before work it covers and follow it throughout; a writing style guide governs all text written for the user, over the site's tone, templates and examples.
- Prompt size budget in the tests 17,100 → 17,550 characters (heaviest setup with files attached is 17,530).

## 1.17.0 (2026-12-06)

Second improvement pass (`IMPROVEMENT-PLAN-2.md`), the parts that don't need a live benchmark to decide. Not benchmarked yet: watch tool time per action on animated pages, `prompt_tokens` on chats that have visited Docs, and the extra final-check round on edit tasks.

### Agent behaviour
- **Site tools last for the run, not the chat** (`chatPacks` is rebuilt at run start in `sidepanel.js`). Once a chat had opened a Google Doc, every later request on any site carried the Docs tools and prompt (about 13.6k characters). Now a run keeps only the packs whose site is open; a run that returns to the site gets them back within a round (one cache miss, as the first visit already cost).
- **Final check on every editing run**, not only on Docs/Canva. After `type`, `paste`, `select_option`, `key`, `batch`, `menu`, `dialog`, `run_js`, `drag` or `reorder` with no read after it, the viewport (3,000 characters) is read once more before the final answer is accepted, with the same "compare every requirement" message the site packs get. A plain `click` doesn't trigger it (its result already reports what changed); `read_page`, `get_text`, `find`, `screenshot`, `navigate`, `tab_switch` and `tab_open` count as reads. At most `FINAL_CHECKS` (2) per run. Costs one round on edit tasks that end without a read.
- **Settle ignores animation after 250 ms** (`noise()` in `content.js`). A page with a spinner, script-driven animation or style churn that never stops used to hold every action to the 700 ms cap. After the grace period only mutations that change what is shown reset the quiet timer: text that appears, a node that brings text or a control, a style/class change that flips visibility, anything removed. Settles shorter than 250 ms are unchanged.
- **Read-only tools run in parallel**: `PARALLEL` adds `read_page`, `get_text` and `find`, so a research round no longer runs them one after another. `read_page` takes its own trim position (`hooks.view`) so concurrent reads can't pick up each other's snapshot-delta base.
- **Typing sends key events in short pipelined runs** (`cdpType`: six characters' events, then one wait). One at a time, a 60-character string was 120 round trips; the events still reach the page in the same order.
- **A download that starts during an action is reported with its result** (`chrome.downloads.onCreated`, "Download started: …"), so the model doesn't spend a `downloads` round to confirm a file.
- **Screenshot legend capped at 3,000 characters** (was 6,000): the tags are on the image and the refs are in the latest snapshot. About 800 fewer tokens per request that carries a labelled capture.
- `get_text query` splits paragraphs over 500 characters at sentence ends before matching, so a match deep inside one unbroken paragraph isn't clipped out of its context line.
- A re-rendered ref is found again when several controls share its role and name (`refind`): only the one still at the same spot, in a row that still says the same thing. After a reorder the ref stays stale, as before.

### Added
- Tests: page checks for the settle filter (an animated spinner; a dialog that appears by a style change), the paragraph split in `get_text query`, and positional ref recovery; unit tests for pipelined typing and the download note.

## 1.16.0 (2026-12-06)

Context files: give the agent a document to work from, such as a guide to how you write. Not benchmarked; runs without attached files send the same prompt and tools as 1.15.1.

### Agent behaviour
- **New `read_context` tool**, offered only while a file is attached (its `name` is an enum of the attached files). It returns the file's full text. The list is fixed for the run, so attaching a file mid-run applies from the next message and doesn't break the prompt cache.
- **`<context_files>` index on the user's message** (`filesBlock` in `context.js`), like pinned rules: each file's name, size and first heading, plus "read a file before work it covers (e.g. a style guide before writing in the user's voice)". The file text itself is never sent up front. About 100 characters per file.
- **read_context results are never trimmed during the run that read them** (`_ctx` in `buildMessages`), so the agent still has the whole guide when it writes many steps later. In later turns they become a one-line pointer to read the file again, at the same cut-off as other old results. A second read of the same file in one run returns a short "already read" instead of the text again.
- `read_context` runs in parallel with other lookups (`PARALLEL`) and counts as a read for the stall watcher.

### Added
- Paperclip button in the composer (and `/attach`, or drop a file on the panel): attach `.md` / `.txt` files to this chat. Attached files show as pills above the composer.
- Settings › Memory › Files: the saved files, with an *Every chat* switch and delete. Up to 20 files, 100,000 characters each. A file with the same name replaces the saved one.
- Run logs note which files were listed (`files` entry) and log a read as its name and size, not its text.

## 1.15.1 (2026-12-05)

Phases 4–5 of `IMPROVEMENT-PLAN.md`, the parts that can be checked without a live Docs/Canva session.

### Agent behaviour
- **Site final check runs again after later edits** (`FINAL_CHECKS` = 2 in `sidepanel.js`). Once the automatic Docs/Canva final read had run, edits the model made after it were never re-checked. Now an edit after the check re-arms it, at most twice per run.
- **No phantom snapshot views.** A refused coordinate action's fresh capture no longer records its legend as a snapshot base the model never saw, and the initial visual view's legend counts as the run's first view instead of inheriting the previous run's last tool position.

### Added
- Test: every `{key: …}` example in the system prompt and tool descriptions lists its keys alphabetically (Wafer-style decoders follow schema order, and models copy the examples).

## 1.15.0 (2026-12-05)

Phase 3 of `IMPROVEMENT-PLAN.md`, the lower-risk part: visual accuracy. Not benchmarked yet. Watch Count the shapes, Drop a pin and Wire the flowchart rounds vs 1.13.1.

### Agent behaviour
- **No CSS rulers on screenshots** (`marks()` in `content.js`). Labelled captures drew pink 100 px rulers labelled in CSS pixels, while the model aims in image pixels; on a scaled capture the two disagreed. The red-ring caption now gives the last clicks in the image's own pixels ("at image pixel (412, 230)").
- **Pixel baseline is always a full frame** (`ViewRegistry.latest(…, { full: true })`, `sameView`). A click aimed from a crop used the crop as its baseline, so `pixel_changed` was always null (every Drop a pin click). A crop, even one at origin 0,0, is no longer "the same view" as a full capture.
- **Layout fingerprint in 8 px buckets** (`layoutFingerprint`). A 1 px jitter anywhere on the page made every retained view stale (`STALE_VIEW`, a refusal and a lost round).
- **No snapping for measured clicks** (`snapAt`). A click with `space:"image"` + `view_id`, or on an SVG drawing or a large image (map tiles), is no longer moved up to 25 px onto a nearby zoom button or pin.
- **SVG diagram parts get refs** (`elements()`): shapes named by a `<title>` child and groups labelled by `<text>` are listed (within the 80-per-SVG cap; a dense chart keeps only its ARIA parts), and `target` matches SVG parts by their name, so `to_target:"Enter email"` resolves.
- **Wiring counts as done** (`dragCheck`): a drag that adds a connector (`path`/`line`/`polyline`) to the SVG it started in reports "the drawing gained 1 connector line" instead of failing with "nothing moved".
- **Relative drags are checked before input**: a `to_dx`/`to_dy` that ends outside the viewport is refused with the allowed range, instead of pressing and dragging off-screen.
- **Expert for map/pin spots** (`prompt.js`, `CONSULT_SYSTEM`): with consult on and a seeing expert, the prompt says to consult with `last_view:true` for a spot's pixel (x, y), then click with `space:"image"` and that `view_id`; the expert is told to answer locations in the attached image's own pixels. The `same-page` and `no-change` stall advisories suggest one consult when the expert is on. Other prompt lines were shortened to stay within the 17,100-character budget.

## 1.14.0 (2026-12-05)

Phase 2 of `IMPROVEMENT-PLAN.md`: speed. Not benchmarked yet; the plan's acceptance is 3–5 Medium runs vs 1.13.1 at 115/115.

### Agent behaviour
- **Slow-start resends by request class** (`firstTokenLimit(samples, { images, effort })`, `requestClass` in `llm.js`). First-token baselines are now kept per class (screenshots yes/no × effort), so three fast text-only calls no longer cut a healthy Medium call with screenshots at the 6 s floor. Calls with screenshots have a floor of 15 s + 3 s per image (`SLOW_IMAGE_FLOOR_MS`, `SLOW_PER_IMAGE_MS`). Reasoning that streams only as `reasoning_details` now counts as started. If a resend starts no faster than the wait it cut, the run stops resending. `slow_resends` / `slow_lost_ms` are logged on `end`, and `images` / `slow_resends` on each `llm` entry.
- **Effort only goes up within a run** (`escalateReasoning` in `visual.js`). A new heading no longer drops Auto back to the base effort: 7 of 12 mid-run effort switches had under 50% cache hits. The first heading is now seeded from the initial view, and an h3 (toast, card title) no longer evicts earlier screenshots.
- **Old `reasoning_details` dropped before the user's last turn** (`buildMessages`), like `reasoning_content` already was. Signed/encrypted blocks are kept.
- **Call markup leaked as text** (DSML) is resent at once, and its tokens are counted in the run's cost.
- **Next step's heading caught after Submit** (`headingWait` in `content.js`). After a click on a button/link named submit/next/continue/check/done/finish/verify/confirm/save whose settle saw no heading change, the page is watched up to 1.2 s more (stopping after 300 ms with no DOM changes). If a visible h1/h2 changes, the result gets the "Page context after major update" snapshot, saving the read_page round seen after 5–7 of 7 Submits per run.
- **Canvas/SVG views attached when one appears** (`surfaceShot` in `tools.js`, `surfaceAppeared` in `content.js`). When a click/type/key/batch/navigate/tab_switch/select_option result shows a new canvas or SVG line and a visible one of at least 300×200 is on screen, one labelled capture is attached (once per surface and heading; not when the result has an image, the model has no vision, or on Canva/Docs). Saves the read_page + screenshot pair that opened each visual task.
- **`read_page` doesn't wait on finished pages** (`ready()` in `content.js`). A loaded page (`readyState` complete, not `aria-busy`) with text, or with a form field or canvas, gets a 60/300 ms settle instead of 120/1000 ms plus up to 2.5 s waiting for text. Loading and busy pages keep the full wait.
- **One page call per action report** (`changeReport` replaces `changes` + `changedContext` in `settleAfter`).
- **`type` into an empty field** skips the reselect + select-all keystroke (the read-back still checks the value).
- **`tab_switch` returns the tab's content** (same bounded snapshot as navigation), so no read_page round after switching.

### Changed
- The side panel writes streamed reasoning once per frame (was every delta) and runs the background field at ~12 fps during runs (was 30), leaving the thread to streaming and screenshot encoding.

## 1.13.2 (2026-12-05)

Phase 1 of `IMPROVEMENT-PLAN.md`: correctness fixes. Not benchmarked yet.

### Agent behaviour
- **Filler arguments dropped** (`stripPlaceholders` in `normalize`, `tools.js`). Constrained decoders (Wafer, InferenceNet) fill unused fields with zero values. Blank `ref`/`target`/`near`/`selector`/`to_ref`/`to_target`/`to_near`/`space`/`view`, `view_id:0`, `nth:0`, all-zero `region`, empty `points`/`paths`, `x:0,y:0` beside a named element, `to_x:0,to_y:0` beside `to_ref`/`to_target`, and `to_dx:0,to_dy:0` beside another destination are now removed before anything reads them. `click({ref:<canvas>, x:0, y:0})` no longer clicks the top-left corner, an empty `to_target` no longer hides `to_x/to_y`, and batch steps with 0,0 filler are no longer refused as "coordinates".
- **x/y outside a surface ref is refused** (`aim()` in `content.js`) before any input, instead of clicking wherever the point lands.
- **Fast navigations are detected** (`navStartedSince`, `tools.js`). A navigation that started and reached DOMContentLoaded during the click's settle used to return a plain "Clicked …" with stale refs. Now any main-frame navigation that began after the action started counts (aborted ones, such as downloads, don't), so the result says "Page navigated" with a fresh snapshot. Click bursts also stop between points when the page navigates.
- **Stall watcher: unknown is not "no change"** (`changedSomething` in `stall.js` now returns true/false/null). `view:"none"` drags, `pixel_changed: null` clicks and batches without a reported diff no longer add up to a `no-change` advisory. Running tools are tracked per call, so a parallel call no longer resets another's clock, and approval waits never count as slow. Removed the unused `slow()` timer check.
- **`batch` keeps dialogs as dialogs.** A step that opens a confirm/prompt now ends the batch with `DIALOG_OPEN` (not counted as a failure), lists the steps that ran, and points at `dialog` instead of "Read the page".
- **New tabs are the agent's only if it opened them** (`afterAction`): a tab with an opener must have been opened by the acting tab; tabs with no opener still count if they are in the agent's window.
- **Consult** (`consult.js`): expert captures no longer use slots in the agent's 8-view registry or consume the red-ring click marks (`captureView({register:false})`). Under Auto the agent's `effort` is honoured; an explicit user setting is a floor the agent can raise but not lower. Only calls that return an answer use up the per-run budget. `max_tokens` follows the expert model's limit (up to 16k, was a flat 8192), so reasoning models stop returning empty answers. A provider's `Retry-After` is honoured (up to 15 s).
- **Drags skip cosmetic waits** (`GLIDE_WAIT_MAX` 60 ms; was the full 260–480 ms ghost-cursor glide before every press, Chrome and Firefox). With the overlay off, no cursor script calls are made during the drag; with it on, cursor updates are capped at ~30/s. Internal page calls (`cursorTo`, `quiet`, `changes`, `capturePrep`, `paintSettle`) no longer raise the overlay pill.
- **Keys:** Alt+letter no longer also types the letter. On macOS, Meta+Backspace and Meta+Arrow keys (with and without Shift) now run their editing commands.
- **Slow XHR URLs** that time out settling are now ignored for 60 s on that document only (were ignored for the rest of the session).

### Fixed
- Approval prompts with coordinate clicks (`riskOf`) looked at a wrapper object instead of the element under the point.
- Drag cleanup (mouse release, drag interception off) is still sent when a dialog opens mid-drag.
- Clearing a blocking alert could report failure; without trusted input the debugger attached for it is detached again.
- A stream that dropped after some actions ran now keeps their screenshots in history and finishes the reply on screen, as a steered reply already did.
- A second Enter while a run was starting could start an overlapping run; a new run now waits for the last run's debugger detach. Closing the panel mid-run stops it and detaches.
- Stop now ends Canva and Docs pack waits at once (they used their own non-abortable sleep; `canva_download` could poll for 90 s).
- Per-tab state (dialogs, click marks, slow URLs) is dropped when a tab closes.
- Image-space coordinates are rounded to 0.1 CSS px ("Dragged (1017.98, …)", not 13 decimals).

## 1.13.1 (2026-12-05)

### Agent behaviour
- **Price cap base changed** (`priceCap` in `backends.js`, `PRICE_CAP_FACTOR` 2 → 1.5). 1.13.0 capped at 2× the catalog price, but the catalog shows the *cheapest* host, which for `deepseek-v4.1-flash-1017` is a host with 0% uptime, so every call failed and retried. The cap is now 1.5× the median price of the model's hosts with ≥90% uptime (from OpenRouter's public `/models/{id}/endpoints`, fetched once per model at run start). Too few hosts or a failed lookup means no cap.
- If a capped call fails twice, or OpenRouter reports no endpoints, the cap is dropped for the rest of the run.

## 1.13.0 (2026-12-05)

### Agent behaviour
- **OpenRouter price cap, on by default** (`capPrice` in `DEFAULTS`). Requests now send `provider.max_price`, so `sort: 'latency'` (Fastest providers) can no longer land on a very fast host that charges many times the usual price (runs that should cost $0.03–0.05 were costing $0.50–0.75). Models with no catalog price are left uncapped. If OpenRouter reports no endpoints within the cap, the cap is dropped for the rest of that run and the call is resent, so a run never fails because of it.

### Added
- **Block pricey providers** switch in Settings (on by default, also for existing installs).

## 1.12.0 (2026-12-05)

### Agent behaviour
- **Default model** `claude-haiku-5.5` → `deepseek/deepseek-v4.1-flash-1017` (OpenRouter) in `DEFAULTS` in `sidepanel.js`. Applies to new installs and settings with no saved model; existing saved choices are untouched.

## 1.11.1 (2026-12-05)

### Agent behaviour
- **`drag` drop position key (`to_position` → `where`) & stray destination coords:** `to_position` sorted before `to_ref`/`to_target`, so Wafer's strict-alphabetical grammar blocked it after `to_ref` and caused models to emit stray `to_y` (4 failed drags on Rank by value in a 1.11.0 run). Renamed `to_position` → `where` (sorts last, after `to_ref`/`to_target`/`view`, with `normalize` still accepting `to_position`), and `prepareDrag` now drops incomplete stray `to_x`/`to_y` when `to_ref`/`to_target` is already present.
- **`click` with canvas/SVG `ref` + `x`/`y` and red-ring accuracy:** `aim()` in `content.js` now honors explicit `x`/`y` when paired with an opaque canvas/SVG `ref` instead of silently clicking the surface center, and `tools.js` only records the red click ring (`noteClick`) when the click actually targeted coordinates (fixing both the 10-round Drop a pin stall where `click({ref:"e91",x,y})` clicked canvas center while drawing a fake red ring at `(x,y)`, and bogus `(0,0)` rings on DOM buttons).
- **Clearer `batch` / `drag` separation:** tool descriptions now explicitly note that canvas/SVG coordinate drags cannot go in `batch` and intermediate known-endpoint drags can pass `view:"none"`.

## 1.11.0 (2026-12-04)

### Agent behaviour
- **Constrained-grammar-safe schemas for `batch`, `drag` and `scroll`:** providers enforcing strict alphabetical JSON-schema property order on large tool schemas (observed on OpenRouter/Wafer with `deepseek/deepseek-v4.1-flash-1017`, causing 12 of 14 failed tool calls and 3 wasted scrolls in a Medium run) blocked or mangled parameters whose natural order inverted alphabetical order (`tool` #26/27 before `ref`/`repeat` in `batch`; `x`/`y` after `to_x`/`to_y`/`dx`/`dy` and `ref` after `dx`/`dy` in `drag`; `ref` after `find` in `scroll`).
  - `batch`: renamed step discriminator `tool` → `action` (sorts first alphabetically), renamed `dx`/`dy` → `to_dx`/`to_dy`, consolidated `find` into `text`, and set `additionalProperties: false` so constrained decoders stay on real schema keys instead of hallucinating `refCode`/`valueCode`/`repeat_nth`. `planBatch` still accepts legacy `tool`/`op`/`name`.
  - `drag`: renamed `x`/`y` → `start_x`/`start_y` and `dx`/`dy` → `to_dx`/`to_dy` so `ref`/`space`/`start_x`/`start_y` sort before every destination key (`to_dx`/`to_dy`/`to_ref`/`to_target`/`to_x`/`to_y`). `normalize` still accepts `x`/`y`, `from_x`/`from_y`, `from`/`to`, and `dx`/`dy`.
  - `scroll`: renamed `find` → `text` so `ref`/`space` sort before `text` (`normalize` still accepts `find`/`query`).
- **Explicit start coordinates win over surface `ref` on `drag`:** `dragEnds` in `content.js` now starts at `(x, y)` when explicit start coordinates are passed alongside a canvas/SVG `ref`, instead of silently dragging from the surface center.
- **`scroll` container fallback and hint:** `scroll({ ref, target })` with a distinct `target` string and no `direction` now searches for `target` inside container `ref` instead of silently calling `scrollIntoView`; bare `scroll({ ref })` on a scrollable container now hints to pass `direction` or `text:"..."`.
- **`consult` & `screenshot` cleanup:** blank string `ref`/`target`/`selector` fields (e.g. `selector: ""`) are stripped before checking mutual exclusion with `region`, bare refs passed in `target` (e.g. `"e398"`) are promoted to `ref`, and the prompt/schema highlight `last_view:true` for reusing a captured screenshot.

## 1.10.2 (2026-12-04)

### Fixed
- Composer row: when the model name was long, the tab chip (globe, `BG` badge, pin button) got squeezed to nothing and drew on top of the model picker. The tab chip now keeps its icon and badge whole, and when a background tab is showing on a narrow panel, the access mode and effort tag shrink to icons so the model name keeps its room.

## 1.10.1 (2026-12-04)

### Changed
- Removed the automatic "Stuck?" / Steer prompt banner above the composer; internal stall advisories to the model and manual mid-run steering via the composer remain active.

## 1.10.0 (2026-12-04)

### Agent behaviour
- **Tighter screenshot retention & non-visual eviction:** `KEEP_IMG` [3,2,0,0] → [2,1,0,0], `IMG_STEP` [5,4,2,1] → [3,2,2,1] (keeps 2–4 screenshots instead of 3–7). Moving to a new non-visual heading raises `imgFloor` in `sidepanel.js` so stale screenshots from finished visual tasks are dropped immediately instead of adding ~2s TTFT to every subsequent DOM call.
- **No accidental screenshots on DOM page scrolls:** `scroll()` in `content.js` only treats a scroll as a canvas surface scroll when explicit `x`/`y` are given or the DOM scroller did not move, avoiding extra full screenshots when scrolling a page that happens to contain a canvas/SVG at viewport center.
- **Direct image-space coordinates & cleaner captures:** removed the 11px yellow CSS grid overlay on full screenshots (`drawAids` still rings the last coordinate click). Screenshot captions and the system prompt now direct models to pass `space:"image"` + `view_id` directly instead of manually scaling; `validateViewArgs` infers `space:"image"` when `view_id` is paired with coordinates, and `OFF_SCREEN` CSS errors suggest `space:"image"` + `view_id` when the point fits inside the retained image.
- **Interactive SVG controls & single-character text in snapshots:** `content.js` now exposes up to 80 visible ARIA-labeled/interactive descendants (`[aria-label]`, `[role]`, `[tabindex]`, `a[href]`) inside standalone `<svg>` elements (with `textContent` fallback in `nameOf`), and keeps single alphanumeric characters (`0`–`9`, `A`–`Z`, e.g. stepper counts) instead of dropping `txt.length <= 1`.
- **Harder `consult` adherence & consistent image captions:** `consult` results now append a direct-use reminder (`Act on this answer directly — do not re-count, re-derive, or re-consult unless the page rejects it`), and `last_view:true` forwards the retained screenshot's crop/dimension caption so the expert never mixes image-pixel and page-CSS coordinate frames.
- **More accurate `pixel_changed` for thin strokes:** `pixelEvidence` compares at up to 480px width (was 320px) with threshold `fraction > 0.004 || (fraction > 0.0015 && mean > 0.45)` (was `0.02` / `0.005 & mean > 2`), eliminating false `pixel_changed=false` alarms on thin SVG/canvas lines.
- **Compact `batch` results:** intermediate batch steps suppress `Page context after major update` (emitting one up-to-date delta snapshot at the end if any step caused a major DOM swap) and keep only the final `List order (top to bottom)` across multiple sortable drags.
- **Prompt & tool schema tuning:** system prompt notes that `·off` controls auto-scroll on `click`/`type` (staying under the 17,100-char budget), and repeated shared tool parameter descriptions (`ref`, `target`, `near`, `nth`, `tab_id`, `space`, `view_id`, `view`) were trimmed.

## 1.9.1 (2026-12-01)

### Agent behaviour
- **`batch` steps declare every argument.** The step schema now lists ref, target, value, text, keys, to_ref and the rest, not just `tool`. In the first 1.9.0 run, all 10 batch calls arrived as `{"actions":[{"tool":"click"}]}` even though the model wrote 57–430 output tokens for each. The provider apparently rebuilds arguments from the schema and drops undeclared keys. Every batch failed before running, and the model fell back to single calls.
- A batch step missing its arguments now shows what arrived and the shape it should take.

Measured (1.9.0, before this fix): Medium 100%, 04:09, 74 rounds, 0 working batches. "Drop a pin" (24 rounds, 102s) and "Wire the flowchart" (13 rounds, 50s) took 152s of the 256s, and both are coordinate work that `batch` doesn't take.

## 1.9.0 (2026-12-01)

### Agent behaviour
- **New `batch` tool** (`batch.js`): 2–20 actions in one call. Allowed: click, type, key, select_option, drag, scroll, hover, wait.
  - Every ref is checked against the page before anything runs.
  - Stops at the first failure, reporting how many ran. Also stops when the page navigates, opens a tab or opens a dialog.
  - Only the last step returns a view. Coordinates, menus and navigation stay single calls.
  - Why: in every logged Medium run, DeepSeek V4.1 Flash made exactly one tool call per reply (0 of 90 replies at Minimal/Low batched; 95 of 993 at Medium). About 20 of the 63 rounds in the Dec 1 04:35 run aimed at controls already on screen. crazyAgent's `browser_batch` is the model.
- **System prompt:**
  - The speed rule now asks for one `batch` call with an example, instead of "several tool calls in one response".
  - New waiting rule: wait on text or a selector instead of a fixed time. Use a fixed wait only for a duration the page shows, and allow for videos pausing.
  - `get_text` added to the list of things not to re-check after each step.
  - Net prompt growth stays under the 17,100-character budget.
- **Fixed waits over 8s need `reason`** (`FIXED_WAIT_FREE`). Without one, the wait is refused with a pointer to text or selector waits. Logged runs had 8–20s "just in case" waits after a failed Docs read and while an image generated.
- **Tool calls written as text are retried.** A reply with no tool call whose text is DeepSeek call markup (`<｜DSML｜invoke …>`) is no longer taken as the final answer: the reply is retried and the markup is hidden from the chat. Uses crazyAgent's `isLeakedToolCallText` rule.

Not yet measured on the Medium benchmark.

## 1.8.2 (2026-12-01)

### Agent behaviour
- **Slow-start resend:** a reply that hasn't started streaming after 3× the run's median wait for the first token (6–60s, after 3 samples) is cut and resent, twice at most. It doesn't count against the run's retries. Under review: in a 1.8.1-tree run on Dec 1 it fired 5 times on 3 calls and the resent replies still took 11–25s to start (about 107s lost).
- **Screenshots in history:** fewer old screenshots are kept in each request (`KEEP_IMG` [4,2,0,0] → [3,2,0,0], `IMG_STEP` [12,4,2,1] → [5,4,2,1]). Some providers reprocess every image on each call even on a cache hit.
- **Stall watcher:** up to 4 advisories per run, 90s apart (was 2, 3 minutes apart). It now also flags edit/undo and screenshot loops ("thrash"), and every advisory names the calls being repeated.
- **Monitored mode:** the prompt says the user is watching. When the agent starts working in another tab, that tab is brought to the front.
- Clicking a disabled control now fails with a clear error instead of appearing to work.
- Long single-line text (such as URLs) is inserted in bulk, then its last character is typed as a real key, so validators that wait for keyup enable Submit.

### Added
- Slash command menu: type `/` in the composer for `/new`, `/model`, `/pin`, `/unpin`, `/rules`, `/mode`, `/history`, `/export` and `/settings`. ↑↓ choose, ⏎ or Tab run, Esc closes it.
- Messages queued while the agent works each get their own row, with Edit (back into the composer) and Remove. They still all go in together at the next step.
- The version that ran shows at the end of each run's line in the chat and is logged on the run's `end` entry (it was already on `run`).
- Run totals track provider generation speed and wait for the first token, plus spend per provider.

### Fixed
- Google Docs:
  - Editing an existing link fills the Link field and clicks Apply.
  - Exports back off on HTTP 429.
  - A posted comment's reply box is no longer mistaken for an unposted draft.
  - More of Docs' error banners are detected.

## 1.8.1 and earlier

Not recorded here; see `git log`. Known differences from 1.7.0 that affect the Medium benchmark:
- `surface_inspect`, `drag_paths` and `reorder` are off by default (`DISABLED_TOOLS` in `tools.js`, Nov 22).
- 1.8.0 added the system prompt rule against altering the page's DOM, CSS or zoom, and the rule that the agent must consult the expert on visual and quiz-style questions.
