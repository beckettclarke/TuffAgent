# TuffAgent: what's missing (after 1.25.3)

A third read, this time of the product around the engine: what a user of a sidebar browser agent would expect and not find, where the safety defaults are thin, and what the panel UI needs. The first two plans (`IMPROVEMENT-PLAN.md`, `IMPROVEMENT-PLAN-2.md`) cover speed, cost and accuracy of the engine and are mostly shipped.

Written 2026-12-10 from three passes over the 1.25.3 working tree:

- **Panel UI**: code plus fresh screenshots of the panel at 380px and 300px (empty, finished run, opened step, picker, history, all settings tabs, onboarding). No live mid-run state was captured.
- **Capabilities**: tools, loop, safety, model layer, platform.
- **Real runs**: all 25 exports in `~/Downloads/tuffagent-*.json`, weighted toward the Docs runs and the newest builds, and checked against `CHANGELOG.md` so fixed failures aren't listed again.

Nothing here is implemented. No live model runs were made.

**Reading the entries.** ✓ means the claim was re-checked by hand against the code or a screenshot. Entries without it come from the audit passes; confirm the line before starting. Line numbers are from the 1.25.3 tree and will drift. Size is S (hours), M (a day or two), L (a week or more).

---

## A. Bugs

### A1. Site-note suggestions never appear ✓
**Where:** `sidepanel.js:2843` `turn.el.appendChild(card)`; a `Turn` only has `.root` (`sidepanel.js:534`). The caller swallows the error: `proposeMemoryNotes(...).catch(() => {})` at `sidepanel.js:1719`.
With **Suggest site notes after runs** on, the extra model call is made and paid for, and the card is never shown.
**Change:** `turn.root.appendChild(card)`. Don't swallow the error silently; log it. **Size:** S.

### A2. The approval card puts focus on Approve ✓
**Where:** `sidepanel.js:1792` `card.querySelector('.ap-ok').focus()`.
If the user is typing a steer message when the card appears, their next Space or Enter approves an irreversible action.
**Change:** leave focus where it is when it is in `#input`; announce the card instead (see G3). If focus must move, move it to Deny. **Size:** S.

### A3. Esc, New chat and opening a history chat stop the run without asking ✓
**Where:** `sidepanel.js:1984–1990` (Esc calls `stop()` whenever no sheet or lightbox is open, including while the composer has text); `newChat` at `:1995` and `openChat` at `:2535` both `await halt()`; ⌘⇧O is bound to `newChat`.
**Change:** Esc clears a non-empty composer first and stops only when it is empty. New chat and history ask "Stop the current run?" while one is running. **Size:** S.

### A4. A failed model-list fetch shows nothing ✓
**Where:** `sidepanel.js:2456` `catch {}` in `loadModels`; with no cache the picker prints "Loading models…" (`:2310`) and stays there.
**Change:** keep the error, show it in the picker with a Retry button. **Size:** S.

### A5. "Delete all" also deletes prompt history ✓
**Where:** `sidepanel.js:3242` removes `chats`, every `chat:*` and `prompts`. The button and its confirmation only mention chats.
**Change:** say so, or keep `prompts`. **Size:** S.

### A6. `field.js` is a no-op that is still called ✓
**Where:** `field.js` (three empty methods); 23 `field.at` / `field.ripple` / `field.rebuild` calls remain in `sidepanel.js`, one on every keystroke.
**Change:** remove the calls and the import, or drop the measuring work around them. **Size:** S.

### A7. Docs that no longer match the code ✓
- `README.md` ("Stalls are noticed…") and the header comment of `stall.js` still describe an amber **Stuck?** row with Stop and Steer; the loop comment at `sidepanel.js:1110` says "never a stop or popup banner".
- README says the advisory fires "at most twice a run, 3 minutes apart"; `stall.js` has `maxAdvice: 4, adviceGapMs: 90_000`.
- `docs/STATUS.md` says version `1.23.0`; the manifest is `1.25.3`.
- The README version badge says `1.6.0`.

