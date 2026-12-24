import { renderSchemaForm } from './schemaForm'
import {
  BOOKMARK_STYLES,
  BOOKMARK_SUGGESTIONS,
  BOOKMARK_DEFAULT_BOOKMARKS,
  renderBookmarksPreview
} from '../widgets/bookmarks'
import type { Bookmark } from '../widgets/bookmarks'
import {
  SEARCH_STYLES,
  SEARCH_DEFAULT_DESTINATIONS,
  renderSearchPreview
} from '../widgets/search'
import type { SearchDestination } from '../widgets/search'
import { CLOCK_STYLES, renderClockPreview } from '../widgets/clock'
import { applyWidgetStyle, DEFAULT_WIDGET_STYLE, setWidgetStyleField } from './widgetStyle'
import { renderWidgetColorPicker } from './colorPicker'
import { applyWidgetCSS } from './customCSS'
import { getWidget } from './registry'
import { setWidgetGap } from './layout'
import { renderStylePresets } from './stylePresets'
import { isRecord } from './config'
import { widgetBox } from './dom'
import { comparableUrl } from './url'
import type { BackgroundConfig, Settings, WidgetConfig, WidgetInstance, WidgetStyle } from './types'

export type WidgetSectionType = 'clock' | 'search' | 'bookmarks'
export type WidgetStyleKey = 'clockStyle' | 'searchStyle' | 'bookmarksStyle'

export type WidgetStyleSection = {
  type: WidgetSectionType
  title: string
  key: WidgetStyleKey
  presets: readonly { id: string; label: string }[]
  innerClass?: string
  renderPreview: (box: HTMLElement, preset: string) => void
}

export type SetupSelection = Record<WidgetSectionType, boolean>

export type SetupStyleState = {
  background: BackgroundConfig
  widgetStyle: WidgetStyle
  localStyles: Record<string, WidgetStyle>
  styles: Record<WidgetSectionType, string>
  gap: number
  customCSS: Record<string, string>
  bookmarks: Bookmark[]
  engines: SearchDestination[]
}

export const WIDGET_LABELS: Record<WidgetSectionType, string> = {
  clock: 'Clock',
  search: 'Search',
  bookmarks: 'Bookmarks'
}

export const WIDGET_DESCRIPTIONS: Record<WidgetSectionType, string> = {
  clock: 'A live clock with digital, analog and flip styles.',
  search: 'Search the web with your favourite engines.',
  bookmarks: 'Quick links to the sites you use every day.'
}

/**
 * Widget type -> style field/preset descriptors used by the wizard's widget
 * settings step, fullscreen style panel and finish persistence.
 */
