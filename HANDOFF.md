# TuffAgent visual-speed implementation handoff

Date: 2026-11-21

## Mission

Implement and verify a visual/spatial speed overhaul in `/Users/beckett/Developer/TuffAgent`.

The goal is to approach CrazyAgent's benchmark latency while preserving TuffAgent's accuracy, semantic site packs, streaming execution, and fully self-contained MV3 architecture. Do not stop after writing another analysis or plan: make the code changes, add coverage in the existing test style, run the available checks, and report any live-benchmark verification that remains blocked.

## Hard requirements

- The agent must work completely inside the extension. **No Node process, localhost server, DSH runtime, new service, or new dependency.**
- The companion ([`companion/`](companion), a Go program for macOS, Windows and Linux) is the one exception, and it is **optional**: off by default, and nothing in the extension may need it, suggest it during a run, or behave differently without it. Its permission (`nativeMessaging`) is optional too, asked for by its switch and given back when the switch goes off. The agent loop, the chat and the model keys stay in the extension. [`docs/invariants/companion.md`](docs/invariants/companion.md) has the rules.
- Modify only TuffAgent. CrazyAgent is a read-only reference at `/Users/beckett/Developer/crazyAgent`; never change, install, start, or update it.
- Preserve trusted CDP input where available and graceful synthetic fallbacks in Firefox. Do not make ordinary Chrome-only optimizations break Firefox.
- Do not trade accuracy for speed. Acceptance remains **115/115 points, zero wrong submissions, zero skipped tasks** on the user's Medium benchmark.
- Do not hardcode a model for all users and do not apply blanket Low reasoning. Model selection and explicit reasoning overrides remain user settings.
- Do not globally remove DOM/network settling, targeting checks, postcondition checks, or verification. Use the fast path only where canvas pixels are the appropriate evidence.
- Pixel changes are diagnostic evidence, not proof of application success. Never turn them into blind retry/re-aim loops.
- Validate complete bursts before the first side effect. Stale, ambiguous, off-screen, or unsupported coordinate actions must fail before input.
- Preserve streaming tool starts, sequential mutation ordering, read-only parallelism, cache-friendly history, existing site-pack semantics, and `afterAction` navigation/new-tab handling.
- Keep the no-build-step, dependency-free source layout and current coding style. Commit and push as [`AGENTS.md`](AGENTS.md) says: one commit per change, as soon as it is done.
- Never print, log, or expose API keys. Live model benchmarks require the user's harness and permission to spend model credits.

## Evidence from the existing benchmark

These are single paired runs, so treat exact ratios as directional and rerun enough times to obtain medians.

| Task | CrazyAgent, 100% | TuffAgent original, 100% | TuffAgent 1017 + Low, 84% |
|---|---:|---:|---:|
| Rank by value | 22 s | 12 s | 7 s |
| Buried setting | 17 s | 16 s | 11 s |
| Count the shapes | 4 s | 186 s | 62 s, 2 misses |
| Drop a pin | 23 s | 152 s | 87 s |
| Wire the flowchart | 40 s | 151 s | 224 s, 1 miss |
| Book the dates | 19 s | 21 s | 4 s |
| Needle in the feed | 13 s | 67 s | 15 s |
| **Total shown by harness** | **2:26** | **10:14** | **6:59** |
| **Score / misses** | **115/115, 0** | **115/115, 0** | **97/115, 3** |

Important conclusions:

- Original TuffAgent was already faster on the three ordinary tasks: 49 s versus CrazyAgent's 58 s.
- The four visual/spatial tasks took 556 s versus CrazyAgent's 80 s: approximately **7x slower**.
- Exact `deepseek/deepseek-v4.1-flash-1017` + Low reduced total time by 32%, but accuracy fell from 100% to 84%. It is not an acceptable standalone fix.
- The 1017 + Low run changed two variables at once (model ID and effort), so it does not isolate either one.
- Flowchart wiring became slower and less accurate under Low. Visual counting also lost substantial accuracy. Complex visual analysis needs a more conservative reasoning policy than simple DOM actions.

