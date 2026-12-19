/** @type {{ id: string, label: string }[]} */
export const SEARCH_STYLES = [
  { id: 'classic', label: 'Classic' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'glass', label: 'Glass' },
  { id: 'inline', label: 'Inline engines' }
]

/** @type {WeakMap<HTMLElement, () => void>} */
const menuCleanups = new WeakMap()

/**
 * @param {string} url
 * @returns {string}
 */
function hostOf(url) {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

/**
 * Creates a favicon image with a letter-monogram fallback.
 *
 * @param {{ name?: string, url?: string }} dest
 * @returns {HTMLElement}
 */
function createEngineIcon(dest) {
  const letter = document.createElement('span')
  letter.className = 'engine-icon engine-icon-letter'
  letter.textContent = (dest.name || hostOf(dest.url || '') || '?').charAt(0).toUpperCase()

  const host = hostOf(dest.url || '')
  if (!host) return letter

  const img = document.createElement('img')
  img.className = 'engine-icon engine-icon-img'
  img.src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32`
  img.alt = ''
  img.loading = 'lazy'
  img.addEventListener('error', () => {
    img.replaceWith(letter)
  })
  return img
}

/**
 * Renders a static, non-interactive search sample into a preview box for the
 * setup wizard's preset tiles.
 *
 * @param {HTMLElement} box
 * @param {string} preset
 */
export function renderSearchPreview(box, preset) {
  box.classList.add('search-preview', 'search-style-' + preset)

  if (preset === 'inline') {
    const bar = document.createElement('div')
    bar.className = 'search-bar'
    const trigger = document.createElement('span')
    trigger.className = 'engine-trigger'
    const icon = createEngineIcon({ name: 'G' })
    const caret = document.createElement('span')
    caret.className = 'engine-caret'
    caret.textContent = '▾'
    trigger.append(icon, caret)
    const input = document.createElement('input')
    input.className = 'search-input'
    input.placeholder = 'Search…'
    input.readOnly = true
    input.tabIndex = -1
    bar.append(trigger, input)
    box.append(bar)
    return
  }

  const chips = document.createElement('div')
  chips.className = 'chips'
  for (const [i, name] of ['Google', 'DuckDuckGo'].entries()) {
    const chip = document.createElement('span')
    chip.className = 'chip' + (i === 0 ? ' active' : '')
    chip.textContent = name
    chips.append(chip)
  }
  const input = document.createElement('input')
  input.className = 'search-input'
  input.placeholder = 'Search…'
  input.readOnly = true
  input.tabIndex = -1
  box.append(chips, input)
}

/** @type {import('../core/types.js').WidgetDefinition} */
export const searchWidget = {
  id: 'search',
  name: 'Search',
  defaults: {
    searchStyle: 'classic',
    placeholder: 'Search…',
    newTab: true,
    destinations: [
      { name: 'Google',     url: 'https://www.google.com/search?q=%s',     enabled: true },
      { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s',          enabled: true },
      { name: 'ChatGPT',    url: 'https://chatgpt.com/?q=%s',             enabled: true },
      { name: 'Claude',     url: 'https://claude.ai/new?q=%s',            enabled: true },
      { name: 'Perplexity', url: 'https://www.perplexity.ai/search?q=%s', enabled: true },
      { name: 'Copilot',    url: 'https://copilot.microsoft.com/?q=%s',   enabled: false },
      
      { name: 'YouTube',    url: 'https://www.youtube.com/results?search_query=%s', enabled: true },
      { name: 'GitHub',    url: 'https://github.com/search?q=%s',    enabled: false }
    ]
  },
  settingsSchema: [
    {
      key: 'searchStyle',
      label: 'Preset',
      type: 'select',
      options: SEARCH_STYLES.map(s => s.id),
      optionLabels: Object.fromEntries(SEARCH_STYLES.map(s => [s.id, s.label]))
    },
    { key: 'placeholder', label: 'Placeholder', type: 'text' },
    { key: 'newTab',      label: 'Open in new tab', type: 'toggle' },
    { key: 'destinations', label: 'Search engines', type: 'list',
      itemSchema: [
        { key: 'name',    label: 'Name',    type: 'text' },
        { key: 'url',     label: 'URL',     type: 'text' },
        { key: 'enabled', label: 'Enabled', type: 'toggle' }
      ]
    }
  ],
  render(box, config) {
    const conf = { ...this.defaults, ...config }
    const style = conf.searchStyle || 'classic'
    const all = Array.isArray(conf.destinations) ? conf.destinations : []
    const enabled = all.filter(d => d && d.enabled && d.url)

    const prevCleanup = menuCleanups.get(box)
    if (prevCleanup) {
      prevCleanup()
      menuCleanups.delete(box)
    }

    for (const cls of Array.from(box.classList)) {
      if (cls.startsWith('search-style-')) box.classList.remove(cls)
    }
    box.classList.add('search-style-' + style)

    const group = box.closest('.widget-group')
    let activeIndex = 0

    const search = () => {
      const query = input.value.trim()
      const dest = enabled[activeIndex]
      if (!query || !dest) return
      const url = dest.url.includes('%s')
        ? dest.url.replace('%s', encodeURIComponent(query))
        : dest.url + encodeURIComponent(query)
      input.value = ''
      if (conf.newTab) window.open(url, '_blank', 'noopener,noreferrer')
      else window.location.href = url
    }

    const input = document.createElement('input')
    input.placeholder = conf.placeholder
    input.className = 'search-input'
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') search()
      if (e.key === 'Tab') {
        e.preventDefault()
        activeIndex = enabled.length
          ? e.shiftKey
            ? (activeIndex - 1 + enabled.length) % enabled.length
            : (activeIndex + 1) % enabled.length
          : 0
        render()
      }
    })

    /** @type {HTMLDivElement | null} */
    let chips = null
    /** @type {HTMLButtonElement | null} */
    let trigger = null
    /** @type {HTMLDivElement | null} */
    let menu = null
    /** @type {((e: PointerEvent) => void) | null} */
    let outsideHandler = null
    /** @type {((e: KeyboardEvent) => void) | null} */
    let escapeHandler = null

    const closeMenu = (refocus) => {
      if (menu) menu.classList.remove('open')
      box.classList.remove('engine-menu-open')
      group?.classList.remove('engine-menu-open')
      menuCleanups.delete(box)
      if (trigger) trigger.setAttribute('aria-expanded', 'false')
      if (outsideHandler) document.removeEventListener('pointerdown', outsideHandler)
      if (escapeHandler) document.removeEventListener('keydown', escapeHandler)
      outsideHandler = null
      escapeHandler = null
      if (refocus) input.focus()
    }

    const openMenu = () => {
      if (!menu || !trigger || menu.classList.contains('open')) return
      menu.classList.add('open')
      box.classList.add('engine-menu-open')
      group?.classList.add('engine-menu-open')
      menuCleanups.set(box, () => closeMenu(false))
      trigger.setAttribute('aria-expanded', 'true')
      outsideHandler = (e) => {
        if (trigger && !trigger.contains(/** @type {Node} */ (e.target)) && menu && !menu.contains(/** @type {Node} */ (e.target))) {
          closeMenu(false)
        }
      }
      escapeHandler = (e) => {
        if (e.key === 'Escape') {
          closeMenu(true)
        }
      }
      document.addEventListener('pointerdown', outsideHandler)
      document.addEventListener('keydown', escapeHandler)
      const active = /** @type {HTMLButtonElement | null} */ (menu.querySelector('.engine-option.active'))
      active?.focus()
    }

    const renderChips = () => {
      if (!chips) return
      chips.innerHTML = ''
      enabled.forEach((dest, i) => {
        const chip = document.createElement('button')
        chip.textContent = dest.name
        chip.className = 'chip' + (i === activeIndex ? ' active' : '')
        chip.addEventListener('click', () => {
          activeIndex = i
          render()
        })
        chips.append(chip)
      })
    }

    const renderInline = () => {
      if (!trigger || !menu) return
      const active = enabled[activeIndex]
      trigger.replaceChildren()
      const icon = document.createElement('span')
      icon.className = 'engine-icon-wrap'
      icon.append(active ? createEngineIcon(active) : createEngineIcon({ name: '?' }))
      const caret = document.createElement('span')
      caret.className = 'engine-caret'
      caret.textContent = '▾'
      trigger.append(icon, caret)
      trigger.setAttribute('aria-label', active ? `Search engine: ${active.name}` : 'Choose search engine')
      trigger.title = active?.name || 'Search engine'

      menu.replaceChildren()
      enabled.forEach((dest, i) => {
        const option = document.createElement('button')
        option.type = 'button'
        option.className = 'engine-option' + (i === activeIndex ? ' active' : '')
        option.setAttribute('role', 'option')
        option.setAttribute('aria-selected', String(i === activeIndex))
        const iconEl = createEngineIcon(dest)
        const nameEl = document.createElement('span')
        nameEl.className = 'engine-option-name'
        nameEl.textContent = dest.name || hostOf(dest.url || '')
        const check = document.createElement('span')
        check.className = 'engine-option-check'
        check.textContent = i === activeIndex ? '✓' : ''
        option.append(iconEl, nameEl, check)
        option.addEventListener('click', () => {
          activeIndex = i
          render()
          closeMenu(true)
        })
        menu.append(option)
      })
    }

    const render = () => {
      if (style === 'inline') renderInline()
      else renderChips()
    }

    if (style === 'inline') {
      const bar = document.createElement('div')
      bar.className = 'search-bar'

      trigger = document.createElement('button')
      trigger.type = 'button'
      trigger.className = 'engine-trigger'
      trigger.setAttribute('aria-haspopup', 'listbox')
      trigger.setAttribute('aria-expanded', 'false')
      trigger.addEventListener('click', () => {
        if (menu?.classList.contains('open')) closeMenu(true)
        else openMenu()
      })
      trigger.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault()
          openMenu()
        }
      })

      menu = document.createElement('div')
      menu.className = 'engine-menu'
      menu.setAttribute('role', 'listbox')
      menu.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        const options = Array.from(menu?.querySelectorAll('.engine-option') || [])
        if (options.length === 0) return
        e.preventDefault()
        const idx = options.indexOf(/** @type {Element} */ (document.activeElement))
        let nextIndex = e.key === 'ArrowDown' ? idx + 1 : idx - 1
        if (nextIndex < 0) nextIndex = options.length - 1
        if (nextIndex >= options.length) nextIndex = 0
        const nextEl = /** @type {HTMLElement | undefined} */ (options[nextIndex])
        nextEl?.focus()
      })

      bar.append(trigger, input, menu)
      box.append(bar)
    } else {
      chips = document.createElement('div')
      chips.className = 'chips'
      box.append(chips, input)
    }

    render()
  }
}