export const WIDGET_STYLE_SECTIONS: readonly WidgetStyleSection[] = [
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

export function findSetupWidgetInstance(
  settings: Settings,
  type: WidgetSectionType
): WidgetInstance | undefined {
  return (settings.widgets || []).find(widget => widget.type === type)
}

export function createSetupStyleState(settings: Settings): SetupStyleState {
  const localStyles: Record<string, WidgetStyle> = {}
  const customCSS: Record<string, string> = {}
  for (const inst of settings.widgets || []) {
    localStyles[inst.instanceId] = { ...(inst.config?.style || {}) }
    customCSS[inst.instanceId] =
      typeof inst.config?.customCSS === 'string' ? inst.config.customCSS : ''
  }

  const styles: Record<WidgetSectionType, string> = {
    clock: 'classic',
    search: 'classic',
    bookmarks: 'classic'
  }
  for (const section of WIDGET_STYLE_SECTIONS) {
    const inst = findSetupWidgetInstance(settings, section.type)
    const value = inst?.config?.[section.key]
    styles[section.type] = typeof value === 'string' ? value : 'classic'
  }

  const bookmarkInst = findSetupWidgetInstance(settings, 'bookmarks')
  const rawBookmarks = bookmarkInst?.config?.bookmarks
  const bookmarks: Bookmark[] = Array.isArray(rawBookmarks)
    ? parseBookmarkList(rawBookmarks)
    : BOOKMARK_DEFAULT_BOOKMARKS.map(bookmark => ({ ...bookmark }))

  const searchInst = findSetupWidgetInstance(settings, 'search')
  const rawDestinations = searchInst?.config?.destinations
  const engines: SearchDestination[] = Array.isArray(rawDestinations)
    ? parseDestinations(rawDestinations).map(dest => ({ ...dest, enabled: !!dest.enabled }))
    : SEARCH_DEFAULT_DESTINATIONS.map(dest => ({ ...dest }))

  return {
    background: {
      type: 'color',
      value: 'hsl(220 15% 15%)',
      blur: 0,
      dim: 0,
      ...(settings.background || {})
    },
    widgetStyle: { ...(settings.widgetStyle || {}) },
    localStyles,
    styles,
    gap: typeof settings.widgetGap === 'number' ? settings.widgetGap : 32,
    customCSS,
    bookmarks,
    engines
  }
}

export function selectedStyleSections(
  selection: SetupSelection,
  settings: Settings
): WidgetStyleSection[] {
  return WIDGET_STYLE_SECTIONS.filter(
    section => selection[section.type] && !!findSetupWidgetInstance(settings, section.type)
  )
}

/**
 * Applies global widget style and re-renders preset-styled widgets using
 * either the wizard drafts or the saved settings.
 */
export function applySetupWidgetStyles(
  state: SetupStyleState,
  settings: Settings,
  useDrafts: boolean
): void {
  for (const inst of settings.widgets || []) {
    const box = widgetBox(inst.instanceId)
    if (!box) continue
    applyWidgetStyle(
      box,
      useDrafts ? state.widgetStyle : settings.widgetStyle,
      useDrafts ? state.localStyles[inst.instanceId] : inst.config?.style
    )
    const section = WIDGET_STYLE_SECTIONS.find(item => item.type === inst.type)
    const def = getWidget(inst.type)
    if (!section || !def) continue
    const rawValue = inst.config?.[section.key]
    const value = useDrafts
      ? state.styles[section.type]
      : typeof rawValue === 'string' ? rawValue : 'classic'
    const renderConfig: WidgetConfig = { ...(inst.config || {}), [section.key]: value }
    if (useDrafts) {
      if (section.type === 'search') renderConfig.destinations = state.engines
      if (section.type === 'bookmarks') renderConfig.bookmarks = state.bookmarks
    }
    box.replaceChildren()
    def.render(box, renderConfig)
  }
}

export type SetupStyleControls = {
  renderWidgetStyleControls: (section: WidgetStyleSection, content: HTMLElement) => void
  renderGlobalStyleControls: (content: HTMLElement) => void
  renderWidgetConfigPane: (section: WidgetStyleSection, content: HTMLElement) => void
}

export function createSetupStyleControls(
  settings: Settings,
  state: SetupStyleState
): SetupStyleControls {
  function renderStylePickerTiles(section: WidgetStyleSection, content: HTMLElement): void {
    const presetGrid = document.createElement('div')
    presetGrid.className = 'setup-clock-grid setup-preset-grid'
    for (const preset of section.presets) {
      const tile = document.createElement('button')
      tile.type = 'button'
      tile.className =
        'setup-clock-tile setup-preset-tile' +
        (preset.id === state.styles[section.type] ? ' active' : '')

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
        state.styles[section.type] = preset.id
        for (const other of presetGrid.querySelectorAll<HTMLButtonElement>('.setup-preset-tile')) {
          other.classList.toggle('active', other === tile)
        }
        applySetupWidgetStyles(state, settings, true)
      })
      presetGrid.append(tile)
    }
    content.append(presetGrid)
  }

  function renderCssEditor(section: WidgetStyleSection, content: HTMLElement): void {
    const inst = findSetupWidgetInstance(settings, section.type)
    if (!inst) return

    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.className = 'setup-css-toggle'
    toggle.setAttribute('aria-expanded', 'false')
    const toggleLabel = document.createElement('span')
    toggleLabel.textContent = 'Advanced · Custom CSS'
    const badge = document.createElement('span')
    badge.className = 'setup-css-badge'
    badge.textContent = 'Active'
    badge.hidden = !(state.customCSS[inst.instanceId] ?? '').trim()
    const chevron = document.createElement('span')
    chevron.className = 'setup-css-toggle-chevron'
    chevron.textContent = '▾'
    toggle.append(toggleLabel, badge, chevron)

    const editor = document.createElement('div')
    editor.className = 'setup-css-editor'
    editor.hidden = true
    const hint = document.createElement('div')
    hint.className = 'appearance-hint'
    hint.textContent = 'Rules are scoped to this widget and preview live.'
    editor.append(hint)
    editor.append(renderSchemaForm(
      [{ key: 'customCSS', label: 'Custom CSS', type: 'textarea', rows: 6, placeholder: '.bookmark-tile { background: ... }' }],
      { customCSS: state.customCSS[inst.instanceId] ?? '' },
      (_key, val) => {
        const css = typeof val === 'string' ? val : ''
        state.customCSS[inst.instanceId] = css
        applyWidgetCSS(inst.instanceId, css)
        badge.hidden = !css.trim()
      }
    ))

    toggle.addEventListener('click', () => {
      const open = editor.hidden === true
      editor.hidden = !open
      toggle.classList.toggle('active', open)
      toggle.setAttribute('aria-expanded', String(open))
    })

    content.append(toggle, editor)
  }

  function renderWidgetStyleControls(section: WidgetStyleSection, content: HTMLElement): void {
    const presetTitle = document.createElement('div')
    presetTitle.className = 'setup-subhead'
    presetTitle.textContent = 'Style preset'
    content.append(presetTitle)
    renderStylePickerTiles(section, content)

    const inst = findSetupWidgetInstance(settings, section.type)
    if (inst) {
      const localStyle = state.localStyles[inst.instanceId] ?? {}
      const colorTitle = document.createElement('div')
      colorTitle.className = 'setup-subhead'
      colorTitle.textContent = 'Widget color (this widget)'
      content.append(colorTitle)
      content.append(renderWidgetColorPicker(
        localStyle.color,
        {
          background: state.background,
          fallback: state.widgetStyle.color ?? DEFAULT_WIDGET_STYLE.color ?? '#d9d9d9',
          onChange: (color) => {
            if (color === undefined) delete localStyle.color
            else setWidgetStyleField(localStyle, 'color', color)
            state.localStyles[inst.instanceId] = localStyle
            applySetupWidgetStyles(state, settings, true)
          }
        }
      ))
    }
    renderCssEditor(section, content)
  }

  function renderGlobalStyleControls(content: HTMLElement): void {
    const styleTitle = document.createElement('div')
    styleTitle.className = 'setup-subhead'
    styleTitle.textContent = 'Widget style'
    content.append(styleTitle)
    const colorMount = document.createElement('div')
    const renderGlobalColor = (): void => {
      colorMount.replaceChildren(renderWidgetColorPicker(
        state.widgetStyle.color,
        {
          background: state.background,
          fallback: DEFAULT_WIDGET_STYLE.color ?? '#d9d9d9',
          onChange: (color) => {
            if (color === undefined) delete state.widgetStyle.color
            else setWidgetStyleField(state.widgetStyle, 'color', color)
            applySetupWidgetStyles(state, settings, true)
          }
        }
      ))
    }

    content.append(renderStylePresets(state.widgetStyle, (style) => {
      const color = state.widgetStyle.color
      state.widgetStyle = { ...style }
      if (color !== undefined) state.widgetStyle.color = color
      applySetupWidgetStyles(state, settings, true)
      renderGlobalColor()
    }))

    const colorTitle = document.createElement('div')
    colorTitle.className = 'setup-subhead'
    colorTitle.textContent = 'Widget color (all widgets)'
    content.append(colorTitle, colorMount)
    renderGlobalColor()

    const gapTitle = document.createElement('div')
    gapTitle.className = 'setup-subhead'
    gapTitle.textContent = 'Layout'
    content.append(gapTitle)
    content.append(renderSchemaForm(
      [{ key: 'widgetGap', label: 'Widget gap (px)', type: 'range', min: 0, max: 160, step: 4 }],
      { widgetGap: state.gap },
      (_key, val) => {
        state.gap = Number(val)
        setWidgetGap(state.gap)
      }
    ))
  }

  function renderBookmarkControls(content: HTMLElement): void {
    const suggestionsTitle = document.createElement('div')
    suggestionsTitle.className = 'setup-subhead'
    suggestionsTitle.textContent = 'Suggestions'
    content.append(suggestionsTitle)

    const checks: { url: string; cb: HTMLInputElement }[] = []

    const has = (url: unknown): boolean => {
      const key = comparableUrl(url)
      return !!key && state.bookmarks.some(bm => comparableUrl(bm.url) === key)
    }
    const add = (s: { name: string; url: string }): void => {
      if (!has(s.url)) state.bookmarks.push({ name: s.name, url: s.url })
    }
    const remove = (url: unknown): void => {
      const key = comparableUrl(url)
      const idx = state.bookmarks.findIndex(bm => comparableUrl(bm.url) === key)
      if (idx !== -1) state.bookmarks.splice(idx, 1)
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
      ], { bookmarks: state.bookmarks }, (_key, val) => {
        state.bookmarks.length = 0
        state.bookmarks.push(...parseBookmarkList(val))
        syncChecks()
        applySetupWidgetStyles(state, settings, true)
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
        applySetupWidgetStyles(state, settings, true)
      })
      grid.append(label)
      checks.push({ url: s.url, cb })
    }
    content.append(grid)

    const custom = document.createElement('details')
    custom.className = 'setup-custom-bookmarks'
    const summary = document.createElement('summary')
    summary.textContent = 'Add custom links'
    custom.append(summary, listMount)
    content.append(custom)

    renderList()
  }

  function renderEngineControls(content: HTMLElement): void {
    const title = document.createElement('div')
    title.className = 'setup-subhead'
    title.textContent = 'Search engines'
    content.append(title)

    const note = document.createElement('div')
    note.className = 'setup-inline-note'
    note.setAttribute('aria-live', 'polite')
    note.hidden = true
    note.textContent = 'Keep at least one search engine enabled.'
    content.append(note)

    const list = document.createElement('div')
    list.className = 'setup-engines'
    const enabledCount = (): number => state.engines.filter(engine => !!engine.enabled).length
    for (const eng of state.engines) {
      const row = document.createElement('label')
      row.className = 'setup-engine-row'
      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.checked = !!eng.enabled
      checkbox.addEventListener('change', () => {
        if (!checkbox.checked && enabledCount() === 1) {
          checkbox.checked = true
          note.hidden = false
          return
        }
        note.hidden = true
        eng.enabled = checkbox.checked
        applySetupWidgetStyles(state, settings, true)
      })
      const name = document.createElement('span')
      name.textContent = eng.name ?? ''
      row.append(checkbox, name)
      list.append(row)
    }
    content.append(list)
  }

  function renderWidgetConfigPane(section: WidgetStyleSection, content: HTMLElement): void {
    if (section.type === 'search') renderEngineControls(content)
    if (section.type === 'bookmarks') renderBookmarkControls(content)
    renderWidgetStyleControls(section, content)
  }

  return {
    renderWidgetStyleControls,
    renderGlobalStyleControls,
    renderWidgetConfigPane
  }
}
