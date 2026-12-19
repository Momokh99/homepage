/**
 * Per-widget and global widget typography / scale styling.
 *
 * Style is stored as optional keys on `settings.widgetStyle` (global) and
 * `instance.config.style` (per-widget override). Values are written to CSS
 * custom properties on the widget box; style.css owns how they are consumed.
 *
 * @module widgetStyle
 */

/** @type {Record<string, string>} */
const FONT_STACKS = {
  system: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif",
  serif: "Georgia, 'Times New Roman', Times, serif",
  monospace: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace",
  rounded: "'Trebuchet MS', 'Segoe UI', Verdana, sans-serif"
}

/** @type {import('./types.js').WidgetStyle} */
export const DEFAULT_WIDGET_STYLE = {
  fontFamily: 'system',
  customFontFamily: '',
  fontScale: 100,
  fontWeight: '400',
  color: '#d9d9d9',
  align: 'center',
  opacity: 100
}

/**
 * Resolves a font family selection to a CSS font-family value.
 *
 * @param {import('./types.js').WidgetStyle} style
 * @returns {string}
 */
function resolveFontFamily(style) {
  const family = style.fontFamily
  if (!family) return ''
  if (family === 'custom') {
    const custom = typeof style.customFontFamily === 'string' ? style.customFontFamily.trim() : ''
    return custom
  }
  return FONT_STACKS[family] || ''
}

/**
 * Applies global and per-widget style overrides to a widget box.
 * Only explicitly stored keys produce custom properties, so unstyled widgets
 * keep their stylesheet defaults unchanged.
 *
 * @param {HTMLElement} box
 * @param {import('./types.js').WidgetStyle | undefined} globalStyle
 * @param {import('./types.js').WidgetStyle | undefined} localStyle
 */
export function applyWidgetStyle(box, globalStyle, localStyle) {
  const merged = { ...(globalStyle || {}), ...(localStyle || {}) }

  if ('fontFamily' in merged || 'customFontFamily' in merged) {
    const family = resolveFontFamily(merged)
    if (family) box.style.setProperty('--widget-font-family', family)
    else box.style.removeProperty('--widget-font-family')
  }

  const scale = Number(merged.fontScale)
  if (merged.fontScale != null && Number.isFinite(scale) && scale > 0) {
    box.style.setProperty('--widget-font-scale', String(scale / 100))
  } else {
    box.style.removeProperty('--widget-font-scale')
  }

  if (merged.fontWeight != null && String(merged.fontWeight).trim()) {
    box.style.setProperty('--widget-font-weight', String(merged.fontWeight))
  } else {
    box.style.removeProperty('--widget-font-weight')
  }

  if (typeof merged.color === 'string' && merged.color.trim()) {
    box.style.setProperty('--widget-color', merged.color)
  } else {
    box.style.removeProperty('--widget-color')
  }

  if (typeof merged.align === 'string' && merged.align.trim()) {
    box.style.setProperty('--widget-align', merged.align)
  } else {
    box.style.removeProperty('--widget-align')
  }

  const opacity = Number(merged.opacity)
  if (merged.opacity != null && Number.isFinite(opacity)) {
    box.style.setProperty('--widget-opacity', String(Math.min(100, Math.max(0, opacity)) / 100))
  } else {
    box.style.removeProperty('--widget-opacity')
  }
}