### A8. Reopened chats lose their error and their screenshots
**Where:** `saveThread` stores `[screenshot]` in place of every image (`sidepanel.js:143` ✓); error cards are not saved, so a failed chat reopens with no error shown.
**Change:** save the error card's text with the chat; keep a small thumbnail per step if storage allows. **Size:** S–M.

### A9. Two panels at once (untested)
Two windows can each open a panel. Both write the same `chats` and `currentChat` storage keys and both may try to attach the debugger. Needs a test before anything else.

---

## B. Safety

### B1. `upload` takes any disk path the model writes ✓
**Where:** `tools.js:3443`. `a.path` goes straight to `DOM.setFileInputFiles` with no approval and no restriction.
A page that injects instructions could get a private file (an SSH key, a tax PDF) attached to its own form. This is the highest-risk item in this document.
**Change:** allow `upload` only for a prior download (`download_id`), an `output_file`, synthetic `content`, or a file the user picks in the panel for this chat. Any other path needs an Approve card naming the file and the site. **Size:** S.

### B2. "Ask before irreversible actions" is off by default and narrow ✓
**Where:** `confirm: false` (`sidepanel.js:38`); `approveRisk` is called only from `click` (`tools.js:2986`) and the last item of a `menu` path (`tools.js:3880`), and matches by label against `COMMITS` (`content.js:3391`).
**Not covered:** `key Enter` after `type` (the usual way a form is submitted), `run_js` (`form.submit()`, `fetch`), `dialog accept`, `download`, `upload`, `navigate` to a checkout URL, coordinate clicks on unlabelled canvas, and labels such as Confirm, Continue, Save, Approve, Merge, Archive, Accept.
**Change:** widen the gate to those paths, and make the default "on for pay, send and delete" rather than off. Keep "off" as a choice. **Size:** M.

### B3. Page text is not marked as untrusted
**Where:** one prompt line says the user's directions beat anything a site says. Tool results go to the model unlabelled. Only `consult` wraps page text in `<page_text>` and says not to follow it (`consult.js:114` ✓). The injection regex (`memory.js:73` ✓) is used only when saving memory notes.
**Change:** wrap page-derived tool results in a labelled untrusted block; run `looksInjected` over them and add a one-line warning when it fires; ask before text read on one site is typed into or sent to another. Watch the system-prompt budget test. **Size:** M.

### B4. Background reads carry the user's cookies ✓
**Where:** `get_text urls` fetches with `credentials: 'include'` (`reader.js:406`) and opens no tab. It is allowed in Confined mode on purpose (`tools.js:2790`: the agent may read the web, just not other tabs).
The step row does show the host, so it isn't invisible. The risk is an injected instruction that reads a signed-in page, or carries data out in a URL, with no tab for the user to notice.
**Change:** covered mostly by B3. Also consider `credentials: 'omit'` for hosts the run has not opened in a tab. **Size:** S.

### B5. No "never act on these sites" list
**Where:** no blocklist or allowlist anywhere (grep `blocklist|allowlist|denylist` ✓ empty).
**Change:** a per-host setting, Blocked or Read-only, with banking and email suggested on first run. Enforce in `resolveTab` and `navigate`. **Size:** S.

### B6. Card, one-time-code and password fields
**Where:** password values are masked in snapshots (`content.js:842` ✓) and typing reads back only a length (`content.js:3625` ✓). Nothing stops typing into `cc-*` or `one-time-code` fields (grep ✓ empty), and `run_js` can read any of them.
**Change:** typing into those fields goes through the approval gate. **Size:** S.

