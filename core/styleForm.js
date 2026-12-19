import { renderSchemaForm } from './schemaForm.js'
import { DEFAULT_WIDGET_STYLE } from './widgetStyle.js'

/**
 * Renders the typography / scale controls shared by the Appearance tab
 * (global style) and each widget's Style section (per-widget overrides).
 *
 * @param {import('./types.js').WidgetStyle | undefined} style
 * @param {(key: string, value: any) => void} onChange
 * @param {import('./types.js').WidgetStyle | undefined} [baseStyle]
 * @returns {HTMLDivElement}
 */
export function renderWidgetStyleForm(style, onChange, baseStyle) {
  const values = { ...DEFAULT_WIDGET_STYLE, ...(baseStyle || {}), ...(style || {}) }

  /** @type {import('./types.js').Field[]} */
  const schema = [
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
    { key: 'color', label: 'Text Color', type: 'color' },
    { key: 'align', label: 'Alignment', type: 'select', options: ['left', 'center', 'right'] },
    { key: 'opacity', label: 'Opacity %', type: 'range', min: 0, max: 100, step: 5 }
  ]

  return renderSchemaForm(schema, values, onChange)
}
