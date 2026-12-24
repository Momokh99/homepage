# Homepage

A customizable new tab page browser extension. Replaces the browser's new tab
with a configurable surface of widgets, written in strict TypeScript with no UI
framework.

Built with [WXT](https://wxt.dev) and distributed as MV3 for both Chrome and
Firefox. Around 95 kB built (≈24 kB compressed), no runtime dependencies.

## Features

- **Three widgets** — multi-engine search, clock with 10 style presets
  (Classic, Minimal, Bold, Neon, Seven-segment, Flip, Terminal, Braun, Ring,
  Neon analog), bookmarks (a dozen suggested shortcuts, pickable in the setup
  wizard)
- **Widget management** — add, remove, and group widgets; drag and resize
  widgets directly on the page with snapping guides and a grid, numeric
  X/Y/size fields, 3×3 alignment presets, keyboard nudging, multi-select
  align/distribute, undo/redo, tidy/reset, and group drag/align/ungroup tools;
  the same editor and widget style panel (presets, colours, custom CSS,
  typography and gap) are the final step of the first-run setup flow (Finish
  saves styles and layout, Skip reverts both); positions stay clamped inside
  the viewport on any window size
- **Widget styling** — global typography presets and font scale in Appearance,
  per-widget overrides, size, margin, custom CSS, an adjustable widget gap, and
  built-in Search/Bookmarks presets (4 search styles incl. inline engines, 5
  bookmark styles); text colour swatches are sampled from the current
  background image, video frame, or colour
- **Appearance** — solid colour, uploaded image, or local video background
  (mp4/webm, muted loop, max 100 MB; pauses when the tab is hidden or Reduce
  Motion is on), with blur, dim, and animated backgrounds (stars, waves,
  shooting stars)
- **Setup wizard** — first-run walkthrough: choose which widgets you want,
  configure only those widgets (styles, colours, custom CSS, search engines and
  bookmarks), pick a background and global theme, then arrange everything on
  the live homepage in a full-screen editor and finish there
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
| `npm run smoke` | Browser smoke test against both built targets |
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
  background.ts        toolbar action → opens settings
  newtab/              the new tab page (index.html, main.ts, style.css)
core/                  storage, theme, layout, settings, widget manager
widgets/               one module per widget
scripts/               browser smoke test (dev-only Playwright)
fixtures/              real captured settings used by the smoke test
public/icons/          extension icons
```

## Adding a widget

See [CONTRIBUTING.md](CONTRIBUTING.md#adding-a-widget) for the full guide.
The short version — widgets are objects implementing `RegisteredWidget` from
`core/types.ts`, no framework, no registration step beyond `core/registry.ts`:

```ts
import type { RegisteredWidget } from '../core/types'

export const notesWidget: RegisteredWidget = {
  id: 'notes',
  name: 'Notes',
  defaults: { text: '' },
  settingsSchema: [
    { key: 'text', label: 'Text', type: 'text' },
  ],
  render(box, config) {
    // Stored config is untrusted; coerce each key with a fallback.
    box.textContent = typeof config.text === 'string' ? config.text : ''
  },
}
```

`settingsSchema` drives the settings UI automatically — a `text`, `textarea`,
`number`, `range`, `select`, `toggle`, `color`, or `list` field. Register it in
`core/registry.ts`.

## Testing

`npm run smoke` loads both built targets (Chrome and Firefox MV3) into a
headless Chromium via Playwright and verifies first-run seeding, the setup
wizard, settings open/save persistence, and loading the captured settings
fixtures. It needs a one-time `npx playwright install chromium` and a fresh
`npm run build`. The remaining verification is manual — load the extension
using the Install steps above, then work through the checklist.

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
| 10 | Wizard **Customize widgets → Bookmarks** suggestions toggle tiles on/off | Defaults pre-checked; choices persist after Finish |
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