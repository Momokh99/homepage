import { loadImageBlob, loadVideoBlob } from './imageStore'
import type { BackgroundConfig } from './types'

let currentUrl: string | null = null
let currentImageBlob: Blob | null = null
let videoEl: HTMLVideoElement | null = null
let currentVideoUrl: string | null = null
let currentVideoBlob: Blob | null = null
let applyGeneration = 0
let videoHooksBound = false
let canvasHooksBound = false
let imageSourceVersion = 0
let loadedImageSourceVersion = -1
let videoSourceVersion = 0
let loadedVideoSourceVersion = -1

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function ensureVideoHooks(): void {
  if (videoHooksBound) return
  videoHooksBound = true

  document.addEventListener('visibilitychange', () => {
    syncVideoPlayback()
  })
  window.addEventListener('pagehide', () => {
    videoEl?.pause()
  })
  window.addEventListener('pageshow', () => {
    syncVideoPlayback()
  })

  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (): void => {
      syncVideoPlayback()
    }
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange)
    else if (typeof mq.addListener === 'function') mq.addListener(onChange)
  }
}

function shouldPauseBackground(): boolean {
  if (document.hidden || prefersReducedMotion()) return true
  return Boolean(document.querySelector('.setup-overlay'))
}

function syncVideoPlayback(): void {
  const el = videoEl
  if (!el) return
  if (shouldPauseBackground()) {
    el.pause()
    return
  }
  void el.play().catch(() => {})
}

function clearImageUrl(): void {
  if (currentUrl) {
    URL.revokeObjectURL(currentUrl)
    currentUrl = null
  }
}

function stopVideo(): void {
  if (videoEl) {
    videoEl.pause()
    videoEl.removeAttribute('src')
    videoEl.load()
    videoEl.remove()
    videoEl = null
  }
  if (currentVideoUrl) {
    URL.revokeObjectURL(currentVideoUrl)
    currentVideoUrl = null
  }
  currentVideoBlob = null
  loadedVideoSourceVersion = -1
}

/** Invalidate the cached video blob after an upload/remove. */
export function noteVideoSourceChanged(): void {
  videoSourceVersion++
  currentVideoBlob = null
  loadedVideoSourceVersion = -1
  if (currentVideoUrl) {
    URL.revokeObjectURL(currentVideoUrl)
    currentVideoUrl = null
  }
  if (videoEl) {
    videoEl.pause()
    videoEl.removeAttribute('src')
    videoEl.load()
  }
}

/** Invalidate the cached image blob after an upload. */
export function noteImageSourceChanged(): void {
  imageSourceVersion++
  currentImageBlob = null
  loadedImageSourceVersion = -1
  clearImageUrl()
}

/** Changes whenever an uploaded background image or video is replaced. */
export function getBackgroundSourceVersion(): number {
  return imageSourceVersion * 1000003 + videoSourceVersion
}

async function loadVideoBlobCached(): Promise<Blob | undefined> {
  if (currentVideoBlob && loadedVideoSourceVersion === videoSourceVersion) {
    return Promise.resolve(currentVideoBlob)
  }
  return loadVideoBlob().then(blob => {
    if (blob) {
      currentVideoBlob = blob
      loadedVideoSourceVersion = videoSourceVersion
    } else {
      currentVideoBlob = null
      loadedVideoSourceVersion = -1
    }
    return blob
  })
}

async function loadImageBlobCached(): Promise<Blob | undefined> {
  if (currentImageBlob && loadedImageSourceVersion === imageSourceVersion) {
    return Promise.resolve(currentImageBlob)
  }
  return loadImageBlob().then(blob => {
    if (blob) {
      currentImageBlob = blob
      loadedImageSourceVersion = imageSourceVersion
    } else {
      currentImageBlob = null
      loadedImageSourceVersion = -1
    }
    return blob
  })
}

