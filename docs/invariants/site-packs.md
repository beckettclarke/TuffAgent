# Invariants: Site Packs

Rules that must hold across `sites/index.js`, `sites/gdocs.js`, and `sites/canva.js`.

1. **Run-scoped activation.**
   - Site-pack tools and prompts are only injected while a matching site is open in the current run (`chatPacks` resets at run start in `sidepanel.js`). Visiting Google Docs in one run must not bloat later runs on unrelated sites.
   - A pack's `parts` are offered only when the chat's typed messages (and pinned rules) match them (`packTools`, `packAsk`). The choice is made when the run starts and stays put: the tool list is the start of the cached prefix. Attached files or pictures, or a request that points at instructions elsewhere (`parts.all`), offer everything.
   - What is left out runs through `<pack>_more({ args, tool })`. `callOf` / `normalize` turn it into the real tool's call before anything looks at the name (site rules, loop guard, labels, log); the chat history keeps the call as the model sent it. A new check that reads `tc.function.name` directly would miss these calls.

2. **Readback and honest mutation reporting.**
   - Every Docs failure states explicitly whether nothing was changed or whether the document may be partly edited (`Nothing was changed` vs. `may be partly edited`).
   - Multi-edit tools (`gdocs_write` `edits`, `gdocs_format` `edits`, `gdocs_table` `cells`) validate all inputs before mutating, stop on the first failure, and report `appliedCount`.
   - `gdocs_page_setup` modifies only mismatched fields and verifies each requested value inside the dialog before clicking OK.
   - `gdocs_read` supports `outline`, `text`, and `html` with `offset` and `max_chars` pagination.

   - A text target that is in the document more than once is never acted on at its first match by default: with neither `occurrence` nor `in` (the kind of paragraph), `gdocs_select`, `gdocs_format`, `gdocs_write`, `gdocs_comment`, `gdocs_equation` and `gdocs_image` refuse it and list where each match is (`matchPlaces`, from the export). The refusal needs the export to agree with the find bar's count; without that (no export, a match in a header or footer) the call goes on as before and `in` is refused. A find bar that stays on another match than the one asked for is an error, not an edit there.
   - `gdocs_read` says what an in-doc link points at (`bookmark in ¶6 Normal, this same paragraph`), prints contents entries as such, and lists very likely mistakes under `Worth checking:`.
   - An image whose URL answers with an HTTP error (or is not an image) is left out of a paste and reported, not pasted as a blank box.
   - Docs exports are cut to the open document tab (`?tab=t.…`, or `gdocs_read` `tab`), and the export cache is keyed by tab. The first tab (`t.0`) and a URL without a tab export the whole document, as before tabs were read. If a one-tab export fails, reads fall back to the whole document and say so; `verify` claims and `expect` checks never do.
   - "Read back" is said only of what was found: `gdocs_write` compares a pasted block's words with the export it already makes for the duplicate check, and the core `paste` compares with the editor's own text. An editor that shows only part of its text gets no claim, never a warning.
   - An export is reused for 30 s, or up to 3 minutes while `pageState`'s `saves` count shows Docs has not begun a save since. Both end at any Docs edit, and at any core call that could have changed a document (`agent.editSeq`; looks and calls on other sites' tabs don't count). An unknown `saves` count means the 30 s limit applies.
   - When the export itself is refused (a viewer of a file with downloads off), `gdocs_read` outline/text/html/audit (and so the final check) fall back to Docs' mobile view, else the text on screen, labelled `PARTIAL READ` with what is missing. `verify` refuses instead; a partial read never confirms an edit.

3. **Schema discipline for constrained decoders.**
   - Every tool schema declares all accepted keys cleanly (`additionalProperties: false` on nested items) and every JSON example in tool descriptions and prompts writes object keys in strict alphabetical order (enforced by `test/unit.mjs`).

4. **Internal pack calls do not double-count in the top-level loop guard.**
   - `API.exec` passes `_internal: true` so a pack invoking helper tools (`menu`, etc.) does not spuriously trip `callGuard` on the outer user-visible tool call.

5. **Canva semantic reads stay lightweight by default.**
   - Broad `canva_read` and automatic final checks default to `fonts: false`; targeted edits (`canva_set`) continue to verify requested font/style changes directly.
