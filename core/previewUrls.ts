export interface PreviewResources {
  /** Invalidates stale async preview loads and revokes old URLs. */
  begin(): number
  /** Snapshot to compare against in async callbacks. */
  generation(): number
  isCurrent(gen: number): boolean
  add(blob: Blob): string
  dispose(): void
}

/**
 * Tracks object URLs created for preview media (background images/videos in
 * the settings panel and setup wizard) and revokes them when the view
 * re-renders or closes.
 */
export function createPreviewResources(): PreviewResources {
  let urls: string[] = []
  let generation = 0

  return {
    begin() {
      generation++
      for (const url of urls) URL.revokeObjectURL(url)
      urls = []
      return generation
    },
    generation() {
      return generation
    },
    isCurrent(gen) {
      return gen === generation
    },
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
