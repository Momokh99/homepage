import { groupBox, widgetBox } from './dom'
import type { GroupConfig, Settings, WidgetConfig, WidgetInstance } from './types'

export const WIDGET_LAYOUT_KEYS = ['positionX', 'positionY', 'width', 'height'] as const
export const GROUP_LAYOUT_KEYS = ['positionX', 'positionY'] as const

const MIN_PERCENT = 0
const MAX_PERCENT = 100
const DEFAULT_GAP = 32
const VIEW_PADDING = 8

export const LAYOUT_PASS_EVENT = 'homepage:layoutpass'

/** Fixed default positions for the built-in widgets (percent of viewport). */
const DEFAULT_WIDGET_POSITIONS: Record<string, { positionX: number; positionY: number }> = {
  clock: { positionX: 50, positionY: 18 },
  search: { positionX: 50, positionY: 38 },
  bookmarks: { positionX: 50, positionY: 70 }
}

/** Returns fixed default coordinates for a widget type, or null if none. */
export function defaultWidgetPosition(
  type: string
): { positionX: number; positionY: number } | null {
  const pos = DEFAULT_WIDGET_POSITIONS[type]
  return pos ? { ...pos } : null
}

export function findWidgetInstance(
  settings: Settings,
  instanceId: string
): WidgetInstance | undefined {
  return (settings.widgets || []).find(instance => instance.instanceId === instanceId)
}

/** Applies widget and group layout fields from `source` to the live DOM. */
export function applyLayoutToDom(source: Settings): void {
  for (const instance of source.widgets || []) {
    const box = widgetBox(instance.instanceId)
    if (box) relayoutWidget(box, instance.config)
  }
  for (const [name, group] of Object.entries(source.groups || {})) {
    const box = groupBox(name)
    if (box) applyGroupLayout(box, group)
  }
}

/** Copies widget and group layout fields from `source` into `target`. */
export function copyLayoutFields(target: Settings, source: Settings): void {
  for (const sourceInst of source.widgets || []) {
    const inst = findWidgetInstance(target, sourceInst.instanceId)
    if (!inst) continue
    inst.config ??= {}
    for (const key of WIDGET_LAYOUT_KEYS) {
      const value = sourceInst.config?.[key]
      if (typeof value === 'number' && Number.isFinite(value)) inst.config[key] = value
      else delete inst.config[key]
    }
  }
  for (const [name, sourceGroup] of Object.entries(source.groups || {})) {
    const group = target.groups?.[name]
    if (!group) continue
    for (const key of GROUP_LAYOUT_KEYS) {
      const value = sourceGroup[key]
      if (typeof value === 'number' && Number.isFinite(value)) group[key] = value
      else delete group[key]
    }
  }
}

/** Coerces a value to a finite number, falling back when it is not numeric. */
function num(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function percent(value: unknown, fallback: number): number {
  return Math.min(MAX_PERCENT, Math.max(MIN_PERCENT, num(value, fallback)))
}

/** Keeps a centred box of the given size fully inside the viewport. */
function clampCenter(center: number, size: number, half: number): number {
  if (size <= 0 || half <= 0) return center
  if (half * 2 + VIEW_PADDING * 2 >= size) return size / 2
  return Math.min(size - half - VIEW_PADDING, Math.max(half + VIEW_PADDING, center))
}

function setVar(el: HTMLElement, name: string, value: string): void {
  if (el.style.getPropertyValue(name) === value) return
  el.style.setProperty(name, value)
}

function setEffectivePosition(
  el: HTMLElement,
  storedX: number,
  storedY: number,
  width: number,
  height: number
): void {
  const halfW = el.offsetWidth / 2
  const halfH = el.offsetHeight / 2
  const cx = clampCenter((storedX / 100) * width, width, halfW)
  const cy = clampCenter((storedY / 100) * height, height, halfH)
  setVar(el, '--widget-x', (cx / width) * 100 + '%')
  setVar(el, '--widget-y', (cy / height) * 100 + '%')
}

const boxConfigs = new WeakMap<HTMLElement, WidgetConfig>()
const groupConfigs = new WeakMap<HTMLElement, GroupConfig>()
let widgetGap = DEFAULT_GAP
let resizeObserver: ResizeObserver | null = null
let rafId = 0
let windowHooked = false

function ensureObserver(): void {
  if (!resizeObserver && typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => scheduleLayoutPass())
  }
  if (!windowHooked) {
    windowHooked = true
    window.addEventListener('resize', () => scheduleLayoutPass())
  }
}

function isAutoY(box: HTMLElement): boolean {
  if (box.classList.contains('widget-grouped') || box.closest('.widget-group')) return false
  const cfg = boxConfigs.get(box)
  if (!cfg) return false
  return cfg.positionY == null
}

