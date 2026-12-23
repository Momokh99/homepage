import { getWidget, registry } from './registry'
import { renderSchemaForm } from './schemaForm'
import { currentCSSForWidget } from './customCSS'
import { renderWidgetStyleForm } from './styleForm'
import { setWidgetStyleField } from './widgetStyle'
import {
  applyAnchor,
  createLayoutToolbar,
  recordLayoutSnapshot,
  syncLayoutControls,
  updateLayoutValue
} from './layoutEdit'
import type { Anchor, LayoutKey } from './layoutEdit'
import type { Field, RegisteredWidget, Settings, WidgetInstance } from './types'

let expandedId: string | null = null

type DraftChangeHandler = (
  instance?: WidgetInstance,
  groupName?: string,
  changedKey?: string
) => void

type LayoutKind = 'widget' | 'group'

type LayoutFieldSpec = {
  key: LayoutKey
  label: string
  min: number
  max: number
  step: number
  fallback: number
  unit: string
  clearable?: boolean
}

export function createLayoutField(
  kind: LayoutKind,
  id: string,
  spec: LayoutFieldSpec
): HTMLDivElement {
  const row = document.createElement('div')
  row.className = 'schema-row layout-row'

  const label = document.createElement('span')
  label.className = 'schema-label'
  label.textContent = spec.label

  const controls = document.createElement('div')
  controls.className = 'layout-row-controls'

  const range = document.createElement('input')
  range.type = 'range'
  range.className = 'layout-range'
  range.min = String(spec.min)
  range.max = String(spec.max)
  range.step = String(spec.step)
  range.value = String(spec.fallback)
  range.dataset.layoutKey = spec.key
  range.dataset.layoutKind = kind
  range.dataset.layoutId = id
  range.dataset.layoutRole = 'range'
  range.dataset.layoutFallback = String(spec.fallback)
  range.setAttribute('aria-label', spec.label)
  range.addEventListener('input', () => {
    const value = Number(range.value)
    if (!Number.isFinite(value)) return
    if (spec.key === 'height' && value === 0) {
      updateLayoutValue(kind, id, spec.key, null, { record: false })
    } else {
      updateLayoutValue(kind, id, spec.key, value, { record: false })
    }
  })
  range.addEventListener('change', () => {
    recordLayoutSnapshot(id + ':' + spec.key)
  })

  const number = document.createElement('input')
  number.type = 'number'
  number.className = 'layout-number'
  number.min = String(spec.min)
  number.max = String(spec.max)
  number.step = spec.step < 1 ? '0.1' : '1'
  number.placeholder = 'Auto'
  number.dataset.layoutKey = spec.key
  number.dataset.layoutKind = kind
  number.dataset.layoutId = id
  number.dataset.layoutRole = 'number'
  number.setAttribute('aria-label', spec.label + ' value')
  number.addEventListener('input', () => {
    const raw = number.value.trim()
    if (raw === '') {
      updateLayoutValue(kind, id, spec.key, null, { record: false })
      return
    }
    const value = Number(raw)
    if (!Number.isFinite(value) || value < 0) return
    if (spec.key === 'height' && value === 0) {
      updateLayoutValue(kind, id, spec.key, null, { record: false })
    } else {
      updateLayoutValue(kind, id, spec.key, value, { record: false })
    }
  })
  number.addEventListener('change', () => {
    const raw = number.value.trim()
    if (raw === '') {
      updateLayoutValue(kind, id, spec.key, null, { record: true })
      return
    }
    const value = Number(raw)
    if (!Number.isFinite(value)) return
    const clamped = Math.min(spec.max, Math.max(spec.min, value))
    updateLayoutValue(kind, id, spec.key, clamped, { record: true })
    syncLayoutControls()
  })
  number.addEventListener('blur', () => syncLayoutControls())

  const unit = document.createElement('span')
  unit.className = 'layout-unit'
  unit.textContent = spec.unit

  controls.append(range, number, unit)

  if (spec.clearable) {
    const clear = document.createElement('button')
    clear.type = 'button'
    clear.className = 'layout-clear-btn'
    clear.textContent = 'Auto'
    clear.title = 'Clear ' + spec.label.toLowerCase()
    clear.addEventListener('click', () => {
      updateLayoutValue(kind, id, spec.key, null, { record: true })
    })
    controls.append(clear)
  }

  row.append(label, controls)
  return row
}

