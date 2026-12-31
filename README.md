<div align="center">
  <a href="https://agent.beckettclarke.ca">
    <picture>
      <source media="(prefers-color-scheme: light)" srcset=".github/assets/hero-light.webp">
      <img alt="TuffAgent. Give your browser a task." src=".github/assets/hero-dark.webp" width="100%">
    </picture>
  </a>
  <br><br>
  <a href="https://chromewebstore.google.com/detail/tuffagent/nknnbegpmeogngiojobpmempjmjdbien">
    <picture>
      <source media="(prefers-color-scheme: light)" srcset=".github/assets/add-chrome-light.webp">
      <img alt="Add to Chrome" src=".github/assets/add-chrome-dark.webp" height="46">
    </picture>
  </a>
  &nbsp;
  <a href="https://microsoftedge.microsoft.com/addons/detail/tuffagent/bbaikanhlpcldajckepebimnncohdlad">
    <picture>
      <source media="(prefers-color-scheme: light)" srcset=".github/assets/add-edge-light.webp">
      <img alt="Add to Edge" src=".github/assets/add-edge-dark.webp" height="46">
    </picture>
  </a>
  &nbsp;
  <a href="https://addons.mozilla.org/en-US/firefox/addon/tuffagent/">
    <picture>
      <source media="(prefers-color-scheme: light)" srcset=".github/assets/add-firefox-light.webp">
      <img alt="Add to Firefox" src=".github/assets/add-firefox-dark.webp" height="46">
    </picture>
  </a>

A browser agent in your side panel. It reads pages, clicks and types across your tabs.

[Website](https://agent.beckettclarke.ca) · [Install](#install) · [Docs](#docs) · [Changelog](CHANGELOG.md) · [Privacy](#privacy)

<br>

  <a href="docs/settings.md">
    <picture>
      <source media="(prefers-color-scheme: light)" srcset=".github/assets/models-light.webp">
      <img alt="Use Claude, GPT, Gemini or 300+ more." src=".github/assets/models-dark.webp" width="100%">
    </picture>
  </a>

Choose a TuffAgent plan, connect a provider directly, or use one OpenRouter key.

<br>

  <a href="docs/site-packs.md">
    <picture>
      <source media="(prefers-color-scheme: light)" srcset=".github/assets/apps-light.webp">
      <img alt="Works where you work: Google Docs, Sheets, Slides, Gmail, GitHub, Canva and Notion." src=".github/assets/apps-dark.webp" width="100%">
    </picture>
  </a>

Each of these apps has its own tools, and TuffAgent checks its edits.

<br>

<p>
  <a href="docs/features.md">
    <picture>
      <source media="(prefers-color-scheme: light)" srcset=".github/assets/expert-light.webp">
      <img alt="Bring in a second opinion." src=".github/assets/expert-dark.webp" width="49%">
    </picture>
  </a>
  <a href="docs/settings.md">
    <picture>
      <source media="(prefers-color-scheme: light)" srcset=".github/assets/themes-light.webp">
      <img alt="Make it yours." src=".github/assets/themes-dark.webp" width="49%">
    </picture>
  </a>
</p>

Your main model can ask a stronger one about a tricky step. Themes and wallpapers are in Settings.

</div>

## Install

Add TuffAgent from the [Chrome Web Store](https://chromewebstore.google.com/detail/tuffagent/nknnbegpmeogngiojobpmempjmjdbien), [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/tuffagent/bbaikanhlpcldajckepebimnncohdlad) or [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/tuffagent/). It needs Chrome or Edge 121, or Firefox 128, or later.

Open it from the toolbar or with <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>Y</kbd> (<kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Y</kbd> on Windows and Linux). Choose a plan or add your own API key, then type a task. <kbd>Esc</kbd> stops it.

In Firefox, the Google Docs, Sheets, Slides and Canva tools can read but not edit. [More about Firefox](docs/features.md#firefox)

<details>
<summary><b>Run from source</b></summary>
<br>

There's no build step.

```bash
git clone https://github.com/beckettclarke/TuffAgent.git
```

**Chrome or Edge**

1. Open `chrome://extensions` (`edge://extensions` in Edge) and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `TuffAgent` folder.

**Firefox**

1. Open `about:debugging#/runtime/this-firefox` and click **Load Temporary Add-on…**.
2. Choose `manifest.json` in the `TuffAgent` folder. If Firefox asks, allow access to all websites; without it the agent can't read or click pages.

A temporary add-on is removed when Firefox quits. To keep it, run `npx web-ext build` and install the zip in Firefox Developer Edition or Nightly with `xpinstall.signatures.required` off.

</details>

> [!WARNING]
> TuffAgent can click, type and run JavaScript on any site you're signed in to. Give it tasks you'd be comfortable doing yourself, and watch the first runs on sites that matter.

## Docs

| | |
| --- | --- |
| [Features](docs/features.md) | Tools, shortcuts, chat history and Firefox differences |
| [Site packs](docs/site-packs.md) | The tools for each app |
| [Settings](docs/settings.md) | Every setting and its default |
| [How it works](docs/how-it-works.md) | How the agent sees pages, aims and recovers |
| [Companion](companion/README.md) | Password managers, Raycast and other agents on your computer |
| [Development](docs/development.md) | Running, testing, packaging and project layout |
| [Contributing](CONTRIBUTING.md) | How to send a change |

## Privacy

- Your API keys are kept in the extension's local storage on this device, and each is sent only to its own provider.
- With a TuffAgent plan, what the agent sends the model passes through TuffAgent's server, which doesn't store it. The server keeps your email, plan and credits used. With your own key, nothing goes to it.
- Page content goes to the model you use, only while the agent is working on a task. With expert consult on, the questions and any screenshots or page text you let it attach also go to the expert's provider. What the agent reads with its tools goes there too: earlier chats it searches (`history_search` with `source: "chats"`) and, when it asks for it, your system clipboard.
- Chats and logs stay in the browser unless you export them.
- With **Sync settings** on (the default), preferences go through your browser account's sync to your other browsers. Keys, MCP servers, model choices and the form-fill profile don't. Site notes, saved prompts and scheduled tasks go only if you turn on **Sync notes and prompts**.
- The full policy is in [`PRIVACY.md`](PRIVACY.md).

## License

[GNU General Public License v3.0](LICENSE). The bundled Lucide icons are under the ISC License.

<div align="center">
<br>
<sub>Built by <a href="https://beckettclarke.ca">Beckett Clarke</a></sub>
</div>