function layoutPass(): void {
  rafId = 0
  const container = document.getElementById('widgets')
  if (!container) return

  const width = container.clientWidth || window.innerWidth || 1
  const height = container.clientHeight || window.innerHeight || 1

  const autoBoxes: HTMLElement[] = []
  const explicitBoxes: HTMLElement[] = []
  for (const el of Array.from(container.children)) {
    if (!(el instanceof HTMLElement)) continue
    if (!el.classList.contains('widget')) continue
    if (el.classList.contains('widget-grouped')) continue
    if (isAutoY(el)) autoBoxes.push(el)
    else explicitBoxes.push(el)
  }

  // Auto-positioned widgets are stacked with an exact pixel gap.
  const heights = autoBoxes.map(box => box.offsetHeight)
  const totalHeight =
    heights.reduce((sum, h) => sum + h, 0) + widgetGap * Math.max(0, autoBoxes.length - 1)
  let cursor = (height - totalHeight) / 2
  autoBoxes.forEach((box, i) => {
    const h = heights[i] ?? 0
    const center = cursor + h / 2
    cursor += h + widgetGap
    const cfg = boxConfigs.get(box) ?? {}
    setEffectivePosition(
      box,
      percent(cfg.positionX, 50),
      clampCenter(center, height, h / 2) / height * 100,
      width,
      height
    )
  })

  // Explicit positions are clamped so saved/imported widgets stay on-screen.
  for (const box of explicitBoxes) {
    const cfg = boxConfigs.get(box) ?? {}
    setEffectivePosition(
      box,
      percent(cfg.positionX, 50),
      percent(cfg.positionY, 50),
      width,
      height
    )
  }

  // Group containers are clamped the same way.
  for (const el of Array.from(container.children)) {
    if (!(el instanceof HTMLElement)) continue
    if (!el.classList.contains('widget-group')) continue
    const cfg = groupConfigs.get(el) ?? {}
    setEffectivePosition(
      el,
      percent(cfg.positionX, 50),
      percent(cfg.positionY, 50),
      width,
      height
    )
  }

  document.dispatchEvent(new Event(LAYOUT_PASS_EVENT))
}

function scheduleLayoutPass(): void {
  if (rafId) return
  rafId = requestAnimationFrame(layoutPass)
}

/** Re-clamps all mounted widgets and groups to the current viewport. */
export function reclampLayout(): void {
  scheduleLayoutPass()
}

/** Sets the vertical gap (in pixels) between auto-positioned widgets. */
export function setWidgetGap(px: unknown): void {
  const next = Math.max(0, num(px, DEFAULT_GAP))
  if (next === widgetGap) return
  widgetGap = next
  scheduleLayoutPass()
}

export function applyWidgetLayout(
  box: HTMLElement,
  config: WidgetConfig | undefined,
  index = 0,
  total = 1
): void {
  const cfg = config ?? {}
  const inGroup = box.classList.contains('widget-grouped') || !!box.closest('.widget-group')

  // Geometry is expressed as CSS custom properties; style.css owns the
  // position/transform/sizing rules.
  box.style.left = ''
  box.style.top = ''
  box.style.transform = ''

  if (inGroup) {
    box.style.removeProperty('--widget-x')
    box.style.removeProperty('--widget-y')
  } else {
    const x = percent(cfg.positionX, 50)
    // Tight centered cluster fallback; auto-positioned widgets are stacked
    // with an exact pixel gap by layoutPass().
    const spread = 16
    const y = percent(cfg.positionY, 50 + (index - (total - 1) / 2) * spread)
    box.style.setProperty('--widget-x', x + '%')
    box.style.setProperty('--widget-y', y + '%')
  }

  const width = cfg.width != null ? num(cfg.width, 0) : null
  if (width != null && width > 0) box.style.setProperty('--widget-width', width + 'px')
  else box.style.removeProperty('--widget-width')

  const height = cfg.height != null ? num(cfg.height, 0) : 0
  if (height > 0) box.style.setProperty('--widget-height', height + 'px')
  else box.style.removeProperty('--widget-height')

  if (cfg.margin != null) box.style.setProperty('--widget-margin', num(cfg.margin, 0) + 'px')
  else box.style.removeProperty('--widget-margin')

  box.dataset.layoutIndex = String(index)
  box.dataset.layoutTotal = String(total)

  boxConfigs.set(box, cfg)
  ensureObserver()
  if (resizeObserver) resizeObserver.observe(box)
  scheduleLayoutPass()
}

export function applyGroupLayout(box: HTMLElement, config: GroupConfig | undefined): void {
  const cfg = config ?? {}
  box.style.left = ''
  box.style.top = ''
  box.style.transform = ''
  box.style.setProperty('--widget-x', percent(cfg.positionX, 50) + '%')
  box.style.setProperty('--widget-y', percent(cfg.positionY, 50) + '%')
  groupConfigs.set(box, cfg)
  ensureObserver()
  if (resizeObserver) resizeObserver.observe(box)
  scheduleLayoutPass()
}

/**
 * Re-applies layout for a single mounted widget, using the auto-layout
 * fallbacks recorded at mount time.
 */
export function relayoutWidget(box: HTMLElement, config: WidgetConfig | undefined): void {
  applyWidgetLayout(
    box,
    config,
    num(box.dataset.layoutIndex, 0),
    num(box.dataset.layoutTotal, 1)
  )
}
