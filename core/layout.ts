import type { GroupConfig, WidgetConfig } from './types'

const MIN_PERCENT = 4
const MAX_PERCENT = 96
const DEFAULT_GAP = 32

/** Coerces a value to a finite number, falling back when it is not numeric. */
function num(value: unknown, fallback: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function percent(value: unknown, fallback: number): number {
  return Math.min(MAX_PERCENT, Math.max(MIN_PERCENT, num(value, fallback)))
}

const boxConfigs = new WeakMap<HTMLElement, WidgetConfig>()
let widgetGap = DEFAULT_GAP
let resizeObserver: ResizeObserver | null = null
let rafId = 0
let windowHooked = false

function ensureObserver(): void {
  if (!resizeObserver && typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => scheduleAutoLayout())
  }
  if (!windowHooked) {
    windowHooked = true
    window.addEventListener('resize', () => scheduleAutoLayout())
  }
}

function isAutoY(box: HTMLElement): boolean {
  if (box.classList.contains('widget-grouped') || box.closest('.widget-group')) return false
  const cfg = boxConfigs.get(box)
  if (!cfg) return false
  return cfg.positionY == null
}

function autoLayout(): void {
  rafId = 0
  const container = document.getElementById('widgets')
  if (!container) return

  const boxes: HTMLElement[] = []
  for (const el of Array.from(container.children)) {
    if (!(el instanceof HTMLElement)) continue
    if (!el.classList.contains('widget')) continue
    if (el.classList.contains('widget-grouped')) continue
    if (!isAutoY(el)) continue
    boxes.push(el)
  }
  if (boxes.length === 0) return

  const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 1
  const heights = boxes.map(box => box.offsetHeight)
  const totalHeight =
    heights.reduce((sum, h) => sum + h, 0) + widgetGap * Math.max(0, boxes.length - 1)

  let cursor = (viewportHeight - totalHeight) / 2
  boxes.forEach((box, i) => {
    const height = heights[i] ?? 0
    const center = cursor + height / 2
    cursor += height + widgetGap
    box.style.setProperty('--widget-y', (center / viewportHeight) * 100 + '%')
  })
}

function scheduleAutoLayout(): void {
  if (rafId) return
  rafId = requestAnimationFrame(autoLayout)
}

/** Sets the vertical gap (in pixels) between auto-positioned widgets. */
export function setWidgetGap(px: unknown): void {
  const next = Math.max(0, num(px, DEFAULT_GAP))
  if (next === widgetGap) return
  widgetGap = next
  scheduleAutoLayout()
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
    // with an exact pixel gap by autoLayout().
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
  scheduleAutoLayout()
}

export function applyGroupLayout(box: HTMLElement, config: GroupConfig | undefined): void {
  const cfg = config ?? {}
  box.style.left = ''
  box.style.top = ''
  box.style.transform = ''
  box.style.setProperty('--widget-x', percent(cfg.positionX, 50) + '%')
  box.style.setProperty('--widget-y', percent(cfg.positionY, 50) + '%')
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
