import { clockWidget } from '../widgets/clock'
import { searchWidget } from '../widgets/search'
import { bookmarksWidget } from '../widgets/bookmarks'
import type { RegisteredWidget } from './types'

export const registry: Record<string, RegisteredWidget> = {
  [clockWidget.id]: clockWidget,
  [searchWidget.id]: searchWidget,
  [bookmarksWidget.id]: bookmarksWidget
}

export function getWidget(type: string): RegisteredWidget | null {
  return registry[type] ?? null
}
