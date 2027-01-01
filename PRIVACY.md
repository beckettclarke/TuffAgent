# TuffAgent privacy policy

_Last updated: January 1, 2027_

TuffAgent is a browser extension that carries out tasks in your browser using an AI model. You can use a TuffAgent plan, or your own API key from OpenRouter or a provider you connect (Claude, OpenAI, Google Gemini, Kimi, Qwen Cloud, DeepSeek, SubQ, xAI, Mistral or an endpoint you set). This policy explains what data it handles, where that data goes, and what stays on your device.

## The short version

- With your own API key, there is no account and nothing goes to a TuffAgent server.
- With a TuffAgent plan, you sign in with your email, and what the agent sends the model passes through our server on its way there. We don't store it. We keep your email, your plan and how many credits each request used.
- There are no analytics or tracking, on either.
- Your API keys and chats are stored only in your browser. Your preferences are also copied to your other browsers through your browser's own sync, unless you turn **Sync settings** off (see below).
- While the agent works on a task you gave it, the content it needs (your request, page text, screenshots, tab titles and URLs) is sent to the model: through our server and OpenRouter on a plan, or to the provider you picked if you use your own key.
- Nothing is sold, shared for advertising, or used for anything other than doing the task you asked for.

## What is stored on your device

All of this lives in the extension's local storage (`chrome.storage.local` / `browser.storage.local`) and never leaves your browser unless you export it, apart from what **Sync settings** and **Sync notes and prompts** copy (below):

| Data | Why |
| --- | --- |
| Your API keys (OpenRouter and any other provider you connect), and any base URLs you set | To call the models you chose |
| If you have a plan: a sign-in token, and your email, plan and credits as last seen | To keep you signed in and show what you have left. Never synced, exported or put in a backup |
| Settings (model, theme, reasoning effort, custom instructions, site rules and so on) | To remember your preferences |
| Chat history: your messages, the agent's replies, tool calls and results, timings, token counts and cost | So you can reopen or export a chat |
| Your last 50 prompts, saved prompts and unsent drafts | So ↑ in the composer, the / menu and a half-typed message bring them back |
| Memory notes you add for specific sites, rules you pin to a chat, and files you attach | To give them to the agent when they apply |
| Your form-fill profile, if you fill it in | So the agent can fill forms with your details when you ask |
| Lifetime usage totals (tokens by kind, cost, number of runs) | To show them under **Settings › Usage and data**; deleting chat history keeps them |
| A background picture, if you upload one | To show it behind the chat |
| Cached model lists (OpenRouter's, and each connected provider's) | So the model picker opens instantly |

**Settings › Usage and data › Sync › Sync settings** is on by default. While it is on, your preferences (theme, reasoning effort, custom instructions, site rules and so on) are also kept in the browser's sync storage (`chrome.storage.sync` / `browser.storage.sync`), which your browser copies, through its own sync service (Google's for Chrome, Mozilla's for Firefox), to your other browsers signed in to the same account and syncing. API keys, base URLs, MCP servers and their tokens, the chosen provider and models (main, fallback and expert), the form-fill profile, your recent prompts and chats are never synced. Turning sync off stops new changes from going up. One exception to the default: version 1.36.0 had sync off, so if your settings were saved while you had that version, your switch stays as it was until you change it.

**Settings › Usage and data › Sync › Sync notes and prompts** is off by default, and has to be turned on in each browser. While it is on, your site notes, saved prompts and scheduled tasks (what to do, where and when) go through the same sync storage. What a scheduled task reported, its chats and its model are never synced, and neither is an entry with something in it that looks like a password, key or card number. Turning it off removes them from the sync storage; another browser that still has it on puts its own copies back.

You can delete chats one at a time from **History**, or all at once from **Settings › Usage and data › Chat history › Delete all**. Disconnecting a provider under **Settings › Providers** removes its key. Removing the extension deletes everything it stored in that browser.

## TuffAgent plans

This part applies only if you sign in for a plan.

**What passes through our server.** Everything listed under OpenRouter below goes to our server (useast.cloud.gettuff.app, run on Cloudflare), which passes it to OpenRouter, which passes it to a company running the model. We don't store or log your messages, page content, screenshots or the model's replies. We ask OpenRouter to use only companies that don't collect prompts.

**What we keep.**

- your email address, and when you signed up and last used your account;
- your plan, its status and dates, and the ID of your customer record at Square, your card's brand and last four digits, and a list of your payments;
- for each request to the model: the time, which of the plan’s models it used, how many credits it took, and an ID for looking up its cost. These are deleted after 90 days;
- sign-in codes and tokens, only in a scrambled (hashed) form. A code stops working after a few minutes.

We use this to run your account, count credits and stop abuse. Cloudflare also handles your IP address to deliver requests, as any web host does.

