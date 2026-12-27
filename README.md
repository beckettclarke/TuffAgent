<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/banner-light.png">
  <img alt="TuffAgent: a browser agent in your sidebar" src=".github/assets/banner-dark.png" width="100%">
</picture>

<br>

**A fast browser agent that lives in your browser's sidebar, in Chrome or Firefox.**<br>
It reads pages, clicks, types, drags and works your tabs, with any tool-calling model, from OpenRouter or straight from Claude, OpenAI, Google Gemini, Kimi, Qwen and others.

<br>

![Version](https://img.shields.io/badge/version-1.39.0-0a0a0a?style=flat-square&labelColor=0a0a0a&color=3a3a3a) ![Chrome](https://img.shields.io/badge/Chrome-121%2B-0a0a0a?style=flat-square&logo=googlechrome&logoColor=white&labelColor=0a0a0a&color=3a3a3a) ![Firefox](https://img.shields.io/badge/Firefox-128%2B-0a0a0a?style=flat-square&logo=firefoxbrowser&logoColor=white&labelColor=0a0a0a&color=3a3a3a) ![Manifest](https://img.shields.io/badge/Manifest-V3-0a0a0a?style=flat-square&labelColor=0a0a0a&color=3a3a3a) ![Models](https://img.shields.io/badge/models-any%20provider-0a0a0a?style=flat-square&labelColor=0a0a0a&color=3a3a3a) ![Build](https://img.shields.io/badge/build-none-0a0a0a?style=flat-square&labelColor=0a0a0a&color=3a3a3a)

[Install](#install) · [Features](#features) · [Site packs](#site-packs) · [How it works](#how-it-works) · [Settings](#settings) · [Development](#development)

</div>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/previews-dark.png">
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/previews-light.png">
  <img alt="Four side-panel screens: a live run, a finished task, the model picker and settings" src=".github/assets/previews-dark.png" width="100%">
</picture>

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

## Install

> [!NOTE]
> Until the store listings are live, load TuffAgent unpacked. There's nothing to build. To make the store uploads, see [Packaging](#packaging).

```bash
git clone https://github.com/beckettclarke/TuffAgent.git
```

**Chrome** (121 or later)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `TuffAgent` folder.
3. Click the toolbar icon, or press <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>Y</kbd> (<kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Y</kbd> on Windows and Linux).
4. Setup walks you through six short screens: pick a provider and paste its key (an [OpenRouter key](https://openrouter.ai/keys) reaches the most models; keys are stored only in this browser) and choose a model, then the expert, spending limits, what needs your OK, and tab access.

**Firefox** (128 or later)

1. Open `about:debugging#/runtime/this-firefox` and click **Load Temporary Add-on…**.
2. Choose `manifest.json` in the `TuffAgent` folder. A temporary add-on is removed when Firefox quits; to keep it, run `npx web-ext build` and install the zip in Firefox Developer Edition or Nightly with `xpinstall.signatures.required` off.
3. Click the toolbar icon, or press the shortcut, to toggle the sidebar. If Firefox asks, allow access to all websites; without it the agent can't read or click pages.
4. Follow the setup screens, as in Chrome.

> [!IMPORTANT]
> Firefox gives extensions no DevTools protocol, so TuffAgent does those jobs another way there: page dialogs are answered from inside the page, actions wait on the network through `webRequest`, and the clipboard paste goes through the page's own paste command (Firefox asks for clipboard access once, with your first message). Some things can't be rebuilt without it: **Trusted input** (Firefox always uses in-page events, which a few stubborn sites ignore), **editing tools for Google Docs, Sheets, Slides and Canva** (their reading tools work; the GitHub, Gmail and Notion packs work whole), and `run_js` on pages whose CSP blocks eval. Tab grouping needs Firefox 138 or later. If the shortcut clashes with one of Firefox's own, change it under `about:addons` › ⚙ › **Manage Extension Shortcuts**.

<table>
  <tr>
    <td width="33%"><picture><source media="(prefers-color-scheme: light)" srcset=".github/assets/onboard-light.png"><img alt="Connect a model" src=".github/assets/onboard-dark.png"></picture></td>
    <td width="33%"><picture><source media="(prefers-color-scheme: light)" srcset=".github/assets/empty-light.png"><img alt="New session" src=".github/assets/empty-dark.png"></picture></td>
    <td width="33%"><picture><source media="(prefers-color-scheme: light)" srcset=".github/assets/history-light.png"><img alt="Chat history" src=".github/assets/history-dark.png"></picture></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Connect</b> · paste a key</sub></td>
    <td align="center"><sub><b>Start</b> · ask for anything</sub></td>
    <td align="center"><sub><b>History</b> · reopen or export</sub></td>
  </tr>
</table>

### Shortcuts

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

## Features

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
| **Expert** | `consult`: ask a stronger model one or many questions in a single call, attaching cropped screenshots, the latest view or page text (optional, off by default) |

## Site packs

Some sites get extra tools (in Firefox, those for Google Docs, Sheets, Slides and Canva only read). A pack's tools and prompt notes are sent to the model only once a matching page is open in the chat, so every other site keeps the lean core tool list. Once on, a pack stays on for the rest of that chat, so the tool list (and the provider's prompt cache) doesn't change mid-task. Packs live in [`sites/`](sites); register a new one in [`sites/index.js`](sites/index.js).

<details>
<summary><b>Google Docs</b> &nbsp;<code>docs.google.com/document/…</code></summary>
<br>

| Tool | What it does |
| --- | --- |
| `gdocs_write` | Pastes markdown or HTML at the cursor, at the start or end, after or before a text match, or over a match. One call can hold a whole document body: headings, lists, links, bold and italic, tables with merged cells (`\|\|` in markdown, or HTML colspan and rowspan) and colored cells, images by URL, and `\pagebreak` lines. Inline font-family, font-size, color and background-color carry over. |
| `gdocs_select` | Finds text with Docs' find bar and selects it, or puts the cursor before or after it. `cursor: "doc_start"` or `"doc_end"` jumps to either end. |
| `gdocs_format` | Sets the paragraph style (Title, Subtitle, Heading 1–6, Normal), list type, bold, italic, underline, font (any Google font; ones missing from the menu are added from More fonts), size, text color, highlight, alignment and links on a text match, all in one call. Bold, italic and underline are set to the value you ask for, not toggled. Each call closes leftover menus and waits for the find bar to report the new match, so a batch of format calls can't land on the previous match. |
| `gdocs_comment` | Adds a comment to a text match, replies to a thread and resolves it, checking each step on the comment card. |
| `gdocs_mode` | Switches between editing, suggesting and viewing. |
| `gdocs_rename` | Renames the document and checks that the new title took. |
| `gdocs_equation` | Inserts an equation and types it with real keystrokes, paced so the equation box doesn't drop keys. |
| `gdocs_table` · `gdocs_header` · `gdocs_image` · `gdocs_page_setup` · `gdocs_share` | Edit table cells, merges and colors, header, footer and page numbers, image size, alt text and wrapping, paper size and margins, and link sharing. Each checks the result. |
| `gdocs_command` | Runs any menu command by name through Docs' menu search (Merge cells, Page numbers, Name current version…). Only an exact label match runs; otherwise the error lists the results. |
| `gdocs_read` | Reads one document tab at a time (`tab`, by title; default the open one) and returns its structure from Docs' own HTML export: page size and margins, each paragraph's style, alignment and inline formatting runs, tables with merges and colors, images, links, bookmarks, page breaks, header and footer, and open comments with replies. It also includes the comment and suggestion cards on screen, the save status and the mode. |

</details>

<details>
<summary><b>Google Sheets</b> &nbsp;<code>docs.google.com/spreadsheets/…</code></summary>
<br>

| Tool | What it does |
| --- | --- |
| `gsheets_read` | Reads the sheet from its export with A1 coordinates, any sheet tab without switching to it. `range` takes `B5`, `A1:F30`, `Sheet2!A1:D10`, whole columns or rows (`B:D`, `2:5`), open ranges (`A2:C`) and named ranges; `formulas:true` lists the formulas in it too. |
| `gsheets_write` | Pastes a table of rows at a cell, sets up to 50 cells (values or formulas such as `=SUM(B3:B10)`), or clears a range, then checks the values against the export. |
| `gsheets_format` · `gsheets_sheet` | Bold, italic, alignment, wrapping, number formats, text and fill colours and merged cells on a range (a merge that would drop values is refused); switch, add or rename sheet tabs, rename the spreadsheet, freeze rows and columns, insert or delete whole rows and columns (deleting asks first unless Permission is on Full Access). |
| `gsheets_chart` · `gsheets_share` | Adds a column, bar, line, area, pie, doughnut or scatter chart from a range, with a title, and checks it in the exported file; link sharing, returning the link. |

</details>

<details>
<summary><b>Canva</b> &nbsp;<code>canva.com</code></summary>
<br>

| Tool | What it does |
| --- | --- |
| `canva_read` | Returns the design: title, size, background, and every element front to back (in Position › Layers order) with id, kind, text, size and position in design px, fill, opacity, text size, weight, color and alignment, plus the current selection. Font names are off by default; `fonts:true` selects each text box to enumerate them. Requested font edits are still verified by `canva_set`. |
| `canva_select` | Picks an element by id, layer name or text through Position › Layers, never by clicking the canvas, and checks the selection box. |
| `canva_set` | Rewrites a text box, sets w/h/x/y through Position › Arrange, fill and text color through the color search (hex), opacity, font, size, bold and alignment, reading each one back. |
| `canva_arrange` | Moves an element to the front or back, or one step forward or backward, and reports the new order. |
| `canva_add` | Adds a text box (with its text), a square or a circle from Elements, and returns the new id. |
| `canva_delete` · `canva_page` | Deletes one element, or goes to, adds, duplicates or deletes a page, checking the counts. Deleting asks first unless Permission is on Full Access. |
| `canva_create` · `canva_rename` · `canva_download` | Cover the rest. `canva_download` won't download the same design twice unless asked, and it confirms the file in Chrome's downloads. |

After a click in a Canva design, the result says what got selected, for example `Selected: c2 shape 980×230 at (50, 113); fill #ffffff` or `page background`.

</details>

<details>
<summary><b>Google Slides</b> &nbsp;<code>docs.google.com/presentation</code> · <code>slides.new</code></summary>
<br>

| Tool | What it does |
| --- | --- |
| `gslides_read` | Reads the deck from its export with slide numbers, titles, text, active slide and speaker notes; supports `slides` ranges (`"1-5"`) and `query`. |
| `gslides_slide` | Navigates to, adds (with optional layout), duplicates, deletes, moves or renames slides, checking slide count and active index. |
| `gslides_edit` | Updates or appends speaker notes with readback, writes one text box (or adds one), or runs Find & Replace across the deck with export verification. |
| `gslides_share` | Link sharing, checked in the Share dialog, returning the link. |

</details>

<details>
<summary><b>GitHub</b> &nbsp;<code>github.com</code></summary>
<br>

| Tool | What it does |
| --- | --- |
| `github_read` | Reads issues, PRs (metadata, description, comments, CI checks, or full unified diff via `include:"diff"` / `file`), code files, directory trees and lists without page chrome. |
| `github_search` | Jumps straight to filtered issues, PRs, code, repos or commits and returns the structured list in one call. |
| `github_comment` · `github_issue` | Posts markdown comments, closes/reopens or creates issues with thread readback and Ask-before-acting approval. `github_issue` also adds and removes labels on the open issue or pull request. |
| `github_pr` | Reviews the open pull request (approve, request changes, comment) or merges it (merge, squash, rebase). Asks first unless Permission is on Full Access, and checks that GitHub took it. |

</details>

<details>
<summary><b>Gmail</b> &nbsp;<code>mail.google.com</code></summary>
<br>

| Tool | What it does |
| --- | --- |
| `gmail_read` | Reads visible thread lists (numbered rows, unread/starred/attachment state) or full expanded email threads, with the address of each attachment so it can be read or saved, and open compose drafts. |
| `gmail_search` · `gmail_open` | Jumps to a Gmail query, folder or label, or opens a thread by index/words and returns the expanded conversation in one call. |
| `gmail_compose` · `gmail_action` | Composes drafts, replies or forwards, with files attached (draft by default; asks before sending when Ask-before-acting is on), and archives, deletes, stars, labels or marks threads read/unread. |

</details>

<details>
<summary><b>Notion</b> &nbsp;<code>notion.so</code> · <code>*.notion.site</code></summary>
<br>

| Tool | What it does |
| --- | --- |
| `notion_read` | Reads breadcrumbs, page properties, numbered Markdown blocks (headings, to-dos, lists, toggles, code) and inline databases. |
| `notion_write` | Appends Markdown/text, inserts it before or after a block, replaces or deletes a block (asks first unless Permission is on Full Access), checks/unchecks to-dos or sets the page title with readback. |
| `notion_navigate` | Jumps directly to another workspace page via Quick Find and returns its structured content. |

</details>

## How it works

<details>
<summary><b>Seeing and aiming</b></summary>
<br>

- **Snapshots read like the page.** They contain text blocks, headings, table rows on one line (`| #1002 | Bob | $35 |`) and controls with refs. Links inside prose are written inline as `[Guido van Rossum](e52)`. When a page is too long for the budget, what's on screen (and any open dialog) is kept first, then whatever is nearest; the rest is marked "not shown".
- **Clickables are found the way a person sees them.** That covers ARIA roles and native controls, elements whose only sign is `cursor: pointer` (React and Vue handlers leave no attribute), labels standing in for hidden custom checkboxes, and controls in shadow DOM and same-origin iframes. Icon-only buttons get a name from their icon (`[icon: close]`), and unlabeled fields get one from the text before them.
- **Every element tool aims by ref or by label.** For example `target: "Add to cart"`, with `near: "Blue T-shirt"` (same row, card or list item) or `nth` when the label repeats. A label passed as a ref works too, and a stale ref can be retried by label.
- **Exact matches come first.** That holds in `click`, `find`, `menu` and every other tool that takes a target. A partial match is used only when it's the only one, and the result names what it hit. A partial match that would lock, delete, remove or move something ("Position" → "Lock position and appearance") is never clicked; the error lists the options instead.
- **Clicks land where the element really is.** If a sticky header or cookie banner covers its center, another visible spot is used or the element is scrolled clear. If a dialog or overlay covers it, nothing is clicked: the result names the cover and the button that closes it (`force:true` clicks through anyway). Coordinate clicks snap to the control at the point, or within a few pixels of it. An open list or menu over the target is closed with Escape first; if it won't close, the click fails instead of going through.
- **Drag works by ref, label (`to_target`), point or offset** (`dx`/`dy` for sliders), with a slow pick-up for pointer-based sortables. Ordinary DOM drags verify movement; sortable results include the full order. Large labelled SVG editors use visual-surface semantics, reporting connector/path changes when measured instead of falsely requiring a port to move. `reorder` plans a complete desired list order, while `drag paths` handles independent surface strokes with shared validation and settling.
- **`type` replaces a field's text** (select all, type, read back). Units, rounding and masks are allowed ("230" → "230 px"); anything else ("72" → "2", "230" → "5230 px") gets one retry with the whole value, then an error. A ref that now points at a hidden element fails. `type` also fills date, time, month and color inputs from natural values ("March 14, 2025", "1:30 PM"), picks options in a `<select>`, types short text key by key so autocompletes and masks react, and waits longer for suggestion lists.
- **`downloads` lists recent downloads** (name, type, size, state), so "download exactly once" can be checked.
- **Hidden screen-reader copies of the page** (Canva's `accessibility_dom`) are skipped.
- **Every action reports what changed.** The result lists what came on screen, what changed state (checked, expanded, renamed) and new text (errors, toasts, result counts). Large DOM replacements include a compact current-page snapshot. Coordinate clicks, canvas/SVG drags and canvas scrolling return a fresh labelled view and diagnostic pixel evidence; pixels are never treated as proof of success, and skipped views leave the outcome unknown. `get_text` requires every query term by default instead of returning unrelated partial matches; `any:true` opts into them.

</details>

<details>
<summary><b>Staying on its feet</b></summary>
<br>

- **Model calls are retried with backoff** on rate limits, overloaded providers, dropped connections, stalled streams (no data for 2 minutes) and empty replies. If tool calls already ran, the history keeps them and the next round picks up from their results.
- **Context overflow is recovered.** A request over the model's context window is retried with a tighter history instead of failing. A reply cut off by the output limit, or a stop with checklist items still open, gets one nudge back to work.
- **Loops are called out.** Repeating the same call with the same result three times adds a note telling the model to change approach. So does grinding since the checklist last changed: more than 20 key presses, more than 5 drags that moved nothing, or more than 10 `run_js` calls.
- **The goal stays in view.** Every 20 rounds the original request (and any open checklist items) is repeated at the end of the newest message.
- **Site edits are checked before finishing.** When a site pack made edits and the model is about to finish, the pack's read tool (`gdocs_read`, `canva_read`) runs once automatically, and the model checks its summary against it.
- **Nothing can hang the run.** Links that open a new tab switch the agent to it, with a snapshot. An `alert` is accepted and reported. A `confirm`, `prompt` or leave-page dialog stays open and is reported back; the action that opened it ends right away instead of hanging, and the model answers it with `dialog` (accept or dismiss). In Firefox, which can't hold a dialog open, it is answered "cancel" and `dialog accept` allows the next one. Every page call times out.
- **Rich editors get real input.** Slate, Lexical, ProseMirror, Draft and Quill editors (Discord, Slack, X, chat apps) are checked for focus, cleared with select-all and Backspace, and filled with trusted text insertion, in Chrome even with trusted input off. Lines are broken with Shift+Enter in chat composers, so a multi-line message isn't sent early, and with Enter in document editors.
- **Stalls are noticed without another model.** A tool still running after 60 seconds, 4 of the last 8 actions changing nothing, only 2 distinct calls among the last 10, or more than 2.5 minutes failing on one page and heading adds one framed advisory to the next tool result (at most 4 a run, 90 seconds apart). It goes to the model only: there is no banner in the panel, it is advice about the process, and it never stops a run.
- **Repeat views of a page print only what changed.** A full snapshot is followed by views that list new or changed lines and a count of unchanged ones. A full one is printed again on navigation, every 20 views, after more than 65% of lines change, after history is trimmed for an overflow, and before the last full one falls behind the point where old results are cut short.
- **Coordinate aids on the model's copy.** After a coordinate click the next capture rings the clicked point, and pages with few refs or a dominant canvas get a labelled coordinate grid. The capture shown in the step stays clean.
- **Network work is waited for.** With trusted input, actions also wait for the XHR or fetch requests they started (search results, form posts) before reporting, for up to 3 seconds. Long polls are learned and ignored.
- **Weak models are tolerated.** Tool arguments are repaired (code fences, double encoding, trailing commas, raw newlines), and tool names other agents use (`click_element`, `go_to_url`, `input_text`…) are understood.

</details>

<details>
<summary><b>Why it's fast</b></summary>
<br>

**No wasted round trips**

- The agent loop runs in the side panel itself, so there are no hops through the service worker.
- Responses stream, and tool steps show up the moment the model names them.
- Tool calls start the moment their arguments finish streaming, so the browser works while the model is still writing the next call.
- Several tool calls in one response run back to back. A run of independent ones (`tab_open`, `tabs_list`, `history_search`, `bookmarks`, `downloads`) starts together, so opening six tabs takes about as long as opening one; the tab opened last becomes current.
- Every run starts with bounded page context, or a screenshot when a dominant canvas application is detected, so the model doesn't need a discovery round.
- Navigating, opening a tab, a click that loads a new page, or a major DOM replacement returns current page context. Spatial actions return their own fresh view, and up to 20 independent known canvas clicks or surface drag paths share validation, one paint settle and one final capture. Bounded `click repeat` handles one known DOM control, and `reorder` executes a prevalidated full-list ordering without a model round per drag.
- Clicks, typing, keys and hovers report the elements that appeared on screen (menus, submenus, dialogs, suggestions) with refs, so the model can chain through menus without re-reading the page.
- When a tool call fails, the rest of that response is skipped instead of typing or clicking into a page that no longer matches the model's plan.
- Google Docs tools check their own work (toolbar state, title, comment cards) and fail loudly, so the model doesn't spend rounds re-reading and redoing steps that already worked.

**Short waits**

- Ordinary DOM actions wait for the DOM to go quiet (about 90ms), not for a fixed delay. Opaque canvas actions use two animation frames with a 120ms fallback, or an explicit 0–400ms delay. Navigations wait for DOMContentLoaded, not the full load.
- Waiting for the page to settle ignores blinking carets and spinners, so actions in editors don't always wait the full 700ms.
- A ref whose element was re-rendered (same role and name) is found again instead of failing as stale.

**Fewer calls per task**

- Screenshots tag every clickable element with its ref, so the model clicks by ref instead of guessing coordinates; anything else is aimed in the image's own pixels (`space:"image"` + `view_id`). `fast` captures are 640px/JPEG-50 for checks, `normal` is 1280px for aiming, and `high` uses up to 2048px for tiny details. Every capture has a `view_id`; image-space coordinates must name it, and stale navigation, viewport, scroll or layout state fails before input.
- Auto reasoning starts Low for direct actions and escalates upward to Medium at analysis/complex visual task boundaries or after repeated perception probes. It never oscillates downward, and explicit Low/Medium/High settings are never overridden.
- Text goes in with one `type` call. Without a ref it types at the caret, which is what rich editors like Google Docs need. `key` takes repeats (`Shift+ArrowRight*5`) and handles punctuation, shifted characters and macOS editing shortcuts (⌘A/C/V/X/Z).
- `paste` puts a whole formatted block in with one call. It sends a paste event first, which leaves your clipboard alone; if the page ignores that, it falls back to the real clipboard and ⌘V/Ctrl+V.
- `menu` clicks through menu, submenu and item by their visible labels in one call.
- `drag` does real drag-and-drop (kanban cards, sortable lists, drop zones) as well as plain mouse drags. With trusted input it catches Chrome's native drag and replays it as drag events. `to_position` drops before or after a list item, and `hold` covers long-press-to-drag. Shift-click and triple-click also select ranges.
- `run_js` runs through the DevTools protocol first, so pages with strict CSP and Trusted Types work.

**Cache-friendly prompts**

- Old tool output is trimmed in steps of 10, so earlier messages stay byte-identical and provider prompt caches keep hitting. Older screenshots are dropped.
- Old plain reasoning text is dropped at the same cut-off. On long runs it was most of the prompt (about 120k tokens by round 200), slowing time to first token and inviting the model to re-argue settled steps. Signed or encrypted reasoning, which providers need back, is kept.
- The system prompt has no clock time. Anthropic models get a cache breakpoint on the newest message.
- Requests can be routed to the lowest-latency provider. A host that starts queueing mid-run, or is far slower than the model's usual first token, is left for another (`routing.js`).

</details>

<details>
<summary><b>Look</b></summary>
<br>

The panel is monochrome, with icons from [Lucide](https://lucide.dev) (ISC License, bundled in `iconset.js` as inline SVG symbols, so the panel makes no outside request for them). It follows the system light or dark theme, or the one picked in Settings.

On the page, the agent shows the same look: an ink frame with a paper hairline (so it reads on light and dark sites), a black cursor, and a pill at the bottom with the TuffAgent mark and the current step ("Clicking “Add to cart”"). Typed text never appears in the pill; it just says "Typing". The pill has two small buttons. **Stop** ends the run. **Take over** pauses it so you can use the page yourself: the step under way finishes or is cut off, nothing more is sent to any page, and the debugging bar goes so you can type. **Continue** (on the pill or in the panel) carries on; the agent is told you worked on the page and looks at it again first. **Take over** is also next to the timer in the panel. Only a real press counts: the page and the agent's own clicks can't press them.

Behind the panel is an ASCII field. Glyph brightness comes from slow noise, a soft lens under the pointer, and ripples sent from what happens (keystrokes, sending, each tool step starting and finishing, errors, the run ending). While the agent works, whatever it's busy with pulses, faster when it's acting than when it's thinking.

Every tool, and most of their variants (scroll up vs down, Enter vs Escape, Canva bring-to-front vs send-back), has its own icon ([`icons.js`](icons.js)). A strip in the composer shows the phase (waiting, thinking, writing, planning a call, acting), the step's icon and label, and a timer.

</details>

## History and logs

The line under the composer shows totals for the whole chat: time the agent spent working (time waiting on you doesn't count), tokens and cost, and how much of the model's context window the last request took. Hover for details, such as older results being shortened to save space. The numbers update live during a run.

The clock button opens your chat history. Search chats and their messages, click a chat to reopen it, export one from its ⋯ menu (a JSON log, or Markdown), or use **Export all**. **Import** reads exported JSON logs back as new chats. Editing a sent message, or running it again, keeps the earlier version: switch between them with ‹ 2/3 › under the message. Only the version shown goes to the model. **Settings › Usage and data › Chat history** shows how much is saved and can delete everything at once. An export is a JSON file with every message and tool call (input and result), the page URL after each action, model timings (time to first token and total), token use and cost, and errors. Each run ends with per-task aggregates for model rounds/time, tool time, captures, failures, tokens and cost. It also includes the settings and system prompt in effect. **API keys are never included.**

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| Providers | OpenRouter | Keys for OpenRouter, Claude (Anthropic), OpenAI, Google Gemini, Kimi (Moonshot), Qwen Cloud, DeepSeek, xAI, Mistral or any OpenAI-compatible URL. Each takes an optional base URL (Qwen keys are regional). |
| Model | DeepSeek V4.1 Flash (`deepseek/deepseek-v4.1-flash-1017` on OpenRouter) | Any tool-calling model on a connected provider. The picker is also in the composer, with a tab per provider; type an id to use a model the list leaves out. |
| Expert consult | Off | Lets the agent ask a stronger model, which can be on a different provider than the main one. Set its model, reasoning and a calls-per-run limit (10). Setup turns it on (on the main model's provider unless you pick another), with GPT-6.2 Sol, Claude Opus 5.5 and Gemini 4 Neon suggested on OpenRouter. **Keep to that level** stops the agent asking it to think harder than you set (off by default; a call at High can take minutes). A call that has not answered after three minutes is ended. |
| Prices | — | For direct providers, prices come from known rates or OpenRouter's catalog; type your own for anything else. |
| Reasoning | Auto | Auto classifies the request: Minimal for greetings, navigation, direct actions and games, Low for reading and inspecting, Medium for synthesis, counting and complex visual work. It steps up on visual surfaces, repeated probes and new section headings, and after a stopped or unfinished run at Medium or above the next run doesn't start at Minimal. The levels offered (Off, Minimal … Max) are the ones the model lists; Off is disabled for models that always reason. |
| Mode | System | System, Light or Dark. |
| Theme | Obsidian | The panel's colours: Obsidian (black and white), Graphite, Midnight, Forest, Plum or Ember, each with a dark and a light side. |
| Accent | Mono | The colour of buttons, switches, the working line, and the glow on pages the agent controls. |
| Background | None | A picture behind the chat: one of four Unsplash photos, a link to a picture, or one you upload. It is kept faint, and fainter in a conversation. Linked pictures load from their site; an uploaded one stays on this device. |
| Text size | Medium | Small, medium or large text in the chat. |
| Choose hosts by | Fastest | OpenRouter only. **Fastest** routes to the lowest-latency host. **Fastest writing (Nitro)** (`:nitro`) goes by how fast hosts write, which matters most when the model thinks a lot; the fast tiers cost more, so they are only used with Block pricey hosts off. **Lowest price (Floor)** (`:floor`) picks the cheapest. **OpenRouter’s pick** leaves it to OpenRouter. Whichever it is, a run leaves a host that starts queueing or is far slower than the model usually is on it. |
| Page highlight | On | Glow, cursor and the pill with **Stop** and **Take over** on pages the agent controls. Off, those buttons go too; **Take over** stays in the panel. |
| Step detail | Compact | Steps read `Clicked "Save"`. **Verbose** expands each step's details. **Technical** does too, and shows element refs and roles (`Clicked [e12] button "Save"`). |
| Real mouse and keyboard | On | Real mouse and keyboard events through the DevTools protocol. Chrome shows a debugging bar while the agent acts. Hidden in Firefox, which doesn't have it. A leftover attachment of TuffAgent's own is replaced; DevTools or another extension attached to the tab gives a clear error. |
| Permission | Ask before risky actions | Also in the menu beside the message box. Before clicking a send, pay or delete control (or such a menu item), the run waits on an Approve/Deny card. A denied click is refused. **Always ask** also asks before submitting, saving, confirming, downloads, uploads, checkout pages and canvas clicks. Both ask before uploading a file from disk, or typing a password, card number or code you didn't give it; once per pair of sites a run, before text read on one site is typed into or sent to another; and before a tool on an MCP server that isn't marked read-only. **Full Access** never asks: it does all of that by itself, signs in with 1Password or Bitwarden if that is on, and makes choices instead of asking you. Spending limits and site rules still hold, and it can still stop at something only you can do, such as a CAPTCHA. A page that manages to trick the agent isn't stopped by a question either, so use it for tasks and sites you trust. |
| Site rules | — | Blocked or Read-only sites. First-run setup and Settings can add a suggested list that blocks banks and keeps webmail read-only. |
| Scheduled tasks | — | Prompts that run by themselves every hour, day, weekday or week, every so many minutes, hours or days (at least 10 minutes apart), or at the times of a cron line, in a background tab while the browser is open (one missed while it was closed runs once when it opens). They wait while another run is going, stop after 20 minutes, can't ask you anything, and are refused anything that needs approval unless Permission is on Full Access. Each can have its own model and permission level, and can be edited. Each result is saved in History (the last 10 per task, listed under the task). |
| MCP servers | — | Remote MCP servers (Settings › Connectors), or programs on this computer through the optional [companion](companion/README.md#mcp-servers-on-this-computer). Their tools join the agent's when a run starts. A server that needs a sign-in opens its page in a tab. The agent gets at most 40 tools of a server: **Choose tools** picks which, and **Refresh tools** asks the server again. Sign-ins, tokens and headers stay on this device: never synced or backed up. |
| Companion | Off | Optional, for macOS, Windows and Linux. Lets other agents on this computer, such as Claude Code, start TuffAgent tasks, follow them and answer its questions, through a small program. The Companion button at the top of the panel gives the one command that installs it; nothing else is needed ([`companion/`](companion)). You allow each agent once, and only you can approve paying, sending or deleting. **1Password**, a switch of its own in the same place, lets TuffAgent sign in with your saved logins after asking you (Full Access doesn't ask); the model never sees a password. If the 1Password app is here when you install the companion, it is turned on and your account is found for you. **Bitwarden** does the same through Bitwarden's own command-line tool, and **Raycast** adds commands to start, follow and stop tasks from there. Asks for the `nativeMessaging` permission when you copy the command or turn it on, and gives it back when turned off. |
| Notify when a run ends | Off | A desktop notification when a run finishes, fails or needs you while the panel isn't in view. Asks for the `notifications` permission when turned on. |
| Steps per run | No limit | Model rounds per request, up to 500. |
| Money per run, money per day, time per run | $0.50 a run, $5 a day, 30 minutes | A run that reaches one pauses with **Continue** / **Stop**. An empty field is no limit. |
| Sync settings | On | Preferences follow you to your other browsers signed in to the same account. Keys, MCP servers, every model choice, the panel mode and the form-fill profile stay on each device. |
| Sync notes and prompts | Off | Site notes, saved prompts and scheduled tasks follow you the same way. Turn it on in each browser. A task arrives switched off, so two browsers don't both run it; its reports, chats and model stay where it ran. What doesn't fit in the browser's sync space (about 100 KB) or looks like a password stays on that browser. |
| Instructions | — | **Instructions for every run**: added to the system prompt. **Notes for specific sites**: notes (500 characters each) given when a run starts on a matching site, or moves to one; matched on the tab's address, never on page text, about 3,000 characters per run at most. Notes that look like secrets or attempts to override the agent's rules are refused. **Files**: Markdown or text files (up to 20, 100,000 characters each), such as a guide to how you write. On for every chat, or attached to one with the paperclip. Each message lists only their names and first lines; the agent reads one in full with `read_context` when the task needs it, and that text stays whole for the rest of the run. |
| Chat history | — | How many chats are saved and how much space they use, with **Import…** and **Delete all**. |
| Backup | — | Settings, notes, prompts and files as one JSON file, to export or import. Provider keys are never included. |
| Lifetime usage | — | Input, cached, output and reasoning tokens, cost and runs since counting began, with the expert's usage apart. Deleting chat history keeps it. |

The microphone button in the composer (Chrome) turns speech into text with the browser's own speech recognition; the first time, a tab opens to allow the microphone. Word, Excel, PowerPoint and EPUB files can be attached, or read from a link, like PDFs: the agent gets their text, tables, notes and comments, not pictures or charts. Old .doc, .xls and .ppt files and ones with a password can't be read. An attached PDF that is a scan comes to the model as page pictures (up to 6) when it reads the file. That covers pages stored as JPEG, fax (CCITT), JBIG2 or plain samples; JPEG 2000 pages can't be read this way.

Settings opens on a short menu. The two models are at the top, with their reasoning, then tab access and permission, then a tile for each of the other pages that says what is set. The search covers every page, and also knows the settings’ older names. What a setting does is said under its name; lists, such as site rules and saved prompts, have a page of their own. It also lists the keyboard shortcuts and links to the source, the privacy policy and the issue tracker.

When a run fails for a reason you can fix, the error says what to do: a rejected key offers **Update key**, an empty balance offers **Add credits** and **Change model**, and a model that can't take the request offers **Change model**.

## Development

There's no build step: the source is what the browser loads. After a change, click the reload icon on the TuffAgent card in `chrome://extensions` (or **Reload** in `about:debugging` in Firefox) and reopen the panel.

To run it in a fresh Firefox profile, or check it against Firefox's add-on rules:

```bash
npx web-ext run
```

```bash
npx web-ext lint --ignore-files 'test/**' '.github/**'
```

### Packaging

```bash
node scripts/pack.mjs
```

Writes `dist/tuffagent-<version>-chrome.zip` and `dist/tuffagent-<version>-firefox.zip`, each with a manifest trimmed for its browser. [`STORE.md`](STORE.md) has the listing copy, permission justifications, privacy answers and the review risks to expect.

### README images

```bash
node scripts/readme-shots/shoot.mjs && node scripts/readme-shots/compose.mjs
```

Remakes the screenshots in `.github/assets` from this checkout's real panel, in dark and light. A scripted mock model runs real tools on stand-in pages served locally, so no key is needed and nothing is billed. It needs Chrome for Testing (`npx playwright install chromium`) and network access for OpenRouter's public model list.

### Tests

```bash
node test/unit.mjs
```

That runs the unit tests for the streaming client (including resolved model identity), tool-argument repair, reasoning classification and escalation (plus the classifier's own suite in `test/reasoning.test.mjs`), run metrics, view identity/crop origins, click and drag bursts, bounded repeat validation, initial messages, exact-only image deduplication, page dialogs, rich-editor typing, pinned rules, context files, the slash palette, batches, leaked tool-call markup, fixed-wait reasons, memory, stall signals, snapshot deltas, approvals, Docs tables, and a size budget for the system prompt (17,550 characters for the heaviest setup).

To see where a run's prompt tokens go (snapshots, screenshots, tool definitions, reasoning…) and how many snapshot lines repeat between views, export a chat from History and run:

```bash
node scripts/analyze-log.mjs ~/Downloads/tuffagent-*.json
```

`node scripts/analyze-latency.mjs <export.json>` shows where the time went instead: waiting for the first token, the model writing, tools, and what a slow provider cost.

To time the engine itself, with no model in the way, replay a scripted run. The real panel drives a real tab, a mock model answers at once, and the page scores the result:

```bash
node scripts/bench-replay.mjs --scenario office-flow                    # a local multi-step form
node scripts/bench-replay.mjs --scenario office-flow --compare ../old   # turn about with an older build
node scripts/bench-replay.mjs --scenario slow-host                      # the mock plays a slow provider host
node scripts/run-browser-checks.mjs                                     # both fixture suites, headless
node scripts/check-two-panels.mjs                                       # two panels sharing storage and a tab
node scripts/check-background-cdp.mjs                                   # trusted input on a locked background tab
```

Both need a Chromium that still takes `--load-extension` (Chrome for Testing, Chromium or Edge; set `CHROME_BIN` if it isn't found). A replay measures tool time, waits and round count. It says nothing about a model's speed or accuracy: that still takes a live run.

The page runtime and the Canva pack have browser fixtures. Serve the folder:

```bash
python3 -m http.server
```

| Fixture | Run in the console | Covers |
| --- | --- | --- |
| `/test/fixture.html` | `await runChecks()` | Existing DOM/typing/drag checks plus major-update context, strict text queries, full-list reorder, SVG connector evidence, structured canvas/SVG inspection, prevalidated click/drag bursts, bounded DOM repeat, paint settling and wheel fallback. Synthetic fixture input complements, but does not replace, an unpacked-extension trusted-input check. |
| `/test/canva.html` | `await runCanvaChecks()` | A stand-in for Canva's editor, built from the control names and DOM seen in a real run. Exercises read, select, set, arrange, background, rename and add. It tests the pack's logic, not Canva itself. |

### Project layout

| File | Role |
| --- | --- |
| [`manifest.json`](manifest.json) | MV3 manifest: permissions, side panel (Chrome) and sidebar (Firefox), shortcut |
| [`background.js`](background.js) | Background script: wires the toolbar button to the panel and starts scheduled tasks |
| [`companion/`](companion) · [`companionbg.js`](companionbg.js) · [`companion.js`](companion.js) · [`signin.js`](signin.js) · [`pair.html`](pair.html) | The optional companion for macOS, Windows and Linux: the program, its connection, the page of a run another agent started, signing in with 1Password or Bitwarden, commands for Raycast, and the window that asks to allow an agent |
| [`compat.js`](compat.js) | Firefox shims: promise-based `chrome`, and whether the DevTools protocol is there |
| [`sidepanel.html`](sidepanel.html) · [`sidepanel.css`](sidepanel.css) · [`sidepanel.js`](sidepanel.js) | The panel UI and the agent loop |
| [`llm.js`](llm.js) | Streaming client for OpenAI-compatible providers and Claude, with retries and resolved-model metrics |
| [`backends.js`](backends.js) · [`anthropic.js`](anthropic.js) | Provider registry, prices and cost maths; translation to and from Claude's Messages API |
| [`consult.js`](consult.js) | The `consult` tool: argument checks, the expert's prompt, and one call to it |
| [`prompt.js`](prompt.js) | The system prompt, built from plain options so its size can be tested |
| [`visual.js`](visual.js) | Pure reasoning/escalation, snapshot deltas, run metrics, initial-message, view-registry, coordinate/burst and image-admission helpers |
| [`reasoning.js`](reasoning.js) | The Auto prompt classifier, ported from CrazyAgent with its tests |
| [`rules.js`](rules.js) · [`memory.js`](memory.js) · [`context.js`](context.js) · [`stall.js`](stall.js) | Pinned rules, site memory (matching, secret and injection checks, budget), context files (checks, the per-message index, `read_context` text), stall signals |
| [`tools.js`](tools.js) | Tool definitions, capture/view helpers, labels and execution |
| [`content.js`](content.js) | Page runtime in the isolated world: snapshots, refs, aiming, actions |
| [`keys.js`](keys.js) | Key-sequence parsing shared by the page and the panel |
| [`md.js`](md.js) · [`docmd.js`](docmd.js) | Markdown for the panel, and markdown to HTML for pasting into rich editors |
| [`activity.js`](activity.js) · [`icons.js`](icons.js) · [`iconset.js`](iconset.js) | Activity strip, tool icons, bundled Lucide icon set |
| [`sites/`](sites) | Site packs (Google Docs, Google Sheets, Google Slides, GitHub, Gmail, Notion, Canva) |
| [`test/`](test) | Unit tests and browser fixtures |
| [`scripts/pack.mjs`](scripts/pack.mjs) | Builds the Chrome and Firefox store zips |
| [`scripts/analyze-log.mjs`](scripts/analyze-log.mjs) | Prompt-token breakdown of exported chats |
| [`PRIVACY.md`](PRIVACY.md) · [`STORE.md`](STORE.md) | Privacy policy, and the store submission kit |

## Privacy

- Your API keys are kept in the extension's local storage on this device, and each is sent only to its own provider.
- Page content goes to the model you choose, on the provider you chose, only while the agent is working on a task. With expert consult on, the questions and any screenshots or page text you let it attach also go to the expert's provider. What the agent reads with its tools goes there too: earlier chats it searches (`history_search` with `source: "chats"`) and, when it asks for it, your system clipboard.
- Chats and logs stay in the browser unless you export them.
- With **Sync settings** on (the default), preferences go through your browser account's sync to your other browsers. Keys, MCP servers, model choices and the form-fill profile don't. Site notes, saved prompts and scheduled tasks go only if you turn on **Sync notes and prompts**.
- The full policy is in [`PRIVACY.md`](PRIVACY.md).

> [!WARNING]
> TuffAgent can click, type and run JavaScript on any site you're signed in to. Give it tasks you'd be comfortable doing yourself, and watch the first runs on sites that matter.

## License

TuffAgent is licensed under the [GNU General Public License v3.0](LICENSE). The bundled Lucide icons are under the ISC License.

<br>

<div align="center">
<sub>Built by <a href="https://beckettclarke.ca">Beckett Clarke</a></sub>
</div>
