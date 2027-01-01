# Store submission kit

Everything needed to submit TuffAgent to the Chrome Web Store, Microsoft Edge Add-ons and addons.mozilla.org (AMO): the uploads, the listing copy, permission justifications, the privacy answers, and the review risks to expect.

## 1. Build the uploads

```bash
node scripts/release/pack.mjs
```

This writes `dist/tuffagent-<version>-chrome.zip`, `-edge.zip` and `-firefox.zip` (`node scripts/release/pack.mjs edge` builds just one). Each has the source as-is (no bundling or minifying, so AMO doesn't need a separate source upload) and a manifest trimmed for its browser:

| | Chrome and Edge zips | Firefox zip |
| --- | --- | --- |
| Removed keys | `browser_specific_settings`, `sidebar_action`, `background.scripts` | `side_panel`, `minimum_chrome_version`, `background.service_worker` |
| Removed permissions | none | `sidePanel`, `debugger` (Firefox has neither; the code checks before using them) |

The Edge zip is identical to the Chrome one: Edge is Chromium, supports the side panel and `debugger`, and its version numbers track Chromium's, so `minimum_chrome_version` 121 means Edge 121. It's a separate file only so each upload is named for its store.

Bump `version` in `manifest.json` before each upload. Every store rejects a version it has already seen.

### Automatic uploads

Pushing a `v*.*.*` tag also runs the `chrome`, `firefox` and `edge` jobs in `.github/workflows/release.yml` (you can re-run them with the workflow's manual trigger and an existing tag). They wait until the ready-made companion for macOS, Windows and Linux is in the same GitHub release, has been installed from it on all three (the `companion` job), and the release was made GitHub's latest (the `latest` job).

- **Chrome:** `chrome-webstore-upload-cli` uploads the zip. With `STORE_SUBMIT: 'true'` (the setting now) it also submits for review; with `'false'` it stays a draft in the dashboard. It can't upload while an earlier version is still in review.
- **Firefox:** `scripts/release/upload-amo.mjs` uploads the zip and waits for AMO's validation. With `STORE_SUBMIT: 'true'` (the setting now) it creates the version, which goes straight to review; with `'false'` it stops after validation.
- **Edge:** `scripts/release/upload-edge.mjs` replaces the draft's package through the Partner Center API. With `STORE_SUBMIT: 'true'` (the setting now) it publishes the draft, which goes to review; with `'false'` you press Publish in Partner Center. It can't upload while an earlier submission is in review.
- `STORE_SUBMIT` is set per job in `release.yml`. Re-running the workflow against a tag submits that version too.
- Repository secrets: `CHROME_EXTENSION_ID`, `CHROME_PUBLISHER_ID` (the first ID in the dashboard URL, `.../devconsole/<publisher>/<extension>/...`), `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN`, `AMO_JWT_ISSUER`, `AMO_JWT_SECRET`, `EDGE_PRODUCT_ID` (the product ID in the Partner Center URL), `EDGE_CLIENT_ID`, `EDGE_API_KEY` (Partner Center › Publish API).
- Listing text, screenshots and the first submission of a store stay manual.

## 2. Listing copy

**Name:** TuffAgent

**Summary** (Chrome: 132 characters max; AMO: 250):

> A fast browser agent in your sidebar. It reads pages, clicks, types and works your tabs with the AI model you choose.

**Category:** Chrome: Productivity › Tools. Edge: Productivity. AMO: Other (or Tabs).

**Search terms** (Edge only: up to 7 terms, 30 characters each, 21 words in all): `browser agent`, `AI assistant`, `automation`, `side panel`, `tab manager`, `form filler`, `OpenRouter`

**Description:**

Don't list model or company names in the description. The Chrome Web Store rejected 1.35.0 for keyword spam ("Yellow Argon") over "Claude, GPT, Gemini, Grok, Qwen, Kimi".

> TuffAgent is a browser agent that lives in your sidebar. Tell it what to do in plain words and it does the clicking, typing and tab-juggling for you: fill out forms, compare products across tabs, summarize a page, clean up your tabs into groups, pull a table into a list, or work through a long multi-step task while you watch.
>
> READY TO USE
> Pick a monthly plan and start: no API keys to set up. Your credits are shown as you go, and you never pay more than the plan. Prefer your own API key? Connect one from OpenRouter or a model provider instead.
>
> SEES PAGES LIKE YOU DO
> TuffAgent reads pages in order, finds buttons by their labels, works inside pop-ups, frames and shadow DOM, and checks that every action actually did something.
>
> FAST
> Tools start while the model is still writing, independent steps run in parallel, and prompts are cached, so tasks finish in fewer, quicker rounds.
>
> YOU STAY IN CONTROL
> A frame and cursor show which page the agent is working on and what it's doing. Press Esc to stop at any time. It asks before purchases, sending messages, or deleting things.
>
> PRIVATE BY DESIGN
> No analytics or tracking. Your chats stay in your browser. Page content goes to the model only while a task is running. On a plan it passes through our server, which doesn't store it.
>
> Works in Chrome 121+, Edge 121+ and Firefox 128+. Requires a paid TuffAgent plan, or your own API key from OpenRouter or a supported model provider.

**Homepage:** https://github.com/beckettclarke/TuffAgent
**Support:** https://github.com/beckettclarke/TuffAgent/issues
**Privacy policy URL:** https://github.com/beckettclarke/TuffAgent/blob/main/PRIVACY.md

## 3. Images

All of these are in [`branding/`](branding) (see its README for regenerating them):

| Asset | Chrome Web Store | AMO |
| --- | --- | --- |
| Icon | `branding/chrome-web-store/icon-128.png` (`favicon.png` with rounded corners) | Taken from the zip |
| Screenshots | `branding/chrome-web-store/dark/screenshot-{1..5}-1280x800.png` (640×400 copies alongside; light set in `light/`) | The same 1280×800 files |
| Small promo tile | `branding/chrome-web-store/dark/promo-small-440x280.png` (**required**) | — |
| Marquee | `branding/chrome-web-store/dark/promo-marquee-1400x560.png` (optional) | — |

**Edge** uses the same images as Chrome, except the logo:

| Edge slot | File |
| --- | --- |
| Extension logo (1:1, 300×300 recommended) | `branding/edge-add-ons/logo-300.png` |
| Small promotional tile (440×280, optional) | `branding/chrome-web-store/dark/promo-small-440x280.png` |
| Large promotional tile (1400×560, optional) | `branding/chrome-web-store/dark/promo-marquee-1400x560.png` |
| Screenshots (up to 10, 1280×800 or 640×400) | `branding/chrome-web-store/dark/screenshot-{1..5}-1280x800.png` |

## 4. Single purpose (Chrome)

> TuffAgent is an AI browser assistant: it carries out tasks the user types in the side panel by reading and operating web pages, tabs, bookmarks and history on the user's behalf.

## 5. Permission justifications

Paste these into the Chrome developer dashboard's Privacy tab. AMO reviewers read the same reasoning from the listing's notes to reviewer.

| Permission | Justification |
| --- | --- |
| `sidePanel` | The whole UI is a side panel, so the agent can work on the page next to it. |
| `tabs` | Read tab titles and URLs and open, switch and close tabs when a task needs it ("open the top 3 results"). |
| `tabGroups` | Group and name tabs when the user asks the agent to organize them. |
| `bookmarks` | Search, read and create bookmarks when the user's task involves them. |
| `history` | Search browsing history when the user's task asks for it ("find the article I read yesterday about…"). |
| `scripting` | Inject the page runtime that reads page content and performs clicks, typing and scrolling for the user's task. |
| `storage`, `unlimitedStorage` | Keep settings and chat history (including screenshots) on the device. Long agent logs exceed the default quota. |
| `webNavigation` | Know when a navigation the agent triggered has finished loading, and follow single-page-app route changes, before taking the next step. |
| `webRequest` | Wait for network requests an action started (search results, form posts) to finish before reading the page. Observation only; no requests are blocked or changed. |
| `debugger` | Send real mouse and keyboard input through the DevTools protocol on sites that ignore synthetic events, answer page dialogs that would otherwise freeze the task, and drive Google Docs and Canva. Attached only to the tab the agent is working on, only during a task, and can be turned off in Settings › Browsing › Real mouse and keyboard. |
| `alarms` | Start the tasks the user schedules (Settings › Instructions › Scheduled tasks, none by default) at the time they picked. |
| `contextMenus` | Adds four right-click items: "Ask TuffAgent about this selection / link / image / page". Clicking one opens the side panel and puts what was clicked (the selected text, link, image address or page) into the message box. Nothing is sent until the user presses send. |
| `downloads` | List recent downloads so the agent can confirm a file it was asked to download arrived (and didn't download twice). |
| Host permission `<all_urls>` | The user can ask the agent to work on any site, so it needs to read and act on whichever page is open. It only touches pages while a task is running. |
| Optional `clipboardRead`, `clipboardWrite` (Firefox) | Fallback for pasting formatted text into editors that ignore paste events, and reading or writing the system clipboard when the user's task needs it. Requested once, at the user's first message. |
| Optional `notifications` | Off by default. When the user turns on Settings › Appearance › Notify when a run ends, a desktop notification says a run finished, failed or is waiting for an answer, only while the panel isn't in view. Requested when the switch is turned on. |
| Optional `nativeMessaging` | Off by default. When the user installs the open-source companion program from the panel's Companion page, other agents on the same computer that the user has allowed can start tasks in TuffAgent and read those tasks' results. With a second switch, on by itself only when the user installs the companion on a computer with 1Password, TuffAgent can fill in a login the user keeps in 1Password, after the user agrees (each time, or in advance by choosing Full Access). At a checkout it can fill in a card and address the same way, from 1Password or from another app on the computer that the user has allowed to approve payments. The card number and security code go only into the payment form on that page: they are never sent to the AI model, logged or stored, and filling in submits nothing. Another switch does the same for Bitwarden, and another adds commands for starting tasks from Raycast; both are off until the user turns them on. Requested when the user copies the install command or turns the switch on, removed when it is turned off. Nothing else uses it. |

**Remote code:** No. All extension code is in the package. (See the `run_js` note under review risks.)

## 6. Data usage answers (Chrome Privacy tab)

Data **collected** (sent off the device), all only while a task the user started is running, and only to the model: through TuffAgent's server and OpenRouter on a plan, or to OpenRouter or the provider the user picked with their own key. A plan's sign-in also sends an email address:

- [x] Website content (page text, screenshots)
- [x] Web history (only when a task searches history)
- [x] User activity (the user's requests to the agent)
- [x] Personally identifiable information (the email address a plan signs in with, and the name and address on a checkout page once they are filled in, as part of the page's text)
- [x] Authentication information (the sign-in code and token for a plan)
- [x] Financial and payment information (only when the user has TuffAgent fill in a card at a checkout. The number and security code go from 1Password, or the app the user allowed, into that page's payment form, and never to us or the model. The model is told the brand and last four digits of the card used. With Full Access it may also see the titles and last four digits of the other saved cards, to choose between them)
- [ ] Health, personal communications, location: not collected as such. Like anything on a page, they are in the website content above if the user runs a task there. The card that pays for a plan is entered on a web page, in Square's own fields, not in the extension. Provider keys are stored locally, and each is sent only to its own provider to authenticate the user's own requests.

Certify all three:

- [x] I do not sell or transfer user data to third parties, outside of the approved use cases
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes

**AMO:** `manifest.json` already declares `data_collection_permissions` (`websiteContent`, `browsingActivity`; and `personallyIdentifyingInfo` as optional, asked for when someone signs in for a plan) under `browser_specific_settings.gecko`, which Firefox shows to users at install.

## 7. Review risks

These are the things most likely to slow review or draw questions. None needs changing to submit, but it helps to know about them.

1. **`debugger` and `<all_urls>`** put the Chrome submission into in-depth review (days to a few weeks). The justifications above are written for it. If it's rejected over `debugger`, the fallback is to move it to `optional_permissions` and request it when the user turns on Real mouse and keyboard.
2. **`run_js` evaluates model-written JavaScript in the page** (`tools.js`, `new Function` in the page's main world, or `Runtime.evaluate` through the debugger). It runs in the web page, not in the extension, and never with extension privileges, but reviewers on both stores may read it as executing remote code. AMO's linter flags it as `DANGEROUS_EVAL`. If a reviewer objects, the low-effort fix is a settings switch that removes `run_js` from the tool list, defaulting to off for store builds. In the AMO notes to reviewer, explain that the code is generated per task by the user's chosen model to read or act on the current page, and that it's equivalent to the user running it in DevTools.
3. **AMO `innerHTML` warnings** (`UNSAFE_VAR_ASSIGNMENT`, 54). The values passed in are escaped (`esc()`) or come from the extension's own markdown renderer, but AMO reviewers check each one by hand. Expect questions, not rejection.
4. **Icons are bundled.** The panel's icons are Lucide (ISC License) inline SVG symbols in `iconset.js`; nothing is loaded from outside the package. (Earlier builds loaded a remote Font Awesome Pro stylesheet.)
5. **Firefox minimum version.** `strict_min_version` is 128, but tab groups need 138, and `data_collection_permissions` is only read from 140. The linter notes both; neither blocks submission. Raising it to `140.0` silences them.

## 8. Edge Add-ons (Partner Center)

Submit at https://partner.microsoft.com/dashboard/microsoftedge (free developer account). The form, in order:

1. **Packages:** upload `dist/tuffagent-<version>-edge.zip`.
2. **Availability:** Public, all markets.
3. **Properties:** category Productivity; privacy policy URL, website and support contact from section 2. Answer yes to "does it access or transmit personal information" (page content and the user's requests go to the chosen model).
4. **Store listings:** English; description, logo, tiles, screenshots and search terms from sections 2 and 3.
5. **Submit**, with these **Notes for certification** (the same approach the Chrome review accepted):

> TuffAgent runs on a paid plan (signed in with an emailed code, paid on a web page) or the user's own API key. To test without paying: create a free key at https://openrouter.ai/keys, click the toolbar icon to open the side panel, select "Use your own API key" below the plans, paste the key, and pick a free model in the composer's model picker (for example Muse Ember 1.1 free). Then type a task such as "summarize this page" on any site. `debugger` is used only for trusted mouse and keyboard input on the tab the agent is working on during a task, and can be turned off in Settings › Browsing › Real mouse and keyboard. `run_js` runs model-written JavaScript in the web page (not the extension) to read or act on it for the user's task; no extension code is loaded remotely.

Review usually takes up to 7 business days. Updates go through the same page: upload the new zip on **Packages** and submit.

## 9. Lint before submitting

```bash
node scripts/release/pack.mjs firefox
mkdir -p /tmp/tuff-ff && unzip -oq dist/tuffagent-*-firefox.zip -d /tmp/tuff-ff
npx web-ext lint --source-dir /tmp/tuff-ff
```

At 1.39.0df this reports 0 errors and 86 warnings: the ones listed above, and APIs Firefox doesn't have, which the code checks for before using.
