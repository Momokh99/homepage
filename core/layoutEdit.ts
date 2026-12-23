import { isRecord } from './config'
import { getWidget } from './registry'
import { LAYOUT_PASS_EVENT, defaultWidgetPosition } from './layout'
import type { Settings, WidgetConfig, WidgetInstance } from './types'

export type LayoutKey = 'positionX' | 'positionY' | 'width' | 'height'
type TargetKind = 'widget' | 'group'
type ResizeDir = 'nw' | 'ne' | 'sw' | 'se'
export type Anchor = 'top-left' | 'top-center' | 'top-right' | 'middle-left' | 'middle-center' | 'middle-right' | 'bottom-left' | 'bottom-center' | 'bottom-right'
type AlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'

type WidgetLayoutSnapshot = {
  positionX?: number
  positionY?: number
  width?: number
  height?: number
}
type GroupLayoutSnapshot = {
  positionX?: number
  positionY?: number
}
type LayoutSnapshot = {
  widgets: Record<string, WidgetLayoutSnapshot>
  groups: Record<string, GroupLayoutSnapshot>
}

type LayoutPrefs = {
  snap: boolean
  grid: number
  showGrid: boolean
}

type LayoutContext = {
  getDraft: () => Settings | null
  preview: () => void
}

type Rect = {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

type TargetEntry = {
  kind: TargetKind
  id: string
  el: HTMLElement
}

type OverlayBox = {
  box: HTMLElement
  el: HTMLElement
  kind: TargetKind
  id: string
}

type DragTarget = {
  key: string
  kind: TargetKind
  id: string
  rect: Rect
}

type ResizeDrag = {
  key: string
  id: string
  dir: ResizeDir
  rect: Rect
  aspect: number
}

type DragState = {
  mode: 'move' | 'resize'
  pointerId: number
  startX: number
  startY: number
  startSnapshot: LayoutSnapshot
  targets: DragTarget[]
  combined: Rect
  resize: ResizeDrag | null
  moved: boolean
}

const PREFS_KEY = 'homepage.layoutPrefs'
const DEFAULT_PREFS: LayoutPrefs = { snap: true, grid: 16, showGrid: false }
const SNAP_THRESHOLD = 8
const MIN_RECT_W = 40
const MIN_RECT_H = 24
const HISTORY_LIMIT = 100
const LAYOUT_KEYS: readonly LayoutKey[] = ['positionX', 'positionY', 'width', 'height']

let ctx: LayoutContext | null = null
let active = false
let container: HTMLElement | null = null
let layer: HTMLElement | null = null
let gridEl: HTMLElement | null = null
let guideX: HTMLElement | null = null
let guideY: HTMLElement | null = null
let hud: HTMLElement | null = null
let announcer: HTMLElement | null = null
let mutationObserver: MutationObserver | null = null
let resizeObserver: ResizeObserver | null = null
let overlayRaf = 0
let drag: DragState | null = null
let dragCleanup: (() => void) | null = null

const boxes = new Map<string, OverlayBox>()
const observed = new Set<HTMLElement>()
const selection = new Set<string>()

let history: LayoutSnapshot[] = []
let historyIndex = -1
let lastRecordKey = ''
let lastRecordTime = 0

let prefs: LayoutPrefs = loadPrefs()

function loadPrefs(): LayoutPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return { ...DEFAULT_PREFS }
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return { ...DEFAULT_PREFS }
    const snap = typeof parsed.snap === 'boolean' ? parsed.snap : DEFAULT_PREFS.snap
    const gridRaw = typeof parsed.grid === 'number' ? parsed.grid : DEFAULT_PREFS.grid
    const grid = gridRaw === 8 || gridRaw === 16 || gridRaw === 32 ? gridRaw : DEFAULT_PREFS.grid
    const showGrid = typeof parsed.showGrid === 'boolean' ? parsed.showGrid : DEFAULT_PREFS.showGrid
    return { snap, grid, showGrid }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

function savePrefs(): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Storage may be unavailable; preferences are optional.
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function keyFor(kind: TargetKind, id: string): string {
  return kind + ':' + id
}

function findWidget(draft: Settings, id: string): WidgetInstance | undefined {
  return (draft.widgets || []).find(w => w.instanceId === id)
}

function ensureWidgetConfig(inst: WidgetInstance): WidgetConfig {
  inst.config ??= {}
  return inst.config
}

function targetEntries(root: HTMLElement): TargetEntry[] {
  const entries: TargetEntry[] = []
  for (const el of Array.from(root.children)) {
    if (!(el instanceof HTMLElement)) continue
    if (el.classList.contains('widget-group') && el.dataset.group) {
      entries.push({ kind: 'group', id: el.dataset.group, el })
    } else if (
      el.classList.contains('widget') &&
      !el.classList.contains('widget-grouped') &&
      el.dataset.instanceId
    ) {
      entries.push({ kind: 'widget', id: el.dataset.instanceId, el })
    }
  }
  return entries
}

function rectOf(el: HTMLElement, containerRect: DOMRect): Rect {
  const r = el.getBoundingClientRect()
  return {
    left: r.left - containerRect.left,
    top: r.top - containerRect.top,
    right: r.right - containerRect.left,
    bottom: r.bottom - containerRect.top,
    width: r.width,
    height: r.height
  }
}

function targetLabel(kind: TargetKind, id: string, el: HTMLElement): string {
  if (kind === 'group') return id
  const type = el.dataset.type
  const def = type ? getWidget(type) : undefined
  return def?.name ?? type ?? id
}

function createOverlayBox(kind: TargetKind, id: string, el: HTMLElement): HTMLElement {
  const box = document.createElement('div')
  box.className = 'layout-target-box'
  box.dataset.layoutTarget = kind
  box.dataset.layoutTargetId = id

  const label = targetLabel(kind, id, el)
  const dragBtn = document.createElement('button')
  dragBtn.type = 'button'
  dragBtn.className = 'layout-handle layout-drag-handle'
  dragBtn.textContent = '⠿'
  dragBtn.title = 'Drag to move · Arrow keys to nudge · Home to center'
  dragBtn.setAttribute('aria-label', 'Move ' + label)
  dragBtn.addEventListener('pointerdown', e => onDragPointerDown(e, kind, id))
  dragBtn.addEventListener('keydown', e => onDragKeydown(e, kind, id))
  box.append(dragBtn)

  if (kind === 'widget') {
    for (const dir of ['nw', 'ne', 'sw', 'se'] as const) {
      const handle = document.createElement('button')
      handle.type = 'button'
      handle.className = 'layout-handle layout-resize-handle layout-resize-' + dir
      handle.dataset.resizeDir = dir
      handle.title = 'Drag to resize · Double-click to reset size'
      handle.setAttribute('aria-label', 'Resize ' + label + ' ' + dir)
      handle.addEventListener('pointerdown', e => onResizePointerDown(e, id, dir))
      handle.addEventListener('keydown', e => onResizeKeydown(e, id, dir))
      handle.addEventListener('dblclick', e => {
        e.preventDefault()
        e.stopPropagation()
        const draft = ctx?.getDraft()
        if (!draft) return
        const inst = findWidget(draft, id)
        if (!inst?.config) return
        delete inst.config.width
        delete inst.config.height
        applyLive()
        recordLayoutSnapshot()
      })
      box.append(handle)
    }
  }

  box.classList.toggle('selected', selection.has(keyFor(kind, id)))
  return box
}

function observeTarget(el: HTMLElement): void {
  if (!resizeObserver) return
  if (observed.has(el)) return
  observed.add(el)
  resizeObserver.observe(el)
}

function updateOverlay(): void {
  overlayRaf = 0
  if (!active || !container || !layer) return
  const entries = targetEntries(container)
  const seen = new Set<string>()
  const containerRect = container.getBoundingClientRect()

  for (const entry of entries) {
    const key = keyFor(entry.kind, entry.id)
    seen.add(key)
    let rec = boxes.get(key)
    if (!rec || rec.el !== entry.el) {
      if (rec) rec.box.remove()
      const box = createOverlayBox(entry.kind, entry.id, entry.el)
      layer.append(box)
      rec = { box, el: entry.el, kind: entry.kind, id: entry.id }
      boxes.set(key, rec)
      observeTarget(entry.el)
    }
    const rect = rectOf(entry.el, containerRect)
    rec.box.style.left = rect.left + 'px'
    rec.box.style.top = rect.top + 'px'
    rec.box.style.width = rect.width + 'px'
    rec.box.style.height = rect.height + 'px'
    rec.box.classList.toggle('selected', selection.has(key))
  }

  for (const [key, rec] of Array.from(boxes.entries())) {
    if (seen.has(key)) continue
    rec.box.remove()
    resizeObserver?.unobserve(rec.el)
    observed.delete(rec.el)
    boxes.delete(key)
  }

  for (const key of Array.from(selection)) {
    if (!seen.has(key)) selection.delete(key)
  }
  syncToolbar()
}

function scheduleOverlay(): void {
  if (overlayRaf || !active) return
  overlayRaf = requestAnimationFrame(updateOverlay)
}

function createGuide(className: string): HTMLElement {
  const guide = document.createElement('div')
  guide.className = 'layout-guide ' + className
  guide.hidden = true
  return guide
}

function showGuides(x: number | null, y: number | null): void {
  if (guideX) {
    if (x == null) {
      guideX.hidden = true
    } else {
      guideX.hidden = false
      guideX.style.left = x + 'px'
    }
  }
  if (guideY) {
    if (y == null) {
      guideY.hidden = true
    } else {
      guideY.hidden = false
      guideY.style.top = y + 'px'
    }
  }
}

function updateHud(text: string, clientX: number, clientY: number): void {
  if (!hud) return
  hud.hidden = false
  hud.textContent = text
  const left = clamp(clientX + 18, 8, Math.max(8, window.innerWidth - 170))
  const top = clamp(clientY + 18, 8, Math.max(8, window.innerHeight - 44))
  hud.style.left = left + 'px'
  hud.style.top = top + 'px'
}

function hideHud(): void {
  if (hud) hud.hidden = true
}

function announce(text: string): void {
  if (!announcer) return
  announcer.textContent = ''
  const span = document.createElement('span')
  span.textContent = text
  announcer.append(span)
}

function updateGrid(): void {
  if (!container) return
  if (!prefs.showGrid) {
    gridEl?.remove()
    gridEl = null
    return
  }
  if (!gridEl || !gridEl.isConnected) {
    gridEl = document.createElement('div')
    gridEl.className = 'layout-grid'
    gridEl.id = 'layout-grid'
    container.prepend(gridEl)
  }
  const g = prefs.grid
  gridEl.style.backgroundSize = g + 'px ' + g + 'px'
  gridEl.style.backgroundImage =
    'linear-gradient(to right, hsl(0 0% 100% / 10%) 1px, transparent 1px),' +
    'linear-gradient(to bottom, hsl(0 0% 100% / 10%) 1px, transparent 1px)'
}

function onLayoutPass(): void {
  if (active) scheduleOverlay()
}

function onContainerPointerDown(e: PointerEvent): void {
  if (!active || !container) return
  if ((e.target === container || e.target === layer) && selection.size > 0) {
    selection.clear()
    syncSelection()
  }
}

function syncSelection(): void {
  for (const [key, rec] of boxes) {
    rec.box.classList.toggle('selected', selection.has(key))
  }
  syncToolbar()
}

function onWindowKeydown(e: KeyboardEvent): void {
  if (!ctx) return
  if (e.key === 'Escape') {
    if (drag) {
      e.preventDefault()
      cancelDrag()
      return
    }
    if (active) {
      selection.clear()
      deactivateOverlay()
      e.preventDefault()
    }
    return
  }
  const target = e.target
  if (
    target instanceof HTMLElement &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable)
  ) {
    return
  }
  const mod = e.ctrlKey || e.metaKey
  if (!mod) return
  const key = e.key.toLowerCase()
  if (key === 'z') {
    e.preventDefault()
    if (e.shiftKey) redoLayout()
    else undoLayout()
  } else if (key === 'y') {
    e.preventDefault()
    redoLayout()
  }
}

