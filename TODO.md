# TODO

Everything still open, brought together from the improvement plans this file
replaces (`IMPROVEMENT-PLAN.md`, `IMPROVEMENT-PLAN-2.md`, `IMPROVEMENT-PLAN-3.md`).
What has shipped is in [DONE.md](DONE.md), and the per-version detail is in
[CHANGELOG.md](CHANGELOG.md).

Items keep the section numbers of the old plans (2.8, A4, D13), so notes and
changelog entries that cite them still line up. The full text of each item is in
git history. Checked against the code on 1.34.10 (2026-12-12): an item that names
a file was confirmed still open there. An item with no file reference comes from a
plan's own status line and was not re-checked.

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

- [ ] **2.8 Screenshot pipeline.** A capture of the active tab still goes through
  `captureVisibleTab`, then decode, resize and re-encode. `Page.captureScreenshot`
  is used only for inactive tabs and as a fallback, without `clip` and `scale`.
  Also keep a small decoded thumbnail per registry entry, so `pixelEvidence`
  stops decoding two JPEGs per action. And A/B the normal capture width (1440
  now) against 1280 on Count the shapes and Drop a pin.
- [ ] **2.9 Scroll results (partly done).** Send the "On screen now" text of a
  scroll result through snapshot deltas. It is still printed outside them, up to
  5,000 characters, in `scrollFind` ([content.js](content.js)).
- [ ] **2.9 Tool schemas.** Trim the descriptions that repeat the system prompt.
  At 1.16.0 the schema was 20,623 characters for 28 tools. See also B4 below.
- [ ] **2.7 Round trips (partly done).** Have `menuHas` return the found point
  instead of running a second lookup, and replace the Docs pack's discarded
  `settle` calls with `quiet`.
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
- [ ] **Phase 4, rich editors.** Verify the full typed content. Only the last
  line is compared today (`typeRich` in [tools.js](tools.js)).
- [ ] **Phase 5, log analyzer.** Log a stable call id and the actual request
  composition (image floor, failed attempts). `scripts/analyze-log.mjs` pairs the
  kth `llm` event with the kth assistant message, and a resumed stream shifts
  everything after it.
- [ ] **Phase 5, CDP timeouts.** Bound `cdp()` at about 10 seconds for clicks,
  keys, typing and inactive-tab captures. Only cleanup calls are bounded today
  (`cdpCall` in [tools.js](tools.js)). Needs a live single-tab background test.
- [ ] **Phase 5, fallback capture.** Re-measure the viewport after attaching the
  debugger for a fallback capture, because the debugging bar can change it.
- [ ] **Phase 5, detach policy.** Detach the debugger after idle instead of at
  the end of every run, so the next run does not pay for attaching again.
- [ ] **Tests.** Add a test for the navigation epoch (plan 1.2) and one for
  consult captures not taking view slots (plan 1.8). Neither was found by name.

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
- [ ] **C6 Round 1.** Count how often the first round re-reads the page it was
  already given. `scripts/analyze-log.mjs` can do this. Above about 10% of runs,
  the first-round nudge needs to be stronger.

## Product gaps (`IMPROVEMENT-PLAN-3.md`)

Sizes: S is hours, M is a day or two, L is a week or more.

- [ ] **A9 Two panels at once.** Two windows can each open a panel. Both write
  the same chat keys and both may try to attach the debugger. Untested; it needs
  a test before anything else.
- [ ] **B3 Cross-site data (partly done).** Ask before text read on one site is
  typed into or sent to another. Page text is already marked untrusted and
  flagged when it looks like an injection.
- [ ] **C1 Desktop notification (optional).** The toolbar badge is done. A
  desktop notification would need the `notifications` permission.
- [ ] **C7 Decision: background runs, schedules and watches.** "Every morning
  check X" needs `alarms` and a loop that survives the panel closing, which means
  an offscreen document. That stays inside the extension, but it works against
  the loop-in-the-panel design and its latency. Not proposed until decided. (L)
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

## Check whether these are already done

The changelog and a quick look at the code did not settle them either way.

- [ ] Docs: image width and mode are compared with the request (plan 1, Phase 4).
- [ ] Docs: an export waits while the document is still saving (plan 1, Phase 4).
- [ ] `centerMatch` uses `scrollIntoView`, which can move the outer page and
  unmount a virtualized row (plan 1, 3.8).
- [ ] Canva: design reads are cached within one operation and invalidated after
  every mutation ([HANDOFF.md](HANDOFF.md), milestone 7).
- [ ] Banking and email sites are suggested as Blocked on first run (B5).
- [ ] A reopened chat keeps a small thumbnail per step (A8).
- [ ] "Test connection" checks that the model supports tools (E3).
- [ ] Settings sync through `storage.sync` (D10).
- [ ] Reopening a long chat builds only the visible steps (G5).

## Housekeeping

- [ ] [HANDOFF.md](HANDOFF.md) and [docs/STATUS.md](docs/STATUS.md) are out of
  date. `HANDOFF.md` still says no implementation has been made, and
  `docs/STATUS.md` gives the version as 1.33.0 (the manifest is 1.34.10). Fold
  them into these two files, or update them.
- [ ] Two links in [CHANGELOG.md](CHANGELOG.md) point at the removed
  `TUFF>CRAZY.md`: in the 1.21.0 and 1.20.0 entries.
