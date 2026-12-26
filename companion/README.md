# TuffAgent companion

Optional. Lets other agents on your Mac, such as Claude Code, give TuffAgent tasks in your own browser, follow them, and answer its questions. It can also let TuffAgent sign in with your 1Password logins. TuffAgent works the same without it.

## Set up

Needs a Mac, and Xcode or its command line tools.

1. In TuffAgent, turn on **Settings › Agent › Companion** and allow it to talk to the companion.
2. Run the command shown there in a copy of this repository. It looks like this:

   ```bash
   cd companion && swift run -c release tuffagent install --extension <your extension's ID>
   ```

3. Open Settings again. It should say **Connected**.
4. Add it to your agent. For Claude Code:

   ```bash
   claude mcp add --scope user tuffagent -- "$HOME/Library/Application Support/TuffAgent/bin/tuffagent" mcp
   ```

The first time an agent asks for something, a window in your browser asks whether to allow it.

## What an agent can do

| Tool | |
| --- | --- |
| `browser_run` | Start a task, with a page to start on, a spending limit and a time limit |
| `browser_wait` | Wait until it finishes or needs something |
| `browser_runs` | List the tasks it started |
| `browser_steer` | Add a message to a task that is working |
| `browser_answer` | Answer the browser agent's questions |
| `browser_control` | Pause, resume or stop a task |

Each task runs in a background tab with TuffAgent's own model and is saved in History. Up to three run at once.

It can't approve anything for you. Paying, sending, deleting and typing passwords wait for you in the browser, even with **Ask before acting** off. It can lower your spending and time limits, not raise them, and it sees only the tasks it started.

## 1Password

Off until you turn it on.

1. In the 1Password app, turn on **Settings › Developer › Integrate with 1Password SDKs**.
2. In TuffAgent, turn on **Settings › Agent › Companion › 1Password** and type your account's name, as it appears at the top of 1Password's sidebar.
3. Press **Test**. 1Password asks whether to let `tuffagent` in.

When a task needs you signed in, TuffAgent asks which login to use, fills it in, submits it and enters the one-time code if the login has one. The model that runs the task never sees the password or code, and neither does an agent that started the task. You are asked for each site, once per task.

A login is used only on the websites saved in it, and it follows each website's autofill setting in 1Password. It doesn't create accounts, change passwords or use passkeys, and it can't read codes sent by text or email.

If you installed the companion before version 0.2.0, install it again.

## In scripts

```bash
tuffagent run "Which of my orders hasn't shipped?" --url https://shop.example/orders
```

The answer goes to standard output. `tuffagent help` lists the rest. If more than one browser is connected, the last one to connect is used; `--browser NAME` (or `TUFFAGENT_BROWSER`) picks another.

## Remove it

Turn the switch off, which also stops running tasks and gives the permission back. Then:

```bash
"$HOME/Library/Application Support/TuffAgent/bin/tuffagent" uninstall
```

## How it works

The browser starts `tuffagent` when the switch is on, and ends it when it goes off or the browser quits. It listens on a socket only your user account can open; there is no network port and nothing runs in the background otherwise. Pairing keeps out programs you didn't agree to. It can't protect you from malware already running under your account.

The rules it keeps are in [`docs/invariants/companion.md`](../docs/invariants/companion.md).

## Development

```bash
swift test --package-path companion
node scripts/check-companion.mjs
```

The second runs all of it in a throwaway browser profile with a scripted model and a stand-in for 1Password.
