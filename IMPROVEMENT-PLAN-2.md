# TuffAgent: next improvements (after 1.16.0)

A second read of the engine, looking for what the first plan (`IMPROVEMENT-PLAN.md`, phases 1–5 shipped in 1.13.2–1.16.0) left on the table. Everything below is grounded in the code as it stands on `main` (uncommitted 1.16.0 tree, `node test/unit.mjs` all passed). Nothing here is implemented yet.

**Status (1.17.0):** done — B1, A1, A2, A3, B3, C1, C2, C4, C5. Deferred because they need a live benchmark or a design decision first — B2 (history tier: see the note there about snapshot-delta bases), B4 (wording), B5 (expert effort), B6 (`read_page` budget), A4 (effort step-down), C3 (file upload), A5, B7.

## The three numbers that frame everything

Measured on the current tree (chars; ~3.5–4 chars per token for this kind of text):

| Fixed on every request | chars | ≈ tokens |
|---|---|---|
| System prompt (`prompt.js`) | 9,325 | ~2.4k |
| Tool schema, 28 tools (`tools.js` `TOOLS`, minus `DISABLED_TOOLS`) | 20,623 | ~5.5–6k |
| Google Docs pack (prompt 5,897 + tools 7,682) — **sticky for the whole chat** once any Docs URL is opened | 13,579 | ~3.5–4k |
| Canva pack | 5,044 | ~1.3k |

So a plain request opens with ~30k chars (~8k tokens) before any history; a chat that once touched Docs pays ~43k chars (~12k tokens) on every later request, on any site.

History tiers at squeeze 0 (`visual.js:360`): the newest 12 tool results in full (a `read_page` is up to 24,000 chars ≈ 6k tokens each), the next 60 at ≤1,200 chars, older ones at 300. Images: 2 kept.

Wall time: the first plan measured model rounds at ~80% of a run, so speed comes from (a) fewer rounds, (b) lower time-to-first-token, (c) shorter prompts. Tool time (~20%) is mostly `settle()` and CDP round trips.

Per-tool schema size, largest first: `batch` 2,235 · `drag` 2,060 · `click` 1,710 · `scroll` 1,466 · `screenshot` 1,230 · `click_points` 970 · `paste` 934 · `type` 930.

---

## A. Faster

### A1. Settle noise filter — stop waiting 700 ms on pages that never go quiet
**Where:** `content.js:765` `trivial()`, `content.js:772` `settle()`.
Every action ends with `settle(80, 700)`: 80 ms of DOM quiet, capped at 700 ms. Only style/class flips on sub-4 px nodes are ignored. Dashboards with animated spinners, carousels, clocks, progress bars, streaming chat panes and `aria-live` tickers mutate constantly, so **every** click/type/drag on such pages runs to the cap: ~0.6 s lost per action, 30+ actions per task → 20 s+ on a Medium-style run.
**Change:** after the first ~250 ms, only "interesting" mutations reset the timer: `childList` additions that are visible and contain text or a control, `characterData` changes in visible blocks, attribute changes that alter `disabled`/`aria-*`/`value`. Everything else (style, class, tiny nodes, hidden containers) counts as noise.
**Effort:** medium (one function + a fixture test with a ticking spinner). **Risk:** low; the cap still bounds the wait. **Measure:** `tool_ms` per action on the Medium export before/after; `analyze-log.mjs` already sums it per task.
**Shipped 1.17.0, narrowed 1.18.1:** the version above also ignored text-less additions, and that was wrong: the gauntlet draws each flowchart connector a beat after the mouse-up, so the view after a batch of drags showed 4 of 7 connectors and the model redid all of them. Only `style`/`class` changes are filtered now; added nodes, text and other attributes keep resetting the timer. If the childList part is ever retried, it must keep text-less drawn elements (SVG paths, canvas, img) as signals.

### A2. Pipeline keystrokes in `cdpType`
**Where:** `tools.js:585` `cdpType()`, used for plain-field text ≤ 80 chars (`tools.js:2245`).
Each character is two awaited CDP round trips (`keyDown`, `keyUp`), each through `cdp()` with its dialog/halt checks: a 60-character string is ~120 sequential round trips ≈ 0.4–0.8 s. A five-field form spends 2–4 s just on keystrokes.
**Change:** CDP commands on one session are processed in order, so send the whole sequence without awaiting each reply (`Promise.all` of the sends, or chunked with an await every ~20 keys). Keep the first pair awaited so an attach/detach error surfaces before the rest go out; if a navigation starts mid-way, the remaining sends fail harmlessly.
**Effort:** low. **Risk:** low (the page sees the same events in the same order). **Measure:** `ms` on `type` steps with short text.

### A3. Run read-only tools in parallel
**Where:** `sidepanel.js:44` `PARALLEL`.
Only `tab_open`, `tabs_list`, `history_search`, `bookmarks`, `downloads`, `read_context` start together. A research round that emits `read_page` + `get_text` + `find` runs them one after another, and `read_page` carries `ready()` (60–120 ms settle, up to 2.5 s on a sparse page).
**Change:** add `read_page`, `get_text`, `find` to `PARALLEL` (none mutate the page; `executeScript` calls are independent). Keep `screenshot` sequential because `capturePrep` draws marks and toggles the overlay.
**Effort:** low (one line + a test that ordering of mutating calls is unchanged). **Risk:** low.

