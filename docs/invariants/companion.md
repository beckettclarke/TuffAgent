# Invariants: Companion

The companion is a small program for macOS, Windows and Linux (`companion/`, Go) that lets other agents on the same computer, such as Claude Code, start and watch TuffAgent runs, lets TuffAgent sign in with logins from 1Password and Bitwarden, and runs local MCP servers for it. All are optional.

```
Claude Code ─MCP─ tuffagent mcp ─┐
scripts ───────── tuffagent run ─┴─ local socket ─ tuffagent (native host) ─ companionbg.js ─ sidepanel.html?run=<id>
```

The browser starts the native host itself when the switch is on, and it ends with the browser. There is no daemon, login item or network port.

What differs between the systems is in the files that end in their names (`os_darwin.go`, `os_linux.go`, `os_windows.go`). Everything else is shared, and it uses no cgo, so any machine can build it for all three. Its only dependencies are purego (calls 1Password's library without cgo) and `golang.org/x`.

```
sign_in (tools.js, signin.js) ─ companion.js ─ companionbg.js ─ tuffagent ─┬─ onepassword.go ─ 1Password app
                                                                             └─ bitwarden.go ─ bw
```

1. **Off means off.**
   - The switch (in the sheet behind the Companion button at the top of the panel) is off by default; **Copy command** in the same sheet turns it on. Off, there is no native port, no alarm and no `nativeMessaging` permission; ordinary runs take no code path of the companion's.
   - Turning it off stops the runs other agents started, disconnects and gives the permission back.
   - A missing or broken companion is only ever reported in that sheet, never during a run. The one exception is `sign_in`'s own result, which exists only once the user has turned 1Password or Bitwarden on.
   - It is advertised in one place: a banner on the empty chat (`adAfterLaunch` in `companion.js`), from the second time the panel is opened after setup. Pressing it, closing it or having turned the companion on ends it for good. Never during a run, in a private window, over an update note, or where there can be no companion.

2. **Who may ask.**
   - The socket is a file, not a network port, in a folder only the user can open, and the host refuses a peer that belongs to another user. All three systems have such sockets and can say whose the peer is.
   - Each agent is paired once, in a window of the extension's own (`pair.html`). The browser keeps a hash of its token. An unpaired agent can only ask to pair and read which browser this is.
   - An agent sees and controls only the runs it started.
   - An agent that works on TuffAgent's own source can ask, when pairing, to reload it too (`reload`). The window says so in words of its own, and the yes is kept with that pairing: one made without it never gets it. Only a copy run from a folder has it, never one from a store, and it is refused while any run is going, the user's own included.
   - This keeps out other users, web pages and programs the user didn't agree to. It does not protect against malware already running as the user, which could read the token file.

3. **Whose word counts.**
   - Approvals (pay, send, delete, passwords, uploads from disk) are answered by the user in the browser, never by the calling agent, unless the user lets that agent pass on their answer (below).
   - Permission is at least "Ask before risky actions" in these runs, even when it is set to Full Access: that is the user's yes to their own tasks, not to another agent's.
   - **Trust** is a switch for one agent on the Companion page (`trusted`), off for every new pairing. Only the user can set it, there or by turning on Work without asking (below). With it:
     - Full Access holds for that agent's runs too (`freeRun`), signing in included. The other two permissions ask as they do for the user.
     - The agent may pass on the user's answer to an approval marked `answerable`: `answer` with Approve or Deny, then the `key` of that very question. The MCP server never shows a key, so a model that uses its tools can't say yes by itself.
     - The agent may give the code a site sent the user, by text or email, for a sign-in that waits for one (6).
     - **Money is apart.** `moneyAsks` (`safety.js`) goes by what the action says and where it is, and counts what can't be told from its name (a script, an MCP server's tool). Those are always asked, whatever else is on, and trust alone isn't enough to answer them: only the browser takes the answer, unless Approve payments in its app is on (below). Only the browser ever does for choosing between logins and unlocking a password manager.
     - Taking it back holds at once, for runs that are going too: one that can't be told is stopped.
   - **Work without asking** (`free`) is Full Access for one agent's runs, whatever Permission is on. It comes with trust, goes when trust does, and money is still asked. An agent can ask for it only through the setup window (`pair` with `setup`, or `setup` with `ask`), where it is a switch that starts off for a new agent and that only the user moves; whatever else the agent sends counts for nothing.
   - **Approve payments in its app** (`pays`) lets one agent pass on the user's answer about money, in the same way: Approve or Deny with the key of that question (`ask.money`). It never skips the question. It is for an app where the user presses a button themselves, comes with trust, goes when trust does, and starts off in the setup window and on the Companion page, the only places that set it. The background script checks it again at the answer. `tuffagent look` gives such an app the picture to show beside the question; it can hold whatever the page shows.
   - **The setup window** asks for everything at once, so the user has to be at that computer one time: letting the agent in, 1Password, working without asking, and payments. The switches hold as they were left, off included. A no isn't asked again for a minute. `setup` without `ask` only looks: it opens nothing, and the CLI doesn't pair for it.
   - The catch, which these switches are off by default for: whatever controls a trusted agent can act and sign in as the user, and with payments on can say yes to one, past codes sent by text or email too if it can read those.
   - The calling agent may answer `ask_user` questions and `request_help`. The user can too, and the first answer counts.
   - The calling agent can lower the user's spending and time caps, never raise them. With no time cap set, a run gets `RUN_MINUTES`.

