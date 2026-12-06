# TuffAgent improvement plan

Date: 2026-12-05. Working tree at review time: v1.12.0 → v1.13.1 (it changed during the review, so line numbers may be a few lines off).

Target: **Chrome build with CDP**, **DeepSeek V4.1 Flash 1017** as the main agent, **GPT 6.2 Sol** as the optional `consult` expert. Firefox fallbacks must keep working.

Sources: three independent read-only reviews (Claude Opus 5.5, Gemini 4 Neon, Kimi K3.1 Pro), merged and deduplicated. Items marked **✓ verified** were checked against the code by the orchestrator. Items marked *suspected* were not reproduced.

Ground rules (from `HANDOFF.md` / `AGENTS.md`): everything stays in the extension, no new dependencies, no trading accuracy for speed (115/115, zero wrong submissions), no hardcoded model, no blanket Low reasoning, pixel changes are evidence and never proof. Every phase is its own version bump and changelog entry; anything that can change speed or accuracy goes under **Agent behaviour**.

## Status (2026-12-05, end of first implementation pass)

Implemented in 1.13.2 → 1.15.1 (see `CHANGELOG.md`). Unit tests pass; browser fixtures pass except 4 checks that already failed at HEAD (`click: bounded DOM repeat`, `canvas: dominant application canvas`, `snapshot: draggable items and visual surfaces`, `surface inspect: touching shapes`). **No Medium benchmark has been run on any of these builds.**

- **Phase 1:** all of 1.1–1.9 done. From 1.10, done: cdpDrag cleanup, `unblock`, per-tab cleanup + `slowUrls` expiry, `cdpKeys` Alt / Mac commands, abortable pack sleeps, coordinate rounding. Not done: explicit `viewCtx` for parallel calls (reset per run only), `canva_read`'s double `design()`, consult capture-once-and-crop.
- **Phase 2:** done: 2.1, 2.2, 2.3, 2.4, 2.5 (effort ratchet, `reasoning_details`, DSML resend; not the known-coordinates rule or provider affinity), 2.6, 2.7 (`changeReport`, empty-field `type`; not bulk `insertText` or `menuHas`/gdocs settle), 2.9 (`tab_switch` snapshot, phantom refusal/initial views; not scroll deltas or schema trimming), 2.10. Not done: 2.8 screenshot pipeline.
- **Phase 3:** done: 3.1 (rulers removed, red-ring caption in image px; **not** 1:1 capture scale, which reverses an earlier deliberate Retina choice and needs an A/B), 3.2 (title/text SVG parts, `labelOf`, connector-added drags; not "any large SVG is a surface"), 3.4, 3.5, 3.6 (snapAt only), 3.7 (relative drags, burst navigation checks). Not done: 3.3 coordinate batches / `drag_paths`, 3.6 covered-click and duplicate-label A/Bs, 3.8 scrolling.
- **Phase 4:** final check re-arm done. Docs/Canva pack checks and rich-editor focus checks not done (need a live Docs/Canva session to verify).
- **Phase 5:** prompt-example key-order test done. Not done: log analyzer call ids, CDP timeouts, CDP fallback metadata, frames, detach policy.

## Where the time goes

From the user's Medium exports (Dec 1 and Dec 5, 1.10.0–1.11.0):

- Model rounds are ~80% of wall time (e.g. 75 s run: model 59 s, tools 16 s, panel 0.3 s). About half of each round is time to first token.
- Cache hit rate ~89%. Most misses line up with mid-run reasoning-effort switches.
- Slowest tasks: Wire the flowchart (13–20 rounds), Drop a pin (10–34 rounds), Count the shapes.

So the biggest wins are **fewer rounds** and **shorter rounds**; local tool speed is secondary.

---

## Phase 1 — Correctness fixes (patch release)

Small, high-confidence fixes. None should change benchmark accuracy except by removing wrong actions.

### 1.1 Normalize placeholder arguments from constrained decoders ✓ verified
- **Problem:** Wafer/InferenceNet fill unused fields with zero values: `x:0,y:0`, `to_target:""`, `to_dx:0`, `region:[0,0,0,0]`.
  - `aim()` (`content.js:~1339`) lets x/y override an opaque surface ref since 1.11.1, so `click({ref:<canvas>, x:0, y:0})` clicks the top-left corner, and `snapAt` can snap to a header link.
  - `prepareDrag` (`tools.js:~1358`) uses `a.to_target != null`, so `""` counts as a destination and `to_x/to_y` skip image→CSS mapping.
  - An all-zero `region` with a `ref` fails `screenshot` / `consult` validation.