### A4. Step reasoning back down after leaving a visual section — on backends where that is cache-safe
**Where:** `visual.js` `escalateReasoning()`.
Effort only ever goes up within a run (`probes >= 3` or visual → `medium`, then stays). The comment says mid-run switches had <50% cache hits, so it was frozen. But on OpenAI-compatible backends `reasoning.effort` is a request parameter, not part of the prompt prefix — the drop should not invalidate the cache there; the earlier measurement may have been Anthropic/Gemini, or confounded with trimming.
**Change:** when the heading changes and the round has no surface (`hasSurface` false, like the `imgFloor` rule at `sidepanel.js:1330`), return to `baseEffort` on backends where `cachesPrompts()` is false. Measure first: log `reasoning` switches with the next round's `cached_tokens` share and compare.
**Effort:** low once measured. **Risk:** medium (a cache miss costs more than the thinking saves; the measurement decides).

### A5. `wait` polling cost on large pages
**Where:** `content.js:2439` `onPage()` — every poll walks all elements' `aria-label`/`title`/`placeholder`/`alt`. On a 5,000-element page that is ~20–40 ms per poll, 10× a second, for the whole wait. Cache the attribute set per mutation batch, or check `innerText` first and only walk when it misses. Low effort; only matters on big pages.

---

## B. Cheaper

### B1. Site packs should expire at the start of a run, not of a chat
**Where:** `sidepanel.js:79` `chatPacks`, `:1070` `chatPacks.add(...)` per round, restored per chat at `:135`.
Today a pack is added the moment its site is current and **never removed for the rest of the chat**. The reason in the comment is right for *within* a run (the tool list is part of the cached prefix; changing it mid-run breaks the cache). But across runs the calculus flips: a chat that opened one Google Doc and then spends 40 rounds on other sites pays ~3.5–4k extra tokens on every one of those requests.
**Change:** at run start, keep only packs whose site matches the current tab (or any tab open in the window); drop the rest. The per-round `packsForUrl(...)` add stays, so a run that returns to Docs gets the tools back at the cost of one cache miss — which it would have paid anyway the first time.
**Break-even:** one cache miss at run start (~12k tokens at full price) vs ~4k tokens × N requests at cached price; ahead after ~3–4 requests. Runs after a Docs visit are usually longer.
**Effort:** low (`chatPacks` rebuild in `run()`, one test). **Risk:** low; the model is told the tool is unavailable only if it calls it before the URL is current, which the per-round add prevents.

### B2. A third tier for history: "recent full" → 6k, then 1.2k
**Where:** `visual.js:360` `KEEP_FULL`/`KEEP_MID`, `:372` `trimCutoffs`, `sidepanel.js:742` `buildMessages`.
Twelve full results can be twelve `read_page`s = up to 288k chars (~72k tokens) carried on every request of a long run. Mostly cached, but cached tokens still cost 10–25% and still take time to prefill; on providers without caching it is the bill.
**Change:** newest 3 results uncapped, results 4–12 capped at 6,000 chars, then the existing 1,200 / 300 tiers. Block-aligned like the others so the cache still breaks at the same points. A page the model needs in full again is one `get_text query` away.
**Effort:** low (one array + cap branch + tests). **Risk:** medium — a task that compares two pages ten rounds apart could lose a detail; the final-answer rule ("every number from a tool result") still holds because the model re-reads. **Measure:** `prompt_tokens` per round on the Medium export, and accuracy on the same run.

**Why it was deferred (1.17.0):** the full tier is also where snapshot deltas find their base: `deltaFloor` only guarantees a base is uncut because every result from `fullFrom` onward is printed whole. A 6k tier inside that range would cut the base an existing delta points at ("[view #9: N lines unchanged since view #4 …]"). A clean version needs either `deltaFloor` raised to the uncapped window (so deltas go back further only within it) or a measured retune of `KEEP_FULL[0]` (12 → 8) instead of a new tier. Do it with the benchmark export in hand.

### B3. Shorten the screenshot legend
**Where:** `content.js:2588` — up to 6,000 chars of "Tagged elements:" with every labelled capture; with 2 images kept that is ~3k tokens per request.
The tags are already drawn on the image, and the refs with their full names are in the snapshot the model just read. **Change:** cap the legend at ~2,500 chars, or print only refs that are *not* in the newest full snapshot. **Effort:** low. **Risk:** low-medium (tiny-tag readability on dense pages); check the Count/Drop-pin rounds.

### B4. Deduplicate tool descriptions against the system prompt
`batch` (2,235 chars) repeats the system prompt's batch example and rules; `click` repeats the `click_points` pitch; `scroll` repeats the "scan a virtualized list" advice; `drag` repeats the batch exclusion. The prompt is the place for policy; the description only needs to say what the call does and which argument does what. Realistic saving: 2–3k chars (~700 tokens) per request, with no information lost. Needs the alphabetical-key test and the 17,100-char budget test kept green, and a Medium run to confirm tool choice doesn't drift. **Effort:** medium (wording is behaviour; bump minor, benchmark).

