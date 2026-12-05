# Working on TuffAgent

Instructions for any agent changing this repo. [`HANDOFF.md`](HANDOFF.md) has the architecture, hard requirements and test guidance; read it before larger work.

## Versions: bump on every change

Benchmark runs are compared across builds, so every build that runs has to say which one it is. The version lives only in `manifest.json` (`"version"`). The panel reads it from there. It shows on each run's line in the chat (`… / $0.013 / v1.8.2`) and is logged on the `run` and `end` entries of every exported chat.

- **Every change you hand back bumps the version once.** That includes prompt wording, tool descriptions, defaults, timeouts and CSS, because any of them can change how a run behaves. If you change something again after the user has had a chance to reload and run the previous build, bump again.
- **Patch** (1.8.2 → 1.8.3): fixes, tuning, copy, styling, refactors.
- **Minor** (1.8.x → 1.9.0): new features or tools, and anything that changes agent behaviour on purpose (system prompt rules, tool availability, reasoning or retry policy, defaults).
- **Major**: only when the user asks for it.
- Never reuse or lower a version, even for a change that was reverted. Revert in a new version.
- Docs-only changes (`*.md`, `site/`) don't need a bump, because they never run.

## Changelog: log every bump

Add an entry at the top of [`CHANGELOG.md`](CHANGELOG.md) in the same change as the bump:

```md
## 1.8.3 (2026-12-02)

### Agent behaviour
- What changed in the prompt, tools, reasoning, retries or settling, and why. Name the setting or constant (e.g. `SLOW_FACTOR` 3 → 4).

### Added / Changed / Fixed
- One line per user-visible change, plain language.
```

- Put anything that can change benchmark speed or accuracy under **Agent behaviour**, first. That section is what gets checked when a run is slower than before.
- Say what was measured, if anything. For example: "Medium: 01:10 → 01:05, 1 run".
- Keep entries short and factual. Don't paste diffs.

## Reading a run log

- An exported chat's top-level `version` is the build that **exported** it, not the one that ran it. Use `version` on the chat log's `run` / `end` entries.
- `node scripts/analyze-log.mjs <export.json>` breaks down where a run's prompt tokens went.

## Checks before handing back

```bash
node test/unit.mjs
```

Don't commit or push unless the user asks. Never add AI co-author or attribution lines to commits or PRs.