### B7. No spending or time cap ✓
**Where:** the only limits are the step count (100, or none) and `capPrice`, a per-token price cap. Grep `maxCost|spendCap` ✓ empty.
**Evidence:** the 1.25.0 Docs run cost $0.455 and crossed $0.10 at round 131; a $0.15 cap would have stopped it at round 132. The 1.23.1 run spent $0.226 in 3 minutes.
**Change:** a per-run dollar cap and wall-clock cap, plus a per-day total from `recordStats`. Reaching one pauses the run with Continue / Stop. **Size:** S.

### B8. Incognito
No `incognito` key in the manifest and no handling in code ✓. Chats about private-window tabs would likely be stored in the normal profile (not tested).

### B9. No summary of what the agent changed
The per-chat log has every call, but there is no plain "what I changed" list at the end of a run and no undo.
**Change:** build the list from the log's mutating calls and print it under the final answer. **Size:** M.

---

## C. Runs: attention, survival, knowing when to stop

### C1. Nothing gets the user's attention ✓
**Where:** no `setBadgeText`, `chrome.notifications` or `Notification` anywhere (grep ✓ empty). Approval and `request_help` wait with no time limit.
A run in another window finishes, fails or waits on the user, and nothing says so.
**Change:** `chrome.action.setBadgeText` ("!" waiting, "✓" done, "×" failed) needs no new permission. A desktop notification is optional and needs `notifications`. **Size:** S.

### C2. Save every round, and offer Resume ✓
**Where:** `saveThread()` runs at run start (`sidepanel.js:1062`), on a steer (`:1242`) and at the end (`:1714`), not per round. Closing the panel calls `stop()` (`:1754`), and the final save may not finish while the page is torn down. A reopened chat shows "Interrupted" steps (`:161`) and no Resume button.
**Change:** save after each round (it is one `storage.local.set`; check its cost with `scripts/bench-panel.mjs`). On open, an interrupted run gets a **Resume** button that sends a hidden "continue from the checklist" message. **Size:** S–M.

### C3. Pause when offline; report progress on a fatal error
**Evidence (1.25.0 Docs run):** 16 "Load failed" retries, five idle gaps of 6–19 minutes, and at round 165 five retries fired within 15 s and the run ended in an error with no answer. About 86 of the 105 minutes of wall clock were idle. The 1.25.2 changelog names the cause (machine suspended or offline) and changes nothing.
**Change:** on `navigator.onLine === false` or a failed transport, show "Offline, waiting" and wait for `online` without spending retries. When a run does end on an error, print what the checklist says is done and what is left. **Size:** M.