function activateOverlay(): void {
  container = document.getElementById('widgets')
  if (!container) return
  active = true
  document.body.classList.add('layout-edit-mode')

  if (!layer) {
    layer = document.createElement('div')
    layer.className = 'layout-edit-layer'
  }
  guideX = createGuide('layout-guide-x')
  guideY = createGuide('layout-guide-y')
  layer.append(guideX, guideY)
  container.append(layer)

  if (!hud) {
    hud = document.createElement('div')
    hud.className = 'layout-hud'
    hud.hidden = true
    document.body.append(hud)
  }
  if (!announcer) {
    announcer = document.createElement('div')
    announcer.className = 'layout-announcer'
    announcer.setAttribute('aria-live', 'polite')
    document.body.append(announcer)
  }

  updateGrid()

  if (!resizeObserver && typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => scheduleOverlay())
  }
  mutationObserver = new MutationObserver(() => scheduleOverlay())
  mutationObserver.observe(container, { childList: true })

  container.addEventListener('pointerdown', onContainerPointerDown, true)
  document.addEventListener(LAYOUT_PASS_EVENT, onLayoutPass)
  window.addEventListener('keydown', onWindowKeydown)
  window.addEventListener('resize', scheduleOverlay)

  scheduleOverlay()
}

function deactivateOverlay(): void {
  if (!active) return
  active = false
  cancelDrag(false)
  hideHud()
  showGuides(null, null)

  document.body.classList.remove('layout-edit-mode')
  mutationObserver?.disconnect()
  mutationObserver = null
  resizeObserver?.disconnect()
  observed.clear()
  container?.removeEventListener('pointerdown', onContainerPointerDown, true)
  document.removeEventListener(LAYOUT_PASS_EVENT, onLayoutPass)
  window.removeEventListener('keydown', onWindowKeydown)
  window.removeEventListener('resize', scheduleOverlay)

  layer?.remove()
  layer = null
  guideX = null
  guideY = null
  gridEl?.remove()
  gridEl = null
  boxes.clear()
  if (overlayRaf) {
    cancelAnimationFrame(overlayRaf)
    overlayRaf = 0
  }
  syncToolbar()
}

