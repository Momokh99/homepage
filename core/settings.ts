import { loadSettings, parseSettings, saveSettings } from './storage'
import { applyBackground, syncBackgroundPlayback } from './theme'
import { applyGroupLayout, relayoutWidget, setWidgetGap } from './layout'
import { getWidget } from './registry'
import { applyWidgetCSS } from './customCSS'
import { renderSchemaForm } from './schemaForm'
import { mountWidgetManager } from './widgetManager'
import { refreshLayoutEdit, startLayoutEdit, stopLayoutEdit } from './layoutEdit'
import { applyWidgetStyle, setWidgetStyleField } from './widgetStyle'
import { renderWidgetStyleForm } from './styleForm'
import { renderStylePresets } from './stylePresets'
import { renderBackgroundControls } from './backgroundControls'
import { createPreviewResources } from './previewUrls'
import type { GroupConfig, Settings, WidgetInstance, WidgetStyle } from './types'

let panel: HTMLElement | null = null
let content: HTMLElement | null = null
let draft: Settings | null = null
let originalSettings: Settings | null = null

const previews = createPreviewResources()

function ensureContent(): HTMLElement {
  if (!content) throw new Error('Settings panel is not mounted')
  return content
}

function renderAppearance(): void {
  const view = ensureContent()
  const activeDraft = draft
  if (!activeDraft) return
  stopLayoutEdit()

  previews.begin()
  view.innerHTML = ''

  renderBackgroundControls(view, (activeDraft.background ??= {}), {
    previews,
    apply: () => applyBackground(activeDraft.background),
    rerender: renderAppearance,
    allowRemoveVideo: true
  })

  // Widget layout gap
  const layoutSection = document.createElement('div')
  layoutSection.className = 'widget-style-section'

  const layoutTitle = document.createElement('div')
  layoutTitle.className = 'wm-form-section-title'
  layoutTitle.textContent = 'Layout'
  layoutSection.append(layoutTitle)

  const gapForm = renderSchemaForm(
    [{ key: 'widgetGap', label: 'Widget gap (px)', type: 'range', min: 0, max: 160, step: 4 }],
    { widgetGap: activeDraft.widgetGap ?? 32 },
    (_key, val) => {
      activeDraft.widgetGap = Number(val)
      setWidgetGap(activeDraft.widgetGap)
    }
  )
  layoutSection.append(gapForm)
  view.append(layoutSection)

  // Global widget typography / scale
  const styleSection = document.createElement('div')
  styleSection.className = 'widget-style-section'

  const styleTitle = document.createElement('div')
  styleTitle.className = 'wm-form-section-title'
  styleTitle.textContent = 'Widget Style'
  styleSection.append(styleTitle)

  const presets = renderStylePresets(activeDraft.widgetStyle, (style) => {
    const color = activeDraft.widgetStyle?.color
    const next: WidgetStyle = { ...style }
    if (color !== undefined) next.color = color
    activeDraft.widgetStyle = next
    applyAllWidgetStyles()
  })
  styleSection.append(presets)

  const styleForm = renderWidgetStyleForm(activeDraft.widgetStyle, (key, val) => {
    activeDraft.widgetStyle ??= {}
    if (key === 'color' && val === undefined) delete activeDraft.widgetStyle.color
    else setWidgetStyleField(activeDraft.widgetStyle, key, val)
    applyAllWidgetStyles()
  }, undefined, { background: activeDraft.background })
  styleSection.append(styleForm)
  view.append(styleSection)
}

function applyAllWidgetStyles(): void {
  for (const instance of draft?.widgets || []) {
    const box = document.querySelector<HTMLElement>(
      '.widget[data-instance-id="' + CSS.escape(instance.instanceId) + '"]'
    )
    if (box) applyWidgetStyle(box, draft?.widgetStyle, instance.config?.style)
  }
}

const LAYOUT_KEYS = new Set(['group', 'positionX', 'positionY', 'width', 'height', 'margin'])

/**
 * Applies a draft layout change to the live page without persisting.
 */
function previewLayoutAll(): void {
  if (!draft) return
  for (const instance of draft.widgets || []) {
    const box = document.querySelector<HTMLElement>(
      '.widget[data-instance-id="' + CSS.escape(instance.instanceId) + '"]'
    )
    if (box) relayoutWidget(box, instance.config)
  }
  for (const [name, g] of Object.entries(draft.groups || {})) {
    const gc = document.querySelector<HTMLElement>(
      '.widget-group[data-group="' + CSS.escape(name) + '"]'
    )
    if (gc) applyGroupLayout(gc, g)
  }
}

function previewDraft(
  instance?: WidgetInstance,
  groupName?: string,
  changedKey?: string
): void {
  if (!instance && groupName != null) {
    const groupConfig: GroupConfig | undefined = draft?.groups?.[groupName]
    const gc = document.querySelector<HTMLElement>(
      '.widget-group[data-group="' + CSS.escape(groupName) + '"]'
    )
    if (gc) applyGroupLayout(gc, groupConfig)
    refreshLayoutEdit()
    return
  }
  if (!instance) return
  const box = document.querySelector<HTMLElement>(
    '.widget[data-instance-id="' + CSS.escape(instance.instanceId) + '"]'
  )
  if (!box) return
  if (changedKey === 'customCSS') {
    applyWidgetCSS(instance.instanceId, instance.config?.customCSS)
    refreshLayoutEdit()
    return
  }
  if (changedKey === 'style') {
    applyWidgetStyle(box, draft?.widgetStyle, instance.config?.style)
    refreshLayoutEdit()
    return
  }
  if (changedKey === 'group') {
    const g = instance.config?.group
    const gc = g
      ? document.querySelector<HTMLElement>(
          '.widget-group[data-group="' + CSS.escape(g) + '"]'
        )
      : null
    const parent = gc || document.getElementById('widgets')
    if (parent) {
      parent.append(box)
      box.classList.toggle('widget-grouped', !!gc)
    }
    relayoutWidget(box, instance.config)
    refreshLayoutEdit()
    return
  }
  if (changedKey == null || LAYOUT_KEYS.has(changedKey)) {
    relayoutWidget(box, instance.config)
    refreshLayoutEdit()
    return
  }
  const def = getWidget(instance.type)
  if (!def) return
  applyWidgetStyle(box, draft?.widgetStyle, instance.config?.style)
  box.replaceChildren()
  def.render(box, instance.config ?? {})
  relayoutWidget(box, instance.config)
  refreshLayoutEdit()
}

