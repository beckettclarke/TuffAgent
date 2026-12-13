# TODO

Everything still open, brought together from the improvement plans this file
replaces (`IMPROVEMENT-PLAN.md`, `IMPROVEMENT-PLAN-2.md`, `IMPROVEMENT-PLAN-3.md`).
What has shipped is in [DONE.md](DONE.md), and the per-version detail is in
[CHANGELOG.md](CHANGELOG.md).

Items keep the section numbers of the old plans (2.8, A4, D13), so notes and
changelog entries that cite them still line up. The full text of each item is in
git history. Checked against the code on 1.34.11 (2026-12-13): every item below
was confirmed still open in the code.

## Verification

- [ ] **Run a live benchmark on a current build.** The newest 115/115 Medium run
  on record is on 1.23.0, and the Hard benchmark has not been run since 1.22.0.
  Every changelog entry from 1.27.0 to 1.33.0 says no live model runs were made.
  Also never measured (noted in the 1.17.0 entry): tool time per action on
  animated pages, `prompt_tokens` on chats that have visited Docs, and the extra
  final-check round on edit tasks.
  - Run 3–5 Medium runs on the new build and on the baseline build, with the same
    model and settings.
  - Record per task: time, model rounds, prompt and completion tokens, cache
    rate, slow resends, consult calls.
  - Accept only if every run is 115/115 with zero wrong Submits and zero skipped
    tasks.
  - Put the medians in the changelog entry under **Agent behaviour**.

## Engine: correctness, speed, visual accuracy (`IMPROVEMENT-PLAN.md`)

- [ ] **2.8 Screenshot pipeline (partly done).** A capture of the active tab
  still goes through `captureVisibleTab`, then decode, resize and re-encode.
  `Page.captureScreenshot` is used only for inactive tabs and as a fallback,
  without `clip` and `scale`. (Cached decoded thumbnails for `pixelEvidence`
  shipped in 1.34.11.) Also A/B the normal capture width (1440 now) against
  1280 on Count the shapes and Drop a pin.
- [ ] **2.9 Scroll results (partly done).** Send the "On screen now" text of a
  scroll result through snapshot deltas. It is still printed outside them, up to
  5,000 characters, in `scrollFind` ([content.js](content.js)).
- [ ] **2.9 Tool schemas.** Trim the descriptions that repeat the system prompt.
  At 1.16.0 the schema was 20,623 characters for 28 tools. See also B4 below.
- [ ] **3.1 Capture scale.** Capture full frames at 1:1 CSS scale, so every
  coordinate is in one unit. This reverses an earlier Retina choice, so it needs
  an A/B first.
- [ ] **3.2 SVG surfaces.** Treat any large visible SVG as a surface. Today it
  still needs `role="img"` (`surfaceOf` in [content.js](content.js)).
- [ ] **3.3 Fewer rounds on "Wire the flowchart".** Let `batch` take coordinate
  drags from one validated `view_id`, or re-enable `drag_paths` (it is still in
  `DISABLED_TOOLS` in [tools.js](tools.js)). Target: about 13 rounds down to 3–4.
  Gate on 115/115 across 3–5 runs.
- [ ] **3.6 Duplicate labels.** A/B requiring `near` or `nth` when a risky
  control's label matches more than one element.
- [ ] **3.8 Virtualized scroll centering.** `scrollFind` ([content.js](content.js))
  still uses `best.scrollIntoView({ block: 'center', ... })`, which can move
  the outer page and unmount a virtualized row.
- [ ] **Phase 4, Docs verification.** `gdocs_image` prints the Width box value
  and `gdocs_mode` prints the toolbar mode without comparing them against the
  request ([sites/gdocs.js](sites/gdocs.js)). Also `exportDoc` itself and
  `gdocs_table`'s `exported()` do not wait on `saved()` while the document is
  still saving (most other callers call `saved()` first).
- [ ] **Phase 5, CDP timeout live check.** `cdpCall` is now bounded at 10s
  (`CDP_TIMEOUT_MS` in [tools.js](tools.js), unit-tested in 1.34.11); still
  needs a live single-tab background test.
- [ ] **Canva per-operation read cache (`HANDOFF.md`, milestone 7).** `design()`
  in [sites/canva.js](sites/canva.js) still queries the page on every call
  instead of caching within one operation and invalidating after every mutation.

## Speed and cost (`IMPROVEMENT-PLAN-2.md`)

- [ ] **A4 Step reasoning back down** after leaving a visual section, on
  backends where effort is a request parameter and not part of the prompt.
  Measure the cache cost first. Effort still only rises within a run
  (`escalateReasoning` in [visual.js](visual.js)).
- [ ] **B2 History tier.** Add a 6,000-character tier for results 4–12, or lower
  `KEEP_FULL` from 12 to 8 (it is `[12, 6, 2, 1]` in [visual.js](visual.js)). A
  new tier must not cut the base that snapshot deltas point at, so do this with a
  benchmark export in hand.
- [ ] **B4 Tool descriptions.** Remove the descriptions that repeat the system
  prompt (`batch`, `click`, `scroll`, `drag`): about 2–3k characters a request.
  Wording is behaviour, so this needs a minor bump and a benchmark run.
