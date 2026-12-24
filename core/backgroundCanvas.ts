/**
 * Animated canvas backgrounds (stars, waves, shooting stars).
 * @module backgroundCanvas
 */

import { shouldPauseBackground } from './motion'

export type CanvasAnimationMode = 'stars' | 'waves' | 'shooting'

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
let canvasMode: CanvasAnimationMode | null = null
let canvasEl: HTMLCanvasElement | null = null
let stars: Star[] = []
let meteors: Meteor[] = []
let lastSpawn = 0
let nextGap = 1200
let cw = 0
let ch = 0
let canvasHooksBound = false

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
    const len = m.len
    const tx = m.x - (m.vx / Math.hypot(m.vx, m.vy)) * len
    const ty = m.y - (m.vy / Math.hypot(m.vx, m.vy)) * len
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

export function syncCanvasPlayback(): void {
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

export function startCanvas(mode: CanvasAnimationMode): void {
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

export function stopCanvas(): void {
  if (rafId != null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  canvasMode = null
  meteors = []
  canvasEl?.remove()
  canvasEl = null
}
