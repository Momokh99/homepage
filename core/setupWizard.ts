import { applyBackground, syncBackgroundPlayback } from './theme'
import { renderSchemaForm } from './schemaForm'
import { saveSettings } from './storage'
import { getWidget } from './registry'
import { isRecord } from './config'
import { BOOKMARK_STYLES, BOOKMARK_SUGGESTIONS, BOOKMARK_DEFAULT_BOOKMARKS, renderBookmarksPreview } from '../widgets/bookmarks'
import type { Bookmark } from '../widgets/bookmarks'
import { SEARCH_STYLES, SEARCH_DEFAULT_DESTINATIONS, renderSearchPreview } from '../widgets/search'
import type { SearchDestination } from '../widgets/search'
import { CLOCK_STYLES, renderClockPreview } from '../widgets/clock'
import { applyWidgetStyle } from './widgetStyle'
import { setWidgetGap } from './layout'
import { renderStylePresets } from './stylePresets'
import { renderBackgroundControls } from './backgroundControls'
import { createPreviewResources } from './previewUrls'
import type { BackgroundConfig, Settings, WidgetStyle } from './types'

type WidgetSectionType = 'clock' | 'search' | 'bookmarks'
type WidgetStyleKey = 'clockStyle' | 'searchStyle' | 'bookmarksStyle'

type WidgetStyleSection = {
  type: WidgetSectionType
  title: string
  key: WidgetStyleKey
  presets: readonly { id: string; label: string }[]
  innerClass?: string
  renderPreview: (box: HTMLElement, preset: string) => void
}

/**
 * Widget type -> style field/preset descriptors used by the wizard's Style
 * step and finish persistence.
 */
const WIDGET_STYLE_SECTIONS: readonly WidgetStyleSection[] = [
  {
    type: 'clock',
    title: 'Clock style',
    key: 'clockStyle',
    presets: CLOCK_STYLES,
    innerClass: 'clock-preview-clock',
    renderPreview: renderClockPreview
  },
  {
    type: 'search',
    title: 'Search style',
    key: 'searchStyle',
    presets: SEARCH_STYLES,
    renderPreview: renderSearchPreview
  },
  {
    type: 'bookmarks',
    title: 'Bookmarks style',
    key: 'bookmarksStyle',
    presets: BOOKMARK_STYLES,
    renderPreview: renderBookmarksPreview
  }
]

/**
 * Normalizes a URL for comparing a typed bookmark against a suggestion.
 */
function comparableUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return ''
  const trimmed = raw.trim()
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : 'https://' + trimmed
  try {
    const url = new URL(withScheme)
    url.hash = ''
    return url.href.replace(/\/$/, '')
  } catch {
    return ''
  }
}

function parseBookmarkList(raw: unknown): Bookmark[] {
  if (!Array.isArray(raw)) return []
  const bookmarks: Bookmark[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    bookmarks.push({
      name: typeof item.name === 'string' ? item.name : '',
      url: typeof item.url === 'string' ? item.url : ''
    })
  }
  return bookmarks
}

function parseDestinations(raw: unknown): SearchDestination[] {
  if (!Array.isArray(raw)) return []
  const destinations: SearchDestination[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    destinations.push({
      name: typeof item.name === 'string' ? item.name : '',
      url: typeof item.url === 'string' ? item.url : '',
      enabled: item.enabled === true
    })
  }
  return destinations
}

