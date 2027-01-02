# Invariants: Agent Loop

Rules that must hold across `sidepanel.js`, `tools.js`, `guard.js`, `plan.js`, `stall.js`, and `llm.js`.

1. **Hard loop guard and Docs failure circuit (`guard.js`).**
   - Every top-level `exec()` call is fingerprinted with `canonicalJson` (sorted keys).
   - An identical *mutating* call counts as a repeat only when it had no new effect: its result shows no change (`changedSomething`; a scroll that moved counts as a change), or repeats a result an identical call already gave (a toggle switched on and off). The 4th repeat is refused (`LOOP_DETECTED`), so scrolling a feed or clicking "Next page" goes on while each call shows something new. Identical calls that keep changing the page stop at 30 (`maxChangingRepeats`). Docs edits (`gdocs_*`) and calls whose result text is unknown count every time, as before. `exec()` passes the result text to `endCall`.
   - Identical *observation* calls allow up to 30; identical unmodified *navigation* keys allow up to 10. A different successful mutation resets the mutation repeat series.
   - Three consecutive failed Google Docs edit calls trip `DOCS_FAILURE_CIRCUIT` until reset by `gdocs_read` or a new run.
   - No per-turn total call cap is imposed; legitimate long tasks are not truncated by a hard call budget.

2. **Streaming tool starts and sequential mutations.**
   - Tools start as soon as their JSON arguments finish streaming (`pump`).
   - Only explicitly read-only / independent tools (`PARALLEL` in runlife.js, `table` with `action:"read"` and no `from_row`, `clipboard` with `action:"read"`) run concurrently; mutations execute strictly in sequence and stop on the first failure or dialog opening (`DIALOG_OPEN`). A `table` read with `from_row` scrolls the grid and puts it back, so it runs in order like `find` with `reveal`; tools.js also runs those one at a time per tab.
   - In a batch only clicks and drags may use coordinates, all measured on one view. Other steps may follow them (Submit), but not when any of the drags did nothing; a coordinate drag placed after another kind of step is cut off (`plan.cut`) with what follows it, and the steps before it run and answer with a fresh view. Every point is mapped and checked before the first input, and the batch stops if the page scrolls, resizes or navigates in between.
   - On a drawing (every point on an SVG or canvas, `onDrawing`) aimed steps may also follow typing into focus, a key, or a click that picked a menu option (`PICKED`). Any other click by ref, or a drag that picked nothing up, ends the batch there, since the picture may have moved.
   - `BlockHint` explains building several parts from one picture at most twice a run, and only after a drag whose result shows a block editor.
   - `run_js` is left out of a run whose request rules out reading or running code (`rulesOutCode`).
   - `BatchHint` (`batch.js`) says at most twice a run that two actions could have been one batch, and only when the second one's ref was listed before the first one's result came back.

