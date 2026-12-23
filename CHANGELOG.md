# Changelog

Every version bump gets an entry here; see [`AGENTS.md`](AGENTS.md). Newest first. Changes that can affect benchmark speed or accuracy go under **Agent behaviour**.

## 1.39.0 (2026-12-23)

### Added
- **Voice input types as you speak.** Words go straight into the message box as you say them and are corrected in place as the browser changes its mind. Each new word fades in, and words that may still change stay grey until they settle. Pressing send mid-sentence sends what's shown and stops listening.
- **Drop files onto the panel.** Dragging files over it shows a "Drop to attach" hint.
- **Cookie banners inside other sites' frames.** TrustArc's "Manage Preferences" pop-ups and other banners that load in a separate frame are found and dismissed.
- The agent can look inside submenus for a menu item, and it replies to Google Docs comments whose draft never posted.

### Changed
- **A new History list.** Each row has the provider icon, the title over the model's full name, and the time, duration and cost in a column on the right. The step count, model ID, first message and full date are in the row's tooltip. Star, more and delete appear on hover instead of taking space, which was cutting the text off.
- The model chip in the message box drops the provider name already shown by its icon when space is tight ("Opus 5.6" instead of "Claude Opus 5.6").
- **Hard questions go to the expert first.** A question that has to be worked out is sent to the expert before the agent tries it. Counting things in a picture goes to an expert that can see it, because the agent kept mislabelling similar shapes.
- **Faster and cheaper runs.** OpenRouter hosts are picked by how long a whole round takes, not just the first word. Old screenshots are dropped sooner and old tool results are trimmed less often where cached reads are cheap. A run on a Google Doc starts from its text instead of a screenshot. Writing tasks send fewer tool descriptions. In a batch, drawing steps can be followed by other steps such as Submit.
- DeepSeek V4.1 Flash 1017 is the only version of that model offered, and is marked as the pick.

### Fixed
- Opening History or the model picker could scroll the whole panel out of place.
- Screenshot crops measured in a picture's own pixels were read as page pixels, so they missed.
- On Firefox, month and week fields are read and filled correctly, and Home and End keys swallowed by a field are reported.

## 1.38.0 (2026-12-16)

### Added
- **The agent can ask you questions.** When only you can decide something (which size, which account, which of several matches), the agent asks one to four questions with choices to pick from, plus an Other box for your own answer, and waits for you. Pick with a click or the number keys, press Enter to go on, or Skip. Your answers stay in the chat.
- **A new setup.** First-time setup is now six short screens, with dots showing where you are:
  1. Pick a provider from a grid, paste its key and choose a model. On OpenRouter it suggests DeepSeek V4.1 Flash 1017, GPT-6 Luna or Claude Haiku 5.5, or you can type any model ID.
  2. Turn on the expert: a stronger model the agent can ask on hard steps (GPT-6.2 Sol, Claude Opus 5.5 or Gemini 4 Neon on OpenRouter), on the same provider or another.
  3. Spending limits per run and per day, and a time limit per run.
  4. When the agent should ask before acting, and whether to keep it off banking sites and read-only on webmail.
  5. How freely it moves between your tabs.
  6. The keyboard shortcut, what you'll see while it works, and what leaves your device.

  If you close the panel part-way, setup picks up where you left off. Existing users don't see it again.

### Changed
- Questions, Approve / Deny, the spending and time limit's Continue / Stop, and the agent's requests for help now appear in place of the message box instead of inside the chat, so they're always in view. The chat keeps a record of each one and how it ended.
- New installs have the expert turned on in setup. You can switch it off there or in Settings › Expert.

## 1.37.0 (2026-12-16)

### Added
- **Stop and Take over on the page.** The pill at the bottom of the page the agent is working on has Stop and Take over buttons. Take over pauses the agent so you can log in, solve a captcha or make a choice yourself; Continue lets it carry on, and it looks at the page again first. The panel has a Take over button too.
- YouTube transcripts: the agent can read a video's transcript from the page when the captions can't be fetched directly.
- Google Sheets: whole-column and whole-row ranges (`A:C`, `2:5`), named ranges, and reading formulas.
- Google Docs: the agent reads and checks the tab you have open, and can still read part of a document whose owner has turned off downloads.
- Long tables that only draw the rows in view can be read in full: the agent scrolls through them and says if any rows are missing.
- The agent can upload a file to a site that only takes files dropped on an area.
- Import chats from TuffAgent's own JSON exports (History, or Settings › Data).
- Editing a message, or running it again, keeps the earlier versions. Switch between them with ‹ 2/3 › under the message.
- Dragging files over the panel shows where they'll go.

### Changed
- The agent no longer gets blocked for repeating a step that keeps working, like scrolling or pressing Next a fourth time.
- Tasks on a tab you aren't looking at run much faster: reading such a page is about 8 times quicker, clicking about 3 times.
- With "Ask before acting" on, the agent also asks before pressing Enter or Space on a pay, send or delete button.
- Site rules now apply inside embedded frames and to every redirect when the agent reads a page in the background.
- Long chats save much faster, and searching earlier chats is quicker. Existing chats are converted in the background the first time the panel opens; earlier versions of TuffAgent can't fully read them afterwards.
- Images in answers load only when you click them.
- The privacy policy and the Sync settings note now say that sync is on by default and what it covers, and that the agent can send earlier chats and your clipboard to the model when a task needs them.
- The pill on the page no longer has a blurred glow around it.

### Fixed
- Chat exports no longer include MCP tokens, custom addresses or your form-fill profile.
- A chat running in another window shows as running there instead of offering Resume.
- Running JavaScript on a slow page no longer runs it twice.
- Waiting while a page changes to another page no longer hangs for 20 seconds.
- Reading a tab right after opening it reads the new tab, not the old one.
- Leaving a page with unsaved changes reports the page's warning at once.
- Google Sheets' final check works, and writes are checked cell by cell before being called verified.
- Text in angle brackets is kept when pasting into Google Docs, consecutive lines stay separate paragraphs, and links show their real addresses.
- Scrolling picks the part of the page that can actually move that way, instead of a carousel.
- Waiting for an element counts it only once it's shown.
- Enter in a form behaves the way the browser does, including with a disabled submit button.
- When a Home or End key press didn't move the cursor in a text field, the agent now notices.
- Editing a sent message keeps what you were typing; steering messages keep their images and @tab mentions.
- An error on the first request keeps its Retry button when you reopen the chat.
- Links with parentheses in answers stay whole.
- The edit bar and the message being edited look right again.

## 1.36.1 (2026-12-14)

### Added
- Setup has a switch to let the agent ask an expert model on hard steps.

### Changed
- New defaults for new installs: no step limit (turn it on in Settings and 300 is already filled in), spending caps of $0.50 a run and $5 a day, up to 10 expert calls a run, and Sync settings on. If you already use TuffAgent, your settings stay as they are.

### Fixed
- Changing a setting, like clicking a number's arrows or flipping a switch, no longer scrolls Settings back to the top.

## 1.36.0 (2026-12-14)

### Added
- Talk to TuffAgent: a microphone button in the message box, where the browser supports speech recognition.
- Connect MCP servers in Settings › Agent, and the agent can use their tools.
- TuffAgent can search your earlier chats, not just your browsing history.
- An optional notification when a task finishes or needs you.
- Sync settings (off by default): your preferences follow you to your other browsers. Keys and models stay on each device.
- After you connect a provider, TuffAgent offers its suggested site rules once.

### Changed
- When the agent is about to type or send text it read on one site into another site, it asks first (in the "Risky" and "All" approval modes).
- Scanned PDFs you attach can now be read: the agent sees their pages as pictures.
- Dragging a map or canvas works better: the agent knows which way the view moves.
- Cookie banners shown inside a frame from another site are dismissed automatically.

### Fixed
- Two TuffAgent panels open in two windows no longer overwrite each other's settings or chats, or fight over the same tab.

## 1.35.0 (2026-12-13)

Closed three engine known limits (shadow-root tooltips, frame refs for `upload`/`reorder`, and cross-origin `wait stable`) plus three panel items from `TODO.md` (A8, G4, G5). No live model runs were made.

### Agent behaviour
- **Shadow-root tooltips on hover (`content.js`):** `lateChanges()` now observes all known shadow roots via `observeAll` (and adopts newly added shadow roots) instead of only `document.documentElement`; `reveal()` resolves `aria-controls`/`aria-describedby` inside the element's shadow root and notices `aria-hidden`, `data-state`, `opacity: 0`, and tooltip class reveals; `plainText()` traverses shadow roots and slots; `titleTip()` crosses shadow host boundaries; and `toggle` listeners attach to live shadow roots during `begin()`.
- **`upload` and `reorder` take frame refs (`frames.js`, `tools.js`):** added `FR.placeList` so `reorder` validates that all desired-order refs belong to one document/frame and routes `reorderPlan`/`reorderStatus` there; `upload` now routes through `FR.place`, supporting synthetic attachment (`content`+`filename`, `output_file`, `user_file`) in cross-origin frames and trying isolated-world DevTools resolution for Chrome disk-path uploads.
- **`wait stable` across cross-origin frames (`tools.js`):** `waitStable` now watches live cross-origin frames alongside the top page when `FR.live(id)` is non-empty, merging streaming activity, busy signals, and `arrived()` output across frames (zero overhead on pages without cross-origin frames).

### Added
- **Math and images in answers (`md.js`, `sidepanel.css`, G4):** answers now render safe Markdown images (`http(s)` and raster base64 `data:image/*` with `loading="lazy"` and `referrerpolicy="no-referrer"`, rejecting `javascript:`/`svg`) and dependency-free inline (`$...$`, `\(...\)`) and display (`$$...$$`, `\[...\]`) TeX math (fractions, roots, superscripts/subscripts, Greek symbols, operators) with currency-safe heuristics and full `MdStream` streaming equivalence.
- **Reopened chat thumbnails (`chats.js`, `sidepanel.js`, A8):** tool steps with screenshots asynchronously save a downscaled JPEG thumbnail (`<= 320px`, capped at `MAX_SAVED_THUMBS = 24` per chat in `slimMessagesForStorage`, stripped from exports and never sent to models) so reopened chats keep clickable previews inside step details.
- **Virtualized long-chat replay (`chats.js`, `sidepanel.js`, `sidepanel.css`, G5):** `replay()` now mounts only the recent tail window (`replaySlices`/`replayWindowStart`) upfront and prepends earlier slices on scroll-near-top or "Show earlier" click while preserving scroll position.

### Fixed
- **Tests (`test/frames.test.mjs`, `test/panel-ui.test.mjs`, `test/panelperf.test.mjs`, `test/widgets.html`, `test/widgets-checks.js`):** added unit coverage for `upload`/`reorder` frame refs, cross-origin `wait stable`, markdown math/images + streaming equivalence, thumbnail storage slimming, and virtualized replay windowing, plus a shadow-root delayed tooltip fixture check.