/* ---------- Snapshots & history ---------- */

function captureSnapshot(): LayoutSnapshot {
  const draft = ctx?.getDraft()
  const widgets: Record<string, WidgetLayoutSnapshot> = {}
  const groups: Record<string, GroupLayoutSnapshot> = {}
  if (draft) {
    for (const inst of draft.widgets || []) {
      const out: WidgetLayoutSnapshot = {}
      const cfg = inst.config
      if (cfg) {
        for (const key of LAYOUT_KEYS) {
          const value = cfg[key]
          if (typeof value === 'number' && Number.isFinite(value)) out[key] = value
        }
      }
      widgets[inst.instanceId] = out
    }
    for (const [name, g] of Object.entries(draft.groups || {})) {
      const out: GroupLayoutSnapshot = {}
      if (typeof g.positionX === 'number' && Number.isFinite(g.positionX)) {
        out.positionX = g.positionX
      }
      if (typeof g.positionY === 'number' && Number.isFinite(g.positionY)) {
        out.positionY = g.positionY
      }
      groups[name] = out
    }
  }
  return { widgets, groups }
}

function applySnapshot(snapshot: LayoutSnapshot): void {
  const draft = ctx?.getDraft()
  if (!draft) return
  for (const [id, vals] of Object.entries(snapshot.widgets)) {
    const inst = findWidget(draft, id)
    if (!inst) continue
    const cfg = ensureWidgetConfig(inst)
    for (const key of LAYOUT_KEYS) {
      const value = vals[key]
      if (value == null) delete cfg[key]
      else cfg[key] = value
    }
  }
  for (const [name, vals] of Object.entries(snapshot.groups)) {
    const group = draft.groups?.[name]
    if (!group) continue
    if (vals.positionX == null) delete group.positionX
    else group.positionX = vals.positionX
    if (vals.positionY == null) delete group.positionY
    else group.positionY = vals.positionY
  }
}

export function recordLayoutSnapshot(coalesceKey?: string): void {
  if (!ctx) return
  const snapshot = captureSnapshot()
  const serialized = JSON.stringify(snapshot)
  const current = history[historyIndex]
  if (current && JSON.stringify(current) === serialized) return
  const now = performance.now()
  const canCoalesce =
    coalesceKey != null &&
    coalesceKey === lastRecordKey &&
    now - lastRecordTime < 800 &&
    historyIndex === history.length - 1
  if (canCoalesce) {
    history[historyIndex] = snapshot
  } else {
    history.splice(historyIndex + 1)
    history.push(snapshot)
    if (history.length > HISTORY_LIMIT) history.shift()
    historyIndex = history.length - 1
  }
  lastRecordKey = coalesceKey ?? ''
  lastRecordTime = now
  syncToolbar()
}

function undoLayout(): void {
  if (historyIndex <= 0) return
  historyIndex--
  const snap = history[historyIndex]
  if (snap) applySnapshot(snap)
  lastRecordKey = ''
  restoreAfterHistory()
}

function redoLayout(): void {
  if (historyIndex >= history.length - 1) return
  historyIndex++
  const snap = history[historyIndex]
  if (snap) applySnapshot(snap)
  lastRecordKey = ''
  restoreAfterHistory()
}

function restoreAfterHistory(): void {
  ctx?.preview()
  syncLayoutControls()
  scheduleOverlay()
  syncToolbar()
  announce('Layout history restored')
}

/* ---------- Live draft updates ---------- */

export function updateLayoutValue(
  kind: TargetKind,
  id: string,
  key: LayoutKey,
  value: number | null | undefined,
  options?: { record?: boolean | string }
): void {
  const draft = ctx?.getDraft()
  if (!draft) return
  const valid = value != null && Number.isFinite(value) ? value : undefined
  if (kind === 'widget') {
    const inst = findWidget(draft, id)
    if (!inst) return
    const cfg = ensureWidgetConfig(inst)
    if (valid === undefined) {
      delete cfg[key]
    } else if (key === 'width' || key === 'height') {
      cfg[key] = Math.max(0, Math.round(valid))
    } else {
      cfg[key] = round2(clamp(valid, 0, 100))
    }
  } else {
    const group = draft.groups?.[id]
    if (!group) return
    if (key !== 'positionX' && key !== 'positionY') return
    if (valid === undefined) delete group[key]
    else group[key] = round2(clamp(valid, 0, 100))
  }
  applyLive()
  if (options?.record) {
    recordLayoutSnapshot(typeof options.record === 'string' ? options.record : undefined)
  }
}

function applyLive(): void {
  ctx?.preview()
  syncLayoutControls()
  scheduleOverlay()
  syncToolbar()
}

