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


<!-- BEGIN AGENT GIT RULES — managed by ~/.config/agent-rules/git.md; edit there and run `agent-rules-sync` -->
## Git: how to commit, and how to publish

Committing is not publishing. Commit freely; publishing is a separate step the user asks for.

**When a task is done and the code builds, commit it — don't wait to be asked:**

1. `git add` **only the files your task changed**. Never `git add -A` or `git add .` — another session may have unrelated changes in the tree.
2. Commit with a plain, present-tense message describing the change for a human (e.g. "Add path suggestions to the prompt"). One commit per task; split clearly unrelated work into separate commits. Never add AI co-author or "Generated with" lines.
3. `git push origin main`.

Work goes straight to `main`. Do **not** create branches on your own. If the user wants a risky overhaul kept separate, they start a worktree/branch and tell you so. If you are already on a branch, commit there and push that branch — don't switch branches on your own.

**Before pushing to `main`, make sure pushing to `main` does not publish anything.** In these repos it doesn't — sites deploy from the `live` branch. But a repo you've just cloned or created may not be set up that way yet. If pushing to `main` would deploy a site — GitHub Pages set to "Deploy from branch: `main`", or a workflow with `on: push: branches: [main]` that deploys — then do **not** push your work to `main`: it would publish unverified. Instead, commit locally and tell the user the repo isn't on the `live` split yet. To fix it, run `ship setup-site` in the repo (only when the user asks): it starts `live` at what's public now and moves the deploy onto `live`, so `main` stops publishing. Then commit and push to `main` as usual, and publish later with `ship site`. When in doubt, commit locally and ask before the first push.

**Publishing is the user's call, never automatic:**

- Websites deploy from the `live` branch, not `main`. Pushing to `main` never changes a live site. When the user says to publish a site, run `ship site` from inside the repo (preview locally first if you can).
- Apps reach users only through a tagged release. Follow the repo's own release steps, and only when the user asks.
- `ship` with no arguments shows this repo's status (uncommitted / unpushed / unshipped); `ship report` shows every repo.

A git hook on this Mac strips AI-attribution lines from commit messages and blocks accidental pushes to `live`, so these rules hold for every agent, tool and account. Don't rely on the hook — follow the rules anyway.
<!-- END AGENT GIT RULES -->
