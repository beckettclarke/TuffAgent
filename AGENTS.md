# Working on TuffAgent

Instructions for any agent changing this repo. [`HANDOFF.md`](HANDOFF.md) has the architecture, hard requirements and test guidance; read it before larger work.

## Versions: numbers for public releases, letters for builds in between

The version **number** changes only when a release goes public (store upload or GitHub release), and only when the user asks for one. Between releases, builds still have to be told apart, because benchmark runs are compared across builds. That's done with a **letter** after the last version: `1.35.0` → `1.35.0a` → `1.35.0b` → … → `1.35.0z` → `1.35.0aa`.

`manifest.json` holds both forms, because browsers only accept numbers in `"version"`:

| Build | `"version"` | `"version_name"` |
|---|---|---|
| Public release | `1.35.0` | `1.35.0` |
| 1st build after it | `1.35.0.1` | `1.35.0a` |
| 2nd build after it | `1.35.0.2` | `1.35.0b` |
| 27th build after it | `1.35.0.27` | `1.35.0aa` |

The fourth number is the letter's position (a = 1, z = 26, aa = 27). `node test/unit.mjs` fails if the two disagree. The panel shows `version_name` on each run's line in the chat (`… / $0.013 / v1.35.0b`) and logs it on the `run` and `end` entries of every exported chat.

- **Each turn that hands back a runnable change moves to the next letter, once.** That includes prompt wording, tool descriptions, defaults, timeouts and CSS, because any of them can change how a run behaves. One letter per turn, not per commit: a turn with six bug fixes is six commits for the fixes, then one more commit for the letter. That last commit holds only the letter bump and its `BUILDS.md` entry. Never fold a change into it.
- Never reuse a letter, even for a change that was reverted. Revert in a new letter.
- Docs-only changes (`*.md`, `site/`) don't move the letter, because they never run.

### Public release (only when the user asks)

1. Choose the next number from everything in `BUILDS.md` since the last release: **minor** (1.35.x → 1.36.0) if any of it added features or tools or changed agent behaviour on purpose (system prompt rules, tool availability, reasoning or retry policy, defaults); otherwise **patch** (1.35.0 → 1.35.1). **Major** only when the user asks for it.
2. Set `"version"` and `"version_name"` to it, three numbers, no letter.
3. Write **one** entry for it at the top of [`CHANGELOG.md`](CHANGELOG.md) (format below) that sums up every build since the previous release, in plain language for someone updating.
4. Then follow [`STORE.md`](STORE.md) for the uploads (`node scripts/pack.mjs` refuses to pack a lettered build) then tag `v<version>` and push the tag (`git push origin v<version>`). The Release workflow (`.github/workflows/release.yml`) turns the tag into a GitHub release with both zips and this version's changelog entry as the notes; it fails if the tag doesn't match `manifest.json` or the changelog has no entry for it. The site's changelog page reads `CHANGELOG.md` from the `live` branch, so it updates when the user runs `ship site`.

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
- `node scripts/analyze-log.mjs <export.json>` breaks down where a run's prompt tokens went.

## Checks before handing back

```bash
node test/unit.mjs
```


<!-- BEGIN AGENT GIT RULES — managed by ~/.config/agent-rules/git.md; edit there and run `agent-rules-sync` -->
## Git: how to commit, and how to publish

Committing is not publishing. Commit freely; publishing is a separate step the user asks for.

**Commit each change as soon as it's done — one commit per change, not one per turn.** Don't wait to be asked.

A change is one thing you can describe in one line and could revert on its own: one bug fix, one feature, one tweak. If a turn fixes six bugs, that's six commits. Commit each one as soon as it's done and builds, *before* starting the next, so their edits never get tangled in the same files. One feature that touches many files is still one commit.

1. `git add` **only the files that change touched**. Never `git add -A` or `git add .` — another session may have unrelated changes in the tree.
2. Commit with a plain, present-tense message describing that one change for a human (e.g. "Fix the crash when a tab closes mid-run"). If the message needs "and" or a semicolon to join two unrelated things, it's two commits. Never add AI co-author or "Generated with" lines.
3. When the turn is done, `git push origin main` (one push for all of the turn's commits is fine).

**Version numbers change only at a public release.** Don't bump an app's version, or add a user-facing changelog / "What's new" entry, as part of ordinary changes. The version moves only when the user asks for a release and it goes public; that release gets one version number and one changelog entry covering everything since the previous release. If a repo needs to tell internal builds apart, its own AGENTS.md says how (a letter suffix on the last version, e.g. `1.35.0a`, `1.35.0b`); otherwise leave the version alone.

Work goes straight to `main`. Do **not** create branches on your own. If the user wants a risky overhaul kept separate, they start a worktree/branch and tell you so. If you are already on a branch, commit there and push that branch — don't switch branches on your own.

**Before pushing to `main`, make sure pushing to `main` does not publish anything.** In these repos it doesn't — sites deploy from the `live` branch. But a repo you've just cloned or created may not be set up that way yet. If pushing to `main` would deploy a site — GitHub Pages set to "Deploy from branch: `main`", or a workflow with `on: push: branches: [main]` that deploys — then do **not** push your work to `main`: it would publish unverified. Instead, commit locally and tell the user the repo isn't on the `live` split yet. To fix it, run `ship setup-site` in the repo (only when the user asks): it starts `live` at what's public now and moves the deploy onto `live`, so `main` stops publishing. Then commit and push to `main` as usual, and publish later with `ship site`. When in doubt, commit locally and ask before the first push.

**Publishing is the user's call, never automatic:**

- Websites deploy from the `live` branch, not `main`. Pushing to `main` never changes a live site. When the user says to publish a site, run `ship site` from inside the repo (preview locally first if you can).
- Apps reach users only through a tagged release. Follow the repo's own release steps, and only when the user asks.
- `ship` with no arguments shows this repo's status (uncommitted / unpushed / unshipped); `ship report` shows every repo.

A git hook on this Mac strips AI-attribution lines from commit messages and blocks accidental pushes to `live`, so these rules hold for every agent, tool and account. Don't rely on the hook — follow the rules anyway.
<!-- END AGENT GIT RULES -->
