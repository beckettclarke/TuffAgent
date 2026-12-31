# Invariants: Context Trimming and Prompt Cache

Rules that must hold across `prompt.js`, `visual.js`, `sidepanel.js`, and `test/unit.mjs`.

1. **Byte-stable system prompt within a run.**
   - `systemPrompt()` never embeds time-varying values (only the calendar date string) or per-turn state; pinned rules, memory notes, and steering messages ride on user/tool messages so provider prompt caches hit across rounds.
   - The heaviest realistic prompt configuration must stay within `PROMPT_BUDGET` (`test/unit.mjs`).

2. **Cache-aligned history trimming (`trimCutoffs`).**
   - Tool results and screenshots are evicted in coarse block steps (`FULL_STEP`, `MID_STEP`, `IMG_STEP`) rather than rolling every round, keeping the cached prefix byte-identical between steps.
   - The brief cut-off (`briefFrom`) is counted from the full cut-off (`MID_GAP`, whole `MID_STEP`s), so the two only move in the same request: one history rewrite per step, not two.
   - A long run's oldest steps are left out whole (`dropFrom`, counted from the brief cut-off in whole `DROP_STEP`s, so it moves in the same request too), with one fixed line (`DROPPED`) where they stood. A reply goes with all its results and screenshots or not at all, since providers refuse a call without its result. What the user wrote or attached, replies with words of their own, `NEVER_DROP` calls, context files and `_keepCap` reads stay. Positions inside `buildHistory` are the stored messages' own; the dropped ones are filtered out last.
   - How many results one cut takes is settled once, at the start of a run, from the model's prices (`trimBlock`: 20, or `LONG_STEP` 40 where a cache read is at least 20 times cheaper than input and the context is 200,000 tokens or more). `trimCutoffs`, `buildHistory` and `deltaFloor` must all be given the same one, and an overflow (`squeeze`) overrides it.
   - `buildHistory` (in `visual.js`) is the one place the request's history is built; building the same messages again gives byte-identical output (a resend reuses the cache).

5. **Cache marks (`buildHistory` with `marks`, providers per `cacheMarks` in `backends.js`).**
   - Claude (direct, or `anthropic/` models through OpenRouter) reads its cache only at `cache_control` marks: at most 4 per request, each looking back at most 20 blocks (platform.claude.com/docs/en/build-with-claude/prompt-caching, read 2026-12-08). Marks go on the system prompt, the user's turn, the newest message, and on a request that rewrites history the last message it left unchanged (never an assistant message). No marks reach stored history.
   - Other families cache a matching prefix on their own and get no marks.
   - OpenRouter requests carry `session_id` (one per chat, `sessionKey`) so sticky routing keeps the chat on its cache host from the first reply rather than only after a cache hit (openrouter.ai/docs/features/prompt-caching, read 2026-12-08).
   - Images are never sent to a model whose catalog says it takes none (`admitImages` with `vision: false`): only the capture's text goes.
   - `SnapshotDeltas` never emits a delta whose full base sits before `deltaFloor(ordinal, squeeze, userFloor)`.

3. **Exact-only image deduplication (`admitImages`).**
   - Only byte-identical consecutive model images are omitted (with capture metadata retained). Merely similar canvases are never deduplicated.
   - An identical capture is left out only while the one it matches is still in the request and will be for a few replies (`imageInView`).
   - 1–2 screenshots are kept, and one the run has moved on from is dropped `IMG_STALE` replies later (`staleImages`, worked out from the messages alone, so it never moves back). Images the user attached stay for the run they came with.
   - Moving to a new non-visual `h1`/`h2` section advances `imgFloor` so stale screenshots stop paying vision-encoding latency on later DOM rounds.

4. **Reasoning effort stability.**
   - Auto reasoning escalates upward within a run (to `medium` for visual surfaces or probing that gets nowhere) and never steps back down mid-run, preserving prompt cache continuity.
   - A raise usually costs the whole cached prefix (18 of 20 in the logged runs), so only looks that got nowhere count toward it (`ProbeCount`), not while finished work is being checked (`closingStretch`), and work known to be visual from the task starts at medium.
   - Explicit user effort selections (`off`..`max`) are never overridden.
