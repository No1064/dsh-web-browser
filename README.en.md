<div align="center">
  <h1>
    <img src="assets/icon-180.png" alt="dsh-web-browser" width="48" align="absmiddle" /> dsh-web-browser
  </h1>
  <p>
    <b>A full-page browser panel for DeepSeek Harness Desktop: tabs, address bar, context menu, start-page shortcuts and browsing history</b>
  </p>
  <p>
    <b>DeepSeek Harness Desktop 的整页浏览器面板：多标签、地址栏、右键菜单、起始页快捷方式与浏览历史</b>
  </p>
  <p>
    <a href="https://github.com/No1064/dsh-web-browser/stargazers"><img src="https://img.shields.io/github/stars/No1064/dsh-web-browser?style=social" alt="GitHub Stars" /></a>
    <a href="https://github.com/No1064/dsh-web-browser/forks"><img src="https://img.shields.io/github/forks/No1064/dsh-web-browser?style=social" alt="GitHub Forks" /></a>
    <a href="https://www.npmjs.com/package/dsh-web-browser"><img src="https://img.shields.io/npm/v/dsh-web-browser" alt="npm version" /></a>
    <a href="https://www.npmjs.com/package/dsh-web-browser"><img src="https://img.shields.io/npm/dm/dsh-web-browser" alt="npm downloads" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="License" /></a>
    <img src="https://img.shields.io/badge/platform-DSH%20Desktop-6E56CF" alt="Platform" />
  </p>
  <p>
    <a href="README.md">简体中文</a> | <b>English</b>
  </p>
  <p>
    <a href="#overview">Overview</a> &nbsp;|&nbsp;
    <a href="#features">Features</a> &nbsp;|&nbsp;
    <a href="#screenshots">Screenshots</a> &nbsp;|&nbsp;
    <a href="#installation">Installation</a> &nbsp;|&nbsp;
    <a href="#usage">Usage</a> &nbsp;|&nbsp;
    <a href="#compatibility">Compatibility</a> &nbsp;|&nbsp;
    <a href="#known-limitations">Known limitations</a>
  </p>
</div>

![Browser panel](screenshots/01-start.jpg)

## Overview

dsh-web-browser adds a full-page browser panel to DeepSeek Harness Desktop. Selecting **Browser** in the left feature menu opens the panel in the main content area, with tabs, an address bar, a context menu, start-page shortcuts, bookmarks and browsing history.

**Primary use case: using DeepSeek web inside DSH.** The first shortcut on the start page is DeepSeek; selecting it loads chat.deepseek.com in the panel, where conversations, file uploads, deep thinking and smart search all take place. The sign-in state lives in the plugin's own browser profile, survives reopening the panel, and stays independent of workspace and session data.

The plugin registers no AI-facing tools, prompts or session events; it is intended for human use.

> ⭐ If the plugin is useful to you, a Star helps more people find it.

## Features

- **Two engines**: the plugin's own Chromium (Chrome for Testing) is the default - no system browser required - and a local Chrome / Edge / Chromium can be selected instead. Each runs in its own profile without taking over the everyday browser; the built-in WebView is the compatibility fallback.
- **Full-page panel and tabs**: fills the main content area; tabs can be opened, switched and reordered, and tabs and URLs persist across restarts.
- **Direct canvas rendering**: pages paint onto a `<canvas>` in the panel; clicks, wheel, keyboard, IME input, text cursors and context menus go straight to the engine, with an iframe compatibility view available at any time.
- **Address bar and navigation**: URLs open directly, plain text runs a search; back, forward, reload and stop; new-window requests become tabs.
- **Start page and shortcuts**: a DeepSeek mark with a `WebBrowser` badge, a centred search box and shortcut tiles; four bundled wallpapers plus gradient, solid colour, image URL or local image, applied immediately; shortcuts can be added, edited, reordered and pinned, and the toolbar star pins the current page.
- **History and downloads**: a dedicated history page with search, date grouping, deletion and clear-all stored in IndexedDB; downloads collect on their own page with progress and "show in folder".
- **Permissions and files**: TLS certificate details, per-site settings for location, notifications, camera, microphone and clipboard; page file inputs open the system picker.
- **Open with the default browser**: hands the current page to the system default browser.
- **Grouped settings**: Appearance & start page, Bookmarks · shortcuts and Browser engine, with a reset-to-defaults action.
- **Feedback**: opens a form tab inside the panel and copies the environment facts to the clipboard.
- **Theme and persistence**: follows DSH's light / dark theme and Chinese / English UI; tabs, the current page and start-page configuration are stored locally.

## Screenshots

**Start page**

![Start page](screenshots/01-start.jpg)

**Browsing (example: DeepSeek web inside DSH)**

![Browsing](screenshots/02-browse.jpg)

**Browser menu**

![Browser menu](screenshots/03-menu.jpg)

