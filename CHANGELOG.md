# Changelog

Every version bump gets an entry here; see [`AGENTS.md`](AGENTS.md). Newest first. Changes that can affect benchmark speed or accuracy go under **Agent behaviour**.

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
