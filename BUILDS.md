# Builds

One entry per lettered build between public releases, newest first; see [`AGENTS.md`](AGENTS.md). Internal only: users read [`CHANGELOG.md`](CHANGELOG.md), which gets one entry per release. Changes that can affect benchmark speed or accuracy go under **Agent behaviour**.

## 1.39.0dn (2027-01-02)

From a Scratch run (1.39.0dm, DeepSeek V4.1 Flash, low) that was asked for a calculator and had no arithmetic in it after 219 model calls, 16:16 and $0.14. 29 of those calls were screenshots after a click that gave no picture, 8 inputs were refused on an old view, 8 drags started on empty background, and 22 were `run_js` although the user had said not to read site code. No site pack and nothing of Scratch's own model is used: it all works from pictures and mouse input.

Measured by hand, not by a model: the same calculator, built on Scratch's own editor in Chrome through these tools with points read off the pictures, took 14 tool calls and gave 12 × 4 = 48. **No model run has been made on this build yet.** Unit tests and all 16 Chrome fixture suites passed. Not tried in Tuff or Firefox.

### Agent behaviour
- A block dragged in an SVG block editor comes in level from the right (`sideways`, `SIDE`). On a straight line the editor opened a gap at each joint on the way, which moved the target: 4 of 4 blocks aimed into an “if” landed above it, and 4 of 4 land inside now.
- While the model works by eye on a drawing, a click, key or batch without a picture brings one, taken once the drawing stands still (`EYES`: until 4 calls without a look or an aimed input).
- In a batch on a drawing, aimed steps may follow typing, keys and a picked menu option (`onDrawing`, `PICKED`). It stops after a drag that picked nothing up.
- A note on building many blocks from one picture, at the first single drag in a block editor and once more after four (`BlockHint`, about 1,100 characters).
- `run_js` is left out of a run whose request says not to read, use or run code (`rulesOutCode`).

### Fixed
- Blocks more than 12 levels deep in a stack weren't taken for part of the drawing (`surfaceOf`).
- A drag in a block editor says when nothing was picked up, what a block was taken off, how many came with it, and when it was deleted. It used to say “the drawing lost 4 lines”.

## 1.39.0dm (2027-01-01)

Unit tests, `check-secrets.mjs`, `check-ask.mjs` and `check-takeover.mjs` passed in Chrome on macOS. Not tried in Tuff or Firefox. What a run does is unchanged, so no benchmark was run.

### Changed
- The card that asks for a secret is smaller and plainer: the site's icon and address, "The AI can't see what you type", each secret's name inside its box, and Skip and Continue in one row. Stop is beside Take over while it is open. The model's reason is no longer on the card, only in the notification.

## 1.39.0dl (2027-01-01)

From a Scratch run (1.39.0dj, DeepSeek V4.1 Flash) that spent 23 of its 86 model calls dragging a round `+` block at a slot that only takes hexagonal ones. Tried with real mouse input on Scratch's own editor in Chrome. Unit tests and the fixtures passed in Chrome, and as page scripts in Firefox, except `dynamic.html`: three "ran out of time" checks there, and `infinite feed` in Firefox, fail the same way on 1.39.0dk on a busy Mac. The Firefox gate's extension part didn't start (it looks for `compat.js` at its old path). Not tried in Tuff. No benchmark was run.

### Agent behaviour
- A drag in an SVG block editor (Scratch, Blockly) says what the block attached to ("now attached to “ask … and wait”"), or that it was dropped on a block without attaching. Read from how the page nests the blocks (`dropSpot` in `content.js`).
- Every third drop of the same item on the same spot (within 16 px, in 5 minutes) in an SVG drawing adds a note that the spot may not take it (`DROPS`).
- The `run_js` note counts only calls that failed or repeated an answer since the last edit (`ScriptLoop`), and comes after 5 of them. It used to count every call and come after 10: on that run it said to stop just before the scripts that solved it. Replayed on its log, the new count stays at 3.

## 1.39.0dk (2027-01-01)

Unit tests, the companion's Go tests, `check-companion-install.mjs` and all nine parts of `check-companion.mjs` passed in Chrome on macOS. Updating itself and the install command passed on Windows and Linux in the Tests workflow before the files were renamed. The Chrome fixtures weren't run. Not tried in Tuff or Firefox, and the changed Release workflow hasn't run yet. What a run does for its task is unchanged, so no benchmark was run.

### Changed
- The companion is in TuffAgent's own GitHub release again, beside the zips, and not in releases of its own as in 1.39.0di. The install command and the updates read GitHub's latest release, which a release becomes only once the companion in it was installed on all three systems. Its files are now called `companion-macos-arm64` and so on.

### Fixed
- On Windows, the companion didn't notice an update it made in its first ten seconds, and went on as the old one.

## 1.39.0dj (2027-01-01)

Unit tests, all 16 Chrome fixture suites, `check-ask.mjs`, `check-takeover.mjs` and the new `check-secrets.mjs` passed in Chrome on macOS. Not tried in Tuff or Firefox, on Spotify's own dashboard, or with a page's Copy button and the system clipboard. No benchmark was run.

### Agent behaviour
- Keys, tokens and passwords on a page reach the model as `{{secret:name}}`, and are covered in pictures. `type` and `paste` put the real value in; other tools refuse the placeholder. Found by known formats or by the label beside them (`TuffSecrets.find`): no false alarms in 3,754 texts from past bench runs, 0.4 ms per 10,000 characters.
- A secret going into another site than its own asks first, once a run for each. Full Access only notes it.
- New tool `ask_secret` (711 characters), in every run but scheduled ones. It waits for the user with Full Access too.
- `run_js` is refused while a field holds a secret typed by placeholder. None is typed into Google Docs, Sheets, Slides or Canva, which draw their text.
- `clipboard` copy on a password field gives a placeholder, where it gave the password.

### Added
- A private card for giving the agent a password, key or code.

## 1.39.0di (2027-01-01)

Unit tests, the companion's Go tests, `check-companion-install.mjs` and all nine parts of `check-companion.mjs` passed in Chrome on macOS, with the companion updating itself in the `survive` part. The Chrome fixtures weren't run, as nothing in a page changed. Not tried in Tuff or Firefox. What a run does for its task is unchanged, so no benchmark was run.

### Added
- The companion (0.9.0) updates itself: it looks on GitHub as the browser starts it and every six hours, checks the download, puts it in place, and the extension changes to it when no run is going. `tuffagent update` does it now; `update off` stops it. The program grew from 4.4 to 7.5 MB, for the https client.

### Changed
- The companion has GitHub releases of its own (`companion-v…` tags, the Companion workflow), apart from TuffAgent's. The install command always takes the newest, from one fixed address, and has no ID in it for the Chrome Web Store's and Firefox's TuffAgent.
- A build between releases gives that same command for an update, in place of one that builds from a copy of the source.

### Fixed
- The install command had nothing to download: the ready-made companion was only to come with the next TuffAgent release. It works from the first `companion-v…` tag on.

## 1.39.0dh (2027-01-01)

Unit tests and all the Chrome fixtures passed. `check-plan.mjs` passed at 320, 364 and 400 px (81 checks each), and so did `check-two-panels.mjs`, `check-switch-model.mjs` and `check-takeover.mjs`. Not tried in Tuff or Firefox. What a run does is unchanged, so no benchmark was run.

### Added
- **Settings › Appearance › Chat totals** shows or hides the line under the message box with time, tokens, cost and context (`totals`: `auto`, `show` or `hide`).

### Changed
- That line is hidden by default on a TuffAgent plan, and still shown with the user's own key. Credits left still show there on a new chat and when they run low.

## 1.39.0dg (2027-01-01)

Unit tests passed. `check-plan.mjs` passed at 320, 364 and 400 px (71 checks each). `fixture.html` passed all 119 checks, `headingWait` included, and `check-takeover.mjs` and `check-two-panels.mjs` pass again. Not tried in Tuff or Firefox. What a run does is unchanged, so no benchmark was run.

### Added
- **Account › Manage on the web** opens account.gettuff.app.

### Fixed
- Checks only, nothing in the extension: `headingWait` expected a shorter wait than the code makes, `check-takeover.mjs` aimed at where the pill was before Chrome's debugging bar moved it, `check-two-panels.mjs` had an old path, and `check-switch-model.mjs` cleared storage under a panel still saving. A fixture page that crashes no longer stops the ones after it.

## 1.39.0df (2026-12-31)

So TuffAssistant can keep the companion up to date without the user. Unit tests, the companion's Go tests and all nine parts of `check-companion.mjs` passed in Chrome on macOS, with a companion replaced during a run in the `pairing` part. The Chrome fixtures weren't run again, as nothing in a page changed. Not tried in Tuff or Firefox. What a run does for its task is unchanged, so no benchmark was run.

### Changed
- The companion (0.8.1) notices when its program was replaced, and the extension then starts the new one once no run is going. Before, that only happened with the Companion page open.

## 1.39.0de (2026-12-31)

A card in a page's fields was only hidden from the model when `fill_saved` had put it there. Unit tests and all nine parts of `check-companion.mjs` passed in Chrome on macOS, with a card filled in by something else in the `checkout` part. The Chrome fixtures passed all but the known `headingWait` check. Not tried in Tuff or Firefox, or with the real 1Password extension. No benchmark was run.

### Agent behaviour
- A filled-in card number or security code reads as `•••` whoever put it there, is dots in every picture, and is taken out of what scripts return. Each picture and each `run_js` makes two more short calls into the page.
- 1Password's own menu in the page isn't clicked. The result points to `fill_saved`, `sign_in` and `request_help`.

## 1.39.0dd (2026-12-31)

Seen in Tuff at a shop's checkout. Reproduced and fixed in a WebKit view running the real page script, not yet in Tuff itself or at that shop. Unit tests passed. The Chrome fixtures passed all but the known `headingWait` check. `check-takeover.mjs` fails its three trusted-click checks with and without this change. Not tried in Firefox. No benchmark was run.

### Fixed
- On a site whose security policy bans inline styles, WebKit dropped the overlay's styles, so the pill's logo covered the page and the glow, cursor and buttons lost their look. The overlay and the element picker now use an adopted stylesheet (`fillRoot` in `content.js`), which the policy doesn't touch.

## 1.39.0dc (2026-12-31)

So TuffAssistant can show the product itself beside a payment, not the checkout page. Unit tests, the companion's Go tests and all nine parts of `check-companion.mjs` passed in Chrome on macOS, with the product pictures checked in the `checkout` part. The Chrome fixtures passed all but the known `headingWait` check. Not tried in Tuff or Firefox, or at a real shop. What a run does for its task is unchanged, so no benchmark was run.

### Added
- The companion (0.8.0) has `tuffagent look ID --buying --out PATH`: the picture and name of what a run put in a cart, taken from the product's page when Add to cart is pressed. Several things come side by side, and ones no longer in the order are left out. Only for runs an agent started; nothing is kept after the run.

## 1.39.0db (2026-12-31)

So a checkout can be approved and paid from TuffAssistant on a phone. Unit tests, the companion's Go tests and all nine parts of `check-companion.mjs` passed in Chrome on macOS, the new `checkout` part among them. The Chrome fixtures passed all but the known `headingWait` check. Not tried in Tuff or Firefox, at a real shop, or with real cards in the 1Password app. No benchmark was run.

### Agent behaviour
- `fill_saved`, offered only while 1Password is on or an agent's app may approve payments: fills in the user's card and address at a checkout. The user picks them once per site and run. The card's number and code are dots on the page and never reach the model; the address is ordinary text. It submits nothing. Nothing changes for runs without either.

### Added
- **Approve payments in its app**, a switch for one agent on the Companion page and in the setup window, off by default: the user's yes to a payment can come from that app. It is still asked every time, and never answered by trust or Work without asking.
- The companion (0.7.0) has `tuffagent look ID --out PATH`, a picture of a run's page to show beside the question, and reads credit cards and identities from 1Password.

## 1.39.0da (2026-12-31)

So TuffAssistant can be set up once instead of a window at a time. Other agents' runs and the user's own are unchanged, so no benchmark was run. Unit tests, the companion's Go tests, all eight parts of `check-companion.mjs` and `check-companion-install.mjs` passed in Chrome on macOS. Not tried in Firefox or Tuff, or with the real 1Password app, so staying connected past ten minutes is only tested against the stand-in.

### Added
- One window for everything an agent needs (`tuffagent setup ask`): letting it in, 1Password, and working without asking, which starts off. `tuffagent setup` says how far it is and opens nothing; `setup check` tries 1Password.
- **Work without asking** for one agent, also on the Companion page: Full Access for its tasks alone, whatever Permission is on. Paying still asks. It comes with trust and goes with it.
- **Stay connected** for 1Password: the companion (0.6.0) checks in after seven idle minutes, so the user's yes lasts until 1Password locks. It never asks for a new yes by itself.

## 1.39.0cz (2026-12-31)

For TuffAssistant's Access page, so 1Password can be switched there. Nothing a run does changes, so no benchmark was run. Unit tests, the companion's Go tests, all eight parts of `check-companion.mjs` and `check-companion-install.mjs` passed in Chrome on macOS. Not tried in Firefox or Tuff, or with the real 1Password app.

### Added
- The companion (0.5.0) has `tuffagent logins [on | off]`: a paired agent can hear whether 1Password is on, turn it off at once, and ask to turn it on. On asks the user each time, in the pairing window with words of its own. The agent never hears the account, a vault or a login.

## 1.39.0cy (2026-12-31)

From a 40-task Browser Gauntlet run on 1.39.0cw (34 of 40, 11:00) that got dearer with every turn. Unit tests passed. The Chrome fixtures passed all but the known `headingWait` check. A scripted replay on four of the gauntlet's own pages passed: Drawing desk was graded completely right, and Stockroom's confirm step, which the same script misses on 1.39.0cx, was answered. The out-of-date Patchbay view did not come up in that replay on either build, so that fix is checked by fixtures only. No model run was made, so the score and speed are not measured. Not tried in Firefox.

### Agent behaviour
- The oldest steps of a long run are left out of each request, call and result together (`DROP_GAP` 20, `DROP_STEP` 40, tighter when the window runs out), from about 130 results on. One line stands in for them. The user's messages, the agent's own words, checklists, answers from the user, output files, context files and structured document reads stay. Replayed on the logged run (tokens estimated): the last request goes from about 116,000 to 60,000 tokens and input cost falls 14% to 26% by host, with as many cache rewrites as before.
- A canvas that slides or zooms in is captured once it has come to rest (`SURFACE_SETTLE_MS` 800 at most; nothing is waited for when nothing moves).
- A refused out-of-date crop is answered with a fresh crop of the same canvas (`sameCrop`), not the whole page.
- Three or more controls with one name: one that comes before its row's text says the row in page reads ("Star" in an inbox), and a click on any repeated control says which row it was in.
- A batch stops when a step opens a dialog over the page and the next step aims outside it (`dialogGate`).
- System prompt: a cart, itinerary or draft is not a booking; read the fresh view's counts and labels after canvas input. Five other lines were shortened to make room.

### Added
- `drag_paths` takes `via`, up to 60 bends (`VIA_MAX`), to draw or trace one stroke.

## 1.39.0cx (2026-12-31)