**Who else is involved.** Resend sends the sign-in emails, receipts and payment notices, so it receives your address. Square takes payments and keeps your card for renewals: the card fields on our payment page are Square's, so we never receive your full card number. Square also receives your email address. Each has its own privacy policy ([Cloudflare](https://www.cloudflare.com/privacypolicy/), [Resend](https://resend.com/legal/privacy-policy), [Square](https://squareup.com/legal/general/privacy), [OpenRouter](https://openrouter.ai/privacy)).

**Deleting your account.** At the top of Settings, press your plan, then **Delete account**. You can also do it at [account.gettuff.app](https://account.gettuff.app). That cancels the plan and removes your email from our records right away. Records of payments and credits used stay, without your email. Your saved card and customer record are removed from Square, which keeps its own records of past payments.

## What is sent, and to whom

**OpenRouter (openrouter.ai).** When you send a task, TuffAgent sends OpenRouter (through our server, if you use a plan):

- your message and the conversation so far;
- information the agent collects to do the task: text and structure of web pages it reads, screenshots of the tab it is working in, the titles and URLs of your open tabs, and results from your bookmarks, history or downloads when the task calls for them;
- your earlier TuffAgent chats, when the agent searches them during a task: for each chat that matches, its title and date, what you asked, the answer, and the steps it took on each site (the agent decides when to search, as it does for your browsing history);
- the text on your computer's clipboard, when the agent reads it during a task (for example when you ask it to use what you copied). Your browser may ask you to allow this first;
- your custom instructions, if you set any;
- rules you pinned to the chat, and your memory notes for the site a run is on (only notes whose site matches the tab's address);
- the names and first lines of files you attached, and a file's full text when the agent reads it (a scanned PDF as pictures of its pages);
- your form-fill profile, if you turned on **Use profile for form filling**.

OpenRouter forwards the request to the provider of the model you selected (for example Anthropic, OpenAI or Google). Their handling of that data is covered by [OpenRouter's privacy policy](https://openrouter.ai/privacy) and the provider's own terms. You can control which providers are used, and whether they may store or train on prompts, in your OpenRouter account settings.

TuffAgent only sends this while it is working on a task you started. It does not read or send anything in the background. If you turn on **Settings › Instructions › Notes for specific sites › Suggest notes after runs** (off by default), it makes one more short call when a run ends, with your request, the agent's answer and the sites it visited, to suggest notes for you to save or dismiss.

TuffAgent also asks OpenRouter for the list of available models and checks your key when you connect it.

**Other providers you connect.** If you connect Claude (api.anthropic.com), OpenAI, Google Gemini (generativelanguage.googleapis.com), Kimi (api.moonshot.ai), Qwen Cloud (dashscope-intl.aliyuncs.com, or the region you set), DeepSeek, SubQ (api.subq.ai), xAI, Mistral or a custom endpoint, requests for that model go straight to that provider with the same content as above, using your key for that provider. Each provider's own privacy policy and terms apply. TuffAgent also asks the provider for its model list and uses it to check your key.

**Keys and passwords.** When TuffAgent recognises an API key, token or password on a page, it sends the model a placeholder in its place, and covers it in screenshots. It does the same with one you type into its secret card. When the model puts the placeholder in a field, the real value goes from your browser into that page. The values are kept in memory on this device until you quit the browser, and are never in a chat, an export or sync. It can't recognise every secret: one it misses is sent as the rest of the page is.

**Expert consult (off by default).** If you turn it on, the main model can ask a second, stronger model a question. That model's provider receives only what the main model attaches to the question: the question text, any extra context, and optionally cropped or full screenshots, the latest screenshot it already received, and page text. It is sent to the provider you chose for the expert, which can differ from the main model's. Page text is passed as data and the expert has no tools, so it cannot act on your browser.

**Tasks you schedule (none by default).** A task you add under **Settings › Instructions › Scheduled tasks** runs by itself at the times you picked, and sends what any run sends: your prompt, the pages it reads, and what it reported last time. The list stays on this device, unless you turn on **Sync notes and prompts**, and is never put in a backup.

**MCP servers you add (none by default).** If you add a remote MCP server under **Settings › Connectors › MCP servers**, TuffAgent asks it for its list of tools when a run starts, and sends it the arguments of each of its tools the agent calls, which can include text from pages the agent read. A token you give for a server is stored only on this device, sent only to that server, and never synced or put in a backup. If a server asks you to sign in, TuffAgent opens its sign-in page in a tab, registers itself there by name (no details about you), and keeps the tokens it gets back the same way; they are sent only to that server and its sign-in server. That server's own privacy policy applies. A server that is a program on your computer is started by the optional companion, and gets the same things without leaving the computer, unless that program sends them on.

**Background pictures.** The default, Curves, comes with TuffAgent, so showing it contacts no site. **Settings › Appearance › Background** shows small versions of a few photos. All but Curves load from Unsplash (images.unsplash.com) when you open that page. If you choose one of those, or add a link to a picture, it loads from its site while the panel is open, so that site sees your IP address as it would for any picture. Nothing else about you or your chats is sent. A picture you upload stays on this device.

**The companion (off by default).** If you install the companion (the **Companion** button at the top of TuffAgent), other agents on your computer that you allow, such as Claude Code, can start TuffAgent tasks. A task sends your model's provider what any run sends. The agent that started it gets that task's progress, questions, final answer, and the address and title of the page it ended on, and can ask for a picture of the page a task is on. These can include text from pages you are signed in to; what the agent does with that is covered by its own terms. It gets nothing from your other chats, and never your keys or settings. The connection stays on your computer. The browser keeps each allowed agent's name and a hash of its token, on this device only; the token itself is in a file only your user account can read. The companion keeps itself up to date: while your browser is open it asks GitHub a few times a day whether there is a newer version, and downloads it if there is. GitHub sees your IP address, as it does for any download, and nothing about you or your tasks is sent. `tuffagent update off` stops this.

**1Password (off by default, needs the companion).** **1Password**, on the same page, lets TuffAgent sign in to sites with your saved logins. Installing the companion on a computer with the 1Password app turns it on; you can turn it off there. To save you typing your account's name, the companion reads the names, IDs and addresses of the accounts in the 1Password app's own list, and nothing else in it; they stay on your computer. 1Password itself asks you before it lets the companion in. The companion looks through the names and websites of your logins to find the ones for the open page, and passes only those to the browser. TuffAgent then asks you (unless you set Permission to Full Access, which signs in without asking in tasks you start or schedule, and in those of another agent you chose to trust), and the password or one-time code goes from 1Password to that page and nowhere else: it isn't stored, logged or sent to a model. When a site sends you a code by text or email, another agent you chose to trust can pass that code on for a sign-in it started; it goes into that page and isn't stored, logged or sent to a model either. The username you chose is shown to you and stays in that chat on this device; a model may see it if the page shows it. With Full Access, when the site has several saved logins or none matches the account asked for, the model is given the usernames and titles of that site's logins so it can choose, and they stay in that chat too.

At a checkout, TuffAgent can also fill in a card and an address from 1Password, or from an app on your computer that you allowed to approve payments. It asks you which ones to use, once for each site in a task. With Full Access it doesn't ask, and picks for you. An app you allowed to approve payments can show you the question instead. For that it is given the names of your saved cards and addresses, with each card's last four digits and each address's street line.

The card's number and security code go to the page and are not sent to the AI model or kept. That also holds for a card you, your browser or 1Password itself put into a card field. The model is told the brand and last four digits of the card it filled in. With Full Access, when you have several saved, it is also given the same names and details as above, so it can choose. The address is then part of the page, which the model reads.

**Bitwarden (off by default, needs the companion).** **Bitwarden**, on the same page, does the same with logins you keep in Bitwarden, through Bitwarden's own command-line tool, which you install and log in to yourself. If you type your master password in TuffAgent to unlock it, it is passed to that tool on your computer and not kept. The companion holds the key the tool gives back in memory only, until you quit the browser, press **Lock now** or leave it unused for an hour. The tool is given the address of the open page, without its query, to look up the logins for it; it talks to your Bitwarden server as it always does. Passwords, codes, usernames and what a model may see are treated as for 1Password above.

**Raycast (off by default, needs the companion).** **Raycast**, on the same page, puts a folder of commands on your computer for you to add to Raycast. Tasks you start from there are treated like any other agent's, above: Raycast gets their progress, questions and answers.

**Voice input (only when you press the microphone button).** Speech is turned into text by your browser's own speech recognition, which in Chrome sends the audio to Google's speech service. TuffAgent receives only the text, which goes into the message box for you to read before sending. Nothing is recorded or kept. Firefox has no speech recognition, so the button is not shown there.

**Websites you ask it to use.** When the agent clicks, types or navigates on a site, that site sees those actions the same way it would see yours, signed in as you.
## Cookie banners

By default TuffAgent declines optional cookies on banners that offer it, and never accepts on your behalf. **Settings › Browsing › Cookie banners** changes this (Reject where possible, Accept, or Leave them alone). Nothing about this leaves your browser.

## Exports

**Export log** in History saves a JSON file to your computer with a chat's messages, tool calls, results and timings, and your settings. API keys, base URLs, MCP servers (their addresses and tokens) and your form-fill profile are left out, wherever they would appear in it. **Export as Markdown** saves just what was said and each step.

**Settings › Usage and data › Backup › Export** saves your settings, site memory notes, saved prompts and context files to a JSON file, including your custom instructions and form-fill profile. API keys, base URLs and MCP servers are left out.

What you do with these files is up to you.

## Permissions

TuffAgent asks for broad permissions (access to all sites, tabs, history, bookmarks, downloads and, in Chrome, the debugger) because it acts as a general browser assistant. It uses them only to carry out tasks you give it. See [STORE.md](STORE.md) for what each permission is used for.

## Children

TuffAgent is not directed at children under 13 and does not knowingly collect their data.

## Changes

If this policy changes, the new version will be published here with a new date.

## Contact

Questions or requests: email [support@beckettclarke.ca](mailto:support@beckettclarke.ca).