const LAYOUT_ANCHORS: { anchor: Anchor; label: string }[] = [
  { anchor: 'top-left', label: 'Top left' },
  { anchor: 'top-center', label: 'Top center' },
  { anchor: 'top-right', label: 'Top right' },
  { anchor: 'middle-left', label: 'Middle left' },
  { anchor: 'middle-center', label: 'Center' },
  { anchor: 'middle-right', label: 'Middle right' },
  { anchor: 'bottom-left', label: 'Bottom left' },
  { anchor: 'bottom-center', label: 'Bottom center' },
  { anchor: 'bottom-right', label: 'Bottom right' }
]

export function createLayoutAlignGrid(kind: LayoutKind, id: string): HTMLElement {
  const grid = document.createElement('div')
  grid.className = 'layout-align-grid'
  grid.setAttribute('role', 'group')
  grid.setAttribute('aria-label', 'Align to viewport')
  for (const item of LAYOUT_ANCHORS) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'layout-align-cell'
    btn.dataset.layoutAnchor = item.anchor
    btn.title = item.label
    btn.setAttribute('aria-label', item.label)
    btn.textContent = '·'
    btn.addEventListener('click', () => applyAnchor(kind, id, item.anchor))
    grid.append(btn)
  }
  return grid
}

function createLayoutAutoButton(
  kind: LayoutKind,
  id: string,
  label: string
): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'layout-clear-btn layout-auto-btn'
  btn.textContent = label
  btn.addEventListener('click', () => {
    if (kind === 'group') {
      updateLayoutValue('group', id, 'positionX', null, { record: false })
      updateLayoutValue('group', id, 'positionY', null, { record: true })
    } else {
      updateLayoutValue('widget', id, 'positionX', null, { record: false })
      updateLayoutValue('widget', id, 'positionY', null, { record: true })
    }
  })
  return btn
}

/**
 * Merged view of a widget's effective config, so form controls show the
 * value that will actually be used rather than falling back to the
 * schema minimum.
 */
function formValues(
  def: RegisteredWidget,
  instance: WidgetInstance
): Record<string, unknown> {
  return { ...(def.defaults || {}), ...(instance.config || {}) }
}

function renderGroups(
  content: HTMLElement,
  draft: Settings,
  onChange: DraftChangeHandler,
  onRerender: () => void
): void {
  const groups = (draft.groups ??= {})
  const names = Object.keys(groups)

  const section = document.createElement('div')
  section.className = 'wm-section'

  const title = document.createElement('div')
  title.className = 'wm-section-title'
  title.textContent = 'Groups'
  section.append(title)

  if (names.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'wm-groups-empty'
    empty.textContent = 'No groups yet. Create a group to move multiple widgets together.'
    section.append(empty)
  }

  for (const name of names) {
    const g = groups[name]
    if (!g) continue
    const card = document.createElement('div')
    card.className = 'wm-group-card'

    const header = document.createElement('div')
    header.className = 'wm-group-card-header'

    const nameInput = document.createElement('input')
    nameInput.type = 'text'
    nameInput.value = name
    nameInput.className = 'wm-group-name-input'
    nameInput.addEventListener('change', () => {
      const newName = nameInput.value.trim()
      if (!newName || newName === name) {
        nameInput.value = name
        return
      }
      if (groups[newName]) {
        nameInput.value = name
        return
      }
      groups[newName] = g
      delete groups[name]
      for (const w of draft.widgets || []) {
        if (w.config?.group === name) w.config.group = newName
      }
      onChange()
      onRerender()
    })

    const del = document.createElement('button')
    del.className = 'wm-group-del'
    del.textContent = 'Delete'
    del.addEventListener('click', () => {
      delete groups[name]
      for (const w of draft.widgets || []) {
        if (w.config?.group === name) w.config.group = ''
      }
      onChange()
      onRerender()
    })

    header.append(nameInput, del)

    const sliders = document.createElement('div')
    sliders.className = 'wm-group-sliders'
    sliders.append(
      createLayoutField('group', name, {
        key: 'positionX',
        label: 'X Position',
        min: 0,
        max: 100,
        step: 1,
        fallback: 50,
        unit: '%'
      }),
      createLayoutField('group', name, {
        key: 'positionY',
        label: 'Y Position',
        min: 0,
        max: 100,
        step: 1,
        fallback: 50,
        unit: '%'
      })
    )

    const tools = document.createElement('div')
    tools.className = 'wm-group-tools'
    tools.append(createLayoutAlignGrid('group', name), createLayoutAutoButton('group', name, 'Auto'))
    const ungroup = document.createElement('button')
    ungroup.type = 'button'
    ungroup.className = 'wm-group-ungroup'
    ungroup.textContent = 'Ungroup'
    ungroup.addEventListener('click', () => {
      for (const w of draft.widgets || []) {
        if (w.config?.group !== name) continue
        w.config.group = ''
        onChange(w, undefined, 'group')
      }
      onRerender()
    })
    tools.append(ungroup)

    const members = (draft.widgets || []).filter(w => w.config?.group === name)
    const count = document.createElement('div')
    count.className = 'wm-group-count'
    count.textContent = members.length ? `${members.length} widget${members.length > 1 ? 's' : ''}` : 'No widgets assigned'

    card.append(header, sliders, count, tools)
    section.append(card)
  }

  const addRow = document.createElement('div')
  addRow.className = 'wm-group-add-row'
  const addInput = document.createElement('input')
  addInput.type = 'text'
  addInput.placeholder = 'New group name…'
  addInput.className = 'wm-group-add-input'
  const addBtn = document.createElement('button')
  addBtn.className = 'wm-group-add-btn'
  addBtn.textContent = '+ Add'
  addBtn.addEventListener('click', () => {
    const name = addInput.value.trim()
    if (!name || groups[name]) return
    groups[name] = { positionX: 50, positionY: 50 }
    addInput.value = ''
    onChange()
    onRerender()
  })
  addInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addBtn.click()
  })
  addRow.append(addInput, addBtn)
  section.append(addRow)

  content.append(section)
}