export function mountSetupWizard(settings: Settings): void {
  let draftWidgetStyle: WidgetStyle = { ...(settings.widgetStyle || {}) }
  const draftStyles: Record<WidgetSectionType, string> = {
    clock: 'classic',
    search: 'classic',
    bookmarks: 'classic'
  }
  for (const section of WIDGET_STYLE_SECTIONS) {
    const inst = (settings.widgets || []).find(w => w.type === section.type)
    const value = inst?.config?.[section.key]
    draftStyles[section.type] = typeof value === 'string' ? value : 'classic'
  }
  let draftGap = typeof settings.widgetGap === 'number' ? settings.widgetGap : 32

  const previews = createPreviewResources()

  /**
   * Applies global widget style and re-renders preset-styled widgets using
   * either the wizard drafts or the saved settings.
   */
  function applyWidgetStyles(useDrafts: boolean): void {
    for (const inst of settings.widgets || []) {
      const box = document.querySelector(
        '.widget[data-instance-id="' + CSS.escape(inst.instanceId) + '"]'
      )
      if (!(box instanceof HTMLElement)) continue
      applyWidgetStyle(
        box,
        useDrafts ? draftWidgetStyle : settings.widgetStyle,
        inst.config?.style
      )
      const section = WIDGET_STYLE_SECTIONS.find(s => s.type === inst.type)
      const def = getWidget(inst.type)
      if (!section || !def) continue
      const rawValue = inst.config?.[section.key]
      const value = useDrafts
        ? draftStyles[section.type]
        : typeof rawValue === 'string' ? rawValue : 'classic'
      box.replaceChildren()
      def.render(box, { ...(inst.config || {}), [section.key]: value })
    }
  }

  const draftBackground: BackgroundConfig = {
    type: 'color',
    value: 'hsl(220 15% 15%)',
    blur: 0,
    dim: 0,
    ...(settings.background || {})
  }

  const bookmarkInst = (settings.widgets || []).find(w => w.type === 'bookmarks')
  const searchInst = (settings.widgets || []).find(w => w.type === 'search')

  const draftBookmarks: Bookmark[] = (() => {
    const raw = bookmarkInst?.config?.bookmarks
    if (Array.isArray(raw)) return parseBookmarkList(raw)
    return BOOKMARK_DEFAULT_BOOKMARKS.map(b => ({ ...b }))
  })()

  const draftEngines: SearchDestination[] = (() => {
    const raw = searchInst?.config?.destinations
    if (Array.isArray(raw)) {
      return parseDestinations(raw).map(d => ({ ...d, enabled: !!d.enabled }))
    }
    return SEARCH_DEFAULT_DESTINATIONS.map(d => ({ ...d }))
  })()

  const overlay = document.createElement('div')
  overlay.className = 'setup-overlay'

  const modal = document.createElement('div')
  modal.className = 'setup-modal'

  const title = document.createElement('h2')
  title.className = 'setup-title'

  const body = document.createElement('div')
  body.className = 'setup-body'

  const dots = document.createElement('div')
  dots.className = 'setup-dots'

  const footer = document.createElement('div')
  footer.className = 'setup-footer'

  const backBtn = document.createElement('button')
  backBtn.className = 'setup-btn'
  backBtn.textContent = 'Back'

  const skipBtn = document.createElement('button')
  skipBtn.className = 'setup-btn setup-btn-ghost'
  skipBtn.textContent = 'Skip'

  const nextBtn = document.createElement('button')
  nextBtn.className = 'setup-btn setup-btn-primary'
  nextBtn.textContent = 'Next'

  footer.append(skipBtn, backBtn, nextBtn)
  modal.append(title, body, dots, footer)
  overlay.append(modal)
  document.body.append(overlay)
  syncBackgroundPlayback()

  const steps: { title: string; render: (body: HTMLElement) => void }[] = [
    {
      title: 'Welcome',
      render(b) {
        const p = document.createElement('p')
        p.textContent = 'This is your new homepage. Set a background, pick a style, add a few bookmarks, and choose your search engines — you can change everything later in the settings panel.'
        b.append(p)
      }
    },
    {
      title: 'Background',
      render(b) {
        renderBackgroundControls(b, draftBackground, {
          previews,
          apply: () => applyBackground(draftBackground),
          rerender: renderStep
        })
      }
    },
    {
      title: 'Style',
      render(b) {
        const p = document.createElement('p')
        p.textContent = 'Choose designs for your clock, search, and bookmarks, plus a typography style. You can fine-tune everything later in Settings → Appearance and Widgets.'
        b.append(p)

        const renderPresetTiles = (section: WidgetStyleSection): void => {
          const titleEl = document.createElement('div')
          titleEl.className = 'setup-subhead'
          titleEl.textContent = section.title
          b.append(titleEl)

          const presetGrid = document.createElement('div')
          presetGrid.className = 'setup-clock-grid setup-preset-grid'
          for (const preset of section.presets) {
            const tile = document.createElement('button')
            tile.type = 'button'
            tile.className =
              'setup-clock-tile setup-preset-tile' +
              (preset.id === draftStyles[section.type] ? ' active' : '')

            const preview = document.createElement('div')
            preview.className = 'clock-preview setup-preview'
            const sample = document.createElement('div')
            sample.className = section.innerClass || 'setup-preview-inner'
            section.renderPreview(sample, preset.id)
            preview.append(sample)

            const label = document.createElement('span')
            label.className = 'setup-clock-tile-label'
            label.textContent = preset.label

            tile.append(preview, label)
            tile.addEventListener('click', () => {
              draftStyles[section.type] = preset.id
              applyWidgetStyles(true)
              renderStep()
            })
            presetGrid.append(tile)
          }
          b.append(presetGrid)
        }

        const clockSection = WIDGET_STYLE_SECTIONS[0]
        if (clockSection) renderPresetTiles(clockSection)

        const gapTitle = document.createElement('div')
        gapTitle.className = 'setup-subhead'
        gapTitle.textContent = 'Layout'
        b.append(gapTitle)

        const gapForm = renderSchemaForm(
          [{ key: 'widgetGap', label: 'Widget gap (px)', type: 'range', min: 0, max: 160, step: 4 }],
          { widgetGap: draftGap },
          (_key, val) => {
            draftGap = Number(val)
            setWidgetGap(draftGap)
          }
        )
        b.append(gapForm)

        for (const section of WIDGET_STYLE_SECTIONS.slice(1)) {
          renderPresetTiles(section)
        }

        const styleTitle2 = document.createElement('div')
        styleTitle2.className = 'setup-subhead'
        styleTitle2.textContent = 'Widget style'
        b.append(styleTitle2)

        b.append(renderStylePresets(draftWidgetStyle, (style) => {
          draftWidgetStyle = { ...style }
          applyWidgetStyles(true)
          renderStep()
        }))
      }
    },
    {
      title: 'Bookmarks',
      render(b) {
        const p = document.createElement('p')
        p.textContent = 'Pick a few starting links, or add your own. You can change these any time in Settings → Widgets.'
        b.append(p)

        const suggestionsTitle = document.createElement('div')
        suggestionsTitle.className = 'setup-subhead'
        suggestionsTitle.textContent = 'Suggestions'
        b.append(suggestionsTitle)

        const checks: { url: string; cb: HTMLInputElement }[] = []

        const has = (url: unknown): boolean => {
          const key = comparableUrl(url)
          return !!key && draftBookmarks.some(bm => comparableUrl(bm.url) === key)
        }
        const add = (s: { name: string; url: string }): void => {
          if (!has(s.url)) draftBookmarks.push({ name: s.name, url: s.url })
        }
        const remove = (url: unknown): void => {
          const key = comparableUrl(url)
          const idx = draftBookmarks.findIndex(bm => comparableUrl(bm.url) === key)
          if (idx !== -1) draftBookmarks.splice(idx, 1)
        }

        const listMount = document.createElement('div')

        const syncChecks = (): void => {
          for (const { url, cb } of checks) cb.checked = has(url)
        }

        const renderList = (): void => {
          listMount.innerHTML = ''
          listMount.append(renderSchemaForm([
            {
              key: 'bookmarks', label: 'Your links', type: 'list',
              itemSchema: [
                { key: 'name', label: 'Name', type: 'text' },
                { key: 'url', label: 'URL', type: 'text' }
              ]
            }
          ], { bookmarks: draftBookmarks }, (_key, val) => {
            draftBookmarks.length = 0
            draftBookmarks.push(...parseBookmarkList(val))
            syncChecks()
          }))
        }

        const grid = document.createElement('div')
        grid.className = 'setup-suggestions'
        for (const s of BOOKMARK_SUGGESTIONS) {
          const label = document.createElement('label')
          label.className = 'setup-suggestion'
          const cb = document.createElement('input')
          cb.type = 'checkbox'
          cb.checked = has(s.url)
          const name = document.createElement('span')
          name.textContent = s.name
          label.append(cb, name)
          cb.addEventListener('change', () => {
            if (cb.checked) add(s)
            else remove(s.url)
            renderList()
          })
          grid.append(label)
          checks.push({ url: s.url, cb })
        }
        b.append(grid)

        const listTitle = document.createElement('div')
        listTitle.className = 'setup-subhead'
        listTitle.textContent = 'Your bookmarks'
        b.append(listTitle, listMount)

        renderList()
      }
    },
    {
      title: 'Search engines',
      render(b) {
        const p = document.createElement('p')
        p.textContent = 'Choose which engines appear as chips in the search widget.'
        b.append(p)
        const list = document.createElement('div')
        list.className = 'setup-engines'
        for (const eng of draftEngines) {
          const row = document.createElement('label')
          row.className = 'setup-engine-row'
          const checkbox = document.createElement('input')
          checkbox.type = 'checkbox'
          checkbox.checked = !!eng.enabled
          checkbox.addEventListener('change', () => { eng.enabled = checkbox.checked })
          const name = document.createElement('span')
          name.textContent = eng.name ?? ''
          row.append(checkbox, name)
          list.append(row)
        }
        b.append(list)
      }
    }
  ]

  let current = 0

  function renderStep(): void {
    const step = steps[current]
    if (!step) return
    previews.begin()
    title.textContent = step.title
    body.innerHTML = ''
    step.render(body)
    backBtn.style.display = current === 0 ? 'none' : ''
    nextBtn.textContent = current === steps.length - 1 ? 'Finish' : 'Next'
    dots.innerHTML = ''
    for (let i = 0; i < steps.length; i++) {
      const dot = document.createElement('span')
      dot.className = 'setup-dot' + (i === current ? ' active' : '')
      dots.append(dot)
    }
  }

  async function finish(): Promise<void> {
    settings.background = draftBackground
    settings.widgetStyle = { ...draftWidgetStyle }
    settings.widgetGap = draftGap
    for (const section of WIDGET_STYLE_SECTIONS) {
      const inst = (settings.widgets || []).find(w => w.type === section.type)
      if (!inst) continue
      inst.config ??= {}
      inst.config[section.key] = draftStyles[section.type]
      if (section.type === 'search') inst.config.destinations = draftEngines
      if (section.type === 'bookmarks') inst.config.bookmarks = draftBookmarks
    }
    settings.setupComplete = true
    await saveSettings(settings)
    previews.dispose()
    location.reload()
  }

  async function skip(): Promise<void> {
    settings.setupComplete = true
    previews.dispose()
    // Background may have been modified in the draft; restore the saved one.
    settings.background = settings.background || draftBackground
    applyWidgetStyles(false)
    setWidgetGap(settings.widgetGap ?? 32)
    await saveSettings(settings)
    await applyBackground(settings.background)
    overlay.remove()
  }

  backBtn.addEventListener('click', () => {
    if (current > 0) {
      current--
      renderStep()
    }
  })
  nextBtn.addEventListener('click', async () => {
    if (current === steps.length - 1) await finish()
    else {
      current++
      renderStep()
    }
  })
  skipBtn.addEventListener('click', () => {
    void skip()
  })

  renderStep()
}
