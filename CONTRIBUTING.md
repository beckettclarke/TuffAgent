# Contributing to TuffAgent

These rules apply to you and to any coding agent you use.

1. Fork the repo, or make a branch if you have access. Start from the latest `main`.
2. Fix or add one thing per pull request. For anything big, open an issue first so we can agree on it.
3. Check that it works (see below).
4. Open a pull request into `main`. Say what the problem was, what you changed and how you checked it. Add before and after screenshots if it changes how something looks.

Your pull request is reviewed, then squashed into one commit. Merging doesn't publish anything. Releases and the website go out separately.

## Leave these alone

- Leave out version numbers and build letters in `manifest.json`, `BUILDS.md`, and `CHANGELOG.md`. Those are set on `main` at release time.
- Never push to `live`. That branch is the public site, and only the maintainer updates it.
- Don't mix in unrelated cleanup or reformatting.

## Check your change

Run `node test/unit.mjs`. For anything that touches pages or the panel, also run `node scripts/checks/run-browser-checks.mjs`, which needs Chrome. Both run on every pull request, except the `widgets` browser suite, so run that one yourself (`--only widgets`).
