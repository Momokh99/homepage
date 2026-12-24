import type { BackgroundAnimation, BackgroundType, FontFamily, TextAlign } from './types'

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function isBackgroundType(value: unknown): value is BackgroundType {
  return value === 'color' || value === 'image' || value === 'video'
}

export function isBackgroundAnimation(value: unknown): value is BackgroundAnimation {
  return (
    value === 'none' ||
    value === 'gradient' ||
    value === 'stars' ||
    value === 'waves' ||
    value === 'shooting'
  )
}

export function isFontFamily(value: unknown): value is FontFamily {
  return (
    value === 'system' ||
    value === 'serif' ||
    value === 'monospace' ||
    value === 'rounded' ||
    value === 'custom'
  )
}

export function isTextAlign(value: unknown): value is TextAlign {
  return value === 'left' || value === 'center' || value === 'right'
}