Unit tests passed. The new `check-switch-model.mjs` passed (it failed before the fix, with the reported error), as did `check-plan.mjs`, `check-ask.mjs` and `check-warmup.mjs`. The Chrome fixtures passed all but the known `headingWait` check. `check-takeover.mjs` fails three trusted-click checks and `check-two-panels.mjs` stops on an old path to `shared.js`, both the same without this change. `check-companion.mjs` was not run (no Go here). Not tried against the real providers or in Firefox. No benchmark was run.

### Agent behaviour
- A main model picked while a run works or waits at a cap is taken up between two requests, with its provider, key and price (`followMain`). The host router and the first-token times of the last model are dropped. Nothing changes for a run whose model isn't changed.

### Fixed
- Picking a model on another provider mid-run sent its name to the provider the run started on, and the run ended with "fast is not a valid model ID". It now goes on with the new model, and the chat says so.
- Picking another model on the same provider mid-run kept the last one's price and hosts.
- Copied diagnostics show when the model was changed.

## 1.39.0cw (2026-12-30)

Unit tests passed. `check-companion.mjs` passed in all eight parts, with new checks for codes. Not tried on a real site, in Tuff, or in Firefox. The companion program is unchanged. No benchmark was run.

### Agent behaviour
- `sign_in`, only in a run started by an agent the user trusts: at a code the site sent, or one the login doesn't have, it waits up to 10 s for that agent to say it is looking (`CODE_ASK_MS`), then up to 150 s for the code (`CODE_MS`). Without one it goes on as before. Never on a bank or payment site. Nothing changes for the user's own tasks or other agents'.

### Added
- A trusted agent can give the code a site sent by text or email. `runs --json` shows it the site, the time and a key (`code`), and no model sees the code.

## 1.39.0cv (2026-12-30)

Unit tests passed. `check-companion.mjs` passed in all eight parts, with a new one for trust. The Chrome fixtures passed all but the known `headingWait` check. Not tried in Tuff with the real 1Password, or in Firefox. The companion program is unchanged. No benchmark was run.

### Agent behaviour
- Tasks from an agent the user trusts, with Permission on Full Access: actions that would ask are approved by themselves, and `sign_in` picks a login as in the user's own tasks. The run's mode stays `risky`, so every action is still looked at, and `moneyAsks` (`safety.js`) still asks about paying, scripts and MCP tools. `runNote` then says the user approves payments only. Nothing changes for the user's own tasks or other agents'.

### Added
- **Companion › Agents › Trust it**: a switch for each agent, off by default, that only the user can set. A trusted agent can pass on the user's Approve or Deny for one question, by its key, never about money. Turning it off holds at once.
- An agent is told when a password manager has kept its task waiting for 4 s (`vault` in `runs --json`), so that it can tell the user to unlock it.

## 1.39.0cu (2026-12-30)

Unit tests passed. `check-plan.mjs` passed at 320, 364 and 400 px (70 checks each), with a model added, chosen and taken away on its stand-in server. The Chrome fixtures passed all but the known `headingWait` check. Not tried against the real server, in Tuff or in Firefox. No benchmark was run.

Also has "Let the user trust an agent" (aaa3016), committed without a letter of its own.

### Changed
- The plan's models come from the server with the account (`setPlanModels` in `src/llm/backends.js`), so they can be added, renamed or removed in TuffCloud without a release. Fast and Smart are still built in for when it hasn't sent a list. It is asked again when the panel or the model picker opens, and after a task.
- If a model in use is taken away, the main model goes back to Fast and the expert to Smart. A run that asks for one says so and offers **Change model**.

## 1.39.0ct (2026-12-30)

Unit tests passed (`node test/unit.mjs`, including new back-edit order and 130 WPM pacing regression tests in `humantype.test.mjs`). Chrome fixture `humantype.html` passed (4/4). Diagnosed from a live Google Docs run (`1.39.0cs`) where a back-edit left the cursor mid-paragraph, Docs smart-delete ate trailing spaces on `replace`, and CDP IPC latency + high pauses stretched 166 words to 183 s. No benchmark was run.

### Agent behaviour
- `humanTypePrompt` tells the model to match the length the user asked for and omit trailing blank lines.

### Fixed
- `human_type`: a continuation step with no anchor after a back-edit (`replace`/`after`/`before`/`below`) now automatically returns to `at:"end"` (unless `at:"cursor"` is explicit), and step 0 inherits top-level `at` when given alongside `steps`.
- `human_type`: on a selected `replace` range, types directly over the selection instead of pressing `Backspace` first (except for pure deletes or leading formatting shortcuts), preventing Google Docs' smart-delete from eating the space after a replaced sentence.
- `human_type`: `cdpHumanOps` subtracts CDP IPC round-trip time from dwell/delay sleeps and `planTextOps` calibrates burst speed (`0.8×` raw interval) and pause scales (`0.5 / 0.85 / 1.35`) so actual sustained WPM lands near the configured WPM instead of running ~2× slower.

## 1.39.0cs (2026-12-30)

Unit tests passed (`node test/unit.mjs`, including 9 new tests in `humantype.test.mjs`). Chrome fixtures passed `humantype.html` (4/4) and `fixture.html` (118/119, only the known `headingWait` check). Not tried live against Google Docs or Firefox. No benchmark was run.

### Agent behaviour
- On-demand `human_type` tool and realistic-typing prompt block (`src/tools/humantype.js`), gated at run start by `wantsHumanType` on typed messages, pinned rules and custom instructions: zero tool or prompt overhead on normal runs.
- `human_type` runs multi-step drafting, pauses, slowdowns, self-corrected QWERTY typos, local word hesitations, keyboard-shortcut formatting, Q&A `below` anchoring, and back-edits (`replace`/`after`/`before`) locally in one call across Google Docs, rich editors and plain inputs, with pre-flight step validation (`expected_final` convergence check) and `StallWatch` `LONG_OK` exemption.

### Added
- **Settings › Browsing › Realistic typing**: WPM slider (40–200, default 130) with 500-word time estimate and live inline `Try` cadence preview, plus Pauses, Typos, Word hesitations, Drafts and revisions (with Revision amount), and Keyboard formatting switches.

## 1.39.0cr (2026-12-30)

Unit tests passed. `check-plan.mjs` passed at 320, 364 and 400 px (65 checks each). The Chrome fixtures passed all but the known `headingWait` check. Checked Account, the model picker and Providers in real Chrome in dark mode at 320, 364 and 400 px, and the main ones in light, with made-up account data. Not tried in Tuff or Firefox, or with a real account. No benchmark was run.

### Changed
- Account matches Settings: wave header, large title and round close button. Under the credits left is the month they last for (`monthOf` in `src/panel/account.js`), a bar for each day that used some, up to the day new ones come. Pointing at a day says what it used.
- The plan, payment, own API key and email are one card with icon tiles. **Cancel plan** and **Delete account** are links under it, and each asks in the same place.
- **Change plan** shows the plans in one card, and the sheet keeps its height when it opens.
- The model picker matches Settings. On a plan, its two models are side by side. Otherwise models are in cards, with the full name on its own line, then context and price. Model ids moved to the tooltip. The sort list is our own menu, not the browser's.
- Providers has one card for the connected ones and one for the rest. What a provider is shows when its row is opened.

### Fixed
- Typing or clicking while a sheet was still opening could scroll the whole panel out of place (`#app` is now `overflow: clip`).
- Two descriptions in the `/` menu were cut off.

## 1.39.0cq (2026-12-30)

Unit tests passed. The new prompt rules were not tried with a live model. No benchmark was run.

### Agent behaviour
- System prompt: to look something up, search with `get_text` `urls` and answer from that; open a tab or navigate only if it comes back empty or blocked, or the user wants to see the page. The `tab_open` description says the same. The agent had opened a tab for "What is X's height?".
- System prompt: a question about the chat or what the agent did is answered in words, with no tool calls. Asked "why u open new tab", it had switched to a Discord tab and clicked there.
- `PROMPT_BUDGET` 18,800 → 19,100 for the two rules.

## 1.39.0cp (2026-12-30)

Unit tests passed. Checked in Tuff with a throwaway profile and no Google tab open: after one earlier visit to Google, a background search returned results; in a profile that had never opened Google it still came back empty. Not tried in Chrome or Firefox. No benchmark was run.

### Agent behaviour
- `get_text` with `urls` sends the user's cookies to results pages of the search engine chosen in Settings, even when no tab of it is open (`credentialsFor`). Signed out, Google answers with an empty page that asks for JavaScript, so the agent had to open a tab. Other pages of that site, and other engines, keep the old rule.

### Fixed
- A background search that comes back empty or blocked says "Could not search Google", not "Searched Google".

## 1.39.0co (2026-12-30)

Unit tests passed. The new labels were not looked at in a browser. No benchmark was run.

### Changed
- A step that opens or reads a search results page says "Searched Google" (or the engine it used) with a magnifying glass, instead of "Read google.com" or "Went to google.com". Reading several pages at once still says "Read 3 pages".

## 1.39.0cn (2026-12-30)

Unit tests passed. Checked the companion sheet in real Chrome with a stand-in for the companion, in every state (never on, waiting, connected, off, no agents, many agents, update, not installed, needs permission, too old), at 400 px in dark, the main ones in light, and at 320, 373 and 760 px. Connected and never on were also checked in Tuff in dark mode. The Chrome fixtures passed all but the known `headingWait` check. `check-companion.mjs` wasn't run: it needs Go, which isn't on this Mac. Not tried in Firefox. No benchmark was run.

### Changed
- The companion sheet matches Settings and History. A picture at the top (`src/panel/compmap.js`) shows allowed agents on the left and password managers on the right, joined to TuffAgent by strings that go grey for whatever is off.
- Agents and password managers have a list each, with what each one is set to under its name. Allowed agents are rows of their own, newest first, and Raycast is with the agents. Raycast's own permission is in its row.
- Before the companion has ever been turned on, the sheet shows only what it does, the command and one button, with a link to turn it on if it is already installed. Turned off later, what was set up stays in view, dimmed, under its switch.
- When a task asks to unlock Bitwarden, the sheet scrolls to it.

## 1.39.0cm (2026-12-30)

Unit tests passed. Checked History in real Chrome at 373, 400 and 320 px in dark and light modes (menus, star, rename, search, delete, import and export), and its layout, row highlight and ⋯ menu in Tuff in dark mode. Not tried in Firefox. No benchmark was run.

### Changed
- History matches Settings: wave header, large title, circular ⋯ and close buttons, and an amber search ring. **Import** and **Export all** moved into the ⋯ menu.
- Rows are two lines over hairlines: a one-line title, then the run time, cost and when it was used. The model is named only when it isn't the one selected now (always in the tooltip), and the current chat says "Open now". The highlight on a row is rounded.

### Fixed
- A chat's run time and cost no longer run together ("12s0.23 credits").

## 1.39.0cl (2026-12-30)

Unit tests passed. Checked the grouped Settings cards and hovered rows in real Chrome at 360, 400 and 320 px in dark and light modes with zero overflow or errors. Not tried in Firefox. No benchmark was run.

### Changed
- Settings directory groups (**Routing and fallback**, **Agent**, and **App**) now sit inside rounded obsidian cards with inset row dividers and monochrome 28×28 sculpted hardware icon tiles matching the Models chips and Access control, with clean full-bleed hover fills inside each card.

## 1.39.0ck (2026-12-30)

Unit tests passed. Checked hovered Settings rows in real Chrome at 360, 400 and 320 px in dark and light modes. Not tried in Firefox. No benchmark was run.

### Fixed
- Settings rows no longer collapse to 8px side padding at `<= 380px` (`16px` under `380px`, `14px` under `340px`, plus `6px` inner row inset), and row hover uses a clean hairline-flush monochrome highlight instead of a negative-inset pill or amber icon flash.

## 1.39.0cj (2026-12-30)

Unit tests passed. Checked the redesigned Settings sheet in real Chrome at 400 and 320 px across dark and light modes, Pro plan and BYOK states, Access dropdowns, search filtering, and subpages with zero overflow or runtime errors. Not tried in Firefox. No benchmark was run.

### Changed
- Settings matches the onboarding and website aesthetic: corner-masked `wave.webp` header (inverted in light mode), large credit-count hero and hairline meter above Search, and a circular close button.
- Models uses the website's paired hardware chips connected by warm-to-cool flowing strands (`#f7a12f` → `#7c98ff`, dimmed when Expert is off), with the amber-dot logo on the Primary chip for TuffAgent plan models and a hairline Routing and fallback row below.
- Access is a joined two-half control with amber reserved for Full Access, plus a live plain-English summary line below it.
- Replaced the two-column coloured tile grid with monochrome hairline-ruled rows split into **Agent** (Browsing, Connectors, Providers, Instructions, Spending) and **App** (Appearance, Usage and data, Shortcuts), and updated the footer to use the amber-dot logo.

## 1.39.0ci (2026-12-30)

Unit tests passed. Both setups passed 65 checks in Chrome at 400 and 320 px, against a stand-in server. In Tuff the plan, email and key screens were opened and looked right. The Chrome fixtures weren't run: nothing they cover changed. Not tried in Firefox. No benchmark was run.

### Changed
- Setup looks like TuffAgent's emails, for a plan and for an own key: the logo on the black waves (`wave.webp`, 18 KB), centred text, choices as rows over hairlines, and one solid button. The waves are turned over in light mode.
- The code screen says to check the spam folder.
- Back is an arrow at the top left on every setup screen, and the own-key step dots are at the bottom.

## 1.39.0ch (2026-12-30)

Unit tests passed. Chrome fixtures passed all but the known `headingWait` check. A fresh Chrome profile showed the new default in dark and light with no request to Unsplash, and None stayed chosen after a reload. Not tried in Tuff or Firefox. No benchmark was run.

### Changed
- The default chat background is Curves (black waves) instead of none (`looks.js` `DEFAULT_WALL`). Its picture is in the package now (`src/panel/curves.webp`, 20 KB), so it loads from no other site. Settings already saved keep their background, None included.

## 1.39.0cg (2026-12-29)

Unit tests passed, `check-ask.mjs` passed, and an end-to-end Chrome panel check verified post-run naming, main-site favicons, manual rename preservation, and provider-icon fallback. No benchmark was run.

### Agent behaviour
- After each finished interactive run, a compact background model call (`src/agent/runmeta.js`, reasoning off where supported, `fast` on TuffAgent plans) asks for a short chat name based on the result and the main website the run used from the pages observed during the chat. It runs asynchronously after the run ends so it adds no time to runs.

### Changed
- History rows show the main site’s favicon in place of the provider model icon (falling back to the provider icon when no site was used or the icon fails to load) and display the result-based chat name unless the user renamed the chat manually.

## 1.39.0cf (2026-12-29)

Unit tests passed, and the plan flow passed 49 checks in Chrome at 400 and 320 px against a stand-in server. The Chrome fixtures weren't run again: nothing they cover changed. No benchmark was run.

### Changed
- Plans are paid on TuffAgent's own payment page, with Square's card fields, instead of Stripe's. The panel only opens that page.
- Plan prices are in Canadian dollars, since a Canadian Square account can't charge in others.

## 1.39.0ce (2026-12-29)

Unit tests passed. The whole plan flow passed 49 checks in Chrome at 400 and 320 px, against a stand-in server. Chrome fixtures passed all but the known `headingWait` timing check. Not tried yet: the real server, Tuff and Firefox. No benchmark was run.

