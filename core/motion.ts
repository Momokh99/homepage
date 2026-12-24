/** Shared reduce-motion and playback checks for background media. */

export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** True when background video/canvas playback should pause. */
export function shouldPauseBackground(): boolean {
  if (document.hidden || prefersReducedMotion()) return true
  return Boolean(document.querySelector('.setup-overlay'))
}
