import { renderSchemaForm } from './schemaForm'
import { renderWidgetColorPicker } from './colorPicker'
import { DEFAULT_WIDGET_STYLE } from './widgetStyle'
import type { BackgroundConfig, Field, WidgetStyle } from './types'

export interface WidgetStyleFormOptions {
  /** Current background; drives the sampled colour swatches. */
  background?: BackgroundConfig
}

/**
 * Renders the typography / scale controls shared by the Appearance tab
 * (global style) and each widget's Style section (per-widget overrides).
 */
export function renderWidgetStyleForm(
  style: WidgetStyle | undefined,
  onChange: (key: string, value: unknown) => void,
  baseStyle?: WidgetStyle,
  options?: WidgetStyleFormOptions
): HTMLDivElement {
  const values: WidgetStyle = { ...DEFAULT_WIDGET_STYLE, ...(baseStyle ?? {}), ...(style ?? {}) }

  const schema: Field[] = [
    {
      key: 'fontFamily',
      label: 'Font Family',
      type: 'select',
      options: ['system', 'serif', 'monospace', 'rounded', 'custom'],
      optionLabels: {
        system: 'System',
        serif: 'Serif',
        monospace: 'Monospace',
        rounded: 'Rounded',
        custom: 'Custom'
      }
    },
    { key: 'customFontFamily', label: 'Custom Font', type: 'text' },
    { key: 'fontScale', label: 'Font Scale %', type: 'range', min: 50, max: 200, step: 5 },
    { key: 'fontWeight', label: 'Font Weight', type: 'select', options: ['300', '400', '500', '600', '700'] },
    { key: 'align', label: 'Alignment', type: 'select', options: ['left', 'center', 'right'] },
    { key: 'opacity', label: 'Opacity %', type: 'range', min: 0, max: 100, step: 5 }
  ]

  const wrap = document.createElement('div')
  wrap.className = 'widget-style-form'
  wrap.append(renderSchemaForm(schema, values, onChange))
  wrap.append(renderWidgetColorPicker(style?.color, {
    label: 'Text Color',
    background: options?.background,
    fallback: baseStyle?.color ?? DEFAULT_WIDGET_STYLE.color ?? '#d9d9d9',
    onChange: (color) => onChange('color', color)
  }))
  return wrap
}
