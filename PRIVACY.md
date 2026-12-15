# TuffAgent privacy policy

_Last updated: December 15, 2026_

TuffAgent is a browser extension that carries out tasks in your browser using an AI model you choose, through OpenRouter or directly from the provider you connect (Claude, OpenAI, Kimi, Qwen Cloud, DeepSeek, xAI, Mistral or an endpoint you set). This policy explains what data it handles, where that data goes, and what stays on your device.

## The short version

- TuffAgent has no servers, accounts, analytics or tracking. The developer never receives your data.
- Your API keys and chats are stored only in your browser. Your preferences are also copied to your other browsers through your browser's own sync, unless you turn **Sync settings** off (see below).
- While the agent works on a task you gave it, the content it needs (your request, page text, screenshots, tab titles and URLs) is sent to the provider you picked (directly, or through OpenRouter, which passes it on to the model's provider).
- Nothing is sold, shared for advertising, or used for anything other than doing the task you asked for.

## What is stored on your device

All of this lives in the extension's local storage (`chrome.storage.local` / `browser.storage.local`) and never leaves your browser unless you export it, apart from the preferences that **Sync settings** copies (below):

| Data | Why |
| --- | --- |
| Your API keys (OpenRouter and any other provider you connect), and any base URLs you set | To call the models you chose |
| Settings (model, theme, reasoning effort, custom instructions, site rules and so on) | To remember your preferences |
| Chat history: your messages, the agent's replies, tool calls and results, timings, token counts and cost | So you can reopen or export a chat |
| Your last 50 prompts, saved prompts and unsent drafts | So ↑ in the composer, the / menu and a half-typed message bring them back |
| Memory notes you add for specific sites, rules you pin to a chat, and files you attach | To give them to the agent when they apply |
| Your form-fill profile, if you fill it in | So the agent can fill forms with your details when you ask |
| Lifetime usage totals (tokens by kind, cost, number of runs) | To show them under **Settings › Data**; deleting chat history keeps them |
| Cached model lists (OpenRouter's, and each connected provider's) | So the model picker opens instantly |

**Settings › Data › Sync settings** is on by default. While it is on, your preferences (theme, reasoning effort, custom instructions, site rules and so on) are also kept in the browser's sync storage (`chrome.storage.sync` / `browser.storage.sync`), which your browser copies, through its own sync service (Google's for Chrome, Mozilla's for Firefox), to your other browsers signed in to the same account and syncing. API keys, base URLs, MCP servers and their tokens, the chosen provider and models (main, fallback and expert), the form-fill profile, your recent prompts and chats are never synced. Turning sync off stops new changes from going up. One exception to the default: version 1.36.0 had sync off, so if your settings were saved while you had that version, your switch stays as it was until you change it.

You can delete chats one at a time from **History**, or all at once from **Settings › Chat history › Delete all**. Disconnecting a provider under **Settings › Providers** removes its key. Removing the extension deletes everything it stored.

## What is sent, and to whom

**OpenRouter (openrouter.ai).** When you send a task, TuffAgent sends OpenRouter:

- your message and the conversation so far;
- information the agent collects to do the task: text and structure of web pages it reads, screenshots of the visible tab when the model asks for one, the titles and URLs of your open tabs, and results from your bookmarks, history or downloads when the task calls for them;
- your custom instructions, if you set any;
- rules you pinned to the chat, and your memory notes for the site a run is on (only notes whose site matches the tab's address);
- the names and first lines of files you attached, and a file's full text when the agent reads it (a scanned PDF as pictures of its pages);
- your form-fill profile, if you turned on **Use profile for form filling**.

OpenRouter forwards the request to the provider of the model you selected (for example Anthropic, OpenAI or Google). Their handling of that data is covered by [OpenRouter's privacy policy](https://openrouter.ai/privacy) and the provider's own terms. You can control which providers are used, and whether they may store or train on prompts, in your OpenRouter account settings.

TuffAgent only sends this while it is working on a task you started. It does not read or send anything in the background.

TuffAgent also asks OpenRouter for the list of available models and checks your key when you connect it.

**Other providers you connect.** If you connect Claude (api.anthropic.com), OpenAI, Kimi (api.moonshot.ai), Qwen Cloud (dashscope-intl.aliyuncs.com, or the region you set), DeepSeek, SubQ (api.subq.ai), xAI, Mistral or a custom endpoint, requests for that model go straight to that provider with the same content as above, using your key for that provider. Each provider's own privacy policy and terms apply. TuffAgent also asks the provider for its model list and uses it to check your key.

**Expert consult (off by default).** If you turn it on, the main model can ask a second, stronger model a question. That model's provider receives only what the main model attaches to the question: the question text, any extra context, and optionally cropped or full screenshots, the latest screenshot it already received, and page text. It is sent to the provider you chose for the expert, which can differ from the main model's. Page text is passed as data and the expert has no tools, so it cannot act on your browser.

**MCP servers you add (none by default).** If you add a remote MCP server under **Settings › Agent › MCP servers**, TuffAgent asks it for its list of tools when a run starts, and sends it the arguments of each of its tools the agent calls, which can include text from pages the agent read. A token you give for a server is stored only on this device, sent only to that server, and never synced or put in a backup. That server's own privacy policy applies.

**Voice input (only when you press the microphone button).** Speech is turned into text by your browser's own speech recognition, which in Chrome sends the audio to Google's speech service. TuffAgent receives only the text, which goes into the message box for you to read before sending. Nothing is recorded or kept. Firefox has no speech recognition, so the button is not shown there.

**Websites you ask it to use.** When the agent clicks, types or navigates on a site, that site sees those actions the same way it would see yours, signed in as you.
## Cookie banners

By default TuffAgent declines optional cookies on banners that offer it, and never accepts on your behalf. **Settings › Agent › Cookie banners** changes this (Reject where possible, Accept, or Leave them alone). Nothing about this leaves your browser.

## Exports

**Export** in History saves a JSON file of a chat's messages, tool calls, results and timings to your computer. API keys are never included. What you do with that file is up to you.

## Permissions

TuffAgent asks for broad permissions (access to all sites, tabs, history, bookmarks, downloads and, in Chrome, the debugger) because it acts as a general browser assistant. It uses them only to carry out tasks you give it. See [STORE.md](STORE.md) for what each permission is used for.

## Children

TuffAgent is not directed at children under 13 and does not knowingly collect their data.

## Changes

If this policy changes, the new version will be published here with a new date.

## Contact

Questions or requests: open an issue at [github.com/beckettclarke/TuffAgent](https://github.com/beckettclarke/TuffAgent/issues) or visit [beckettclarke.ca](https://beckettclarke.ca).
