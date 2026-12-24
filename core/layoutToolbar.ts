/** Layout editor toolbar UI and preference storage. */

import { isRecord } from './config'

export type LayoutPrefs = {
  snap: boolean
  grid: number
  showGrid: boolean
}

export const DEFAULT_LAYOUT_PREFS: LayoutPrefs = { snap: true, grid: 16, showGrid: false }

const PREFS_KEY = 'homepage.layoutPrefs'

export function loadLayoutPrefs(): LayoutPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return { ...DEFAULT_LAYOUT_PREFS }
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return { ...DEFAULT_LAYOUT_PREFS }
    const snap = typeof parsed.snap === 'boolean' ? parsed.snap : DEFAULT_LAYOUT_PREFS.snap
    const gridRaw = typeof parsed.grid === 'number' ? parsed.grid : DEFAULT_LAYOUT_PREFS.grid
    const grid = gridRaw === 8 || gridRaw === 16 || gridRaw === 32 ? gridRaw : DEFAULT_LAYOUT_PREFS.grid
    const showGrid = typeof parsed.showGrid === 'boolean' ? parsed.showGrid : DEFAULT_LAYOUT_PREFS.showGrid
    return { snap, grid, showGrid }
  } catch {
    return { ...DEFAULT_LAYOUT_PREFS }
  }
}

export function saveLayoutPrefs(prefs: LayoutPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Storage may be unavailable; preferences are optional.
  }
}

export type LayoutAlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'

export type LayoutToolbarState = {
  prefs: LayoutPrefs
  canUndo: boolean
  canRedo: boolean
  selectionCount: number
}

export type LayoutToolbarActions = {
  onToggleSnap: () => void
  onGridChange: (grid: number) => void
  onToggleGrid: () => void
  onUndo: () => void
  onRedo: () => void
  onTidy: () => void
  onReset: () => void
  onAlign: (mode: LayoutAlignMode) => void
  onDistribute: (axis: 'x' | 'y') => void
}

function syncToolbarElement(toolbar: HTMLElement, state: LayoutToolbarState): void {
  const { prefs, canUndo, canRedo, selectionCount } = state
  const snap = toolbar.querySelector<HTMLButtonElement>('.layout-toggle-snap')
  if (snap) {
    snap.setAttribute('aria-pressed', String(prefs.snap))
    snap.classList.toggle('active', prefs.snap)
  }
  const gridToggle = toolbar.querySelector<HTMLButtonElement>('.layout-toggle-grid')
  if (gridToggle) {
    gridToggle.setAttribute('aria-pressed', String(prefs.showGrid))
    gridToggle.classList.toggle('active', prefs.showGrid)
  }
  const gridSelect = toolbar.querySelector<HTMLSelectElement>('.layout-grid-select')
  if (gridSelect) gridSelect.value = String(prefs.grid)
  const undo = toolbar.querySelector<HTMLButtonElement>('.layout-undo')
  if (undo) undo.disabled = !canUndo
  const redo = toolbar.querySelector<HTMLButtonElement>('.layout-redo')
  if (redo) redo.disabled = !canRedo
  const countEl = toolbar.querySelector<HTMLElement>('.layout-selection-count')
  if (countEl) countEl.textContent = selectionCount > 0 ? selectionCount + ' selected' : ''
  for (const btn of toolbar.querySelectorAll<HTMLButtonElement>('[data-layout-align]')) {
    btn.disabled = selectionCount < 2
  }
  for (const btn of toolbar.querySelectorAll<HTMLButtonElement>('[data-layout-distribute]')) {
    btn.disabled = selectionCount < 3
  }
}

export function syncLayoutToolbars(state: LayoutToolbarState): void {
  for (const toolbar of document.querySelectorAll<HTMLElement>('.layout-toolbar')) {
    syncToolbarElement(toolbar, state)
  }
}

function createToolbarButton(label: string, className: string, title?: string): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'layout-tool-btn ' + className
  btn.textContent = label
  if (title) btn.title = title
  return btn
}