- **Change:** in `normalize()` (`tools.js:~941`), drop empty/whitespace `ref`, `target`, `near`, `selector`, `to_ref`, `to_target`, `to_near`; drop `to_dx/to_dy` = 0/0 when another destination exists; drop all-zero `region`. Use truthiness for `hasToEl`. When both a ref and x/y are given, refuse before input if the point is outside the ref's rect.
- **Tests:** one unit case per placeholder pattern.

### 1.2 Detect navigations that finish before `afterAction` ✓ verified
- **Problem:** `navStartedSince()` (`tools.js:~143`) requires `n.pending`, which `navDone` clears at DOMContentLoaded. A fast navigation during the click/settle returns plain "Clicked …" with no "Page navigated" and no fresh snapshot (`tools.js:~1098`). The model then acts on stale refs.
- **Change:** keep a per-tab navigation epoch (incremented in `onBeforeNavigate`) plus the completed URL. Compare epochs at action start/end; treat any change as navigated and snapshot. Use the same check inside click bursts (see 3.7).
- **Tests:** pending, completed-before-check, and SPA cases.

### 1.3 Stall watcher: unknown outcome is not "no change" ✓ verified
- **Problem:** `changedSomething()` (`stall.js:~26`) returns false for anything not matching `CHANGED`. Drags with `view:"none"` (recommended by the `drag` description) and canvas clicks with `pixel_changed: null` count as "no effect", so the model gets a `no-change` advisory mid-task. Seen in real runs (rounds 24, 52, 77).
- **Change:** three-way outcome; `pixel_changed: null`, `screenshotSkipped`, and successful batches whose steps typed/selected/moved don't count toward the no-change window.
- **Also:** `watch.slow()` is never called (dead code), and `watch.running` is a single slot overwritten by parallel tools. Remove or fix.

### 1.4 `riskOf` with coordinates ✓ verified
- **Problem:** `riskOf` (`content.js:~1765`) passes `hitDeep(x, y)` — which returns `{el, lx, ly}` — as if it were an element. With "Ask before irreversible actions" on, every coordinate click hands a non-element to `roleOf`.
- **Change:** `hitDeep(t.x, t.y)?.el`; handle ref + x/y the same way `aim()` does.

### 1.5 `batch` keeps `DIALOG_OPEN` ✓ verified
- **Problem:** the step `catch` (`tools.js:~1965`) rebuilds the error without `code` / `dialog` and says "Read the page", which fails while the dialog is open. The panel counts it as a failure.
- **Change:** if `e.code === 'DIALOG_OPEN'`, return a non-error summary of the steps that ran plus the dialog message (pointing to `dialog`), or rethrow with `code` and `dialog` preserved.

### 1.6 New tabs are only the agent's if the agent opened them ✓ verified
- **Problem:** outside locked mode, `afterAction` (`tools.js:~1056`) accepts any tab created in the same window during the action. Kimi reproduced a tab with `openerTabId:555` being reported as opened by a click on tab 1.
- **Change:** require `o.opener === tabId`; fall back to window match only when `opener == null`.

### 1.7 Stream recovery keeps screenshots
- **Problem:** the resumed-stream branch (`sidepanel.js:~1181`) commits partial calls and results but never adds their `images` or updates `lastModelImage`, and doesn't `view.finish(partial)`. The steering branch above it does.
- **Change:** one shared "commit partial response" helper used by both branches.

### 1.8 Expert (`consult`) side effects and settings
- **Problems:**
  - Each consult capture goes through `captureView`, which registers a view in the agent's 8-slot registry and consumes `lastClicks` (`tools.js:~1239`, `~1248`). Up to 6 per consult, so later `view_id`s can fail with `NO_VIEW`.
  - `effort = cfg.effort ? args.effort || cfg.effort : null` (`consult.js:~176`) ignores the model's `effort` when the setting is Auto, and lets the model lower an explicit user setting.
  - `stats.calls++` runs before the request (`consult.js:~179`), so failed calls use up the budget.
  - `CONSULT_MAX_TOKENS = 8192` can be eaten by GPT Sol's reasoning, giving an empty answer.
  - Multiple crops of one unchanged viewport are captured serially.
- **Change:** `captureView({ register: false, aids: false })` for consult; honor `args.effort` under Auto and treat an explicit user setting as a floor; count calls after a non-empty answer; raise max tokens to the model's `maxOut` (cap ~16k); capture once and crop locally for same-view regions; honor bounded `Retry-After`.

