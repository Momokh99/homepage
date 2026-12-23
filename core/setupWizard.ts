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
import { applyWidgetStyle, DEFAULT_WIDGET_STYLE, setWidgetStyleField } from './widgetStyle'
import { renderWidgetColorPicker } from './colorPicker'
import { applyWidgetCSS } from './customCSS'
import { applyGroupLayout, relayoutWidget, setWidgetGap } from './layout'
import { createLayoutToolbar, isLayoutDragging, startLayoutEdit, stopLayoutEdit } from './layoutEdit'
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
  const draftLocalStyles: Record<string, WidgetStyle> = {}
  for (const inst of settings.widgets || []) {
    draftLocalStyles[inst.instanceId] = { ...(inst.config?.style || {}) }
  }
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

  // Layout-only clone of the saved settings. The layout editor mutates this
  // draft; Finish copies the layout keys back, Skip discards them.
  const LAYOUT_KEYS = ['positionX', 'positionY', 'width', 'height'] as const
  const draftLayout: Settings = {
    ...settings,
    widgets: (settings.widgets || []).map(inst => ({
      ...inst,
      config: { ...(inst.config || {}) }
    })),
    groups: Object.fromEntries(
      Object.entries(settings.groups || {}).map(([name, group]) => [name, { ...group }])
    )
  }

  /** Applies layout fields from a settings-shaped source to the live DOM. */
  function applyLayoutFrom(source: Settings): void {
    for (const inst of source.widgets || []) {
      const box = document.querySelector<HTMLElement>(
        '.widget[data-instance-id="' + CSS.escape(inst.instanceId) + '"]'
      )
      if (box) relayoutWidget(box, inst.config)
    }
    for (const [name, group] of Object.entries(source.groups || {})) {
      const box = document.querySelector<HTMLElement>(
        '.widget-group[data-group="' + CSS.escape(name) + '"]'
      )
      if (box) applyGroupLayout(box, group)
    }
  }

  function applyDraftLayout(): void {
    applyLayoutFrom(draftLayout)
  }

  function commitDraftLayout(): void {
    for (const draftInst of draftLayout.widgets || []) {
      const inst = (settings.widgets || []).find(w => w.instanceId === draftInst.instanceId)
      if (!inst) continue
      inst.config ??= {}
      for (const key of LAYOUT_KEYS) {
        const value = draftInst.config?.[key]
        if (typeof value === 'number' && Number.isFinite(value)) inst.config[key] = value
        else delete inst.config[key]
      }
    }
    for (const [name, draftGroup] of Object.entries(draftLayout.groups || {})) {
      const group = settings.groups?.[name]
      if (!group) continue
      for (const key of ['positionX', 'positionY'] as const) {
        const value = draftGroup[key]
        if (typeof value === 'number' && Number.isFinite(value)) group[key] = value
        else delete group[key]
      }
    }
  }

  const draftCustomCSS: Record<string, string> = {}
  for (const inst of settings.widgets || []) {
    draftCustomCSS[inst.instanceId] = typeof inst.config?.customCSS === 'string' ? inst.config.customCSS : ''
  }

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
        useDrafts ? draftLocalStyles[inst.instanceId] : inst.config?.style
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
  modal.setAttribute('role', 'dialog')
  modal.setAttribute('aria-modal', 'true')
  modal.setAttribute('aria-labelledby', 'setup-title')

  const header = document.createElement('div')
  header.className = 'setup-header'

  const title = document.createElement('h2')
  title.className = 'setup-title'
  title.id = 'setup-title'
  title.tabIndex = -1

  const progress = document.createElement('div')
  progress.className = 'setup-progress'
  header.append(title, progress)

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
  modal.append(header, body, dots, footer)
  overlay.append(modal)
  document.body.append(overlay)
  syncBackgroundPlayback()

  let closePicker: (() => void) | null = null

  /**
   * Opens a nested picker dialog over the wizard modal. Changes apply live;
   * Done, ✕, backdrop click and Escape all close it.
   */
  function openPicker(
    title: string,
    renderContent: (content: HTMLElement) => void,
    onClose?: () => void
  ): void {
    closePicker?.()
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null

    const pickerOverlay = document.createElement('div')
    pickerOverlay.className = 'setup-picker-overlay'

    const pickerModal = document.createElement('div')
    pickerModal.className = 'setup-picker-modal'
    pickerModal.setAttribute('role', 'dialog')
    pickerModal.setAttribute('aria-modal', 'true')
    pickerModal.setAttribute('aria-labelledby', 'setup-picker-title')

    const pickerHeader = document.createElement('div')
    pickerHeader.className = 'setup-picker-header'
    const pickerTitle = document.createElement('h3')
    pickerTitle.className = 'setup-picker-title'
    pickerTitle.id = 'setup-picker-title'
    pickerTitle.textContent = title
    const closeX = document.createElement('button')
    closeX.type = 'button'
    closeX.className = 'setup-picker-close'
    closeX.textContent = '✕'
    closeX.setAttribute('aria-label', 'Close')
    pickerHeader.append(pickerTitle, closeX)

    const pickerBody = document.createElement('div')
    pickerBody.className = 'setup-picker-body'

    const pickerFooter = document.createElement('div')
    pickerFooter.className = 'setup-picker-footer'
    const doneBtn = document.createElement('button')
    doneBtn.type = 'button'
    doneBtn.className = 'setup-btn setup-btn-primary'
    doneBtn.textContent = 'Done'
    pickerFooter.append(doneBtn)

    pickerModal.append(pickerHeader, pickerBody, pickerFooter)
    pickerOverlay.append(pickerModal)
    overlay.append(pickerOverlay)

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close()
    }
    function close(): void {
      pickerOverlay.remove()
      document.removeEventListener('keydown', onKeyDown)
      closePicker = null
      onClose?.()
      trigger?.focus({ preventScroll: true })
    }
    closePicker = close
    closeX.addEventListener('click', close)
    doneBtn.addEventListener('click', close)
    pickerOverlay.addEventListener('click', (event) => {
      if (event.target === pickerOverlay) close()
    })
    document.addEventListener('keydown', onKeyDown)
    renderContent(pickerBody)
    pickerTitle.focus({ preventScroll: true })
  }

  let exitFullscreenPreview: (() => void) | null = null

  /** Shows the real homepage full screen with the draft background and layout editor. */
  function enterFullscreenPreview(): void {
    exitFullscreenPreview?.()
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null

    const exitBtn = document.createElement('button')
    exitBtn.type = 'button'
    exitBtn.className = 'setup-preview-exit'
    exitBtn.textContent = '← Back to wizard (Esc)'

    const layoutHost = document.createElement('div')
    layoutHost.className = 'setup-layout-toolbar'
    const hint = document.createElement('div')
    hint.className = 'setup-layout-hint'
    hint.textContent = 'Drag handles to move · corner handles resize · Shift locks aspect · Alt bypasses snapping'
    layoutHost.append(hint, createLayoutToolbar())

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      // An active drag/resize consumes the first Escape in the layout editor.
      if (isLayoutDragging()) return
      event.preventDefault()
      exit()
    }
    function exit(): void {
      exitBtn.remove()
      layoutHost.remove()
      document.removeEventListener('keydown', onKeyDown)
      document.body.classList.remove('setup-fullscreen-preview')
      stopLayoutEdit()
      document.body.append(overlay)
      exitFullscreenPreview = null
      syncBackgroundPlayback()
      trigger?.focus({ preventScroll: true })
    }
    exitFullscreenPreview = exit

    document.body.classList.add('setup-fullscreen-preview')
    overlay.remove()
    document.body.append(exitBtn, layoutHost)
    exitBtn.addEventListener('click', exit)
    document.addEventListener('keydown', onKeyDown)
    applyDraftLayout()
    startLayoutEdit({ getDraft: () => draftLayout, preview: applyDraftLayout })
    void applyBackground(draftBackground)
    syncBackgroundPlayback()
    exitBtn.focus({ preventScroll: true })
  }

  const steps: { title: string; wide?: boolean; render: (body: HTMLElement) => void }[] = [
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
          rerender: renderStep,
          allowRemoveVideo: true,
          quickPick: true
        })
      }
    },
    {
      title: 'Style',
      wide: true,
      render(b) {
        const p = document.createElement('p')
        p.textContent = 'Open a widget to choose its style and custom CSS. Drag and resize widgets in the full screen preview — you can fine-tune later in Settings.'
        b.append(p)

        const cardsGrid = document.createElement('div')
        cardsGrid.className = 'setup-style-hub'
        b.append(cardsGrid)

        const previewCard = document.createElement('div')
        previewCard.className = 'setup-all-preview'
        const previewHeader = document.createElement('div')
        previewHeader.className = 'setup-all-preview-header'
        const previewLabel = document.createElement('div')
        previewLabel.className = 'setup-subhead'
        previewLabel.textContent = 'Your homepage'
        const fullscreenBtn = document.createElement('button')
        fullscreenBtn.type = 'button'
        fullscreenBtn.className = 'setup-fullscreen-btn'
        fullscreenBtn.textContent = '⛶ Full screen & position widgets'
        fullscreenBtn.addEventListener('click', () => {
          if (exitFullscreenPreview) exitFullscreenPreview()
          else enterFullscreenPreview()
        })
        previewHeader.append(previewLabel, fullscreenBtn)
        const previewStage = document.createElement('div')
        previewStage.className = 'setup-all-preview-stage'
        previewCard.append(previewHeader, previewStage)
        b.append(previewCard)

        function refreshPreview(): void {
          previewStage.replaceChildren()
          previewStage.style.gap = Math.round(draftGap / 2) + 'px'
          previewStage.style.background =
            draftBackground.type === 'color' && draftBackground.value ? draftBackground.value : ''
          for (const section of WIDGET_STYLE_SECTIONS) {
            const inst = (settings.widgets || []).find(w => w.type === section.type)
            if (!inst) continue
            const box = document.createElement('div')
            box.className = 'widget setup-preview-widget'
            box.dataset.type = section.type
            box.dataset.instanceId = inst.instanceId
            applyWidgetStyle(box, draftWidgetStyle, draftLocalStyles[inst.instanceId])
            const sample = document.createElement('div')
            sample.className = section.innerClass || 'setup-preview-inner'
            section.renderPreview(sample, draftStyles[section.type])
            box.append(sample)
            previewStage.append(box)
          }
        }

        function refreshCards(): void {
          cardsGrid.replaceChildren()
          const addCard = (
            title: string,
            summary: string,
            section: WidgetStyleSection | null,
            open: () => void,
            color?: string
          ): void => {
            const card = document.createElement('button')
            card.type = 'button'
            card.className = 'setup-style-card'
            const thumb = document.createElement('div')
            thumb.className = 'setup-style-card-thumb'
            const inst = section
              ? (settings.widgets || []).find(w => w.type === section.type)
              : undefined
            if (section) {
              applyWidgetStyle(thumb, draftWidgetStyle, draftLocalStyles[inst?.instanceId ?? ''])
              const sample = document.createElement('div')
              sample.className = section.innerClass || 'setup-preview-inner'
              section.renderPreview(sample, draftStyles[section.type])
              thumb.append(sample)
            } else {
              const sample = document.createElement('div')
              sample.className = 'setup-style-card-glyph'
              sample.textContent = 'Aa'
              thumb.append(sample)
            }
            const text = document.createElement('div')
            text.className = 'setup-style-card-text'
            const titleRow = document.createElement('div')
            titleRow.className = 'setup-style-card-title-row'
            const cardTitle = document.createElement('span')
            cardTitle.className = 'setup-style-card-title'
            cardTitle.textContent = title
            titleRow.append(cardTitle)
            if (color) {
              const dot = document.createElement('span')
              dot.className = 'setup-style-card-color'
              dot.style.background = color
              dot.title = 'Widget color'
              titleRow.append(dot)
            }
            const cardSub = document.createElement('span')
            cardSub.className = 'setup-style-card-sub'
            cardSub.textContent = summary
            text.append(titleRow, cardSub)
            const arrow = document.createElement('span')
            arrow.className = 'setup-style-card-arrow'
            arrow.textContent = '›'
            card.append(thumb, text, arrow)
            card.addEventListener('click', open)
            cardsGrid.append(card)
          }

          for (const section of WIDGET_STYLE_SECTIONS) {
            const preset = section.presets.find(item => item.id === draftStyles[section.type])
            const inst = (settings.widgets || []).find(w => w.type === section.type)
            addCard(
              section.title,
              preset?.label ?? draftStyles[section.type],
              section,
              () => openWidgetPicker(section),
              draftLocalStyles[inst?.instanceId ?? '']?.color || draftWidgetStyle.color
            )
          }
          addCard(
            'Widget style & layout',
            'Typography + spacing',
            null,
            openGlobalPicker,
            draftWidgetStyle.color
          )
        }

        function renderStylePickerTiles(section: WidgetStyleSection, content: HTMLElement): void {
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
              for (const other of presetGrid.querySelectorAll<HTMLButtonElement>('.setup-preset-tile')) {
                other.classList.toggle('active', other === tile)
              }
              applyWidgetStyles(true)
              refreshPreview()
              refreshCards()
            })
            presetGrid.append(tile)
          }
          content.append(presetGrid)
        }

        function renderCssEditor(section: WidgetStyleSection, content: HTMLElement): void {
          const inst = (settings.widgets || []).find(w => w.type === section.type)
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
          badge.hidden = !(draftCustomCSS[inst.instanceId] ?? '').trim()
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
            { customCSS: draftCustomCSS[inst.instanceId] ?? '' },
            (_key, val) => {
              const css = typeof val === 'string' ? val : ''
              draftCustomCSS[inst.instanceId] = css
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

        function openWidgetPicker(section: WidgetStyleSection): void {
          openPicker(section.title, (content) => {
            renderStylePickerTiles(section, content)
            const inst = (settings.widgets || []).find(w => w.type === section.type)
            if (inst) {
              const localStyle = draftLocalStyles[inst.instanceId] ?? {}
              const colorTitle = document.createElement('div')
              colorTitle.className = 'setup-subhead'
              colorTitle.textContent = 'Widget color (this widget)'
              content.append(colorTitle)
              content.append(renderWidgetColorPicker(
                localStyle.color,
                {
                  background: draftBackground,
                  fallback: draftWidgetStyle.color ?? DEFAULT_WIDGET_STYLE.color ?? '#d9d9d9',
                  onChange: (color) => {
                    if (color === undefined) delete localStyle.color
                    else setWidgetStyleField(localStyle, 'color', color)
                    draftLocalStyles[inst.instanceId] = localStyle
                    applyWidgetStyles(true)
                    refreshPreview()
                    refreshCards()
                  }
                }
              ))
            }
            renderCssEditor(section, content)
          }, refreshPreview)
        }

        function openGlobalPicker(): void {
          openPicker('Widget style & layout', (content) => {
            const styleTitle = document.createElement('div')
            styleTitle.className = 'setup-subhead'
            styleTitle.textContent = 'Widget style'
            content.append(styleTitle)
            const colorMount = document.createElement('div')
            const renderGlobalColor = (): void => {
              colorMount.replaceChildren(renderWidgetColorPicker(
                draftWidgetStyle.color,
                {
                  background: draftBackground,
                  fallback: DEFAULT_WIDGET_STYLE.color ?? '#d9d9d9',
                  onChange: (color) => {
                    if (color === undefined) delete draftWidgetStyle.color
                    else setWidgetStyleField(draftWidgetStyle, 'color', color)
                    applyWidgetStyles(true)
                    refreshPreview()
                    refreshCards()
                  }
                }
              ))
            }

            content.append(renderStylePresets(draftWidgetStyle, (style) => {
              const color = draftWidgetStyle.color
              draftWidgetStyle = { ...style }
              if (color !== undefined) draftWidgetStyle.color = color
              applyWidgetStyles(true)
              renderGlobalColor()
              refreshPreview()
              refreshCards()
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
              { widgetGap: draftGap },
              (_key, val) => {
                draftGap = Number(val)
                setWidgetGap(draftGap)
                refreshPreview()
              }
            ))
          }, refreshPreview)
        }

        refreshPreview()
        refreshCards()
      }
    },
    {
      title: 'Bookmarks',
      wide: true,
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

        const custom = document.createElement('details')
        custom.className = 'setup-custom-bookmarks'
        const summary = document.createElement('summary')
        summary.textContent = 'Add custom links'
        custom.append(summary, listMount)
        b.append(custom)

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
    const scrollTop = body.scrollTop
    exitFullscreenPreview?.()
    closePicker?.()
    previews.begin()
    modal.classList.toggle('setup-modal-wide', step.wide === true)
    title.textContent = step.title
    progress.textContent = `Step ${current + 1} of ${steps.length}`
    body.replaceChildren()
    step.render(body)
    body.scrollTop = scrollTop
    backBtn.style.display = current === 0 ? 'none' : ''
    nextBtn.textContent = current === steps.length - 1 ? 'Finish' : 'Next'
    dots.replaceChildren()
    for (let i = 0; i < steps.length; i++) {
      const dot = document.createElement('span')
      dot.className = 'setup-dot' + (i === current ? ' active' : '')
      dot.setAttribute('aria-label', steps[i]?.title ?? `Step ${i + 1}`)
      if (i === current) dot.setAttribute('aria-current', 'step')
      dots.append(dot)
    }
    title.focus({ preventScroll: true })
  }

  async function finish(): Promise<void> {
    exitFullscreenPreview?.()
    closePicker?.()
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
    for (const [instanceId, css] of Object.entries(draftCustomCSS)) {
      const inst = (settings.widgets || []).find(w => w.instanceId === instanceId)
      if (!inst) continue
      inst.config ??= {}
      if (css.trim()) inst.config.customCSS = css
      else delete inst.config.customCSS
    }
    for (const [instanceId, style] of Object.entries(draftLocalStyles)) {
      const inst = (settings.widgets || []).find(w => w.instanceId === instanceId)
      if (!inst) continue
      inst.config ??= {}
      if (Object.keys(style).length) inst.config.style = { ...style }
      else delete inst.config.style
    }
    commitDraftLayout()
    settings.setupComplete = true
    await saveSettings(settings)
    previews.dispose()
    location.reload()
  }

  async function skip(): Promise<void> {
    exitFullscreenPreview?.()
    closePicker?.()
    settings.setupComplete = true
    previews.dispose()
    // Background may have been modified in the draft; restore the saved one.
    settings.background = settings.background || draftBackground
    applyLayoutFrom(settings)
    applyWidgetStyles(false)
    for (const inst of settings.widgets || []) {
      applyWidgetCSS(inst.instanceId, inst.config?.customCSS)
    }
    setWidgetGap(settings.widgetGap ?? 32)
    await saveSettings(settings)
    await applyBackground(settings.background)
    overlay.remove()
    syncBackgroundPlayback()
  }

  let saving = false
  backBtn.addEventListener('click', () => {
    if (current > 0) {
      current--
      renderStep()
    }
  })
  nextBtn.addEventListener('click', async () => {
    if (saving) return
    if (current === steps.length - 1) {
      saving = true
      nextBtn.disabled = true
      try {
        await finish()
      } catch {
        saving = false
        nextBtn.disabled = false
      }
    } else {
      current++
      renderStep()
    }
  })
  skipBtn.addEventListener('click', () => {
    void skip()
  })

  renderStep()
}
