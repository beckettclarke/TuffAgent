# TODO

Everything still open, brought together from the improvement plans this file
replaces (`IMPROVEMENT-PLAN.md`, `IMPROVEMENT-PLAN-2.md`, `IMPROVEMENT-PLAN-3.md`).
What has shipped is in [DONE.md](DONE.md), and the per-version detail is in
[CHANGELOG.md](CHANGELOG.md).

Items keep the section numbers of the old plans (2.8, A4, D13), so notes and
changelog entries that cite them still line up. The full text of each item is in
git history. Checked against the code on 1.35.0e (2026-12-13); A4, 2.9, B4 and
Phase 5 updated on 1.36.1e (2026-12-15). Items closed in
1.35.0e are listed in [DONE.md](DONE.md). Everything left needs a live model
benchmark (the user's key and credits), a decision from the user, or a large
piece of work that hasn't been started.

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
- [ ] **2.9 Tool schemas.** Trim the descriptions that repeat the system prompt.
  On 1.36.1e the standing schema is 33,087 characters (JSON) for 34 tools
  (`toolsFor(true, [])`: vision on, no site packs, no MCP servers); at 1.16.0 it
  was 20,623 for 28. See also B4 below.
- [ ] **3.1 Capture scale.** Capture full frames at 1:1 CSS scale, so every
  coordinate is in one unit. This reverses an earlier Retina choice, so it needs
  an A/B first.
- [ ] **3.3 Fewer rounds on "Wire the flowchart".** Let `batch` take coordinate
  drags from one validated `view_id`, or re-enable `drag_paths` (it is still in
  `DISABLED_TOOLS` in [tools.js](tools.js)). Target: about 13 rounds down to 3–4.
  Gate on 115/115 across 3–5 runs.
- [ ] **3.6 Duplicate labels.** A/B requiring `near` or `nth` when a risky
  control's label matches more than one element.
- [ ] **Phase 5, trusted input on a hidden tab.** The 1.35.0e pass of
  `scripts/check-background-cdp.mjs` checked nothing: it launched with
  background throttling switched off and drove the panel through Playwright,
  whose focus emulation makes every page say it is visible, so the "background"
  tab was never hidden. The check now launches as a user's browser does, talks
  to the panel over raw DevTools in its own window, and fails unless the tab is
  hidden. On 1.36.1e (2026-12-15, machine heavily loaded) it fails: type,
  click, key, scroll and screenshot on the hidden locked tab each end after
  about 25 s with "The page did not respond in 15s" (with throttling switched
  off, type passes and the rest fail the same way). `scripts/check-hidden-tab.mjs`
  times read_page, get_text, click and wait hidden against active. Its medians
  on 1.36.1e, Trusted input off: read_page 68 ms active, 899 hidden; click 93
  and 976; one hidden click and, after 75 s hidden with the once-a-minute
  timer limit, a read_page failed at 15–30 s. Trusted input on: hidden medians
  13–54 s, some calls never answered. Fix the hidden-tab path, then make both
  pass.

## Speed and cost (`IMPROVEMENT-PLAN-2.md`)

- [ ] **B2 History tier.** Add a 6,000-character tier for results 4–12, or lower
  `KEEP_FULL` from 12 to 8 (it is `[12, 6, 2, 1]` in [visual.js](visual.js)). A
  new tier must not cut the base that snapshot deltas point at, so do this with a
  benchmark export in hand.
- [ ] **B4 Tool descriptions.** Remove the descriptions that repeat the system
  prompt (`batch`, `click`, `scroll`, `drag`): about 2–3k characters of the
  33,087-character standing schema (34 tools, 1.36.1e) on every request.
  Wording is behaviour, so this needs a minor bump and a benchmark run.
- [ ] **B5 Expert effort.** Default the expert's effort to `medium` instead of
  the model's default (`consultEffort` in [consult.js](consult.js)). Measure
  consult cost and accuracy before and after.
- [ ] **B6 `read_page` budget.** Try a 12k default instead of 24k (`snapshot` in
  [content.js](content.js)), and watch accuracy on "find the fact on a long
  page" tasks.
- [ ] **B7 Retries.** Lower `RETRIES` from 5 to 4 in [sidepanel.js](sidepanel.js).

## Product gaps (`IMPROVEMENT-PLAN-3.md`)

Sizes: S is hours, M is a day or two, L is a week or more.

- [ ] **C7 Decision: background runs, schedules and watches.** "Every morning
  check X" needs `alarms` and a loop that survives the panel closing, which means
  an offscreen document. That stays inside the extension, but it works against
  the loop-in-the-panel design and its latency. Not proposed until decided. (L)
- [ ] **E5b MCP servers that sign in with OAuth.** Bearer tokens work (1.35.0e);
  OAuth would need the `identity` permission. (M)
- [ ] **F2 More site packs.** Gmail, Slides, GitHub and Notion. Sheets is done.
  (L each)
- [ ] **F3b Scans in fax or JBIG2 coding.** Attached scans in JPEG or plain
  grey/RGB now go to the model as pictures (1.35.0e). CCITT, JBIG2 and JPEG 2000
  pages are named as unreadable; decoding them in the panel is a codec to write. (M)
- [ ] **G3 Right-to-left layouts (partly done).** Panel sizes are all in `px`
  and right-to-left layouts are not handled. Live announcements, focus trapping,
  contrast and `dir="auto"` are done.
- [ ] **H2 Translations.** There is no `_locales` directory. Needs a choice of
  languages and someone to review the translations. G3 (mirroring the panel)
  only matters once a right-to-left translation exists. (M)
- [ ] **H5 Disabled tools.** `surface_inspect`, `drag_paths` and `reorder` are
  off but still ship their schemas. Decide: a setting, or remove them.

Noted in the plans, with no change proposed:

- **E6 Context compaction.** History is trimmed in blocks, never summarised.
  Prompts grow from 17k to 72k tokens over a long run and 89–94% of that is read
  from cache, so the plan rates this low value.
- **A4 Step reasoning back down** after leaving a visual section. Closed on
  measurement (2026-12-15): changing effort mid-run costs a full cache miss. In
  both exported runs of 2026-12-14/15 where Auto stepped up (Nanoleaf on 1.36.1,
  low → medium; G12 biology notes on 1.36.1b, minimal → medium), the very next
  call read nothing from cache: 35,058 and 32,162 prompt tokens, same provider
  before and after (Tenstorrent, Wafer), where the call just before read all but
  the newest 1,838 and 267 tokens. Stepping back down would cost
  a second full miss for a cheaper level on the rounds left, so effort keeps
  rising only (`escalateReasoning` in [visual.js](visual.js)).
- **H6 API keys** are stored in plain text in `chrome.storage.local`. Normal for
  a bring-your-own-key extension.
- **H3 Firefox gaps are the platform's.** Firefox has no DevTools protocol for
  extensions (so no trusted input, and no site packs that need it) and no way to
  hand a file path to a page. The manifest has no `gecko_android` entry, so the
  extension isn't offered on Firefox for Android at all.

## Known limits

Recorded in the 1.23.0 changelog entry.

- [ ] Cookie banners inside cross-origin frames: Sourcepoint is cleared inside
  its frame (1.35.0e). TrustArc's settings frame, and unknown platforms whose
  frame has no recognisable buttons, are still left to the model.
- [ ] Firefox gate (Zen 1.24.3b): an iframe inside a shadow tree gets a child
  number on the frame's side, and Gecko has no `<input type=month>`. Under heavy
  load one page-script timing check can also fail.
