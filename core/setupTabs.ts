export type SetupTabItem = {
  id: string
  label: string
}

export type SetupTabListOptions = {
  container: HTMLElement
  panel: HTMLElement
  items: readonly SetupTabItem[]
  tabClassName: string
  idPrefix: string
  panelId: string
  dataKey: string
  onActivate: (id: string) => void
}

export type SetupTabList = {
  buttons: HTMLButtonElement[]
  sync: (activeId: string) => void
}

/**
 * Builds an accessible horizontal tablist with roving tabindex and standard
 * arrow/Home/End keyboard navigation. The caller owns the panel content and
 * calls `sync` after activating a tab.
 */
export function createSetupTabList(options: SetupTabListOptions): SetupTabList {
  const { container, panel, items, tabClassName, idPrefix, panelId, dataKey, onActivate } = options
  container.setAttribute('role', 'tablist')
  panel.setAttribute('role', 'tabpanel')
  panel.id = panelId

  const buttons: HTMLButtonElement[] = []
  items.forEach((item, index) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = tabClassName
    btn.id = `${idPrefix}-${item.id}`
    btn.textContent = item.label
    btn.setAttribute('role', 'tab')
    btn.setAttribute('aria-controls', panelId)
    btn.dataset[dataKey] = item.id
    btn.addEventListener('click', () => {
      onActivate(item.id)
    })
    btn.addEventListener('keydown', (event) => {
      let nextIndex = index
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        nextIndex = (index + 1) % items.length
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        nextIndex = (index - 1 + items.length) % items.length
      } else if (event.key === 'Home') {
        nextIndex = 0
      } else if (event.key === 'End') {
        nextIndex = items.length - 1
      } else {
        return
      }
      const next = items[nextIndex]
      if (!next) return
      event.preventDefault()
      onActivate(next.id)
      buttons[nextIndex]?.focus()
    })
    container.append(btn)
    buttons.push(btn)
  })

  const sync = (activeId: string): void => {
    let activeButton: HTMLButtonElement | undefined
    for (const btn of buttons) {
      const active = btn.dataset[dataKey] === activeId
      btn.classList.toggle('active', active)
      btn.setAttribute('aria-selected', String(active))
      btn.tabIndex = active ? 0 : -1
      if (active) activeButton = btn
    }
    if (activeButton) panel.setAttribute('aria-labelledby', activeButton.id)
  }

  return { buttons, sync }
}