### C4. Stop checking once the work is done
**Evidence:** in the 1.25.0 Docs run all 32 items appear done by about 10 minutes and $0.079 (inferred from the model's own reasoning). It then spent 52 more rounds and $0.376, 83% of the cost, on checks: a mismatched alt text, scrolling to the top, a PDF export. In 1.24.0, 39 of 74 rounds came after the writing was finished.
The changelog's final-check work only adds checks; nothing bounds them.
**Change:** a budget for the verification phase (rounds since the last successful edit with every checklist item closed), after which the run is told to answer with what it has and list anything unverified. Needs a version bump and a measured Docs run. **Size:** M.

### C5. Keep the checklist current
**Evidence:** in Docs 1.25.0 and 1.23.1 the checklist was set once (23 and 32 items) and never ticked; in 1.24.0 it was never called. The Plan bar showed 0/N all run, and there was nothing to report when the run died.
**Change:** tick items from tool results where an item names a thing a tool just confirmed, or nudge once when N edits have landed with no checklist change. **Size:** M.

### C6. An "explain this run" report
**Evidence:** every follow-up message in the exports asks for something the log already holds: "explain to me technically what went wrong, why did it take SO LONG", "at any points during the run were screenshots taken", "did u solve these urself".
**Change:** a `/explain` command that builds a short report from the log: where the time went, failed calls, screenshots taken, expert calls. No model needed. **Size:** S–M.

### C7. Needs a ruling: background runs, schedules, watches
"Every morning check X" and "tell me when the price drops" need `alarms`, and a loop that survives the panel closing, which means moving it to an offscreen document. That is inside the extension, so it doesn't break "no companion app" in `HANDOFF.md`, but it works against the loop-in-the-panel design and its latency. **Size:** L. Not proposed until decided.

---

## D. Inputs, reuse, outputs

| # | Missing | Detail | Size |
|---|---|---|---|
| D1 | Images in the composer ✓ | No paste handler (grep ✓ empty); the paperclip takes `.md` / `.txt` only (`context.js:18`); a dropped image gets a validation toast. Send pasted or dropped images as a vision message. | M |
| D2 | Right-click hand-off ✓ | No `contextMenus`. "Ask TuffAgent about this selection / link / image" opens the panel with it. A menu click is a user gesture, so `sidePanel.open()` is allowed. | S |
| D3 | Saved prompts ✓ | The palette is 10 fixed built-ins (`slash.js:5`). Named prompts with `{param}` slots that appear under `/`, with JSON import and export. Cheaper than record-and-replay and covers most reuse. | M |
| D4 | Edit and resend, run again | Copy is the only message action; Retry exists only on an error card (`sidepanel.js:825`). | M |
| D5 | Hand the agent a local file | Ties to B1: a file picked in the panel becomes something `upload` may use. | S |
| D6 | Draft kept per chat | Typed text is lost when the panel closes. Prompt history (50 entries) exists. | S |
| D7 | Current selection passed to the run | The page's text selection isn't included in the run's opening context. | S |
| D8 | Chat export as Markdown | Export is JSON only (`sidepanel.js:2553`). | S |
| D9 | History | Search covers title and model only (`sidepanel.js:2499` ✓); no rename or star; rows show no cost or time; deleting one has no undo. | M |
| D10 | Settings and memory backup | No export, import or reset to defaults; no `storage.sync` (grep ✓ empty). | M |
| D11 | Data into a spreadsheet | `output_file` writes text formats (csv, json, md, html…), up to 20 files; no xlsx, and no direct route into Sheets (see F2). | M |
| D12 | Recall of past chats | The agent can't search earlier chats; no form-fill profile (name, address); a path that worked on a site isn't reused. | M |
| D13 | Smaller | Voice input, mentioning a tab with `@`, picking an element on the page. | S each |

---

## E. Model layer

- **E1. Fallback model.** On "tools not supported", repeated 5xx or a model that can't take the request, the run fails; there is no configured backup. **M**
- **E2. Text-only models run without saying so.** Vision models carry a badge in the picker (`sidepanel.js:2266` ✓); a text-only one just lacks it, and choosing it silently drops screenshots (`sidepanel.js:1081` ✓). Warn at the moment of choosing. **S**
- **E3. Custom endpoints.** The OpenAI-compatible URL works for Ollama and LM Studio, but there is no "Test connection", no check that the model supports tools, and no note about `OLLAMA_ORIGINS`. **S**
- **E4. Search engine.** The prompt builds Google, Wikipedia and GitHub search URLs (`prompt.js:32` ✓); there is no setting for another engine. **S**
- **E5. MCP.** No client. A remote MCP server over HTTP is possible from the panel with no companion app; OAuth servers would need `identity`. **M–L**
- **E6. Compaction: low value.** History is trimmed in blocks, never summarised. The logs say it wouldn't help much: prompts grow from 17k to 72k tokens over a long run and 89–94% is read from cache. C4 saves far more.

---

## F. Reading and site packs

### F1. Google Docs pack gaps seen in the newest runs
None of these is in the changelog.

| Gap | Evidence | Rounds lost |
|---|---|---|
| Scrolling lands on the comment list, not the document | all 9 scrolls in 1.24.0 and 7 of 8 in 1.25.0 hit a comment `div`; the model noticed and kept trying | ~20 |
| No "go to top / page N" | same runs | (same) |
| No page-level read for checking (which page a heading is on, contents page numbers) | 1.25.0 used 32 screenshots, 6 `run_js` export fetches and 2 PDF `tab_open`s. Docs' PDF export through `pdftext.js` would answer it in one call | ~30 |
| No `alt` on images | 1.25.0, rounds 113–130 | 18 |
| Bookmarks: "Insert bookmark" reported `Ran`, the export had none | rounds 61–90, 270 s | 29 |
| `gdocs_table`: "Bold did not turn off" | 1.25.0 | 17 |
| `gdocs_comment` "did not post (still open in draft)" | 1.25.0 | — |
| `gdocs_command` returns "Ran option…" with no effect check | bookmark above; "Name current version" in 1.24.0 | — |
| `gdocs_select`: "use occurrence instead of in", then the model asks for occurrence 3 of 2 | 1.23.1 and 1.25.0 | 1–2 each |

### F2. More packs
Only Docs and Canva exist (`sites/index.js`), Chrome only. **Sheets** first, because "put this data in a spreadsheet" is the most common thing the agent can't do well; then Gmail, Slides, GitHub, Notion. **L each.**

### F3. Smaller reading gaps
- YouTube captions or transcripts: nothing. **S–M**
- Scanned PDFs: no OCR; the reader says to take a screenshot (`pdftext.js:14` ✓). Works, slowly. **M**

### F4. Stale-view refusals that protected nothing
Five `STALE_VIEW` click refusals in 1.24.0 and 1.25.0; in three the model resent the same coordinates on the fresh view and the click worked. Proceed when the target area's pixels haven't changed. Saves a round each. **S–M**

### F5. Fail fast on blocked browser APIs
A `clipboard` system read took 26.7 s to fail with NotAllowedError; four "page did not respond in 15s". 1.25.2 limits `run_js` to 30 s only. **S**

---

## G. Panel UI

### G1. Bundle the icons ✓
**Where:** `sidepanel.html:7` loads `beckettclarke.ca/css/fontawesome.css`, which is one line: `@import url("https://cdn.jsdelivr.net/gh/tkbviet/font-awesome-v7.3.1-pro/css/all.css")`.
The panel's icons depend on a third-party GitHub repo staying up. With jsDelivr blocked, the header showed no New / History / Settings glyphs and the send and mode buttons were empty circles; there is no fallback. Every panel open also makes two outside requests. `STORE.md:116` already notes that Pro can't be put in a public package.
**Change:** a free set (Lucide, Phosphor or Font Awesome Free) as inline SVG symbols, like the existing `#i-mark`. `icons.js` is the one place names are mapped. **Size:** M.

### G2. "Waiting for you" should be a card
**Where:** `sidepanel.js:1614` ✓ prints `request_help` as a plain `.notice` line, styled like "Stopped."
**Change:** a card that says what is needed, with a reply box or a "Done, continue" button; pair with C1. **Size:** S.

### G3. Accessibility
- **No live announcements ✓.** The only status region is `#queued` (`sidepanel.html:84`). Streaming text, steps, "finished", errors and the approval card are silent to a screen reader. Add one polite live region and `role="alert"` on the error card. **S**
- **Sheets say `aria-modal` but don't trap focus.** Tab escapes behind the sheet, and closing always focuses `#input` (`sidepanel.js:2219`) rather than the button that opened it. Trap focus, set the background `inert`, return focus. **S**
- **Light-mode grey fails contrast.** `--fg-3` `#767a86` is about 4.1:1 on the page and 3.8:1 on surfaces, used 78 times, often at 9–10.5px. Darken to about `#5f636e`. **S**
- **Fixed pixel sizes, no RTL.** Everything is `px`; no `dir="auto"` on bubbles or answers. **S–M**
- Reduced motion is handled (`sidepanel.css:1890`).

### G4. Markdown answers
- **Nested lists render flat ✓** (seen in the screenshot: a nested item sits at the same indent as its parent).
- Code blocks have no copy button and no language label.
- No images, no math.

**Size:** S–M.

### G5. Long runs
- No collapse: a 200-step run is 200 rows. Fold earlier groups into "▸ 37 steps".
- Step screenshots don't open in the lightbox; only output cards do.
- No virtualisation: reopening a long chat builds every node (`replay`, `sidepanel.js:858`).

**Size:** M.

### G6. Narrow widths ✓
- At 380px the settings tab strip cuts off Expert and hides Data and Shortcuts, with no fade or arrow.
- At 300px the run meta line wraps inside items ("4 / steps", "48.2k / tok"); `.meta` spans need `white-space: nowrap`.
- The thread is capped at 760px (`sidepanel.css:513`), which is right.

**Size:** S.

### G7. First run and empty state
- A new user sees a lifetime grid of zeroes ✓. Hide it until the first run.
- "Summarize this page" on a `chrome://` or new-tab page fails only after the run starts. Grey out page suggestions there.
- Suggestions are static; offer ones that fit the current site.
- Onboarding doesn't mention Chrome's "debugging this browser" bar, though Trusted input is on by default, and doesn't say why history, bookmarks and debugger access are asked for.
- No what's-new after an update (`onInstalled` only enables the panel, `background.js:5` ✓).

**Size:** S each.

### G8. Model picker
- Prices show as `$0.20 · $0.80` with no "input / output per 1M" label.
- Pinned models are a hard-coded list (`sidepanel.js:67` ✓); users can't star their own.
- No sort other than the default.

**Size:** S.

### G9. Error card title is 9.5px ✓
`sidepanel.css:1009`: "Key rejected" or "Out of credits" is smaller than the text under it. Make it 12–12.5px. **Size:** S.

### G10. Settings
- No search, and no on/off for `run_js`.
- The "No step limit" warning is one gentle line; with no spending cap (B7) it deserves more.

**Size:** S.

---

## H. Platform and project

- **H1. No CI.** `.github/workflows/pages.yml` only deploys `site/` ✓. Add an Action running `node test/unit.mjs` and `scripts/run-browser-checks.mjs`. **S**
- **H2. No i18n.** No `_locales` ✓. **M**
- **H3. Firefox.** No trusted input, no site packs, no upload from a path (documented). Firefox for Android has no sidebar, so the toolbar button would do nothing there (not tested).
- **H4. No error reporting.** Fine for privacy; a "Copy diagnostics" button on the error card would help bug reports. **S**
- **H5. Disabled tools still shipped.** `surface_inspect`, `drag_paths`, `reorder` are off (`tools.js:2499` ✓) but their schemas and branches in `drag` remain. Decide: a setting, or remove.
- **H6. Keys are stored in plain text** in `chrome.storage.local`. Normal for a bring-your-own-key extension; exports strip them (`sidepanel.js:2694` ✓).

---

## Evidence from the run exports

All runs used DeepSeek V4.1 Flash through OpenRouter. "Build" is the version on the `run` entry.

| Export | Build | Wall | Rounds | Tool calls | Failed | Cost | Cache read | Ended |
|---|---|---|---|---|---|---|---|---|
| Docs 12-10 16:30 | 1.25.0 | 105.4 min (19.1 active) | 165 | 180 | 21 | $0.455 | 89% | error, no answer |
| Docs 12-10 14:16 | 1.24.0 | 6.4 min | 74 | 86 | 9 | $0.041 | 91% | finished, "All 32" |
| Docs 12-10 13:49 | 1.23.1 | 3.1 min | 66 | 72 | 24 | $0.226 | 50% | user stopped |
| Medium 12-09 | 1.23.0 | 3.1 min | 34 | 33 | 0 | $0.022 | 87% | 115/115 |
| Hard 12-07 | 1.19.1 | 19.1 min | 46 | 89 | 1 | $0.089 | 85% | user stopped, no answer |
| Medium 12-06 | 1.17.0 | 2.0 min | 42 | 40 | 0 | $0.017 | — | 115/115 |
| Medium 12-05 18:22 | 1.11.0 | 1.3 min | 44 | 44 | 2 | $0.017 | — | 115/115 |
| Medium 12-05 18:20 | 1.11.0 | 4.0 min | 89 | 88 | 7 | $0.046 | — | 107/115 |
| Docs 11-30 16:30 | 1.8.1 | 7.9 min | 103 | 145 | 5 | $0.072 | 94% | finished |
| Exam 11-23 | 1.7.0 | 1.3 min | 36 | 35 | 0 | $0.015 | 96% | finished |
| Claude-chat quiz 11-10 | 1.6.0 | 11.2 min | 223 | 229 | 6 | $0.147 | 94% | finished |

**Failed calls in 1.24.0 and 1.25.0 (30 of 266).** Already fixed in 1.25.0–1.25.2: page setup, table background menu name, equation toolbar, find bar behind a dialog, comment card not found, disabled "Saving" button, `tab_open` on a PDF download, the 155 s `run_js` hang, text lost after a whole-sentence rewrite. Still open: see F1, F4, F5. Environment: 16 retries, 1 error and 4 frozen-page timeouts, all in 1.25.0.

**Wasted rounds** (`scripts/analyze-rounds.mjs`): Docs 1.23.1 47%, 1.24.0 32%, 1.25.0 42%; Hard 1.19.1 33%; Medium 1.23.0 18%.

**Where the time went:**

| Run | Waiting for first token | Model writing | Tools |
|---|---|---|---|
| Docs 1.24.0 | 26% | 49% | 27% |
| Medium 1.23.0 | 14% | 70% | 16% |
| Docs 1.25.0 (active time) | 20% | 13% | 51% |

Reasoning is 69–77% of the model's output. Tool definitions plus the system prompt are 39% of the prompt.

**People.** No export has a mid-run steer message. The user stopped three runs and reran the Docs task after each build. All four follow-up messages ask for an explanation of the run (C6).

**Limits of this evidence.** One model, one user, four task types. The Hard benchmark hasn't been run since 1.22.0. "Done by 10 minutes" in C4 is inferred from the model's reasoning, not measured.

---

## Working well: leave alone

- Steering while it runs: queued messages you can edit or remove, Send now, Enter on an empty box.
- Error cards with plain-language help and the right action for 401, 402, 404 and 429.
- The slash palette's keyboard handling and ARIA.
- Lazily built step bodies; the Compact / Verbose and Technical-details settings.
- Output-file cards: preview, copy, download, image lightbox.
- Testing a key before saving it.
- Medium benchmark: 115/115 with 0 failed calls in 2–3 minutes for about $0.02.
- One `gdocs_write` for a whole document body; batched `gdocs_format`; comments with reply and resolve; sharing; Suggesting-mode edits.
- The cache router (94% cache on DeepInfra in 1.24.0) and the loop guard (no repeated identical failing calls since 1.24.0).

---

## Suggested order

1. **A1, A2, A3, A4, B1.** Three real bugs and the one open door. A day. Patch bump (B1 changes tool behaviour: minor).
2. **C1 badge, C2 save per round + Resume, B7 caps, C3 offline pause.** Runs stop dying silently and stop costing more than expected.
3. **C4 verification budget, C5 checklist.** The biggest cost and time item in the logs; needs a measured Docs run.
4. **B2 wider approval gate, B3 untrusted labels, B5 site list, B6 sensitive fields.** Before the store listings go live.
5. **G1 bundled icons, G2 waiting card, G3 accessibility, G6 narrow widths, G4 markdown.**
6. **D1 images, D2 right-click, D3 saved prompts, D4 edit and resend.**
7. **F1 Docs gaps**, then **F2 Sheets pack**.
8. **H1 CI**, D8–D10 export and backup, E1–E3 model fallback and warnings.

C7 (background runs, schedules) waits on a decision.

Every item that runs needs a version bump and a changelog line (see `AGENTS.md`).