### 1.9 Run lifecycle
- **Problems:**
  - `send()` (`sidepanel.js:~858`) checks `running`, then awaits `setMode`, `currentTabInfo`, `contextLine` before `run()` sets it. A second Enter can start an overlapping run.
  - Teardown sets `running=false` before awaiting `overlayOff()` / `detachAll()`; an old detach can land after a new run attaches.
  - No `pagehide` handler: closing the panel mid-run leaves the debugger attached and possibly a mouse button held.
- **Change:** synchronous `starting` lock at entry; await cleanup before `runEnded`; `pagehide` → `detachAll()` + `overlayOff()`.

### 1.10 Smaller verified-by-reading fixes
- `cdpDrag`'s `finally` sends `Input.setInterceptDrags {enabled:false}` and the mouse release through `raceDialog`, so a dialog mid-drag leaves interception on. Bypass `raceDialog` for cleanup commands.
- `unblock()` attaches CDP even when `agent.trusted` is false and never detaches; it can also return false after successfully clearing an alert.
- `slowUrls`, `lastClicks`, `dialogs`, `dialogWaiters`, `fxDialogs` are never cleared on tab removal. `slowUrls` also suppresses settling for a URL forever after one 3 s timeout — scope it to the document with an expiry.
- `viewCtx` is a module global (`tools.js:~1762`); parallel `tab_open` calls overwrite it. Pass it explicitly.
- `cdpKeys`: `mods & 6` ignores Alt, so `Alt+a` also sends text `a`. `MAC_CMD` lacks `Meta+Backspace` and `Meta+Arrow*`.
- `sites/canva.js` and `sites/gdocs.js` use their own non-abortable `sleep`; Stop during `canva_download` keeps polling up to 90 s. `canva_read` calls `design()` twice.
- Coordinates print with 13 decimals ("Dragged (1017.9791666666667, …)"). Round to 1 decimal.

**Acceptance:** `node test/unit.mjs` passes with new cases for 1.1, 1.3, 1.4, 1.5, 1.6, 1.8 (registry), and `buildMessages` (2.5). Medium benchmark 115/115.

---

## Phase 2 — Speed (minor release)

### 2.1 Slow-start resend aborts healthy requests ✓ verified
- **Problem:** one pool of first-token samples for all calls (`sidepanel.js:~914`, `llm.js:~25`). After three fast text-only calls, the limit sits at the 6 s floor, and an image-heavy or medium-effort call is cut and resent. Reasoning that arrives only as `reasoning_details` never calls `first()` (`llm.js:~223`). CHANGELOG records ~107 s lost in one Dec 1 run.
- **Change:** baseline per request class (images yes/no, effort, resolved provider); higher floor for image calls (e.g. 15 s + 3 s per image); call `first()` on `reasoning_details`. Don't resend if the last resend was not faster.
- **Measure:** count of slow resends and time lost per Medium run, before/after.

### 2.2 Catch the next task's heading after a Submit
- **Problem:** in every export, 5–7 of 7 correct Submits were followed by a `read_page` / `get_text` / `screenshot` round. `settleAfter` (`tools.js:~497`) stops after 80 ms of quiet; the next h2 appears later, so `majorChange` misses it.
- **Change:** for submit-like clicks (name matches submit/next/continue/check/done/finish, or `type=submit`), keep watching after the normal settle; if a visible h1/h2 changes, wait for quiet and attach the "Page context after major update" snapshot. Cap ~1.2 s, stop after ~300 ms with no mutations.
- **Expected:** 4–8 s per Medium run (5–10%).

### 2.3 `read_page` waits on every call ✓ verified
- **Problem:** `read_page`, `initialView`, and tab snapshots pass `wait: true`, so `ready()` (`content.js:~406`) always runs `settle(120, 1000)`, then loops up to 2.5 s while the page has under 150 characters of text — even on a finished login form or canvas page.
- **Change:** when `readyState === 'complete'` and the page already has controls or a surface, skip the sparse loop and use a short settle. Keep the full wait for `loading` or `aria-busy`.

### 2.4 Attach a capture when a canvas or SVG first appears
- **Problem:** each visual task opens with `read_page` then `screenshot` — 2 rounds, 6–7 per run. `autoView()` (`content.js:~2453`) only looks for `canvas`, never `svg`.
- **Change:** when a result's snapshot shows a newly visible `canvas` or large `svg` (≥300×200), attach an area capture through the existing `finishView` image channel. Once per surface per heading; skip if the tool already returned an image or the model has no vision.

