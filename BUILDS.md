# Builds

One entry per lettered build between public releases, newest first; see [`AGENTS.md`](AGENTS.md). Internal only: users read [`CHANGELOG.md`](CHANGELOG.md), which gets one entry per release. Changes that can affect benchmark speed or accuracy go under **Agent behaviour**.

## 1.36.1e (2026-12-15, commit 8e3361b)

This letter was used a second time by mistake: the build from commit 8e3361b on has the 13px label; the 1.36.1e from 722c904 (entry below) does not. Both report v1.36.1e, so tell their run logs apart by date. Never reuse a letter (`test/builds.test.mjs` now fails on it).

### Fixed
- The edit bar's "Editing a message" label was about 9.5px (a `<small>` inside 11.5px text); it is now 13px.

## 1.36.1e (2026-12-14, commit 722c904)

### Agent behaviour
- `key` now fails when Home, End, Ctrl+Home/End or (on macOS) Meta+Arrow didn't move the caret in a field but the browser's own handling would have (`caretMark` / `caretCheck`: checked with `Selection.modify`, then the caret is put back). The error says where the caret still is and how to place it another way, and stops the rest of a batch. A Craft notes run did click title, Home, type "🧬 " in one batch: Craft took the Home key, the caret stayed mid-word, and the title became "G12 B🧬 iology", which took another round to fix. A Home that works, or one with nowhere to go, reports as before. One extra page call only on those keys.
- Not benchmarked. Tested in Chrome for Testing with real DevTools key presses on a field that swallows Home and one that doesn't.

## 1.36.1d (2026-12-14)

### Changed
- The edit bar above the composer reads just "Editing a message", on one line; the longer explanation moved to its tooltip.
- While editing, the Send button shows a pencil and reads "Apply edit", so it's clear it replaces the message rather than sending a new one.

## 1.36.1c (2026-12-14)

### Fixed
- Editing a message no longer turns its bubble into a grey card with small, centred actions and a dashed outline: the bubble's state class was `editing`, the composer bar's own class. It is now `is-editing`; the bubble gets a solid ring, its actions hide, and the messages that sending would replace fade.

## 1.36.1b (2026-12-14)

### Agent behaviour
- Markdown pastes (`gdocs_write`, `paste`, through `mdToHtml`) now make each line its own paragraph instead of soft-wrapping consecutive lines into one. A line ending in two spaces or a backslash still breaks inside the paragraph. A 1.36.1 wishlist run pasted two entries on consecutive lines as one paragraph and spent three rounds splitting them.
- `gdocs_read` format html shows each link's real URL instead of Docs' `google.com/url?q=` redirect (`unwrapDocLinks`). The same run read `?variant%3D…` in the redirect as a broken link, opened it to test, and re-linked an entry by hand: about 45 s.
- `gdocs_read` verify finds a link inside its span (`<span><a href>`, how Docs exports every link); it reported `link=none` for every link in the document. Claims written `key=value` (`font=Figtree`, `size=12`, `bold=false`, `link=…`) are now read as attributes; "font=Figtree" had been taken as a font named "font=Figtree".
- Not benchmarked. The 1.36.1 run took 2:50; the Docs part after the paste (69 s → 141 s) is what these address.

## 1.36.1a (2026-12-14)

### Agent behaviour
- New prompt rule: the user's name for a thing may not be the site's. Once a result covers what they described, the agent uses it instead of hunting for their exact words, and picks between several fits at once (one consult when the expert is on), naming the alternative. A Nanoleaf "placement adhesive" run had every variant at 64 s and then spent about 125 s on sitemaps, product feeds and other search engines before consulting.
- New prompt rule: tracking parameters a site adds to a URL change nothing, so don't reload a tab to strip them. The same run lost about 10 s reloading two product tabs to drop `?_su_rec=`.
- Slow-start resends now cover the first calls after the reasoning level changes: `firstTokenLimit` borrows the same kind of request (with or without screenshots) at other levels when its own level has under 3 samples, if all those waits were the host's own. A reply that reports up to `HIDDEN_THOUGHT_MAX` (16) reasoning tokens without streaming them now counts as the host's own wait (`honestWait`); providers report 1 for no reasoning, and one such reply had kept the limit at the 18 s floor. Replayed on the same run: the 23 s and 13 s stalls would both have been cut at 10 s, and no healthy reply would have been.
- `gdocs_write` with `after`/`before` and HTML that opens with a block (`<p>`, a heading, a list) now pastes it as new paragraphs when the match ends (or starts) its paragraph, instead of joining the first block onto that paragraph. Not in lists or mid-paragraph. The same run's first wishlist entry landed on the end of the line above it and took two more rounds to fix.
- Not benchmarked. System prompt budget 18,500 → 18,800.

## 1.36.0b (2026-12-14)

