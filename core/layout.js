const MIN_PERCENT = 4
const MAX_PERCENT = 96
const DEFAULT_GAP = 32

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function num(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function percent(value, fallback) {
  return Math.min(MAX_PERCENT, Math.max(MIN_PERCENT, num(value, fallback)))
}

/** @type {WeakMap<HTMLElement, Record<string, any>>} */
const boxConfigs = new WeakMap()
let widgetGap = DEFAULT_GAP
/** @type {ResizeObserver | null} */
let resizeObserver = null
let rafId = 0
let windowHooked = false

function ensureObserver() {
  if (!resizeObserver && typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => scheduleAutoLayout())
  }
  if (!windowHooked) {
    windowHooked = true
    window.addEventListener('resize', () => scheduleAutoLayout())
  }
}

function isAutoY(box) {
  if (box.classList.contains('widget-grouped') || box.closest('.widget-group')) return false
  const cfg = boxConfigs.get(box)
  if (!cfg) return false
  return cfg.positionY == null
}

function autoLayout() {
  rafId = 0
  const container = document.getElementById('widgets')
  if (!container) return

  /** @type {HTMLElement[]} */
  const boxes = []
  for (const el of container.children) {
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
    const center = cursor + heights[i] / 2
    cursor += heights[i] + widgetGap
    box.style.setProperty('--widget-y', (center / viewportHeight) * 100 + '%')
  })
}

function scheduleAutoLayout() {
  if (rafId) return
  rafId = requestAnimationFrame(autoLayout)
}

/**
 * Sets the vertical gap (in pixels) between auto-positioned widgets.
 *
 * @param {unknown} px
 */
export function setWidgetGap(px) {
  const next = Math.max(0, num(px, DEFAULT_GAP))
  if (next === widgetGap) return
  widgetGap = next
  scheduleAutoLayout()
}

/**
 * @param {HTMLElement} box
 * @param {Record<string, any> | undefined} config
 * @param {number} [index]
 * @param {number} [total]
 */
export function applyWidgetLayout(box, config, index = 0, total = 1) {
  const cfg = config || {}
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

/**
 * @param {HTMLElement} box
 * @param {Record<string, any> | undefined} config
 */
export function applyGroupLayout(box, config) {
  const cfg = config || {}
  box.style.left = ''
  box.style.top = ''
  box.style.transform = ''
  box.style.setProperty('--widget-x', percent(cfg.positionX, 50) + '%')
  box.style.setProperty('--widget-y', percent(cfg.positionY, 50) + '%')
}

/**
 * Re-applies layout for a single mounted widget, using the auto-layout
 * fallbacks recorded at mount time.
 *
 * @param {HTMLElement} box
 * @param {Record<string, any> | undefined} config
 */
export function relayoutWidget(box, config) {
  applyWidgetLayout(
    box,
    config,
    num(box.dataset.layoutIndex, 0),
    num(box.dataset.layoutTotal, 1)
  )
}