## Why CrazyAgent is faster on these tasks

The useful techniques are extension-local; its companion is not required.

1. **Initial auto-view:** CrazyAgent supplies page content before the first model decision, using DOM/text for ordinary pages and a screenshot for detected canvas apps. See `/Users/beckett/Developer/crazyAgent/extension/sidepanel/browser.js:4514` and `:4421`, plus `/Users/beckett/Developer/crazyAgent/companion/session-controller.mjs:762`.
2. **Action includes the next view:** coordinate clicks and surface drags return a fresh image and pixel evidence, avoiding a separate screenshot/model round. See `extension/sidepanel/browser.js:5296` and `:6650` in CrazyAgent.
3. **Bursts:** up to 20 coordinate clicks share validation, one debugger session, one settle, and one final view. See `extension/sidepanel/browser.js:153` and `:5274`.
4. **Paint-based settling:** two animation frames with a bounded fallback replace a fixed or DOM-heavy canvas wait. See `extension/sidepanel/browser.js:470`.
5. **View identity:** captures carry `view_id`, dimensions, viewport, scroll, and layout information so stale coordinates fail closed. See `extension/sidepanel/views.js:79`.
6. **Adaptive reasoning:** direct action/navigation/reactive work uses Low; inspection/synthesis uses Medium. See `packages/dsh-browser-extension/lib/reasoning.js:132`.
7. **Cheap captures:** a 640 px/JPEG-50 mode exists for intermediate checks. See `extension/sidepanel/browser.js:3504`.

CrazyAgent's optimization history explicitly found that model round trips dominated per-click time, not local CDP work. Optimize the number of model decisions first, then local capture/wait overhead.

## Current TuffAgent integration points

- `sidepanel.js:491-496` and `:527-537`: a new run initially receives time/tab metadata but no page snapshot or image.
- `sidepanel.js:470-488`: Auto currently omits the reasoning parameter; only an explicit non-Auto setting is sent.
- `sidepanel.js:585-790`: agent loop. It already starts tools while arguments stream and already attaches tool-generated images after a response. Reuse this rather than inventing another image channel.
- `sidepanel.js:56-59`: typed user turns exclude `_img` and `_hidden` messages. Preserve this when adding an initial visual message.
- `llm.js`: streams tool calls early. Add resolved-model logging without changing this behavior.
- `tools.js:175-207`: persistent CDP attachment already exists.
- `tools.js:248-279`: DOM/network settling and change reporting; keep for ordinary DOM actions.
- `tools.js:603-653`: snapshots, `afterAction`, and canvas selection notes.
- `tools.js:692-785`: core tool schemas.
- `tools.js:941-1100`: click, drag, type, key, scroll, and separate screenshot implementations.
- `content.js:696-811`: DOM settle/change observation.
- `content.js:881-930`: coordinate aiming; existing `click` x/y values are CSS viewport coordinates. Do not silently change their meaning.
- `content.js:1424-1455`: DOM scroll and viewport snapshot; no trusted canvas-wheel fallback or image result.
- `content.js:1613-1650`: viewport metadata, labels, and capture preparation.
- `sites/canva.js:503-526`: full reads can select every text element to enumerate fonts.
- `sidepanel.js:764-780`: automatic final site-pack read.

## Implementation sequence

Keep each milestone independently testable. Do not rewrite the whole agent loop.

### 1. Add measurement and factor screenshot capture

Before changing behavior, make latency attribution visible in the existing chat log:

- Record requested model and the actual response `model` returned by OpenRouter, plus provider, TTFT, total model time, and usage. `llm.js` currently retains provider and generation id but not the resolved response model.
- For browser actions, log view mode, view id, capture/encode time, settle time, and pixel-check outcome where applicable. Use the existing `tool`/`llm`/`end` log events rather than a parallel telemetry system.
- Factor the `screenshot` case in `tools.js` into a reusable helper that can be called by initial auto-view and spatial actions without manufacturing a fake model tool call.
- Support `detail: "fast" | "normal" | "high"`:
  - fast: 640 px, JPEG quality about 50, for checks only;
  - normal: current 1280 px behavior, the default for aiming;
  - high: up to 2048 px for tiny details.