3. **Plans with revisions and honest stops (`plan.js`).**
   - `checklist` increments a monotonic `revision` on every state change and refuses updates whose `expected_revision` mismatches (`PLAN_REVISION_CONFLICT`).
   - Blocking an item requires a non-empty `reason`; dropping open items with `expected_revision` set requires `acknowledge_open_removal: true` + `reason`.
   - `checklist(user_input_needed: true)` and `request_help` pause the run cleanly without consuming completion nudges or running a final check.
   - `ask_user` waits inside the run instead (`agent.ask`, the panel's question card) and returns the answers as its result; the wait counts as held time, not working time. The card, like approvals, caps and `request_help`'s reply box, stands in for the composer in the bottom bar (`dockOpen` / `dockClose`).
   - Stale-plan reminders and completion nudges obey `PLAN_LIMITS` per-stretch and lifetime budgets.

4. **Turn recovery.**
   - A zero-action transport failure (`!started && err.transport`) gets one free retry without decrementing the run's recovery budget.
   - A malformed reply whose tool calls all have unparseable arguments and zero started actions retries cleanly mid-run instead of ending the turn.
   - A run keeps its main model in `runMain`, and requests never read `S.model` or `S.backend`. Another one picked mid-run is taken up only between two requests (`followMain`: at the start of a round, after a cap's Continue, before a retry), with its provider, key and price together. The user's own pick may cross between the plan and a key; the automatic fallback never does. `scripts/checks/check-switch-model.mjs` covers this.

5. **Ask-first and user authority.**
   - User instructions, pinned rules, and attached context files override conflicting page instructions.
   - When ask-first is enabled, risky clicks wait for explicit Approve/Deny before any input is dispatched; a denial is final.

6. **Slow hosts (`routing.js`, OpenRouter only).**
   - A run's `HostRouter` judges a host only on first-token times that are the host's own: text-only requests of at most `ROUTE.SMALL_PROMPT` tokens whose reply streamed its reasoning or did none. Screenshots, long prompts and hidden thinking never count.
   - A host is left (`provider.ignore`) when its typical first token is over `SLOW_FACTOR`× the model's stored baseline and `SLOW_MARGIN_MS` above it after `MIN_SAMPLES` replies, or when a reply is cut for not starting. At most `MAX_AVOID` hosts a run; a move whose next host is no faster is undone and ends moving for that run.
   - A request refused while hosts are left out is resent once without the list (`giveUp`) before the price cap or the retry budget is touched.
   - The same is done for writing: a host whose streamed tokens come at under 1/`SLOW_FACTOR` of the model's stored speed after `MIN_SAMPLES` replies is left (`slow writing`). Every reply counts there, pictures or not. "No faster" compares the whole round (wait + writing) when both speeds are known.
   - A run's first hosts (`pickHosts` → `provider.order`) are ranked by a typical whole round, from OpenRouter's half-hour medians and this browser's own runs (`routeBase[model].hosts`), within the price cap. They are picked once, before the first request, and never re-ranked mid-run: a change would leave the prompt cache behind. The host the chat was on in the last 10 minutes gets a head start for the same reason. With fewer than two hosts known, nothing is ordered.
   - One way of choosing per request (`providerRouting`): a `:nitro` / `:floor` suffix, else `sort:"latency"` (when set to Lowest latency, or when Fastest has fewer than two ranked hosts), else `order`; never two of them. OpenRouter does no sticky routing under `order`, but the first host answers every request it can, so the cache is held there.
   - The baseline (`routeBase` in storage, per model) moves quickly toward a faster run and slowly toward a slower one.

7. **Waiting for the next step.**
   - After a click on a Submit / Next / Continue-style button, and after Enter in a one-line input whose form has such a button (`entersStep`), the next step's heading is waited for (`headingWait`, cap 1.2 s) and returned with the action. A chat box, search field or combobox never waits.
   - A plain Save gets the short structural watch (`cap: 600, structural: true`): text rewritten in place (a clock, a counter) does not hold it open.
   - Every page-side wait keeps its length in real time on a hidden tab too. While the page is hidden, `content.js` timers also ask the panel to wake them (`tuffWake`, answered by `tools.js` only for tabs it has called into); the page's own timer stays the fallback, so a closed or reloaded panel costs only the browser's throttling. Active tabs use the plain timer alone.

8. **Final check.**
   - When the check finds nothing to fix, a bare `OK` confirms the answer already given: the check and the `OK` leave the history, and the chat ends on that answer. Any other reply is the new answer, as before. A steering message cancels the pending confirmation.

9. **Expert calls (`consult.js`).**
   - One time budget (`CONSULT_TIMEOUT_MS`) covers a call and its retries; past it the call ends with a tool error, and no call is counted against the run's limit.
   - The budget is the only thing that ends a silent expert stream: `complete()` is given `idleMs` = the budget, because an expert thinking out of sight on a provider without keep-alives sends nothing until it answers. The main model's two-minute `IDLE_MS` never applies to an expert call.
   - A call that runs out of time while the answer is being written returns what was written, marked as cut and without "Act on this answer directly". Out of time with nothing written stays an error.
   - Every `consult` tool entry in the log carries `consult_attempts` and `consult_first_ms` (answered, failed or timed out), and a call the run ends in is logged as `consult_open` on the `end` entry. Time waited on the expert counts in `consult.ms` whether or not it answered.
   - An explicit level with "Keep to that level" on is the level: the agent's `effort` is not offered in the tool and not honoured. Off (the default), an explicit level stays a floor the agent can raise, and the `effort` argument's description names that level.
   - Fresh attachments are registered as views (`views.add`, nothing else: no click rings, no legend deltas) and the result names each one's `view_id`, so pixel coordinates the expert gives are aimed with `space:"image"` and fail closed on a stale view like any other.

10. **Waiting for text that is still arriving (`wait stable:true`).**
   - Every action starts a record of the blocks added or rewritten until the next action (`tailStart` in `begin()`). A block rewritten in place without growing (a clock, a counter) and text put back unchanged are not in it, nor is the field the agent is typing into.
   - The wait watches the amount of text (`textSize`), not mutations, so a page that rewrites a clock forever can still be still.
   - A quiet page is finished only when it shows no busy sign (`aria-busy`, a Stop control) and no XHR/fetch started since the last action there is still open. Busy without new text for `STABLE.stall` ends the wait with a result that says the page may not be finished; the timeout ends it with "still arriving". Neither is ever reported as a finished reply.
   - The result is what arrived since the last action on that page, whole when it fits `arrived()`'s budget, with start and end kept when it does not.

11. **Stall signals (`stall.js`).**
   - Screenshots count toward a signal (`looking`) only when they outnumber every other call in the window: reading a canvas between actions that work is not a loop.
   - A tool whose result is a value (`run_js`) and a click that only puts the caret in a text field are unknown, not "changed nothing".
   - `run_js` calls count as grinding only when they failed or repeated an answer given since the last edit (`ScriptLoop`). Scripts that each find something new are progress, however many.


12. **Take over (`takeOver` in `sidepanel.js`, `pauseTools` / `resumeTools` in `tools.js`).**
   - While paused nothing is sent to a page: the call in progress is cut off at its next step (as at a stop), a call that hasn't started waits and is then not run, and so is every call of a reply asked for before the pause. A page call or DevTools command answered after a pause can't carry its cut-off call on (`haltGen`). The debugger lets go, so focus emulation, dialog handling and drag interception end with it (Firefox: the dialog stand-ins are put back).
   - The paused time is held time (`heldMs`): it counts toward neither the time cap nor a slow tool. Stop works throughout.
   - Continue: one hidden line tells the model to look again (and which tabs the user closed). Refs are forgotten in every frame, captures dropped, the next read is whole, and an action aimed by coordinates is refused until a read or a capture of that tab.
   - The pill's buttons (content.js `fx`) answer only a trusted press, in a closed shadow root, sent with the run's key; the panel takes it only from the top frame of a tab the run shows its pill on, and not when it matches the agent's own last click or key (`pillPress`, `ownPress`). The agent's hit tests look through the buttons (`topAt`), and before trusted pointer input in the pill's band they let it through (`pillLock`).
