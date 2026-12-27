# TuffAgent companion

Optional, for macOS, Windows and Linux. Lets other agents on your computer, such as Claude Code, give TuffAgent tasks in your own browser, follow them, and answer its questions. It can also let TuffAgent sign in with your 1Password logins. TuffAgent works the same without it.

## Set up

1. Install [Go](https://go.dev/dl/), which builds it. On a Mac you also need Apple's command line tools (`xcode-select --install`).
2. In TuffAgent, turn on **Settings › Companion** and allow it to talk to the companion.
3. Run the command shown there, which can take a few minutes the first time. It looks like this:

   ```bash
   go run github.com/beckettclarke/TuffAgent/companion@main install --extension <your extension's ID>
   ```

   In a copy of this repository, `go run -C companion . install --extension <ID>` does the same.
4. Open Settings again. It should say **Connected**.
5. Add it to your agent. `install` prints the command for Claude Code, with the place it put the program:

   | | |
   | --- | --- |
   | macOS | `~/Library/Application Support/TuffAgent/bin/tuffagent` |
   | Windows | `%LOCALAPPDATA%\TuffAgent\bin\tuffagent.exe` |
   | Linux | `~/.local/share/tuffagent/bin/tuffagent` |

It sets itself up in the browsers you have: Chrome, Edge, Brave, Vivaldi, Opera, Chromium and Firefox, and on a Mac also Tuff and Arc. If you add a browser later, install it again.

On Linux it isn't made for browsers installed as a Snap or Flatpak, which are kept from starting other programs. Firefox 147 to 163 only finds it if you have a `~/.mozilla` folder.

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

It can't approve anything for you. Paying, sending, deleting and typing passwords wait for you in the browser, even with **Permission** on Full Access. It can lower your spending and time limits, not raise them, and it sees only the tasks it started.

## 1Password

Off until you turn it on.

1. In the 1Password app, turn on **Settings › Developer › Integrate with 1Password SDKs**.
2. In TuffAgent, turn on **Settings › Logins and forms › 1Password** and type your account's name, as it appears at the top of 1Password's sidebar.
3. Press **Test**. 1Password asks whether to let `tuffagent` in.

When a task needs you signed in, TuffAgent asks which login to use, fills it in, submits it and enters the one-time code if the login has one. The model that runs the task never sees the password or code, and neither does an agent that started the task. You are asked for each site, once per task. With **Permission** on Full Access, your own tasks don't ask: TuffAgent picks the login and signs in. If a site has several, the model is given their usernames and titles to choose from. Tasks from other agents always ask. 1Password still has to be unlocked.

A login is used only on the websites saved in it, and it follows each website's autofill setting in 1Password. It doesn't create accounts, change passwords or use passkeys, and it can't read codes sent by text or email.

The 1Password app has to be installed the usual way. On Linux that means under `/opt/1Password`, from 1Password's package or archive, not as a Snap or Flatpak.

If you installed the companion before version 0.2.1, install it again.

## In scripts

```bash
tuffagent run "Which of my orders hasn't shipped?" --url https://shop.example/orders
```

The answer goes to standard output. `tuffagent help` lists the rest. If more than one browser is connected, the last one to connect is used; `--browser NAME` (or `TUFFAGENT_BROWSER`) picks another.

## Remove it

Turn the switch off, which also stops running tasks and gives the permission back. Then run `uninstall` with the same program your agent starts, for example on a Mac:

```bash
"$HOME/Library/Application Support/TuffAgent/bin/tuffagent" uninstall
```

## How it works

The browser starts `tuffagent` when the switch is on, and ends it when it goes off or the browser quits. It listens on a socket only your user account can open; there is no network port and nothing runs in the background otherwise. Pairing keeps out programs you didn't agree to. It can't protect you from malware already running under your account.

The rules it keeps are in [`docs/invariants/companion.md`](../docs/invariants/companion.md).

## Development

```bash
go test -C companion .
node scripts/check-companion.mjs
```

The second runs all of it in a throwaway browser profile with a scripted model and a stand-in for 1Password. The Tests workflow does both on macOS, Windows and Linux.
