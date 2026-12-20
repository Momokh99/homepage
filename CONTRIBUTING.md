# Contributing

Thanks for taking a look. This project is a browser extension built on
[WXT](https://wxt.dev) with no UI framework and no runtime dependencies. All
source is strict TypeScript; typechecking is part of every build. A few
conventions keep the codebase consistent.

## Getting started

Requires Node.js and npm.

```bash
npm install
npm run dev          # Chrome, with hot module replacement
npm run dev:firefox  # Firefox, with hot module replacement
```

`npm run dev` opens a browser window automatically. There is no flag to suppress
it. If you prefer to load a build manually, run `npm run build` and follow
[Install](README.md#install).

| Command | Description |
| --- | --- |
| `npm run dev` | Chrome with hot module replacement |
| `npm run dev:firefox` | Firefox with hot module replacement |
| `npm run build` | Typecheck, then build both targets |
| `npm run check` | Typecheck only (`tsc --noEmit`) |
| `npm run smoke` | Browser smoke test against both built targets |
| `npm run zip:firefox` | Build an AMO submission zip |

WXT generates the manifest from `wxt.config.ts`. **Firefox requires `--mv3`** —
WXT targets MV2 for Firefox by default, so the `--mv3` flags in `package.json`
are not optional.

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

Source files are TypeScript (`.ts`), compiled by WXT/Vite. Do not add authored
`.js` files under `entrypoints/`, `core/`, or `widgets/`. `tsconfig.json` enables
`strict`, `noImplicitAny`, `noUnusedLocals`, `noUnusedParameters`, and
`noUncheckedIndexedAccess`; `npm run check` must pass with zero errors. Use
extensionless import specifiers (for example `./storage`, `../core/types`) —
explicit `.ts` specifiers break the WXT build, and `.js` specifiers are only
appropriate in generated WXT types, not in authored source.

Keep prose JSDoc comments where they explain intent, but do not reintroduce
typed JSDoc (`@type`, `@param {…}`) or `any` — the types live in the TypeScript
signatures.

## Adding a widget

A widget is an object implementing `RegisteredWidget` from `core/types.ts`.
There is no framework and no build-time registration:

```ts
import type { RegisteredWidget, WidgetConfig } from '../core/types'

type NotesConfig = { text: string }

const NOTES_DEFAULTS: NotesConfig = { text: '' }

function readNotesConfig(raw: WidgetConfig): NotesConfig {
  return { text: typeof raw.text === 'string' ? raw.text : NOTES_DEFAULTS.text }
}

export const notesWidget: RegisteredWidget = {
  id: 'notes',
  name: 'Notes',
  defaults: NOTES_DEFAULTS,
  settingsSchema: [
    { key: 'text', label: 'Text', type: 'text' },
  ],
  render(box, config) {
    box.textContent = readNotesConfig(config).text
  },
}
```

Then register it in `core/registry.ts`:

```ts
import { notesWidget } from '../widgets/notes'

export const registry = {
  // ...
  [notesWidget.id]: notesWidget,
}
```

`settingsSchema` drives the settings UI automatically. Supported field types:

| Type | Notes |
| --- | --- |
| `text` | Single-line text input |
| `textarea` | Multi-line text input |
| `number` | Numeric input |
| `range` | Slider — requires `min`, `max`, `step` |
| `select` | Dropdown — requires `options` |
| `toggle` | Checkbox |
| `color` | Colour picker |
| `list` | Repeatable group — requires `itemSchema` |

A few things to keep in mind:

- `defaults` is the source of truth. `render` merges it with the saved config, so
  adding a key to `defaults` is backwards compatible with existing settings.
- Stored config and settings are untrusted (they may come from older versions or
  an Import). Coerce each key with a fallback in a module-local reader, as above,
  rather than casting. The shared boundary types (`WidgetConfig`, `Settings`)
  are intentionally loose; `core/storage.ts` validates the whole settings
  object with hand-written guards (`parseSettings`, `loadSettings`,
  `saveSettings`) that tolerate bad values by falling back to defaults.
- `render` runs on every page load and after every settings change. Do not leak
  timers or listeners — the clock widget stores its `setInterval` handle in a
  module-level `WeakMap` keyed by element for exactly this reason.
- Avoid `innerHTML` with user-controlled values; use `textContent`.

## Conventions

- Two-space indent, single quotes, no semicolons — match the file you are
  editing.
- Keep widgets self-contained. Cross-widget logic belongs in `core/`.
- Settings are stored in `chrome.storage.local` via `core/storage.ts`. Do not
  add network calls, runtime dependencies, or new permissions without
  discussing it first.

## Testing

`npm run check` is a typecheck and `npm run smoke` is a browser smoke test;
neither replaces manual verification.

1. Run `npm run check` — it must pass clean.
2. Run `npm run build` — both targets must build without errors.
3. Run `npx playwright install chromium` once, then `npm run smoke` against the
   fresh build. It loads both built targets into headless Chromium and checks
   first-run seeding, the setup wizard, settings open/save persistence, and the
   captured fixtures in `fixtures/`. (The Firefox manifest is temporarily
   rewritten to a service worker so Chromium can load it.)
4. Load the extension (see [Install](README.md#install)) and work through the
   checklist in [README → Testing](README.md#testing).

The Firefox build emits a `data_collection_permissions` warning. That is
expected for a new extension and is not a failure.

## Pull requests

- Keep commits focused — one logical change per commit.
- Use an imperative, short subject line in the repo's existing style, e.g.
  `Remove Gemini search destination`.
- Describe what you verified (typecheck, both builds, smoke, manual checklist)
  in the PR body. There is no CI test suite to point at.
- Update the README and this file when you change user-facing behaviour,
  defaults, or commands.

## Reporting bugs

Open an issue with your browser and version, what you did, what you expected,
and what happened instead. If it is specific to one browser, say which — the
Chrome and Firefox code paths differ in a few places (storage, toolbar action).
