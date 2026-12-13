# Builds

One entry per lettered build between public releases, newest first; see [`AGENTS.md`](AGENTS.md). Internal only: users read [`CHANGELOG.md`](CHANGELOG.md), which gets one entry per release. Changes that can affect benchmark speed or accuracy go under **Agent behaviour**.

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
