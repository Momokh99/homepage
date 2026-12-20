/**
 * Central type definitions for the extension.
 * @module types
 */

export type BackgroundType = 'color' | 'image' | 'video'

export type BackgroundAnimation = 'none' | 'gradient' | 'stars' | 'waves' | 'shooting'

export type BackgroundConfig = {
  type?: BackgroundType
  value?: string
  blur?: number
  dim?: number
  animation?: BackgroundAnimation
}

export type FontFamily = 'system' | 'serif' | 'monospace' | 'rounded' | 'custom'

export type TextAlign = 'left' | 'center' | 'right'

export type WidgetStyle = {
  fontFamily?: FontFamily
  customFontFamily?: string
  fontScale?: number
  fontWeight?: string
  color?: string
  align?: TextAlign
  opacity?: number
}

export type GroupConfig = {
  positionX?: number
  positionY?: number
}

/**
 * Settings bag for one widget instance: shared layout/style keys plus
 * widget-specific settings. Stored data is untrusted, so widget-specific
 * values stay `unknown` until the owning widget module reads them.
 */
export type WidgetConfig = {
  group?: string
  positionX?: number
  positionY?: number
  width?: number
  height?: number
  margin?: number
  style?: WidgetStyle
  customCSS?: string
  [key: string]: unknown
}

export type WidgetInstance = {
  instanceId: string
  type: string
  config?: WidgetConfig
}

export type Settings = {
  initialized?: boolean
  setupComplete?: boolean
  background?: BackgroundConfig
  widgetStyle?: WidgetStyle
  widgetGap?: number
  widgets?: WidgetInstance[]
  groups?: Record<string, GroupConfig>
}

type FieldBase = {
  key: string
  label: string
}

export type TextField = FieldBase & { type: 'text' }
export type NumberField = FieldBase & { type: 'number'; min?: number; max?: number; step?: number }
export type RangeField = FieldBase & { type: 'range'; min?: number; max?: number; step?: number }
export type SelectField = FieldBase & {
  type: 'select'
  options: string[]
  optionLabels?: Record<string, string>
}
export type ToggleField = FieldBase & { type: 'toggle' }
export type ColorField = FieldBase & { type: 'color' }
export type ListField = FieldBase & {
  type: 'list'
  itemSchema: Field[]
  itemDefaults?: Record<string, unknown>
}
export type TextareaField = FieldBase & { type: 'textarea'; rows?: number; placeholder?: string }

/**
 * A single settings control description. Discriminated on `type` so that a
 * typo in a widget's `settingsSchema` is a type error rather than a control
 * that silently renders as nothing.
 */
export type Field =
  | TextField
  | NumberField
  | RangeField
  | SelectField
  | ToggleField
  | ColorField
  | ListField
  | TextareaField

/**
 * Contract every widget exposes to the registry, settings UI and page
 * bootstrap. Widget modules keep their own typed config and coerced reads;
 * this boundary only needs the shared shape.
 */
export interface RegisteredWidget {
  readonly id: string
  readonly name: string
  readonly defaults: Readonly<Record<string, unknown>>
  readonly settingsSchema: readonly Field[]
  render(box: HTMLElement, config: WidgetConfig): void
}