### Agent behaviour
- On a TuffAgent plan the primary model is `fast` and the expert is `smart`, turned on when someone subscribes. A run pauses at 40 credits (`capRunCredits`). Neither the plan nor a personal key takes over from the other.
- With a personal key nothing changes: same models, requests and caps.

### Added
- TuffAgent plans: Starter, Plus and Pro, with 200, 450 and 1,000 credits a month. New installs choose a plan, sign in with an emailed code and pay on Stripe's page. If the plan server can't be reached, the API key setup shows instead.
- Account, at the top of Settings: credits left, daily use, change or cancel the plan, receipts, sign out and delete the account.
- Credits count in decimals, and show for each run and chat in place of money.

### Changed
- "Use your own API key" is a small link below the plans and in Account. People who already have a key aren't asked for a plan.
- Firefox asks before an email address is sent (optional `personallyIdentifyingInfo`).

## 1.39.0cd (2026-12-29)

Unit tests passed. Chrome passed 627 of 628 checks with toolspeed and widgets run separately. The same `headingWait` timing check failed on 1.39.0cc. Checked the card in dark and light themes, including keyboard access to JSON and wrapping at narrow widths. No benchmark was run.

### Changed
- Opening an expert step shows the questions, context and attachments in plain language. Expand JSON to inspect the original input.
- Steps you stop show a neutral cancellation message. Errors still appear in red.

## 1.39.0cc (2026-12-29)

Unit tests passed, and the row was checked frame by frame in the panel. No benchmark was run.

### Fixed
- After Copy on a sent message, Edit and Run again stay beside "Copied" when the pointer leaves, and the row fades as one. Copied used to be left alone in the middle.

## 1.39.0cb (2026-12-29)