async function applyVideoBackground(root: HTMLElement, generation: number): Promise<void> {
  root.style.setProperty('--bg', 'hsl(220 15% 15%)')
  const blob = await loadVideoBlobCached()
  if (generation !== applyGeneration) return
  if (!blob) {
    stopVideo()
    return
  }

  ensureVideoHooks()
  const reduceMotion = prefersReducedMotion()

  let el = videoEl
  if (!el) {
    const created = document.createElement('video')
    created.id = 'bg-video'
    created.muted = true
    created.loop = true
    created.playsInline = true
    created.preload = 'metadata'
    created.setAttribute('playsinline', '')
    created.setAttribute('aria-hidden', 'true')
    created.addEventListener('error', () => {
      if (videoEl !== created) return
      stopVideo()
      document.body.dataset.bgType = 'color'
    })
    document.body.prepend(created)
    videoEl = created
    el = created
  }

  el.autoplay = !reduceMotion

  // Avoid reloading the same blob on style-only background updates.
  if (el.src !== currentVideoUrl || !currentVideoUrl) {
    if (currentVideoUrl) URL.revokeObjectURL(currentVideoUrl)
    const url = URL.createObjectURL(blob)
    currentVideoUrl = url
    el.src = url
    el.load()
  }

  syncVideoPlayback()
  if (generation !== applyGeneration) return
}

type CanvasMode = 'stars' | 'waves' | 'shooting'

type Star = {
  x: number
  y: number
  r: number
  phase: number
  tw: number
  speed: number
}

type Meteor = {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  len: number
}

let rafId: number | null = null
let canvasMode: CanvasMode | null = null
let canvasEl: HTMLCanvasElement | null = null
let stars: Star[] = []
let meteors: Meteor[] = []
let lastSpawn = 0
let nextGap = 1200
let cw = 0
let ch = 0

const GRADIENT_BG =
  'linear-gradient(135deg, hsl(220 35% 14%) 0%, hsl(260 35% 18%) 25%, hsl(200 45% 12%) 50%, hsl(280 30% 16%) 75%, hsl(220 35% 14%) 100%)'

function ensureCanvas(): HTMLCanvasElement {
  if (canvasEl && canvasEl.isConnected) return canvasEl
  canvasEl = document.createElement('canvas')
  canvasEl.id = 'bg-canvas'
  document.body.append(canvasEl)
  return canvasEl
}

function canvasDpr(): number {
  return Math.min(window.devicePixelRatio || 1, 2)
}

function resizeCanvas(forceReseedStars = false): void {
  if (!canvasEl) return
  const dpr = canvasDpr()
  const nextW = window.innerWidth
  const nextH = window.innerHeight
  const nextBW = Math.max(1, Math.floor(nextW * dpr))
  const nextBH = Math.max(1, Math.floor(nextH * dpr))
  const sizeChanged = nextBW !== canvasEl.width || nextBH !== canvasEl.height
  cw = nextW
  ch = nextH
  if (sizeChanged) {
    canvasEl.width = nextBW
    canvasEl.height = nextBH
    canvasEl.style.width = cw + 'px'
    canvasEl.style.height = ch + 'px'
    const ctx = canvasEl.getContext('2d')
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  if (canvasMode === 'stars' && (forceReseedStars || sizeChanged || stars.length === 0)) {
    seedStars()
  }
}

function seedStars(): void {
  stars = []
  const count = Math.min(220, Math.max(40, Math.round((cw * ch) / 14000)))
  for (let i = 0; i < count; i++) {
    stars.push({
      x: Math.random() * cw,
      y: Math.random() * ch,
      r: Math.random() * 1.6 + 0.4,
      phase: Math.random() * Math.PI * 2,
      tw: 0.4 + Math.random() * 1.6,
      speed: 0.02 + Math.random() * 0.08
    })
  }
}

function drawStars(ctx: CanvasRenderingContext2D, t: number): void {
  ctx.clearRect(0, 0, cw, ch)
  for (const s of stars) {
    s.x -= s.speed
    if (s.x < -2) s.x = cw + 2
    const alpha = 0.25 + 0.75 * Math.abs(Math.sin(t * 0.001 * s.tw + s.phase))
    ctx.beginPath()
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2)
    ctx.fillStyle = `hsla(0 0% 100% / ${alpha})`
    ctx.fill()
  }
}

function drawWaves(ctx: CanvasRenderingContext2D, t: number): void {
  ctx.clearRect(0, 0, cw, ch)
  const layers = [
    { amp: 50, freq: 0.007, speed: 0.0005, yBase: 0.55, color: 'hsla(220 45% 60% / 0.12)' },
    { amp: 70, freq: 0.004, speed: 0.0003, yBase: 0.68, color: 'hsla(200 55% 65% / 0.10)' },
    { amp: 35, freq: 0.011, speed: 0.0008, yBase: 0.82, color: 'hsla(260 40% 70% / 0.08)' }
  ]
  const step = cw > 1600 ? 8 : 4
  for (const L of layers) {
    ctx.beginPath()
    ctx.moveTo(0, ch)
    for (let x = 0; x <= cw; x += step) {
      const y = ch * L.yBase + Math.sin(x * L.freq + t * L.speed) * L.amp
      ctx.lineTo(x, y)
    }
    ctx.lineTo(cw, ch)
    ctx.closePath()
    ctx.fillStyle = L.color
    ctx.fill()
  }
}

