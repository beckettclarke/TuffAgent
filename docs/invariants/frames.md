# Invariants: Cross-origin Frames

Rules that must hold across `frames.js`, `tools.js` (`cs`, `settleAfter`, `afterAction`, the element tools) and `content.js` (`crossFrame`, `frames`, `frameInfo`, `frameBox`, `pointerAt`).

1. **On-demand runtime, never `all_frames`.**
   - `content.js` runs in a child frame only when the panel injects it (`chrome.scripting.executeScript` with `frameIds`), and only into frames a view actually reads. The manifest's `content_scripts` entry stays top-frame only: `all_frames` would run the runtime in every ad and tracking frame of every page.
   - A page whose results list no cross-origin frame makes no frame call at all: no `getAllFrames`, no probe, no extra page call (`test/frames.test.mjs`, first test).

2. **Bounded reading.**
   - A frame is listed when it is visible, at least `FRAME_MIN` (40×16 px and 2,000 px²) and cross-origin. One labelled as an advertisement (`AD_FRAME` on its title, aria-label, id, name or class) is listed as "advertisement, not read" and never injected.
   - A view reads at most `FRAMES.MAX` (8) frames, on-screen ones first, `FRAMES.NESTED` (3) inside any one frame, `FRAMES.DEPTH` (2) levels deep. A frame left out keeps a line that says how to reach it. Each frame gets `frameBudget(maxChars)` characters (40% of the view's budget, 1,200–8,000).

3. **Refs name their document.**
   - A frame's refs carry the name the panel gave that document (`f2e12`). Names are never reused within a tab: a frame that navigates gets a new one.
   - A ref whose frame name is retired or unknown fails in the panel (`FR.handle`) before any page call or input, with a message that says the frame navigated or left.
   - A page call to a named frame carries the name; a document that does not answer to it (`framePrefix`) is treated as gone (`FRAME_GONE`). Before an action's input that is an error. After it, it is the action's outcome (`after()`), and `FR.navigated` reports the new document under its new name.

4. **Trusted input is verified to arrive.**
   - A point in a frame becomes a window point through `frameBox` at every level (content box inside border and padding, scale, scroll into view), innermost first.
   - Before a trusted press in a frame the mouse is moved there and the frame confirms it saw the move at that point (`FR.lands` / `pointerAt`). The browser places frames from its last drawn picture, so the first move after a scroll can miss. If it never arrives, or the page covers that point, the click is made by the page runtime inside the frame and the result says it was untrusted.
   - Trusted keys are sent only when the frame holds the tab's focus (`FR.focused`); otherwise the text is set by the page runtime in the frame and the result says so.

5. **Labels prefer the page.**
   - `target` resolves in the page first. It goes to a frame only when the page has no exact match and a frame has one, or the page has no match at all.

6. **Reports cover both sides.**
   - After an action in a frame: the frame's own change report, then "Outside frame fN:" with what changed on the page around it (watched from just before the input, after any reveal scroll).
   - On Chrome, a frame's XHR/fetch are followed with `webRequest` once a frame has been read (`watchFrameNet`), so settling waits for them as it does for the page's own.

7. **No DevTools protocol, same routing.**
   - With `CAN_DEBUG === false` every frame action runs through the page runtime inside the frame (`cs(frame, 'click' | 'type' | 'key' | …)`), and `detachAll` unguards all frames.

8. **Site rules hold inside frames.**
   - A frame is held to the user's rule for its own address and those of the frames around it (`chainRule`, `FR.ruleOf`), on top of the tab's rule (`siteGate`).
   - A frame on a Blocked site gets no runtime and no name: its snapshot line says it is withheld and why, and nothing of it reaches `get_text`, `find`, `wait`, label lookups or consent clearing. A frame that becomes Blocked after it was named is dropped from `FR.live` and its refs are refused.
   - A frame on a Read-only site is read (its header says read-only); `FR.place` / `placeBoth` / `placeList` / `focused` refuse an action there (`frameGate`), and a batch refuses before any step runs. `run_js` with `frame` checks the frame's chain.
   - Trusted input the browser routes itself is checked in `cdpCall` (`inputGate`): a press, drop or touch at a point inside a ruled frame (`FR.ruleAtPoint`), and keys or text while one holds the focus (`FR.ruleAtFocus`). A wheel is allowed over a Read-only frame. Both cost one frame-tree lookup per input event, and nothing more unless a frame of the tab has a rule.
   - Screenshots paint Blocked frames grey and say so (`maskBlocked`).
