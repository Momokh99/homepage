import { loadSettings, saveSettings } from '~~/core/storage'
import { getWidget } from '~~/core/registry'
import { applyBackground } from '~~/core/theme'
import { applyGroupLayout, applyWidgetLayout, defaultWidgetPosition, setWidgetGap } from '~~/core/layout'
import { mountSettings, openPanelWithDraft as openPanel } from '~~/core/settings'
import { mountSetupWizard } from '~~/core/setupWizard'
import { applyWidgetCSS } from '~~/core/customCSS'
import { applyWidgetStyle } from '~~/core/widgetStyle'
import { isRecord } from '~~/core/config'
import type { Settings, WidgetInstance } from '~~/core/types'

function seedSettings(settings: Settings): void {
  settings.background ??= { type: 'color', value: 'hsl(220 15% 15%)' }
  settings.widgets ??= [
    { instanceId: 'clock-1', type: 'clock', config: { ...defaultWidgetPosition('clock') } },
    { instanceId: 'search-1', type: 'search', config: { ...defaultWidgetPosition('search') } },
    { instanceId: 'bookmarks-1', type: 'bookmarks', config: { ...defaultWidgetPosition('bookmarks') } }
  ]
  settings.groups ??= {}
  settings.initialized = true
}

;(async () => {
  const settings = await loadSettings()
  const isFirstRun = !settings.initialized

  if (isFirstRun) {
    seedSettings(settings)
    await saveSettings(settings)
  }

  await applyBackground(settings.background)
  setWidgetGap(settings.widgetGap ?? 32)

  const container = document.createElement('div')
  container.id = 'widgets'
  document.body.append(container)

  const groupContainers: Record<string, HTMLElement> = {}
  for (const [name, g] of Object.entries(settings.groups || {})) {
    const gc = document.createElement('div')
    gc.className = 'widget-group'
    gc.dataset.group = name
    applyGroupLayout(gc, g)
    container.append(gc)
    groupContainers[name] = gc
  }

  const ungrouped: WidgetInstance[] = []
  const grouped: WidgetInstance[] = []
  for (const instance of settings.widgets || []) {
    const wg = instance.config?.group
    if (wg && groupContainers[wg]) {
      grouped.push(instance)
    } else {
      ungrouped.push(instance)
    }
  }

  function mount(
    parent: HTMLElement,
    instance: WidgetInstance,
    index: number,
    total: number,
    extraClass?: string
  ): HTMLDivElement | null {
    const widget = getWidget(instance.type)
    if (!widget) return null

    const box = document.createElement('div')
    box.className = extraClass ? 'widget ' + extraClass : 'widget'
    box.dataset.type = instance.type
    box.dataset.instanceId = instance.instanceId
    applyWidgetLayout(box, instance.config, index, total)
    applyWidgetStyle(box, settings.widgetStyle, instance.config?.style)
    parent.append(box)
    widget.render(box, instance.config ?? {})
    applyWidgetCSS(instance.instanceId, instance.config?.customCSS)
    return box
  }

  ungrouped.forEach((instance, idx) => {
    mount(container, instance, idx, ungrouped.length)
  })

  for (const instance of grouped) {
    const groupName = instance.config?.group
    const parent = groupName ? groupContainers[groupName] : undefined
    if (parent) mount(parent, instance, 0, 1, 'widget-grouped')
  }

  mountSettings()

  if (isFirstRun && !settings.setupComplete) {
    mountSetupWizard(settings)
  }

  const params = new URLSearchParams(location.search)
  if (params.get('settings') === 'open') {
    history.replaceState(null, '', location.pathname)
    openPanel()
  }

  browser.runtime.onMessage.addListener((msg: unknown) => {
    if (isRecord(msg) && msg.action === 'openSettings') openPanel()
  })
})()
