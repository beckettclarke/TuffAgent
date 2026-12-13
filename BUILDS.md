# Builds

One entry per lettered build between public releases, newest first; see [`AGENTS.md`](AGENTS.md). Internal only: users read [`CHANGELOG.md`](CHANGELOG.md), which gets one entry per release. Changes that can affect benchmark speed or accuracy go under **Agent behaviour**.

## 1.35.0a (2026-12-13)

### Changed
- Builds between releases are now lettered (`1.35.0a`, `1.35.0b`, …) in `version_name`, with a matching fourth number in `version`; the version number itself only moves at a public release. The panel shows and logs `version_name`.
- The "What's new" note only appears after updating to a public release, and links to the shipped changelog on `live`.
- `scripts/pack.mjs` refuses to pack a lettered build (`PACK_LETTERED=1` overrides).
