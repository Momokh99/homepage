import { applyBackground, syncBackgroundPlayback } from './theme'
import { widgetBox } from './dom'
import { findWidgetInstance } from './layout'
import { createLayoutToolbar, isLayoutDragging, startLayoutEdit, stopLayoutEdit } from './layoutEdit'
import { createSetupTabList, type SetupTabList } from './setupTabs'
import {
  WIDGET_LABELS,
  WIDGET_STYLE_SECTIONS,
  applySetupWidgetStyles,
  selectedStyleSections,
  type SetupSelection,
  type SetupStyleControls,
  type SetupStyleState,
  type WidgetSectionType,
  type WidgetStyleSection
} from './setupStyleControls'
import type { Settings } from './types'

export type SetupFullscreenUiState = {
  activeStyleTab: WidgetSectionType | 'global'
  layoutCollapsed: boolean
}

export type SetupFullscreenOptions = {
  settings: Settings
  draftLayout: Settings
  selection: SetupSelection
  stepIndex: number
  stepCount: number
  overlay: HTMLElement
  styleState: SetupStyleState
  styleControls: SetupStyleControls
  ui: SetupFullscreenUiState
  isSaving: () => boolean
  setSaving: (value: boolean) => void
  applyDraftLayout: () => void
  onBack: () => void
  onFinish: () => Promise<void>
  onSkip: (button: HTMLButtonElement) => Promise<void>
}

/**
 * Shows the real homepage full screen with the draft background and layout
 * editor, then returns a function that tears the editor down and restores the
 * modal. Unselected widgets are detached while the editor is open.
 */