function readConfigValue(cfg: Record<string, unknown>, key: LayoutKey): number | undefined {
  const value = cfg[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function formatControlValue(value: number, key: LayoutKey): string {
  return key === 'width' || key === 'height'
    ? String(Math.round(value))
    : String(Math.round(value * 100) / 100)
}

/** Keeps panel range/number inputs in sync with the draft layout. */
export function syncLayoutControls(): void {
  if (!ctx) return
  const draft = ctx.getDraft()
  if (!draft) return
  const controls = document.querySelectorAll<HTMLInputElement>('input[data-layout-key]')
  for (const el of controls) {
    const key = el.dataset.layoutKey
    if (key !== 'positionX' && key !== 'positionY' && key !== 'width' && key !== 'height') continue
    const role = el.dataset.layoutRole === 'range' || el.type === 'range' ? 'range' : 'number'
    if (role === 'number' && document.activeElement === el) continue
    const kind = el.dataset.layoutKind
    const id = el.dataset.layoutId ?? ''
    let value: number | undefined
    if (kind === 'group') {
      const group = draft.groups?.[id]
      if (group) value = readConfigValue(group as Record<string, unknown>, key)
    } else if (kind === 'widget') {
      const inst = findWidget(draft, id)
      if (inst?.config) value = readConfigValue(inst.config, key)
    }
    if (role === 'range') {
      const fallback = Number(el.dataset.layoutFallback ?? el.min ?? 0)
      const next = String(value ?? (Number.isFinite(fallback) ? fallback : 0))
      if (el.value !== next) el.value = next
    } else {
      const next = value == null ? '' : formatControlValue(value, key)
      if (el.value !== next) el.value = next
    }
  }
}

/* ---------- Selection, snapping, dragging & resizing ---------- */

type SnapResult = {
  dx: number
  dy: number
  guideX: number | null
  guideY: number | null
}

function candidateLines(exclude: Set<string>, containerRect: DOMRect): { xs: number[]; ys: number[] } {
  const xs = [containerRect.width / 2, 0, containerRect.width]
  const ys = [containerRect.height / 2, 0, containerRect.height]
  if (!container) return { xs, ys }
  for (const entry of targetEntries(container)) {
    const key = keyFor(entry.kind, entry.id)
    if (exclude.has(key)) continue
    const rect = rectOf(entry.el, containerRect)
    xs.push(rect.left, (rect.left + rect.right) / 2, rect.right)
    ys.push(rect.top, (rect.top + rect.bottom) / 2, rect.bottom)
  }
  return { xs, ys }
}

function bestLineSnap(ownLines: number[], lines: number[]): { delta: number; line: number } | null {
  let best: { delta: number; line: number } | null = null
  for (const own of ownLines) {
    for (const line of lines) {
      const delta = line - own
      if (Math.abs(delta) > SNAP_THRESHOLD) continue
      if (!best || Math.abs(delta) < Math.abs(best.delta)) best = { delta, line }
    }
  }
  return best
}

function snapRect(
  rect: Rect,
  xs: number[],
  ys: number[],
  altKey: boolean
): SnapResult {
  if (!prefs.snap || altKey) return { dx: 0, dy: 0, guideX: null, guideY: null }
  const snapX = bestLineSnap([rect.left, (rect.left + rect.right) / 2, rect.right], xs)
  const snapY = bestLineSnap([rect.top, (rect.top + rect.bottom) / 2, rect.bottom], ys)
  let dx = 0
  let dy = 0
  let guideX: number | null = null
  let guideY: number | null = null
  if (snapX) {
    dx = snapX.delta
    guideX = snapX.line
  } else if (prefs.grid > 0) {
    dx = Math.round(rect.left / prefs.grid) * prefs.grid - rect.left
  }
  if (snapY) {
    dy = snapY.delta
    guideY = snapY.line
  } else if (prefs.grid > 0) {
    dy = Math.round(rect.top / prefs.grid) * prefs.grid - rect.top
  }
  return { dx, dy, guideX, guideY }
}

function snapEdge(
  value: number,
  lines: number[],
  altKey: boolean
): { delta: number; line: number | null } {
  if (!prefs.snap || altKey) return { delta: 0, line: null }
  const best = bestLineSnap([value], lines)
  if (best) return { delta: best.delta, line: best.line }
  if (prefs.grid > 0) {
    return { delta: Math.round(value / prefs.grid) * prefs.grid - value, line: null }
  }
  return { delta: 0, line: null }
}

function startWindowDrag(onMove: (e: PointerEvent) => void, onEnd: (e: PointerEvent) => void): void {
  const move = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== drag.pointerId) return
    onMove(e)
  }
  const end = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== drag.pointerId) return
    onEnd(e)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
  dragCleanup = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
  }
}

