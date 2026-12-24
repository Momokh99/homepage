/** Pure snapping and geometry helpers for the layout editor. */

export type Rect = {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

export type SnapPrefs = {
  snap: boolean
  grid: number
}

export type SnapResult = {
  dx: number
  dy: number
  guideX: number | null
  guideY: number | null
}

const SNAP_THRESHOLD = 8

function bestLineSnap(ownLines: number[], lines: number[]): { delta: number; line: number } | null {
  let best: { delta: number; line: number } | null = null
  for (const own of ownLines) {
    for (const line of lines) {
      const delta = line - own
      if (Math.abs(delta) > SNAP_THRESHOLD) continue
      if (!best || Math.abs(delta) < Math.abs(best.delta)) best = { delta, line }
    }
  }
  return best
}

/** Builds snap lines from the viewport edges/centre and the other targets. */
export function candidateLines(
  exclude: ReadonlySet<string>,
  containerRect: DOMRect,
  targets: readonly { key: string; rect: Rect }[]
): { xs: number[]; ys: number[] } {
  const xs = [containerRect.width / 2, 0, containerRect.width]
  const ys = [containerRect.height / 2, 0, containerRect.height]
  for (const target of targets) {
    if (exclude.has(target.key)) continue
    const rect = target.rect
    xs.push(rect.left, (rect.left + rect.right) / 2, rect.right)
    ys.push(rect.top, (rect.top + rect.bottom) / 2, rect.bottom)
  }
  return { xs, ys }
}

export function snapRect(
  rect: Rect,
  xs: number[],
  ys: number[],
  altKey: boolean,
  prefs: SnapPrefs
): SnapResult {
  if (!prefs.snap || altKey) return { dx: 0, dy: 0, guideX: null, guideY: null }
  const snapX = bestLineSnap([rect.left, (rect.left + rect.right) / 2, rect.right], xs)
  const snapY = bestLineSnap([rect.top, (rect.top + rect.bottom) / 2, rect.bottom], ys)
  let dx = 0
  let dy = 0
  let guideX: number | null = null
  let guideY: number | null = null
  if (snapX) {
    dx = snapX.delta
    guideX = snapX.line
  } else if (prefs.grid > 0) {
    dx = Math.round(rect.left / prefs.grid) * prefs.grid - rect.left
  }
  if (snapY) {
    dy = snapY.delta
    guideY = snapY.line
  } else if (prefs.grid > 0) {
    dy = Math.round(rect.top / prefs.grid) * prefs.grid - rect.top
  }
  return { dx, dy, guideX, guideY }
}

export function snapEdge(
  value: number,
  lines: number[],
  altKey: boolean,
  prefs: SnapPrefs
): { delta: number; line: number | null } {
  if (!prefs.snap || altKey) return { delta: 0, line: null }
  const best = bestLineSnap([value], lines)
  if (best) return { delta: best.delta, line: best.line }
  if (prefs.grid > 0) {
    return { delta: Math.round(value / prefs.grid) * prefs.grid - value, line: null }
  }
  return { delta: 0, line: null }
}