### B5. Expert effort: default to `medium`, not the model's default
**Where:** `consult.js` (`S.consult.effort`), `CONSULT_MAX_TOKENS = 8192`.
The consult prompt (rightly) sends every quiz/math/chart question to the expert. On a reasoning model at its default effort, a multiple-choice answer can spend thousands of reasoning tokens. "Read the question, pick the option" rarely needs `high`. **Change:** default the expert's effort to `medium`; keep `high` as a setting. **Measure:** consult `cost`/`tokens` and accuracy on the quiz rounds before/after. **Effort:** trivial; **risk:** accuracy — measure, don't assume.

### B6. `read_page` default budget: 24k → 12k on acting tasks
`snapshot()` keeps viewport-nearest lines when over budget, so a smaller default mostly drops far-off `·off` lines, which the model reaches by scrolling anyway. Reading tasks use `get_text`. Saves ~3k tokens per `read_page`. Try as an experiment with accuracy watched on "find the fact on a long page" tasks.

### B7. Retries: 5 → 4 per round
`RETRIES = 5` (`sidepanel.js:42`) means a hard-down provider costs 1+2+4+8+16 s and five billed prompts before the run gives up. Four is enough with the slow-start resend handling queueing separately. Minor.

---

## C. More capable, more accurate

### C1. A final check for every editing task, not only site packs
**Where:** `sidepanel.js` around the final-answer branch (`lastEdit > lastRead`, `FINAL_CHECKS`, `checker = activePacks().find(p => p.finalCheck …)`).
Today the automatic pre-answer read exists only for Docs/Canva. The code's own comment says quitting with requirements open "is the usual way long tasks fail"; the same is true of quitting with edits unverified — a half-filled form, a toggle that didn't take, a save that errored into a toast nobody read.
**Change:** when the model gives its final answer and `lastEdit > lastRead` on a non-pack page, once per run (same `FINAL_CHECKS` counter), run `read_page viewport_only` (3,000-char budget, delta against the latest view) and feed it back as the hidden "compare every requirement with this" message, exactly as the pack path does.
**Cost:** one extra round (~2–4 s, mostly cached) only on runs that edited something. **Effort:** low (the mechanism exists). **This is the highest-value accuracy item in the list.**

### C2. Confirm downloads inside the action that started them
**Where:** `tools.js` `afterAction()`; there is already `downloadsSince()` and a `downloads` tool.
A click that starts a download currently reports "Clicked …" and nothing about the file; the model has to spend a round on `downloads` to confirm, or asserts success blind. **Change:** listen to `chrome.downloads.onCreated` during an action (like `opened` for tabs) and append "Download started: name — size" to the result. **Effort:** low. Saves a round and grounds the claim.

### C3. File upload
There is no way to put a file into `<input type=file>`; "upload the PDF" tasks cannot be done. A page-side route exists without new permissions: the user picks the file once in the panel (`showOpenFilePicker`), the panel reads the bytes, and `run_js`/a dedicated `upload` tool builds a `File` in the page's main world, puts it on a `DataTransfer`, and dispatches `change`/`drop` on the input — which is what React/Vue/Dropzone upload components listen to. **Effort:** medium-high (new tool, schema, tests). Fills a real capability gap.

### C4. `get_text query` on unbroken paragraphs
**Where:** `content.js:2408` `grep()` works line by line and clips a line to 500 chars. Pages whose `innerText` has few line breaks (one paragraph per "line") can have the matching sentence clipped out of the window. **Change:** split lines over ~500 chars on sentence boundaries before scoring. **Effort:** low.

### C5. Stale refs: a positional fallback
**Where:** `content.js:28` `refind()` re-finds a re-rendered element by role + name and gives up when two match. Store the element's last rect in the refs map and, on ambiguity, take the candidate nearest the old position. Fewer "Ref eNN is stale" errors on React lists that re-render on every keystroke. **Effort:** low-medium.

### C6. Measure how often round 1 re-reads the page
The run opens with the rendered context; the prompt says not to re-read it. If the logs show `initial_view` followed by `read_page`/`screenshot` with no action between in more than ~10% of runs, the first-round nudge needs to be stronger (or the initial context made more obviously "current"). `analyze-log.mjs` can count it today.

---

## Suggested order

1. **B1** packs per run, **A3** parallel reads, **A2** pipelined keys, **C2** download note — small, low-risk, each saves rounds or seconds; one minor bump together, one Medium run.
2. **C1** generic final check — accuracy; bump minor; watch the edit-heavy benchmark rounds.
3. **A1** settle noise filter — the biggest tool-time item on animated pages; needs a fixture test.
4. **B2** history tier and **B3** legend cap — the biggest token items; measure `prompt_tokens` per round and accuracy together.
5. **B4/B5/B6** — wording and defaults; each its own bump and measurement.
6. **A4** effort step-down — only after the cache measurement.
7. **C3** file upload — a feature; its own plan.

Every item that runs needs a version bump and a changelog line under **Agent behaviour** with what was measured (see `AGENTS.md`).