### 2.5 Keep the prompt cache stable
- **Effort switching:** 7 of 12 mid-run effort changes had <50% cache hits. `escalateReasoning` (`visual.js:~212`) drops back to base on every new heading. Change: within a run, only raise effort. Separately, don't raise to medium just because an image exists when the task gives known coordinates (`visual.js:~197`, `sidepanel.js:~1246`) — raise on failure, probes or ambiguity instead.
- **Old reasoning:** `buildMessages` (`sidepanel.js:~746`) drops `reasoning_content` before the last user turn but not unsigned `reasoning_details` ✓ verified. Apply the same `i < lastUser` rule; keep signed/encrypted blocks.
- **Provider churn (*suspected*):** latency-sorted OpenRouter routing may pick a different host each round, and caches are host-local. Log cache rate by resolved provider first; then test per-run provider affinity and `require_parameters: true`.
- **DSML leak resend:** add `err.leaked` to the zero-wait resend list and keep `usage` on the thrown error.

### 2.6 Drags: no cosmetic waits ✓ verified
- `cdpDrag` (`tools.js:~590`) awaits `cursorTo` and sleeps 260–480 ms for the ghost-cursor glide before every press (Firefox path does the same, `content.js:~1626`). That's ~40% of drag time.
- `follow()` fires a `cursorTo` script call on every move step even with the overlay off; `cursorTo`, `quiet`, `changes`, `capturePrep`, etc. aren't in the no-overlay list (`tools.js:~214`).
- **Change:** don't wait for the glide (or cap ~60 ms); skip `follow()` when the overlay is off; throttle it otherwise; add internal helpers to the no-overlay list.

### 2.7 Fewer script and CDP round trips per action
- Merge `changes` + `changedContext` into one call after each action (`tools.js:~497`).
- In `type`, skip `reselect` + `Meta+a` when the field is already empty (`tools.js:~2092`).
- For plain, non-autocomplete inputs over ~12 chars, use `Input.insertText` for all but the last character (path already exists and is read back).
- `menuHas` runs `menuFind` with side effects and the next step runs it again; return the found point instead.
- Gdocs pack calls `settle` 16 times and discards the result; use `quiet`. Non-final `menu` steps likewise.

### 2.8 Screenshot pipeline
- When CDP is already attached, use `Page.captureScreenshot` with `clip` + `scale` instead of `captureVisibleTab` → decode → resize → re-encode (up to three JPEG encodes, and `captureVisibleTab` is rate-limited to 2/s).
- Keep a small decoded thumbnail per registry entry so `pixelEvidence` doesn't decode two JPEGs per action.
- A/B `DETAIL.normal` width 1440 vs 1280 (or 1:1 CSS scale, see 3.1) on Count the shapes and Drop a pin.

### 2.9 Fewer tokens per round
- Scroll results embed up to 5,000 chars of "On screen now" outside `SnapshotDeltas` (`content.js:~2157`, `~2217`); spatial scrolls add a screenshot and legend on top. Route it through deltas.
- `refuseWithView`, `consult`, visual `initialView` (no `ordinal`), discarded `menu` / gdocs `settle` calls all write phantom views into `SnapshotDeltas`, so later results say "unchanged since view #k" for views the model never saw.
- `tab_switch` returns only title/URL; return the same bounded `quickSnapshot` as navigation.
- Tool schemas are ~23k chars (~6.4k tokens). Trim descriptions that repeat `prompt.js` rules.

### 2.10 Side panel main thread
- `field.js` animates ~3,000 cells at 30 fps during runs, on the same thread as streaming and JPEG encoding. Drop to 10–15 fps while running.
- `reasoning(r)` (`sidepanel.js:~489`) writes the DOM on every delta; throttle with `requestAnimationFrame` like `text(s)`.

**Acceptance:** Medium benchmark, 3–5 runs, median time and rounds per task vs. 1.13.1; 115/115 on every run; slow-resend count and cache rate logged.

---

## Phase 3 — Visual accuracy (minor release)

### 3.1 One coordinate unit in screenshots
- **Problem:** the model is told to aim in image pixels with `view_id`, but:
  - `marks()` (`content.js:~2681`) still draws pink 100 px rulers labelled in CSS pixels on every labelled capture (1.10.0 removed the panel grid for this exact reason).
  - The red-ring caption prints CSS coordinates (`tools.js:~1253`).
  - `screenshot({region})` and `consult` regions only accept CSS coordinates.
  - On a DPR-2, 1119 px viewport, captures are 1440 px wide (scale 0.777). Runs show the model mixing units.