- [ ] **B5 Expert effort.** Default the expert's effort to `medium` instead of
  the model's default (`consultEffort` in [consult.js](consult.js)). Measure
  consult cost and accuracy before and after.
- [ ] **B6 `read_page` budget.** Try a 12k default instead of 24k (`snapshot` in
  [content.js](content.js)), and watch accuracy on "find the fact on a long
  page" tasks.
- [ ] **B7 Retries.** Lower `RETRIES` from 5 to 4 in [sidepanel.js](sidepanel.js).
- [ ] **C6 Round 1 (measurement ready).** `scripts/analyze-log.mjs` now counts
  how often round 1 re-reads the page it was already given (`round1Rereads`,
  1.34.11). Run it on recent exports: above about 10% of runs, tighten the
  first-round nudge.

## Product gaps (`IMPROVEMENT-PLAN-3.md`)

Sizes: S is hours, M is a day or two, L is a week or more.

- [ ] **A8 Reopened chat thumbnails.** Saving a chat strips screenshots to
  `'[screenshot]'` (`slim` in [sidepanel.js](sidepanel.js)); reopened chats do
  not keep a small thumbnail per step.
- [ ] **A9 Two panels at once.** Two windows can each open a panel. Both write
  the same chat keys and both may try to attach the debugger. Untested; it needs
  a test before anything else.
- [ ] **B3 Cross-site data (partly done).** Ask before text read on one site is
  typed into or sent to another. Page text is already marked untrusted and
  flagged when it looks like an injection.
- [ ] **B5 First-run site rule suggestion (partly done).** One-click suggested
  banking (Blocked) and email (Read-only) rules are in Settings
  (`SUGGESTED_SITE_RULES` in [safety.js](safety.js)), not prompted on first run.
- [ ] **C1 Desktop notification (optional).** The toolbar badge is done. A
  desktop notification would need the `notifications` permission.
- [ ] **C7 Decision: background runs, schedules and watches.** "Every morning
  check X" needs `alarms` and a loop that survives the panel closing, which means
  an offscreen document. That stays inside the extension, but it works against
  the loop-in-the-panel design and its latency. Not proposed until decided. (L)
- [ ] **D10 Settings sync.** Settings live only in `chrome.storage.local`, not
  synced via `chrome.storage.sync`.
- [ ] **D12 Recall of past chats (partly done).** Let the agent search earlier
  chats and reuse a path that worked on a site. The form-fill profile is done.
- [ ] **D13 Voice input.** Not built, although the 1.32.0 changelog entry counts
  D13 as done. `@` tab mentions and the element picker are in.
- [ ] **E5 MCP client.** A remote MCP server over HTTP is possible from the panel
  with no companion app. OAuth servers would need the `identity` permission. (M–L)
- [ ] **F2 More site packs.** Gmail, Slides, GitHub and Notion. Sheets is done.
  (L each)
- [ ] **F3 Scanned PDFs (partly done).** There is no OCR. A scanned PDF reports
  that it has no text and asks the user to paste it. (M)
- [ ] **F4 Stale-view refusals (partly done).** A coordinate click refused only
  because the layout changed now goes ahead when the area around the target is
  unchanged. Click bursts and drags still refuse. (S–M)
- [ ] **G3 Right-to-left layouts (partly done).** Panel sizes are all in `px`
  and right-to-left layouts are not handled. Live announcements, focus trapping,
  contrast and `dir="auto"` are done.
- [ ] **G4 Math and images in answers (partly done).** Nested lists and
  code-block copy are done. (S–M)
- [ ] **G5 Virtualized long-chat replay.** `replay()` in
  [sidepanel.js](sidepanel.js) still renders every message in the chat upfront
  rather than building only visible steps.
- [ ] **H2 Translations.** There is no `_locales` directory. (M)
- [ ] **H3 Firefox gaps.** No trusted input, no site packs, no upload from a
  path. Firefox for Android has no sidebar, so the toolbar button would do
  nothing there (untested).
- [ ] **H5 Disabled tools.** `surface_inspect`, `drag_paths` and `reorder` are
  off but still ship their schemas. Decide: a setting, or remove them.

Noted in the plans, with no change proposed:

- **E6 Context compaction.** History is trimmed in blocks, never summarised.
  Prompts grow from 17k to 72k tokens over a long run and 89–94% of that is read
  from cache, so the plan rates this low value.
- **H6 API keys** are stored in plain text in `chrome.storage.local`. Normal for
  a bring-your-own-key extension.

## Known limits

Recorded in the 1.23.0 changelog entry.

- [ ] Cookie banners inside cross-origin frames (Sourcepoint, some TrustArc) are
  left to the model.
- [ ] `wait stable` does not watch text streaming into a cross-origin frame.
- [ ] `upload` and `reorder` do not take frame refs.
- [ ] Tooltips rendered inside shadow roots are not noticed by hover.
- [ ] Firefox gate (Zen 1.24.3b): an iframe inside a shadow tree gets a child
  number on the frame's side, and Gecko has no `<input type=month>`. Under heavy
  load one page-script timing check can also fail.
