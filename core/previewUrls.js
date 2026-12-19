/**
 * Tracks object URLs created for preview media (background images/videos in
 * the settings panel and setup wizard) and revokes them when the view
 * re-renders or closes.
 */
export function createPreviewResources() {
  /** @type {string[]} */
  let urls = []
  let generation = 0

  return {
    /** Invalidates stale async preview loads and revokes old URLs. */
    begin() {
      generation++
      for (const url of urls) URL.revokeObjectURL(url)
      urls = []
      return generation
    },

    /** Snapshot to compare against in async callbacks. */
    generation() {
      return generation
    },

    /** @param {number} gen */
    isCurrent(gen) {
      return gen === generation
    },

    /** @param {Blob} blob */
    add(blob) {
      const url = URL.createObjectURL(blob)
      urls.push(url)
      return url
    },

    dispose() {
      generation++
      for (const url of urls) URL.revokeObjectURL(url)
      urls = []
    }
  }
}