- **Change:** pick one of —
  - (a) capture full-viewport normal-detail images at 1:1 CSS scale when the CSS width fits, so all units agree (also ~40% fewer image tokens); or
  - (b) remove the page rulers (or redraw in image pixels on the canvas), print red-ring coordinates in image pixels, and accept `space`/`view_id` on `screenshot` / `consult` regions.
- Recommended: (a) for full frames plus the caption/region fixes from (b).

### 3.2 SVG diagrams
- `elements()` only exposes SVG children with `aria-label`/`role`/`tabindex`/`href` (`content.js:~254`). Ports named by `<title>` and nodes labelled by `<text>` are invisible, so `to_target:"Enter email"` can't resolve. Expose `*:has(> title)` and `g:has(> text)` inside interactive SVGs (keep the 80 cap).
- A port with `role="button"` isn't an opaque surface, so dragging from it is checked as a DOM drag; wiring adds a `<path>` without moving the port, and `dragFailed` throws "nothing moved" on a valid connection (*Gemini, verified by reading*). Treat added `path`/`line`/`polyline` in the parent SVG as success.
- `surfaceOf` and `snapshot` require `role="img"` on `<svg>`; most diagrams don't have it. Accept large visible SVGs.
- `labelOf()` returns own text for non-interactive SVG elements, so `find` / `click({target})` miss aria-labelled ones. Use `nameOf` for SVG-namespace elements.

### 3.3 Fewer rounds on Wire the flowchart
- Today each connection is a round: DeepSeek Flash rarely sends more than one call per reply, `batch` rejects coordinates (`batch.js:~33`), and `drag_paths` is in `DISABLED_TOOLS` (`tools.js:~1684`) with no recorded reason.
- Options, in order of risk:
  1. With 3.2 in place, batch drags by ref/label (`drag ref → to_target`), which `batch` already allows.
  2. Let `batch` take coordinate drags/clicks from one validated `view_id`: validate every endpoint before the first input, one settle and one view at the end, stop on navigation or dialog with an exact applied count.
  3. Re-enable `drag_paths` with the same checks.
- Target: ~13 rounds → 3–4. **Gate on 115/115 across 3–5 runs.** Never let pixel diffs drive blind retries.

### 3.4 Help the agent use the expert for map/pin tasks
- Drop a pin ranges from 10 to 34 rounds. Add to the consult guidance: to locate a point, `consult` with `last_view:true` and ask for image-pixel coordinates in that `view_id`, then click with `space:"image"`. Add one line to `CONSULT_SYSTEM`: report locations as pixel (x, y) in the given image's W×H.
- When consult is enabled, have the `same-page` and `no-change` stall hints (`stall.js:~132`) suggest it.
- Narrow the "must consult" wording in `prompt.js:~8` so mechanical coordinate execution and tool-verified checks don't trigger an expert round (*suspected*, check logs).

### 3.5 Pixel evidence and stale-view checks
- Crop-aimed clicks use the crop as baseline; `pixelEvidence` returns null whenever widths differ, so every Drop a pin click logged `pixel_changed: null`. Compare against the latest full view with the same scroll/layout.
- `sameView` treats `origin {x:0,y:0}` as equal to no origin; `views.latest()` can return a crop as a full-frame baseline.
- `layoutFingerprint` (`content.js:~2431`) hashes 1 px-rounded rects; a 1 px jitter anywhere triggers `STALE_VIEW`, a refusal, a recapture, and a lost round. Quantize to 8 px.

### 3.6 Targeting
- `snapAt` searches 25 px around a coordinate click on tile maps and plain SVGs and can move the click onto a zoom button or pin. Don't snap when the call used `space:"image"` + `view_id`, or when the hit is an SVG descendant / large `img`.
- `opaqueSurface` rejects map/whiteboard overlays that only have `cursor:pointer` or `tabindex=0`, which breaks `click_points` there.
- Covered clicks: when every point is covered, Chrome falls back to a synthetic click on the element (`tools.js:~1911`), which can activate controls behind a modal. Deliberate today; consider failing with the covering element unless it is non-interactive. **A/B** — may cost rounds on pages with banners.
- Duplicate exact labels: the resolver clicks the first match and notes "N matches" (`content.js:~688`). Consider requiring `near`/`nth` for risky controls only. **A/B.**

