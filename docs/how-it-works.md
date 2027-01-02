# How it works

<details>
<summary><b>Seeing and aiming</b></summary>
<br>

- **Snapshots read like the page.** They contain text blocks, headings, table rows on one line (`| #1002 | Bob | $35 |`) and controls with refs. Links inside prose are written inline as `[Guido van Rossum](e52)`. When a page is too long for the budget, what's on screen (and any open dialog) is kept first, then whatever is nearest; the rest is marked "not shown".
- **Clickables are found the way a person sees them.** That covers ARIA roles and native controls, elements whose only sign is `cursor: pointer` (React and Vue handlers leave no attribute), labels standing in for hidden custom checkboxes, and controls in shadow DOM and same-origin iframes. Icon-only buttons get a name from their icon (`[icon: close]`), and unlabeled fields get one from the text before them.
- **Every element tool aims by ref or by label.** For example `target: "Add to cart"`, with `near: "Blue T-shirt"` (same row, card or list item) or `nth` when the label repeats. A label passed as a ref works too, and a stale ref can be retried by label.
- **Exact matches come first.** That holds in `click`, `find`, `menu` and every other tool that takes a target. A partial match is used only when it's the only one, and the result names what it hit. A partial match that would lock, delete, remove or move something ("Position" → "Lock position and appearance") is never clicked; the error lists the options instead.
- **Clicks land where the element really is.** If a sticky header or cookie banner covers its center, another visible spot is used or the element is scrolled clear. If a dialog or overlay covers it, nothing is clicked: the result names the cover and the button that closes it (`force:true` clicks through anyway). Coordinate clicks snap to the control at the point, or within a few pixels of it. An open list or menu over the target is closed with Escape first; if it won't close, the click fails instead of going through.
- **Drag works by ref, label (`to_target`), point or offset** (`dx`/`dy` for sliders), with a slow pick-up for pointer-based sortables. Ordinary DOM drags verify movement; sortable results include the full order. Large labelled SVG editors use visual-surface semantics, reporting connector/path changes when measured instead of falsely requiring a port to move. `reorder` plans a complete desired list order, while `drag paths` handles independent surface strokes with shared validation and settling.
- **`type` replaces a field's text** (select all, type, read back). Units, rounding and masks are allowed ("230" → "230 px"); anything else ("72" → "2", "230" → "5230 px") gets one retry with the whole value, then an error. A ref that now points at a hidden element fails. `type` also fills date, time, month and color inputs from natural values ("March 14, 2025", "1:30 PM"), picks options in a `<select>`, types short text key by key so autocompletes and masks react, and waits longer for suggestion lists.
- **`downloads` lists recent downloads** (name, type, size, state), so "download exactly once" can be checked.
- **Hidden screen-reader copies of the page** (Canva's `accessibility_dom`) are skipped.
- **Every action reports what changed.** The result lists what came on screen, what changed state (checked, expanded, renamed) and new text (errors, toasts, result counts). Large DOM replacements include a compact current-page snapshot. Coordinate clicks, canvas/SVG drags and canvas scrolling return a fresh labelled view and diagnostic pixel evidence; pixels are never treated as proof of success, and skipped views leave the outcome unknown. `get_text` requires every query term by default instead of returning unrelated partial matches; `any:true` opts into them.

</details>

<details>
<summary><b>Staying on its feet</b></summary>
<br>

- **Model calls are retried with backoff** on rate limits, overloaded providers, dropped connections, stalled streams (no data for 2 minutes) and empty replies. If tool calls already ran, the history keeps them and the next round picks up from their results.
- **Context overflow is recovered.** A request over the model's context window is retried with a tighter history instead of failing. A reply cut off by the output limit, or a stop with checklist items still open, gets one nudge back to work.
- **Loops are called out.** Repeating the same call with the same result three times adds a note telling the model to change approach. So does grinding since the checklist last changed: more than 20 key presses, more than 5 drags that moved nothing, more than 5 `run_js` calls that failed or repeated an answer. In an SVG drawing, every third drop of the same item on the same spot says the spot may not take it.
- **The goal stays in view.** Every 20 rounds the original request (and any open checklist items) is repeated at the end of the newest message.
- **Site edits are checked before finishing.** When a site pack made edits and the model is about to finish, the pack's read tool (`gdocs_read`, `canva_read`) runs once automatically, and the model checks its summary against it.
- **Nothing can hang the run.** Links that open a new tab switch the agent to it, with a snapshot. An `alert` is accepted and reported. A `confirm`, `prompt` or leave-page dialog stays open and is reported back; the action that opened it ends right away instead of hanging, and the model answers it with `dialog` (accept or dismiss). In Firefox, which can't hold a dialog open, it is answered "cancel" and `dialog accept` allows the next one. Every page call times out.
- **Rich editors get real input.** Slate, Lexical, ProseMirror, Draft and Quill editors (Discord, Slack, X, chat apps) are checked for focus, cleared with select-all and Backspace, and filled with trusted text insertion, in Chrome even with trusted input off. Lines are broken with Shift+Enter in chat composers, so a multi-line message isn't sent early, and with Enter in document editors.
- **Stalls are noticed without another model.** A tool still running after 60 seconds, 4 of the last 8 actions changing nothing, only 2 distinct calls among the last 10, or more than 2.5 minutes failing on one page and heading adds one framed advisory to the next tool result (at most 4 a run, 90 seconds apart). It goes to the model only: there is no banner in the panel, it is advice about the process, and it never stops a run.
- **Repeat views of a page print only what changed.** A full snapshot is followed by views that list new or changed lines and a count of unchanged ones. A full one is printed again on navigation, every 20 views, after more than 65% of lines change, after history is trimmed for an overflow, and before the last full one falls behind the point where old results are cut short.
- **Coordinate aids on the model's copy.** After a coordinate click the next capture rings the clicked point, and pages with few refs or a dominant canvas get a labelled coordinate grid. The capture shown in the step stays clean.
- **Network work is waited for.** With trusted input, actions also wait for the XHR or fetch requests they started (search results, form posts) before reporting, for up to 3 seconds. Long polls are learned and ignored.
- **Weak models are tolerated.** Tool arguments are repaired (code fences, double encoding, trailing commas, raw newlines), and tool names other agents use (`click_element`, `go_to_url`, `input_text`…) are understood.

</details>

<details>
<summary><b>Why it's fast</b></summary>
<br>

**No wasted round trips**

- The agent loop runs in the side panel itself, so there are no hops through the service worker.
- Responses stream, and tool steps show up the moment the model names them.
- Tool calls start the moment their arguments finish streaming, so the browser works while the model is still writing the next call.
- Several tool calls in one response run back to back. A run of independent ones (`tab_open`, `tabs_list`, `history_search`, `bookmarks`, `downloads`) starts together, so opening six tabs takes about as long as opening one; the tab opened last becomes current.
- Every run starts with bounded page context, or a screenshot when a dominant canvas application is detected, so the model doesn't need a discovery round.
- Navigating, opening a tab, a click that loads a new page, or a major DOM replacement returns current page context. Spatial actions return their own fresh view, and up to 20 independent known canvas clicks or surface drag paths share validation, one paint settle and one final capture. Bounded `click repeat` handles one known DOM control, and `reorder` executes a prevalidated full-list ordering without a model round per drag.
- Clicks, typing, keys and hovers report the elements that appeared on screen (menus, submenus, dialogs, suggestions) with refs, so the model can chain through menus without re-reading the page.
- When a tool call fails, the rest of that response is skipped instead of typing or clicking into a page that no longer matches the model's plan.
- Google Docs tools check their own work (toolbar state, title, comment cards) and fail loudly, so the model doesn't spend rounds re-reading and redoing steps that already worked.

**Short waits**

- Ordinary DOM actions wait for the DOM to go quiet (about 90ms), not for a fixed delay. Opaque canvas actions use two animation frames with a 120ms fallback, or an explicit 0–400ms delay. Navigations wait for DOMContentLoaded, not the full load.
- Waiting for the page to settle ignores blinking carets and spinners, so actions in editors don't always wait the full 700ms.
- A ref whose element was re-rendered (same role and name) is found again instead of failing as stale.

**Fewer calls per task**

- Screenshots tag every clickable element with its ref, so the model clicks by ref instead of guessing coordinates; anything else is aimed in the image's own pixels (`space:"image"` + `view_id`). `fast` captures are 640px/JPEG-50 for checks, `normal` is 1280px for aiming, and `high` uses up to 2048px for tiny details. Every capture has a `view_id`; image-space coordinates must name it, and stale navigation, viewport, scroll or layout state fails before input.
- Auto reasoning starts Low for direct actions and escalates upward to Medium at analysis/complex visual task boundaries or after repeated perception probes. It never oscillates downward, and explicit Low/Medium/High settings are never overridden.
- Text goes in with one `type` call. Without a ref it types at the caret, which is what rich editors like Google Docs need. `key` takes repeats (`Shift+ArrowRight*5`) and handles punctuation, shifted characters and macOS editing shortcuts (⌘A/C/V/X/Z).
- `paste` puts a whole formatted block in with one call. It sends a paste event first, which leaves your clipboard alone; if the page ignores that, it falls back to the real clipboard and ⌘V/Ctrl+V.
- `menu` clicks through menu, submenu and item by their visible labels in one call.
- `drag` does real drag-and-drop (kanban cards, sortable lists, drop zones) as well as plain mouse drags. With trusted input it catches Chrome's native drag and replays it as drag events. `to_position` drops before or after a list item, and `hold` covers long-press-to-drag. Shift-click and triple-click also select ranges.
- `run_js` runs through the DevTools protocol first, so pages with strict CSP and Trusted Types work.

**Cache-friendly prompts**

- Old tool output is trimmed in steps of 10, so earlier messages stay byte-identical and provider prompt caches keep hitting. Older screenshots are dropped.
- Old plain reasoning text is dropped at the same cut-off. On long runs it was most of the prompt (about 120k tokens by round 200), slowing time to first token and inviting the model to re-argue settled steps. Signed or encrypted reasoning, which providers need back, is kept.
- The system prompt has no clock time. Anthropic models get a cache breakpoint on the newest message.
- Requests can be routed to the lowest-latency provider. A host that starts queueing mid-run, or is far slower than the model's usual first token, is left for another (`routing.js`).

</details>

<details>
<summary><b>Look</b></summary>
<br>

The panel is monochrome, with icons from [Lucide](https://lucide.dev) (ISC License, bundled in `iconset.js` as inline SVG symbols, so the panel makes no outside request for them). It follows the system light or dark theme, or the one picked in Settings.

On the page, the agent shows the same look: an ink frame with a paper hairline (so it reads on light and dark sites), a black cursor, and a pill at the bottom with the TuffAgent mark and the current step ("Clicking “Add to cart”"). Typed text never appears in the pill; it just says "Typing". The pill has two small buttons. **Stop** ends the run. **Take over** pauses it so you can use the page yourself: the step under way finishes or is cut off, nothing more is sent to any page, and the debugging bar goes so you can type. **Continue** (on the pill or in the panel) carries on; the agent is told you worked on the page and looks at it again first. **Take over** is also next to the timer in the panel. Only a real press counts: the page and the agent's own clicks can't press them.

Behind the panel is an ASCII field. Glyph brightness comes from slow noise, a soft lens under the pointer, and ripples sent from what happens (keystrokes, sending, each tool step starting and finishing, errors, the run ending). While the agent works, whatever it's busy with pulses, faster when it's acting than when it's thinking.

Every tool, and most of their variants (scroll up vs down, Enter vs Escape, Canva bring-to-front vs send-back), has its own icon ([`src/panel/icons.js`](../src/panel/icons.js)). A strip in the composer shows the phase (waiting, thinking, writing, planning a call, acting), the step's icon and label, and a timer.

</details>