function revertDraft(): void {
  if (!originalSettings) return
  void applyBackground(originalSettings.background)
  setWidgetGap(originalSettings.widgetGap ?? 32)
  for (const [name, g] of Object.entries(originalSettings.groups || {})) {
    const gc = document.querySelector<HTMLElement>(
      '.widget-group[data-group="' + CSS.escape(name) + '"]'
    )
    if (gc) applyGroupLayout(gc, g)
  }
  const instances = originalSettings.widgets || []
  for (const el of document.querySelectorAll<HTMLElement>('.widget[data-instance-id]')) {
    const box = el
    const inst = instances.find(w => w.instanceId === box.dataset.instanceId)
    if (!inst) continue
    applyWidgetStyle(box, originalSettings.widgetStyle, inst.config?.style)
    const def = getWidget(inst.type)
    if (def) {
      box.replaceChildren()
      def.render(box, inst.config ?? {})
    }
    applyWidgetCSS(inst.instanceId, inst.config?.customCSS)
    relayoutWidget(box, inst.config)
  }
}

function renderWidgets(): void {
  const view = ensureContent()
  if (!draft) return
  view.innerHTML = ''
  startLayoutEdit({
    getDraft: () => draft,
    preview: previewLayoutAll
  })
  mountWidgetManager(view, draft, previewDraft)
  refreshLayoutEdit()
}

const tabRenderers: Record<string, () => void> = {
  Appearance: renderAppearance,
  Widgets: renderWidgets
}

function renderActiveTab(): void {
  tabRenderers[activeTab]?.()
}

function exportSettings(): void {
  const json = JSON.stringify(draft, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'homepage-settings.json'
  a.click()
  URL.revokeObjectURL(url)
}

function importSettings(): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.json'
  input.addEventListener('change', async () => {
    const file = input.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      const data: unknown = JSON.parse(text)
      if (typeof data !== 'object' || data === null) throw new Error('Invalid')
      const candidate = parseSettings(data)
      if (!candidate.background || !Array.isArray(candidate.widgets)) {
        throw new Error('Missing fields')
      }
      await saveSettings(candidate)
      location.reload()
    } catch (e) {
      alert('Invalid settings file: ' + (e instanceof Error ? e.message : String(e)))
    }
  })
  input.click()
}

let activeTab = 'Appearance'

export function openPanel(): void {
  panel?.classList.add('open')
  syncBackgroundPlayback()
}

export function closePanel(): void {
  stopLayoutEdit()
  revertDraft()
  previews.dispose()
  draft = null
  panel?.classList.remove('open')
  syncBackgroundPlayback()
}

export function mountSettings(): void {
  panel = document.createElement('div')
  panel.className = 'settings-panel'

  // Header
  const header = document.createElement('div')
  header.className = 'settings-header'
  header.textContent = 'Settings'

  const closeBtn = document.createElement('button')
  closeBtn.className = 'settings-close'
  closeBtn.textContent = '✕'
  closeBtn.addEventListener('click', closePanel)
  header.append(closeBtn)

  // Tabs
  const tabs = document.createElement('div')
  tabs.className = 'settings-tabs'

  const tabNames = ['Appearance', 'Widgets']

  content = document.createElement('div')
  content.className = 'settings-content'

  for (const name of tabNames) {
    const tab = document.createElement('button')
    tab.className = 'settings-tab' + (name === activeTab ? ' active' : '')
    tab.textContent = name
    tab.addEventListener('click', () => {
      activeTab = name
      tabs.querySelectorAll('.settings-tab').forEach(t =>
        t.classList.toggle('active', t.textContent === name))
      renderActiveTab()
    })
    tabs.append(tab)
  }

  // Footer with Export, Import, Save buttons
  const footer = document.createElement('div')
  footer.className = 'settings-footer'

  const exportBtn = document.createElement('button')
  exportBtn.className = 'settings-save'
  exportBtn.textContent = 'Export'
  exportBtn.addEventListener('click', exportSettings)

  const importBtn = document.createElement('button')
  importBtn.className = 'settings-save'
  importBtn.textContent = 'Import'
  importBtn.addEventListener('click', importSettings)

  const saveBtn = document.createElement('button')
  saveBtn.className = 'settings-save'
  saveBtn.textContent = 'Save'
  saveBtn.addEventListener('click', async () => {
    stopLayoutEdit()
    if (draft) {
      await saveSettings(draft)
    }
    location.reload()
  })
  footer.append(exportBtn, importBtn, saveBtn)

  panel.append(header, tabs, content, footer)
  document.body.append(panel)
}

export function openPanelWithDraft(): void {
  void loadSettings().then(settings => {
    originalSettings = structuredClone(settings)
    draft = structuredClone(settings)
    activeTab = 'Appearance'
    panel?.querySelectorAll('.settings-tab').forEach(t =>
      t.classList.toggle('active', t.textContent === activeTab))
    renderActiveTab()
    openPanel()
  })
}
