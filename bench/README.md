# Live benchmark

Gives TuffAgent real tasks, in the browser it is installed in, with the model it is set to, and then checks the results without asking the agent. It is for finding out what to fix, and whether a change helped.

It costs model credits. It is not part of the extension: `scripts/release/pack.mjs` doesn't pack it, and nothing in the extension needs it.

```bash
node bench/run.mjs --list
node bench/run.mjs web                              # the local tasks, three at a time
node bench/run.mjs gdocs-32 --runs 3                # one task, three times
node bench/run.mjs all --reload --label new-merge   # after changing the source
node bench/run.mjs --compare A B                    # two results folders
node bench/run.mjs --recheck A                      # after changing a check; runs nothing
```

## Set up, once

1. TuffAgent runs from this folder (loaded unpacked), with a model connected and the [companion](../companion/README.md) on.
2. For the Google tasks, the browser is signed in to Google.
3. The first run opens a window asking whether to allow “TuffAgent bench”. It also asks to reload TuffAgent, so that `--reload` can load changed source. **Allow** once is enough. Remove it with the Companion button at the top of TuffAgent.

## The tasks

| Suite | What | How it is checked |
| --- | --- | --- |
| `docs` | A Google Doc with 32 requirements | The exported .docx: styles, tracked changes, comments, bookmarks and so on |
| `sheets` | A Google Sheet with 20 requirements | The exported .xlsx |
| `slides` | A Google Slides deck with 15 requirements | The exported .pptx |
| `web` | 15 tasks on this repo's own pages: forms, a shop, frames, canvases, dragging, a PDF, comparing pages | The page's own record of what was done to it, and the answer |

Google files are fetched the way anyone with the link would, without an account, so the checks don't rest on the agent's word and also show that sharing works. A file that was never shared can't be opened and scores nothing. Two requirements leave no trace in the file, using find and replace and naming a version. Those are read from the run's log and marked so.

A check that can't be made is shown as “not checked” and left out of the score, never counted as passed.

## Things to know

- Each Google run leaves a file in the account it ran in. Files whose task asks for it are readable by anyone with the link. The @mention goes to `test@example.com`, which reaches nobody. Don't change it to a real address.
- Runs started this way ask the user before paying, sending or deleting, whatever **Permission** is set to. One that waits for that for two minutes is stopped and scored as it is. Three `web` tasks always get there (a chat message, a delete and a confirmation), so they are left out unless named or run with `--attended`.
- Questions from the agent are answered with “nobody is available”.
- `--reload` is refused while anything is running, the user's own chats included.
- Results, with each run's full log, are in `bench/.local/results`, which git ignores. Logs can hold text from pages. The pairing token is in `bench/.local` too.
- One run says little. Compare medians of three or more, on the same model and reasoning.