function tick(t: number): void {
  if (!canvasEl || !canvasMode) return
  if (shouldPauseBackground()) {
    rafId = null
    return
  }
  drawFrame(t)
  rafId = requestAnimationFrame(tick)
}

function spawnMeteor(x: number, y: number): Meteor {
  const angle = (3 * Math.PI) / 4 + (Math.random() - 0.5) * (Math.PI / 12)
  const speed = 6 + Math.random() * 5
  return {
    x, y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    life: 0,
    maxLife: 50 + Math.random() * 40,
    len: 180 + Math.random() * 160
  }
}

function drawShooting(ctx: CanvasRenderingContext2D, t: number): void {
  ctx.clearRect(0, 0, cw, ch)
  if (t - lastSpawn > nextGap && meteors.length < 12) {
    lastSpawn = t
    nextGap = 120 + Math.random() * 220
    meteors.push(spawnMeteor(cw * 0.35 + Math.random() * cw * 0.7, Math.random() * ch * 0.35))
  }
  for (let i = meteors.length - 1; i >= 0; i--) {
    const m = meteors[i]
    if (!m) continue
    m.x += m.vx
    m.y += m.vy
    m.life++
    if (m.life > m.maxLife || m.x < -200 || m.x > cw + 200 || m.y > ch + 200) {
      meteors.splice(i, 1)
      continue
    }
    const fade = 1 - m.life / m.maxLife
    const tx = m.x - (m.vx / Math.hypot(m.vx, m.vy)) * m.len
    const ty = m.y - (m.vy / Math.hypot(m.vx, m.vy)) * m.len
    const grad = ctx.createLinearGradient(m.x, m.y, tx, ty)
    grad.addColorStop(0, `hsla(0 0% 100% / ${0.9 * fade})`)
    grad.addColorStop(1, 'hsla(0 0% 100% / 0)')
    ctx.strokeStyle = grad
    ctx.lineWidth = 1.2
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(m.x, m.y)
    ctx.lineTo(tx, ty)
    ctx.stroke()

    // Star head: small bright dot with a soft halo (box-shadow style glow)
    const halo = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, 10)
    halo.addColorStop(0, `rgba(255,255,255,${fade})`)
    halo.addColorStop(0.4, `rgba(255,255,255,${0.18 * fade})`)
    halo.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = halo
    ctx.beginPath()
    ctx.arc(m.x, m.y, 10, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = `rgba(255,255,255,${0.95 * fade})`
    ctx.beginPath()
    ctx.arc(m.x, m.y, 2, 0, Math.PI * 2)
    ctx.fill()
  }
}

function ensureCanvasHooks(): void {
  if (canvasHooksBound) return
  canvasHooksBound = true
  let resizeTimer: ReturnType<typeof setTimeout> | null = null
  window.addEventListener('resize', () => {
    if (!canvasEl || !canvasMode) return
    if (resizeTimer != null) clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => {
      resizeTimer = null
      if (!canvasEl || !canvasMode) return
      resizeCanvas(canvasMode === 'stars')
    }, 150)
  })
  document.addEventListener('visibilitychange', () => {
    syncCanvasPlayback()
  })
  window.addEventListener('pagehide', () => {
    if (rafId != null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
  })
  window.addEventListener('pageshow', () => {
    syncCanvasPlayback()
  })
  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (): void => {
      syncCanvasPlayback()
    }
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange)
    else if (typeof mq.addListener === 'function') mq.addListener(onChange)
  }
}