function renderList(
  content: HTMLElement,
  draft: Settings,
  onChange: DraftChangeHandler,
  onRerender: () => void
): void {
  const widgets = (draft.widgets ??= [])
  const groups = (draft.groups ??= {})
  const groupNames = Object.keys(groups)

  // Add widget dropdown
  const addBar = document.createElement('div')
  addBar.className = 'wm-add-bar'

  const select = document.createElement('select')
  select.className = 'wm-add-select'
  const placeholder = document.createElement('option')
  placeholder.textContent = '+ Add widget…'
  placeholder.disabled = true
  placeholder.selected = true
  select.append(placeholder)
  for (const def of Object.values(registry)) {
    const opt = document.createElement('option')
    opt.value = def.id
    opt.textContent = def.name
    select.append(opt)
  }
  select.addEventListener('change', () => {
    const type = select.value
    if (!type) return
    const id = type + '-' + Date.now()
    widgets.push({ instanceId: id, type, config: {} })
    select.selectedIndex = 0
    onChange()
    onRerender()
  })
  addBar.append(select)
  content.append(addBar)

  // Grouped widgets first
  for (const gName of groupNames) {
    const groupWidgets = widgets.filter(w => w.config?.group === gName)
    if (groupWidgets.length === 0) continue

    const groupSection = document.createElement('div')
    groupSection.className = 'wm-group-section'

    const groupLabel = document.createElement('div')
    groupLabel.className = 'wm-group-section-label'
    groupLabel.textContent = gName
    groupSection.append(groupLabel)

    for (const instance of groupWidgets) {
      groupSection.append(createWidgetRow(instance, draft, onChange, onRerender, true))
    }
    content.append(groupSection)
  }

  // Ungrouped widgets
  const ungrouped = widgets.filter(w => !w.config?.group || !groups[w.config.group])
  if (ungrouped.length > 0) {
    if (groupNames.length > 0) {
      const sep = document.createElement('div')
      sep.className = 'wm-separator'
      sep.textContent = 'Ungrouped'
      content.append(sep)
    }
    for (const instance of ungrouped) {
      content.append(createWidgetRow(instance, draft, onChange, onRerender, false))
    }
  }
}

