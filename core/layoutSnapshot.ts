/** Snapshot capture and restore for layout undo/redo. */

import { WIDGET_LAYOUT_KEYS, findWidgetInstance } from './layout'
import type { Settings } from './types'

type WidgetLayoutSnapshot = {
  positionX?: number
  positionY?: number
  width?: number
  height?: number
}

type GroupLayoutSnapshot = {
  positionX?: number
  positionY?: number
}

export type LayoutSnapshot = {
  widgets: Record<string, WidgetLayoutSnapshot>
  groups: Record<string, GroupLayoutSnapshot>
}

export function captureLayoutSnapshot(
  draft: Settings | null | undefined
): LayoutSnapshot {
  const widgets: Record<string, WidgetLayoutSnapshot> = {}
  const groups: Record<string, GroupLayoutSnapshot> = {}
  if (draft) {
    for (const inst of draft.widgets || []) {
      const out: WidgetLayoutSnapshot = {}
      const cfg = inst.config
      if (cfg) {
        for (const key of WIDGET_LAYOUT_KEYS) {
          const value = cfg[key]
          if (typeof value === 'number' && Number.isFinite(value)) out[key] = value
        }
      }
      widgets[inst.instanceId] = out
    }
    for (const [name, g] of Object.entries(draft.groups || {})) {
      const out: GroupLayoutSnapshot = {}
      if (typeof g.positionX === 'number' && Number.isFinite(g.positionX)) {
        out.positionX = g.positionX
      }
      if (typeof g.positionY === 'number' && Number.isFinite(g.positionY)) {
        out.positionY = g.positionY
      }
      groups[name] = out
    }
  }
  return { widgets, groups }
}

export function applyLayoutSnapshot(
  draft: Settings | null | undefined,
  snapshot: LayoutSnapshot
): void {
  if (!draft) return
  for (const [id, vals] of Object.entries(snapshot.widgets)) {
    const inst = findWidgetInstance(draft, id)
    if (!inst) continue
    inst.config ??= {}
    for (const key of WIDGET_LAYOUT_KEYS) {
      const value = vals[key]
      if (value == null) delete inst.config[key]
      else inst.config[key] = value
    }
  }
  for (const [name, vals] of Object.entries(snapshot.groups)) {
    const group = draft.groups?.[name]
    if (!group) continue
    if (vals.positionX == null) delete group.positionX
    else group.positionX = vals.positionX
    if (vals.positionY == null) delete group.positionY
    else group.positionY = vals.positionY
  }
}
