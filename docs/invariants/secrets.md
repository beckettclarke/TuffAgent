# Invariants: Secrets

Rules that must hold across `src/content/secrets.js`, `src/agent/secrets.js`, `tools.js` (`putSecrets`, `hideSecrets`, `veilCards`, `placesGate`) and `sidepanel.js` (`secretCard`). Cards and saved logins have their own, in [`companion.md`](companion.md).

1. **The model gets `{{secret:name}}`, never the value.**
   - A secret is one a page shows (`TuffSecrets.find`: a known key format, or a mixed string whose nearest label says it is one) or one the user typed into the `ask_secret` card.
   - `exec` is the one way out: every result, label, picture caption and error goes through `hideSecrets`, and so does the opening view. New ones are taken from the page itself, because a result can hold only the start of a long key. One that can't be had whole becomes `•••`, never a placeholder for part of it.
   - Values never go into a log, a saved chat, settings, sync, an export or `storage.local`. They are in the panel's memory and `chrome.storage.session` (memory only, closed to pages), so a later run or another window hides them too, until the browser quits.
2. **Only `type` and `paste` turn a placeholder into its value** (also as batch steps). Everywhere else `placesGate` refuses it, so neither the value nor the placeholder's own text ends up in an address, a script or a file.
3. **Another site asks first.** A value goes back into the site it is from without a question. Any other one is asked about, once a run for each (`secretOk`), by where the field's own document is. Full Access only notes it. One copied from the system clipboard is from no site, so it always asks.
4. **Pictures.** `veilCards` covers them in every frame before a capture: a grey bar over text (`::highlight`, so nothing moves), dots in fields. A known value is told only to documents of a site it is from or was put into. Apps that draw their text (`DRAWN`: Docs, Sheets, Slides, Canva) can't be covered, so nothing is typed there.
5. **Scripts.** `run_js` is refused while a field holds a value typed by placeholder. What a script returns is also searched for the value in base64 and for what password fields hold. This isn't a wall: a script can rewrite a value that a page shows as text in ways nobody looks for.
6. **Ordinary words** (`weak`: under 6 characters, or a short lower-case word) would blank half of a page, so their field is covered (`seal`) and script results are, not the rest of the page.
7. **`ask_secret` is only ever answered by the user in the panel**, never by an agent that started the run. It also asks with Full Access, where the other way is `request_help`, which ends the run to wait. Scheduled tasks aren't offered it. The card names the site the panel sees, never one the model names.
8. **Nothing is hidden inside a web address** unless it is already known: a sign-in or reset link has to stay one the run can open.

`scripts/checks/check-secrets.mjs` runs all of it in Chrome.