- Preserve label/ruler behavior and image-to-CSS scale text. Add `view_id` and scale metadata to every viewport capture.
- On Chrome, add `Page.captureScreenshot` as a fallback for unfocused/minimized/background tabs and `captureVisibleTab` failures. Do not activate a background tab or steal focus just to capture it. Firefox keeps its supported capture path.
- Deduplicate only byte-identical consecutive model images. Keep capture metadata and explicitly note when an image was omitted as a duplicate. Never dedupe merely similar-looking canvases.

### 2. Add initial automatic page context

At the beginning of a run, gather one initial view before the first model request:

- Ordinary page: bounded rendered text/snapshot and controls; no mandatory screenshot.
- Dominant canvas/visual app: a labelled normal screenshot.
- Do not include both redundant full DOM text and a full image when the canvas path is selected.

Use conservative detection: known canvas applications, or a large canvas (CrazyAgent uses at least 320x200 and 25% of the viewport) in an application/editor-like shell. Avoid treating decorative canvases as proof that the whole page is opaque. When DOM content is useful, prefer it.

Integrate with the initial user message rather than emitting a synthetic tool result. For a visual initial view, use the existing multimodal message shape and `_img` handling so `buildMessages`, replay, history trimming, and `typed` continue to work. For DOM-only views, keep a stable text representation for prompt-cache friendliness.

Expected result: visual questions such as Count the shapes can be answered from the first model call instead of spending rounds discovering that a screenshot is necessary.

### 3. Return fresh views from spatial actions

Add a common view argument to coordinate/spatial operations:

```text
view: "auto" | "full" | "compact" | "none"   // default auto
```

Apply it to `click`, `drag`, and `scroll`; use it only where meaningful for ordinary elements.

- `auto`: full image for coordinate/canvas/surface work; existing compact DOM result for ordinary DOM work.
- `full`: one fresh labelled image after the action, with its new `view_id`.
- `compact`: existing DOM delta without an image; invalidate old image coordinates if layout, navigation, viewport, or scroll changed.
- `none`: no final capture or pixel diff. Return explicit `screenshotSkipped` semantics and keep outcome unknown where there is no other evidence.

For coordinate clicks and canvas drags, compare against the previous compatible capture when available and report `pixel_changed: true | false | null`, plus a small bounded region statistic if useful. A missing baseline or incompatible scope produces `null`, not `false`. Never describe pixels as proof that the intended edit persisted.

Run existing `afterAction` logic first when navigation or a new tab may have occurred. Capture only the correct final tab; do not replace the existing navigation snapshot with an image of the old tab.

For canvas scrolling, add trusted `Input.dispatchMouseEvent` wheel fallback when DOM scrolling does not move the surface. Support a wheel centre in current CSS coordinates and return the fresh view after scrolling. Preserve ordinary nested-scroller behavior.

### 4. Add bounded coordinate bursts and a canvas fast path

Extend `click` without breaking existing calls:

```text
points: [{x, y}, ...]             // 1-20, mutually exclusive with singular x/y
space: "css" | "image"           // default css for backward compatibility
view_id: positive integer         // required to disambiguate image-space input
settle_ms: integer 0-400          // optional explicit override
view: auto | full | compact | none
```

Rules:

- Existing singular x/y calls keep their current CSS meaning.
- A burst has one argument/view validation pass, one coordinate-basis check, one persistent debugger session, one paint settle, and at most one final view.
- Validate every point before the first click. Reject malformed arrays, mixed singular/plural coordinates, unknown view ids, incompatible scales, off-screen points, and unsupported document-editor bursts before input.
- Do not add dependent mutating bursts for Google Docs or other semantic document editors; their dedicated tools remain authoritative.
- Return per-point coordinates and pixel outcome, plus one final view when requested. `view:none` returns `pixel_changed:null` for every point, never a fabricated no-op verdict.

