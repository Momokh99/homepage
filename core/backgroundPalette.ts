/**
 * Derives a small readable widget colour palette from the current background
 * (uploaded image or video frame, solid colour, gradient, or animated backdrop).
 * @module backgroundPalette
 */

import { loadImageBlob, loadVideoBlob } from './imageStore'
import { getBackgroundSourceVersion } from './theme'
import type { BackgroundConfig } from './types'

/** Neutral fallback swatches used while sampling or when media cannot be read. */
export const FALLBACK_WIDGET_COLORS: readonly string[] = [
  '#ffffff',
  '#f3e9d2',
  '#7df9ff',
  '#9ef0c0',
  '#ffd27d',
  '#ff9ec7'
]

const SAMPLE_SIZE = 32
const MAX_HUES = 4
const LOAD_TIMEOUT_MS = 1500
/** Hues used by the animated gradient background in `theme.ts`. */
const GRADIENT_HUES: readonly number[] = [220, 260, 200, 280]

type Hsl = { h: number; s: number; l: number }

type PalettePick = { h: number; s: number; weight: number }

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function rgbToHsl(r: number, g: number, b: number): Hsl {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  const d = max - min
  let h = 0
  let s = 0
  if (d > 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
    else if (max === gn) h = (bn - rn) / d + 2
    else h = (rn - gn) / d + 4
    h *= 60
  }
  return { h, s, l }
}

function hslToHex(h: number, s: number, l: number): string {
  const hn = ((h % 360) + 360) % 360
  const sn = clamp(s, 0, 1)
  const ln = clamp(l, 0, 1)
  const c = (1 - Math.abs(2 * ln - 1)) * sn
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1))
  const m = ln - c / 2
  let r = 0
  let g = 0
  let b = 0
  if (hn < 60) {
    r = c
    g = x
  } else if (hn < 120) {
    r = x
    g = c
  } else if (hn < 180) {
    g = c
    b = x
  } else if (hn < 240) {
    g = x
    b = c
  } else if (hn < 300) {
    r = x
    b = c
  } else {
    r = c
    b = x
  }
  const toHex = (v: number): string =>
    Math.round(clamp(v + m, 0, 1) * 255)
      .toString(16)
      .padStart(2, '0')
  return '#' + toHex(r) + toHex(g) + toHex(b)
}

/** Normalizes any CSS colour to RGB channels via a canvas context. */
function parseCssColor(value: unknown): { r: number; g: number; b: number } | null {
  if (typeof value !== 'string' || !value.trim()) return null
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#000000'
  ctx.fillStyle = value
  const normalized = ctx.fillStyle
  if (typeof normalized !== 'string') return null
  if (normalized.startsWith('#')) {
    const hex = normalized.slice(1)
    if (hex.length === 6) {
      const n = Number.parseInt(hex, 16)
      if (Number.isFinite(n)) {
        return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
      }
    }
    return null
  }
  const m = normalized.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/)
  if (!m) return null
  const r = Number(m[1])
  const g = Number(m[2])
  const b = Number(m[3])
  if (![r, g, b].every(Number.isFinite)) return null
  return { r, g, b }
}

/** Draws the centre square of a media source into a small sampling canvas. */
function drawToSampleCanvas(
  source: CanvasImageSource,
  width: number,
  height: number
): HTMLCanvasElement | null {
  if (width <= 0 || height <= 0) return null
  const canvas = document.createElement('canvas')
  canvas.width = SAMPLE_SIZE
  canvas.height = SAMPLE_SIZE
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  const side = Math.min(width, height)
  const sx = (width - side) / 2
  const sy = (height - side) / 2
  ctx.drawImage(source, sx, sy, side, side, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE)
  return canvas
}

function waitWithTimeout(promise: Promise<boolean>, ms: number): Promise<boolean> {
  return new Promise(resolve => {
    const timer = window.setTimeout(() => resolve(false), ms)
    void promise.then(ok => {
      window.clearTimeout(timer)
      resolve(ok)
    })
  })
}

