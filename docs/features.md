# Features

## Highlights

<table>
  <tr>
    <td width="190"><b>Any model</b></td>
    <td>Claude, GPT, Gemini, Grok, Qwen, Kimi and 300+ more through one OpenRouter key, or connect Claude, OpenAI, Google Gemini, Kimi, Qwen Cloud, DeepSeek, xAI, Mistral or your own endpoint directly. Switch from the composer at any time.</td>
  </tr>
  <tr>
    <td width="190"><b>Asks an expert</b></td>
    <td>A cheap model does the clicking and hands hard questions (quizzes, math, charts) to a stronger one on any provider, with cropped screenshots if needed. Cost shows as one figure, with the primary/expert split on hover.</td>
  </tr>
  <tr>
    <td width="190"><b>Sees pages like a person</b></td>
    <td>Snapshots read in page order, find clickables by cursor, label and icon, and look inside shadow DOM and iframes.</td>
  </tr>
  <tr>
    <td width="190"><b>Hits what it aims at</b></td>
    <td>Targets elements by label (<code>near</code>, <code>nth</code>), works around covered buttons, snaps coordinate clicks to controls, and checks that each action did something.</td>
  </tr>
  <tr>
    <td width="190"><b>Fast by design</b></td>
    <td>The agent loop runs in the panel, tools start while the model is still streaming, independent calls run in parallel, and prompt caches stay warm.</td>
  </tr>
  <tr>
    <td width="190"><b>Hard to knock over</b></td>
    <td>Retries with backoff, recovers from context overflow, warns the model when it loops, and repairs broken tool arguments.</td>
  </tr>
  <tr>
    <td width="190"><b>Site packs</b></td>
    <td>Dedicated tools for Google Docs, Google Sheets, Google Slides, GitHub, Gmail, Notion and Canva that check their own work.</td>
  </tr>
  <tr>
    <td width="190"><b>Full logs</b></td>
    <td>Every chat exports to JSON: messages, tool calls, results, timings, tokens and cost. API keys are left out.</td>
  </tr>
</table>

## Tools