Add a page-side two-`requestAnimationFrame` settle with a bounded fallback (approximately 120 ms) for opaque canvas actions. Use the explicit `settle_ms` override for asynchronous canvas responses. Do not use hidden-tab hangs as an excuse to steal focus; the fallback must remain bounded.

On this canvas path, skip irrelevant network-quiet and DOM-change waits. Keep those waits for normal DOM buttons, inputs, menus, navigation, and site-pack operations. Do not change the current trusted drag interpolation merely for style; the important drag improvement is the returned fresh view and clearer surface evidence.

### 5. Add view identity and stale-coordinate protection

Maintain a bounded per-tab registry (about eight recent viewport captures) containing:

- monotonically increasing `view_id` for the panel session;
- tab id, URL, document/navigation identity where available;
- image width/height and CSS/image scale;
- viewport width/height/DPR;
- scroll position and a compact layout fingerprint when available;
- the retained latest compatible image for pixel comparison.

Accept `view_id` on coordinate click/drag/scroll operations. Default to the newest compatible view only when unambiguous. Reject coordinates that fit a different capture scale or an old navigation/viewport/scroll state. Include the selected `view_id` and scale in results so the model can make the next call correctly.

A pre-input `NO_VIEW`, `STALE_VIEW`, or `AMBIGUOUS_VIEW` refusal should include a fresh full view when safe, and must not dispatch input. Do not repeatedly execute the same refused coordinates against that fresh view unless the model explicitly re-measures and names the new view.

### 6. Make Auto reasoning task-aware and update guidance

Add a small pure policy module rather than importing the DOM-heavy panel into tests.

Recommended initial policy:

- `navigate` and simple deterministic DOM action -> Low;
- simple known-coordinate repeated execution -> Low;
- visual counting/analysis, ambiguous spatial targeting, and complex multi-endpoint flowchart work -> Medium;
- inspection, comparison, and synthesis -> Medium;
- explicit user Low/Medium/High selection remains unchanged.

Classify once per run and keep it stable for that run. Do not oscillate effort between requests or silently override an explicit user choice. In particular, do not reproduce the blanket-Low run's Count/Flowchart regressions.

Update the system and tool prompts after the features exist:

- use initial supplied context instead of a redundant discovery read;
- use bursts for independent known points;
- do not call `screenshot` after an action that already returned `full`;
- use `view:none` only when no structural/visual confirmation is needed;
- use `detail:"fast"` for checks, normal for aiming, high for tiny details;
- pass the measured `view_id` with image-space coordinates;
- never retry unverified canvas input blindly.

Keep prompt text cache-stable and do not add time-varying content to the system prompt.

### 7. Reduce actual Canva-pack overhead separately

Canva is scaled HTML, not the same thing as an opaque HTML canvas. Preserve its semantic tools and readback guarantees.

- Make broad `canva_read` and the automatic final check default to `fonts:false`; allow explicit `fonts:true` when font enumeration is actually required.
- Do not select every text element merely to produce a general final read. `canva_set` already verifies requested font changes; keep that targeted verification.
- Cache design/layer reads only within one semantic operation and invalidate after every mutation. Do not reuse stale design state across model calls.
- Remove the duplicate mouse movement in the pack's `clickAt`: its `api.click` path already emits the move before press/release.
- Retain appropriate DOM quiet/readback waits for Canva; do not apply the opaque-canvas skip blindly.
- If profiling still shows many model rounds for a known design specification, add a bounded semantic batch operation for independent `canva_set`/`canva_arrange` edits. Validate all edits first, stop on failure, report exactly which edits applied, and never repeat applied work automatically. This is lower priority than the visual-loop changes above.
- Update the Canva tool description, prompt, README default behavior, and fixtures to match any changed defaults.

## Tests to add in the existing infrastructure

Use `test/unit.mjs` for pure helpers and the existing browser fixtures for page behavior. Do not add a new framework or live-model unit tests.

Unit coverage:

