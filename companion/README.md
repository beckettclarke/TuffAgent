# TuffAgent companion

Optional, for macOS, Windows and Linux. Lets other agents on your computer, such as Claude Code, give TuffAgent tasks in your own browser, follow them, and answer its questions. It can also let TuffAgent sign in with your [1Password](#1password) or [Bitwarden](#bitwarden) logins, be used from [Raycast](#raycast), and use MCP servers that run on your computer. TuffAgent works the same without it.

## Set up

1. Press the **Companion** button at the top of TuffAgent, then **Copy command**. If the browser asks whether TuffAgent may talk to other programs, allow it.
2. Paste the command into Terminal (PowerShell on Windows) and press Enter.

That is all: TuffAgent connects in a few seconds, and sets up [1Password](#1password) too if you have it. The command downloads a ready-made program from GitHub, checks it, and puts it in your own account. It needs no administrator rights and nothing else installed.

With TuffAgent from the Chrome Web Store or Firefox Add-ons, this is the whole command:

```bash
curl -fsSL https://github.com/beckettclarke/TuffAgent/releases/download/companion/install.sh | sh   # macOS and Linux
powershell -c "irm https://github.com/beckettclarke/TuffAgent/releases/download/companion/install.ps1 | iex"   # Windows
```

Any other copy, such as one from Edge Add-ons or loaded from a folder, has an ID the companion has to be told. The command on the Companion page has it in.

To let Claude Code give TuffAgent tasks, run the line the command prints at the end. It has the place the program was put:

| | |
| --- | --- |
| macOS | `~/Library/Application Support/TuffAgent/bin/tuffagent` |
| Windows | `%LOCALAPPDATA%\TuffAgent\bin\tuffagent.exe` |
| Linux | `~/.local/share/tuffagent/bin/tuffagent` |

It updates itself. While your browser is open it looks for a newer version on GitHub a few times a day, checks it, and changes to it once no task is running. `tuffagent update` does it now, `tuffagent update off` stops it doing so by itself, and `tuffagent update on` starts that again. If it can't update itself, the Companion page shows the command to do it with.

It sets itself up in the browsers you have: Chrome, Edge, Brave, Vivaldi, Opera, Chromium and Firefox, and on a Mac also Tuff and Arc. If you add a browser later, run the command again from there.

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
| `browser_look` | See the page a working task is on, and the tabs it has open |
| `browser_file` | Read a file the task made, such as a table or a saved screenshot |
| `browser_control` | Pause, resume or stop a task |

Stopping an agent while it waits in `browser_run` stops the task too. Stopping it in `browser_wait` leaves the task running.

Each task runs in a background tab with TuffAgent's own model and is saved in History. Up to three run at once.

It can't approve anything for you. Paying, sending, deleting and typing passwords wait for you in the browser, even with **Permission** on Full Access. It can lower your spending and time limits, not raise them, and it sees only the tasks it started: a picture shows the task's own page, not your other tabs, and never while you have the page or it is signing in.

### Trusting an agent

For an agent of your own, open it on the Companion page and turn on **Trust it**. Its tasks then follow your **Permission** setting as your own do: on Full Access they send, delete and sign in without asking. On the other settings the agent can pass on your answer, with `tuffagent answer RUN Approve KEY` (or `Deny`), where the key is `ask.key` in `tuffagent runs --json`. Anything about money still asks, and only you can answer that, in the browser.

It is off for every agent until you turn it on. Whatever controls an agent you trust can act and sign in as you, so keep it for one you would give your own browser to.

**Work without asking**, below it, does the same for that one agent whatever your Permission is, so your own tasks can go on asking. Paying still asks. An app that needs all of this can ask for it once, in one window with a switch for 1Password and one for working without asking: `tuffagent setup ask`. `tuffagent setup` says how far it is without opening anything, and `tuffagent setup check` tries 1Password.

**Approve payments in its app**, below that, is for an app where you press the button yourself, such as TuffAssistant on your phone. It still asks you every time, there instead of here. Don't turn it on for an agent that works by itself: it could say yes for you. `tuffagent look ID --out PATH` saves a picture of the page such an app can show you, and with `--buying` the product pictures of what the task put in a cart.

## 1Password

If the 1Password app is on your computer when you install the companion, TuffAgent finds your account and turns this on. You can also turn it on or off yourself on the Companion page.

1. If your Mac asks whether your browser may use data from other apps, allow it: that is how the account's name is found. If you don't, type the name yourself, as it appears at the top of 1Password's sidebar.
2. In the 1Password app, turn on **Settings › Developer › Integrate with 1Password SDKs**. 1Password lets no other program do this for you. TuffAgent goes on by itself once it is on.
3. 1Password asks whether to let `tuffagent` in.

When a task needs you signed in, TuffAgent asks which login to use, fills it in, submits it and enters the one-time code if the login has one. The model that runs the task never sees the password or code, and neither does an agent that started the task. You are asked for each site, once per task. With **Permission** on Full Access, your own tasks don't ask: TuffAgent picks the login and signs in. If a site has several, the model is given their usernames and titles to choose from. Tasks from other agents always ask, unless you [trust](#trusting-an-agent) the agent. 1Password still has to be unlocked.

An agent you allowed can turn this off, and ask to turn it on: a window in your browser asks you first. That is `tuffagent logins on`, for an app that shows the switch when you aren't at this computer. The agent hears only whether it is on, never which account or logins you have.

TuffAgent can be kept to some of your vaults: after **Test**, open **Uses every vault** and untick the others. 1Password lets go after ten minutes without use and asks you again. With **Stay connected** on, the companion checks in with it every few minutes, so your yes lasts until 1Password locks or your browser closes. The catch: TuffAgent can use your logins for all of that time. **Use another account** switches between accounts.

A login is used only on the websites saved in it, and it follows each website's autofill setting in 1Password. It doesn't create accounts, change passwords or use passkeys, and it can't read codes sent by text or email.

At a checkout, TuffAgent can also fill in a credit card and an identity's address you keep in 1Password. It asks which ones for each site, never shows the card to the model, and paying asks you again. An app you let approve payments can fill in ones you saved there instead.

The 1Password app has to be installed the usual way. On Linux that means under `/opt/1Password`, from 1Password's package or archive, not as a Snap or Flatpak.

## Bitwarden

This uses `bw`, Bitwarden's own command-line tool.

1. [Install it](https://bitwarden.com/help/cli/#download-and-install), for example with `npm install -g @bitwarden/cli`, and run `bw login` in a terminal. For a server of your own, run `bw config server https://…` first.
2. Turn on **Bitwarden** on the Companion page and unlock it: with your master password, or with your fingerprint if the Bitwarden app is set up to unlock its command-line tool.

From there it works as [1Password](#1password) does: TuffAgent asks which login to use, fills it in and enters the code, and the model never sees either. If Bitwarden is locked when a task needs it, TuffAgent asks you to unlock it. With both password managers on, it looks in both.

It stays unlocked until you quit the browser, press **Lock now** or leave it unused for an hour. Your master password goes to `bw` and isn't kept. Unlocking `bw` in a terminal, or here, locks it in the other place: it has one key at a time.

A login is used on the websites saved in it and their subdomains, and it follows each website's match detection, with these differences:

- A login for `accounts.example.com` isn't used on `shop.example.com`, which Bitwarden itself would allow.
- **Regular expression** matches aren't used.
- **Exact** and **Starts with** matches that include a `?` aren't found: the part of a page's address after it can be private, so `bw` isn't given it.
- Logins set to ask for the master password again are left for you to fill in.

One-time codes need whatever plan Bitwarden asks for them.

## Raycast

For macOS and Windows. Turn on **Raycast** on the Companion page, or run `tuffagent raycast`. That makes a folder of commands; in Raycast's settings, under **Script Commands**, press **Add Script Directory** and choose it.

| Command | |
| --- | --- |
| Run Browser Task | Starts a task, on a page if you give one, and shows its progress and answer |
| Show Browser Tasks | The tasks you started from Raycast |
| Stop Browser Tasks | Stops them all |

The first time, a window in your browser asks whether to allow Raycast. When a task asks you something, answer it in the browser. Everything else is as for [other agents](#what-an-agent-can-do).

With Raycast Pro, its AI can use TuffAgent as well: run **Import MCP Servers** in Raycast and choose `mcp.json` in the same folder.

On Windows, Raycast runs these with PowerShell, which may first have to be allowed to run scripts: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

## MCP servers on this computer

TuffAgent can use MCP servers that are programs, like the ones other agents start. Tell the companion what to run, in a terminal:

```bash
tuffagent server add files -- npx -y @modelcontextprotocol/server-filesystem ~/Documents
tuffagent server add notes --env API_KEY=… -- uvx some-mcp-server
```

Then add it in TuffAgent, under **Settings › Connectors › MCP servers**, which shows the command with the companion's full path. `server list` and `server remove NAME` do what they say.

The command stays in the companion's own folder, in a file only you can read. TuffAgent asks for a server by name and can't change or see what it runs, and other agents can't use this at all. A server runs as you, with everything your account can do, so add only ones you trust. It starts when a task needs it and ends when TuffAgent's page closes.

## In scripts

```bash
tuffagent run "Which of my orders hasn't shipped?" --url https://shop.example/orders
```

The answer goes to standard output. `tuffagent file RUN NAME --out PATH` saves a file the task made; each run also has `run-log.json`, what it did step by step. `tuffagent help` lists the rest. If more than one browser is connected, the last one to connect is used; `--browser NAME` (or `TUFFAGENT_BROWSER`) picks another.

## Remove it

Turn the switch off, which also stops running tasks and gives the permission back. If you added the folder of commands to Raycast, remove it in its settings. Then run `uninstall` with the same program your agent starts, for example on a Mac:

```bash
"$HOME/Library/Application Support/TuffAgent/bin/tuffagent" uninstall
```

## How it works

The browser starts `tuffagent` when the switch is on, and ends it when it goes off or the browser quits. It listens on a socket only your user account can open; there is no network port and nothing runs in the background otherwise. Pairing keeps out programs you didn't agree to. It can't protect you from malware already running under your account.

The rules it keeps are in [`docs/invariants/companion.md`](../docs/invariants/companion.md).

## Development

It is written in [Go](https://go.dev/dl/). To try a change, build and install it from a copy of this repository, or without one. It stays until a version with a higher number is released:

```bash
go run -C companion . install --extension <your extension's ID>
go run github.com/beckettclarke/TuffAgent/companion@main install --extension <your extension's ID>
```

The checks:

```bash
go test -C companion .
node scripts/checks/check-companion.mjs
node scripts/checks/check-companion-install.mjs
```

The second runs all of it in a throwaway browser profile with a scripted model and stand-ins for 1Password and Bitwarden, and the third runs the install command in your system's shells. The Tests workflow does all three on macOS, Windows and Linux.

### Releasing it

It has releases of its own, apart from TuffAgent's. Its version is in `support.go` and, the same, as `COMPANION_VERSION` in [`src/agent/companion.js`](../src/agent/companion.js); both go up when the program changes. When it learns to do something new, add that to `can` in `host.go` and to `COMPANION_CAN`.

To release what is on `main`:

```bash
git tag companion-v0.9.0 && git push origin companion-v0.9.0
```

The [Companion workflow](../.github/workflows/companion.yml) builds it for every system, puts it in a release named after the tag, and runs the install command on macOS, Windows and Linux. Only then does it point the release named `companion` at it. That one has a fixed address, which the install command and the updates read, so this is the moment everyone gets it: new installs at once, installed ones within hours.

Release it before a TuffAgent that needs it. The Release workflow stops if the companion that is out is older than `COMPANION_VERSION`.
