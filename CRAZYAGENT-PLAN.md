# Porting ideas from crazyAgent

Plan for bringing the best of [crazyAgent](https://github.com/conan-8/crazyAgent)'s recent work (v2.3.0 → v2.7.0, Nov 16–30, 2026) into TuffAgent.

## How the two projects compare

The two have grown apart. crazyAgent is now a Node "companion" service plus an extension that carries out the browser actions, plus an Android app. TuffAgent runs everything inside the side panel. So a lot of their work doesn't apply.

TuffAgent already matches them on several things they shipped recently:

- **Readable activity rows.** Steps already read like `Clicked "Save"`.
- **Action results.** Each action already reports only what changed on the page.
- **Loop warnings.** Repeated calls and grinding already get a note to the model.
- **Prompt caching.** Old tool output is trimmed in cache-friendly batches.
- **Checks.** Checklist nudges and the site-pack final check exist.
- **Auto reasoning.** It exists, though it's simpler than theirs.

**Out of scope:** the companion service, Android/remote access, the auto-updater (the stores handle updates), the extra model call used to judge stalls, the native OS-clipboard helpers (these would need a native messaging host), and the speech-reactive visuals.

**Before starting:** commit or branch the current uncommitted work, so each phase below can be measured and reverted on its own.

---

## Phase 0: Measure first

Their biggest win (prompt tokens down about 50%) came from measuring before changing anything. Reference: crazyAgent `docs/CONTEXT-LOAD-PLAN.md`, `scripts/analyze-context-load.mjs`.

1. **Context analyzer.** Add `scripts/analyze-log.mjs`.
   - It reads TuffAgent's exported chat JSON and breaks prompt tokens down by source: snapshot lines, screenshots, reasoning, tool definitions.
   - It also reports how many snapshot lines repeat between views. Phase 5 depends on this number.
2. **Prompt size test.** Add a test in `test/unit.mjs` that fails if `systemPrompt()` grows past a set size. They enforce 17,100 characters.

## Phase 1: Safety and correctness (small changes, high value)

3. **Stop auto-accepting confirm dialogs.**
   - Today `tools.js` (around line 216, `Page.javascriptDialogOpening`) accepts every dialog, including "Delete this item?" confirms.
   - Their version still auto-accepts `alert`, but `confirm`, `prompt` and `beforeunload` are left open and reported back.
   - Add a small `dialog` tool to accept or dismiss them (with `promptText` for prompts).
   - Race the trusted click against the dialog, because the mouse event hangs while a dialog is open.
   - Update the system prompt line in `sidepanel.js` that says confirms are accepted automatically.
   - Reference: crazyAgent `docs/invariants/targeting-and-views.md` (Trusted click/hover, `DialogManager.racePending`).
4. **Rich-editor typing.**
   - `content.js` (`prepField`, around line 1709) clears rich editors with `range.selectNodeContents`, and the non-trusted path uses `execCommand`.
   - Both skip the `beforeinput` events that Slate, Lexical, ProseMirror, Draft and Quill rely on, so editors like Discord's, Slack's and X's get out of sync.
   - Their fix, step by step:
     - Check that the editor really has focus.
     - Clear it with trusted Ctrl/Cmd+A then Backspace.
     - Insert text with `Input.insertText`.
     - Use Shift+Enter for newlines in chat composers, so a multi-line message isn't sent early.
   - Keep Enter for document editors; a heuristic will need to tell the two apart.
   - Keep the `execCommand` path only for Firefox.
   - Read the result back with zero-width characters and placeholders stripped.
   - Reference: crazyAgent `dispatchTrustedContentEditableInput` in `extension/sidepanel/browser.js`.
5. **Stale debugger attachment.** At `tools.js` around line 239:
   - If TuffAgent's own debugger is still attached from earlier, detach and retry once.
   - If another tool's debugger is attached, fail with a clear error.
6. **Checklist nudge fix.**
   - The checklist is rebuilt from chat history (`restoreChecklist` in `tools.js`), so an unrelated follow-up question after a stopped run still gets "N open items" nudges.
   - Nudge only when the new message is a continuation: "continue", "keep going", or a short instruction with no question.

## Phase 2: Memory and per-chat rules (new features users will notice)

7. **`/pin`, `/unpin` and `/rules`.** Reference: crazyAgent `companion/session-rules.mjs`.
   - These are chat-scoped rules such as "don't submit" or "only use the work account".
   - Cap them at 8 rules of 240 characters each.
   - Sanitize them: strip control characters and anything that looks like a prompt XML tag.
   - Add them to each user message, not the system prompt, so the prompt cache stays valid.
   - Show them as pills above the composer.
   - A new chat clears them.
   - This also adds slash-command parsing in `submit()`.
8. **Memory ("Diary").** Reference: crazyAgent `packages/dsh-browser-extension/lib/diary.js`.
   - A Settings section with global entries and per-site entries.
   - Site entries are matched against the tab URL from `chrome.tabs`, never against page text.
   - Entries are added at the start of a run, and once more if the agent moves to a new matching site during the run.
   - Entries that look like secrets or prompt injection are rejected. Port `SECRET_PATTERNS` and `PROMPT_INJECTION_PATTERN` directly.
   - Limits: 500 characters per entry, and about 3,000 characters injected per run (about 1,500 for site entries).
   - The existing Custom instructions setting stays as the global entry.
   - Their "suggest a memory after the run" feature costs an extra model call per run. Ship it later and off by default.

## Phase 3: Steering and smarter Auto reasoning

9. **Steer while running.**
   - Right now `submit()` returns early while a run is active, so the only way to redirect the agent is to stop it.
   - Let the user type mid-run: queue the message and deliver it as a user message at the next round.
   - Enter on an empty composer sends the queued message.
10. **Better Auto classification.** Reference: crazyAgent `packages/dsh-browser-extension/lib/reasoning.js` and its tests.
    - Port their prompt classifier (`classifyPrompt`: trivial / navigate / act / rapid / inspect / synthesize) into `visual.js`, replacing `reasoningEffort`.
    - Today, a single word like "read" or "write" pushes a short command to Medium.
    - Their mapping:
      - `minimal` for trivial, navigate, act and rapid.
      - `low` for inspect.
      - `medium` for synthesize.
    - Keep TuffAgent's existing step-up at heading changes and repeated probes.
    - Add their floor (`applyInterruptedEffortFloor`): after a run that was stopped or ended unfinished at Medium or above, the next run doesn't drop to Minimal. Store the last run's effort and outcome in the chat's metadata.
    - Copy their test cases.
11. **Per-model reasoning options.**
    - Read each model's supported reasoning levels from OpenRouter's model list, including `minimal`, `xhigh` and `max`.
    - Disable Off for models that can't turn reasoning off.
    - Today `llm.js` only records a yes/no `reasoning` flag.

## Phase 4: Stall detection without an extra model

12. **Generalize the repeat and grind counters into stall signals.** Reference: crazyAgent `companion/watch-ledger.mjs`, `lib/watch-steer.js`.
    - The signals:
      - `TOOL_HANG`: a tool that hasn't returned after 60 seconds or more.
      - `NO_EFFECT`: 4 of the last 8 actions changed nothing.
      - `REPEAT_LOOP`: only 2 or fewer distinct calls among the last 10.
      - `SUBGOAL_DWELL`: more than 2.5 minutes on the same page and heading with failures.
    - When a signal fires, add one clearly framed `<watcher_advisory>` note to the next tool result. Limit it to 2 per run, at least 3 minutes apart.
    - Show an amber "Stuck?" row in the panel with Stop and Steer buttons.
    - Their rule carries over: the note is advice only, never a check on whether anything succeeded, and it never stops the run by itself.

## Phase 5: Context weight (only if Phase 0 shows it's worth it)

13. **Snapshot deltas.** Reference: crazyAgent `packages/dsh-browser-extension/lib/view-delta.js`.
    - TuffAgent already reports diffs for most actions, so the gain will be smaller than their 83–86% drop in repeated labels.
    - Full snapshots still repeat in three places:
      - `read_page`.
      - The "Page context after major update" section.
      - The views returned by coordinate actions.
    - For those, print only added or changed lines plus "N lines unchanged since view #k" for the same tab and URL.
    - Print a full snapshot:
      - every 20 views,
      - on navigation,
      - after the history is trimmed to recover from overflow (`squeeze`),
      - when more than 65% of lines changed.
    - **Trap specific to TuffAgent:** old tool results get trimmed to 300 characters (`buildMessages`). A full snapshot must be printed again whenever the previous full one falls behind that cutoff, otherwise the deltas point at text the model can no longer see.
    - Also shorten the view header to one line when the tab, URL and viewport haven't changed.

## Phase 6: Smaller additions

14. **Coordinate aids.** Reference: crazyAgent `extension/sidepanel/coord-overlay.js`.
    - After a coordinate click, mark the last click point on the next screenshot.
    - Add a coordinate grid when the page has few refs or a dominant canvas.
    - Draw these only on the image the model sees, never on what's shown to the user.
15. **Lifetime usage in Settings.** Reference: crazyAgent `companion/lifetime-usage.mjs`.
    - A stored running total of tokens (input, cached, output, reasoning), cost, number of runs and a start date.
    - Kept even when chat history is deleted.
    - Expert-consult usage is shown separately.
16. **Optional "ask before irreversible actions" setting.** Reference: crazyAgent `lib/confirm.js`.
    - Show an Approve/Deny card.
    - Because TuffAgent's loop runs in the panel, the run can wait on the card instead of ending the turn, which is simpler than their version.
    - Back it with a check that refuses clicks on submit/send/pay/delete controls that weren't approved.
    - At the moment this protection is just one line in the system prompt.
17. **Google Docs tables.**
    - Add a `gdocs_table` tool for editing existing tables, addressed by the table index that `gdocs_read` returns.
    - Mutations never default to the first table.
    - When a Docs tool fails, its error should say whether nothing was changed or the document may be partly edited. That second part is cheap to apply across all the pack tools early on.

---

## Suggested order

1. Phases 0–1 first, about two days, mostly bug and safety fixes.
2. Then item 9 (steering) and item 7 (`/pin`), the most visible features.
3. Then the rest of Phases 2–3, then Phase 4.
4. Phases 5–6 last, guided by Phase 0's measurements.

For each change, follow crazyAgent's rule:
- Change one thing at a time.
- Run the same scenario before and after, from the same starting state.
- Compare success, steps, failed calls and tokens.
- Treat the agent saying "done" as a claim, not proof. Check the resulting page state yourself.
