# Homepage

A customizable new tab page browser extension. Replaces the browser's new tab
with a configurable surface of widgets, written in plain ES modules with no UI
framework.

Built with [WXT](https://wxt.dev) and distributed as MV3 for both Chrome and
Firefox. Around 48 kB built, no runtime dependencies.

## Features

- **Three widgets** — multi-engine search, clock with 10 style presets
  (Classic, Minimal, Bold, Neon, Seven-segment, Flip, Terminal, Braun, Ring,
  Neon analog), bookmarks (a dozen suggested shortcuts, pickable in the setup
  wizard)
- **Widget management** — add, remove, and group widgets; position each with
  X/Y percentage sliders
- **Widget styling** — global typography presets and font scale in Appearance,
  per-widget overrides, size, margin, custom CSS, an adjustable widget gap, and
  built-in Search/Bookmarks presets (4 search styles incl. inline engines, 5
  bookmark styles)
- **Appearance** — solid colour, uploaded image, or local video background
  (mp4/webm, muted loop, max 100 MB; pauses when the tab is hidden or Reduce
  Motion is on), with blur, dim, and animated backgrounds (stars, waves,
  shooting stars)
- **Setup wizard** — first-run walkthrough for background, clock and widget
  styles, bookmarks, and engines
- **Live preview** — every settings change previews on the page and reverts on cancel
- **Import / export** — settings as JSON
- **Firefox and Chrome** — single build system, both targets

## Quick start

```bash
npm install
npm run build
```

Then load the unpacked build — see [Install](#install) below. For development
with hot module replacement, use `npm run dev`.

## Install

### Chromium (Helium, Chrome, Edge) — unpacked

There is no Chrome Web Store listing, so installs are unpacked.

1. Download `homepage-<version>-chrome.zip` from
   [GitHub Releases][releases] and extract it to a folder you will not move or
   delete
2. Open `chrome://extensions` (works in Helium, Chrome, and Edge)
3. Enable **Developer mode**
4. **Load unpacked** → select the extracted folder

Unpacked extensions do not update automatically. To upgrade, download the new
release, replace the folder's contents, and click the reload button on the
extension card.

### Firefox

1. `npm run build`
2. Open `about:debugging#/runtime/this-firefox`
3. **Load Temporary Add-on** → select `.output/firefox-mv3/manifest.json`

Temporary add-ons are removed when Firefox closes. A signed, permanently
installable build is published as an unlisted add-on on AMO; see
[Publishing](#publishing).

### From source

1. `npm install`
2. `npm run build`
3. Load `.output/chrome-mv3` (Chromium) or
   `.output/firefox-mv3/manifest.json` (Firefox) as above

Note the version suffix on the output directories (`chrome-mv3`, not `chrome`).

[releases]: https://github.com/Momokh99/homepage/releases

## Browser support

| Browser | Version | Manifest |
| --- | --- | --- |
| Helium | 0.20+ (Chromium 117+) | `.output/chrome-mv3` |
| Chrome / Edge | 109+ (MV3) | `.output/chrome-mv3` |
| Firefox | 109+ | `.output/firefox-mv3` |

Requires a browser with MV3 support. Permissions requested are `storage` and
`activeTab` — the latter only for the toolbar action that focuses or opens a
tab.

Chrome, Helium, and Firefox keep **separate** extension storage, so settings do
not transfer between them. Use **Export / Import** in settings to move them.

## Development

| Command | Description |
| --- | --- |
| `npm run dev` | Chrome with hot module replacement |
| `npm run dev:firefox` | Firefox with hot module replacement |
| `npm run build` | Typecheck, then build both targets |
| `npm run check` | Typecheck only (`tsc --noEmit`) |
| `npm run zip` | Zip both targets for distribution |
| `npm run zip:chrome` | Zip the Chrome build |
| `npm run zip:firefox` | Zip the Firefox build |

WXT generates the manifest from `wxt.config.ts`. **Firefox requires `--mv3`** —
WXT targets MV2 for Firefox by default, so the Firefox flags in `package.json`
are not optional.

`npm run dev` opens a browser window automatically; there is no flag to
suppress it.

## Project structure

```
entrypoints/
  background.js        toolbar action → opens settings
  newtab/              the new tab page (index.html, main.js, style.css)
core/                  storage, theme, layout, settings, widget manager
widgets/               one module per widget
public/icons/          extension icons
```

## Adding a widget

See [CONTRIBUTING.md](CONTRIBUTING.md#adding-a-widget) for the full guide.
The short version — widgets are plain objects, no framework, no registration
step beyond `core/registry.js`:

```js
export const notesWidget = {
  id: 'notes',
  name: 'Notes',
  defaults: { text: '' },
  settingsSchema: [
    { key: 'text', label: 'Text', type: 'text' },
  ],
  render(box, config) {
    const conf = { ...this.defaults, ...config }
    box.textContent = conf.text
  },
}
```

`settingsSchema` drives the settings UI automatically — a `text`, `textarea`,
`number`, `range`, `select`, `toggle`, `color`, or `list` field. Register it in
`core/registry.js`.

## Testing

There is **no automated test suite**. `npm run check` is a typecheck only, not a
test runner. All verification is manual — load the extension using the Install
steps above, then work through the checklist.

| # | Check | Notes |
| --- | --- | --- |
| 1 | First new tab shows clock, search and bookmarks | Seeded on first run, with default bookmark shortcuts |
| 2 | Toolbar icon **on a new tab** updates that tab | No second tab opens |
| 3 | Toolbar icon **on any other page** opens a new tab | |
| 4 | Colour, blur and dim preview live | Reverts on cancel |
| 5 | Background type → Image → upload | Preview shows, survives reload |
| 6 | X/Y sliders move widgets live | ✕ reverts the move |
| 7 | Save persists across reload | |
| 8 | Deleting **all** widgets does not restore defaults | Regression guard |
| 9 | Search chips switch engine, Tab cycles, Enter searches | Disabled engines hidden |
| 10 | Wizard bookmark suggestions toggle tiles on/off | Defaults pre-checked; choices persist after Finish |
| 11 | Delete all bookmarks, then add entries | Columns and orientation apply; empty state after deleting all |
| 12 | Group created and assigned a widget | Group X/Y applies |
| 13 | Export and Import round-trip | Reloads with imported settings |
| 14 | Firefox: toolbar action works | Runs via `background.scripts` |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for dev setup, widget conventions, and
the manual test checklist.

## Publishing

Distribution is free — there is no Chrome Web Store listing. Run `npm run zip`
to produce archives for both targets; each zip is written to `.output/` as
`homepage-<version>-<browser>.zip` (plus a Firefox sources zip for review).

- **Chromium (Helium, Chrome, Edge)** — attach
  `.output/homepage-1.0.0-chrome.zip` to a [GitHub Release][releases]. Users
  extract it and load the folder unpacked, so the release notes must say that
  and note the lack of automatic updates.
- **Firefox** — submit `.output/homepage-1.0.0-firefox.zip` and the sources zip
  to AMO as an **unlisted** add-on ("On your own"). AMO signs it for free and
  returns an `.xpi`; the manifest already declares
  `data_collection_permissions: none`, which AMO requires for new add-ons.

The zip scripts rebuild the extension, so `npm run build` does not need to run
first. Neither script typechecks — run `npm run check` before packaging.

Bump `version` in `package.json` for every release, since both the zip names and
the AMO submission are keyed on it.

## License

MIT — see [LICENSE](LICENSE).