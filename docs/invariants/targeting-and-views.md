# Invariants: Targeting and Views

Rules that must hold across `visual.js`, `tools.js`, `content.js`, and `expect.js`.

1. **Fail closed on stale, unknown, or ambiguous views.**
   - Every image-space coordinate (`space:"image"` or `view_id` supplied) resolves against the tab's `ViewRegistry` (bounded to 8 entries per tab) and validates tab, URL, document id, layout fingerprint, viewport size, DPR, and scroll position via `sameView()`.
   - A mismatch throws `NO_VIEW`, `STALE_VIEW`, or `AMBIGUOUS_VIEW` *before* dispatching any input and attaches a fresh view for explicit re-measurement: of the same crop when the refused view was one that can be found again (`sameCrop`), else the whole viewport.
   - Off-screen coordinates fail with `OFF_SCREEN` before dispatch.
   - Multi-region captures (`regions: [...]`, 1–6 boxes) crop from a single captured frame and revalidate viewport geometry around the capture; any viewport or scroll drift fails with `STALE_VIEW`.

2. **Full-page capture caps.**
   - `scope:"full_page"` enforces `FULL_PAGE_MAX_DIMENSION = 16384` px per side and `FULL_PAGE_MAX_PIXELS = 32_000_000` (`checkedFullPageSize`). Oversized pages fail closed with `CAPTURE_TOO_LARGE`.

3. **Pixels are diagnostic, never proof.**
   - `pixel_changed` compares only compatible whole-viewport frames (crops never serve as full-frame baselines). Missing or incompatible baselines produce `null`, never `false`.
   - A hidden tab's whole-viewport capture may be scaled by Chrome (`scaledClip`; the view is marked `scaled`). It is never compared with one shrunk by us: every edge would differ.
   - `view:"none"` always reports `screenshotSkipped=true` and `pixel_changed=null`.
   - Unmet `expect` postconditions are diagnostic reports; `expect.text_landed` requires an absent-to-present transition so pre-existing text cannot verify an edit.

4. **Bounded snapshot deltas.**
   - `SnapshotDeltas` prints full snapshots on navigation, every 20 views, on >65% churn, or when the base falls behind the panel's trim floor.
   - Delta views prioritize newly opened popup/dialog/menu controls and cap added lines at `DELTA.maxAdded` (30) with an explicit omission count.

5. **Viewport settle after first debugger attach.**
   - Attaching `chrome.debugger` displays Chrome's infobar and shrinks the viewport. `ready()` samples `viewport()` across consecutive gaps up to `VIEWPORT_SETTLE_MS` (500ms) so coordinates are measured after the resize settles.

6. **Cross-browser honesty.**
   - Chrome uses trusted CDP input where enabled; Firefox preserves CDP-free fallbacks and explicitly reports synthetic/untrusted paths (e.g. `DataTransfer` uploads, and files dropped on a drop area from the page's side; a drop is reported by what the page did, never as verified like a file input) or unsupported CDP-only paths (`scope:"full_page"`).

7. **Refs mean a control in a row on a route, never whatever node now sits there (`content.js`).**
   - A ref to one of several same-named controls remembers its row text (`rowBox`/`chunksOf`) and the route (`routeKey()`: path, plus a routing fragment). Resolving it finds that row again (`sameRow`) wherever it moved; a recycled node showing another record is reissued a new ref, and the old ref fails closed with a stale message naming what it was (and, when known, the ref the node now has).
   - A same-named control that comes before the text of its row says in a snapshot which row it is (`leads`, three or more of a name, never in a table row), and a click on any same-named control says the row it was in.
   - After an SPA route change, refs read on the old route never resolve to a look-alike on the new one.
   - Reading, labels and targeting walk the tree as drawn: open shadow roots, slots (unslotted children are not shown), closed roots only through the extension API (otherwise reported as opaque), `display:contents` boxes, and `::before/::after` words.
   - Snapshots on large pages keep the lines nearest the viewport and say how many lines were left out ("… N lines not shown" adds up exactly). The change report's whole-page walk is time-budgeted; when it runs out, controls inside the mutated subtrees are still listed.
   - A batch stops after a step that opened a dialog over the page (`dialogGate`: a modal, or a dialog with a see-through layer behind it) when the next step names something outside it. One that was open before the batch began does not stop it.
   - A `drag_paths` path with `via` (up to `VIA_MAX` bends) is one press, moves through every bend in order, and one release; bends are mapped and checked on the same view as the ends, before any input.
   - In an SVG block editor a drag says what the part attached to only from the page's own nesting: its group sits inside another group that shares a class with it. "Not attached" is said only where the drawing does nest such groups. The place aimed at is never taken as the place it went.
   - A dragged part comes in level from the right (`sideways`), because these editors open a gap at each joint it passes, which moves the place aimed at. Other drags keep their straight line: in a drawing app the path is the stroke.
   - While the model works by eye on a drawing (`EYES`), a click, key or batch that gave no picture brings one, taken once the drawing stands still (`surfaceStill`).

8. **Panning (`PanLog`, `visual.js`).**
   - A map's edge is recorded only when a drag that began on the surface itself moved nothing in the whole view, never from the area round its two ends alone.
   - The record is dropped by anything that may zoom, scroll or swap the surface, and nothing is said before one edge has been met.