export function createLayoutToolbarElement(
  state: LayoutToolbarState,
  actions: LayoutToolbarActions
): HTMLElement {
  const toolbar = document.createElement('div')
  toolbar.className = 'layout-toolbar'
  toolbar.setAttribute('role', 'toolbar')
  toolbar.setAttribute('aria-label', 'Layout tools')

  const row1 = document.createElement('div')
  row1.className = 'layout-toolbar-row'
  const snap = createToolbarButton('Snap', 'layout-toggle-snap', 'Snap to guides and grid (hold Alt to bypass)')
  snap.addEventListener('click', actions.onToggleSnap)
  const gridLabel = document.createElement('label')
  gridLabel.className = 'layout-grid-label'
  gridLabel.textContent = 'Grid'
  const gridSelect = document.createElement('select')
  gridSelect.className = 'layout-grid-select'
  for (const size of [8, 16, 32]) {
    const opt = document.createElement('option')
    opt.value = String(size)
    opt.textContent = size + ' px'
    gridSelect.append(opt)
  }
  gridSelect.addEventListener('change', () => {
    actions.onGridChange(Number(gridSelect.value))
  })
  gridLabel.append(gridSelect)
  const gridToggle = createToolbarButton('Show grid', 'layout-toggle-grid')
  gridToggle.addEventListener('click', actions.onToggleGrid)
  row1.append(snap, gridLabel, gridToggle)

  const row2 = document.createElement('div')
  row2.className = 'layout-toolbar-row'
  const undo = createToolbarButton('Undo', 'layout-undo', 'Undo layout change (Ctrl+Z)')
  undo.addEventListener('click', actions.onUndo)
  const redo = createToolbarButton('Redo', 'layout-redo', 'Redo layout change (Ctrl+Shift+Z)')
  redo.addEventListener('click', actions.onRedo)
  const tidy = createToolbarButton('Tidy up', 'layout-tidy', 'Return widgets to the centered auto stack')
  tidy.addEventListener('click', actions.onTidy)
  const reset = createToolbarButton('Reset layout', 'layout-reset', 'Restore default positions and sizes')
  reset.addEventListener('click', actions.onReset)
  row2.append(undo, redo, tidy, reset)

  const row3 = document.createElement('div')
  row3.className = 'layout-toolbar-row layout-align-row'
  const heading = document.createElement('span')
  heading.className = 'layout-toolbar-label'
  heading.textContent = 'Align'
  const count = document.createElement('span')
  count.className = 'layout-selection-count'
  row3.append(heading, count)

  const aligns: { mode: LayoutAlignMode; label: string; title: string }[] = [
    { mode: 'left', label: '⇤', title: 'Align left' },
    { mode: 'center', label: '↔', title: 'Align horizontal centre' },
    { mode: 'right', label: '⇥', title: 'Align right' },
    { mode: 'top', label: '⤒', title: 'Align top' },
    { mode: 'middle', label: '↕', title: 'Align vertical middle' },
    { mode: 'bottom', label: '⤓', title: 'Align bottom' }
  ]
  for (const a of aligns) {
    const btn = createToolbarButton(a.label, 'layout-align-btn', a.title)
    btn.dataset.layoutAlign = a.mode
    btn.setAttribute('aria-label', a.title)
    btn.addEventListener('click', () => actions.onAlign(a.mode))
    row3.append(btn)
  }
  for (const axis of ['x', 'y'] as const) {
    const title = 'Distribute ' + (axis === 'x' ? 'horizontally' : 'vertically')
    const btn = createToolbarButton(axis === 'x' ? '⇹' : '⇳', 'layout-align-btn', title)
    btn.dataset.layoutDistribute = axis
    btn.setAttribute('aria-label', title)
    btn.addEventListener('click', () => actions.onDistribute(axis))
    row3.append(btn)
  }

  toolbar.append(row1, row2, row3)
  syncToolbarElement(toolbar, state)
  return toolbar
}