## 1.34.12 (2026-12-13)

More engine correctness and speed items from `TODO.md` (2.9, 3.2, 3.8, Phase 4 Docs, Canva read cache, F4). No live model runs were made.

### Agent behaviour
- **`scroll(find)` through snapshot deltas & container-only centering (`content.js`, `tools.js`):** `scrollFind` now returns its viewport snapshot separately to `tools.js` so "On screen now" goes through `deltaSnapshot` (`scroll:viewport`), avoiding repeated unchanged lines on follow-up scroll finds; when centering a match inside an inner scroll container, adjusts only that container's `scrollTop`/`scrollLeft` instead of calling `scrollIntoView` (which could shift the outer page and unmount virtualized rows).
- **Large visible SVGs as surfaces (`content.js`):** `isSvgSurface` now recognizes any large (`>= 100×100`), visible, non-`aria-hidden` `<svg>` in `surfaceOf`, `snapshot`, `surfaceTarget`, and `dragEnds`, without requiring `role="img"`.
- **Google Docs verification (`sites/gdocs.js`):** `gdocs_image` now compares the Width box readback against the requested width (throwing if off by more than `max(0.05in, 3%)`); `gdocs_mode` compares the toolbar mode against the requested mode, retrying once before throwing on mismatch; `exportDoc` tracks monotonic edit/saved versions (`editVer`/`savedVer`) and automatically waits on `saved()` when an edit occurred before exporting.
- **Canva per-operation read cache (`sites/canva.js`):** `design()` now caches `pageDesign` within a single `canva.exec` call, invalidates on every click/key/input/mutating tool call, and clears in `finally` so stale state never crosses model turns.
- **Stale-view tolerance for click bursts & coordinate drags (`tools.js`):** extended `keepStaleView` (`staleButUnchanged`) from single coordinate clicks to coordinate click bursts (`clickBurst`), coordinate drags (`prepareDrag`), and drag path bursts (`dragPathBurst`), checking the pixels around every target/endpoint before proceeding.

### Fixed
- **Tests (`test/engine-hardening.test.mjs`, `test/canva-pack.test.mjs`, `test/gdocs-gaps.test.mjs`):** added unit coverage for `scroll(find)` snapshot deltas, F4 stale-view bursts/drags, Canva per-operation read caching, `gdocs_mode` verification, `gdocs_image` width readback verification, and `exportDoc` waiting while saving.

## 1.34.11 (2026-12-13)

Engine reliability, round-trip, and log-analyzer work from `TODO.md`. No live model runs were made.

### Agent behaviour
- **Menu round trips & Docs pack waits (`content.js`, `tools.js`, `sites/gdocs.js`):** `menuHas` now returns the located item point instead of a boolean so `menu` reuses it on the next step without a second `menuFind` call or extra wait; replaced 28 discarded `settle` calls in `sites/gdocs.js` with `quiet` to avoid building unused DOM change diffs.
- **Rich-editor typing verification (`tools.js`, `content.js`):** `typeRich` now compares the full typed text (up to 18k chars via `editorText(max)`) instead of only the last line, catching dropped earlier lines.
- **Cached thumbnails for pixel evidence (`tools.js`):** full-frame captures now keep a small decoded RGBA thumbnail (`<= 480px` wide) on the `ViewRegistry` entry so `pixelEvidence` compares pixels directly without decoding two JPEGs per spatial action.
- **Bounded CDP commands (`tools.js`):** `cdpCall` now bounds normal DevTools commands (`CDP_TIMEOUT_MS = 10000`) instead of only cleanup calls, rejecting with a descriptive timeout error if a tab or renderer hangs.
- **Fallback capture viewport re-measure (`tools.js`):** when `captureVisibleTab` fails and falls back to CDP `Page.captureScreenshot`, `captureView` now settles and re-measures `viewMeta` (updating viewport, scroll, layout, and crop bounds) if attaching the debugger just showed Chrome's debugging bar.
- **Idle debugger detach (`tools.js`, `sidepanel.js`):** normal completed runs on Chrome now detach the debugger after `IDLE_DETACH_MS` (30s) via `scheduleIdleDetach` instead of immediately at the end of every run, avoiding repeated attach/infobar overhead on follow-up turns (`cancelIdleDetach` runs on new runs/CDP calls; Stop, disabling Trusted Input, and `pagehide` still detach immediately).

### Fixed
- **Log analyzer pairing & C6 metric (`sidepanel.js`, `scripts/analyze-log.mjs`):** `llm` and `retry` log events now record a stable `call_id`, `msg_count`, `img_floor`, and `failed_attempts`, and assistant messages stamp `_callId` (and `_partial` on dropped-stream partial commits). `scripts/analyze-log.mjs` pairs by `call_id` (falling back to `msg_count` for spliced final checks and index matching for older exports), honors `img_floor`, totals failed attempts, and reports C6 round-1 page re-reads.
- **Tests (`test/engine-hardening.test.mjs`):** added unit coverage for the navigation epoch (plan 1.2), unregistered consult captures not consuming view slots (plan 1.8), `menuHas` point reuse, `typeRich` full-content verification, thumbnail-backed `pixelEvidence`, `CDP_TIMEOUT_MS` timeouts, fallback capture viewport re-measurement, idle detach scheduling/cancellation, and `analyze-log.mjs` pairing + C6 reporting.
- **Docs (`TODO.md`, `DONE.md`, `HANDOFF.md`, `docs/STATUS.md`, `CHANGELOG.md`):** audited all 9 open-status checklist items against the code, updated stale version/status notes, and fixed broken links to the removed `TUFF>CRAZY.md`.

## 1.34.10 (2026-12-12)

### Changed
- Extension and store icons now have rounded corners (22.5% radius, transparent outside).

## 1.34.9 (2026-12-12)

### Changed
- Extension icons (`icons/16|32|48|128.png`) and the Chrome Web Store icon now use the current `favicon.png` artwork instead of the outdated mark.

## 1.34.8 (2026-12-12)

### Fixed
- When `tab.favIconUrl` isn't provided, tab mention pills, the `@` tab picker, and the locked-tab chip now read each open tab's actual `<link rel*="icon">` URL via `chrome.scripting.executeScript` (cached per tab+URL) and also try `/favicon.svg`, so apps with hashed/CDN/custom icon paths (Discord, Instagram, Google Chat, Home Assistant, etc.) show their real favicons.
- Truncated long tab titles cleanly inside the `@` mention dropdown so they no longer trigger a horizontal scrollbar.

## 1.34.7 (2026-12-12)

### Fixed
- Mentioned tab pills, the `@` tab picker, and the locked-tab chip now fall back to the tab origin's `/favicon.ico`, `/apple-touch-icon.png`, and `/favicon.png` (with `no-referrer`) when `tab.favIconUrl` is absent or fails to load, instead of immediately falling back to the generic tab icon.

## 1.34.6 (2026-12-12)

### Changed
- Settings: shortened the long descriptions across every tab so each row reads in a line or two.
- Settings: the fallback model is now chosen from the model picker (same provider as the main model, with a None option) instead of a cramped text box with the browser's native suggestion list.
- Settings: "OpenRouter routing suffix" is now "Routing", with plain Default / Nitro / Floor options.

## 1.34.5 (2026-12-12)

### Changed
- Hidden the element picker crosshair button in the composer toolbar.

### Fixed
- Moving the cursor to the left of an inline pill now renders the caret cleanly outside the pill (anchored on a zero-width text node with single-press Left/Right navigation across pills and no `position: relative` stacking overlap).

## 1.34.4 (2026-12-12)

### Fixed
- Pressing Backspace/Delete before a leading inline pill (or deleting text/newlines right before a pill) no longer creates an un-deletable blank line above the pill; pill close controls use inline `<span role="button">` and clicking a pill places the caret cleanly before or after it.
- Switching chats or opening a new chat now preserves inline pills in per-chat drafts instead of flattening them into plain text, and persisted storage drafts exclude ephemeral pill labels.

## 1.34.3 (2026-12-12)

### Changed
- Referenced `@` tabs and picked page elements now appear as rounded pills inline with the text inside the composer input (instead of in a separate row above the text), with Backspace/Delete and click-to-remove support.

## 1.34.2 (2026-12-12)

### Changed
- Referenced `@` tabs and picked page elements now appear as chips inside the top of the composer (with tab favicons and element tag/role badges), while attached files remain above the composer.

## 1.34.1 (2026-12-12)

### Fixed
- Attaching a file shows "Attached <name>" instead of "can be uploaded by the agent", and the file's pill says whether the agent can read it or only upload it.
- Toasts with long text wrap into a rounded box (at most 300px wide) instead of a stretched pill.

## 1.34.0 (2026-12-12)

### Agent behaviour
- **Attached PDFs and text files are readable (`tools.js`, `inputs.js`, `sidepanel.js`):** a PDF (or `.csv`, `.json`, `.html` and other text) picked from the paperclip used to be upload-only ("Nothing else reads them"), so the agent asked the user to paste it. Such files are now also offered to `read_context`, which pulls their text out on first read with `pdftext.js` (up to 200 pages, page-marked, capped at `CONTEXT_MAX_CHARS`, prompt tags stripped). Scanned PDFs report that there's no text and ask the user to paste it. `<user_files>` marks which files are readable. `upload` still takes them as before.

### Changed
- The paperclip menu lists a saved file only in the chat it was uploaded in. A pin on each row lists it in every chat's menu; each chat still decides whether to attach it. Files saved before this version start out pinned.
- Deleting a chat deletes the saved files that were uploaded there and never pinned (undo brings them back).

## 1.33.0 (2026-12-11)

Spreadsheet capabilities and form-fill profile from `IMPROVEMENT-PLAN-3.md` (D11, D12, F2). No live model runs were made.

### Agent behaviour
- **Google Sheets site pack (`sites/gsheets.js`, `sites/index.js`, `prompt.js`, `sidepanel.js`):** Chrome automatically loads dedicated Google Sheets tools (`gsheets_read`, `gsheets_write`, `gsheets_format`, `gsheets_sheet`) on `docs.google.com/spreadsheets/*` and `sheets.new`:
  - `gsheets_read` reads cell grids with exact A1 coordinates via Sheets' TSV/CSV export (with transient retry), lists all sheet tabs, shows the Name Box selection and formula bar, supports `sheet`, `range`, `query`, `format`, and runs in `PARALLEL`.
  - `gsheets_write` navigates exact A1 ranges via the DOM Name Box, pastes multi-row tables in one call (`rows` + `start`), updates scattered cells/formulas (`cells`), or clears ranges (`clear_range`), verifying values against the sheet export.
  - `gsheets_format` applies bold, italic, strikethrough, alignment, text wrapping, number formats, or clear formatting to any A1 range.
  - `gsheets_sheet` switches or adds/renames sheet tabs, renames the spreadsheet, and freezes header rows/columns.
  - Registers `finalCheck: gsheets_read(summary)` and adds Google Sheets (`sheets.new`) to Chrome's site-pack discovery hint in `prompt.js`.