Unit tests passed. Chrome fixtures passed 627 of 628 checks with the same `headingWait` timing failure as in 1.39.0bz. `check-takeover` fails 3 trusted-input checks (clicks and a drag under the pill's buttons), and fails the same 3 on the code before this work. Each animation was checked frame by frame, and with reduced motion on. No benchmark was run.

### Changed
- The page pill says Done with a check for 1.1 s (`DONE_MS`) when a run finishes, then goes. It starts after the run has ended, so it adds no time to a run. Not shown after a stop, an error or a wait, or when a queued message starts another run.
- A finished run's steps fold into their "7 steps · 12s" row, and out of it when it is pressed (`src/panel/motion.js`). Pressing it again halfway turns it round.
- The plan ring sweeps on to each new count, and an item just done pops its mark in.
- Starring, deleting or restoring a chat in History glides the rows to their new places, and the sheet's height follows.
- The check on Copy and Download, and a star just put on, pop in. Download keeps its width while it says Saved.

### Fixed
- Adding or removing an image in the composer no longer replays the entrance of the others.
- History rows no longer replay their entrance on each search keystroke, star, rename or delete. A star pressed from the keyboard keeps focus.
- Copy no longer flashes its usual label while it fades away.

## 1.39.0ca (2026-12-29)

Unit and panel checks passed. Chrome fixtures passed 627 of 628 checks with the same `headingWait` timing failure as in 1.39.0bz. No benchmark was run.

### Changed
- Use the message box’s glass effect for the run summary and footer popups over wallpaper. They stay solid with no wallpaper or when reduced transparency is on.

## 1.39.0bz (2026-12-29)

Unit tests and panel hover and keyboard checks passed. Chrome fixtures passed 626 of 627 checks with the same `headingWait` timing failure as in 1.39.0by. No benchmark was run.

### Changed
- Show speed and first-token timing side by side in the run summary and chat footer. The cost popup splits primary and expert spending and avoids repeating a single provider’s totals.
- Show context usage as a percentage and a slim bar with a compact token count for the last request.

### Fixed
- Refresh context usage when a saved chat opens before its model’s window size loads.

## 1.39.0by (2026-12-29)

Unit and panel checks passed. Chrome fixtures passed 626 of 627 checks with the same `headingWait` timing failure as in 1.39.0bx. No benchmark was run.

### Changed
- Removed the current step’s gradient and glowing dot. The step icon, completion check and New chat suggestions now use the panel’s text colors.

## 1.39.0bx (2026-12-29)

Unit and panel checks passed. Chrome fixtures passed 626 of 627 checks. The existing `headingWait` test expects under 700 ms with a 900 ms wait. No benchmark was run.

### Changed
- Grouped New chat and History in the panel header.
- Tightened the lower right corner of sent messages.
- Added space around the activity label and timer.
- Gave new chat suggestions icon tiles and an arrow on hover or keyboard focus.
- Linked step icons with a fine line, highlighted the current action and added a check to the summary for delivered answers.
- Moved attachment and voice controls beside tab access and grouped the model picker with Send.

## 1.39.0bw (2026-12-28)

Unit tests pass. No benchmark was run.

### Changed
- Replaced the composer perimeter `.tracer` / `.bouncer` and boxed step `.step-tracer` animations with a borderless 3×3 phase-coded micro-dot matrix and a luminance shimmer on the active status label.

## 1.39.0bv (2026-12-28)

Unit tests pass. No benchmark was run.

### Changed
- Changed completed expert consult chip labels from `Consulted <model>` to `Asked <model>` to match `Asking <model>`.

## 1.39.0bu (2026-12-28)

Unit tests pass. Hard benchmark measured on `1.39.0br`: 100% (140/140, 01:23, 14 steps, $0.054, 1 run — 26 s faster than Claude in Chrome's 01:49 on seed `zephyr-delta-968`; Task 4 dropped from 02:28 → 00:27, while pre-consult self-solving/image transcription across Tasks 1–4 still cost ~25 s of main-model reasoning plus ~2.5 s of extra expert trace output on Task 3).

### Agent behaviour
- `surfaceShot` (`src/tools/tools.js`): when a seeing expert (`agent.consult?.vision`) is active, append a one-line just-in-time reminder on newly appearing canvas captures to call `consult(last_view:true)` immediately without analyzing or transcribing the image first if the task needs consult.
- `consultPrompt` (`src/agent/prompt.js`) and `consultTool` (`src/llm/consult.js`): clarify that with `last_view:true` the expert already sees the image, so `context` should be omitted unless facts are not visible there (never transcribe tiles/nodes/edges or pre-solve first), and explicitly forbid asking for traces, steps, or edge lists to verify the expert's answer.

## 1.39.0bt (2026-12-28)

Unit tests pass. No benchmark was run.

### Changed
- Applied the plain blurred background (`backdrop-filter`) to sent user message bubbles (`.bubble`) when a wallpaper is set, with a reduced-transparency fallback.

## 1.39.0bs (2026-12-28)

Unit tests pass. No benchmark was run.

### Changed
- Applied the plain blurred background (`backdrop-filter`) to expert consult and 1Password/Bitwarden chips (`.step.boxed`) when a wallpaper is set, painting the same fixed wallpaper on `main#scroll` so the masked scroller blurs the wallpaper cleanly.
- Simplified the slash and mention command palettes by removing the selected item's border (`box-shadow: var(--pill-shadow)`) and the bottom keystroke hint row.

## 1.39.0br (2026-12-28)

Unit tests pass. No benchmark was run.

### Changed
- Simplified the wallpaper composer style to a plain blurred background (`backdrop-filter`) without gradient/tint overlays.

## 1.39.0bq (2026-12-28)

Unit tests pass. Hard benchmark measured on `1.39.0bn`: 100% (140/140, 03:19, 34 steps, 1 run; Tasks 1/2/3/5 combined 00:45 vs Claude in Chrome's 01:20 on the same seed, Task 4 alone 02:28 after `consult` swapped the two curve handles and `finishView` zoomed out to full viewport after each drag, triggering 9 follow-up zoom screenshots and 7 manual `run_js` curve fits).

### Agent behaviour
- `finishView` (`src/tools/tools.js`): for `view:"auto"` surface clicks/drags/bursts on a small drawing surface (`< SURFACE_CROP_BELOW` = `0.5` of the viewport, matching `surfaceShot`, with no interactive overlays), keep the post-action `Fresh view` cropped to that canvas at native resolution instead of zooming back out to the full viewport, while computing `pixel_changed` and pan-edge checks against the whole-viewport `fullView` thumbnail saved by `saveFullBaseline`. Explicit `view:"full"` still captures the full viewport.
- `consultPrompt` (`src/agent/prompt.js`): when a canvas/drawing/curve drag is still visually off after one small tweak, instruct the agent to ask one follow-up `consult(last_view:true)` on the cropped fresh view rather than looping on extra crops or manual math.
- `CONSULT_SYSTEM` (`src/llm/consult.js`): for drags or movable handles, instruct the expert to pair each current `(x, y)` with its own target `(x, y)` and verify which anchor/stem connects to each handle so handles are not swapped.

## 1.39.0bp (2026-12-28)

Unit tests pass. No benchmark was run.

### Changed
- Made the bottom message composer glassy and blurred (`backdrop-filter`) when a background wallpaper is set, using a `::before` layer so popup menus inside the composer keep their blur, with dark/light theme tuning and reduced-transparency fallback.

## 1.39.0bo (2026-12-28)

Unit tests pass. No benchmark was run.

### Added
- Show a green circle on the Companion button in the top bar while the companion is connected (yielding to the yellow dot when an update is available).

## 1.39.0bn (2026-12-28)

Unit tests pass. Hard benchmark measured on `1.39.0bm`: 100% (140/140, 04:59, 38 steps, $0.095, 1 run; the `1.39.0bm` `run_js getImageData` prompt caused Task 2 to skip `consult` and build a 12-call OCR script taking 02:07, and Task 4 to run 10 `run_js` scripts taking 02:04).

### Agent behaviour
- Reverted the `1.39.0bm` `run_js getImageData` canvas-alignment rule in `systemPrompt` (`src/agent/prompt.js`) and explicitly barred writing `run_js getImageData` pixel-scanning, OCR, or curve-fitting scripts on canvases when a seeing expert is available.
- Restored `curves` to `consultPrompt` and `consultTool` (`src/llm/consult.js`), instructing the agent to consult with `last_view:true` for target/handle pixel `(x, y)`, act immediately with `space:"image"` and that `view_id`, and submit right away if the fresh view matches (without extra crops or `run_js` verification scripts).
- Tightened `consultPrompt` and `CONSULT_SYSTEM` to request and emit ultra-brief answers/coordinates only (no step-by-step traces, tables, or prose unless counting positions), cutting 3–4 s of expert generation time per call.

## 1.39.0bm (2026-12-28)

Unit tests pass. Hard benchmark measured on `1.39.0bl`: 100% (140/140, 02:20, 21 steps, $0.057, 1 run; Tasks 1/2/3/5 combined 00:51, consult 17.5 s across 3 calls; Task 4 alone 01:24 after eyeballing two drags + crop before calling `run_js` and running two extra `run_js` checks after finding the fit).

### Agent behaviour
- `systemPrompt` (`src/agent/prompt.js`): promoted precision canvas alignment (curves, paths, marquees) into its own dedicated first-call bullet requiring ONE `run_js` `getImageData` call before any drag (detecting target pixels, endpoints, and handles paired by tangent/proximity, solving the fit, returning page CSS drag coords via `getBoundingClientRect()`, trusting control points outside the curve, and dragging immediately without extra pre-drag `run_js` checks), and explicitly allowed canvas pixel measurement in the `run_js` scope rule.

## 1.39.0bl (2026-12-28)

Unit tests pass. Hard benchmark measured on `1.39.0bj`: 100% (140/140, 03:20, 29 steps, 1 run; Tasks 1/2/3/5 combined 00:52, Task 4 alone 02:24 due to `effort:"high"` consults, discarded consult after resolution mismatch, and 12 iterative `run_js` calls).

### Agent behaviour
- `ConsultRaiseGate` (`consult.js`, wired in `sidepanel.js`): when a consult reasoning level is configured with `strict: false`, the first consult on a fresh task/page is held at the user's configured level even if the model passes a higher `effort`; raising above the user's level is allowed only after an earlier consult or a tool failure / page rejection on that same task.
- `consultPrompt` and `consult` tool schema: move precision canvas curve/marquee alignment off mandatory consult and into one `run_js` `getImageData` pass (detecting endpoints, handles, and target region together) followed by an immediate drag and verification (at most one tweak), reinforce reusing attached views via `last_view:true`, and instruct acting on a consult's answer first rather than discarding it to re-derive from scratch.

### Fixed
- `consult`'s `Images it saw:` note now includes each freshly captured view's pixel dimensions (`image 1 = view_id 13 (1520×880)`) so the agent sees the exact resolution matching the expert's coordinates.
- `bindRun` now clears `autoShots` at the start of each run so re-running in the same tab still auto-captures appearing canvases on the first task.

## 1.39.0bk (2026-12-28)

Unit tests pass. No benchmark was run.

### Agent behaviour
- Expert calls to `openai/*` models on OpenRouter no longer ask for `reasoning.summary` (added in 1.39.0bi), so `consult_first_ms` is comparable with builds up to 1.39.0bh again.

### Removed
- The live thinking preview in the expert's chip (added in 1.39.0bi): the user found it neither useful nor reliable. Opening the step still shows the thinking of experts that stream it.

## 1.39.0bj (2026-12-28)

Unit tests pass. Hard benchmark measured on `1.39.0bh`: 100% (140/140, 02:23, 21 steps, 1 run); on `1.39.0bi`: 93% (130/140, 04:15, 42 steps, 1 run).

### Agent behaviour
- `consultPrompt` and `consult` tool schema now explicitly include visual puzzles, routes, flowcharts and curves, clarify that `last_view:true` reuses any attached view including auto-captured canvases (avoiding redundant re-captures and broken image-pixel `region` args), and instruct precision curve/shape alignment to consult with `last_view:true` first or read exact canvas pixels via `getImageData` in one `run_js` call instead of eyeballing sample coordinates.
- `headingWait` now uses a `900 ms` idle window (within `cap: 1200`) for step-advancing buttons (`structural: false`) while keeping `300 ms` for plain Save (`structural: true`), so ~700 ms post-confirmation step transitions (e.g. `"Correct."` → next task) reliably attach the next step's context and auto-captured canvas.
- Pure ticking-clock text mutations (`MM:SS` / `HH:MM:SS` in `RECORD` / `isClockMutation`) are skipped from `New text:` diffs and non-structural `headingWait` resets, keeping surface DOM diffs clean (`Selected: 6 shapes`, `Route: 7 roads · 82 min`) without timer spam.
- Also in this stretch (landed right before `1.39.0bi` bump): canvas `click`/`click_points`/`drag` report immediate surrounding DOM changes after `paintSettle`; cropped captures retain a whole-viewport RGBA thumbnail baseline in `fullBaselines` for first-action `pixel_changed` evidence; unscaled area captures note `Already at full native resolution; no higher-detail re-capture needed.`.

## 1.39.0bi (2026-12-28)

Unit and browser checks pass; the chip was checked in the real panel in Chrome against a fake OpenRouter stream, not yet against GPT-6.2 Sol itself. No benchmark was run.

### Agent behaviour
- Expert calls to `openai/*` models on OpenRouter now send `reasoning.summary: "detailed"` (`wantsSummary` in `consult.js`). Without it these models streamed nothing until the answer: one logged Sol call took 50.4 s with its first piece at 48.1 s. `consult_first_ms` can now be the first piece of the summary, so it is not comparable with earlier builds for these models. A model that refuses the field is asked again without it (`refusalFix`), and the effort is kept.

### Added
- The expert's chip shows the latest three lines of its thinking while it thinks and closes them when the answer starts. Clicking them opens the step, which has all of it. This works for any expert that streams its thinking.

## 1.39.0bh (2026-12-28)

Unit tests pass. No benchmark was run.

### Agent behaviour
- `StallWatch` `same-page` now also counts ineffective actions (`changedSomething === false`, matching both `pixel_changed: false` and `pixel_changed=false`) and newly painted page rejections in `New text:` (`samePageSetbacks: 3` over `samePageMs` 150 s), with updated strategy-switch advice so long stuck stretches with `ok: true` calls still get an advisory.
- `click_points` accepts optional per-point `clicks` (`1–3`) in each `points` item so mixed single/multi-click canvas bursts run in one call.
- Unchanged surface-drag hints (`pixel_changed: false`) now mention missing a small handle/target alongside panning edges.

### Fixed
- `batch` coordinate steps no longer re-resolve `coordinateView` against the latest crop after `measureCoords`; the requested `Input view_id`/scale prints once at the top, `metrics.input_view_id`/`input_scale` reflect that view, and the pre-batch full-frame baseline is preserved for pixel evidence.
- `click_points`, `drag_paths`, `click`, `drag` and `scroll` with `space: "css"` and no explicit `view_id` no longer report an unrelated crop's `Input view_id` and scale.

## 1.39.0bg (2026-12-28)

Unit tests pass. No benchmark was run.

### Agent behaviour
- Auto-captured canvases now list any interactive DOM controls sitting on top of the surface (`surfaceAppeared` / `surfaceShot`) and instruct the model to click those by `ref`/`target` instead of coordinates; `click_points` rejections now name the covering DOM control (`describe(hit)`) instead of a generic non-opaque error.
- `batch` now accepts leading coordinate `click` steps (`x`/`y` added to `BATCH_STEP`, mapped via `measureCoords` on one `view_id`/`space`) so a canvas click + Submit can run in one round, and cuts late coordinate clicks cleanly like drags.
- Prompt drag guidance clarifies that dropping onto a tray/column heading `to_ref` drops into its container and not to use coordinates for DOM items with refs; `batch` stops before a subsequent coordinate-start drag if a prior drag moved a DOM item and shifted layout.
- Raised `DELTA.maxAdded` from `20` to `30` so short task swaps do not drop trailing buttons like Skip/Submit.

## 1.39.0bf (2026-12-28)

Unit tests pass. No benchmark was run.

### Agent behaviour
- Added a **Lowest latency** option to **Settings › Routing and fallback › Choose hosts by** (`routing: "latency"`). It sends OpenRouter `provider.sort: "latency"` (skipping `pickHosts` whole-round ordering) alongside `provider.max_price` when **Block pricey hosts** is on, and skips `HostRouter`'s slow-writing cutoff so a fast-starting host isn't left for writing slower than another host. Default remains **Fastest**.

### Fixed
- `pickHosts` no longer populates `route.order` when **Choose hosts by** is set to Nitro, Floor or Lowest latency while `fast` is still true.

## 1.39.0be (2026-12-27)

Repository layout cleanup; no agent behaviour change.

### Changed
- Moved the 76 extension JS/HTML/CSS files out of the repo root into `src/` (`background`, `content`, `panel`, `llm`, `agent`, `tools`, `formats`, `storage`), keeping `manifest.json`, `icons/`, `sites/`, and `favicon.png` at root.
- Organized `test/` into `test/unit/`, `test/fixtures/`, and `test/helpers/` (keeping `test/unit.mjs` at top level).
- Organized `scripts/` into `analyze/`, `bench/`, `checks/`, and `release/` (including moving `check-drop-upload.mjs` and `check-tables-hidden.mjs` out of `test/`).
- Moved `logo.svg` into `branding/logo/`, removed obsolete `HANDOFF.md`, and updated `docs/STATUS.md`, `README.md`, workflows, and packaging.

## 1.39.0bd (2026-12-27)

Reliability of the Google tools, from the first live benchmark. Measured on 1.39.0bc plus the menu-button fix, before the rest of this entry, 1 run each, DeepSeek V4.1 Flash, low reasoning: Google Docs 30/32 (10:01, 138 steps, $0.063), Sheets 18/20 (2:48, 95 steps, $0.035), Slides 15/15 (6:54, 224 steps, $0.141). **No model run has been made on this build yet.** Unit tests pass. The Docs, Sheets and Slides fixes were tried by calling the tools in a signed-out Tuff on scratch files; sharing and the "Someone needs access" box need an account, so those are only unit tested. Not tried in Chrome or Firefox against Google.

### Agent behaviour
- New tool `gsheets_chart`: one chart from a range, with its kind and title, checked in the exported file. It refuses a second chart from the same cells unless `another:true`. The model used to insert twice because the editor opens late.
- New tools `gsheets_share` and `gslides_share`; all three share tools wait for the dialog's menus and return the link.
- `gslides_read` reads the .pptx export: real slide order and numbers, tables, images with alt text, links, fills, notes. The `html` format is gone.
- `gdocs_read` takes pending suggestions, resolved comments and ticks from the page's own data, not the cards on screen. In the Docs run a wrong suggestion count hid an extra sentence. Claims `Checked:`, `Unchecked:` and `Bold: Name` are understood.
- `gdocs_table`, merges and cell edits go to the exact cell.
- The Docs menu search is opened by its button; Option+/ typed into the document in Tuff.
- Tools that look at the page themselves get all of it, not only what changed since the model last looked.

### Fixed
- **Could erase a document.** Docs and Slides tools pressed select-all and Backspace after clicking a box without checking that the box had the keyboard. Changing an existing link, or renaming where that isn't allowed, wiped the whole body. They now stop unless the cursor is in the box, the header or the speaker notes (`selectInBox`, `pageInHeader`, `clickInto`).
- Links: the link box moves while it opens and after typing, so the click could link a suggested heading instead and still report success. It now waits for the box to stop (`linkBoxStill`).
- Margins and image widths were typed as centimetres for accounts that use them: 1 in became 1 cm.
- Custom colours in Docs and Sheets, and bold, italic and strikethrough in Sheets, are set as asked.
- Exports could not be read in Tuff. Letters could be typed twice with simulated input.
- Mentioning someone without access posts the comment and never shares the file.
- Find and replace that only changes case reported 0 replacements.
- A run's page could open in a popup and close with it.

### Changed
- `bench/`: Docs checks also read the page itself (checklists, resolved comments, sharing), Slides checks read fades and sharing. Tasks that need the user's yes are left out unless `--attended`.

## 1.39.0bc (2026-12-27)

A live benchmark (`bench/`) and what the companion needed for it. Unit tests pass. No model run has been made on this build yet. A first run of the 32-point Google Docs task on 1.39.0ba was stopped at 110 steps, 6:37 and $0.046: `gdocs_table` merge failed again and again, and the agent then asked to delete the table, which waits for the user.

### Added
- `bench/run.mjs`: 18 tasks (Google Docs, Sheets and Slides, and 15 on this repo's pages), run through the companion and checked from the exported files or the page's own record.
- Companion: each run lists `run-log.json`, its steps with their results, for the agent that started it.
- Companion: an agent can ask, when pairing, to reload TuffAgent. Only in a copy run from a folder, and never while anything is running.

### Fixed
- A run started by another agent, or a scheduled task, could move to the tab the user had in front: when the user changed tabs just before it began, or when it went on after asking for help. Its report also named that tab's title and address.

## 1.39.0bb (2026-12-27)

The companion banner only. No benchmark was run. Unit tests and `check-ask.mjs` pass. Looked at in Chrome (dark and light, 280, 363 and 480 px wide), with pressing and closing it, and in Tuff (dark). Not tried in Firefox.

### Changed
- The companion's banner on the empty chat is a card again, 112 px tall instead of 48, as the user picked: Claude, TuffAgent and 1Password in front, four more apps small and soft behind them. In a panel under about 340 px wide only TuffAgent, 1Password and Bitwarden are drawn. When it shows and what it opens are as they were.

## 1.39.0ba (2026-12-27)

Nothing that affects a run. Unit tests and `check-companion.mjs` (with the companion built earlier) pass. The sync fix was tried in Chrome by closing the panel straight after a change, by stopping it from sending at all, and with changes coming from another browser. Shortcuts was looked at in Chrome (dark, light, narrow) and Tuff (dark). Not tried in Firefox.

### Changed
- Shortcuts are in three groups, anywhere, in the message box and commands, with what each does at the left and its keys at the right.

### Fixed
- A synced setting changed just before the panel closed, such as a new site rule, went back to its old value at the next launch. What sync last had is now kept (`settingsSent` in local storage), so at launch a change that wasn't sent wins over sync, and is then sent; everything else still comes from sync. Closing the panel also sends what is waiting. The first launch of this build has nothing kept yet, so sync still wins that once.
- Settings rows that do nothing themselves, like the one above Instructions for every run, no longer light up on hover.
- Opening a settings page while the sheet was still sliding in could scroll the panel out of place.

## 1.39.0az (2026-12-27)

Nothing that affects a run. Unit tests pass. Looked at with a saved chat in Tuff (dark, with a background) and Chrome (dark; light with a background). Not tried in Firefox.

### Changed
- Copy, Edit and Run again have 5px clear above and below (was 1px) and sit further apart; the user found 1.39.0ay cramped. Messages are 28px apart instead of 20px to fit them, and text followed by more steps has 7px more under it.
- Copy's clickable area reaches up to the text, so it stays while the pointer crosses the gap to it.

## 1.39.0ay (2026-12-27)

Nothing that affects a run. Unit tests pass. Looked at with a saved chat in Tuff (dark, with and without a background) and Chrome (dark; light with a background). Not tried in Firefox.

### Changed
- Copy, Edit and Run again under a message are plain icon and text, with no box behind them; the arrows between versions of a message have no box on hover either. They are 18px high so they fit between messages without covering any text. Text followed by more steps has 7px more under it for the same reason.

### Fixed
- The last message's Copy button was dimmed by the fade above the composer. The fade is now off when the chat is scrolled to the end.

## 1.39.0ax (2026-12-27)

Nothing that affects a run. Unit tests, all browser suites and `check-companion.mjs` (with the companion built earlier) pass. The pages were clicked through in Chrome, and looked at in Chrome (dark, light, narrow) and Tuff (dark). Not tried in Firefox.

### Changed
- Usage and data: lifetime usage is always open, with the cost large, a bar of cached input, new input and output, and the rest as rows. The expert only shows once it has been used.
- Every settings page says what a setting does under its name, instead of behind an arrow. Only the results the search shows for models, access and providers still open from their name.
- Lists have a page of their own: site rules, form-fill profile, prices, MCP servers, notes, files, saved prompts, scheduled tasks. Leaving one closes its form.
- The search engine is a row of the engines' own icons (`icons/search`, bundled, nothing is fetched). Cookie banners are three buttons. Connectors have their apps' icons.
- A file goes by its name and a scheduled task by what it does, rather than by size and time.

### Known
- Not new: a synced setting changed less than 1.5 seconds before the panel closes goes back to its old value at the next launch, as `queueSettingsSync` hasn't sent it and sync wins at boot. Seen with a site rule, in 1.39.0aw too.

## 1.39.0aw (2026-12-27)

Nothing that affects a run. Unit tests and `check-companion.mjs` (with the companion built earlier) pass. Looked at in Chrome, dark and light; not tried in Tuff or Firefox.

### Changed
- The companion's update notice is one row, “Update available” with a Copy command button, in the style of the menu's other rows. The user found the banner of 1.39.0av ugly and far too wordy. Where to paste the command is said once it is copied.

## 1.39.0av (2026-12-27)

Nothing that affects a run. Unit tests and `check-companion.mjs` pass, with new checks for the dot and the banner, and both were looked at in Chrome, dark and light. Not tried in Tuff or Firefox.

### Added
- When the companion has an update, its button has a yellow dot as soon as the panel opens, and its menu starts with a banner that says what the update adds and has the command. The panel now asks the companion's state once at launch, if it is on.

### Changed
- A companion of the same version that lacks something this one can do counts as out of date (`COMPANION_CAN`), as builds between releases share a version.
- In a build between releases, the update command builds the companion from source: there is no release to download it from. Installing still points at the latest release.
- Bitwarden and Raycast are only asked how they stand while the Companion menu is open.

## 1.39.0au (2026-12-27)

No benchmark was run. Unit tests pass. Looked at in Tuff, dark, on the empty chat and in a scrolled conversation.

### Changed
- With a background picture set, the header has no bar or line of its own: the picture runs on behind it, and messages fade out as they scroll under it. Without a picture nothing changes.

## 1.39.0at (2026-12-27)

No benchmark was run. Unit tests pass. The four photos were looked at in Chrome, dark and light, in Obsidian.

### Changed
- Backgrounds are much fainter: `looks.js` `LIMITS` now holds a photo's worst part close to the canvas, rather than only as far as text needs. In dark, the fern goes from 25% covered to 74% on the empty chat and from 61% to 83% in a conversation; the ocean from 57% to 88% and from 82% to 92%.

## 1.39.0as (2026-12-27)

No benchmark was run. Unit tests, all browser suites, `check-ask.mjs` and `check-companion.mjs` (with the companion built earlier) pass. Tried in Chrome, dark and light, and in Tuff, dark: themes, accents, a photo, a link, an upload, removing them. Text contrast is at least 4.5:1 in every theme and accent. Not tried in Firefox. `check-two-panels.mjs` was updated for the new controls but not run: Playwright isn't installed on this computer.

### Added
- Settings › Appearance: six themes, each with a dark and a light side (Obsidian is the look so far, and the default), six accents (Mono is the default), and text size.
- Backgrounds behind the chat: four Unsplash photos, a link to a picture, or an upload. No picture is in the package: photos and links load from their site, and an upload is kept in this browser's local storage, never synced or backed up. `looks.js` `wallDim` works out from the picture's darkest and brightest parts how much of the canvas goes over it.

### Changed
- The Appearance page has no dropdowns: themes and backgrounds are small pictures, accents are circles, and mode, text size and step detail are rows of buttons.
- The page highlight (glow, pill rim, click ring) takes the accent colour.

## 1.39.0ar (2026-12-27)

No benchmark was run. Unit tests and `check-ask.mjs` pass. Checked in Chrome, dark and light, at 280, 363 and 480 px wide, with pressing and closing it. Not tried in Tuff or Firefox.

### Changed
- The companion's banner on the empty chat is a strip of one line, 48 px tall instead of 108: three app icons and "Connect your apps". When it shows and what it opens are as they were.

## 1.39.0aq (2026-12-27)

No benchmark was run. Unit tests and `check-ask.mjs` pass. The banner was checked in Chrome (dark at 300, 363 and 480 px wide, light at 363 px), with when it shows and goes away. In Tuff (360 px, dark) its size, place and the press were checked by script, without a picture. Not tried in Firefox.

### Added
- A banner for the companion above the headline of the empty chat, from the second time the panel is opened once a provider is connected (`AD_FROM` 2). Pressing it opens the companion's sheet. It is gone for good once pressed, closed, or the companion has been turned on, and waits while an update note is shown.

### Fixed
- In a panel too short for the empty chat, it opened scrolled to its end. It now opens at its top.

## 1.39.0ap (2026-12-27)

No benchmark was run. Unit tests and `check-ask.mjs` pass. The page was checked in Chrome (dark and light, 300 and 360 px wide) and Tuff (dark, 360 px). `check-two-panels.mjs` was not run: Playwright isn't installed on this computer.

### Changed
- Settings › Appearance shows each setting's explanation under its name, as the Expert and Routing pages do, instead of behind an arrow. Step detail's says what the chosen level does.
- Removed: Working indicator. It is always the line; the text meter is gone, also for those who had chosen it.
- Removed: Show what changed, with the "What changed" list it put under answers (off by default). Chats that saved a list no longer show it.

## 1.39.0ao (2026-12-27)

No benchmark was run. Unit tests and `check-ask.mjs` pass; it now clicks the two Access buttons with a real mouse, and fails on 1.39.0an. Also checked in Tuff, with scripted clicks on the label and icons.

### Fixed
- Settings › Access: clicking Tab access or Permission did nothing. Opening the menu redrew the button under the pointer, so the click counted as one outside the menu and closed it at once. A button is now redrawn only when its value changes.

## 1.39.0an (2026-12-27)

The Settings menu, redesigned from the user's sketch. No benchmark was run. Unit tests, all browser suites, `check-ask.mjs` and `check-companion.mjs` (with the companion built earlier) pass. Clicked through with demo data in Chrome, dark and light, 280 to 414 px wide, and in Tuff at 360 px, dark. Not tried in Firefox. The companion's Go code has one changed message and wasn't rebuilt: Go wasn't found on this computer.

### Agent behaviour
- Only wording: what the agent is told about blocked and read-only sites and about `run_js` being off names the settings' new place, Settings › Browsing.

### Changed
- The menu starts with the main model and the expert, each with its reasoning level, and a thinner row for routing and fallback. Tab access and Permission are two buttons whose menus explain each option; Permission is orange on Full Access and green otherwise. The other pages are a grid of tiles, one column in a panel 316 px wide or less.
- The Model page is gone. The main model opens the picker, the expert has its own page, and Routing and fallback has the fallback model and the OpenRouter host settings, shown only while a chosen model runs on OpenRouter. Nothing is under Advanced any more.
- Money, time and step limits and prices are under Spending; site rules and Run JavaScript are under Browsing. Connections is now Connectors, Look and alerts is Appearance, Instructions and library is Instructions, and Providers opens from the menu.
- Tab access "Everything" is called "Whole Browser".

## 1.39.0am (2026-12-27)

The companion can use Bitwarden and Raycast, so the warning in 1.39.0aj about their icons no longer holds. Both are off until turned on, and need a companion built from this version: it is still called 0.4.0, and an earlier 0.4.0 has neither. No benchmark was run. Unit tests, the companion's own tests, `check-companion.mjs` (now seven parts, with stand-ins for both password managers) and `check-companion-install.mjs` pass on macOS in Chrome. Bitwarden's real `bw` 2026.11.2 was tried against a stand-in server: unlock with a master password, find, fill values, lock. Not tried: unlocking through the Bitwarden app, a real Bitwarden account, the Raycast app, Tuff, Firefox, and Windows or Linux beyond `go vet`.

### Agent behaviour
- `sign_in` is offered when 1Password or Bitwarden is on, and its description names the ones that are. With only 1Password on, its description is as it was.
- With no login saved for a site, the result says which managers were looked in.

### Added
- **Bitwarden** in the Companion panel, through Bitwarden's command-line tool, which the user installs and logs in to. With both managers on, both are looked in. A locked Bitwarden is only brought up when 1Password had nothing, and never with Full Access.
- **Raycast** in the Companion panel (macOS and Windows): a folder of script commands to run, list and stop tasks, and an `mcp.json` for Raycast's AI.
- `tuffagent raycast`, `tuffagent stop all`, `tuffagent run --stay` (waits while a question is answered in the browser), and `TUFFAGENT_TASK` for the task's text.

### Changed
- The Bitwarden icon is the one from its Mac app.
- `tuffagent runs` says so when there are none.

## 1.39.0al (2026-12-27)

Nothing that affects a run. Unit tests pass, and real mouse drags in Chrome no longer pick the icons up. The attaching itself was reported in Tuff and wasn't reproduced in Chrome; not tried in Tuff.

### Fixed
- Icons in the panel's sheets, such as the Companion banner, could be dragged into the chat as attachments. Pictures in a chat can still be dragged.

## 1.39.0ak (2026-12-27)

Looks only; nothing that affects a run. Unit tests and the `logins` part of `check-companion.mjs` (with the companion built earlier) pass, and the list was checked in Chrome, dark and light. Not tried in Tuff or Firefox.

### Fixed
- The 1Password vault list had wide gaps, because its checkboxes took the height of the form's text fields.

### Changed
- The vault list is one box that opens under the account, without a scroll area of its own. Its checkboxes, and those of an MCP server's tools, match the panel's switches.
- The 1Password row in the Companion panel has the app's icon.

## 1.39.0aj (2026-12-27)

Looks only; nothing that affects a run. Unit tests pass, and the panel was checked in Chrome with demo data, dark and light, 280 to 414 px wide. Not tried in Tuff or Firefox.

### Changed
- The Companion banner also shows Bitwarden and Raycast, three apps on each side. **Icons only: neither integration is in this build.** Don't release with these icons before both work.
- The banner's icons shrink with a narrow panel.

## 1.39.0ai (2026-12-27)

The Settings menu again, after the user found 1.39.0ag bland and too much tucked away. Not pushed yet. No benchmark was run. Unit tests and `check-companion.mjs` (with the companion built earlier) pass, and Settings was clicked through in Chrome with demo data. Not tried in Tuff or Firefox.

### Changed
- The Settings menu has controls of its own: the model with its maker's icon, reasoning, the expert switch, tab access and permission, with a line saying what the permission means. Each is a stand-in for the one on its page (`data-mirror`).
- The other rows have coloured icons and a second line saying what is set.
- Only Choose hosts by, Block pricey hosts and Prices are still under Advanced.
- Pages slide in and back out, or fade when reduced motion is on.

## 1.39.0ah (2026-12-27)

Looks only; nothing that affects a run. Unit tests pass, and the panel was checked in Chrome with demo data, dark and light. Not tried in Tuff or Firefox.

### Changed
- The Companion panel opens with a banner of the apps it links: Claude, ChatGPT and T3 Code, then TuffAgent, then 1Password. The icons are in `icons/apps`, taken from the Mac apps.

## 1.39.0ag (2026-12-27)

Settings reorganised, for the user to try before it is pushed. No benchmark was run. Unit tests and `check-companion.mjs` (with the companion built earlier) pass, and the Settings pages were clicked through in Chrome with demo data. Not tried in Tuff or Firefox.

### Agent behaviour
- Only wording: what the agent is told about blocked and read-only sites, `run_js` being off and the form-fill profile names the settings' new places.

### Changed
- Settings opens on a menu of seven pages and Shortcuts, instead of 13 sections on one scroll. Each row shows what is set now. Rarely needed settings are under Advanced on their page; search covers them all.
- The expert's settings and the two sync switches have pages of their own, under Model and under Usage and data. Suggest notes after runs is inside Notes for specific sites.
- Activity rows and Technical details are one setting, Step detail: Compact, Verbose or Technical (`density` and `technical` are still what is stored).
- The menu's Model row shows the icon of the model's maker.

## 1.39.0af (2026-12-27)

A review's list of feature gaps and additions, one commit each. No benchmark was run. Unit tests, the companion's Go tests (macOS; vetted for Linux and Windows) and `check-companion.mjs` pass. Browser suites pass in Chrome except three virtual-list checks in `dynamic`, which ran out of time while a game was using the computer; 1.39.0ae fails them on it too. Site tools were tried on stand-in pages only. Not tried in Tuff or Firefox, on the live sites, with real provider APIs or with the real 1Password app.

### Agent behaviour
- The fallback model can be on another provider.
- Reasoning effort is sent to Kimi, Qwen, Grok, Mistral and custom endpoints that take it. Google Gemini is a provider of its own.
- `scroll` with `find`: a list that draws a frame late gets the whole `SCAN_MAX_MS` (9 s, was `SCAN_MS`, 4.5 s), and a search that ran out of time says how far it got instead of that the text isn't there.
- Every site pack tool takes `tab_id`.
- Canva: `canva_set` rewrites text, `canva_delete`, `canva_page`; less used tools wait behind `canva_more` unless the request points at them (schema for a small edit 5,052 → 3,162 characters).
- Google Sheets: the opening read is `gsheets_read`; rows and columns can be inserted and deleted, cells coloured and merged. Google Slides: text boxes can be read, edited and added.
- GitHub: reviews, merging, labels, Enterprise hosts. Gmail: labels, attachments. Notion: insert before or after a block, delete a block; `replace_block` on an empty block no longer selects the whole page.
- Site packs work in Firefox: all of GitHub, Gmail and Notion, and reading for Docs, Sheets, Slides and Canva.
- `blob:` PDFs, Word, Excel, PowerPoint and EPUB files can be read.
- MCP: extra headers, tools switched on and off, resources and prompts as a tool each, up to `MAX_TOOLS` (40) a server. Servers that are programs on this computer run through the companion: 30 s to answer when a run starts, `LOCAL_CALL_MS` (120 s) for a call.
- `sign_in`: up to 100 logins of a site (was 20), its own host's first; a username or password in a field of the user's own is found; kept to the vaults the user picks.

### Added
- Scheduled tasks can be edited, and show their past runs. Saved prompts with page variables, `/run`, and an offer on chosen sites. A context meter.
- Sync notes and prompts, off by default, scheduled tasks included (`listsync.js`). A task arrives switched off.
- Companion: `server add`, `list` and `remove`; `browser_look`, `browser_file` and `tuffagent file`; progress and cancelling for MCP clients. Calling off `browser_run` stops its task. Still 0.4.0, which hasn't been released: rebuild it to get these.

## 1.39.0ae (2026-12-26)

Fixes for a review's high and medium findings, one commit each. No benchmark was run. Unit tests, all browser suites and `check-companion.mjs` pass in Chrome. Not tried in Tuff or Firefox, on the live Gmail, Notion, GitHub or Google sites, or with the real 1Password app.

### Agent behaviour
- Blocked sites: nothing of one comes back through canvas pictures, missed-target errors, downloads or a focused frame that can't be placed. `navigate` and `tab_open` take web addresses only.
- Creating or removing a bookmark counts as a change: it asks when asking is on, and no longer runs in parallel. `canva_download` asks in the strictest mode.
- Read-only sites allow opening a Gmail thread, a Notion page, a slide or a sheet tab.
- The expert's reasoning effort is fitted to what its model takes. Memory notes are written with thinking off.
- A Claude reply that is cut off is asked for again, as a dropped connection is. Taking over stops reads, expert calls and MCP calls at once.
- Time spent paused or waiting for the user no longer counts as working time.
- Notion, Gmail and GitHub tools scroll a control into view before clicking. `notion_write` replaces a block only with the caret in it. `gmail_compose` leaves the user's own drafts alone, checks the recipients and checks that the message went.
- Google Docs reads asked for together run one after the other.
- `sign_in` finds the button in other languages and inside web components, and enters a saved code where a text message is only offered.

### Fixed
- Clicks and drags in scaled frames, closed components and frames of another site; dialogs that close by themselves; dialogs and pasting in Firefox frames.
- Google Docs: the whole outline with `offset`, deleting a chosen match, white cell backgrounds, checklist items already as asked. Google Sheets: csv and tsv keep to the range and query, and batches over several sheets are checked in each. Google Slides: each slide is counted once.
- GitHub issues can be created past a template chooser. Gmail stars the row that was asked for. Second Google accounts work in Sheets and Slides.
- PDFs with an unclosed text span, CMYK scans or no stated length; spreadsheets with sheets named like cells, single-quoted attributes or damage.
- Companion: one stalled agent no longer holds up the others, long messages don't end the connection, and logins saved for an app or another localhost port aren't offered. Its version is still 0.4.0, which hasn't been released: rebuild it to get these.
- Setup keeps the keyboard inside it, and the microphone stays lit when an earlier dictation ends late.

## 1.39.0ad (2026-12-26)

No change to agent behaviour. No benchmark was run.

### Changed
- The ready-made companion for macOS, Windows and Linux is part of TuffAgent's own GitHub release, not one of its own as 1.39.0ac says. The Release workflow builds it, tries the install command on all three systems, and only then sends the extension to the stores.
- The command on the Companion page takes the companion from the release of the TuffAgent it is shown in. In a lettered build it takes the latest release's, so it gives a 404 until the first release after 1.39.0.
- The install command passed on GitHub's macOS, Windows and Linux machines in every shell they have, with the downloads served locally.

## 1.39.0ac (2026-12-26)

No change to agent behaviour: same prompt, tools and defaults. `sign_in` still joins the tools only while 1Password is on, which installing the companion now does by itself where the 1Password app is present. No benchmark was run.

### Added
- A Companion button at the top of the panel, between History and Settings, opens a page of its own. Before it is installed the page gives one command for the user's system; Copy command also asks for the permission, turns the companion on and waits for it. Settings keeps two lines that open the page.
- The command needs nothing installed first (no Go, no command line tools). It downloads a ready-made program from the GitHub release `companion-v0.4.0`, checks it and installs it in the user's account. The release has to be published for the command to work: push the tag `companion-v0.4.0`.
- Companion 0.4.0 finds the 1Password account's name in the app's own list. After an install with the 1Password app present, 1Password is turned on, the name filled in and the connection tested. With several accounts the user picks one.
- While 1Password's own Developer switch is off, the page says so and goes on by itself once it is on.
- An older companion shows "Update ready" with the same command, and is started again as the new one without restarting the browser.
- Checked in Tuff with the downloads served locally and a stand-in 1Password: a new install, and an update from the Swift 0.2.1. The real 1Password app's account list hasn't been read yet.

## 1.39.0ab (2026-12-26)

### Agent behaviour
- No change to the prompt, tools or defaults. No benchmark was run.

### Changed
- The card that asks which 1Password login to use is headed "Sign in with 1Password?" with the 1Password logo, like the one for a single login, instead of "Question". Its hint reads "Pick a login, or skip to not sign in."

## 1.39.0aa (2026-12-26)

### Agent behaviour
- With Full Access, `sign_in` no longer takes the first login when a site has several. It fills in nothing, gives the model their usernames and titles, and the model calls it again with `account`: one extra step, only when the choice is open. A name that matches no login, or several, gets the list too. One login, a clear name, or the login already used on that site in the run goes straight through.
- A refused login is no longer swapped for another by itself: the model has to name one. Each is still tried at most twice on a site.
- `sign_in`'s `account` description mentions the listed logins (every permission, only when 1Password is on). Ask-first runs still show the user the card, and the model gets no list.
- Checked with the unit tests and `scripts/check-companion.mjs` (stand-in 1Password and model). No live model, no real 1Password account, no benchmark.

## 1.39.0z (2026-12-26)

### Agent behaviour
- With Permission on Full Access (`S.confirm` `off`) nothing waits for the user. The prompt says so in place of "ask the user to confirm with ask_user first", and four other lines that told it to stop or ask are left out. `ask_user` returns at once and tells the model to choose. Prompts for the other two permissions are unchanged.
- `sign_in`'s description no longer says it asks the user (every permission, only when 1Password is on). With Full Access its results point to the user's mailbox for an emailed code.
- No live model run and no benchmark, so whether models follow the new wording is untested. The panel itself no longer asks whatever the model does.

### Changed
- Full Access no longer asks before uploading a file from disk, typing a password, card number or code you didn't give it, or using an MCP tool. Each is noted in the exported log (`approval`, `auto: true`).
- Full Access signs in with 1Password without asking. With several logins it takes the first, moves on when a site refuses one, tries none more than twice, and tells the model which it used. If 1Password doesn't answer in 90s (`VAULT_MS`) the run goes on without it.
- Scheduled tasks follow Full Access: they get 1Password and nothing is refused. Before, they were held to "Ask before risky actions".
- Unchanged: runs other agents start through the companion always ask, spending and time limits still pause or end a run, and site rules still hold.

## 1.39.0y (2026-12-26)

### Agent behaviour
- No change to the prompt, tools or defaults. No benchmark was run.

### Fixed
- A permission picked less than 1.5s before the panel closed went back to the earlier one at the next start, because sync still had it. Permission picks now sync at once. Other settings still sync 1.5s after the last change. Checked in Tuff.
- The tooltip on the button beside the message box follows a permission changed in another window or by sync.

## 1.39.0x (2026-12-26)

### Agent behaviour
- Changing the permission (`S.confirm`) mid-run now counts from the agent's next action; it used to wait for the next run. The run's prompt keeps the wording it started with, so prompt caching isn't affected.
- The error when the locked tab was closed says "switch Tab access to Everything". Nothing else the model sees changed. No benchmark was run.

### Changed
- The menu beside the message box has two groups, Permission (Full Access, Ask before risky actions, Always ask) and Tab Access (Everything, Active Tab, This Tab), without descriptions. The button's tooltip names both choices.
- "Ask before acting" is Permission in Settings, with the same three names there and in first-run setup. Stored values and the default (Ask before risky actions) are unchanged. Settings search still finds the old names.

## 1.39.0w (2026-12-26)

### Agent behaviour
- The error when the locked tab was closed says "switch to Full Access mode" again, as before 1.39.0t. Nothing else the model sees changed. No benchmark was run.

### Changed
- Tab access choices are Full Access, Monitored and Locked, in the menu, Settings and first-run setup. Settings search also finds the names used in 1.39.0t and Confined.
- The tab access button shows only its icon and chevron at every panel width. The name is in its tooltip and menu.

## 1.39.0v (2026-12-26)

No change to agent behaviour: same prompt, tools and defaults. No benchmark was run.

### Fixed
- The "Scroll to end" pill no longer shows on the start screen when the panel is too short to fit it. Checked in Tuff.

## 1.39.0u (2026-12-26)

No change to agent behaviour on a Mac: same prompt, tools and defaults. On Windows and Linux, `sign_in` joins the tools once the user turns the companion and 1Password on. No benchmark was run.

### Changed
- The companion (now 0.3.0) runs on macOS, Windows and Linux. It is rewritten in Go; the messages to the extension, the pairings and the folder on a Mac are the same, so a 0.2.1 already installed keeps working.
- Settings shows Companion and 1Password on Windows and Linux too, and leaves them out only on Android and ChromeOS.
- Installing takes one command and no copy of the source: `go run github.com/beckettclarke/TuffAgent/companion@main install --extension <id>`. It needs Go instead of Xcode.
- The Tests workflow runs the companion's unit tests and `check-companion.mjs` on all three systems.

## 1.39.0t (2026-12-25)

### Agent behaviour
- The error when the locked tab was closed now ends "Pin another tab or switch Tab access to All tabs." (was "switch to Full Access mode"). Nothing else the model sees changed: same prompt, tools, defaults and stored settings. No live model run. The scripted `office-flow` replay ran at a median of 3.73s over 3 runs, with no failed calls.

### Changed
- A finished run's steps and thinking fold into one row ("7 steps · 12s") above the answer; click it to open them. Its cost, tokens and version show on hover. It stays open in Verbose, when the run has no answer text, when a step is already open, or when you have scrolled up. Runs with no steps have no row.
- What the agent is doing now shows once, in the strip above the composer. The waiting row, spinner and shimmer in the step list are gone.
- Step, thinking and run times under a second are left out. A step's exact time is on hover.
- Checklist updates are left out of the step list unless they failed or Verbose is on; the plan bar shows them.
- The approval card asks about the action itself ("Click “Place order”?") and leaves out the control's internal ID.
- Pinned rules, attached files and queued messages share one row above the composer. Queued messages open from a chip.
- Copy and edit float beside a message instead of taking a row, except on messages with several versions.
- Tab access choices are All tabs, Follow along and One tab, with the name on the button when the panel is wide enough. Settings search still finds the old names.
- The start screen lost its second logo, the 01–04 numbers and Lifetime stats (still in Settings › Usage and data). The PRO badge is gone.
- The text meter is no longer redrawn while the line indicator is in use.

### Fixed
- The plan bar and note suggestions showed oversized text, from a font variable that didn't exist.
- The status strip stopped short of the card's edge while the agent was asking something.

## 1.39.0s (2026-12-25)

### Agent behaviour
- Text the model can see that says where a setting is (blocked and read-only site messages, the `run_js` off error, consult and MCP errors, the profile text in the prompt) names the new places. Nothing else in the prompt, tools, defaults or stored settings changed. No benchmark was run.

### Changed
- Settings is one scrolling list of 13 titled sections with a labelled rail to jump between them, in place of the tabs. Click a setting's name for its explanation. Search still finds settings by their old names.
- Companion has its own section. 1Password is under Logins and forms, with a link to the companion when it needs it.
- "Fastest providers" and "Routing" are one setting, "Choose hosts by". "No step limit" and "Max steps" are one, "Steps per run", where empty means no limit. Spending caps also use empty for no limit.
- Renamed: Trusted input is Real mouse and keyboard, Loader is Working indicator, Everywhere is Instructions for every run, On specific sites is Notes for specific sites.

## 1.39.0r (2026-12-25)

### Agent behaviour
- No change.

### Changed
- Removed the note above the chat that offered to block banks and keep email read-only. First-run setup still has the choice, and Settings › Agent › Site rules still has "Add banks and email". Rules already added stay.

## 1.39.0q (2026-12-25)

### Agent behaviour
- No change.

### Changed
- `sign_in` is shown as a chip like the expert's, with the 1Password logo, "Signing in with 1Password" and the moving border while it works. The logo is also on the approval card, its record in the chat and the status line.

### Fixed
- The expert's chip had no card (border, background, rounded corners) since 2026-12-10: a broken comment in `sidepanel.css` made browsers drop the rule. A unit test now checks the comments.

## 1.39.0p (2026-12-25)

### Agent behaviour
- No change.

### Fixed
- Settings said "Allowed. Connecting can take a minute or two" forever after TuffAgent was reloaded or the browser restarted. Tuff forgets an optional permission then, so nothing could connect. Settings now says so and shows an Allow button. Checked in a Tuff debug build with the real permission prompt: reload, refuse, allow, 1Password test, browser restart. The companion is unchanged (0.2.1).

## 1.39.0o (2026-12-25)

### Agent behaviour
- No change without the companion. `sign_in` waits up to 5 seconds for the companion to come back instead of failing at once.

### Fixed
- Settings kept saying "Not installed yet" after the companion was installed, and hid the 1Password account field. It now asks again every 3 seconds while open, and uses a new connection when the old one goes silent.
- In Tuff the companion lost its connection after about 35 seconds and came back up to a minute later, because Tuff puts the background script to sleep. The companion (0.2.1, install it again) now keeps it awake while it is on. Checked in a Tuff debug build: connected for 65 seconds until it quit, then a full sign-in with the stand-in 1Password.
- Tuff is called Tuff in `tuffagent status`, not Browser.

## 1.39.0n (2026-12-25)

### Agent behaviour
- No change.

### Fixed
- Settings and the companion's error message name the 1Password setting as the app does now: "Integrate with 1Password SDKs".

## 1.39.0m (2026-12-25)

### Agent behaviour
- No change with 1Password off: same prompt and tools (28,965 characters). `office-flow` replay beside 1.39.0l: median 3.78 s against 3.79 s, 3 runs each, all passed.
- With it on, runs get one more tool, `sign_in` (538 characters). It asks the user, fills and submits the sign-in form, goes through username, password and code steps, and empties the password again if the site refuses it or the run is stopped. The time spent waiting for the user or 1Password isn't counted as working time. Scheduled tasks don't get it.

### Added
- Signing in with 1Password (Settings › Agent › Companion › 1Password, off by default). The companion (now 0.2.0, install it again) reads logins from the 1Password app and gives a password only to a page that matches the login's website. The model never sees it.
- `scripts/check-companion.mjs --part logins`, with a stand-in for 1Password. Not yet run against the real 1Password app, a real site, a real model, Tuff or Firefox.

## 1.39.0l (2026-12-25)

### Agent behaviour
- No change to ordinary runs: same prompt, tools and loop. `office-flow` replay: best 3.72 s, median 3.80 s, 3 runs, all passed (no older build beside it).
- A run started through the companion is a Confined run in a background tab with a note added to its message: which agent gave it, and who answers what. Ask before acting counts as at least "Pay, send, delete", the agent's spending and time limits can only lower the user's, and with no time cap set it stops after 60 minutes (`RUN_MINUTES`).

### Added
- The optional Mac companion (Settings › Agent › Companion, off by default): other agents, such as Claude Code over MCP, can start runs, wait for them, steer, pause, stop and answer their questions. The user allows each agent once, and only the user can approve actions. New optional permission `nativeMessaging`, given back when the switch goes off. The program is in `companion/`.
- `scripts/check-companion.mjs`: all of it in headless Chrome with a stand-in model. Not yet run in Tuff or Firefox, with a real model, or through the browser's own permission prompt.

### Changed
- The approval card says which agent asked, in a run another agent started.

## 1.39.0k (2026-12-25)

### Agent behaviour
- `byLabel` in `content.js` now refuses to guess when a risky control's exact label (`RISKY` / `ASK_RISKY`, e.g. `Delete`, `Remove`, `Send`, `Pay`, `Archive`) matches more than one element and neither `near` nor `nth` is passed, returning each match's ref and row/card context instead of clicking the first visible match. Non-risky duplicate labels keep picking the first visible one with the match count note. Checked with `fixture.html` (119/119); not live-benchmarked.
- System prompt site-pack hint lists Docs, Sheets, Slides, Canva, Gmail, GitHub and Notion (1 character shorter; standing tool schema unchanged).

### Added
- Four new Chrome site packs (`sites/gslides.js`, `sites/github.js`, `sites/gmail.js`, `sites/notion.js`) registered in `sites/index.js`, with unit tests (`test/gslides.test.mjs`, `test/github.test.mjs`, `test/gmail.test.mjs`, `test/notion.test.mjs`) and Ask-before-acting approval hooks (`askMode`, `askUser`) exposed on site-pack `API` in `tools.js`. Checked in Node unit suites (`node test/unit.mjs`); not exercised against live sites.

## 1.39.0j (2026-12-25)

### Agent behaviour
- A view of the screen (`viewportOnly`: what an action returns after a major update, `read_page` with `viewport_only`) lists what an open modal dialog has past the edge of the window, marked `·off`. A calendar opened by a field near the bottom of the window used to come back as its month heading alone, which cost another read. Rows scrolled out of a list inside the dialog are still left out. Such results are longer, within the same character limit. No replays run.

## 1.39.0i (2026-12-25)

### Agent behaviour
- `drag_paths` and `reorder` are on (out of `DISABLED_TOOLS`; `surface_inspect` stays off). Standing schema 27,503 → 28,965 characters, 37 tools; the test ceiling is 29,000. Not run with a real model. In the `bursts` replay (scripted, 6 runs each) wiring three lines took about 2.5 s with `drag_paths` and 1.9 s with three drags in one `batch`, in the same number of rounds, so any gain has to come from the model choosing it where it would have dragged one at a time.
- `drag_paths` aims each drag afresh, waits for the line and says what it drew, as `drag` does. When its ends are controls of their own and all given by ref, it makes them as a batch of drags. Refs in an embedded frame work.
- `reorder` takes the rows' drag handles as well as the rows, names any row left out, and says whether the list ended in the order asked for.
- `drag` in an SVG drawing: "a new line now joins the two" is also said when the editor draws its shapes anew with the line, when the start was given as a point, and when the parts are buttons. In the last case a line added a beat late used to be reported as "did not move", a failed drag.
- Replays `bursts`, `pipeline`, `wiring` and `gauntlet-medium` passed, 2 runs each.

## 1.39.0h (2026-12-24)

### Agent behaviour
- A whole-viewport screenshot of a hidden tab on a high-density screen is drawn by Chrome at the size the model gets (`scaledClip`), instead of at full size and shrunk here. Measured at 2× on `heavy-page.html`, 9 captures each, two rounds: 215 → 123 ms and 209 → 137 ms. Text in it is a little sharper. The tab in view, crops, saved files, zoomed pages, pages that scroll sideways and 1× screens are captured as before.
- `pixel_changed` is `null` when one of the two screenshots was scaled that way and the other wasn't (the tab went from hidden to in view, or back).
- Ref tags and the legend leave out controls scrolled out of a list inside the page. They were drawn over bare page and used up the 120 tags.
- Replays with real throttling (1× screen, 3 runs each, no older build beside them): `wiring`, `gauntlet-medium` and `office-flow` all passed.

## 1.39.0g (2026-12-24)

### Agent behaviour
- No change to ordinary runs: same prompt, tools and loop. `office-flow` replay against 1.39.0f, 10 runs each, turn about: best 3.87 s and 3.84 s, median 5.15 s and 4.82 s on a busy machine, all passed.
- A scheduled run is a Confined run in a background tab with a note added to its message: nobody is watching, plus what it reported last time. Approvals are refused, questions are skipped, and Ask before acting counts as at least "Pay, send, delete". It stops at a spending or time cap, or after 20 minutes (`TASK_LIMIT_MS`).

### Added
- Settings › Agent › Scheduled tasks: hourly, daily, weekday or weekly prompts, with Run now and the last result. `background.js` keeps one alarm and opens `sidepanel.html?task=<id>` in a background tab, which runs the task and closes. It waits while another run is going, and a missed time is made up for once. New permission: `alarms` (no install warning). Checked in Chrome with a scripted model and real tab throttling, not in Firefox.

### Changed
- The drop-downs in Site rules look like the other settings.

## 1.39.0f (2026-12-24)

### Agent behaviour
- `RETRIES` 5 → 4: a failed model call is given up on, or handed to the fallback model, one retry sooner. Slow starts still don't count. Not measured.
- `read_context` on an attached scan now returns fax (CCITT Group 3 and 4), JBIG2 and one-bit pages as pictures (`fax.js`, `jbig2.js`). They used to be named as unreadable. JPEG 2000 still is. No change to prompts or tool schemas.

### Added
- MCP servers that sign in with OAuth (`mcpauth.js`): Connect opens the server's sign-in page in a tab, and the sign-in is renewed by itself. When it can't be, the server's row in Settings has a Sign in button. No new permission: the panel reads the answer from the tab's loopback address. Checked in Chrome against a local test server, not against a real provider or in Firefox.

### Measured
- Hidden tabs on a busy machine: at a load of 140 to 200 on 8 cores, hidden calls took up to 15 s. Traced calls spent it inside single script calls that wait for nothing, not in our waits, so nothing was changed. At a load of 30 to 44, hidden medians were 81 to 227 ms for `read_page` and `click`.

## 1.39.0e (2026-12-24)

No change to prompts or tools.

### Changed
- The line that moved under the panel's header during a run is gone.

## 1.39.0d (2026-12-23)

No change to prompts or tools.

### Changed
- Running steps in the chat no longer have a line moving under them.
- Running steps show a circle spinner instead of the dots loader. Waits keep their progress ring.

## 1.39.0c (2026-12-23)

No change to prompts or tools.

### Changed
- Every `wait` now shows its progress (ring in the chat step, bar on the strip, no line loader), including waits under a second.
- A `wait` inside a `batch` does too: while it runs, the step and the strip show the wait, then go back to the batch.

## 1.39.0b (2026-12-23)

No change to prompts or tools.

### Changed
- During a timed `wait`, the line loader round the prompt box is hidden; the strip's progress bar stays.
- The waiting step in the chat shows its progress as a ring in place of the dots loader, instead of a bar under the row.

## 1.39.0a (2026-12-23)

### Agent behaviour
- Waiting: the prompt and the `wait` tool's `ms` description now say to avoid long fixed waits (over about 10 s) unless strictly necessary: a duration the page shows, with nothing on it to signal the end. Prompted by a 90 s wait seen in a run, context unknown. Guidance only: `WAIT_MAX` (300 s) and `FIXED_WAIT_FREE` (8 s, needs `reason`) are unchanged. Not measured.

### Added
- A progress bar on the running step and the activity strip during a `wait`. It fills over the length of a fixed wait, or the time limit of one that ends early when its condition is met. Not shown for waits under 1 s or inside a `batch`.

### Changed
- Wait labels read in seconds (`Waiting 90s`), minutes past two (`2m 30s`), and milliseconds only under one second.

## 1.38.0i (2026-12-22)

No change to prompts or tools.

### Changed
- History rows: provider icon on the left, title (up to two lines) over the model's full name, and time, duration and cost in a right-hand column. The step count, model id, first message and full date moved to the row's tooltip. Star, ⋯ and delete take the right column's place on hover instead of reserving space beside it, which is what cut the text off.
- History headings are plain text instead of small tracked capitals; Import and Export all are quieter; the note under the list is gone (that keys are never exported is in Export all's tooltip).

### Fixed
- Opening History or the model picker could scroll the whole panel out of place: the search field took focus while the sheet was still sliding in.

## 1.38.0h (2026-12-22)

### Changed
- Composer model chip: when the full model name does not fit in the available space, drop the leading provider or brand name already shown by its icon (`shortModelName`, e.g. "DeepSeek V4.1 Flash 1017" → "V4.1 Flash 1017", "Claude Opus 5.6" → "Opus 5.6"), and restore the full name when the row widens. No change to prompts or tools.

## 1.38.0g (2026-12-22)

Medium, 3 runs on DeepSeek V4.1 Flash, different seeds: 00:40, 00:48 and 00:51 (par 01:30); 115 of 115 each time with no misses; $0.014–0.016 and 542k–716k tokens a run. Against the 3 runs of 1.38.0f, on average: 60 s → 46 s, $0.022 → $0.015, 784k → 605k tokens. Drop a pin is still the longest and varies most (00:08, 00:17, 00:20). Taken from screenshots, so whether the expert was called is not known; Count the shapes took 00:03, 00:05 and 00:06.

Fixes for what two exported Medium runs of 1.38.0f showed: a wrong first count (109/115) and a 33 s Drop a pin. The new `wiring` replay (no model) passes in Chrome.

### Agent behaviour
- Expert: a question that has to be worked out goes to it before the agent tries it. The prompt no longer says such questions override "keep thinking short" (it had since 1.8.0). In 6 logged expert calls (1.8.1–1.36.1) the reply that made the call took 3.9 s median and 8.2 s at most, mostly spent working out the answer first.
- Counting in an image goes to an expert that can see, instead of the agent listing the shapes itself (1.38.0f). The agent took a blue triangle for a purple one; in 4 logged counts the expert's first answer was right each time. Expect one more expert call a Medium run: 3–6 s and about $0.004–0.006. Without a seeing expert the agent still lists them.
- `batch`: other steps (Submit) may follow coordinate drags. A coordinate drag placed after another kind of step is held back with what follows it (`plan.cut`) and the rest runs, where 1.38.0f refused the whole batch. Steps after the drags are held back when any drag changed nothing.
- A batch whose lines all joined their two ends says so once more at the end, and that the picture needs no tracing. One run spent 1,390 tokens and 7 s tracing them.

### Fixed
- `screenshot` with `regions` in a view's own pixels (`space:"image"`) read them as page pixels, so the crops missed or failed. In the 33 s pin run this also raised reasoning to medium and dropped the cached prompt; estimated cost 8–10 s.

## 1.38.0f (2026-12-22)

Medium, 3 runs on DeepSeek V4.1 Flash, different seeds: 00:51, 01:02 and 01:06 (par 01:30); 115, 115 and 109 of 115; $0.018–0.024 and 709k–886k tokens a run. The 109 is one wrong first answer on Count the shapes, so the build does not meet the 115/115 bar yet. Drop a pin varies most (00:12, 00:18, 00:33). There is no Medium run of 1.38.0e to compare with.

The estimates below come from replaying 19 exported chats. In the scripted replays (`bench-replay`, no model) four scenarios pass with engine time unchanged from 1.38.0e, and the `long-run` requests go from 23.1 MB with 183 images to 11.7 MB with 48.

### Agent behaviour
- Hosts (`routing.js` `PICK`, `pickHosts`): OpenRouter hosts are ordered by the time of a whole round, first token plus writing speed, once enough of them are known. Before, only the first token counted.
- Slow start: a run's first calls get their limit from earlier runs' `routeBase` (`FIRST_FACTOR` 6, `FIRST_FLOOR_MS` 8,000).
- Reasoning: only looks that got nowhere raise it mid-run (`ProbeCount`), not checks on finished work (`closingStretch`), because a raise usually drops the cached prompt. Visual tasks start at medium (`VISUAL_TASK`), and so do notes and study guides (`WRITING_TASK`).
- Screenshots: `KEEP_IMG` 2 → 1, `IMG_STEP` 3 → 2, and one left behind goes after `IMG_STALE` 6 replies. Estimate: 2.2 → 0.7 images a call, input cost down 6–9%.
- Old tool results are cut every 40 instead of 20 (`trimBlock`, `LONG_STEP`) where a cache read is at least 20 times cheaper than input and the context is 200,000 tokens or more. Estimate: input cost down 9% on DeepSeek 1214 prices and 5% on Opus 5.5, about the same at 10–12 times. The `llm` log entries carry `trim_block`.
- Tool descriptions: 31,489 → 27,087 characters before the additions below; ceiling 31,500 → 28,000.
- Google Docs: a run on a document opens with its text, not a screenshot (`OPENING_READ`). Seven of the 14 Docs tools are offered only when the chat's messages point at them (`parts`, `packTools`); the rest run through `gdocs_more`. A plain writing task sends 5,200 fewer characters of tools per call. Attached files or pictures, or a request that points at instructions elsewhere, offer all 14.
- Google Docs exports are reused for up to 3 minutes while Docs has not saved since (`EXPORT_SAME_MS`), instead of 30 s.
- `paste` and `gdocs_write` say "Read back: all N lines are there" when they are, and the prompt says that needs no second look.
- `tab_open` in the background returns the top of the page (`TAB_DIGEST`, 2,000 characters).
- `batch` takes coordinate drags measured on the same view (`measureDrags`). Two actions in a row that could have been one batch get a `<batch_tip>`, at most twice a run (`BatchHint`). 151 of 1,421 logged rounds could have been batched.
- Counting: the prompt and the expert both count from a numbered list of positions, and an expert's answer whose total and list disagree is flagged (`countMismatch`, `consult_count_off`).
- The expert is called only for answers that have to be worked out, not for product picks or facts on the page.
- Panning a map: a drag that moves nothing in the whole view notes that edge as reached (`PanLog`), and the `drag` description says to zoom out, then sweep edge to edge.

### Fixed
- `gdocs_comment` posts a draft that stayed open, and reaches a thread whose card is off screen.
- `menu` looks inside submenus for an item the open menu does not have, and reads "&" as "and".
- `run_js` finds a frame by name, and a script's error names the tool that does the job.

### Changed
- Model picker: of the DeepSeek V4.1 Flash versions only 1017 is pinned, marked as our pick. The undated name was pinned first and is the September version.

## 1.38.0e (2026-12-22)

### Changed
- Reverted all of 1.38.0d: the new chat screen, its suggestions and the composer placeholder are back to how they were in 1.38.0c.

## 1.38.0d (2026-12-22)

### Changed
- New chat screen leads with the current tab: its icon, site and title (`pageHeading` drops the site's own name and unread counts) replace the badge and "What should we get done?", which stays for pages the agent can't work on. Suggestions are one list, lifetime stats lose their box (run count is now only in Settings › Data), and the composer says "Ask about this page".
- "Use with N other tabs" adds this window's other tabs, up to 8, to the message as references. Hidden when Confined.
- GitHub repository suggestions: "Find a good first issue" and "What changed in the last release" replace "Summarize this page" and "Compare open tabs". Only the prompts these buttons send changed, not the system prompt or tools.

### Fixed
- Confined offers only suggestions that work within one tab, and switching tab access no longer leaves generic suggestions on a site that has its own.

## 1.38.0c (2026-12-17)

### Changed
- Voice input: each new word blurs and fades in over 380 ms (`VOICE_FADE_MS`), and words the browser may still revise stay grey until it settles them, then turn the normal text colour. Drawn with CSS highlights (`voice-draft`, `voice-in-1…5`), so the composer's text is unchanged; off under reduced motion. No change to prompts or tools.

## 1.38.0b (2026-12-17)

### Changed
- Voice input types straight into the composer: the phrase still being heard is written in place and rewritten as the browser revises it, instead of waiting in a grey line under the box until it's final. Pressing send mid-sentence sends what's shown and stops listening, so the late final result can't land in the emptied box. No change to prompts or tools.

## 1.38.0a (2026-12-16)

### Agent behaviour
- Cookie banners inside cross-origin frames (`obstacles.js`, `content.js`, `tools.js`): TrustArc's `Manage Preferences` now follows `frame2` into its cross-origin settings iframe (`trustarcframe`: Required Only, Submit Preferences when optional toggles are off, or Close/`close2` back-out when toggles are on). Unknown platforms in cross-origin overlay iframes are now detected on the main page (excluding payment/chat/ad/video embeds) and scanned in plain flow inside the frame; notices with unrecognised buttons report their frame refs, non-cookie overlay frames stay silent, and dismissing a framed banner now takes a fresh post-dismissal snapshot. Not benchmarked.
- Gecko `<input type="month">` / `<input type="week">` fallback (`content.js`): honours the declared `type` attribute when Gecko reports `el.type === "text"` (with `Month YYYY` parsing fallback for SpiderMonkey) so snapshots report `type=month` and spelled-out month values format to `YYYY-MM`.
- Gecko `caretCheck` (`content.js`): computes expected caret movement directly for `<input>` (and falls back for `<textarea>` when `Selection.modify` does not control it) so swallowed Home/End keys are reported on Firefox/Zen.

### Fixed
- Firefox/Zen 1.24.3b gate (`test/frames-checks.js`, `test/checks.js`, `test/stream-checks.js`, `scripts/run-firefox-checks.mjs`): allow Gecko's non-colliding frame-side child index for shadow-tree iframes, scroll `#pad` into view before `surfaceInspect`, wait for two 250 ms clock ticks before asserting `arrived` block counts in `stream.html`, and allow Chrome-only `version_name` in expected Gecko manifest warnings. All 15 Chrome fixture suites and all 19 Zen 1.24.3b Firefox gate sections pass.

## 1.37.0e (2026-12-16)

### Changed
- Setup's Expert screen: the provider is a button that opens a list (Same as primary first, then each provider) with its icon and whether it is connected or needs a key, instead of a native select. Arrow keys, Home / End, Esc and a click outside work as in the tab-access menu. No change to prompts or tools.

## 1.37.0d (2026-12-16)

### Agent behaviour
- New installs get the expert on: setup's Expert screen starts switched on, on the main model's provider ("Same as primary"), suggesting GPT-6.2 Sol (selected), Claude Opus 5.5 and Gemini 4 Neon on OpenRouter. Before, the onboarding switch was off and the expert was Claude Sonnet 5.5. Settings defaults (`DEFAULTS.consult`) are unchanged, so existing installs and Reset are not affected. No prompt or tool changes. Not benchmarked.

### Changed
- First-run setup is six screens instead of one, with a row of dots for the steps (the current one is a line; dots for screens already seen go back to them): 1. provider grid (two columns, icon and name), then key and model, with DeepSeek V4.1 Flash 1017 (trophy), GPT-6 Luna and Claude Haiku 5.5 suggested on OpenRouter, any other model ID, and a base URL for a custom endpoint; 2. expert; 3. spend limits per run, per day and time per run; 4. Ask before acting, and the banks / webmail site rules (on, and no separate banner afterwards); 5. tab access; 6. the open shortcut, the debugging bar, history and bookmarks, what leaves the device, how to stop a run, and on Firefox a button for all-sites access.
- Each Continue saves its screen. A panel closed part-way resumes at the screen it reached (`setupStep` in local storage).

## 1.37.0c (2026-12-16)

### Added
- Question card keys: Enter is Next / Submit (on a focused choice of a single-choice question it picks that one first). In the Other box, which is now a growing text area, Enter is a new line and ⌘⏎ (Ctrl+Enter off a Mac) is Next / Submit. The button shows the key (⏎, or ⌘⏎ / Ctrl ⏎ while typing in the Other box). No change to prompts or tools.

## 1.37.0b (2026-12-16)

### Changed
- Cards that need the user now take the composer's place in the bottom bar instead of sitting in the chat: `ask_user` questions (with their own Stop), Approve / Deny, the spending and time cap's Continue / Stop, and `request_help`'s reply box (with a new Dismiss that brings the composer back). The status row with Take over stays above. The chat keeps a grey record of each with how it ended.
- The question card and those records are greys, black and white; no yellow.
- A reply typed in the composer no longer answers an open question (the composer is hidden while one is open), so `ask_user` results no longer have a "replied in the chat" form. No change to prompts or tools.

## 1.37.0a (2026-12-16)

### Agent behaviour
- New standing tool `ask_user`: 1–4 questions in one call, each with up to 6 choices (one or several) and an Other box the panel always adds. The run waits on the card and the answers come back as the tool result; the wait counts as held time, not toward the time cap. Standing tools 34 → 35, 30,663 → 31,489 characters (`TOOLS_CEILING` 31,000 → 31,500).
- System prompt: "ask_user when only the user can decide; request_help when they must act (sign-in, CAPTCHA)" replaces "request_help when genuinely blocked on the user" (18,754 → 18,797 of 18,800). With Ask before acting off, sensitive actions are confirmed "with ask_user first" instead of stopping to ask in chat.
- `ask_user` is bookkeeping for the loop guard, stall signals and convergence (not an action), allowed on Read-only sites, and runs long on purpose. Not benchmarked.

### Added
- The question card: tabs when there are several questions, a pick on a single-choice question moves on to the next, 1–9 pick a choice, Back / Next / Submit, and Skip. A reply typed in the composer while it is open answers it (the composer says so). Once answered it shows each question with its answer, also in a reopened chat.
- `scripts/check-ask.mjs`: the card in a real panel with a stand-in model (answer, composer reply, Skip, Stop, reload).

## 1.36.1h (2026-12-16)

### Added
- Dragging files over the panel covers it with a drop hint ("Drop to attach"; over Settings, "Drop to add for every chat"). It lets the pointer through, so the drop still lands where it did, and goes away when the drag leaves, ends or is dropped. It replaces the composer's highlight. No change to how runs behave.

## 1.36.1g (2026-12-16)

### Changed
- The page pill no longer has a blurred glow around it (`.pill-halo` removed). The light running along its outline stays. No change to how runs behave.

## 1.36.1f (2026-12-16)

Fixes and features from a full audit of 1.36.1e. Not benchmarked: run the usual set before comparing speeds, and read **Agent behaviour** first if something is slower.

### Agent behaviour
- Loop guard: a repeated call counts toward the block only when it had no new effect, so a 4th working scroll or Next click goes through. Calls that keep changing the page stop at `maxChangingRepeats` (30). The stall signal also counts a scroll that moved as a change.
- Hidden tabs: page-side waits are woken by the panel (`tuffWake`, `WAKE_MAX_MS` 65000, `WAKES_PER_TAB` 64) instead of by throttled timers. Trusted input off, medians: read_page 899 → 113 ms, click 976 → 307 ms. The benches ran with throttling switched off and never saw this.
- Page calls end at once when their page is replaced, and `wait` carries on in the new page; it used to hang for about 20 s. `wait` idle waits for requests that were already open (ignoring ones open over `LONG_OPEN_MS`, 10 s). A selector wait needs something visible.
- `run_js` no longer runs slow code twice. A leave-page dialog is reported at once.
- `tab_open` followed by a read in the same reply reads the new tab.
- `scroll` picks the area that can move in the asked direction, so a carousel no longer catches a page scroll.
- With "Ask before acting" on, Enter and Space ask before they set off a pay, send or delete control, judged where the focus is right before the key. `type` with `submit` doesn't press Enter once the focus has left the field.
- `type` with `submit` presses Enter in date and time fields, and says when a field can't submit. Synthetic Enter follows the browser's rule: the default button, or nothing if it is disabled.
- Site rules apply inside embedded frames, and to every redirect of a background read (`READ.REDIRECT_HOPS` 8, `REDIRECT_LEARN_MS` 1000). Cookies are decided again at each hop.
- `table` read takes `from_row` and collects a long grid by scrolling it, saying how complete the result is. `upload` drops a file on an area that has no file input (ref, target or x/y).
- `gsheets_read`: `A:C`, `2:5` and open-ended ranges, named ranges, and `formulas`. `gsheets_write` compares every cell it wrote before saying it is verified. The final check named a tool that didn't exist, so it always failed; it now runs.
- `gdocs_read` and verify use the open Docs tab, check formatting claims on exactly the text they cover, and fall back to a partial read from the mobile view when export is refused. Pasted markdown keeps `<angle brackets>`.
- YouTube: the transcript is read from the page's own panel when the caption address answers nothing; if neither works, the result says so.
- Tool descriptions cut from 33,362 to 30,662 characters: `ref`, `target`, `near` and `tab_id` are explained once, in the system prompt. Commit 0c44d79 holds only this, so it can be reverted alone.
- After a Take over, refs, views and coordinates are void and the model gets one line saying so. With the overlay on, trusted pointer input first locks the pill's buttons (`PILL_LOCK_MS` 1500): one extra script call per action, not timed.

### Added
- Stop and Take over on the page's pill, and Take over in the panel. Taking over pauses the run and releases the page; Continue picks it up. The time doesn't count toward the time cap.
- Import chats from the app's own JSON exports.
- Editing a message, or Run again, keeps what it replaced as an earlier version ("‹ 2/3 ›").

### Changed
- Chats are saved in pieces (`chatstore.js`). A save at 150 rounds took 245–419 ms and takes 16–65 ms; searching 250 chats took 3.9–16.5 s and takes about 0.2 s. Older chats are converted in the background a few seconds after the panel opens (`moveOldChats`). Builds before this one read a converted chat as a short digest, so don't go back to one with chats you want to keep.
- Remote images in answers load only when clicked.
- The Sync settings note and the privacy policy now say that sync is on by default and what it covers, that earlier chats and the clipboard can reach the provider, and what exports leave out.

### Fixed
- Chat exports no longer contain MCP tokens, base URLs or the form-fill profile.
- A chat running in another window shows as running there instead of offering Resume.
- Editing a message keeps the draft in the composer. Steering messages keep their images, @tab mentions and picked element.
- A failed first call keeps its error and Retry after the chat is reopened.
- Links with parentheses or underscores in answers stay whole.
- The page watcher stops after canvas clicks and at the end of a run.

### Tests
- New: `scripts/check-hidden-tab.mjs`, `scripts/check-takeover.mjs`, and a check that no build letter is used twice. `scripts/check-background-cdp.mjs` now runs on a tab that is really hidden and throttled.
- Not tested: Firefox, signed-in Google Docs and Sheets, and live model runs.

## 1.36.1e (2026-12-15, commit 8e3361b)

This letter was used a second time by mistake: the build from commit 8e3361b on has the 13px label; the 1.36.1e from 722c904 (entry below) does not. Both report v1.36.1e, so tell their run logs apart by date. Never reuse a letter (`test/builds.test.mjs` now fails on it).

### Fixed
- The edit bar's "Editing a message" label was about 9.5px (a `<small>` inside 11.5px text); it is now 13px.

## 1.36.1e (2026-12-14, commit 722c904)

### Agent behaviour
- `key` now fails when Home, End, Ctrl+Home/End or (on macOS) Meta+Arrow didn't move the caret in a field but the browser's own handling would have (`caretMark` / `caretCheck`: checked with `Selection.modify`, then the caret is put back). The error says where the caret still is and how to place it another way, and stops the rest of a batch. A Craft notes run did click title, Home, type "🧬 " in one batch: Craft took the Home key, the caret stayed mid-word, and the title became "G12 B🧬 iology", which took another round to fix. A Home that works, or one with nowhere to go, reports as before. One extra page call only on those keys.
- Not benchmarked. Tested in Chrome for Testing with real DevTools key presses on a field that swallows Home and one that doesn't.

## 1.36.1d (2026-12-14)

### Changed
- The edit bar above the composer reads just "Editing a message", on one line; the longer explanation moved to its tooltip.
- While editing, the Send button shows a pencil and reads "Apply edit", so it's clear it replaces the message rather than sending a new one.

## 1.36.1c (2026-12-14)

### Fixed
- Editing a message no longer turns its bubble into a grey card with small, centred actions and a dashed outline: the bubble's state class was `editing`, the composer bar's own class. It is now `is-editing`; the bubble gets a solid ring, its actions hide, and the messages that sending would replace fade.

## 1.36.1b (2026-12-14)

### Agent behaviour
- Markdown pastes (`gdocs_write`, `paste`, through `mdToHtml`) now make each line its own paragraph instead of soft-wrapping consecutive lines into one. A line ending in two spaces or a backslash still breaks inside the paragraph. A 1.36.1 wishlist run pasted two entries on consecutive lines as one paragraph and spent three rounds splitting them.
- `gdocs_read` format html shows each link's real URL instead of Docs' `google.com/url?q=` redirect (`unwrapDocLinks`). The same run read `?variant%3D…` in the redirect as a broken link, opened it to test, and re-linked an entry by hand: about 45 s.
- `gdocs_read` verify finds a link inside its span (`<span><a href>`, how Docs exports every link); it reported `link=none` for every link in the document. Claims written `key=value` (`font=Figtree`, `size=12`, `bold=false`, `link=…`) are now read as attributes; "font=Figtree" had been taken as a font named "font=Figtree".
- Not benchmarked. The 1.36.1 run took 2:50; the Docs part after the paste (69 s → 141 s) is what these address.

## 1.36.1a (2026-12-14)

### Agent behaviour
- New prompt rule: the user's name for a thing may not be the site's. Once a result covers what they described, the agent uses it instead of hunting for their exact words, and picks between several fits at once (one consult when the expert is on), naming the alternative. A Nanoleaf "placement adhesive" run had every variant at 64 s and then spent about 125 s on sitemaps, product feeds and other search engines before consulting.
- New prompt rule: tracking parameters a site adds to a URL change nothing, so don't reload a tab to strip them. The same run lost about 10 s reloading two product tabs to drop `?_su_rec=`.
- Slow-start resends now cover the first calls after the reasoning level changes: `firstTokenLimit` borrows the same kind of request (with or without screenshots) at other levels when its own level has under 3 samples, if all those waits were the host's own. A reply that reports up to `HIDDEN_THOUGHT_MAX` (16) reasoning tokens without streaming them now counts as the host's own wait (`honestWait`); providers report 1 for no reasoning, and one such reply had kept the limit at the 18 s floor. Replayed on the same run: the 23 s and 13 s stalls would both have been cut at 10 s, and no healthy reply would have been.
- `gdocs_write` with `after`/`before` and HTML that opens with a block (`<p>`, a heading, a list) now pastes it as new paragraphs when the match ends (or starts) its paragraph, instead of joining the first block onto that paragraph. Not in lists or mid-paragraph. The same run's first wishlist entry landed on the end of the line above it and took two more rounds to fix.
- Not benchmarked. System prompt budget 18,500 → 18,800.

## 1.36.0b (2026-12-14)

### Agent behaviour
- New defaults (new installs only; saved settings keep their values): step limit off (`unlimited` true), with `maxSteps` 100 → 300 ready in the field; `CAP_DEFAULTS` run cap $0.25 → $0.50 and day cap $2 → $5 (time cap stays 30 minutes, which still stops the $0.455 runaway); expert `DEFAULT_MAX_CALLS` 6 → 10. Not benchmarked.

### Added
- Onboarding has an "Ask an expert on hard steps" switch. Connecting a provider afterwards points the expert at a model that provider reaches (`fitConsult`).

### Changed
- Sync settings is on by default for new installs.

## 1.36.0a (2026-12-14)

### Fixed
- Changing a setting (a number's arrows, a switch) no longer scrolls Settings back to the top. Chrome returns stored objects with their keys sorted, so the panel took its own settings write for another window's and re-opened the sheet; `sharedWrites` now compares with sorted keys. No change to how runs behave.
- When another window or sync really does change settings, the open sheet repaints in place instead of resetting its tab, search and scroll.

## 1.35.0f (2026-12-14)

### Changed
- The manifest description no longer lists provider names; the Chrome Web Store rejected 1.35.0 for keyword spam over the store description's model list. No change to how runs behave.

## 1.35.0e (2026-12-13)

### Agent behaviour
- `history_search` takes `source: "chats"` (D12): earlier chats' requests, answers and steps by site. Its description grew by about 150 characters; still 34 standing tools.
- New asks in 'risky' and 'all' (B3): typing, a script, an address query or an MCP call carrying 40+ verbatim characters read on another site waits for approval, once per pair of sites a run. Off never asks.
- Tools from MCP servers the user adds join the run (E5); none are sent unless a server is added. 'risky' asks once per MCP tool unless it is read-only or not destructive.
- An attached scanned PDF comes back from `read_context` with up to 6 page pictures (F3), instead of telling the model to ask the user to paste it.
- A Sourcepoint cookie banner in a cross-origin frame is now rejected inside the frame before the first view, instead of being left with a note.
- Not benchmarked. Round-1 re-reads (C6) measured on 33 exported runs: 0, so the first-round nudge is unchanged.

### Added
- Voice input in the composer, where the browser has speech recognition (D13); `mic.html` asks for the microphone once.
- MCP servers in Settings › Agent, over Streamable HTTP with an optional bearer token (E5).
- Optional desktop notification when a run ends or needs the user (C1, `notifications` as an optional permission).
- One-time offer of the suggested site rules after a provider is connected (B5).
- `scripts/check-background-cdp.mjs`: trusted input on a locked background tab (Phase 5), passes headless.

### Fixed
- Two panels saving at once no longer drop a chat's row, and a second panel no longer takes over a tab the first is driving (A9).
- `scripts/check-two-panels.mjs` finds the extension by its id instead of the first service worker.

## 1.35.0d (2026-12-13)

### Agent behaviour
- Auto reasoning no longer steps up to medium for visual or counting work while a seeing expert (consult) has calls left (`needsMedium` / `escalateReasoning` in `visual.js`, `expert` option). Three or more perception probes still raise it, and the step-up comes back once the expert's calls run out or if it can't see images. On 1.35.0c, Count the shapes went 00:08 → 00:19 / 00:20: the agent thought and took extra screenshots before consulting, or re-checked the expert's answer after. Not benchmarked yet.

## 1.35.0c (2026-12-13)

### Agent behaviour
- `drag` tool description now says which way panning moves content (it follows the pointer: drag down to see what is above). A Medium run (1.35.0b, DeepSeek v4.1 Flash) dragged up twice at the map's bottom edge on "Drop a pin" and took 34s on that task.
- When a drag starts on a canvas/SVG surface and nothing changes, the note no longer suggests "missed target". It says the view is probably at its edge in that direction, or the surface may not pan with a plain drag. The old hint led to a retry drag with no start point. Not benchmarked.

## 1.35.0b (2026-12-13)

### Agent behaviour
- No change to the prompt, tools, reasoning or retries. Not benchmarked.

### Added
- Settings › Data › Sync settings (D10, off by default): preferences go to `chrome.storage.sync`, one item per setting, and come back from the user's other browsers. Keys, base URLs, the provider and model (main, fallback, expert), the form-fill profile and the panel mode stay per device. The switch itself is per device and is never in a backup.

### Fixed
- Two panels in two windows (A9) no longer write an old copy of settings, site notes, saved prompts, files, drafts, prompt recall or usage totals over the other's change: each panel tells its own writes apart from the other's and takes the other's in (`shared.js`). Live check: `scripts/check-two-panels.mjs` (fails on 1.35.0a).

## 1.35.0a (2026-12-13)

### Changed
- Builds between releases are now lettered (`1.35.0a`, `1.35.0b`, …) in `version_name`, with a matching fourth number in `version`; the version number itself only moves at a public release. The panel shows and logs `version_name`.
- The "What's new" note only appears after updating to a public release, and links to the shipped changelog on `live`.
- `scripts/pack.mjs` refuses to pack a lettered build (`PACK_LETTERED=1` overrides).