function createWidgetRow(
  instance: WidgetInstance,
  draft: Settings,
  onChange: DraftChangeHandler,
  onRerender: () => void,
  isGrouped: boolean
): Node {
  const def = getWidget(instance.type)
  if (!def) return document.createDocumentFragment()

  const row = document.createElement('div')
  row.className = 'wm-row' + (isGrouped ? ' wm-row-grouped' : '')

  const header = document.createElement('div')
  header.className = 'wm-row-header'

  const name = document.createElement('span')
  name.className = 'wm-row-name'
  name.textContent = def.name

  header.append(name)

  const moveUp = document.createElement('button')
  moveUp.textContent = '▲'
  moveUp.addEventListener('click', (e) => {
    e.stopPropagation()
    const widgets = draft.widgets || []
    const i = widgets.findIndex(w => w.instanceId === instance.instanceId)
    const prev = widgets[i - 1]
    const current = widgets[i]
    if (i > 0 && prev && current) {
      widgets[i - 1] = current
      widgets[i] = prev
      onChange()
      onRerender()
    }
  })

  const moveDown = document.createElement('button')
  moveDown.textContent = '▼'
  moveDown.addEventListener('click', (e) => {
    e.stopPropagation()
    const widgets = draft.widgets || []
    const i = widgets.findIndex(w => w.instanceId === instance.instanceId)
    const current = widgets[i]
    const next = widgets[i + 1]
    if (i >= 0 && i < widgets.length - 1 && current && next) {
      widgets[i] = next
      widgets[i + 1] = current
      onChange()
      onRerender()
    }
  })

  const remove = document.createElement('button')
  remove.textContent = '✕'
  remove.addEventListener('click', (e) => {
    e.stopPropagation()
    draft.widgets = (draft.widgets || []).filter(w => w.instanceId !== instance.instanceId)
    onChange()
    onRerender()
  })

  header.append(moveUp, moveDown, remove)

  // Expandable form
  const formWrap = document.createElement('div')
  formWrap.className = 'wm-form'
  const isOpen = expandedId === instance.instanceId
  formWrap.style.display = isOpen ? 'block' : 'none'

  if (isOpen) {
    const isCurrentlyGrouped = !!instance.config?.group
    const groupNames = Object.keys(draft.groups || {})
    const values = formValues(def, instance)

    // Layout section
    const layoutSection = document.createElement('div')
    layoutSection.className = 'wm-form-section'

    const layoutTitle = document.createElement('div')
    layoutTitle.className = 'wm-form-section-title'
    layoutTitle.textContent = 'Layout'
    layoutSection.append(layoutTitle)

    if (groupNames.length > 0) {
      const groupSchema: Field[] = [
        { key: 'group', label: 'Group', type: 'select', options: ['(none)', ...groupNames] }
      ]
      const groupForm = renderSchemaForm(groupSchema, values, (key, val) => {
        const inst = (draft.widgets || []).find(w => w.instanceId === instance.instanceId)
        if (!inst) return
        inst.config ??= {}
        if (key === 'group') {
          inst.config.group = val === '(none)' || typeof val !== 'string' ? '' : val
        } else {
          inst.config[key] = val
        }
        onChange(inst, undefined, key)
        if (key === 'group') onRerender()
      })
      layoutSection.append(groupForm)
    }

    if (!isCurrentlyGrouped) {
      layoutSection.append(
        createLayoutField('widget', instance.instanceId, {
          key: 'positionX',
          label: 'X Position',
          min: 0,
          max: 100,
          step: 1,
          fallback: 50,
          unit: '%'
        }),
        createLayoutField('widget', instance.instanceId, {
          key: 'positionY',
          label: 'Y Position',
          min: 0,
          max: 100,
          step: 1,
          fallback: 50,
          unit: '%'
        })
      )
      const alignRow = document.createElement('div')
      alignRow.className = 'layout-align-row'
      alignRow.append(
        createLayoutAlignGrid('widget', instance.instanceId),
        createLayoutAutoButton('widget', instance.instanceId, 'Auto position')
      )
      layoutSection.append(alignRow)
    }

    const liveBox = document.querySelector<HTMLElement>(
      '.widget[data-instance-id="' + CSS.escape(instance.instanceId) + '"]'
    )
    let autoWidth = 200
    let autoHeight = 80
    if (liveBox) {
      autoWidth = Math.max(50, Math.min(1200, Math.round(liveBox.offsetWidth)))
      autoHeight = Math.max(0, Math.min(800, Math.round(liveBox.offsetHeight)))
    }
    layoutSection.append(
      createLayoutField('widget', instance.instanceId, {
        key: 'width',
        label: 'Width',
        min: 50,
        max: 1200,
        step: 10,
        fallback: autoWidth,
        unit: 'px',
        clearable: true
      }),
      createLayoutField('widget', instance.instanceId, {
        key: 'height',
        label: 'Height',
        min: 0,
        max: 800,
        step: 10,
        fallback: autoHeight,
        unit: 'px',
        clearable: true
      })
    )

    // Spacing section
    const spacingSection = document.createElement('div')
    spacingSection.className = 'wm-form-section'

    const spacingTitle = document.createElement('div')
    spacingTitle.className = 'wm-form-section-title'
    spacingTitle.textContent = 'Spacing'
    spacingSection.append(spacingTitle)

    const spacingSchema: Field[] = [
      { key: 'margin', label: 'Margin px', type: 'range', min: 0, max: 50, step: 2 }
    ]
    const spacingForm = renderSchemaForm(spacingSchema, values, (key, val) => {
      const inst = (draft.widgets || []).find(w => w.instanceId === instance.instanceId)
      if (inst) {
        inst.config ??= {}
        inst.config[key] = val
        onChange(inst, undefined, key)
      }
    })
    spacingSection.append(spacingForm)

    // Style section (overrides the global widget style in Appearance)
    const styleSection = document.createElement('div')
    styleSection.className = 'wm-form-section'

    const styleTitleRow = document.createElement('div')
    styleTitleRow.className = 'wm-form-section-title'
    styleTitleRow.textContent = 'Style'

    const hasOverrides = !!(instance.config?.style && Object.keys(instance.config.style).length > 0)
    if (hasOverrides) {
      const resetBtn = document.createElement('button')
      resetBtn.className = 'wm-style-reset'
      resetBtn.textContent = 'Reset to global'
      resetBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        const inst = (draft.widgets || []).find(w => w.instanceId === instance.instanceId)
        if (!inst) return
        if (inst.config) delete inst.config.style
        onChange(inst, undefined, 'style')
        onRerender()
      })
      styleTitleRow.append(resetBtn)
    }
    styleSection.append(styleTitleRow)

    const styleForm = renderWidgetStyleForm(instance.config?.style, (key, val) => {
      const inst = (draft.widgets || []).find(w => w.instanceId === instance.instanceId)
      if (inst) {
        inst.config ??= {}
        inst.config.style ??= {}
        if (key === 'color' && val === undefined) delete inst.config.style.color
        else setWidgetStyleField(inst.config.style, key, val)
        onChange(inst, undefined, 'style')
      }
    }, draft.widgetStyle, { background: draft.background })
    styleSection.append(styleForm)

    if (def.settingsSchema) {
      const widgetSection = document.createElement('div')
      widgetSection.className = 'wm-form-section'

      const widgetTitle = document.createElement('div')
      widgetTitle.className = 'wm-form-section-title'
      widgetTitle.textContent = def.name
      widgetSection.append(widgetTitle)

      const widgetForm = renderSchemaForm(def.settingsSchema, values, (key, val) => {
        const inst = (draft.widgets || []).find(w => w.instanceId === instance.instanceId)
        if (inst) {
          inst.config ??= {}
          inst.config[key] = val
          onChange(inst, undefined, key)
        }
      })
      widgetSection.append(widgetForm)

      const box = document.querySelector<HTMLElement>(
        '.widget[data-instance-id="' + CSS.escape(instance.instanceId) + '"]'
      )
      const cssValues = { ...values, customCSS: instance.config?.customCSS ?? currentCSSForWidget(box) }
      const cssSchema: Field[] = [
        { key: 'customCSS', label: 'Custom CSS', type: 'textarea', rows: 8, placeholder: '.bookmark-tile { background: ... }' }
      ]
      const cssForm = renderSchemaForm(cssSchema, cssValues, (key, val) => {
        const inst = (draft.widgets || []).find(w => w.instanceId === instance.instanceId)
        if (inst) {
          inst.config ??= {}
          inst.config[key] = val
          onChange(inst, undefined, key)
        }
      })
      widgetSection.append(cssForm)
      formWrap.append(widgetSection)
    }

    formWrap.append(layoutSection, spacingSection, styleSection)
  }

  header.addEventListener('click', () => {
    expandedId = expandedId === instance.instanceId ? null : instance.instanceId
    onRerender()
  })

  row.append(header, formWrap)
  return row
}

export function mountWidgetManager(
  content: HTMLElement,
  draft: Settings,
  onChange: DraftChangeHandler
): void {
  const renderAll = (): void => {
    content.replaceChildren()
    content.append(createLayoutToolbar())
    renderGroups(content, draft, onChange, onRerender)
    renderList(content, draft, onChange, onRerender)
    syncLayoutControls()
  }
  const onRerender = (): void => renderAll()

  renderAll()
}