async function sampleImageCanvas(blob: Blob): Promise<HTMLCanvasElement | null> {
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    const loaded = new Promise<boolean>(resolve => {
      img.onload = () => resolve(true)
      img.onerror = () => resolve(false)
      img.src = url
    })
    if (!(await waitWithTimeout(loaded, LOAD_TIMEOUT_MS))) return null
    return drawToSampleCanvas(img, img.naturalWidth || img.width, img.naturalHeight || img.height)
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function sampleVideoCanvas(blob: Blob): Promise<HTMLCanvasElement | null> {
  const url = URL.createObjectURL(blob)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  try {
    const ready = new Promise<boolean>(resolve => {
      video.addEventListener('loadeddata', () => resolve(true), { once: true })
      video.addEventListener('error', () => resolve(false), { once: true })
      video.src = url
      video.load()
    })
    if (!(await waitWithTimeout(ready, LOAD_TIMEOUT_MS))) return null
    if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) return null
    return drawToSampleCanvas(video, video.videoWidth, video.videoHeight)
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

function extractSample(
  canvas: HTMLCanvasElement
): { picks: PalettePick[]; meanLum: number } | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  let data: ImageData
  try {
    data = ctx.getImageData(0, 0, canvas.width, canvas.height)
  } catch {
    return null
  }
  const px = data.data
  const bins = new Map<number, { weight: number; sat: number; hueX: number; hueY: number }>()
  let lumSum = 0
  let opaque = 0
  for (let i = 0; i + 3 < px.length; i += 4) {
    const r = px[i] ?? 0
    const g = px[i + 1] ?? 0
    const b = px[i + 2] ?? 0
    const a = px[i + 3] ?? 0
    if (a < 20) continue
    lumSum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
    opaque++
    const { h, s } = rgbToHsl(r, g, b)
    if (s < 0.12) continue
    const bin = Math.floor(h / 30) % 12
    const entry = bins.get(bin) ?? { weight: 0, sat: 0, hueX: 0, hueY: 0 }
    const weight = 0.25 + s
    const rad = (h * Math.PI) / 180
    entry.weight += weight
    entry.sat += s * weight
    entry.hueX += Math.cos(rad) * weight
    entry.hueY += Math.sin(rad) * weight
    bins.set(bin, entry)
  }
  if (opaque === 0) return null
  const picks: PalettePick[] = []
  for (const entry of bins.values()) {
    if (entry.weight <= 0) continue
    const h = ((Math.atan2(entry.hueY, entry.hueX) * 180) / Math.PI + 360) % 360
    picks.push({ h, s: entry.sat / entry.weight, weight: entry.weight })
  }
  picks.sort((a, b) => b.weight - a.weight)
  const distinct: PalettePick[] = []
  for (const pick of picks) {
    const isFar = distinct.every(other => {
      const diff = Math.abs(other.h - pick.h)
      return Math.min(diff, 360 - diff) >= 25
    })
    if (isFar) distinct.push(pick)
    if (distinct.length >= MAX_HUES) break
  }
  return { picks: distinct, meanLum: lumSum / opaque }
}

function dedupe(colors: readonly string[]): string[] {
  const out: string[] = []
  for (const color of colors) {
    if (!out.includes(color)) out.push(color)
  }
  return out
}

function pickLightness(lightText: boolean, index: number): number {
  const base = lightText ? 0.8 : 0.22
  const offsets = lightText ? [0, 0.06, -0.08, 0.1] : [0, 0.06, -0.06, 0.1]
  return clamp(base + (offsets[index] ?? 0), 0.12, 0.9)
}

function buildPalette(
  hues: readonly PalettePick[],
  meanLum: number,
  dim: number
): string[] {
  const effectiveLum = meanLum * (1 - clamp(dim, 0, 80) / 100)
  const lightText = effectiveLum < 0.5
  const neutral = lightText ? '#ffffff' : '#111111'

  if (hues.length === 0) {
    // Grayscale or unreadable media: keep a neutral, background-luminance ramp.
    const base = lightText ? 0.82 : 0.2
    const offsets = lightText ? [0, -0.12, -0.24, 0.1] : [0, 0.12, 0.22, 0.1]
    const grays = offsets.map(o => hslToHex(0, 0, clamp(base + o, 0.08, 0.94)))
    return dedupe([neutral, ...grays])
  }

  const colors: string[] = []
  for (let i = 0; i < MAX_HUES; i++) {
    const own = hues[i]
    let hue: number
    let saturation: number
    if (own) {
      hue = own.h
      saturation = own.s
    } else {
      // Fewer than MAX_HUES distinct hues: derive nearby variations.
      const base = hues[0]
      if (!base) break
      const step = i
      const shift = (step % 2 === 1 ? 1 : -1) * Math.ceil(step / 2) * 26
      hue = base.h + shift
      saturation = base.s
    }
    const sat = clamp(saturation, 0.42, 0.86)
    colors.push(hslToHex(hue, sat, pickLightness(lightText, i)))
  }
  return dedupe([neutral, ...colors])
}

function paletteFromColor(value: string | undefined, dim: number): string[] | null {
  const rgb = parseCssColor(value)
  if (!rgb) return null
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b)
  const lum = (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255
  const effectiveLum = lum * (1 - clamp(dim, 0, 80) / 100)
  const lightText = effectiveLum < 0.5
  const sat = clamp(hsl.s, 0.45, 0.85)
  const hueShifts = [0, 28, -28, 56]
  const colors = hueShifts.map((shift, i) =>
    hslToHex(hsl.h + shift, sat, pickLightness(lightText, i))
  )
  const neutral = lightText ? '#ffffff' : '#111111'
  return dedupe([neutral, ...colors])
}

function paletteFromGradient(dim: number): string[] {
  const hues: PalettePick[] = GRADIENT_HUES.map(h => ({ h, s: 0.62, weight: 1 }))
  return buildPalette(hues, 0.22, dim)
}

async function computePalette(bg: BackgroundConfig): Promise<string[]> {
  const type = bg.type ?? 'color'
  const dim = typeof bg.dim === 'number' ? bg.dim : 0

  if (type === 'video') {
    const blob = await loadVideoBlob()
    const canvas = blob ? await sampleVideoCanvas(blob) : null
    const extracted = canvas ? extractSample(canvas) : null
    if (!extracted) return [...FALLBACK_WIDGET_COLORS]
    return buildPalette(extracted.picks, extracted.meanLum, dim)
  }

  if (bg.animation === 'gradient') return paletteFromGradient(dim)

  if (type === 'image') {
    const blob = await loadImageBlob()
    const canvas = blob ? await sampleImageCanvas(blob) : null
    const extracted = canvas ? extractSample(canvas) : null
    if (!extracted) return [...FALLBACK_WIDGET_COLORS]
    return buildPalette(extracted.picks, extracted.meanLum, dim)
  }

  return paletteFromColor(bg.value, dim) ?? buildPalette([], 0.25, dim)
}

function paletteKey(bg: BackgroundConfig): string {
  return [
    bg.type ?? 'color',
    bg.value ?? '',
    bg.animation ?? 'none',
    bg.dim ?? 0,
    getBackgroundSourceVersion()
  ].join('|')
}

let cachedKey = ''
let cachedPromise: Promise<string[]> | null = null
let cachedValue: { key: string; colors: string[] } | null = null

/** Samples the background and caches the resulting readable swatch colours. */
export function sampleBackgroundPalette(bg: BackgroundConfig): Promise<string[]> {
  const key = paletteKey(bg)
  if (cachedValue?.key === key) return Promise.resolve([...cachedValue.colors])
  if (cachedKey === key && cachedPromise) return cachedPromise
  cachedKey = key
  const promise = computePalette(bg)
    .catch(() => [...FALLBACK_WIDGET_COLORS])
    .then(colors => {
      const copy = [...colors]
      if (cachedKey === key) {
        cachedValue = { key, colors: copy }
        cachedPromise = null
      }
      return copy
    })
  cachedPromise = promise
  return promise
}

/** Returns the palette synchronously when it is already cached. */
export function getCachedBackgroundPalette(bg: BackgroundConfig): string[] | null {
  if (!cachedValue || cachedValue.key !== paletteKey(bg)) return null
  return [...cachedValue.colors]
}

export const BACKGROUND_PALETTE_EVENT = 'homepage:background-palette'

/** Lets mounted colour pickers resample after an in-place background colour change. */
export function notifyBackgroundPaletteChanged(): void {
  document.dispatchEvent(new Event(BACKGROUND_PALETTE_EVENT))
}
