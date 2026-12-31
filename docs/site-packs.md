# Site packs

Some sites get extra tools (in Firefox, those for Google Docs, Sheets, Slides and Canva only read). A pack's tools and prompt notes are sent to the model only once a matching page is open in the chat, so every other site keeps the lean core tool list. Once on, a pack stays on for the rest of that chat, so the tool list (and the provider's prompt cache) doesn't change mid-task. Packs live in [`sites/`](../sites); register a new one in [`sites/index.js`](../sites/index.js).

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
