/** Maximum accepted video background size in bytes (100 MB). */
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024

/**
 * Checks that a video file can actually be decoded by the browser before it is
 * stored. Resolves on metadata load, rejects on decode error or timeout.
 *
 * @param {Blob} file
 * @returns {Promise<void>}
 */
export function validateVideoFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const probe = document.createElement('video')
    probe.preload = 'metadata'
    probe.muted = true
    let settled = false
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer

    const finish = (ok) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      probe.removeAttribute('src')
      probe.load()
      probe.remove()
      URL.revokeObjectURL(url)
      if (ok) resolve()
      else reject(new Error('This video format or codec is not supported by your browser.'))
    }

    timer = setTimeout(() => finish(false), 8000)
    probe.addEventListener('loadedmetadata', () => finish(true))
    probe.addEventListener('error', () => finish(false))
    probe.src = url
  })
}