- reasoning classification and explicit override behavior;
- burst argument validation, including mixed x/y + points, empty/over-limit arrays, and validation before side effects;
- CSS/image coordinate mapping, scale selection, off-screen rejection, stale/ambiguous view handling;
- view registry bounds and navigation/scroll invalidation;
- duplicate-image admission only for exact duplicates;
- initial message construction for DOM-only and visual cases, preserving `typed`, `_img`, replay, and trimming behavior;
- resolved response model capture in the streaming client;
- view:none result semantics (`pixel_changed:null`, no stale image attached).

Browser fixture coverage:

- a canvas receives exactly one trusted pointer sequence per requested point;
- a burst performs one settle and one final capture, not one per point;
- adaptive paint settle and explicit delay behavior;
- click/drag returns a fresh image and honest pixel evidence;
- stale/off-screen points cause zero input;
- canvas wheel fallback and unfocused capture fallback;
- ordinary DOM clicks still perform their existing network/DOM settle and change reporting;
- Canva read with default fonts does not iterate every text node, while explicit font reads/edits still verify correctly.

Update `/test/fixture.html`, `/test/checks.js`, `/test/canva.html`, and `/test/canva-checks.js` only where their current patterns fit. Do not claim the stand-in Canva fixture proves real Canva behavior.

## Verification commands and live acceptance

Run the cheap gates after each milestone:

```bash
node test/unit.mjs
```

For existing browser fixtures, serve the repository and run their console entry points:

```bash
python3 -m http.server
```

- `/test/fixture.html`: `await runChecks()`
- `/test/canva.html`: `await runCanvaChecks()`

There is no normal build step. Reload the unpacked extension and reopen the panel after source changes. Exercise real Chrome trusted-input behavior, not just imports or pure functions. Check Firefox fallback behavior for code paths shared with `CAN_DEBUG === false`.

For live acceptance, use the user's Medium browser-agent benchmark with fresh initial state:

1. Establish the current baseline with exact `deepseek/deepseek-v4.1-flash-1017` and a fixed effort.
2. If comparing model versions, change only the model ID. If comparing reasoning, change only effort. Do not repeat the confounded 1017 + Low comparison.
3. Run at least 3 repetitions per important scenario; Count the shapes and Wire the flowchart deserve 5 because their observed results varied substantially.
4. Record median wall time, score, misses, model rounds, tool calls, screenshot count, failed calls, wrong-target actions, tokens, TTFT/model time, and browser-tool time.
5. Require **115/115, zero wrong submissions, zero skipped** before calling the work successful.
6. Compare against CrazyAgent's observed 2:26 overall / 80 s visual-task reference under equivalent conditions. Do not claim a 5x or matching result from one lucky run.

If the benchmark harness or permission to spend model credits is unavailable, finish all local implementation and checks, then state precisely that live speed/accuracy acceptance remains unverified and ask the user for the harness/run permission. Never fabricate those results.

## Definition of done

- All core visual-loop milestones are implemented in TuffAgent itself, with no companion or new dependency.
- Existing ordinary DOM behavior and semantic site-pack behavior remain covered and working.
- Unit and available real-extension fixture checks pass on the final source.
- The model no longer needs a separate discovery round to see a canvas, and spatial actions can return their own fresh view.
- Known coordinate bursts avoid per-point model/capture/settle overhead, while unsafe dependent actions remain guarded.
- Auto reasoning does not degrade complex visual accuracy for the sake of Low-effort latency.
- Actual Canva reads avoid unnecessary per-text-element selection without weakening requested font/property verification.
- Benchmark evidence meets the accuracy gate and is reported with enough timings to prove where remaining latency lives.
- README/tool descriptions/comments that describe changed behavior are updated. No generated logs, test output, credentials, or unrelated files are left in the repository.

## Handoff state

When this file was originally written (2026-11-21), no TuffAgent implementation changes had been made. All seven milestones above have since been implemented in TuffAgent (see [DONE.md](DONE.md) for what shipped and [TODO.md](TODO.md) for remaining follow-ups such as Canva per-operation read caching and live benchmark verification). The hard requirements and acceptance criteria above remain in force.