**Settings**

![Settings](screenshots/04-settings.jpg)

## Installation

From npm (recommended; the published package ships prebuilt, so no build step runs at install time):

```bash
dsh plugin --profile desktop add dsh-web-browser
```

Or from GitHub:

```bash
dsh plugin --profile desktop add github:No1064/dsh-web-browser
```

Restart DSH after installing to load the plugin.

## Usage

1. Select **Browser** in the left feature menu to open the full-page panel.
2. Enter a URL or a search term in the address bar and press Enter.
3. Use a new tab when browsing several pages at once; tabs can be switched at any time.
4. Add frequently used sites as start-page shortcuts, or pin the current page with the toolbar star.
5. Use the toolbar history icon to view, search and clear browsing history.
6. Use **Open with the default browser** when a page should continue in the system browser.
7. When a site bounces a signed-out visitor back to its homepage (common on Doubao), the panel strips `from_logout=1` from the address and offers **Reopen clean address**. The built-in engine's site sessions are managed by the DSH host and may require signing in again after a restart; the system engine uses the plugin's own browser directory, so the two sign-in states are independent.
8. For feedback, open **Feedback** from the browser menu; the form opens in a panel tab with the environment facts already copied.

## Requirements

- **DSH Desktop**: the built-in engine uses the desktop webview bridge; the system engine requires a compatible installed Chromium browser.
- **DSH Web**: uses the iframe compatibility mode; sites that refuse embedding can be opened in a separate window.

> The system engine uses direct canvas rendering by default. On graphics setups or remote sessions where the picture misbehaves, switch to **Compatibility view** from the browser menu to return to iframe rendering; the choice is remembered.

## Compatibility

| Item | Requirement |
| --- | --- |
| DSH Desktop | `>=0.2.2-rc.1 <0.4.0` (verified on 0.2.2-rc.5 and 0.3.0-rc.1) |
| Node.js | `^22.19.0` or `>=24.0.0` (ships with DSH; no separate install) |
| System engine | A locally installed Chrome / Edge / Chromium; the default engine is the plugin's own Chrome for Testing, so none is required |

The authoritative range is `engines.dsh` plus `dsh.compatibility.dshReleases` in `package.json`. DSH releases before 0.2.2-rc.1 are neither tested nor supported; 0.3.x is verified on 0.3.0-rc.1 for the Host API and panel loading.

## Known limitations

- With the local-browser engine, links opened elsewhere on the system may be taken over by the plugin's browser (macOS hands open-URL requests to the running instance of the same application). Use the bundled Chromium when full isolation is required.
- After a page script changes `document.title`, the tab title is synchronised by polling and can lag by about 2.5 s.
- Client-side logic of the direct canvas mode is regression-tested manually in an isolated environment; repository automation covers the Host, the engine, browser selection and the feedback entry.

## Development

`client.js` is a build artifact assembled from `src/` and committed to the repository (no build runs at install time):

```bash
node scripts/build.mjs     # src/core.js + src/features/*.js → client.js
node --check client.js     # syntax check
```

Changes are made under `src/`. When installed locally through a symlink, rebuild and then restart DSH - the host caches the client bundle at startup, so reloading the page is not enough. `src/FEATURES.md` documents the feature contract and the available extension points.

### Release

The version lives in `package.json`. Bump it, update `CHANGELOG.md`, commit and push, then push a tag; GitHub Actions publishes through npm Trusted Publishing (OIDC), so neither the repository nor CI stores an npm token:

```bash
git tag v0.3.3 && git push origin v0.3.3
```

`.github/workflows/publish.yml` first checks that the tag matches `package.json`, then runs `npm publish --provenance --access public`. The npm package needs a Trusted Publisher: user `No1064`, repository `dsh-web-browser`, workflow `publish.yml`, with direct `npm publish` allowed.

## Repository layout

```
dsh-web-browser/
├─ README.md                     # Chinese README
├─ README.en.md                  # English README
├─ LICENSE
├─ package.json                  # dsh.bundle.patch + dsh.client
├─ cordis.patch.yml              # bundle patch layer
├─ index.js                      # Host half
├─ client.js                     # build artifact
├─ icon.svg
├─ assets/icon-180.png           # raster icon
├─ assets/backgrounds/           # bundled wallpapers
├─ screenshots/                  # README screenshots
├─ locale/{zh,en}.json
├─ src/
│  ├─ core.js                    # panel core: entry / tabs / address bar / engine / extension points
│  ├─ FEATURES.md                # feature contract
│  └─ features/
│     ├─ 30-context-menu.js      # context menu
│     ├─ 50-home-bookmarks.js    # start page / shortcuts / bookmarks
│     └─ 70-history.js           # browsing history
├─ scripts/build.mjs             # build script
└─ .github/workflows/publish.yml  # Trusted Publishing release
```

## License

[MIT](LICENSE)
