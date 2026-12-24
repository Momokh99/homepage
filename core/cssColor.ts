/** Shared helpers for normalizing CSS colours. */

export type RgbColor = { r: number; g: number; b: number }

function hexToRgb(hex: string): RgbColor | null {
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return null
  const n = Number.parseInt(hex, 16)
  if (!Number.isFinite(n)) return null
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}

/** Normalizes any CSS colour to RGB channels via a canvas context. */
export function parseCssColor(value: unknown): RgbColor | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const trimmed = value.trim()

  const direct = hexToRgb(trimmed.replace(/^#/, ''))
  if (direct) return direct

  if (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    !CSS.supports('color', trimmed)
  ) {
    return null
  }

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#000000'
  ctx.fillStyle = trimmed
  const normalized = ctx.fillStyle
  if (typeof normalized !== 'string') return null
  if (normalized.startsWith('#')) return hexToRgb(normalized.slice(1))

  const m = normalized.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/)
  if (!m) return null
  const r = Number(m[1])
  const g = Number(m[2])
  const b = Number(m[3])
  if (![r, g, b].every(Number.isFinite)) return null
  return { r, g, b }
}

/** Formats RGB channels as a lowercase #rrggbb colour. */
export function rgbToHex({ r, g, b }: RgbColor): string {
  return '#' + [r, g, b].map(n => n.toString(16).padStart(2, '0')).join('')
}

/**
 * Normalizes any CSS color (hsl(), rgb(), named, …) to #rrggbb so it can
 * be displayed in <input type="color">.
 */
export function toHexColor(value: unknown, fallback = '#ffffff'): string {
  if (typeof value !== 'string' || !value) return fallback
  const rgb = parseCssColor(value)
  return rgb ? rgbToHex(rgb) : fallback
}