| Area | Tools |
| --- | --- |
| **Tabs** | list, open, switch, close, group |
| **Navigation** | go to a URL, back, forward, reload |
| **Reading** | page snapshots with element refs, strict all-term `get_text` queries (optional partial matches), `find`, YouTube video details and transcripts through `get_text`, HTML tables and grids by cell (`table`; a grid that draws only the rows in view is scrolled from `from_row`) |
| **Acting** | click/repeat, drag/path bursts, full-list reorder, type, keys, paste (text, markdown or HTML), menu paths, scroll, hover, native selects, `upload` (to a file input, or dropped on a page's drop area when it has none), an agent clipboard kept apart from yours (`clipboard`; it uses the system one only when asked), `batch` (2–20 known actions in one call, refs checked first, stops at the first failure) |
| **Vision** | automatic canvas views; structured canvas/SVG inspection; cropped surface captures; fast/normal/high screenshots with ref tags, view ids and image-to-CSS scale; fresh views from spatial actions |
| **Scripting** | JavaScript in the page or any iframe, run through the DevTools protocol so strict CSP pages work (Chrome) |
| **Browser data** | bookmarks (search, tree, create, remove), history search, downloads |
| **Past chats** | `history_search` with `source: "chats"`: earlier chats' requests, answers and the steps that worked or failed on each site |
| **MCP servers** | tools from remote MCP servers you add (Streamable HTTP, with an OAuth sign-in, a bearer token or headers of your own), as `mcp_<server>__<tool>`; a server's resources and prompts are one tool each |
| **Planning** | a requirements checklist for long tasks |
| **Asking you** | `ask_user`: 1–4 questions in one card, each with choices (pick one or several) and an Other box for your own words; the card takes the composer's place at the bottom until you answer, then the run carries on. Skip lets it choose |
| **Secrets** | keys, tokens and passwords on a page are hidden from the model, which gets a placeholder it can type or paste into a field, where the real value goes in; `ask_secret` asks you for one in a private card, and the model gets a placeholder for that too |
| **Expert** | `consult`: ask a stronger model one or many questions in a single call, attaching cropped screenshots, the latest view or page text (optional, off by default) |

## Shortcuts

| Keys | Action |
| --- | --- |
| <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>Y</kbd> | Open the panel |
| <kbd>⏎</kbd> | Send |
| <kbd>⇧</kbd> <kbd>⏎</kbd> | New line |
| <kbd>↑</kbd> <kbd>↓</kbd> | Step through earlier prompts (in an empty composer) |
| <kbd>Esc</kbd> | Stop the agent, or close a sheet |
| <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>O</kbd> | New chat |
| <kbd>⏎</kbd> while it works | Queue a message for its next step (steer). Each queued message gets its own row to edit or remove; they all go in together. <kbd>⏎</kbd> on an empty composer sends them at once |
| <kbd>/</kbd> | Open the command palette (<kbd>↑</kbd> <kbd>↓</kbd> choose, <kbd>⏎</kbd> or <kbd>Tab</kbd> run, <kbd>Esc</kbd> close) |
| `/pin` text · `/unpin` n · `/rules` | Pin a rule to this chat (up to 8, 240 characters each), remove one (by number, words, or `all`), list them |
| `/attach` | Attach a context file (a writing style guide, notes) to this chat. Same as the paperclip, or dropping a file on the panel |
| `/run` name · `/`name | Send a saved prompt (Settings › Instructions), filling its slots: `/run weekly-report topic=sales, week=12`. With a slot still empty, it waits in the composer. `/`name always puts it there first. `{{url}}`, `{{title}}`, `{{site}}` and `{{date}}` fill themselves in from the open page. A prompt kept for a site is offered in an empty chat there; it never sends itself |
| `/new` · `/model` · `/mode` · `/history` · `/export` · `/settings` | New chat, model picker, permission and tab access, past chats, export this chat's log, settings |

On Windows and Linux, use <kbd>Ctrl</kbd> for <kbd>⌘</kbd>. Settings lists the shortcuts with the keys your browser actually has bound.

## History and logs

The line under the composer shows totals for the whole chat. It is on with your own key and off on a TuffAgent plan; **Settings › Appearance › Chat totals** changes that. It shows time the agent spent working (time waiting on you doesn't count), tokens and cost, and how much of the model's context window the last request took. Hover for details, such as older results being shortened to save space. The numbers update live during a run.

The clock button opens your chat history. Search chats and their messages, click a chat to reopen it, export one from its ⋯ menu (a JSON log, or Markdown), or use **Export all**. **Import** reads exported JSON logs back as new chats. Editing a sent message, or running it again, keeps the earlier version: switch between them with ‹ 2/3 › under the message. Only the version shown goes to the model. **Settings › Usage and data › Chat history** shows how much is saved and can delete everything at once. An export is a JSON file with every message and tool call (input and result), the page URL after each action, model timings (time to first token and total), token use and cost, and errors. Each run ends with per-task aggregates for model rounds/time, tool time, captures, failures, tokens and cost. It also includes the settings and system prompt in effect. **API keys are never included.**

## Firefox

Firefox gives extensions no DevTools protocol, so TuffAgent does those jobs another way there: page dialogs are answered from inside the page, actions wait on the network through `webRequest`, and the clipboard paste goes through the page's own paste command (Firefox asks for clipboard access once, with your first message). Some things can't be rebuilt without it: **Trusted input** (Firefox always uses in-page events, which a few stubborn sites ignore), **editing tools for Google Docs, Sheets, Slides and Canva** (their reading tools work; the GitHub, Gmail and Notion packs work whole), and `run_js` on pages whose CSP blocks eval. Tab grouping needs Firefox 138 or later. If the shortcut clashes with one of Firefox's own, change it under `about:addons` › ⚙ › **Manage Extension Shortcuts**.