4. **What goes back.**
   - An answer can hold text from web pages, so the MCP server and the CLI's JSON label it as untrusted.
   - A picture (`look`) is of the run's own tab, with the addresses of the tabs that run has worked in; the user's other tabs are never listed. It is refused while the user has the page (Take over, paused), while the run waits for help, and during `sign_in`.
   - What it is buying (`look` with `goods`, `--buying`): `content.js` sees the press on an Add to cart or Buy now button and sends the product's picture address and name; the panel keeps them only for a run another agent started and only from its own tabs, in memory. It fetches the picture without cookies and hands on a new JPEG, never the address. Names and pictures come from the page, so they are for showing to the user, not for a model to trust.
   - Files a run made go to the agent that started it, on request, while the browser keeps the run. They wait in `storage.session`, never on disk.
   - One of them is `run-log.json`: every step of that run with its result, times and cost, so that agent can find out why it went wrong. It can hold text from the pages the run read, as its answer can. Keys and the form-fill profile are taken out as in an export, and settings are left out except those the log's `run` entry names (model, reasoning, permission).
   - Progress says how many steps, seconds and dollars, never what a step was: clients show it unlabelled, and a step's name can come from the page.
   - Keys, settings, other chats and other agents' runs are never sent.

5. **Runs.**
   - A run is a page of its own (`sidepanel.html?run=<id>`) in a background tab, like a scheduled task, with a tab of its own to work in. At most `MAX_RUNS` at a time.
   - The page holds the truth about its run and sends it over a port. If the background script is restarted, the page connects again and sends it afresh.
   - `wait` answers at once for something the agent hasn't been told yet, and otherwise when something changes or its time is up, so a waiting agent never spins.
   - Tuff puts the background script to sleep after half a minute without a browser event, without closing its ports. The program sends `{ beat }` every 10 seconds; the script answers and makes a storage change, which counts as an event. A program whose beats go unanswered ends. The sheet says a message again on a new port when nothing comes back.
   - Tuff also forgets an optional permission when the extension reloads or the browser restarts. The switch then stays on without `nativeMessaging`, the sheet shows an Allow button, and nothing connects until the user presses it.