- **Excel `.xlsx` export & upload (`xlsx.js`, `outputs.js`, `tools.js`):** `output_file` now generates valid, zero-dependency OOXML `.xlsx` workbooks from CSV, TSV, JSON arrays of objects/arrays, or multi-sheet JSON (`{ sheets: [{ name, rows }] }`), supporting typed numbers, booleans, formulas, styled header rows, in-panel TSV preview, binary download, and `upload({ output_file })` attachment.
- **Form-fill profile (`profile.js`, `sidepanel.js`):** when turned on with non-empty fields, appends a compact `<user_profile>` block to the user's turn (zero system-prompt cost when off or empty).

### Added
- **Settings › Memory › Form-fill profile (`sidepanel.html`, `sidepanel.js`, `sidepanel.css`):** save non-sensitive contact details (name, email, phone, company, job title, website, address) with an on/off toggle; blocks passwords, API keys, card numbers, SSNs, and prompt injections via `memory.js`, and rides along with Settings backup/import/reset.
- Added unit tests for OOXML `.xlsx` generation and `output_file` integration (`test/xlsx.test.mjs`), the Google Sheets site pack (`test/gsheets.test.mjs`), and form-fill profile validation/backup (`test/profile.test.mjs`).

## 1.32.0 (2026-12-11)

Remaining items from `IMPROVEMENT-PLAN-3.md` (A7, B8, D13, F3, G7, G10) and `IMPROVEMENT-PLAN.md` (Phase 1.10, Phase 4). No live model runs were made.

### Agent behaviour
- **YouTube transcripts (`youtube.js`, `reader.js`, `tools.js`):** `get_text` (both on a live YouTube watch/shorts/live tab and via `get_text urls`) now extracts video metadata, description, and timed captions (`ytInitialPlayerResponse` caption tracks, preferring manual over auto-generated and English/requested language, parsing JSON3 and XML/srv3 with entity decoding, grouped into `[M:SS]` lines). Background reads mark YouTube pages as `kind: "youtube"` instead of flagging them as unreadable JavaScript shells.
- **Explicit per-call snapshot context (`tools.js`):** `quickSnapshot`, `afterAction`, `screenAfterMiss`, and `batch` now thread `hooks.view` (`ordinal` / `floor`) explicitly into `deltaSnapshot` so parallel `tab_open` / read calls cannot overwrite each other's trim window.
- **Canva pack verification (`sites/canva.js`):** `canva_read` drops its redundant first `design()` call; `canva_set` tries a unique text match on re-render and reports unverified explicitly when `fill`/`color` cannot be read back or the element was re-rendered; `canva_arrange` checks the actual layer index when a Move button is disabled and fails instead of assuming the element was already at the front or back.
- **Composer `@` tab mentions & page element picker (`inputs.js`, `content.js`, `tools.js`, `sidepanel.js`):** user turns now carry `<referenced_tabs>` (tab id, title, URL) and `<picked_element>` (tag, role, name, CSS selector, text snippet, viewport rect, marked as untrusted page data) when attached from the composer.

### Added
- **Incognito / private window protection (`inputs.js`, `sidepanel.js`):** private windows keep chats, drafts, prompt history, and attached files strictly in memory (never written to `chrome.storage.local`), skip restoring normal chats and post-run memory suggestions, and show a `Private` badge in the header.
- **Settings search (`sidepanel.html`, `sidepanel.js`, `sidepanel.css`):** search across all settings tabs and shortcuts in real time from the top of the Settings sheet.
- **Dynamic site-aware empty-state suggestions (`inputs.js`, `sidepanel.js`):** empty-state suggestions adapt to Google Docs, Google Sheets, Canva, YouTube, GitHub (PRs/issues vs repos), Gmail/Outlook, and PDFs.
- **Composer `@` tab mentions & element picker (`sidepanel.html`, `sidepanel.js`, `content.js`):** type `@` to reference open tabs with keyboard navigation, or click the crosshair button to highlight and attach an element on the active page.

### Changed / Fixed
- Updated `docs/STATUS.md` and the `README.md` version badge to match `manifest.json`.
- Added unit tests for YouTube transcript parsing/reading (`test/youtube.test.mjs`), Canva pack verification (`test/canva-pack.test.mjs`), and incognito/suggestions/`@` mentions/picked elements (`test/inputs.test.mjs`).

## 1.31.2 (2026-12-11)

### Added / Changed / Fixed
- Redesigned the Plan bar above the composer. It's now one line: a progress ring, the current item (cut off with "…" instead of wrapping), the done count and a caret. Blocked items get a "Blocked" label and a red ring. The revision number moved to the tooltip.
- The open checklist no longer strikes through done items. Each row has a status icon and an id column. The current item is highlighted, its note sits on its own line, and the list scrolls to the current item. No change to agent behaviour.

## 1.31.1 (2026-12-11)

### Added / Changed / Fixed
- Unit tests use virtual clocks for Docs polling, browser timeouts, network settling, and consult retry backoff; standalone files run four at a time and slow cases print durations. Full suite: 87–97s → 9.2s, all passing.
- The Docs dead-image regression test accepts the new pasted-block count while retaining its body, image-removal, and recovery-message checks. No change to agent behaviour.

## 1.31.0 (2026-12-11)

Fixes and harness upgrades from the fifth Google Docs run postmortem (1.30.0). No live model runs were made.

