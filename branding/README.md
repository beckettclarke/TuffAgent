# Branding and store images

Everything here is rendered from the real side panel (`src/panel/sidepanel.html` with demo data) and the HTML layouts in [`src/`](src). The pages inside the browser window are real sites (Hacker News, Wikipedia, OpenRouter and this repo on GitHub), captured into [`src/captures/`](src/captures). The chats quote what those pages actually said when they were captured, and the model picker shows OpenRouter's real model list.

## What to upload where

### Chrome Web Store

| Slot | File | Notes |
| --- | --- | --- |
| Store icon | `chrome-web-store/icon-128.png` | `favicon.png` with rounded corners, full bleed |
| Screenshots (up to 5) | `chrome-web-store/dark/screenshot-{1..5}-1280x800.png` | Light versions in `light/`. 640×400 copies are next to each one |
| Small promo tile (required) | `chrome-web-store/dark/promo-small-440x280.png` | |
| Marquee (optional) | `chrome-web-store/dark/promo-marquee-1400x560.png` | |

All store images are 24-bit PNG with no alpha, as the store asks. Pick one theme and use it for every slot; dark stands out more on the store's white page.

### Microsoft Edge Add-ons

Same as the Chrome Web Store, except the extension logo: `edge-add-ons/logo-300.png` (the store icon at Edge's recommended 300×300). Edge accepts up to 10 screenshots.

### Firefox Add-ons (AMO)

AMO takes the icon from the zip. Use the same `screenshot-*-1280x800.png` files; it accepts up to 10.

### Elsewhere

| Use | File |
| --- | --- |
| Link previews (Open Graph) | `social/og-1200x630-{dark,light}.png` |
| GitHub social preview | `social/github-1280x640-{dark,light}.png` (Settings › Social preview) |
| Logo mark | `logo/mark.svg`, `logo/mark-inverse.svg`, PNGs at 512 and 1024 |
| Wordmark | `logo/wordmark-light.png` (ink, for light backgrounds), `logo/wordmark-dark.png` (paper, for dark backgrounds) |
| Favicon | `logo/favicon.svg` (switches to the inverse mark in dark mode), `logo/favicon-32.png`, `logo/apple-touch-icon-180.png` |
| Panel screenshots | `panel/<scene>-{dark,light}.png` (380×562) and `panel/<scene>-tall-{dark,light}.png` (400×760), all at 2x |
| README artwork | `../.github/assets/*-{dark,light}.webp`, from `node branding/src/render.mjs readme` |
| Browser window shots | `scenes/scene-{1..5}-{dark,light}.png`, transparent background, 2x |

The screenshot headings:

1. Give your browser a task. (A run on Wikipedia, with the agent's frame, pill and cursor on the page.)
2. Works where you work. (A finished Google Docs task, with the apps that have their own tools.)
3. Pick a model. 300+ models with your own key.
4. Asks before it pays, sends or deletes. (The approval card.)
5. Make it yours. (Forest, Midnight and Plum with the Fern, Ocean and Curves backgrounds.)

The headings are the website's, in its fonts and colours. Keep model and company names out of them: the Chrome Web Store has rejected the listing for keyword spam before.

The logo is `favicon.png` at the repository root (the extension's `icons/` are made from it). The SVG marks in `logo/` redraw it with the T from `logo/logo.svg`, the same glyph the panel uses.

## Regenerating

You need Playwright and its Chromium:

```bash
npm i --no-save playwright && npx playwright install chromium
```

Then, from the repository root:

```bash
node branding/src/render.mjs
```

That renders the panel shots, then everything composed around them, then copies WebP versions into `site/assets/img/`. Pass `panels`, `compose`, `readme` or `site` to run one stage, optionally followed by a filter (`node branding/src/render.mjs compose screenshot-2`). Set `CHROME=/path/to/chrome` to use an installed Chrome instead of Playwright's.

To use fresh pages, capture them first. This isn't part of the default run, because the live pages change and the chats have to match them:

```bash
node branding/src/render.mjs capture        # every site, plus data.json
node branding/src/render.mjs capture wiki   # one site (hn, wiki, wiki-live, github, openrouter, privacy)
```

Hacker News stories and comment counts, and the model list, are read from `captures/data.json` automatically. The city figures in the Wikipedia comparison are written into `scenes.js`; check them against the infoboxes if you recapture.

| File | What it holds |
| --- | --- |
| `src/scenes.js` | Demo chats and tab info for each panel scene |
| `src/captures/` | Screenshots of the real pages, and `data.json` (Hacker News front page, OpenRouter model list) |
| `src/stub.js` | A stand-in for the `chrome.*` APIs, so the panel runs from a plain web server |
| `src/compose.html` | Layouts for store screenshots, tiles, social cards and icons |
| `src/render.mjs` | Captures the real pages, serves the repository, drives Chromium and writes the files |

Change a caption or scene in `compose.html` or `scenes.js` and re-run.