function onDragPointerDown(e: PointerEvent, kind: TargetKind, id: string): void {
  if (!active || !container || e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()
  const key = keyFor(kind, id)
  if (e.shiftKey) {
    if (selection.has(key)) {
      selection.delete(key)
      syncSelection()
      return
    }
    selection.add(key)
  } else if (!selection.has(key)) {
    selection.clear()
    selection.add(key)
  }
  syncSelection()

  const containerRect = container.getBoundingClientRect()
  const targets: DragTarget[] = []
  for (const selKey of selection) {
    const rec = boxes.get(selKey)
    if (!rec) continue
    targets.push({
      key: selKey,
      kind: rec.kind,
      id: rec.id,
      rect: rectOf(rec.el, containerRect)
    })
  }
  if (targets.length === 0) return
  const left = Math.min(...targets.map(t => t.rect.left))
  const top = Math.min(...targets.map(t => t.rect.top))
  const right = Math.max(...targets.map(t => t.rect.right))
  const bottom = Math.max(...targets.map(t => t.rect.bottom))

  drag = {
    mode: 'move',
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    startSnapshot: captureSnapshot(),
    targets,
    combined: {
      left,
      top,
      right,
      bottom,
      width: right - left,
      height: bottom - top
    },
    resize: null,
    moved: false
  }

  const handle = e.currentTarget
  if (handle instanceof HTMLElement) {
    try {
      handle.setPointerCapture(e.pointerId)
    } catch {
      // Pointer capture is best-effort.
    }
  }
  document.body.classList.add('layout-dragging')
  startWindowDrag(onDragMove, onDragEnd)
}

function clampMoveDelta(combined: Rect, dx: number, dy: number, width: number, height: number): { dx: number; dy: number } {
  let nextX: number
  let nextY: number
  if (combined.width >= width) {
    nextX = (width - combined.width) / 2 - combined.left
  } else {
    nextX = clamp(dx, -combined.left, width - combined.right)
  }
  if (combined.height >= height) {
    nextY = (height - combined.height) / 2 - combined.top
  } else {
    nextY = clamp(dy, -combined.top, height - combined.bottom)
  }
  return { dx: nextX, dy: nextY }
}

function writeTargetPosition(
  draft: Settings,
  target: { kind: TargetKind; id: string },
  cxPercent: number,
  cyPercent: number
): void {
  if (target.kind === 'widget') {
    const inst = findWidget(draft, target.id)
    if (!inst) return
    const cfg = ensureWidgetConfig(inst)
    cfg.positionX = round2(clamp(cxPercent, 0, 100))
    cfg.positionY = round2(clamp(cyPercent, 0, 100))
  } else {
    const group = draft.groups?.[target.id]
    if (!group) return
    group.positionX = round2(clamp(cxPercent, 0, 100))
    group.positionY = round2(clamp(cyPercent, 0, 100))
  }
}

function onDragMove(e: PointerEvent): void {
  if (!drag || !container) return
  e.preventDefault()
  if (drag.mode === 'move') handleMove(e)
  else handleResize(e)
}

function handleMove(e: PointerEvent): void {
  if (!drag) return
  const draft = ctx?.getDraft()
  if (!draft || !container) return
  const containerRect = container.getBoundingClientRect()
  const width = containerRect.width
  const height = containerRect.height
  if (width <= 0 || height <= 0) return

  const rawDx = e.clientX - drag.startX
  const rawDy = e.clientY - drag.startY
  const proposed: Rect = {
    left: drag.combined.left + rawDx,
    right: drag.combined.right + rawDx,
    top: drag.combined.top + rawDy,
    bottom: drag.combined.bottom + rawDy,
    width: drag.combined.width,
    height: drag.combined.height
  }
  const excluded = new Set(drag.targets.map(t => t.key))
  const lines = candidateLines(excluded, containerRect)
  const snap = snapRect(proposed, lines.xs, lines.ys, e.altKey)
  const clamped = clampMoveDelta(
    drag.combined,
    rawDx + snap.dx,
    rawDy + snap.dy,
    width,
    height
  )
  const dx = clamped.dx
  const dy = clamped.dy

  drag.moved = true
  for (const target of drag.targets) {
    const centerX = (target.rect.left + target.rect.right) / 2 + dx
    const centerY = (target.rect.top + target.rect.bottom) / 2 + dy
    writeTargetPosition(draft, target, (centerX / width) * 100, (centerY / height) * 100)
  }
  ctx?.preview()
  syncLayoutControls()

  const moved = drag.combined
  const newLeft = moved.left + dx
  const newTop = moved.top + dy
  const near = (value: number, lines: number[]): boolean =>
    lines.some(line => Math.abs(value - line) < 1)
  const xGuide =
    snap.guideX != null &&
    near(snap.guideX, [newLeft, newLeft + moved.width / 2, newLeft + moved.width])
      ? snap.guideX
      : null
  const yGuide =
    snap.guideY != null &&
    near(snap.guideY, [newTop, newTop + moved.height / 2, newTop + moved.height])
      ? snap.guideY
      : null
  showGuides(xGuide, yGuide)
  const centerX = (moved.left + dx + moved.width / 2) / width * 100
  const centerY = (moved.top + dy + moved.height / 2) / height * 100
  updateHud('X ' + Math.round(centerX) + '% · Y ' + Math.round(centerY) + '%', e.clientX, e.clientY)
  scheduleOverlay()
}

function onResizePointerDown(e: PointerEvent, id: string, dir: ResizeDir): void {
  if (!active || !container || e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()
  const draft = ctx?.getDraft()
  if (!draft) return
  const inst = findWidget(draft, id)
  if (!inst) return
  const el = container.querySelector<HTMLElement>(
    '.widget[data-instance-id="' + CSS.escape(id) + '"]'
  )
  if (!el) return

  const key = keyFor('widget', id)
  selection.clear()
  selection.add(key)
  syncSelection()

  const containerRect = container.getBoundingClientRect()
  const rect = rectOf(el, containerRect)
  const aspect = rect.height > 0 ? rect.width / rect.height : 1

  drag = {
    mode: 'resize',
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    startSnapshot: captureSnapshot(),
    targets: [{ key, kind: 'widget', id, rect }],
    combined: rect,
    resize: { key, id, dir, rect, aspect },
    moved: false
  }

  const handle = e.currentTarget
  if (handle instanceof HTMLElement) {
    try {
      handle.setPointerCapture(e.pointerId)
    } catch {
      // Pointer capture is best-effort.
    }
  }
  document.body.classList.add('layout-dragging')
  startWindowDrag(onDragMove, onDragEnd)
}

function handleResize(e: PointerEvent): void {
  if (!drag || !drag.resize || !container) return
  const draft = ctx?.getDraft()
  if (!draft) return
  const info = drag.resize
  const containerRect = container.getBoundingClientRect()
  const W = containerRect.width
  const H = containerRect.height
  if (W <= 0 || H <= 0) return

  const rawDx = e.clientX - drag.startX
  const rawDy = e.clientY - drag.startY
  const r = info.rect
  let left = r.left
  let top = r.top
  let right = r.right
  let bottom = r.bottom
  if (info.dir.includes('e')) right = r.right + rawDx
  else left = r.left + rawDx
  if (info.dir.includes('s')) bottom = r.bottom + rawDy
  else top = r.top + rawDy

  let guideX: number | null = null
  let guideY: number | null = null

  if (!e.shiftKey) {
    const excluded = new Set([info.key])
    const lines = candidateLines(excluded, containerRect)
    const movingX = info.dir.includes('e') ? right : left
    const movingY = info.dir.includes('s') ? bottom : top
    const sx = snapEdge(movingX, lines.xs, e.altKey)
    const sy = snapEdge(movingY, lines.ys, e.altKey)
    if (info.dir.includes('e')) right += sx.delta
    else left += sx.delta
    if (info.dir.includes('s')) bottom += sy.delta
    else top += sy.delta
    guideX = sx.line
    guideY = sy.line
  } else {
    let w = Math.max(MIN_RECT_W, right - left)
    let h = Math.max(MIN_RECT_H, bottom - top)
    const relW = Math.abs(w - r.width) / Math.max(1, r.width)
    const relH = Math.abs(h - r.height) / Math.max(1, r.height)
    if (relW >= relH) h = w / info.aspect
    else w = h * info.aspect
    if (info.dir.includes('w')) left = right - w
    else right = left + w
    if (info.dir.includes('n')) top = bottom - h
    else bottom = top + h
  }

  // Keep the moving edges inside the viewport and above the minimum size.
  if (info.dir.includes('e')) {
    right = clamp(right, left + MIN_RECT_W, W)
  } else {
    left = clamp(left, 0, right - MIN_RECT_W)
  }
  if (info.dir.includes('s')) {
    bottom = clamp(bottom, top + MIN_RECT_H, H)
  } else {
    top = clamp(top, 0, bottom - MIN_RECT_H)
  }
  // A container smaller than the minimum still needs a valid rect.
  if (right - left < MIN_RECT_W) right = Math.min(W, left + MIN_RECT_W)
  if (bottom - top < MIN_RECT_H) bottom = Math.min(H, top + MIN_RECT_H)

  const width = right - left
  const height = bottom - top
  const centerX = (left + right) / 2
  const centerY = (top + bottom) / 2
  const inst = findWidget(draft, info.id)
  if (inst) {
    const cfg = ensureWidgetConfig(inst)
    cfg.width = Math.max(10, Math.round(width))
    cfg.height = Math.max(10, Math.round(height))
    cfg.positionX = round2(clamp((centerX / W) * 100, 0, 100))
    cfg.positionY = round2(clamp((centerY / H) * 100, 0, 100))
  }
  drag.moved = true
  ctx?.preview()
  syncLayoutControls()
  showGuides(guideX, guideY)
  updateHud(
    'W ' + Math.round(width) + 'px × H ' + Math.round(height) + 'px',
    e.clientX,
    e.clientY
  )
  scheduleOverlay()
}

function onDragEnd(e: PointerEvent): void {
  if (!drag || e.pointerId !== drag.pointerId) return
  const moved = drag.moved
  const mode = drag.mode
  const snapshot = drag.startSnapshot
  const cancelled = e.type === 'pointercancel'
  cleanupDrag()
  showGuides(null, null)
  hideHud()
  if (cancelled) {
    restoreSnapshot(snapshot)
    return
  }
  if (moved) {
    recordLayoutSnapshot()
    announce(mode === 'resize' ? 'Widget resized' : 'Widget moved')
  }
}

function cleanupDrag(): void {
  dragCleanup?.()
  dragCleanup = null
  document.body.classList.remove('layout-dragging')
  drag = null
}

function restoreSnapshot(snapshot: LayoutSnapshot | undefined): void {
  if (!snapshot) return
  applySnapshot(snapshot)
  ctx?.preview()
  syncLayoutControls()
  scheduleOverlay()
}

function cancelDrag(restore = true): void {
  if (!drag) return
  const snapshot = drag.startSnapshot
  cleanupDrag()
  showGuides(null, null)
  hideHud()
  if (restore) restoreSnapshot(snapshot)
}

function onDragKeydown(e: KeyboardEvent, kind: TargetKind, id: string): void {
  if (!ctx) return
  const key = keyFor(kind, id)
  if (e.key === 'Home') {
    e.preventDefault()
    e.stopPropagation()
    if (!selection.has(key)) {
      selection.clear()
      selection.add(key)
      syncSelection()
    }
    centerSelection()
    return
  }
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
  e.preventDefault()
  e.stopPropagation()
  if (!selection.has(key)) {
    selection.clear()
    selection.add(key)
    syncSelection()
  }
  const draft = ctx.getDraft()
  if (!draft) return
  const step = e.shiftKey ? 5 : 1
  let dx = 0
  let dy = 0
  if (e.key === 'ArrowLeft') dx = -step
  else if (e.key === 'ArrowRight') dx = step
  else if (e.key === 'ArrowUp') dy = -step
  else dy = step
  for (const selKey of selection) {
    const rec = boxes.get(selKey)
    if (!rec) continue
    const current = currentPosition(draft, rec.kind, rec.id)
    writeTargetPosition(
      draft,
      { kind: rec.kind, id: rec.id },
      current.x + dx,
      current.y + dy
    )
  }
  applyLive()
  recordLayoutSnapshot('nudge')
  announce('Moved by ' + step + '%')
}

function currentPosition(
  draft: Settings,
  kind: TargetKind,
  id: string
): { x: number; y: number } {
  if (kind === 'group') {
    const g = draft.groups?.[id]
    return {
      x: typeof g?.positionX === 'number' ? g.positionX : 50,
      y: typeof g?.positionY === 'number' ? g.positionY : 50
    }
  }
  const inst = findWidget(draft, id)
  return {
    x: typeof inst?.config?.positionX === 'number' ? inst.config.positionX : 50,
    y: typeof inst?.config?.positionY === 'number' ? inst.config.positionY : 50
  }
}

function centerSelection(): void {
  const draft = ctx?.getDraft()
  if (!draft) return
  for (const selKey of selection) {
    const rec = boxes.get(selKey)
    if (!rec) continue
    writeTargetPosition(draft, { kind: rec.kind, id: rec.id }, 50, 50)
  }
  applyLive()
  recordLayoutSnapshot()
  announce('Centered')
}

function onResizeKeydown(e: KeyboardEvent, id: string, dir: ResizeDir): void {
  if (!ctx) return
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
  e.preventDefault()
  e.stopPropagation()
  const draft = ctx.getDraft()
  if (!draft) return
  const inst = findWidget(draft, id)
  if (!inst || !container) return
  const el = container.querySelector<HTMLElement>(
    '.widget[data-instance-id="' + CSS.escape(id) + '"]'
  )
  if (!el) return
  const cfg = ensureWidgetConfig(inst)
  const cssW = typeof cfg.width === 'number' ? cfg.width : el.offsetWidth
  const cssH = typeof cfg.height === 'number' ? cfg.height : el.offsetHeight
  const step = e.shiftKey ? 40 : 10
  if (e.key === 'ArrowRight') cfg.width = Math.round(cssW + step)
  else if (e.key === 'ArrowLeft') cfg.width = Math.max(10, Math.round(cssW - step))
  else if (e.key === 'ArrowDown') cfg.height = Math.round(cssH + step)
  else if (e.key === 'ArrowUp') cfg.height = Math.max(10, Math.round(cssH - step))
  applyLive()
  recordLayoutSnapshot('resize-key')
  void dir
  announce('Widget resized')
}

/* ---------- Alignment & distribution ---------- */

function selectedItems(): { kind: TargetKind; id: string; rect: Rect }[] {
  if (!container) return []
  const containerRect = container.getBoundingClientRect()
  const items: { kind: TargetKind; id: string; rect: Rect }[] = []
  for (const key of selection) {
    const rec = boxes.get(key)
    if (!rec) continue
    items.push({ kind: rec.kind, id: rec.id, rect: rectOf(rec.el, containerRect) })
  }
  return items
}

function alignSelection(mode: AlignMode): void {
  const draft = ctx?.getDraft()
  if (!draft || !container) return
  const items = selectedItems()
  if (items.length < 2) return
  const minLeft = Math.min(...items.map(i => i.rect.left))
  const maxRight = Math.max(...items.map(i => i.rect.right))
  const minTop = Math.min(...items.map(i => i.rect.top))
  const maxBottom = Math.max(...items.map(i => i.rect.bottom))
  const containerRect = container.getBoundingClientRect()
  const W = containerRect.width
  const H = containerRect.height
  for (const item of items) {
    let cx = (item.rect.left + item.rect.right) / 2
    let cy = (item.rect.top + item.rect.bottom) / 2
    if (mode === 'left') cx = minLeft + item.rect.width / 2
    else if (mode === 'center') cx = (minLeft + maxRight) / 2
    else if (mode === 'right') cx = maxRight - item.rect.width / 2
    else if (mode === 'top') cy = minTop + item.rect.height / 2
    else if (mode === 'middle') cy = (minTop + maxBottom) / 2
    else if (mode === 'bottom') cy = maxBottom - item.rect.height / 2
    writeTargetPosition(draft, item, (cx / W) * 100, (cy / H) * 100)
  }
  applyLive()
  recordLayoutSnapshot()
  announce('Aligned ' + mode)
}

function distributeSelection(axis: 'x' | 'y'): void {
  const draft = ctx?.getDraft()
  if (!draft || !container) return
  const items = selectedItems()
  if (items.length < 3) return
  const containerRect = container.getBoundingClientRect()
  const W = containerRect.width
  const H = containerRect.height
  if (axis === 'x') {
    const sorted = [...items].sort((a, b) => a.rect.left - b.rect.left)
    const first = sorted[0]
    const last = sorted[sorted.length - 1]
    if (!first || !last) return
    const spanStart = Math.min(...items.map(i => i.rect.left))
    const spanEnd = Math.max(...items.map(i => i.rect.right))
    const total = sorted.reduce((sum, item) => sum + item.rect.width, 0)
    const gap = (spanEnd - spanStart - total) / (sorted.length - 1)
    if (gap >= 0) {
      let cursor = spanStart
      for (const item of sorted) {
        const cx = cursor + item.rect.width / 2
        const cy = (item.rect.top + item.rect.bottom) / 2
        writeTargetPosition(draft, item, (cx / W) * 100, (cy / H) * 100)
        cursor += item.rect.width + gap
      }
    } else {
      const startCenter = spanStart + first.rect.width / 2
      const endCenter = spanEnd - last.rect.width / 2
      sorted.forEach((item, i) => {
        const t = i / (sorted.length - 1)
        const raw = startCenter + (endCenter - startCenter) * t
        const cx = clamp(raw, spanStart + item.rect.width / 2, spanEnd - item.rect.width / 2)
        const cy = (item.rect.top + item.rect.bottom) / 2
        writeTargetPosition(draft, item, (cx / W) * 100, (cy / H) * 100)
      })
    }
  } else {
    const sorted = [...items].sort((a, b) => a.rect.top - b.rect.top)
    const first = sorted[0]
    const last = sorted[sorted.length - 1]
    if (!first || !last) return
    const spanStart = Math.min(...items.map(i => i.rect.top))
    const spanEnd = Math.max(...items.map(i => i.rect.bottom))
    const total = sorted.reduce((sum, item) => sum + item.rect.height, 0)
    const gap = (spanEnd - spanStart - total) / (sorted.length - 1)
    if (gap >= 0) {
      let cursor = spanStart
      for (const item of sorted) {
        const cx = (item.rect.left + item.rect.right) / 2
        const cy = cursor + item.rect.height / 2
        writeTargetPosition(draft, item, (cx / W) * 100, (cy / H) * 100)
        cursor += item.rect.height + gap
      }
    } else {
      const startCenter = spanStart + first.rect.height / 2
      const endCenter = spanEnd - last.rect.height / 2
      sorted.forEach((item, i) => {
        const t = i / (sorted.length - 1)
        const raw = startCenter + (endCenter - startCenter) * t
        const cy = clamp(raw, spanStart + item.rect.height / 2, spanEnd - item.rect.height / 2)
        const cx = (item.rect.left + item.rect.right) / 2
        writeTargetPosition(draft, item, (cx / W) * 100, (cy / H) * 100)
      })
    }
  }
  applyLive()
  recordLayoutSnapshot()
  announce('Distributed')
}

export function applyAnchor(kind: TargetKind, id: string, anchor: Anchor): void {
  const draft = ctx?.getDraft()
  if (!draft || !container) return
  const rec = boxes.get(keyFor(kind, id))
  let width = 0
  let height = 0
  if (rec) {
    const r = rec.el.getBoundingClientRect()
    width = r.width
    height = r.height
  } else {
    const el = container.querySelector<HTMLElement>(
      kind === 'widget'
        ? '.widget[data-instance-id="' + CSS.escape(id) + '"]'
        : '.widget-group[data-group="' + CSS.escape(id) + '"]'
    )
    if (!el) return
    const r = el.getBoundingClientRect()
    width = r.width
    height = r.height
  }
  const r = container.getBoundingClientRect()
  const W = r.width
  const H = r.height
  const pad = 12
  const col = anchor.includes('left') ? 'left' : anchor.includes('right') ? 'right' : 'center'
  const row = anchor.startsWith('top') ? 'top' : anchor.startsWith('bottom') ? 'bottom' : 'middle'
  let cx = W / 2
  let cy = H / 2
  if (col === 'left') cx = pad + width / 2
  else if (col === 'right') cx = W - pad - width / 2
  if (row === 'top') cy = pad + height / 2
  else if (row === 'bottom') cy = H - pad - height / 2
  writeTargetPosition(draft, { kind, id }, (cx / W) * 100, (cy / H) * 100)
  applyLive()
  recordLayoutSnapshot()
  announce('Aligned')
}

function anchorFromDataset(value: string | undefined): Anchor | null {
  const anchors: Anchor[] = [
    'top-left',
    'top-center',
    'top-right',
    'middle-left',
    'middle-center',
    'middle-right',
    'bottom-left',
    'bottom-center',
    'bottom-right'
  ]
  return anchors.find(a => a === value) ?? null
}

/* ---------- Bulk layout actions ---------- */

function isGrouped(draft: Settings, inst: WidgetInstance): boolean {
  const name = inst.config?.group
  return !!(name && draft.groups && draft.groups[name])
}

function tidyLayout(): void {
  const draft = ctx?.getDraft()
  if (!draft) return
  for (const inst of draft.widgets || []) {
    if (isGrouped(draft, inst)) continue
    if (!inst.config) continue
    delete inst.config.positionX
    delete inst.config.positionY
  }
  applyLive()
  recordLayoutSnapshot()
  announce('Tidied layout')
}

function resetLayout(): void {
  const draft = ctx?.getDraft()
  if (!draft) return
  for (const inst of draft.widgets || []) {
    if (!inst.config) continue
    const pos = defaultWidgetPosition(inst.type)
    if (pos) {
      inst.config.positionX = pos.positionX
      inst.config.positionY = pos.positionY
    } else {
      delete inst.config.positionX
      delete inst.config.positionY
    }
    delete inst.config.width
    delete inst.config.height
  }
  for (const group of Object.values(draft.groups || {})) {
    group.positionX = 50
    group.positionY = 50
  }
  applyLive()
  recordLayoutSnapshot()
  announce('Reset layout')
}

/* ---------- Toolbar ---------- */

function syncToolbarElement(toolbar: HTMLElement): void {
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
  if (undo) undo.disabled = historyIndex <= 0
  const redo = toolbar.querySelector<HTMLButtonElement>('.layout-redo')
  if (redo) redo.disabled = historyIndex >= history.length - 1
  const count = selection.size
  const countEl = toolbar.querySelector<HTMLElement>('.layout-selection-count')
  if (countEl) countEl.textContent = count > 0 ? count + ' selected' : ''
  for (const btn of toolbar.querySelectorAll<HTMLButtonElement>('[data-layout-align]')) {
    btn.disabled = count < 2
  }
  for (const btn of toolbar.querySelectorAll<HTMLButtonElement>('[data-layout-distribute]')) {
    btn.disabled = count < 3
  }
}

export function syncToolbar(): void {
  for (const toolbar of document.querySelectorAll<HTMLElement>('.layout-toolbar')) {
    syncToolbarElement(toolbar)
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

export function createLayoutToolbar(): HTMLElement {
  const toolbar = document.createElement('div')
  toolbar.className = 'layout-toolbar'
  toolbar.setAttribute('role', 'toolbar')
  toolbar.setAttribute('aria-label', 'Layout tools')

  const row1 = document.createElement('div')
  row1.className = 'layout-toolbar-row'
  const snap = createToolbarButton('Snap', 'layout-toggle-snap', 'Snap to guides and grid (hold Alt to bypass)')
  snap.addEventListener('click', () => {
    prefs = { ...prefs, snap: !prefs.snap }
    savePrefs()
    syncToolbar()
  })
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
    const next = Number(gridSelect.value)
    prefs = { ...prefs, grid: next === 8 || next === 32 ? next : 16 }
    savePrefs()
    updateGrid()
    syncToolbar()
  })
  gridLabel.append(gridSelect)
  const gridToggle = createToolbarButton('Show grid', 'layout-toggle-grid')
  gridToggle.addEventListener('click', () => {
    prefs = { ...prefs, showGrid: !prefs.showGrid }
    savePrefs()
    updateGrid()
    syncToolbar()
  })
  row1.append(snap, gridLabel, gridToggle)

  const row2 = document.createElement('div')
  row2.className = 'layout-toolbar-row'
  const undo = createToolbarButton('Undo', 'layout-undo', 'Undo layout change (Ctrl+Z)')
  undo.addEventListener('click', undoLayout)
  const redo = createToolbarButton('Redo', 'layout-redo', 'Redo layout change (Ctrl+Shift+Z)')
  redo.addEventListener('click', redoLayout)
  const tidy = createToolbarButton('Tidy up', 'layout-tidy', 'Return widgets to the centered auto stack')
  tidy.addEventListener('click', tidyLayout)
  const reset = createToolbarButton('Reset layout', 'layout-reset', 'Restore default positions and sizes')
  reset.addEventListener('click', resetLayout)
  row2.append(undo, redo, tidy, reset)

  const row3 = document.createElement('div')
  row3.className = 'layout-toolbar-row layout-align-row'
  const heading = document.createElement('span')
  heading.className = 'layout-toolbar-label'
  heading.textContent = 'Align'
  const count = document.createElement('span')
  count.className = 'layout-selection-count'
  row3.append(heading, count)

  const aligns: { mode: AlignMode; label: string; title: string }[] = [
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
    btn.addEventListener('click', () => alignSelection(a.mode))
    row3.append(btn)
  }
  for (const axis of ['x', 'y'] as const) {
    const btn = createToolbarButton(axis === 'x' ? '⇹' : '⇳', 'layout-align-btn', 'Distribute ' + (axis === 'x' ? 'horizontally' : 'vertically'))
    btn.dataset.layoutDistribute = axis
    btn.setAttribute('aria-label', 'Distribute ' + (axis === 'x' ? 'horizontally' : 'vertically'))
    btn.addEventListener('click', () => distributeSelection(axis))
    row3.append(btn)
  }

  toolbar.append(row1, row2, row3)
  syncToolbarElement(toolbar)
  return toolbar
}

/* ---------- Anchors from panel grids ---------- */

export function applyAnchorFromElement(el: HTMLElement, kind: TargetKind, id: string): void {
  const anchor = anchorFromDataset(el.dataset.layoutAnchor)
  if (anchor) applyAnchor(kind, id, anchor)
}

/* ---------- Public lifecycle ---------- */

export function startLayoutEdit(next: LayoutContext): void {
  stopLayoutEdit()
  ctx = next
  selection.clear()
  history = [captureSnapshot()]
  historyIndex = 0
  lastRecordKey = ''
  prefs = loadPrefs()
  activateOverlay()
  syncLayoutControls()
  syncToolbar()
}

export function stopLayoutEdit(): void {
  deactivateOverlay()
  ctx = null
  selection.clear()
  syncToolbar()
}

export function isLayoutDragging(): boolean {
  return drag != null
}

export function refreshLayoutEdit(): void {
  if (!ctx) return
  syncLayoutControls()
  if (active) scheduleOverlay()
  syncToolbar()
}