function syncCanvasPlayback(): void {
  if (!canvasEl || !canvasMode) return
  if (shouldPauseBackground()) {
    if (rafId != null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
    return
  }
  if (rafId == null) rafId = requestAnimationFrame(tick)
}

function drawFrame(t: number): void {
  if (!canvasEl || !canvasMode) return
  const ctx = canvasEl.getContext('2d')
  if (!ctx) return
  if (canvasMode === 'stars') drawStars(ctx, t)
  else if (canvasMode === 'shooting') drawShooting(ctx, t)
  else drawWaves(ctx, t)
}

function startCanvas(mode: 'stars' | 'waves' | 'shooting'): void {
  ensureCanvas()
  ensureCanvasHooks()
  const modeChanged = canvasMode !== mode
  if (modeChanged) {
    canvasMode = mode
    if (mode === 'stars') seedStars()
    if (mode === 'shooting') { meteors = []; lastSpawn = 0; nextGap = 400 }
  }
  resizeCanvas(modeChanged && mode === 'stars')
  if (shouldPauseBackground()) {
    // Render one static frame for reduced-motion/covered states.
    drawFrame(performance.now())
    return
  }
  syncCanvasPlayback()
}

function stopCanvas(): void {
  if (rafId != null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  canvasMode = null
  meteors = []
  canvasEl?.remove()
  canvasEl = null
}

function effectiveBlur(bg?: BackgroundConfig): number {
  const blur = Number(bg?.blur ?? 0) || 0
  // Live CSS blur on a playing full-screen video is expensive; cap it.
  if (bg?.type === 'video') return Math.min(blur, 12)
  return blur
}

function applyBackgroundStyleVars(bg?: BackgroundConfig): void {
  const root = document.documentElement
  const blur = effectiveBlur(bg)
  root.style.setProperty('--blur', blur + 'px')
  root.style.setProperty('--dim', (bg?.dim ?? 0) + '%')
  root.style.setProperty('--bg-video-scale', String(Math.max(1, 1 + blur / 100)))
}

/** Updates only blur/dim/scale. Safe to call on every slider tick. */
export function applyBackgroundStyle(bg?: BackgroundConfig): void {
  applyBackgroundStyleVars(bg)
}

/** Updates only the solid background color when the color backdrop is active. */
export function applyBackgroundColor(bg?: BackgroundConfig): void {
  const type = bg?.type ?? 'color'
  const animation = bg?.animation ?? 'none'
  if (type !== 'color') return
  if (animation === 'gradient') return
  document.documentElement.style.setProperty('--bg', bg?.value ?? 'hsl(220 15% 15%)')
}

/** Re-evaluate video/canvas playback (used when covering UI opens/closes). */
export function syncBackgroundPlayback(): void {
  syncVideoPlayback()
  syncCanvasPlayback()
}

async function applyImageBackground(generation: number): Promise<boolean> {
  const blob = await loadImageBlobCached()
  if (generation !== applyGeneration) return false
  if (!blob) {
    clearImageUrl()
    return false
  }
  // Reuse the object URL when the cached blob is unchanged.
  if (!currentUrl) currentUrl = URL.createObjectURL(blob)
  document.documentElement.style.setProperty('--bg', `url("${currentUrl}") center / cover no-repeat`)
  return true
}

export async function applyBackground(bg?: BackgroundConfig): Promise<void> {
  const generation = ++applyGeneration
  applyBackgroundStyleVars(bg)

  const type = bg?.type ?? 'color'
  document.body.dataset.bgType = type

  if (type === 'video') {
    stopCanvas()
    clearImageUrl()
    document.body.dataset.bgAnim = 'none'
    await applyVideoBackground(document.documentElement, generation)
    return
  }
  stopVideo()

  const animation = bg?.animation ?? 'none'
  document.body.dataset.bgAnim = animation

  if (animation === 'stars' || animation === 'waves' || animation === 'shooting') {
    // Keep the color/image as the backdrop; canvas draws over it.
    if (type === 'color') {
      clearImageUrl()
      document.documentElement.style.setProperty('--bg', bg?.value || 'hsl(220 15% 15%)')
    } else if (type === 'image') {
      const ok = await applyImageBackground(generation)
      if (!ok && generation === applyGeneration) {
        document.documentElement.style.setProperty('--bg', 'hsl(220 15% 15%)')
      }
      if (generation !== applyGeneration) return
    }
    startCanvas(animation)
    return
  }

  stopCanvas()

  if (animation === 'gradient') {
    clearImageUrl()
    document.documentElement.style.setProperty('--bg', GRADIENT_BG)
    return
  }

  if (type === 'color') {
    clearImageUrl()
    document.documentElement.style.setProperty('--bg', bg?.value ?? 'hsl(220 15% 15%)')
  } else if (type === 'image') {
    const ok = await applyImageBackground(generation)
    if (!ok && generation === applyGeneration) {
      document.documentElement.style.setProperty('--bg', 'hsl(220 15% 15%)')
    }
  }

  if (generation !== applyGeneration) return
  if (!document.documentElement.style.getPropertyValue('--bg')) {
    document.documentElement.style.setProperty('--bg', 'hsl(220 15% 15%)')
  }
}