export function enterSetupFullscreen(options: SetupFullscreenOptions): () => void {
  const {
    settings,
    draftLayout,
    selection,
    styleState,
    styleControls,
    ui,
    overlay
  } = options

  const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null

  const topbar = document.createElement('div')
  topbar.className = 'setup-fullscreen-topbar'

  const topbarLeft = document.createElement('div')
  topbarLeft.className = 'setup-fullscreen-topbar-left'

  const backFullBtn = document.createElement('button')
  backFullBtn.type = 'button'
  backFullBtn.className = 'setup-btn setup-fullscreen-back'
  backFullBtn.textContent = '← Back'
  backFullBtn.title = 'Back to background & theme (Esc)'

  const stepLabel = document.createElement('span')
  stepLabel.className = 'setup-fullscreen-step'
  stepLabel.textContent = `Step ${options.stepIndex + 1} of ${options.stepCount} · Arrange & finish`

  const styleToggle = document.createElement('button')
  styleToggle.type = 'button'
  styleToggle.className = 'setup-style-toggle'
  styleToggle.textContent = '🎨 Styles'
  styleToggle.setAttribute('aria-expanded', 'false')
  styleToggle.setAttribute('aria-controls', 'setup-style-panel')

  topbarLeft.append(backFullBtn, stepLabel, styleToggle)

  const topbarRight = document.createElement('div')
  topbarRight.className = 'setup-fullscreen-topbar-right'

  const skipFullBtn = document.createElement('button')
  skipFullBtn.type = 'button'
  skipFullBtn.className = 'setup-btn setup-btn-ghost setup-fullscreen-skip'
  skipFullBtn.textContent = 'Skip without saving'

  const finishBtn = document.createElement('button')
  finishBtn.type = 'button'
  finishBtn.className = 'setup-btn setup-btn-primary setup-fullscreen-finish'
  finishBtn.textContent = 'Finish'

  topbarRight.append(skipFullBtn, finishBtn)
  topbar.append(topbarLeft, topbarRight)

  const layoutHost = document.createElement('div')
  layoutHost.className = 'setup-layout-toolbar'

  const layoutToggle = document.createElement('button')
  layoutToggle.type = 'button'
  layoutToggle.className = 'setup-layout-toolbar-toggle'
  layoutToggle.setAttribute('aria-controls', 'setup-layout-toolbar-body')
  const layoutToggleLabel = document.createElement('span')
  layoutToggleLabel.textContent = 'Layout tools'
  const layoutToggleChevron = document.createElement('span')
  layoutToggleChevron.className = 'setup-layout-toolbar-chevron'
  layoutToggleChevron.textContent = '▾'
  layoutToggle.append(layoutToggleLabel, layoutToggleChevron)

  const layoutBody = document.createElement('div')
  layoutBody.className = 'setup-layout-toolbar-body'
  layoutBody.id = 'setup-layout-toolbar-body'
  const hint = document.createElement('div')
  hint.className = 'setup-layout-hint'
  hint.textContent = 'Select a widget to style it · Drag handles to move · Corners resize · Shift locks aspect · Alt bypasses snapping'
  layoutBody.append(hint, createLayoutToolbar())
  layoutHost.append(layoutToggle, layoutBody)

  const syncLayoutCollapsed = (): void => {
    const collapsed = ui.layoutCollapsed
    layoutHost.classList.toggle('collapsed', collapsed)
    layoutBody.hidden = collapsed
    layoutToggle.setAttribute('aria-expanded', String(!collapsed))
    layoutToggle.setAttribute('aria-label', collapsed ? 'Show layout tools' : 'Hide layout tools')
  }
  layoutToggle.addEventListener('click', () => {
    ui.layoutCollapsed = !ui.layoutCollapsed
    syncLayoutCollapsed()
  })
  syncLayoutCollapsed()

  const stylePanel = document.createElement('aside')
  stylePanel.className = 'setup-style-panel'
  stylePanel.id = 'setup-style-panel'
  stylePanel.setAttribute('aria-label', 'Widget styles')
  const stylePanelHeader = document.createElement('div')
  stylePanelHeader.className = 'setup-style-panel-header'
  const stylePanelTitle = document.createElement('div')
  stylePanelTitle.className = 'setup-style-panel-title'
  stylePanelTitle.textContent = 'Widget styles'
  const stylePanelClose = document.createElement('button')
  stylePanelClose.type = 'button'
  stylePanelClose.className = 'setup-style-panel-close'
  stylePanelClose.textContent = '✕'
  stylePanelClose.setAttribute('aria-label', 'Hide styles panel')
  stylePanelHeader.append(stylePanelTitle, stylePanelClose)

  const styleTabs = document.createElement('div')
  styleTabs.className = 'setup-style-tabs'
  const styleBody = document.createElement('div')
  styleBody.className = 'setup-style-panel-body'
  stylePanel.append(stylePanelHeader, styleTabs, styleBody)

  const selectedForTabs = selectedStyleSections(selection, settings)
  const styleTabItems: { id: WidgetSectionType | 'global'; label: string }[] = [
    ...selectedForTabs.map(section => ({ id: section.type, label: WIDGET_LABELS[section.type] })),
    { id: 'global', label: 'Style & layout' }
  ]
  if (!styleTabItems.some(item => item.id === ui.activeStyleTab)) {
    ui.activeStyleTab = selectedForTabs[0]?.type ?? 'global'
  }

  let styleTabList: SetupTabList | null = null
  const renderFullscreenStyleTab = (): void => {
    const activeId = ui.activeStyleTab
    const section = WIDGET_STYLE_SECTIONS.find(item => item.type === activeId)
    stylePanelTitle.textContent =
      activeId === 'global' ? 'Style & layout' : (section?.title ?? 'Widget styles')
    styleTabList?.sync(activeId)
    styleBody.replaceChildren()
    styleBody.scrollTop = 0
    if (activeId === 'global') {
      styleControls.renderGlobalStyleControls(styleBody)
      return
    }
    if (section) styleControls.renderWidgetStyleControls(section, styleBody)
  }
  styleTabList = createSetupTabList({
    container: styleTabs,
    panel: styleBody,
    items: styleTabItems,
    tabClassName: 'setup-style-tab',
    idPrefix: 'setup-style-tab',
    panelId: 'setup-style-pane',
    dataKey: 'styleTab',
    onActivate: (id) => {
      const item = styleTabItems.find(entry => entry.id === id)
      if (!item) return
      ui.activeStyleTab = item.id
      renderFullscreenStyleTab()
    }
  })

  let stylePanelOpen = false
  const syncStylePanel = (): void => {
    stylePanel.hidden = !stylePanelOpen
    styleToggle.setAttribute('aria-expanded', String(stylePanelOpen))
    styleToggle.classList.toggle('active', stylePanelOpen)
  }
  styleToggle.addEventListener('click', () => {
    stylePanelOpen = !stylePanelOpen
    syncStylePanel()
  })
  stylePanelClose.addEventListener('click', () => {
    stylePanelOpen = false
    syncStylePanel()
  })
  renderFullscreenStyleTab()
  syncStylePanel()

  let selectedStyleSection: WidgetStyleSection | null = null
  let fullscreenDragging = false
  const syncSelectedWidgetStyle = (
    targets: { kind: string; id: string }[],
    openPanel: boolean
  ): void => {
    const target = targets.length === 1 ? targets[0] : undefined
    if (!target || target.kind !== 'widget') {
      selectedStyleSection = null
      stylePanelOpen = false
      syncStylePanel()
      return
    }
    const inst = findWidgetInstance(settings, target.id)
    const section = WIDGET_STYLE_SECTIONS.find(item => item.type === inst?.type) ?? null
    if (!section || !selection[section.type]) {
      selectedStyleSection = null
      stylePanelOpen = false
      syncStylePanel()
      return
    }
    selectedStyleSection = section
    if (openPanel) {
      ui.activeStyleTab = section.type
      renderFullscreenStyleTab()
      stylePanelOpen = true
      syncStylePanel()
    }
  }

  function isSelectedType(type: string): boolean {
    if (type === 'clock' || type === 'search' || type === 'bookmarks') {
      return selection[type]
    }
    return true
  }

  const detached: { placeholder: Comment; el: HTMLElement }[] = []
  function hideUnselectedWidgets(): void {
    for (const inst of settings.widgets || []) {
      if (isSelectedType(inst.type)) continue
      const el = widgetBox(inst.instanceId)
      if (!el || !el.parentNode) continue
      const placeholder = document.createComment('setup-hidden-widget')
      el.parentNode.insertBefore(placeholder, el)
      el.remove()
      detached.push({ placeholder, el })
    }
  }
  function restoreDetachedWidgets(): void {
    while (detached.length) {
      const item = detached.pop()
      if (!item) continue
      const parent = item.placeholder.parentNode
      if (parent) parent.insertBefore(item.el, item.placeholder)
      else document.getElementById('widgets')?.append(item.el)
      item.placeholder.remove()
    }
  }

  const goBack = (): void => {
    options.onBack()
  }
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return
    // An active drag/resize consumes the first Escape in the layout editor.
    if (isLayoutDragging()) return
    event.preventDefault()
    goBack()
  }

  const syncTopbarOffset = (): void => {
    const bottom = Math.ceil(topbar.getBoundingClientRect().bottom)
    document.body.style.setProperty('--setup-topbar-bottom', `${bottom}px`)
  }
  const topbarObserver = new ResizeObserver(syncTopbarOffset)

  let exited = false
  function exit(): void {
    if (exited) return
    exited = true
    stopLayoutEdit()
    restoreDetachedWidgets()
    options.applyDraftLayout()
    topbarObserver.disconnect()
    document.body.style.removeProperty('--setup-topbar-bottom')
    topbar.remove()
    layoutHost.remove()
    stylePanel.remove()
    document.removeEventListener('keydown', onKeyDown)
    document.body.classList.remove('setup-fullscreen-preview')
    document.body.append(overlay)
    syncBackgroundPlayback()
    trigger?.focus({ preventScroll: true })
  }

  backFullBtn.addEventListener('click', goBack)
  finishBtn.addEventListener('click', () => {
    if (options.isSaving()) return
    options.setSaving(true)
    finishBtn.disabled = true
    void options.onFinish().catch(() => {
      options.setSaving(false)
      finishBtn.disabled = false
    })
  })
  skipFullBtn.addEventListener('click', () => {
    if (options.isSaving()) return
    void options.onSkip(skipFullBtn)
  })

  document.body.classList.add('setup-fullscreen-preview')
  overlay.remove()
  document.body.append(topbar, stylePanel, layoutHost)
  topbarObserver.observe(topbar)
  syncTopbarOffset()
  document.addEventListener('keydown', onKeyDown)
  applySetupWidgetStyles(styleState, settings, true)
  hideUnselectedWidgets()
  options.applyDraftLayout()
  startLayoutEdit({
    getDraft: () => draftLayout,
    preview: options.applyDraftLayout,
    onSelectionChange: (targets) => {
      syncSelectedWidgetStyle(targets, !fullscreenDragging)
    },
    onDragChange: (dragging, moved) => {
      if (dragging) {
        fullscreenDragging = true
        stylePanelOpen = false
        syncStylePanel()
        return
      }
      const wasDragging = fullscreenDragging
      fullscreenDragging = false
      if (wasDragging && !moved && selectedStyleSection) {
        ui.activeStyleTab = selectedStyleSection.type
        renderFullscreenStyleTab()
        stylePanelOpen = true
        syncStylePanel()
      }
    }
  })
  void applyBackground(styleState.background)
  syncBackgroundPlayback()
  finishBtn.focus({ preventScroll: true })

  return exit
}
