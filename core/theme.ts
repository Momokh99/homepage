import { loadImageBlob, loadVideoBlob } from './imageStore'
import { startCanvas, stopCanvas, syncCanvasPlayback } from './backgroundCanvas'
import { prefersReducedMotion, shouldPauseBackground } from './motion'
import type { BackgroundConfig } from './types'

let currentUrl: string | null = null
let currentImageBlob: Blob | null = null
let videoEl: HTMLVideoElement | null = null
let currentVideoUrl: string | null = null
let currentVideoBlob: Blob | null = null
let applyGeneration = 0
let videoHooksBound = false
let imageSourceVersion = 0
let loadedImageSourceVersion = -1
let videoSourceVersion = 0
let loadedVideoSourceVersion = -1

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

const GRADIENT_BG =
  'linear-gradient(135deg, hsl(220 35% 14%) 0%, hsl(260 35% 18%) 25%, hsl(200 45% 12%) 50%, hsl(280 30% 16%) 75%, hsl(220 35% 14%) 100%)'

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