### 3.7 Coordinate safety
- Relative drags (`dx/dy`) aren't viewport-checked, and CSS-offset drags skip `viewMeta()` (`tools.js:~1356`, `content.js:~1535`). Validate both endpoints before any press.
- Click bursts (`tools.js:~1387`) don't check for navigation between points. Check after each point (with the epoch from 1.2) and stop with an applied count.

### 3.8 Scrolling and feeds
- `scrollFind` (`content.js:~2098`) always prefers any inner scroller over the main page, even a small sidebar. Rank by scrollable range; fall back to the main page.
- Uses `innerText` instead of `pageText` on inner scrollers (misses shadow DOM).
- Waits one frame when nothing changed; give lazy feeds one short settle at the bottom before giving up.
- `centerMatch` uses `scrollIntoView`, which can move the outer page and unmount a virtualized row.

**Acceptance:** per-task rounds for Count the shapes, Drop a pin, Wire the flowchart vs. 1.13.1; 115/115; no wrong Submits.

---

## Phase 4 — Site packs and recovery (patch)

- **Docs:** checklist `checked:true/false` sends the toggle without reading state (`sites/gdocs.js:~1156`); image width and mode changes are never compared with the request (`~1013`, `~1357`); exports proceed after ~4.8 s even if still saving (`~605`); final text lists properties as verified that weren't.
- **Canva:** a re-rendered element returns "Done" unchecked (`sites/canva.js:~581`); fill/colour checks are skipped when the property is missing; a disabled Arrange button is read as "already at front/back".
- **Final site check:** `finalChecked` (`sidepanel.js:~1110`) isn't re-armed when the model edits again after the check. Re-arm on any pack mutation.
- **Rich editors:** typing checks only the last line; paste targets `deepActive()` even if focus failed (`tools.js:~811`, `~833`). Verify focus and the full content.
- **Auto reasoning:** `shouldEscalate` / `escalateEffort` in `reasoning.js` are never called; `lastHeading` isn't seeded from the first view, so task 1 → 2 doesn't reset effort or evict images; an `h3` toast can drop effort and wipe images mid-task.

---

## Phase 5 — Tooling and larger work

- **Log analyzer** (`scripts/analyze-log.mjs`) pairs the kth `llm` event with the kth assistant message; resumed streams shift everything after. Log a stable call id and the actual request composition (image floor, failed attempts).
- **Schema key order for Wafer:** `click` (`space`/`view_id` sort before `x`/`y`), `type` (`clear`/`submit` before `text`), target fields (`near`/`nth` before `target`), `consult` (`context`/`last_view` before `question`). Start by reordering the prompt examples (e.g. `click({view_id, x, y})`), add a test that examples are alphabetical, and only rename keys if logs still show dropped arguments.
- **CDP timeouts** (*suspected*): only `cdpDrag` guards against input stalls on non-rendering tabs; `cdpClick` / `cdpKeys` / `cdpType` and inactive-tab `Page.captureScreenshot` have no timeout. Wrap `cdp()` in a ~10 s bound (except releases). Needs a live single-tab background test.
- **CDP fallback metadata** (*suspected*): if `captureVisibleTab` fails and CDP attaches, the debugger bar can change the viewport after `vp` was measured. Re-prepare after attaching.
- **Cross-origin iframes:** content script is main-frame only. Frame-scoped snapshots and refs via `chrome.scripting` with frame offsets for CDP input. Large; outside the benchmark.
- **Detach policy:** detaching at the end of every run means paying attach + infobar again next run; consider detaching after idle instead (together with 1.9).

---

## Measurement protocol

For every phase that touches agent behaviour:

1. Medium benchmark, 3–5 runs on the new build and on 1.13.1, same model and settings.
2. Record per task: time, model rounds, prompt/completion tokens, cache rate, slow resends, consult calls.
3. Accept only if every run is 115/115 with zero wrong Submits and zero skipped tasks.
4. Put the medians in the changelog entry under **Agent behaviour**.

## Missing tests to add

- Placeholder arguments (1.1)
- Navigation epoch (1.2)
- Stall watcher with unknown outcomes and batches (1.3)
- `riskOf` with coordinates (1.4)
- `batch` + `DIALOG_OPEN` (1.5)
- Opener-only tab attribution (1.6)
- Consult captures don't touch the view registry or `lastClicks` (1.8)
- `buildMessages` drops unsigned `reasoning_details` before the last user turn (2.5)
- First-token limit by request class (2.1)
- Prompt/tool JSON examples in alphabetical key order (Phase 5)