### Agent behaviour
- **Paragraph-level formatting guard (`sites/gdocs.js`):** `gdocs_format` (single-call, `dry_run`, and multi-edit `planFormatEdits`) now refuses `style` or `list` when the matched text is only a substring inside a longer paragraph (`!exact`), echoing the full paragraph text and other matches with zero mutations unless `confirm_paragraph: true` is passed; `autoDisambiguate` also prefers standalone exact-paragraph matches for `normal` style.
- **Header/footer-resilient `in:` narrowing (`sites/gdocs.js`):** `matchPlacesDetailed` tracks header/footer/footnote hits separately from body matches so `gdocs_select`/`gdocs_format` with `in:"heading"|"body"|"contents"` narrows against body candidates instead of failing with `"Could not work out where …"` whenever the same text also appears in a header or footer (verifying heading selection via `Styles` when a header match shares Docs' find count); ambiguity among multiple paragraphs of the same `in` kind now refuses cleanly instead of silently picking the first.
- **Duplicate-paragraph & empty-styled-paragraph detection (`sites/gdocs.js`):** `gdocs_write` reports pasted block counts and runs a best-effort duplicate check after multi-block HTML pastes; `gdocs_read` (`summarize`) flags duplicate consecutive paragraphs and empty paragraphs carrying `Title`/`Subtitle`/`Heading` styles under `Worth checking:`, and `gdocs_command` normalizes newly created empty styled paragraphs (`toc`/`hr`/`break` inserts at a heading/subtitle end) back to Normal text (`Meta/Ctrl+Alt+0`).
- **One-call verification & full per-run formatting (`sites/gdocs.js`, `visual.js`, `sidepanel.js`):**
  - Added `gdocs_read format:"verify"` (`claims:[...]`, supporting both structured objects and shorthands like `"Bold: bold"`, `"Blue:#1155cc"`, `"Merged:r4c1-c2"`, `"TOClinks:3"`, `"Suggestions:3"`, `"Comments:2 (1 resolved, 1 open+reply)"`) returning pass/fail per claim plus health warnings.
  - `summarize` and `verifyDocClaims` now resolve inherited CSS properties from tag/class rules (`body`, `p`, `h1`–`h6`, `.title`, `.subtitle`), print explicit point sizes alongside non-Arial fonts (`11pt; Roboto`, `36pt; Playfair Display`), and separate multi-paragraph table cells with ` ⏎ ` instead of gluing text (`Total units ⏎ 59`).
  - `sidepanel.js` tags structured `gdocs_read` (`outline`, `audit`, `pages`, `verify`) results with `_keepCap: 8000` so `buildHistory` (`visual.js`) keeps them intact up to 8,000 chars across trim batches and follow-up turns at `squeeze === 0` (halving at `squeeze === 1`).
- **Atomic `gdocs_table merge`, `gdocs_command` Find & Replace, and `gdocs_share` (`sites/gdocs.js`, `guard.js`):**
  - `gdocs_table action:"merge"` is now idempotent (skips re-merging an already-merged range), retries post-merge export once on transient failure, returns the resulting cell text (flagging combined multi-paragraph cells), and accepts `text` or `cells:[{row,col,text}]` in the same call to rewrite merged multi-paragraph cells atomically; `set` also uses visual-column `vcol` lookup.
  - `gdocs_command` adds atomic Find & Replace (`find`, `replace_with`, optional `match_case`/`replace_all`) reporting exact replacement count and closing the dialog, and falls back directly to `Format › Table › <label>` when menu search omits table commands like `"Merge cells"`.
  - Added `gdocs_share` (`access:"restricted"|"anyone"`, `role:"viewer"|"commenter"|"editor"`) to inspect or update General access and link role directly inside the Share dialog, verifying the actual dialog role before clicking Done (also marked independent in `guard.js`).
- **Docs pack guidance (`sites/gdocs.js`):** `gdocs.prompt` states up front that there is no top-level Table menu, canvas scroll/drag/shift-click are blocked, suggestions/comments/formatting should be verified via `gdocs_read` (`verify`/`audit`) rather than screenshots, and `@mentions` belong in a comment kept open (total system prompt 18,320 / 18,500 chars).

## 1.30.2 (2026-12-11)

### Added / Changed / Fixed
- The Misc setting now controls the collapsed **What changed** list under a run's answer (off by default), not the update note. The “Updated to vX. What’s new” note shows after updates again, as before 1.30.1. No change to agent behaviour.

## 1.30.1 (2026-12-11)

### Added / Changed / Fixed
- New **Misc** tab in Settings. It holds **Show “What’s new” after updates**, which is now **off by default**, so the update note no longer appears at the top of the chat unless you turn it on. No change to agent behaviour.

## 1.30.0 (2026-12-11)

Fixes from the fourth Google Docs run retrospective (1.29.0). No live model runs were made.

### Agent behaviour
- **`gdocs_table` merge selection, `cellSteps`, `docBlocks`, and `mergeCheck` (`sites/gdocs.js`):**
  - `selectRange` no longer presses `ArrowLeft` after `goTo` selects the anchor cell's text (which could step backward into the previous column and merge an entire row, e.g. `12→10` cells on a 2-cell merge); instead it extends directly with `Shift+ArrowRight*(c2-c1)` and retries once from the cell start only if the first attempt leaves the table unchanged or command-disabled.
  - `cellSteps` now counts `firstCellLen + (c2 - c1)` instead of summing every intermediate cell's text length (once Docs enters cell-selection mode, each column is one press).
  - `docBlocks` uses `textOf` (stripping `[a]`/`[1]` comment/footnote markers), skips comment `<div>`s, and records `colspan`, `rowspan`, and 1-based visual column `vcol`.
  - `mergeCheck` looks up cells by `vcol`, never prints a cryptic `"spans ?"` when a cell was absorbed (reports the actual row layout and merged count), never undoes when the export is unavailable, and suggests deleting and rewriting with HTML `colspan`/`rowspan` if merge fails again.
  - `gdocs_table merge`/`unmerge` falls back to `menu(["Format", "Table", "Merge cells"])` when Docs' menu search does not surface the command.
- **Heading/TOC-aware auto-disambiguation & partial multi-edit `gdocs_format` (`sites/gdocs.js`):**
  - `autoDisambiguate` (used by `planFormatEdits` and single-call `gdocs_format` when neither `occurrence` nor `in` is given) skips generated `contents` (TOC) entries when a single non-TOC match exists, prefers headings or standalone exact-paragraph matches for heading/title/subtitle `style`, and prefers `list` items for `checked` toggles, while keeping genuinely ambiguous matches refused.
  - Multi-edit `gdocs_format` now applies all pre-check-valid edits and reports any skipped edits with their exact disambiguation fixes instead of discarding the entire batch when one edit is bad (still fails with zero mutations when all edits fail pre-check).
- **Decoupled independent sibling calls (`guard.js`, `sidepanel.js`):** `isIndependentAfterFailure` allows `gdocs_page_setup`, different-tab calls, and (after zero-side-effect pre-check/validation failures) self-anchored Docs calls (`gdocs_header`, `gdocs_image(before)`, `gdocs_select(page)`, `gdocs_rename(title)`) to run instead of cascading skips; when calls are skipped, the round appends a first-class skipped-call summary line.
- **Menu stray-popup recovery, menubar listing, and Docs menu hints (`content.js`, `tools.js`):** `menuFind` now reports visible `[role=menubar]` items (`Menubar has: …`) alongside any open popup; `menu` dismisses a stray open popup (`Escape`) and retries step 0 once before failing, and adds a `Format › Table` hint when `menu(["Table", …])` misses on Google Docs.
- **Google Docs canvas guard ordering (`tools.js`):** coordinate `drag` on `docs.google.com/document/*` is now refused (`UNSUPPORTED_DOCS_CANVAS_DRAG`) before `prepareDrag` / `STALE_VIEW`, steering straight to `gdocs_select` / `gdocs_table` / `gdocs_image`; failed `click(target: …)` misses on Docs add a hint that document text/cells live on a canvas.
- **Preserved comments, pending suggestions, and PDF report in `gdocs_read` (`sites/gdocs.js`):** `summarize` adds a top-level `Comments & suggestions:` count line in `head` and truncates only the middle paragraph list when over budget so `tail` (unresolved comments + visible suggestion cards) is never chopped off; `gdocs_read format:"audit"` raises its default budget to 28,000 chars and budgets the outline around the PDF report so neither section is lost.

## 1.29.0 (2026-12-11)

Fixes and harness upgrades from the third Google Docs run postmortem (1.28.0). No live model runs were made.

### Agent behaviour
- **Auto-derived checklists (`plan.js`, `sidepanel.js`):** prompts with 4–40 sequentially numbered items (or 4–40 bulleted items paired with a requirement/completion cue like `"done when all N"`) automatically seed `PlanStore` at run start (`seedFromTask`), activate completion nudges once tools run, and tell the model in `<context>` so skipping `checklist` no longer lets premature summaries slip through; calling `checklist({set:[...]})` still replaces it freely.
- **Decoupled read-only calls after failures (`sidepanel.js`, `guard.js`):** read-only calls (`isReadOnlyCall`: `gdocs_read`, `read_page`, `get_text`, `screenshot`, `find` without `reveal`, etc.) now still execute when an earlier sibling tool in the same response failed (unless a page `DIALOG_OPEN` froze the tab), and `gdocs_read` is parallel-safe in `PARALLEL` while remaining sequenced after prior edits.
- **Google Docs find-bar `visibility: hidden` resilience (`sites/gdocs.js`):** `selectMatch` now checks `pageFindBarState()` so it never types into a hidden find bar, falls back to `Edit › Find and replace` via `menu` (without marking the doc as edited), removes the misleading `"click into the document text"` advice, and instructs `navigate(url:"reload")` when Docs' find UI is stuck hidden.
- **Docs circuit-breaker reset & clarity (`guard.js`):** `DOCS_FAILURE_CIRCUIT` now names the paused tool family (`gdocs_write`, `gdocs_format`, `gdocs_table`, `gdocs_page_setup`) and both reset paths; a successful `navigate` (e.g. tab reload) now resets the circuit alongside `gdocs_read`.
- **Whole-document select-all guard (`tools.js`, `sites/gdocs.js`):** `key("Meta+a" / "Control+a")` inside the Docs editor warns about document-wide selection and sets `agent.gdocsSelectAllTab`; `gdocs_format` without `text` then refuses with zero mutations unless `whole_document: true` is passed explicitly.
- **`gdocs_format` upfront pre-check & `dry_run` (`sites/gdocs.js`):** multi-edit `gdocs_format` validates all targets (`planFormatEdits`) against one HTML export before mutating edit 1, failing together on all ambiguous/out-of-range matches with zero changes; `dry_run: true` reports target resolution without editing.
- **Font drift, heading consistency & fragmented-run audit (`sites/gdocs.js`):** `summarize` now prints a document-level `Fonts:` summary line when non-Arial or multiple fonts appear, and automatically flags inconsistent same-level headings and non-body fonts split across non-contiguous runs under `Worth checking:`.
- **One-call `gdocs_read format:"audit"` & `format:"text"` fallback (`sites/gdocs.js`):** new `format: "audit"` combines the full outline (with font/heading flags) and PDF `pages` report (headings per page, TOC page-number checks, header/footer, page numbers) in one call; `format: "text"` waits for `saved` and falls back to HTML-to-plain-text extraction (`htmlToPlainText`) when `/export?format=txt` fails with `Load failed`.
- **PDF equation superscripts & subscripts (`pdftext.js`):** `Layout.add` keeps adjacent smaller raised/lowered scripts on the same baseline line (`E = mc²`, `x₁`) instead of splitting them onto a second line.
- **Paste font feedback & direct version naming (`sites/gdocs.js`):** `gdocs_write` reports `(font at caret: …)` after HTML pastes; `gdocs_rename` accepts `version_name` to open `File › Version history › Name current version`, report any existing name being replaced, save, and verify the dialog closed.
- **Selection keystrokes in stall/grind tracking (`stall.js`, `sidepanel.js`):** `isSelectionKeys` recognizes `Shift+Arrow*` / `Meta+Shift+Arrow*` range-selection chords so they return `null` in `changedSomething` (no false `no-change` stall) and are tracked per call in `grind.selectKeys` with range-selection advice instead of counting `*N` repeats as wasted key nudges.

## 1.28.0 (2026-12-11)

### Agent behaviour
- **Site-pack discovery before navigation (`prompt.js`):** Chrome's base system prompt now notes that opening Google Docs (`docs.new`) or Canva (`canva.com`) automatically loads dedicated editor tools and tells the model to go straight there instead of bypassing them with Apps Script or external workarounds; also drops `(Google Docs etc.)` from the generic rich-editor typing hint on Chrome. Fixes runs started off-site (e.g. from Google Search) detouring to `script.new` because `gdocs_*` tools aren't loaded yet on round 1.
- **`gdocs_image` wrap menu (`sites/gdocs.js`):** skips clicking `Wrap text options` when already `expanded="true"`, waits 1,200 ms with `offscreen: true` and retries once after settling if the floating toolbar shifted after closing the Image options side sheet, re-locates `Wrap text options` before re-opening to confirm `checked` (since wrapping moves the toolbar), skips redundant clicks when already checked, and includes `Already done:` when reporting a wrap-menu failure.

## 1.27.4 (2026-12-11)

### Fixed
- History rows keep the provider icon visible when the panel is narrow. 1.27.3 let the model name shrink to nothing, icon included.

## 1.27.3 (2026-12-11)

### Fixed
- History rows no longer draw the model name over the step count, cost and duration when the panel is narrow. The model name now truncates with an ellipsis and the other details keep their width.

## 1.27.2 (2026-12-11)

Fixes from the second Google Docs run postmortem (1.27.1). No live model runs were made.

### Agent behaviour
- **Google Docs toolbar & custom color dialog (`sites/gdocs.js`):**
  - `clickToolbar` falls back to direct Docs ID / exact `aria-label`/`data-tooltip` lookup (`pageToolbarButton` for `#textColorButton`, `#highlightColorButton`, `#docs-font-family`, `#fontSizeSelect`) and `setColor` includes `menuitem` roles, fixing `"Could not find 'Text color' on screen"` when the button is visible or in overflow.
  - `setColor` checks `"Add a custom color"` / `"Add custom color"` / `pageCustomColorBtn` before `"Custom"`, removes `exact: true` on the `"Hex"` lookup, fixes `pageHexBox` so another visible `[role=dialog]` no longer hides the color-picker input (also matching sibling `"Hex"`/`#` labels, `.docs-material-hsv-color-picker` inputs, 3–6 char hex values, and `activeElement`), and omits `#` for `maxLength === 6` hex inputs.
  - `gdocs_table format` uses `offscreen: true` when locating `"Color"` / `"Cell background color"` in Table options and applies `background` before text formatting per cell so a color-picker failure on cell 1 leaves nothing mutated.
- **Transient Docs export retries (`exportDoc` / `readPdfPages`):** retries `"Load failed"`, `"Failed to fetch"`, `NetworkError`, and `HTTP 5xx` across 3 attempts with backoff (800 ms, 1600 ms) instead of failing on the first hiccup.
- **Google Docs canvas scroll guard (`tools.js`):** refuses `scroll` on `docs.google.com/document/*` when `find` is set, when no `ref`/`target` is given, or when targeting `"Document pages"` (`UNSUPPORTED_DOCS_SCROLL`), steering to `gdocs_select(page: N)` / `gdocs_read(format:"pages")` while leaving dialog/side-sheet scrolling allowed.
- **Clearer feedback on skipped calls, tables, multi-edits, images, and headers:**
  - Skipped calls after an earlier error in a response now read `Skipped (<tool> did NOT run): … Re-issue this call if it is still needed.` ([`sidepanel.js`](sidepanel.js)).
  - `gdocs_read` counts dimensioned images separately from dimensionless equation/unloaded `<img>` tags (`1 image (+ 1 equation/unloaded img)` instead of `2 images`).
  - `gdocs_table delete_table` echoes the deleted table's row 1 and lists remaining tables' dimensions and row 1 headers.
  - `gdocs_format` and `gdocs_write` multi-edit errors list remaining unapplied edit indices/targets.
  - `gdocs_header` presses `Escape` again and focuses the document if the `"Different first page"` header bar remains open.

## 1.27.1 (2026-12-11)

Fixes from a Google Docs run postmortem (1.27.0). No live model runs were made.

### Agent behaviour
- **Google Docs color picker (`setColor` / `gdocs_table format`):** matches palette swatches by rendered RGB and `data-color` in addition to swatch label/hex, looks up `"Add a custom color"` / `"Add custom color"` / `"Custom"`, finds `"Hex color"` / `"Hex"` / dialog hex inputs, accepts `"OK"` or `"Save"`, closes the picker on failure, and validates `gdocs_table` `background` colors before mutating. Fixes 3× `"Could not find \"Custom\" on screen"` failures that tripped `DOCS_FAILURE_CIRCUIT`.
- **`gdocs_image` `width` + `alt`:** keeps the Image options side sheet open between `width` and `alt`, searches for `"Alt text"` with `offscreen: true` so it scrolls into view below `Size & rotation`, focuses the doc before `Meta/Ctrl+Alt+Y`, falls back to `Format › Alt text`, and broadens `pageAltBox` detection.
- **Revision-scoped Docs export cache (`EXPORT_CACHE_TTL_MS` 30 s):** caches clean HTML, text, Markdown, and PDF exports per agent session and invalidates on any Docs edit (`markEdited`), any non-Docs mutating tool (`agent.editSeq`), active `"Saving…"` state, or run reset. PDF export also backs off across 3 tries on HTTP 429.
- **Google Docs canvas clicks:** Shift+coordinate clicks on `docs.google.com/document/*` are refused before input (`UNSUPPORTED_DOCS_CANVAS_CLICK`) and `STALE_VIEW` refusals on Docs steer to `gdocs_select` / `gdocs_table`.
- **Docs readback accuracy:** `gdocs_read format:"pages"` (`pageReport`) preserves original header/footer casing instead of printing lowercased strings; `gdocs_header` reports the actual header/footer text read back and notes case mismatches; `gdocs_read` (`summarize` / `pageReport`) and `gdocs_command` warn on duplicate table-of-contents entries; `gdocs_comment` reports unmatched `@mentions` as plain text.

## 1.27.0 (2026-12-11)

`IMPROVEMENT-PLAN-3.md`, sections A–G and H1/H4. Parts of this were already in the 1.26.0 build, unfinished and not listed there. No live model runs were made. The C4 budget was simulated over all 25 exports and fires only in the 1.25.0 Docs runaway: first note at round 154, firm note at 160. Per-round saves: `bench-panel` long run, 1 run, 0.3–3.3 ms each; loop median 2.6 ms/round.

### Agent behaviour
- **Verification budget** (`converge.js` `CONVERGE`). After the checklist closes, the model gets `verifyBudget` 8 read/check-only rounds. Then a hidden note tells it to answer and list anything unverified, and a firmer note follows after `verifyFirm` 6 more. With open items or no checklist, the budget is `openBudget` 12, counted only after `minEdits` 3 edits. Any edit resets the count. Logged as `converge`.
- **Checklist reminder:** after `PLAN_LIMITS.editsBeforeTick` 6 edits with no checklist change while items are open, the model is asked to tick what's done (`maxTickNudges` 2 per run).
- **Ask before acting** is now Off / Pay, send, delete / Everything, and the default is Pay, send, delete.
  - Migration: a saved `true` becomes Everything; a saved `false` stays Off.
  - Pay, send, delete asks before pay / buy / order / send / post / publish / delete / transfer, Enter in a chat composer or in a form with such a button, `run_js` that submits or writes, and dialogs that warn about something final.
  - Everything adds submit / confirm / continue / save / approve / merge / archive / accept, Enter in any non-search form, downloads, uploads, checkout URLs, and canvas clicks (once per site per run).
- **Typing into password, card or one-time-code fields** asks, unless asking is Off and the user gave the value in chat.
- **`upload` no longer takes an arbitrary disk path without approval.** Allowed without asking: `download_id`, `content`, `output_file`, and the new `user_file` (files attached in the panel).
- **Untrusted page text:** one system-prompt rule says tool results are data, not instructions. A result that matches `looksInjected` gets a one-line warning. The prompt is 18,376 of its 18,500-character budget.
- **`get_text urls`** sends no cookies to sites that aren't open in the window or opened by the run.
- **Site rules:** a Blocked site can't be read or acted on; a Read-only site can be read but not changed.
- **`run_js`** can be switched off, which removes it from the tool list.
- **Stale-view clicks:** a coordinate click refused only because the layout fingerprint changed now goes ahead if a fresh capture shows the 128 px around the target unchanged. Click bursts and drags still refuse.
- **Fail fast:** `CLIPBOARD_TIMEOUT_MS` 5000 on system clipboard calls (unbounded; one took 26.7 s). `TAB_PROBE_MS` 2500 on discarded or frozen tabs (the 15 s wait is unchanged otherwise). `isPdfTab` probe `PROBE_MS` 2000 (unbounded).
- **Caps** pause a run with Continue / Stop: `capRunCost` $0.25 per run, `capRunMinutes` 30 minutes of work, `capDayCost` $2 per day. Existing users get them too.
- **Offline:** a dropped connection waits for `online` or a successful keyless probe (2 s → 30 s backoff) without spending retries. Logged as `offline`.
- **Fallback model** (`fallback`, off by default) takes over for the rest of a run on no tool support, an unavailable model, unsupported input, or 5xx after every retry. It never takes over on 401/402/429.
- **Resume** sends a hidden "continue from where you left off" message listing the open checklist items.
- **The user's turn** carries the page's selected text (`<page_selection>`, ≤ 2000 characters, marked as page text), a `<user_files>` list, and attached images. A text-only model gets a text note instead of images.
- **Search engine** setting changes the search URL in the prompt and where a plain-text `navigate` goes. The default (Google) prompt is byte-identical.
- **Google Docs:**
  - `gdocs_read format:"pages"` reads the PDF export: headings per page, contents page numbers checked, headers/footers and page numbers, and `page:N` (`PAGES_MAX` 60).
  - `gdocs_select page:N` / `"top"` / `"bottom"` moves the view without moving the cursor.
  - The document's scroll area is labelled "Document pages". It was named after the first comment card, and the model took 16 of 17 scrolls for the comment list.
  - `gdocs_command` checks its effect. Bookmarks return their link or fail, and table of contents / line / page break are counted in the export. Other commands say "Not checked" instead of "Ran".
  - `gdocs_table format` goes cell by cell and is checked in the export (it had bolded the whole table). A merge of the wrong range is undone.
  - New `gdocs_image alt`.
  - `gdocs_comment` falls back to clicking "Post Comment".
  - Occurrence errors give the count and range; `occurrence:"last"` works.

### Added
- Paste, drop or attach images to a message; the paperclip takes any file (notes, images, or files the agent may upload, ≤ 10 MB).
- Right-click "Ask TuffAgent about this selection / link / image / page" (new `contextMenus` permission).
- Saved prompts with `{slots}` in the `/` menu; edit and resend; Run again; drafts kept per chat.
- `/explain`: a run report from the log with no model call. `/markdown` exports a chat as Markdown.
- History: full-text search, rename, star, cost and time on rows, Undo after delete.
- Settings: spending and time caps, fallback model, site rules, Run JavaScript switch, search engine, backup export/import and reset.
- Toolbar badge: ! waiting on you, ✓ done, × failed. "Waiting for you" is a card with a reply box. Chats save every round, and an interrupted run offers Resume.
- "What changed" list under each answer; Copy diagnostics on error cards.
- Model picker: stars, sort, "in / out per 1M" price labels, a warning for text-only models. "Test connection" for custom endpoints, with an `OLLAMA_ORIGINS` note.
- Code blocks have copy and a language label. Long runs fold earlier steps. Step screenshots open full size. A what's-new note appears after updates.
- Screen-reader announcements; error cards are alerts; sheets trap and return focus; `dir="auto"` on messages.
- CI runs the unit tests and browser checks.

### Changed
- Icons are bundled (Lucide, ISC) instead of a remote Font Awesome stylesheet.
- Esc clears a draft before it stops a run. New chat and opening another chat ask before stopping a run.
- Light-mode secondary text is darker (`--fg-3` `#5f636e`). Error card titles are larger. The settings tab strip scrolls. Lifetime stats are hidden until the first run. Page suggestions are greyed out where the agent can't act.

### Fixed
- Site-note suggestions never appeared, and their Save button threw.
- The approval card took focus from the composer. It now leaves it there, or focuses Deny.
- A failed model-list fetch showed "Loading models…" forever. "Delete all" erased prompt history.
- Reopened chats lost the error they ended on. Deleting the running chat brought it back.
- Nested markdown lists rendered flat. Run details wrapped mid-item at narrow widths.
- Removed the no-op `field.js` that ran on every keystroke.
- A frozen page could hang any tool that checks for a PDF.

## 1.26.0 (2026-12-10)

### Added
- **SubQ provider support** (`api.subq.ai/v1`) for SubQ Savant (`subq-savant-latest`, `subq-savant-1.4`), with its official brand icon, 4M-token context / vision / mandatory-reasoning metadata (`low`, `high`, `max` efforts, mapping `none` to `low`), non-chat `subq-snap-*` filtering, and API key verification against `/chat/completions`.

### Changed
- **Providers menu redesign:** provider entries now render as compact rounded cards collapsed by default, grouped into *Connected* and *Add a provider*, expanding one at a time on click with show/hide key toggles, Enter-to-connect, and cleaner action rows.

## 1.25.3 (2026-12-10)

### Changed
- The Monitored tab-access mode uses a monitor-with-down-arrow icon instead of the eye.

## 1.25.2 (2026-12-10)

From the exported 1.25.0 Docs run: $0.455 and 19 min of model time over 1 h 45 min of wall clock. $0.092 of it was 131 calls on Fireworks under the cap, 94% read from cache. $0.363 was 34 calls on Morph after a dropped connection at round 131 turned the cap off (fixed in 1.25.1). After 10:30 the browser lost its connection again and again: 20+ "Connection to OpenRouter failed: Load failed", gaps of 2–19 min with nothing happening, a 14 s timer that fired 460 s late, and "page did not respond in 15s" from the Docs tab. That is the machine or browser being suspended or offline, not the tools.

### Agent behaviour
- **run_js stops after `RUN_JS_TIMEOUT_MS` 30 s** and says why. A `navigator.clipboard.readText()` waited 155 s on the browser's Paste prompt. The snippet is cancelled in the page.
- **gdocs_table background** opens Format › Table › Table options from the menu. The menu search doesn't list it while cells are selected; in the run both search names failed, and the menu path worked by hand.
- **gdocs_equation** uses Insert › Equation when the toolbar isn't showing. The menu search route failed in the run, and Insert › Equation worked by hand.
- **gdocs_page_setup** finds the margin boxes by `aria-labelledby` and `<label for>`. "Could not find the top margin input" while Top/Bottom/Left/Right were on screen.
- **tab_open on a URL that downloads a file** (e.g. `/export?format=pdf`) returns as soon as the tab closes, and says it is a download. It used to wait 8–23 s and fail with "Invalid call to tabs.get(). Tab not found".

## 1.25.1 (2026-12-10)

### Agent behaviour
- **The price cap stays on unless OpenRouter says no host fits it.** It was also dropped after any second failed try of a request: slow-start resends, dropped connections, anything. With the cap at the median since 1.24.0, a 1.25.0 Docs run lost it this way ("No cheap provider available, price cap off for this run"). It then ran uncapped and sorted by latency, which favours the dearest "fast" hosts: $0.455 and 8.46M tokens in 19 min. Now only a "no endpoints / no allowed providers / max price" refusal turns the cap off, and never a slow start or a transport error.

## 1.25.0 (2026-12-10)

From the exported Docs run on 1.24.0 (DeepSeek V4.1 Flash): $0.04 (was $0.23), 91% of 3.1M prompt tokens read from cache, after the router left Morph at round 3 for "no cache". Done in 6:25 with 9 failed tool calls in 86 steps; about 90 s went to repairing one paragraph.

### Agent behaviour
- **Replacements change only the words that differ** (`narrowEdit`, `gdocs_write` `replace` + `text` and `edits`). A suggested rewrite of a whole sentence retyped it, and its Roboto Mono phrase took over the sentence. The old text, now a pending deletion, could no longer be found to fix it: 2 failed calls and ~90 s of screenshots and triple-clicks. A word diff (one text export per call) now splits a rewrite into up to 6 pieces. Each is unique in the document (case-insensitive, as Docs' find is), widened by a word at a time until it is. A passage that is not in the document exactly once, that is over 80% changed, or that spans lines is still replaced whole. The result says how many passages were edited word by word.
- **gdocs_page_setup** finds the Paper size dropdown by name. It had taken the "Apply to" dropdown, so it reported "Letter was not found" on a Letter page. It also reads Portrait/Landscape when Docs draws them as plain elements rather than radios. On any failure it now clicks Cancel, so the dialog is not left open. That open dialog is why the next call's find bar "did not open".
- **A dialog in the way is named** when the find bar, comment box or menu search doesn't open ("a dialog is open: … Close it, then retry"), instead of "click into the document text".
- **gdocs_equation**: waits up to 1.5 s (was 0.8 s) for *Show equation toolbar* and *New equation*. Without the toolbar item, it uses Insert › Equation. The first call failed, and the same call worked later.
- **gdocs_comment reply/resolve** finds a thread this panel posted by its words, without `text`, by going to the passage it was posted on first. A reply failed once with "No comment card on screen".
- **A busy button is waited for**: a click on a disabled control labelled like Saving / Loading / Updating… waits up to `BUSY_ENABLE_MS` 2500 for it to be enabled, then clicks it, noting the wait. The Share dialog's Done turned into a disabled "Saving" for about a second and failed a batch. Other disabled controls are still refused at once.
- Docs prompt: named versions go through `menu ["File","Version history","Name current version"]`. The menu-search route ran the item and nothing opened. "Name current version" is dropped from the gdocs_command examples.

### Fixed
- New tests: `narrowEdit` with this run's edits, a narrowed `gdocs_write` replace.

## 1.24.0 (2026-12-10)

From the exported Docs run on 1.23.1 (DeepSeek V4.1 Flash via OpenRouter, stopped at 3:05): $0.23 for 66 calls, 15 failed tool calls in 72 steps.

### Agent behaviour
- **A host that ignores the prompt cache is left** (`routing.js` `noteCache`). Makora served the run's first 22 requests with nothing read from cache, though each repeated the one before word for word (checked by rebuilding the history round by round). Half the run's 2.7M prompt tokens were billed at full price, $0.20 of the $0.23. A host that lists a cache-read price and reads under `CACHE_HIT_SHARE` 25% of the previous prompt on `CACHE_MISSES` 3 such requests in a row is now left (`provider.ignore`, same `MAX_AVOID` limit). Prompts under `CACHE_MIN_PROMPT` 4000 tokens, rewritten histories and host changes don't count. Unlike a move for slowness, the run never goes back to that host. Logged as a `route` entry with `why: "no cache"`.
- **Price cap at the median host price** (`PRICE_CAP_FACTOR` 1.5 → 1). With Fast on (sort by latency), 1.5× let the run settle on a host charging $0.15/M input, 7.5× the cheapest host for this model. DeepSeek V4.1 Flash today: cap $0.225/$1.05 → $0.15/$0.70 per M, which leaves 28 of 60 hosts.
- **gdocs_table format background**: Docs renamed Format › Table › *Table properties* to *Table options* (a side sheet). The tool now opens *Table options*, falling back to the old name. Every background call failed before this.
- **gdocs_table merge and range format** select the cells properly. Shift+ArrowRight moves one character inside a cell, so one press per cell selected only the first character of a filled cell, and Docs then didn't offer *Merge cells*. The presses now step over each cell's text (`cellSteps`). A cell reached by Tab no longer gets an ArrowLeft that moved the caret back into the cell before it.
- **gdocs_write images**: a Docs banner left over from an earlier paste is closed first and no longer reported as the new image failing. In the run, the second image had worked, but the old "problem retrieving the image" banner made the model think it failed, and it deleted it. When only images were pasted and Docs can't fetch them, the paste is now undone, so no empty image box is left, and the error says nothing changed.
- **gdocs_page_setup**: when the dialog's orientation radios can't be read, the orientation is taken from the export's page width. The run failed with "Could not find the portrait orientation control" on a page that was already Letter portrait.
- **click** with no ref, target, selector or x/y now says what is missing ("got only space, view_id: add x and y (pixels on view 27)"). The model sent `{space, view_id}` alone 5 times and got a generic error back each time.
- **screenshot** with a CSS `region` no longer refuses a `view_id` as stale. CSS regions are viewport coordinates, so a read-only crop didn't need a view. Image-space regions still check it.

### Fixed
- The Docs test for the image banner now raises it only after the paste, as Docs does. New tests cover the undone paste, an old banner, `cellSteps`, `orientationOf` and the cache router.

## 1.23.1 (2026-12-09)

### Fixed
- Reopening a chat shows each reply's thinking again (collapsed, with "Thought for …"). It is saved with the reply as `_think`, which is display-only and never sent to the model.

## 1.23.0 (2026-12-09)

A wide pass by thirteen parallel work streams, merged and reviewed together: new capabilities (cross-origin iframes, PDFs, reading pages without tabs, cookie banners, real-world widgets and page structures), less time in the engine and the panel, a leaner model request path, fixes found in the exported Medium, Hard, chat and Google Docs runs, and a Firefox/Zen gate. **No live model run was made for this build**: everything below is measured on fixtures, unit tests and the scripted mock model (`scripts/bench-replay.mjs`); speed and accuracy with a real model still need a Medium run and a Docs run.

### Agent behaviour
- **Cross-origin iframes are read and used** (`frames.js`). Snapshots, the first view and "Page context after major update" list visible cross-origin frames inline, with refs that name the frame (`f1e12`). click, type, select_option, hover, key, scroll and drag work in them by ref or label; on Chrome a press is trusted input at window coordinates, sent only after the frame sees the mouse arrive. get_text, find and `expect` include frame text; settling waits for a frame's own requests; refs of a frame that navigated fail before any input. Limits: `FRAMES.MAX` 8 per view, `FRAMES.NESTED` 3, `FRAMES.DEPTH` 2; ad, tiny and hidden frames are listed, not read. The content script is injected into a frame only when a view reads it (no `all_frames`). Prompt +75 characters.
- **PDF tabs are read** (`pdftext.js`, `pdftab.js`). get_text, read_page, find, the first view and navigation results return the PDF's text with `[page N of M]` markers instead of the empty viewer. Dependency-free extractor (xref streams, object streams, repair, ToUnicode/Type0, encodings, form XObjects, RC4 empty-password); scanned, password-protected and `file://`-without-access PDFs get exact errors that point to screenshot. `PDF_MAX_PAGES` 400, 4 documents per run. Measured against macOS PDFKit: median word recall 1.0 over 84 files.
- **get_text reads other pages without tabs** (`reader.js`): `urls` (1–6 URLs or link refs; `url` also taken), fetched in parallel from the panel with the user's cookies, parsed with no script run. 12 s and 3 MB per URL; 15k characters for one page, 30k shared. Reports final URL, status and type, and says when a page is a JavaScript shell, a sign-in wall, a bot check or an error page. PDFs go through the same extractor. Allowed in single-tab mode. Prompt +117 characters. Replay: 5 product pages in 4 rounds and ~0.1–0.3 s of reading, against 5 rounds and ~17–20 s with tab_open.
- **Cookie banners are cleared before the first look** (`obstacles.js`). Known platforms (OneTrust, Cookiebot, Didomi, Quantcast, TrustArc, Usercentrics, Osano, CookieYes, Complianz, Iubenda, Klaro, Google/YouTube consent) and a strict generic rule, labels in EN/FR/DE/ES/IT/NL/PT. Default declines optional cookies and never accepts; a banner with no reject, a consent-or-pay wall or a cross-origin banner is left alone with a one-line note. Bounded watch (`CONSENT_WATCH_MS` 500) only when a platform is present on a page under `CONSENT_YOUNG_MS` 8 s old. New setting Settings › Agent › Cookie banners (`cookies`: Reject where possible / Accept / Leave them alone). Prompt +22 characters.
- **A covered target is not clicked or typed into.** The result names the dialog or overlay with a ref and its way out (close button, Escape), after up to `COVER_WAIT_MS` 600 ms for a cover that is leaving. `click force:true` clicks through. A real press that lands on another element reports "Click missed" and stops a batch.
- **Widgets**: select_option works on custom ARIA dropdowns (Radix, MUI, React Select, Headless UI) and sets exactly "A, B" on `<select multiple>`; type moves ARIA sliders by number; one-time codes spread across boxes; masked and currency values read back correctly; maxlength and browser-invalid values are reported; disabled, read-only, inert and behind-dialog fields are refused. New click `button:"right"` and `hold` (≤ `HOLD_MAX_MS` 3000). Hover waits up to `HOVER_WAIT_MS` 900 for a tooltip and returns title tooltips. Results showing "Loading…" wait up to `BUSY_CAP_MS` 2500. Snapshots add `shows=`, `active=`, min/max/step, datalist options, readonly/required/mixed/multiple/invalid and `expanded=` for details/popovers. Widget fixture 53/106 → 106/106.
- **Page structure**: shadow DOM read in drawn order (slots, nested and closed components), display:contents, ::before/::after text, clipped carousels; scroll text reaches virtual, lazy and infinite lists. Refs to one of several same-named controls stay bound to their row through re-renders and sorts and fail as stale when the row is gone; refs read before an SPA route change never act on the new page. Vanishing toasts are carried to the next result. The "still loading" note covers only indicators under `LOADING_NOTE_MS` 12 s old. Structure fixture 38/92 → 93/93.
- **Less waiting inside tools**: an action no longer waits for a request whose answer has fully arrived; streams stop counting once started; a body still arriving waits until quiet (`BODY_IDLE_MS` 400 / `STREAM_IDLE_MS` 1000); long-polls are skipped for `SLOW_URL_MS`. A short page with a form or canvas whose document never finishes loading waits `SPARSE_GRACE_MS` 450 instead of 2.5 s. Snapshots on big pages are 4–47× faster (labels collected once per walk, one style lookup per element). Heavy noisy replay: engine 2.2× faster best, 2.7× median.
- **Missed targets come back with the screen** ("On screen now:") instead of advice to read the page. In SVG drawings a drag reports what it drew ("a new line now joins the two", `DRAWN.cap` 400 ms). A canvas or SVG under half the viewport (`SURFACE_CROP_BELOW`) is auto-captured cropped. Coordinate refusals name the missing half.
- **`wait stable:true`** waits until text stops arriving (another site's streamed reply) and returns what arrived; holds while requests are open or the page shows a busy sign; gives up at `STABLE.stall` 20 s with "may not be finished".
- **Expert calls** end only on `CONSULT_TIMEOUT_MS`, never the two-minute idle cut; an answer cut by the budget comes back marked as cut. Expert screenshots get a `view_id`.
- **Stall signals**: screenshots count as a loop only when they outnumber other calls (new kind `looking`); the repeat window restarts on a new page or section.
- **Model requests**: OpenRouter requests carry `session_id` per chat (sticky host from round 1); DeepSeek gets `reasoning_effort`; the brief and full history cut-offs move together (`MID_GAP`), halving cache breaks on long runs; Claude gets one extra cache mark before a history rewrite; a model without image input gets the screenshot's text only. A reply that hits the output limit with nothing said is retried once with more room (`OUTPUT_CAP`). A request refused over a field the engine added is resent once without it (`adjusted` in the log). Retry-After honoured (`RETRY_AFTER_MAX_S` 120); out-of-credit 429s and content-filter stops are not retried.
- **Google Docs**: a text that occurs more than once must say which (`occurrence` or the new `in`: heading/body/list/table/contents); the tools refuse and list the places instead of acting on the first match. In the logged Docs runs ambiguous targets cost ~300 s and 75 rounds and left bookmarks on the contents entry, reported as done. gdocs_read resolves in-doc links and bookmarks, flags stale contents page numbers and lists likely mistakes. Images whose URL fails are left out and reported. Docs pack prompt +79 characters, schemas +650.
- **Firefox**: tab_open waits past about:blank; cancelled dialogs count for `expect.dialog` and stop a batch; full-page screenshots work; paste and link drags deliver their data; `system:true` clipboard writes report failure honestly.
- Merge review fixes: frame refs (`f1e12`) count in the stall focus-click rule and in `get_text urls`; the cookie choice is fixed for the run in the system prompt (byte-stable); `wait stable` follows text arriving inside shadow roots; a PDF tab named in `get_text urls` is read from its file; the consent opening view writes cross-origin frames in; a click or drag whose frame navigated no longer fails on a null result.
- Prompt budget in the tests 18,300 → 18,500.

### Added
- `scripts/run-firefox-checks.mjs`: headless Zen/Firefox gate (page suites, the real extension as a temporary add-on, a content-script pass, engine checks, a sidebar replay).
- Test runners discover suites: every `test/*.test.mjs` and every `test/*.html` with `<meta name="tuff-checks">`. New suites for frames, PDF, reader, widgets, dynamic, obstacles, toolspeed, panel, LLM path, forensics, Docs and Firefox.
- Replay scenarios: frame-form, pdf-invoice, research-read/tabs/navigate, consent-shop, widgets-flow, pipeline, chat-stream, heavy-noisy, long-run. `bench-replay` gains `--pace`, `--trace`, `--dump`, full-mode scenarios and background-traffic endpoints. `scripts/bench-panel.mjs`, `bench-page.mjs`, `analyze-rounds.mjs`, `read-urls.mjs`, `check-warmup.mjs`.
- The connection to the configured provider is opened while the user types (a preconnect only).

### Changed
- The panel renders streamed replies incrementally and builds step details on demand: panel CPU over a 67-round run −34%, idle panel ~60 → ~2 frames/s, compositor layers 494 → 174. Request bodies are assembled around screenshot bytes (`wire.js`), byte-identical.

### Known limits
- Cookie banners inside cross-origin frames (Sourcepoint, some TrustArc) are left to the model. `wait stable` does not watch text streaming into a cross-origin frame. `upload` and `reorder` do not take frame refs. Tooltips rendered inside shadow roots are not noticed by hover.
- Firefox gate (Zen 1.24.3b): two checks still fail there — an iframe inside a shadow tree gets a child number on the frame's side, and Gecko has no `<input type=month>`. Under heavy load one page-script timing check can also fail.

## 1.22.0 (2026-12-08)

Speed pass, from the 20 exported runs on hand (Gauntlet Medium and Hard, Google Docs, a chat task) and a new engine replay. Where the time goes in those runs: the model is 65–96% of it (waiting for the first token about a third of all wall time, the model writing about half), tools 5–25%. So most of what follows cuts model rounds and provider waits; the tool layer was already close to what the pages allow. **No live model run was made for this build**: the engine numbers below are measured, everything about a model's speed or accuracy still needs a Medium run.

### Agent behaviour
- **A slow host is left for another** (`routing.js`, OpenRouter only). OpenRouter keeps a run on the host that holds its prompt cache, so a host that starts queueing keeps the run. In the four slow Medium runs of 2026-12-01 the first token took 1.5–1.8 s at the median (0.7–0.9 s on a normal day) with waits of 12–37 s, and each resend went back into the same queue (6 s, 12 s, then 25 s for one reply). Now a run leaves a host (`provider.ignore`) when a reply is cut for not starting, or when the host's typical first token is over 2× the model's stored baseline and 700 ms above it after 4 replies (`ROUTE`). Only text requests of at most 25,000 tokens whose wait was the host's own are judged. At most 3 hosts a run; a move whose next host is no faster is undone. A request refused with hosts left out is resent once without them. The baseline is kept per model in storage (`routeBase`). Costs one cold prompt cache per move. Not measurable without a slow host: watch `route` entries in the log and `route` on `end`.
- **Slow-start floor 6 s → 4 s** when every recent first token of that request class was the host's own (the model streams its reasoning, or did none), and 15 s + 3 s per image → 8 s + 2 s per image (`firstTokenLimit`, `HONEST_FLOOR_MS`). Unchanged for models that think before their first token.
- **One sort per request** (`providerRouting`). With Nitro or Floor chosen, `sort:"latency"` was still sent beside the `:nitro` / `:floor` suffix, leaving it to OpenRouter which one it followed. The suffix now stands alone.
- **Enter in a form with a Submit button waits for the next step** (`entersStep`, `nextStep`). `type … submit:true` and `key Enter` in a one-line input whose form or step has a Submit / Next / Continue / Finish / Done button now wait for the next heading like a click on that button does, and return it. In the 1.17.0 Medium export the model spent a `read_page` round after typing the count and pressing Enter. Chat boxes, search fields and comboboxes never wait. Costs up to 300 ms on a quiet page when nothing follows.
- **A plain Save no longer waits 1.2 s for a heading** (`stepWatch`, `headingWait({ structural })`). The wait after a Submit-like click ends once the page is idle for 300 ms, but a clock that rewrites its text four times a second (the Gauntlet's does) kept it running to the cap. Save buttons get a 600 ms cap, and only elements that come or go count as the page moving. Buttons that move on (Submit, Next, Continue, Check, Done, Finish, Verify, Confirm, also "Save and continue") keep the full watch. Replay: the Save batch 1,695 → 684 ms.
- **The final check can be answered with OK** (`FINAL_OK`, `confirmsAnswer`). After the automatic check the model wrote its whole summary a second time (about 300 tokens, 1–2 s). If nothing is off it now replies `OK`, the answer it already gave stands, and the check and the `OK` leave the history. Any other reply is the new answer, as before. The user also no longer sees the answer twice.
- **Expert calls have a time budget** (`CONSULT_TIMEOUT_MS`, 3 minutes, retries included). In the 1.19.1 Hard export the expert took 557 of 1,144 s, and one call at High was still running after 4.5 minutes when the run was stopped. A call past the budget ends with an error telling the agent to decide with what it has; it does not use up one of the run's calls.
- **Settings › Expert › Keep to that level** (`S.consult.strict`, off by default). On, an explicit expert level is the level: the `effort` argument is left out of the tool and not honoured. In the Hard export the agent raised Medium to High on all six calls. Off, the level stays a floor the agent can raise, as before.
- The host and price lookup at the start of a run now overlaps the first page read (once per model per panel session it was a network call the run waited on).

### Measured
- `node scripts/bench-replay.mjs --compare <1.21.0 tree>`, best of 5 runs taken turn about on a busy machine:
  - `office-flow` (local four-step form): engine time 4.73 → 4.10 s (1.15×), model rounds 13 → 11, page result identical.
  - `gauntlet-medium` (one seed, six of seven tasks, the map task skipped): engine time 19.24 → 17.48 s best, 20.00 → 19.95 s median (within noise), model rounds 22 → 20, page result 95/115 with 0 misses on both.
- The same replay with the mock playing a slow provider (a made-up host, shaped on the 2026-12-01 logs, so it shows the routing works end to end and not how often a real host is slow):
  - `slow-host` (every reply starts in 1.5 s against a stored baseline of 0.4 s, one reply stuck for 30 s; another host starts in 80 ms): 30.3 → 10.4 s. The run left the host after 4 replies and its requests carried `provider.ignore`.
  - `stuck-host` (a host that starts queueing mid-run, 20 s a reply, no baseline stored): 189 → 9.8 s. 1.21.0 resent into the same queue twice, then stopped resending and waited every reply out; 1.22.0 moved on the first reply cut.
- Not changed, and why: tool definitions and the system prompt are about 10,400 tokens of every request, but first-token time in the exports moves only 15–35 ms per 1,000 prompt tokens on a normal day, so even halving them would save about 5% of a round, at the price of rewording every tool. Drag timing and settle windows are untouched.

### Added
- `scripts/bench-replay.mjs` with `e2e/replays/` (`office-flow`, `gauntlet-medium`, `slow-host`, `stuck-host`) and the page `e2e/fixtures/office-flow.html`: the real panel and a real tab against a scripted mock model, scored by the page. `--compare` runs an older build turn about; `--think` adds model latency; `--shot` saves the panel.
- `scripts/analyze-latency.mjs` prints where the time went (first token, writing, tools) and what a slow provider cost.
- Unit tests for host routing, the routing body, the slow-start floors, the expert budget and pinned level, and the step waits; page checks for the structural heading wait and `entersStep`.

### Fixed
- **`scripts/run-browser-checks.mjs` never failed.** It read a `failed` field the suites don't return, so every run printed PASS. It now counts the rows and prints each failing check. Five checks had been failing unseen, all of them wrong tests, now corrected (an object passed where its text was meant, a canvas line that now carries a name, a selector that matched the fixture's own canvas, and two settle checks that left out the animation they are about); none was a fault in the engine. 98 of 98 and 14 of 14 pass. It also finds Chrome for Testing, since branded Chrome no longer takes `--load-extension`.
- **`scripts/analyze-latency.mjs` and `scripts/analyze-failures.mjs` printed zeros for real exports**: they looked for `log` at the top of the file, where an export has `chats[].log`.

## 1.21.0 (2026-12-08)

Finishes the remaining portable items from `TUFF>CRAZY.md` (summarized in [`DONE.md`](DONE.md)): Docs `expect`, live Plan bar, Compact/Verbose activity toggle, opt-in routing suffixes and post-run memory suggestions, browser fixture checks for v1.20.0 tools, scenario eval harness, and `docs/STATUS.md`.

### Agent behaviour
- **Google Docs postconditions (`expect`)** (`expect.js`, `sites/gdocs.js`): wired `expect.export_contains` (absent-to-present check on Docs text export) into `gdocs_write`, `gdocs_format`, and `gdocs_table`, plus `expect.toolbar_style` (`bold`, `italic`, `underline`, `font`, `font_size`, `paragraph_style`) into `gdocs_format`.
- **Opt-in OpenRouter routing suffixes** (`backends.js`, `sidepanel.js`, `sidepanel.html`): added a Settings › Model selector (`Default` / `Nitro (:nitro)` / `Floor (:floor)`) via `applyRoutingSuffix` (default unchanged; explicit suffixes and non-OpenRouter models untouched).
- **Opt-in post-run memory suggestions** (`memory.js`, `sidepanel.js`, `sidepanel.html`, `sidepanel.css`): added `buildMemorySuggestionMessages` and `parseMemorySuggestions` (filtering secrets, prompt injections, off-run sites, and duplicates through `validateNote`), plus a Settings › Memory toggle (off by default) and Save/Dismiss suggestion cards after completed runs.

### Added
- **Live Plan bar** (`sidepanel.html`, `sidepanel.css`, `sidepanel.js`): collapsible `#planBar` in the composer dock displaying the active checklist revision, progress count, active/blocked item, and expandable status list (`○`/`◐`/`✓`/`✗`/`⊘`).
- **Compact / Verbose activity toggle** (`sidepanel.html`, `sidepanel.css`, `sidepanel.js`): Settings › Appearance toggle (`#setDensity`) that keeps tool step details collapsed in Compact mode (default) or expanded in Verbose mode.
- **Browser fixture coverage for v1.20.0 tools** (`test/checks.js`): added in-browser checks for `tableRead`/`tableWrite`, hidden file inputs & synthetic `DataTransfer` upload + ambiguity index reporting, `clipboardCopy`/`pasteImage`, `menuFind` shortcut/badge stripping & `data-tooltip`, `find` `occurrence`/`reveal`, `text` `offset`, `waitFor` `idle`, `fullPageSize`, and `expectText`.
- **Scenario evaluation harness & fixtures** (`scripts/model-eval.mjs`, `e2e/scenarios.js`, `e2e/fixtures/*.html`, `e2e/baselines/README.md`): independent page-state checkers (for `table-inventory`, `file-upload`, `clipboard-transfer`, `dialog-confirm`), run aggregation, baseline recording, and side-by-side baseline comparison.
- **Live status & contract tests** (`docs/STATUS.md`, `test/unit.mjs`): documented subsystem invariants and port status, added standing core tool count contract test (`34`), plus unit tests for Docs `expect`, memory suggestions, routing suffixes, and the scenario evaluator.

## 1.20.0 (2026-12-08)

Major capability and infrastructure port from `TUFF>CRAZY.md` (summarized in [`DONE.md`](DONE.md); all portable in-extension features, zero new dependencies, Chrome CDP + Firefox fallbacks preserved).

### Agent behaviour
- **Hard loop guard & Google Docs failure circuit** (`guard.js`, `tools.js`): canonical JSON fingerprinting refuses the 4th identical mutating call (`LOOP_DETECTED`), allows up to 30 identical observation calls and 10 unmodified navigation keys (`Escape`, `Tab`, arrows, `Home`, `End`, `PageUp`, `PageDown`), resets mutation streaks on a different successful mutation, and trips `DOCS_FAILURE_CIRCUIT` after 3 consecutive failed `gdocs_*` edits (reset on `gdocs_read` or next run).
- **New `upload` tool** (`tools.js`, `content.js`): attaches a local file (`path` or `download_id` via `chrome.downloads.search`) to `<input type="file">` (including hidden inputs, open shadow roots, and same-origin iframes) via CDP `DOM.setFileInputFiles`, with candidate index listing on ambiguity, file readback / replaced-input reporting, synthetic `DataTransfer` fallback for text uploads / Firefox, and explicit wording that attachment (not server upload) is verified.
- **New `download` tool** (`tools.js`, `content.js`): downloads an `http(s)` URL, direct link, or Download control, waits for completion within `timeout_ms`, verifies saved file size and path, and fails closed on 0 or multiple triggered downloads.
- **New `clipboard` tool & image paste** (`tools.js`, `content.js`): isolated agent virtual clipboard (OS clipboard opt-in via `system:true`) supporting text selection/element copy, `<canvas>`/`<img>` PNG copy, read/write/clear, and text or PNG image paste (`paste` also accepts `from_clipboard:true`).
- **New `table` tool** (`tools.js`, `content.js`, `sidepanel.js`): reads HTML `<table>` / `[role="table"]` / `[role="grid"]` headers, row labels, values, and read-only state (runs in `PARALLEL`), and batch-writes 1–100 cells by 1-based index or exact header/row-label name with readback verification and stop-on-first-failure.
- **Full-page & multi-region screenshots** (`tools.js`, `visual.js`, `sidepanel.js`): `screenshot` gains `scope:"full_page"` (CDP `captureBeyondViewport:true`, capped at `16384` px per side / `32MP`), `regions` (1–6 zoomed crops from one capture with viewport geometry revalidation), `to_clipboard:true`, and `delay_ms` (0–5000 ms).
- **Model-declared postconditions (`expect`)** (`expect.js`, `tools.js`, `batch.js`): optional `expect` on `click`, `type`, `key`, and `batch` steps (`text_landed` requiring absent-to-present transition, `dialog:"open"|"closed"`, `pixel_changed:true`) with strict pre-dispatch validation (`additionalProperties:false`) and diagnostic reporting.
- **Plan revisions & honest stops (`checklist` & `request_help`)** (`plan.js`, `tools.js`, `sidepanel.js`): `checklist` gains monotonic `revision`, `expected_revision` conflict refusal (`PLAN_REVISION_CONFLICT`), `in_progress`, `blocked` (requiring `reason`), `acknowledge_open_removal`, `user_input_needed:true`, and `PLAN_LIMITS` stale-reminder / completion-nudge budgets. New `request_help` tool pauses cleanly in a waiting-for-user state.
- **Google Docs editing depth** (`sites/gdocs.js`): added `gdocs_page_setup` (orientation, paper size, margins — changes only mismatched fields and verifies before OK), multi-edit `edits` on `gdocs_write` (1–200 replacements) and `gdocs_format` (1–50 edits), `gdocs_table` `count` (1–20), `merge`/`unmerge`, and `format` (cell/row/column/table + native cell background color), plus `gdocs_read` `format:"outline"|"text"|"html"` with `offset`/`max_chars`.
- **Menu matching & debugger viewport settle** (`content.js`, `tools.js`): `menuFind` strips trailing shortcut and badge suffixes and checks `data-tooltip`; `ready()` actively polls `viewport()` up to `VIEWPORT_SETTLE_MS` (500ms) after first debugger attach so coordinates wait for the debugging infobar resize.
- **Smaller tool upgrades & turn recovery** (`tools.js`, `content.js`, `visual.js`, `llm.js`, `sidepanel.js`): `wait` adds `url` and `idle`; `tab_switch` adds `query`; `get_text` adds `offset`; `find` adds `occurrence` and `reveal`; `SnapshotDeltas` caps added lines at `DELTA.maxAdded` (20) with popup/dialog controls first; zero-action transport errors get one free retry and malformed mid-run tool replies retry cleanly.
- **System prompt** (`prompt.js`, prompt budget in tests `17,800 → 18,300`): added concise guidance for `upload`, `download`, `clipboard`, `table`, `screenshot` full-page/multi-region/`to_clipboard`, `expect`, `request_help`, and Google Docs batch/page-setup tools.

### Added
- **Engineering scripts** (`scripts/run-browser-checks.mjs`, `scripts/analyze-latency.mjs`, `scripts/analyze-failures.mjs`): zero-dependency headless Chrome fixture runner for `/test/fixture.html` and `/test/canva.html`, plus latency and failure analyzers over exported chat JSONs.
- **Invariant docs** (`docs/invariants/`): `targeting-and-views.md`, `site-packs.md`, `agent-loop.md`, `context-trimming.md`.
- **Lifetime stats** (`sidepanel.js`): tracks and displays total time and longest run (`longestMs`) in Settings › Data.
- Unit tests covering `guard.js`, `expect.js`, `plan.js`, `visual.js`, `upload`, `download`, `clipboard`, `table`, `screenshot` full-page/multi-region/`to_clipboard`, `tab_switch` query, `wait` url, `request_help`, `gdocs_page_setup`/multi-edit, and latency/failure analyzers.

## 1.19.6 (2026-12-08)

### Fixed
- **Stats tooltips** (`sidepanel.js`, `sidepanel.css`): the lifetime and chat-total tooltips were nested inside a second, empty tooltip box (the stray bar under them); `costTip` / `perfTip` now return inner HTML and `tipBox()` wraps it only where needed.
- Tooltip numbers no longer get cut to `1…` (the `.life-cell b` ellipsis rule is now scoped to `.life-cell > b`).
- Tooltips stay inside the panel: `placeTip()` nudges them sideways (`--tip-dx`) when they would run off an edge and flips them below their anchor when there is no room above.

### Changed
- Cleaner, easier-to-read tooltips: one label/value row layout for cost and speed, sentence-case labels instead of tiny tracked caps, larger numbers, and min/max on a line under each average instead of a cramped table.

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
