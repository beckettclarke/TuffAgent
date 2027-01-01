# TuffAgent website

A static site built with plain HTML, CSS and a few small scripts. The homepage and Features titles and the wordmark beside the logo use Satoshi from Fontshare. Locally hosted Schibsted Grotesk is the main text face and the fallback for Satoshi. The sample handwritten note uses Caveat under the SIL Open Font License.

| Page | File |
| --- | --- |
| Home | `index.html` |
| Features | `features.html` |
| Site packs | `site-packs.html` |
| Models and cost | `models.html` |
| Pricing | `pricing.html` |
| Get started | `install.html` |
| FAQ | `faq.html` |
| Changelog | `changelog.html` |
| Privacy policy | `privacy.html` |
| Terms of use | `terms.html` |
| Not found | `404.html` |

## Before publishing

1. **Store links.** Done. The buttons point at the live Chrome Web Store, Edge Add-ons and Firefox Add-ons listings. They carry `data-store="chrome"`, `data-store="edge"` and `data-store="firefox"`, so they're easy to find if a listing URL changes.

2. **Link previews.** The social preview image and canonical links use absolute URLs on `agent.beckettclarke.ca`.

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

The homepage uses `assets/home.css` and `assets/home.js`. Schibsted Grotesk is served locally under the SIL Open Font License. The gallery uses the model picker, Google Docs and chat history renders from `branding/panel/`. They show the real side panel with sample conversations. Select a side panel or use the arrows to bring it forward.

The theme picker pairs Midnight with Ocean, Forest with Fern, Ember with Dunes and Plum with Curves. The files in `assets/img/themes/` use the four Unsplash photos listed in `src/panel/looks.js`. Each preview shows the extension’s empty chat at 365 × 532 CSS pixels, captured at 2× in light and dark modes. The page loads the selected preview and wallpaper locally.

The Features page uses browser scenes from the branding renderer. The compact images in `assets/img/features/` show the actual dark side panel at 400 × 680 CSS pixels, captured at 2× with the matching sample conversations. The before and after documents illustrate a sample editing task.

The expert model picker and app examples are interactive illustrations. They don’t call a model, change extension settings or access a visitor’s apps.

| File | What it does |
| --- | --- |
| `assets/site.css`, `assets/site.js` | Shared typography, navigation, mobile menu, provider icons, FAQ controls and footer |
| `assets/inner.css` | Guides, tables, installation, FAQ, changelog, policies and 404 layout |
| `assets/features.css`, `assets/features.js` | Task examples, sample document, run walkthrough and platform shortcuts |
| `assets/install.js` | Browser tabs for the source installation guide |
| `assets/faq.js` | Search across questions and answers |
| `assets/icons/` | App, provider and browser logos, with credits in `icons-credits.json` |

## Changelog

`changelog.html` reads `CHANGELOG.md` from GitHub when it opens (`assets/changelog.js`), so it stays current without republishing. It also ships a snapshot for readers without script; refresh it before publishing with `node scripts/release/site-changelog.mjs`. Releases before 1.8.2 are written by hand under Earlier releases.

## Editing

The header and footer are repeated in each page, so a nav change means editing every file. Screenshots in `assets/img/` come from `branding/`; see `branding/README.md` to regenerate them. That also writes the smaller `-480` and `-1280` copies the pages use in `srcset`.
