# TuffAgent website

A static site with no build step: plain HTML, CSS and a few small scripts. It's dark, in TuffAgent's own colours: the obsidian ground and amber dot of the logo, set in Instrument Sans with DM Mono for figures.

| Page | File |
| --- | --- |
| Home | `index.html` |
| Features | `features.html` |
| Site packs | `site-packs.html` |
| Models and cost | `models.html` |
| Get started | `install.html` |
| FAQ | `faq.html` |
| Changelog | `changelog.html` |
| Privacy policy | `privacy.html` |
| Terms of use | `terms.html` |
| Not found | `404.html` |

## Before publishing

1. **Store links.** Every "Add to Chrome" and "Add to Firefox" button points at a placeholder. Replace these two strings across all pages once the listings are live:

   ```
   https://chromewebstore.google.com/detail/tuffagent/CHROME_EXTENSION_ID
   https://addons.mozilla.org/firefox/addon/FIREFOX_ADDON_SLUG/
   ```

   The buttons also carry `data-store="chrome"` and `data-store="firefox"`, so they're easy to find.

2. **Link previews.** `og:image` is a relative path (`assets/img/og-dark.png`). Most social sites need an absolute URL, so change it to the full address once you know the domain.

3. **Terms of use.** The terms are a plain-language starting point, not legal advice. Have them reviewed, and add a governing-law clause for your jurisdiction if you want one. The repository has no `LICENSE` file yet; the terms point at "the license in that repository".

4. **Privacy policy URL.** Once the site is live, the store listings can use `privacy.html` here in place of the GitHub link in `STORE.md`.

## Previewing

```bash
python3 -m http.server 4317 -d site
```

Then open <http://localhost:4317>.

## Hosting

Any static host works. For GitHub Pages, publish the `site` folder with a Pages workflow (Pages can only serve the repository root or `/docs` directly). `404.html` is picked up automatically on GitHub Pages and Netlify.

## How it's built

The pages use a design system copied into `assets/` (from the design-taste-frontend skill):

| File | What it does |
| --- | --- |
| `assets/system.css`, `system.js` | Grid, type scale, buttons, nav, footer, tabs, the phone menu |
| `assets/ui/`, `layout/`, `motion/`, `icons/icon.css` | Cards and panels, the hero layouts, hover and entrance motion, icon tiles |
| `assets/moments/` | The two scroll moments on the home page: the statement's letters and the circle that opens the feature band |
| `assets/brand.css` | TuffAgent's own parts: the logo, keycaps, the fact list, the legal row |
| `assets/inner.css` | The inner pages, which are read top to bottom instead of one screen per section |
| `assets/icons/` | Real provider and browser logos, from `icons.mjs` (credits in `icons-credits.json`) |

Don't edit the system's files; put changes in `brand.css`, `inner.css` or a page's own `<style>`. The palette sits in a `:root` block at the top of every page.

## Changelog

`changelog.html` reads `CHANGELOG.md` from GitHub when it opens (`assets/changelog.js`), so it stays current without republishing. It also ships a snapshot for readers without script; refresh it before publishing with `node scripts/site-changelog.mjs`. Releases before 1.8.2 are written by hand under Earlier releases.

## Editing

The header and footer are repeated in each page, so a nav change means editing every file. Screenshots in `assets/img/` come from `branding/`; see `branding/README.md` to regenerate them. That also writes the smaller `-480` and `-1280` copies the pages use in `srcset`.