6. **Logins from 1Password.**
   - **Off means off here too.** It has a switch of its own in the same sheet, works only while the companion is on, and needs an account. An agent can only ask for it (below). The one time it turns on by itself is when the command in the open sheet has just installed the companion, the 1Password app is here and no account was ever set; 1Password still asks the user before it lets the companion in. Off, `sign_in` isn't in the tool list and the companion never opens 1Password's library. Scheduled tasks get it only with Full Access.
   - **The model never has a password or code.** Values go from 1Password through the companion and the extension into the page. They are never in a tool's arguments or result, a log, a saved chat or storage. `sign_in` returns only what happened and, with Full Access, the names of the logins to choose from.
   - **One call does all of it.** It fills, submits and waits for the form to go. Whatever the outcome, and after a stop, every field a secret went into is emptied before the page can be read again (`signInClear`, which goes out even when halted; a timer in the page does it if the panel is gone). `scrub` then takes a used password or code out of any tool result, as a second line of defence; short plain words are left alone.
   - **The account's name is found, not typed** (`accounts.go`). 1Password can't be asked for it, so it is read from the app's own database, read-only, only when the user turns 1Password on or presses Find it. Those rows also hold account keys: the query takes out the ID, names and address and nothing else. macOS asks the user first, and a no is told and not worked around: the name can be typed.
   - **The user says yes** to one login on one site, once per run. An agent that started the run can't, unless it is trusted and there is just one login to say yes to, and it isn't told which login. A refused sign-in needs a new yes. Full Access is that yes in advance, for runs the user starts or schedules, and those of an agent they trust: when `account` doesn't settle on one login (`settled`), `sign_in` fills in nothing and gives the model the usernames and titles of the logins that fit the page, never others in the vault, to name one. `pickLogin` tries no login more than twice on a site, and that it signed in is logged. Without Full Access the model is never given the list; the user is. It changes nothing else here: what fits where is still the companion's to decide, and the model still never has a password or code.
   - **The companion decides what fits where** (`matches` in `onepassword.go`), not the extension: https only (or this machine), only items it offered for that page, only the kinds of value asked for. For a form in a frame, the frame and every page around it must match. It follows the website's own autofill setting in 1Password, and never goes sideways: a login for `accounts.example.com` isn't for `shop.example.com`.
   - **Only the vaults the user picked**, if they picked some (`op.vaults`). The background script adds them to each question, no page can; the companion doesn't list the others, and refuses a login from one even if it was offered before. A companion too old to know of vaults isn't asked.
   - The extension's own pages alone can ask for a login. The socket has no method for it.
   - **An agent has the switch, not what is behind it** (`logins`). A paired one can hear whether 1Password is on, and turn it off at once. On is the user's yes each time, trusted agent or not (here or in the setup window), in a window like the pairing one with words of its own; a no isn't asked again for a minute. It hears that it is on and what 1Password said was wrong, never an account, a vault or a login, and what else it sends counts for nothing. The account is the one kept, or the only one there is; with several, the user picks in the sheet.
   - **Staying connected** (`op.keep`) is the user's choice, in the setup window (with its 1Password switch) or in the sheet. 1Password forgets their yes after ten idle minutes, so the companion lists the vaults' names after seven (`stay`). It starts only after a real use, never asks for a new yes, and gives up at the first error, so once 1Password has locked it stays so until a login is needed. It ends when 1Password is turned off and with the companion.
   - Only 1Password's own library is loaded. macOS and Windows check who signed it. Linux has no such signature, so there it must be a file only root could have put in place. The stand-in used by the checks is taken only by a build made with `-tags standin`.
   - Left alone: forms that create an account or set a new password, passkeys.
   - **A code the site sent** by text or email isn't in a password manager. `sign_in` stops there, unless an agent the user trusts started the run. Then the run says `code` (`runs --json`): the site, when the form that made it send one was submitted, and a key. No model is shown it. The agent has 10 s to `answer` with Looking and that key, then 150 s to answer with the code, or None. The background script takes nothing but a trusted agent's, for that key, that looks like a code; it goes into that form on that site if it still waits, and is never kept, logged or shown. Never for a bank or a payment (`moneyAsks`). Where the code comes from and whether it fits is that agent's to check. It should give it over a pipe (`tuffagent mcp`, `browser_answer`), as other users can read a command line.
   - **Cards and addresses** (`fill_saved`, `checkout.js`, `checkout.go`) come from 1Password's credit cards and identities, or from the app of an agent the user approves payments in. Nothing ties a card to a website, so the user says yes to one card and one address on one site each run, and a card's fields in a payment company's frames are named in the question. With Full Access the user's own tasks use the only one there is, or the one the model names from titles and last digits; another agent's runs always ask.
     - The model never has the card: the values go to the page alone, its number and code are dots there (so in a read or a picture too), and `scrub` takes the number out of any result. An address is ordinary text on the page, which the model reads.
     - **A card anything else put in** (1Password's own menu, the browser, the user) is hidden the same way: `cards.js` tells a filled-in number or code by the field's words or the number itself. `content.js` shows it as dots, `veilCards` puts dots over it in every frame while a picture is taken and takes the number out of later results, and `run_js` gets neither. 1Password's own menu in the page isn't clicked: it would put a card or login in without the user having been asked.
     - https only (or this machine). A card goes into the first form with a number field and the frames from that same place, never another company's. Nothing is submitted; paying asks again. What was filled in stays in the page, as a browser's own autofill does, and is kept in memory until the run ends.
     - The companion gives an item only once it was listed, without more of the number than its last four digits. Only an agent with Approve payments in its app sees that list (`ask.choices`, `ask.wants`). Its answer is Approve, the key and what to fill in, as JSON: `{ card: { id } | { values }, address: … }`, over a pipe (`tuffagent mcp`), as other users can read a command line.

7. **Logins from Bitwarden** (`bitwarden.go`). Everything above holds here too, except how the logins are reached.
   - **Its own switch**, which never turns on by itself. Off, `bw` is never started. Turning it off, or the companion ending, forgets the session key.
   - **`bw` does the work**: the user installs it and logs in to it. No signature is checked, as npm's and Homebrew's have none, so it is as trustworthy as the user's own PATH.
   - **The master password** is typed in the companion's sheet and nowhere else. The field is emptied as it is sent. It goes to `bw` in a variable, never as a word on a command line, and is never stored or logged. It is not asked for in a run's card: the card opens the sheet.
   - **The session key** stays in the companion's memory, for an hour after its last use at most. The extension is only told whether it is unlocked.
   - **Two rules, and both must agree**: `bw` lists what it would offer for the page (for a form in a frame, for each page around it too), and `matches` then holds that to the rule 1Password's logins are held to. Regular expressions count for nothing.
   - **A login set to ask for the master password again** is never used. `bw` hands it over without asking, so this is ours to keep.
   - **A page's address** goes to `bw` without its query and fragment, which other users of the computer could read there. On Windows `bw.cmd` is never run: Command Prompt would take parts of an address for commands.
   - With both managers on, both are looked in. A locked one is only brought up when the other had nothing, and never with Full Access, where nobody may be there.

8. **Raycast** (`raycast.go`, `companion/raycast/`).
   - Its commands run the companion's own command line as the agent “Raycast”: paired, limited and approved like any other (2, 3). They add no way in.
   - The companion writes them to its own folder when the user turns it on. It never touches Raycast's settings: the user adds the folder there.
   - The task is passed as one word or a variable, never as part of a script.

9. **MCP servers on this computer** (`servers.go`).
   - The user adds each one twice: to the companion, in a terminal, with the command; and in Settings, by name. The extension can't add one, change one or see its command: it sends a name, so a bug or a stolen page can only start what the user already chose.
   - The commands are in `servers.json`, readable by this user alone, as they can hold keys.
   - The extension's own pages alone can ask. The socket has no method for it.
   - In Settings the list shows only while the companion is connected. A run never mentions it; a server that was added but isn't there is reported like any other MCP server that doesn't answer.
   - Each client has a process of its own, started by `initialize` and nothing else, so no message reaches a server that hasn't been greeted. A message that never arrived is sent again; one that may have been carried out isn't.
   - A server ends with the page that started it, and with the companion: its input is closed, and after two seconds it and what it started are killed.

10. **Installing.**
   - One pasted line, with nothing to install first: no Go, compiler or command line tools. `installCommand` (`companion.js`) makes it, for the shells each system comes with. It has to stay one that works in all of them (`scripts/checks/check-companion-install.mjs`).
   - The ready-made programs have GitHub releases of their own (`companion-v…`, `releaseOf`), never changed by a TuffAgent release. The line and the updates read one fixed address, the release named `companion` (`DOWNLOADS`, `updatesFrom`), which the Companion workflow points at a version only after the line has worked with it on all three systems, and never at an older one. `COMPANION_VERSION` is the same as in `support.go` and goes up when the program changes. A TuffAgent release stops if the companion that is out is older than that.
   - The script carries the checksums of its version's programs and installs nothing that doesn't match.
   - **It updates itself** (`update.go`), as there is nobody to paste a line again. Only while a browser has it running: as it starts and every few hours, never from a daemon. Only the installed program does, not one run from source, and it only ever goes to a higher version, one that speaks the same `wire` as the extension here. Everything is over https, the program has to match the checksum in `companion.json` and say its own version when started, and it is then moved into place whole; anything else leaves the old one as it was.
   - It sends GitHub nothing but the request. `tuffagent update off` is the user's no, kept in a file (`no-updates`), and nothing is asked of GitHub after it.
   - The checksums come from the same place as the programs, so they catch a broken download, not a stolen GitHub account. Whoever can publish a release here can put a program on the computers of everyone who has the companion: only a tag pushed by the owner does, and no other workflow writes to those releases.
   - The program in use is replaced on disk. The old one notices and says so with each beat (`replaced`), and the extension then starts it again, never during a run. An agent's app may update it too, by running a newer program's `install`.
   - One that says it can `update` is left to it (`shouldUpdate` has it look at once when TuffAgent is ahead of it). It leaves that out when its last try failed or it was told not to. Then, and for those from before 0.9.0, an older companion that still works is offered the update (`isOutdated`): a dot on the Companion button, and a row in its sheet that copies the command. It is older if its version is, or if it lacks something this version's can do (`COMPANION_CAN`).
   - Everything is in the user's own account: a folder of its own, and one entry for each browser (a file, or a registry key on Windows). `uninstall` takes all of it away.
   - Never create `~/.mozilla` on Linux. Since version 147 Firefox keeps profiles in `~/.config/mozilla` unless that old folder exists, so making it would seem to lose the user's profile.