### Agent behaviour
- New defaults (new installs only; saved settings keep their values): step limit off (`unlimited` true), with `maxSteps` 100 → 300 ready in the field; `CAP_DEFAULTS` run cap $0.25 → $0.50 and day cap $2 → $5 (time cap stays 30 minutes, which still stops the $0.455 runaway); expert `DEFAULT_MAX_CALLS` 6 → 10. Not benchmarked.

### Added
- Onboarding has an "Ask an expert on hard steps" switch. Connecting a provider afterwards points the expert at a model that provider reaches (`fitConsult`).

### Changed
- Sync settings is on by default for new installs.

## 1.36.0a (2026-12-14)

### Fixed
- Changing a setting (a number's arrows, a switch) no longer scrolls Settings back to the top. Chrome returns stored objects with their keys sorted, so the panel took its own settings write for another window's and re-opened the sheet; `sharedWrites` now compares with sorted keys. No change to how runs behave.
- When another window or sync really does change settings, the open sheet repaints in place instead of resetting its tab, search and scroll.

## 1.35.0f (2026-12-14)

### Changed
- The manifest description no longer lists provider names; the Chrome Web Store rejected 1.35.0 for keyword spam over the store description's model list. No change to how runs behave.

## 1.35.0e (2026-12-13)

### Agent behaviour
- `history_search` takes `source: "chats"` (D12): earlier chats' requests, answers and steps by site. Its description grew by about 150 characters; still 34 standing tools.
- New asks in 'risky' and 'all' (B3): typing, a script, an address query or an MCP call carrying 40+ verbatim characters read on another site waits for approval, once per pair of sites a run. Off never asks.
- Tools from MCP servers the user adds join the run (E5); none are sent unless a server is added. 'risky' asks once per MCP tool unless it is read-only or not destructive.
- An attached scanned PDF comes back from `read_context` with up to 6 page pictures (F3), instead of telling the model to ask the user to paste it.
- A Sourcepoint cookie banner in a cross-origin frame is now rejected inside the frame before the first view, instead of being left with a note.
- Not benchmarked. Round-1 re-reads (C6) measured on 33 exported runs: 0, so the first-round nudge is unchanged.

### Added
- Voice input in the composer, where the browser has speech recognition (D13); `mic.html` asks for the microphone once.
- MCP servers in Settings › Agent, over Streamable HTTP with an optional bearer token (E5).
- Optional desktop notification when a run ends or needs the user (C1, `notifications` as an optional permission).
- One-time offer of the suggested site rules after a provider is connected (B5).
- `scripts/check-background-cdp.mjs`: trusted input on a locked background tab (Phase 5), passes headless.

### Fixed
- Two panels saving at once no longer drop a chat's row, and a second panel no longer takes over a tab the first is driving (A9).
- `scripts/check-two-panels.mjs` finds the extension by its id instead of the first service worker.

## 1.35.0d (2026-12-13)

### Agent behaviour
- Auto reasoning no longer steps up to medium for visual or counting work while a seeing expert (consult) has calls left (`needsMedium` / `escalateReasoning` in `visual.js`, `expert` option). Three or more perception probes still raise it, and the step-up comes back once the expert's calls run out or if it can't see images. On 1.35.0c, Count the shapes went 00:08 → 00:19 / 00:20: the agent thought and took extra screenshots before consulting, or re-checked the expert's answer after. Not benchmarked yet.

## 1.35.0c (2026-12-13)

### Agent behaviour
- `drag` tool description now says which way panning moves content (it follows the pointer: drag down to see what is above). A Medium run (1.35.0b, DeepSeek v4.1 Flash) dragged up twice at the map's bottom edge on "Drop a pin" and took 34s on that task.
- When a drag starts on a canvas/SVG surface and nothing changes, the note no longer suggests "missed target". It says the view is probably at its edge in that direction, or the surface may not pan with a plain drag. The old hint led to a retry drag with no start point. Not benchmarked.

## 1.35.0b (2026-12-13)

### Agent behaviour
- No change to the prompt, tools, reasoning or retries. Not benchmarked.

### Added
- Settings › Data › Sync settings (D10, off by default): preferences go to `chrome.storage.sync`, one item per setting, and come back from the user's other browsers. Keys, base URLs, the provider and model (main, fallback, expert), the form-fill profile and the panel mode stay per device. The switch itself is per device and is never in a backup.

### Fixed
- Two panels in two windows (A9) no longer write an old copy of settings, site notes, saved prompts, files, drafts, prompt recall or usage totals over the other's change: each panel tells its own writes apart from the other's and takes the other's in (`shared.js`). Live check: `scripts/check-two-panels.mjs` (fails on 1.35.0a).

## 1.35.0a (2026-12-13)

### Changed
- Builds between releases are now lettered (`1.35.0a`, `1.35.0b`, …) in `version_name`, with a matching fourth number in `version`; the version number itself only moves at a public release. The panel shows and logs `version_name`.
- The "What's new" note only appears after updating to a public release, and links to the shipped changelog on `live`.
- `scripts/pack.mjs` refuses to pack a lettered build (`PACK_LETTERED=1` overrides).
