import { applyBackground, syncBackgroundPlayback } from './theme'
import { saveSettings } from './storage'
import { applyWidgetStyle } from './widgetStyle'
import { applyWidgetCSS } from './customCSS'
import { applyLayoutToDom, copyLayoutFields, findWidgetInstance, setWidgetGap } from './layout'
import { renderBackgroundControls } from './backgroundControls'
import { createPreviewResources } from './previewUrls'
import {
  WIDGET_DESCRIPTIONS,
  WIDGET_LABELS,
  WIDGET_STYLE_SECTIONS,
  applySetupWidgetStyles,
  createSetupStyleControls,
  createSetupStyleState,
  findSetupWidgetInstance,
  selectedStyleSections,
  type SetupSelection,
  type WidgetSectionType
} from './setupStyleControls'
import { enterSetupFullscreen, type SetupFullscreenUiState } from './setupFullscreen'
import { createSetupTabList, type SetupTabList } from './setupTabs'
import type { Settings } from './types'

type SetupStep = {
  title: string
  wide?: boolean
  fullscreen?: boolean
  action?: string
  render: (body: HTMLElement) => void
}

export function mountSetupWizard(settings: Settings): void {
  const styleState = createSetupStyleState(settings)
  const styleControls = createSetupStyleControls(settings, styleState)

  const findInstance = (type: WidgetSectionType) =>
    findSetupWidgetInstance(settings, type)

  const draftSelection: SetupSelection = {
    clock: !!findInstance('clock'),
    search: !!findInstance('search'),
    bookmarks: !!findInstance('bookmarks')
  }

  function selectedSections() {
    return selectedStyleSections(draftSelection, settings)
  }

  function isSelectedType(type: string): boolean {
    if (type === 'clock' || type === 'search' || type === 'bookmarks') {
      return draftSelection[type]
    }
    return true
  }

  // Layout-only clone of the saved settings. The layout editor mutates this
  // draft; Finish copies the layout keys back, Skip discards them.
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

  function applyDraftLayout(): void {
    applyLayoutToDom(draftLayout)
  }

  function commitDraftLayout(): void {
    copyLayoutFields(settings, draftLayout)
  }

  const previews = createPreviewResources()

  function draftSnapshot(): string {
    return JSON.stringify({
      background: styleState.background,
      widgetStyle: styleState.widgetStyle,
      widgetGap: styleState.gap,
      styles: styleState.styles,
      customCSS: styleState.customCSS,
      localStyles: styleState.localStyles,
      bookmarks: styleState.bookmarks,
      engines: styleState.engines,
      selection: draftSelection,
      layout: {
        widgets: (draftLayout.widgets || []).map(inst => ({
          instanceId: inst.instanceId,
          positionX: inst.config?.positionX,
          positionY: inst.config?.positionY,
          width: inst.config?.width,
          height: inst.config?.height
        })),
        groups: draftLayout.groups || {}
      }
    })
  }

  const initialDraftSnapshot = draftSnapshot()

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
  skipBtn.textContent = 'Skip without saving'

  const nextBtn = document.createElement('button')
  nextBtn.className = 'setup-btn setup-btn-primary'
  nextBtn.textContent = 'Next'

  footer.append(skipBtn, backBtn, nextBtn)
  modal.append(header, body, dots, footer)
  overlay.append(modal)
  document.body.append(overlay)
  syncBackgroundPlayback()

  let current = 0
  let saving = false
  let activeConfigureTab: WidgetSectionType | null = null
  let exitFullscreenPreview: (() => void) | null = null
  const fullscreenUi: SetupFullscreenUiState = {
    activeStyleTab: 'clock',
    layoutCollapsed: false
  }

  function exitCurrentFullscreen(): void {
    const exit = exitFullscreenPreview
    exitFullscreenPreview = null
    exit?.()
  }

  /** Shows the real homepage full screen with the draft background and layout editor. */
  function enterFullscreenPreview(): void {
    exitCurrentFullscreen()
    exitFullscreenPreview = enterSetupFullscreen({
      settings,
      draftLayout,
      selection: draftSelection,
      stepIndex: current,
      stepCount: steps.length,
      overlay,
      styleState,
      styleControls,
      ui: fullscreenUi,
      isSaving: () => saving,
      setSaving: (value) => {
        saving = value
      },
      applyDraftLayout,
      onBack: () => {
        if (current <= 0) return
        current--
        renderStep()
      },
      onFinish: finish,
      onSkip: button => runSkip(button)
    })
  }

  const steps: SetupStep[] = [
    {
      title: 'Welcome',
      action: 'Choose widgets',
      render(b) {
        const p = document.createElement('p')
        p.textContent = 'This is your new homepage. Pick the widgets you want, make them yours, then arrange everything in a full-screen live editor. You can change it all later in Settings.'
        b.append(p)

        const list = document.createElement('ol')
        list.className = 'setup-welcome-steps'
        const items = [
          { title: 'Choose your widgets', text: 'Keep the clock, search or bookmarks — turn off what you do not need.' },
          { title: 'Make them yours', text: 'Pick styles, colours, search engines and bookmarks.' },
          { title: 'Arrange in full screen', text: 'Move and resize everything on your live homepage, then finish.' }
        ]
        for (const item of items) {
          const li = document.createElement('li')
          const strong = document.createElement('strong')
          strong.textContent = item.title
          const span = document.createElement('span')
          span.textContent = item.text
          li.append(strong, span)
          list.append(li)
        }
        b.append(list)
      }
    },
    {
      title: 'Choose widgets',
      wide: true,
      action: 'Customize widgets',
      render(b) {
        const p = document.createElement('p')
        p.textContent = 'Pick what you want on your homepage. All three are on by default — you can add or remove widgets later in Settings.'
        b.append(p)

        const note = document.createElement('div')
        note.className = 'setup-widget-note'
        note.setAttribute('aria-live', 'polite')
        note.hidden = true
        note.textContent = 'Keep at least one widget to continue.'
        b.append(note)

        const selectedCount = (): number =>
          WIDGET_STYLE_SECTIONS.filter(section => draftSelection[section.type]).length

        const grid = document.createElement('div')
        grid.className = 'setup-widget-picker'
        for (const section of WIDGET_STYLE_SECTIONS) {
          const inst = findInstance(section.type)
          if (!inst) continue
          const card = document.createElement('button')
          card.type = 'button'
          card.className = 'setup-widget-option' + (draftSelection[section.type] ? ' active' : '')
          card.dataset.widgetType = section.type
          card.setAttribute('aria-pressed', String(draftSelection[section.type]))

          const thumb = document.createElement('div')
          thumb.className = 'setup-widget-option-thumb'
          applyWidgetStyle(thumb, styleState.widgetStyle, styleState.localStyles[inst.instanceId])
          const sample = document.createElement('div')
          sample.className = section.innerClass || 'setup-preview-inner'
          section.renderPreview(sample, styleState.styles[section.type])
          thumb.append(sample)

          const text = document.createElement('div')
          text.className = 'setup-widget-option-text'
          const titleRow = document.createElement('div')
          titleRow.className = 'setup-widget-option-title-row'
          const name = document.createElement('span')
          name.className = 'setup-widget-option-title'
          name.textContent = WIDGET_LABELS[section.type]
          const check = document.createElement('span')
          check.className = 'setup-widget-option-check'
          check.textContent = '✓'
          check.setAttribute('aria-hidden', 'true')
          titleRow.append(name, check)
          const desc = document.createElement('span')
          desc.className = 'setup-widget-option-desc'
          desc.textContent = WIDGET_DESCRIPTIONS[section.type]
          text.append(titleRow, desc)

          card.append(thumb, text)
          card.addEventListener('click', () => {
            const selected = draftSelection[section.type]
            if (selected && selectedCount() === 1) {
              note.hidden = false
              return
            }
            draftSelection[section.type] = !selected
            card.classList.toggle('active', !selected)
            card.setAttribute('aria-pressed', String(!selected))
            note.hidden = true
          })
          grid.append(card)
        }
        b.append(grid)
      }
    },
    {
      title: 'Customize widgets',
      wide: true,
      action: 'Background & theme',
      render(b) {
        const sections = selectedSections()
        const p = document.createElement('p')
        p.textContent = 'Tune the widgets you chose. Changes preview on your homepage, and you can change any of these later in Settings.'
        b.append(p)

        if (!sections.length) {
          const empty = document.createElement('p')
          empty.textContent = 'No widgets selected. Go back and choose at least one widget.'
          b.append(empty)
          return
        }

        const tabs = document.createElement('div')
        tabs.className = 'setup-config-tabs'
        tabs.setAttribute('aria-label', 'Widgets to customize')

        const pane = document.createElement('div')
        pane.className = 'setup-config-pane'

        let tabList: SetupTabList | null = null
        const renderPane = (): void => {
          const active = sections.find(section => section.type === activeConfigureTab) ?? sections[0]
          if (!active) return
          activeConfigureTab = active.type
          tabList?.sync(active.type)
          pane.replaceChildren()
          styleControls.renderWidgetConfigPane(active, pane)
        }

        if (!sections.some(section => section.type === activeConfigureTab)) {
          activeConfigureTab = sections[0]?.type ?? null
        }

        tabList = createSetupTabList({
          container: tabs,
          panel: pane,
          items: sections.map(section => ({
            id: section.type,
            label: WIDGET_LABELS[section.type]
          })),
          tabClassName: 'setup-config-tab',
          idPrefix: 'setup-config-tab',
          panelId: 'setup-config-pane',
          dataKey: 'configTab',
          onActivate: (id) => {
            const section = sections.find(entry => entry.type === id)
            if (!section) return
            activeConfigureTab = section.type
            renderPane()
          }
        })

        b.append(tabs, pane)
        renderPane()
      }
    },
    {
      title: 'Background & theme',
      wide: true,
      action: 'Open full screen editor',
      render(b) {
        const p = document.createElement('p')
        p.textContent = 'Choose the backdrop and how widgets look overall. Next you can arrange and fine-tune everything on the live homepage in full screen.'
        b.append(p)

        const grid = document.createElement('div')
        grid.className = 'setup-theme-grid'

        const bgCol = document.createElement('div')
        bgCol.className = 'setup-theme-section'
        const bgTitle = document.createElement('div')
        bgTitle.className = 'setup-subhead'
        bgTitle.textContent = 'Background'
        bgCol.append(bgTitle)
        renderBackgroundControls(bgCol, styleState.background, {
          previews,
          apply: () => applyBackground(styleState.background),
          rerender: renderStep,
          allowRemoveVideo: true,
          quickPick: true
        })

        const styleCol = document.createElement('div')
        styleCol.className = 'setup-theme-section'
        styleControls.renderGlobalStyleControls(styleCol)

        grid.append(bgCol, styleCol)
        b.append(grid)
      }
    },
    {
      title: 'Arrange & finish',
      fullscreen: true,
      action: 'Finish',
      render() {
        // The fullscreen editor replaces the modal for this step.
      }
    }
  ]

  function renderStep(): void {
    const step = steps[current]
    if (!step) return
    const scrollTop = body.scrollTop
    exitCurrentFullscreen()
    previews.begin()
    modal.classList.toggle('setup-modal-wide', step.wide === true)
    title.textContent = step.title
    progress.textContent = `Step ${current + 1} of ${steps.length}`
    body.replaceChildren()
    step.render(body)
    body.scrollTop = scrollTop
    backBtn.style.display = current === 0 ? 'none' : ''
    nextBtn.textContent = step.action ?? (current === steps.length - 1 ? 'Finish' : 'Next')
    dots.replaceChildren()
    for (let i = 0; i < steps.length; i++) {
      const dot = document.createElement('span')
      dot.className = 'setup-dot' + (i === current ? ' active' : '')
      dot.setAttribute('aria-label', steps[i]?.title ?? `Step ${i + 1}`)
      if (i === current) dot.setAttribute('aria-current', 'step')
      dots.append(dot)
    }
    if (step.fullscreen) enterFullscreenPreview()
    else title.focus({ preventScroll: true })
  }

  async function finish(): Promise<void> {
    exitCurrentFullscreen()
    settings.background = styleState.background
    settings.widgetStyle = { ...styleState.widgetStyle }
    settings.widgetGap = styleState.gap
    for (const section of WIDGET_STYLE_SECTIONS) {
      const inst = findInstance(section.type)
      if (!inst) continue
      inst.config ??= {}
      inst.config[section.key] = styleState.styles[section.type]
      if (section.type === 'search') inst.config.destinations = styleState.engines
      if (section.type === 'bookmarks') inst.config.bookmarks = styleState.bookmarks
    }
    for (const [instanceId, css] of Object.entries(styleState.customCSS)) {
      const inst = findWidgetInstance(settings, instanceId)
      if (!inst) continue
      inst.config ??= {}
      if (css.trim()) inst.config.customCSS = css
      else delete inst.config.customCSS
    }
    for (const [instanceId, style] of Object.entries(styleState.localStyles)) {
      const inst = findWidgetInstance(settings, instanceId)
      if (!inst) continue
      inst.config ??= {}
      if (Object.keys(style).length) inst.config.style = { ...style }
      else delete inst.config.style
    }
    commitDraftLayout()
    settings.widgets = (settings.widgets || []).filter(inst => isSelectedType(inst.type))
    settings.setupComplete = true
    await saveSettings(settings)
    previews.dispose()
    location.reload()
  }

  async function skip(): Promise<void> {
    exitCurrentFullscreen()
    settings.setupComplete = true
    previews.dispose()
    // Background may have been modified in the draft; restore the saved one.
    settings.background = settings.background || styleState.background
    applyLayoutToDom(settings)
    applySetupWidgetStyles(styleState, settings, false)
    for (const inst of settings.widgets || []) {
      applyWidgetCSS(inst.instanceId, inst.config?.customCSS)
    }
    setWidgetGap(settings.widgetGap ?? 32)
    await saveSettings(settings)
    await applyBackground(settings.background)
    overlay.remove()
    syncBackgroundPlayback()
  }

  function confirmSkipIfDirty(): Promise<boolean> {
    if (draftSnapshot() === initialDraftSnapshot) return Promise.resolve(true)
    return new Promise(resolve => {
      const backdrop = document.createElement('div')
      backdrop.className = 'setup-confirm-overlay'

      const dialog = document.createElement('div')
      dialog.className = 'setup-confirm-modal'
      dialog.setAttribute('role', 'alertdialog')
      dialog.setAttribute('aria-modal', 'true')
      dialog.setAttribute('aria-labelledby', 'setup-confirm-title')
      dialog.setAttribute('aria-describedby', 'setup-confirm-text')

      const titleEl = document.createElement('h3')
      titleEl.className = 'setup-confirm-title'
      titleEl.id = 'setup-confirm-title'
      titleEl.textContent = 'Skip without saving?'

      const textEl = document.createElement('p')
      textEl.className = 'setup-confirm-text'
      textEl.id = 'setup-confirm-text'
      textEl.textContent = 'Your background, widget selection, styles and layout changes will be discarded.'

      const actions = document.createElement('div')
      actions.className = 'setup-confirm-actions'
      const keepBtn = document.createElement('button')
      keepBtn.type = 'button'
      keepBtn.className = 'setup-btn'
      keepBtn.textContent = 'Keep editing'
      const discardBtn = document.createElement('button')
      discardBtn.type = 'button'
      discardBtn.className = 'setup-btn setup-btn-danger'
      discardBtn.textContent = 'Skip without saving'
      actions.append(keepBtn, discardBtn)

      const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
      let settled = false
      const close = (result: boolean): void => {
        if (settled) return
        settled = true
        document.removeEventListener('keydown', onKey, true)
        backdrop.remove()
        previousFocus?.focus({ preventScroll: true })
        resolve(result)
      }
      const onKey = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        close(false)
      }

      keepBtn.addEventListener('click', () => close(false))
      discardBtn.addEventListener('click', () => close(true))
      backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop) close(false)
      })
      document.addEventListener('keydown', onKey, true)
      dialog.append(titleEl, textEl, actions)
      backdrop.append(dialog)
      document.body.append(backdrop)
      keepBtn.focus({ preventScroll: true })
    })
  }

  async function runSkip(button: HTMLButtonElement): Promise<void> {
    if (saving) return
    saving = true
    const confirmed = await confirmSkipIfDirty()
    if (!confirmed) {
      saving = false
      return
    }
    button.disabled = true
    try {
      await skip()
    } catch {
      saving = false
      button.disabled = false
    }
  }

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
    void runSkip(skipBtn)
  })

  renderStep()
}
