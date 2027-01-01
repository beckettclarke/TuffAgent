# Working on TuffAgent

Before committing or opening a pull request, read [`CONTRIBUTING.md`](CONTRIBUTING.md).

Instructions for any agent changing this repo. [`docs/STATUS.md`](docs/STATUS.md) and [`docs/invariants/`](docs/invariants) have the architecture, invariants and test guidance; read them before larger work.

## Versions: numbers for public releases, letters for builds in between

The version **number** changes only when a release goes public (store upload or GitHub release), and only when the user asks for one. Between releases, builds still have to be told apart, because benchmark runs are compared across builds. That's done with a **letter** after the last version: `1.35.0` → `1.35.0a` → `1.35.0b` → … → `1.35.0z` → `1.35.0aa`.

`manifest.json` holds both forms, because browsers only accept numbers in `"version"`:

| Build | `"version"` | `"version_name"` |
|---|---|---|
| Public release | `1.35.0` | `1.35.0` |
| 1st build after it | `1.35.0.1` | `1.35.0a` |
| 2nd build after it | `1.35.0.2` | `1.35.0b` |
| 27th build after it | `1.35.0.27` | `1.35.0aa` |

The fourth number is the letter's position (a = 1, z = 26, aa = 27). `node test/unit.mjs` fails if the two disagree. The panel shows `version_name` when you hover a finished run's "7 steps · 12s" row in the chat (runs with no steps have no row) and logs it on the `run` and `end` entries of every exported chat.

- **Each turn that hands back a runnable change moves to the next letter, once.** That includes prompt wording, tool descriptions, defaults, timeouts and CSS, because any of them can change how a run behaves. One letter per turn, not per commit: a turn with six bug fixes is six commits for the fixes, then one more commit for the letter. That last commit holds only the letter bump and its `BUILDS.md` entry. Never fold a change into it.
- **Not on a branch or in a pull request.** Leave `manifest.json` and `BUILDS.md` alone there, since two branches would claim the same letter. The next letter is added on `main` after the merge.
- Never reuse a letter, even for a change that was reverted. Revert in a new letter.
- Docs-only changes (`*.md`, `site/`) don't move the letter, because they never run.

### Public release (only when the user asks)

1. Choose the next number from everything in `BUILDS.md` since the last release: **minor** (1.35.x → 1.36.0) if any of it added features or tools or changed agent behaviour on purpose (system prompt rules, tool availability, reasoning or retry policy, defaults); otherwise **patch** (1.35.0 → 1.35.1). **Major** only when the user asks for it.
2. Set `"version"` and `"version_name"` to it, three numbers, no letter.
3. Write **one** entry for it at the top of [`CHANGELOG.md`](CHANGELOG.md) (format below) that sums up every build since the previous release, in plain language for someone updating.
4. Then follow [`STORE.md`](STORE.md) for the uploads (`node scripts/release/pack.mjs` refuses to pack a lettered build) then tag `v<version>` and push the tag (`git push origin v<version>`). The Release workflow (`.github/workflows/release.yml`) turns the tag into a GitHub release with both zips and this version's changelog entry as the notes; it fails if the tag doesn't match `manifest.json` or the changelog has no entry for it. The site's changelog page reads `CHANGELOG.md` from the `live` branch, so it updates when the site is next published.

### The companion has versions of its own

Raise it in `companion/support.go` and `COMPANION_VERSION` together when the program changes. It reaches people only through a `companion-v<version>` tag, which installs itself on every computer that has the companion, so push one only when the user asks. Before a public release of TuffAgent, check whether the companion on `main` is newer than the one that is out, and say so: it has to go first. See [`companion/README.md`](companion/README.md#releasing-it).

## Build log: one entry per letter

Add an entry at the top of [`BUILDS.md`](BUILDS.md) with each letter bump. This is the internal record; users never see it.

```md
## 1.35.0b (2026-12-14)

### Agent behaviour
- What changed in the prompt, tools, reasoning, retries or settling, and why. Name the setting or constant (e.g. `SLOW_FACTOR` 3 → 4).

### Added / Changed / Fixed
- One line per change, plain language.
```

- Put anything that can change benchmark speed or accuracy under **Agent behaviour**, first. That section is what gets checked when a run is slower than before.
- Say what was measured, if anything. For example: "Medium: 01:10 → 01:05, 1 run".
- Keep entries short and factual. Don't paste diffs.

## Changelog: public releases only

[`CHANGELOG.md`](CHANGELOG.md) is what users read (the site and the panel's "What's new" link both point at it). It gets an entry only at a public release, in the same `## 1.36.0 (2026-12-20)` heading format, with **Added / Changed / Fixed** sections written for users. Entries from 1.9.0 to 1.35.0 date from before letters were used; they are internal builds that stay as history.

## Reading a run log

- An exported chat's top-level `version` is the build that **exported** it, not the one that ran it. Use `version` on the chat log's `run` / `end` entries.
- `node scripts/analyze/analyze-log.mjs <export.json>` breaks down where a run's prompt tokens went.

## Checks before handing back

```bash
node test/unit.mjs
```
