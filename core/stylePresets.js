/**
 * One-click typography presets for the Appearance tab's Widget Style section.
 *
 * Each preset fills `settings.widgetStyle`; individual controls stay editable
 * afterwards and per-widget overrides still win.
 *
 * @module stylePresets
 */

/** @type {{ id: string, label: string, style: import('./types.js').WidgetStyle }[]} */
export const WIDGET_STYLE_PRESETS = [
  { id: 'default', label: 'Default', style: {} },
  {
    id: 'minimal',
    label: 'Minimal',
    style: { fontFamily: 'system', customFontFamily: '', fontWeight: '300', color: '#e6e6e6', align: 'center' }
  },
  {
    id: 'mono',
    label: 'Mono',
    style: { fontFamily: 'monospace', customFontFamily: '', fontWeight: '400', color: '#d3d3d3' }
  },
  {
    id: 'bold',
    label: 'Bold',
    style: { fontFamily: 'system', customFontFamily: '', fontWeight: '700', color: '#ffffff' }
  },
  {
    id: 'soft',
    label: 'Soft',
    style: { fontFamily: 'rounded', customFontFamily: '', fontWeight: '400', color: '#ece2d0' }
  },
  {
    id: 'neon',
    label: 'Neon',
    style: { fontFamily: 'monospace', customFontFamily: '', fontWeight: '500', color: '#7df9ff' }
  },
  {
    id: 'paper',
    label: 'Paper',
    style: { fontFamily: 'serif', customFontFamily: '', fontWeight: '400', color: '#f3e9d2' }
  },
  {
    id: 'terminal',
    label: 'Terminal',
    style: { fontFamily: 'monospace', customFontFamily: '', fontWeight: '400', color: '#7cfc8a' }
  }
]

/**
 * @param {import('./types.js').WidgetStyle | undefined} current
 * @returns {string | null}
 */
function activePresetId(current) {
  const style = /** @type {Record<string, any>} */ (current || {})
  if (Object.keys(style).length === 0) return 'default'
  for (const preset of WIDGET_STYLE_PRESETS) {
    if (preset.id === 'default') continue
    const target = /** @type {Record<string, any>} */ (preset.style)
    const keys = Object.keys(target)
    if (keys.every(key => String(style[key] ?? '') === String(target[key] ?? ''))) {
      return preset.id
    }
  }
  return null
}

/**
 * @param {import('./types.js').WidgetStyle | undefined} current
 * @param {(style: import('./types.js').WidgetStyle) => void} onApply
 * @returns {HTMLDivElement}
 */
export function renderStylePresets(current, onApply) {
  const wrap = document.createElement('div')
  wrap.className = 'style-presets'

  const label = document.createElement('div')
  label.className = 'style-presets-label'
  label.textContent = 'Presets'
  wrap.append(label)

  const chips = document.createElement('div')
  chips.className = 'style-presets-chips'
  const active = activePresetId(current)

  for (const preset of WIDGET_STYLE_PRESETS) {
    const btn = document.createElement('button')
    btn.className = 'style-preset-chip' + (preset.id === active ? ' active' : '')
    btn.textContent = preset.label
    btn.addEventListener('click', () => onApply(preset.style))
    chips.append(btn)
  }

  wrap.append(chips)
  return wrap
}
