import { isRecord } from './config'
import type {
  BackgroundConfig,
  BackgroundAnimation,
  FontFamily,
  GroupConfig,
  Settings,
  TextAlign,
  WidgetConfig,
  WidgetInstance,
  WidgetStyle
} from './types'

const LAYOUT_NUMBER_KEYS = ['positionX', 'positionY', 'width', 'height', 'margin'] as const

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isBackgroundAnimation(value: unknown): value is BackgroundAnimation {
  return (
    value === 'none' ||
    value === 'gradient' ||
    value === 'stars' ||
    value === 'waves' ||
    value === 'shooting'
  )
}

function isFontFamily(value: unknown): value is FontFamily {
  return (
    value === 'system' ||
    value === 'serif' ||
    value === 'monospace' ||
    value === 'rounded' ||
    value === 'custom'
  )
}

function isTextAlign(value: unknown): value is TextAlign {
  return value === 'left' || value === 'center' || value === 'right'
}

function parseBackground(raw: unknown): BackgroundConfig {
  const background: BackgroundConfig = {}
  if (!isRecord(raw)) return background

  if (raw.type === 'color' || raw.type === 'image' || raw.type === 'video') {
    background.type = raw.type
  }
  if (typeof raw.value === 'string') background.value = raw.value
  if (isFiniteNumber(raw.blur)) background.blur = raw.blur
  if (isFiniteNumber(raw.dim)) background.dim = raw.dim
  if (isBackgroundAnimation(raw.animation)) background.animation = raw.animation
  return background
}

function parseWidgetStyle(raw: unknown): WidgetStyle {
  const style: WidgetStyle = {}
  if (!isRecord(raw)) return style

  if (isFontFamily(raw.fontFamily)) style.fontFamily = raw.fontFamily
  if (typeof raw.customFontFamily === 'string') style.customFontFamily = raw.customFontFamily
  if (isFiniteNumber(raw.fontScale)) style.fontScale = raw.fontScale
  if (typeof raw.fontWeight === 'string') style.fontWeight = raw.fontWeight
  if (typeof raw.color === 'string') style.color = raw.color
  if (isTextAlign(raw.align)) style.align = raw.align
  if (isFiniteNumber(raw.opacity)) style.opacity = raw.opacity
  return style
}

function parseGroup(raw: unknown): GroupConfig {
  const group: GroupConfig = {}
  if (!isRecord(raw)) return group
  if (isFiniteNumber(raw.positionX)) group.positionX = raw.positionX
  if (isFiniteNumber(raw.positionY)) group.positionY = raw.positionY
  return group
}

/**
 * Validates the shared layout/style keys and keeps widget-specific keys for
 * the owning widget module to coerce when it renders.
 */
function parseWidgetConfig(raw: Record<string, unknown>): WidgetConfig {
  const config: WidgetConfig = { ...raw }

  if (typeof config.group !== 'string') delete config.group
  for (const key of LAYOUT_NUMBER_KEYS) {
    if (!isFiniteNumber(config[key])) delete config[key]
  }
  if (isRecord(raw.style)) config.style = parseWidgetStyle(raw.style)
  else delete config.style
  if (typeof config.customCSS !== 'string') delete config.customCSS

  return config
}

function parseWidgets(raw: unknown): WidgetInstance[] {
  if (!Array.isArray(raw)) return []
  const widgets: WidgetInstance[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const { instanceId, type } = item
    if (typeof instanceId !== 'string' || !instanceId) continue
    if (typeof type !== 'string' || !type) continue
    const instance: WidgetInstance = { instanceId, type }
    if (isRecord(item.config)) instance.config = parseWidgetConfig(item.config)
    widgets.push(instance)
  }
  return widgets
}

function parseGroups(raw: unknown): Record<string, GroupConfig> {
  const groups: Record<string, GroupConfig> = {}
  if (!isRecord(raw)) return groups
  for (const [name, value] of Object.entries(raw)) {
    if (!isRecord(value)) continue
    groups[name] = parseGroup(value)
  }
  return groups
}

/**
 * Normalizes a persisted settings value into the `Settings` shape. Missing or
 * malformed fields are omitted rather than trusted, so callers keep their
 * existing first-run and default-fallback behavior.
 */
export function parseSettings(raw: unknown): Settings {
  const settings: Settings = {}
  if (!isRecord(raw)) return settings

  if (typeof raw.initialized === 'boolean') settings.initialized = raw.initialized
  if (typeof raw.setupComplete === 'boolean') settings.setupComplete = raw.setupComplete
  if (isRecord(raw.background)) settings.background = parseBackground(raw.background)
  if (isRecord(raw.widgetStyle)) settings.widgetStyle = parseWidgetStyle(raw.widgetStyle)
  if (isFiniteNumber(raw.widgetGap)) settings.widgetGap = raw.widgetGap
  if (Array.isArray(raw.widgets)) settings.widgets = parseWidgets(raw.widgets)
  if (isRecord(raw.groups)) settings.groups = parseGroups(raw.groups)

  return settings
}

export async function loadSettings(): Promise<Settings> {
  const result: unknown = await browser.storage.local.get('settings')
  if (!isRecord(result)) return {}
  return parseSettings(result.settings)
}

export function saveSettings(settings: Settings): Promise<void> {
  return browser.storage.local.set({ settings })
}
