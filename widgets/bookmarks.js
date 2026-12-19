/**
 * @param {unknown} raw
 * @returns {string | null}
 */
function normalizeUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null
  const trimmed = raw.trim()
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : 'https://' + trimmed
  try {
    return new URL(withScheme).href
  } catch {
    return null
  }
}

/**
 * @param {{name?: string}} bm
 * @param {string | null} url
 * @returns {HTMLElement}
 */
function createIcon(bm, url) {
  const letter = document.createElement('span')
  letter.className = 'bookmark-letter'
  letter.textContent = (bm.name || hostnameOf(url) || '?').charAt(0).toUpperCase()

  if (!url) return letter

  const img = document.createElement('img')
  img.src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(new URL(url).hostname)}&sz=32`
  img.alt = bm.name || ''
  img.loading = 'lazy'
  img.addEventListener('error', () => {
    img.replaceWith(letter)
  })
  return img
}

/**
 * @param {string | null} url
 * @returns {string}
 */
function hostnameOf(url) {
  if (!url) return ''
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

/**
 * Catalog offered in the setup wizard. Entries flagged `suggested` are
 * preloaded for users who skip the wizard.
 *
 * @type {{ name: string, url: string, suggested?: boolean }[]}
 */
export const BOOKMARK_SUGGESTIONS = [
  { name: 'GitHub', url: 'https://github.com', suggested: true },
  { name: 'GitLab', url: 'https://gitlab.com', suggested: true },
  { name: 'Stack Overflow', url: 'https://stackoverflow.com', suggested: true },
  { name: 'MDN', url: 'https://developer.mozilla.org', suggested: true },
  { name: 'Hacker News', url: 'https://news.ycombinator.com', suggested: true },
  { name: 'YouTube', url: 'https://youtube.com', suggested: true },
  { name: 'Gmail', url: 'https://mail.google.com', suggested: true },
  { name: 'Google Drive', url: 'https://drive.google.com', suggested: true },
  { name: 'Reddit', url: 'https://reddit.com', suggested: true },
  { name: 'X', url: 'https://x.com', suggested: true },
  { name: 'Wikipedia', url: 'https://wikipedia.org', suggested: true },
  { name: 'Notion', url: 'https://notion.so', suggested: true },
  { name: 'ChatGPT', url: 'https://chatgpt.com' },
  { name: 'Claude', url: 'https://claude.ai' },
  { name: 'LinkedIn', url: 'https://linkedin.com' },
  { name: 'Figma', url: 'https://figma.com' },
  { name: 'Discord', url: 'https://discord.com' },
  { name: 'Twitch', url: 'https://twitch.tv' },
  { name: 'Spotify', url: 'https://open.spotify.com' },
  { name: 'Netflix', url: 'https://netflix.com' },
  { name: 'Amazon', url: 'https://amazon.com' },
  { name: 'Google Maps', url: 'https://maps.google.com' },
  { name: 'Google Calendar', url: 'https://calendar.google.com' },
  { name: 'Proton Mail', url: 'https://mail.proton.me' }
]

/** @type {{ name: string, url: string }[]} */
const DEFAULT_BOOKMARKS = BOOKMARK_SUGGESTIONS
  .filter(s => s.suggested)
  .map(({ name, url }) => ({ name, url }))

/** @type {{ id: string, label: string }[]} */
export const BOOKMARK_STYLES = [
  { id: 'classic', label: 'Classic' },
  { id: 'icons', label: 'Icons Only' },
  { id: 'cards', label: 'Cards' },
  { id: 'glass', label: 'Glass' },
  { id: 'minimal', label: 'Minimal' }
]

/**
 * Renders a static, non-interactive bookmarks sample into a preview box for
 * the setup wizard's preset tiles.
 *
 * @param {HTMLElement} box
 * @param {string} preset
 */
export function renderBookmarksPreview(box, preset) {
  box.classList.add('bookmarks-preview', 'bookmark-style-' + preset)
  const grid = document.createElement('div')
  grid.className = 'bookmarks-grid'
  grid.style.setProperty('--cols', '3')

  for (const name of ['GitHub', 'MDN', 'Figma']) {
    const tile = document.createElement('div')
    tile.className = 'bookmark-tile'
    const letter = document.createElement('span')
    letter.className = 'bookmark-letter'
    letter.textContent = name.charAt(0).toUpperCase()
    const label = document.createElement('span')
    label.className = 'bookmark-name'
    label.textContent = name
    tile.append(letter, label)
    grid.append(tile)
  }

  box.append(grid)
}

/** @type {import('../core/types.js').WidgetDefinition} */
export const bookmarksWidget = {
  id: 'bookmarks',
  name: 'Bookmarks',
  defaults: {
    bookmarks: DEFAULT_BOOKMARKS,
    bookmarksStyle: 'classic',
    columns: 5,
    orientation: 'grid',
    openInNewTab: true,
    showTitle: true
  },
  settingsSchema: [
    {
      key: 'bookmarksStyle',
      label: 'Preset',
      type: 'select',
      options: BOOKMARK_STYLES.map(s => s.id),
      optionLabels: Object.fromEntries(BOOKMARK_STYLES.map(s => [s.id, s.label]))
    },
    { key: 'columns', label: 'Columns', type: 'range', min: 2, max: 10, step: 1 },
    { key: 'orientation', label: 'Layout', type: 'select', options: ['grid', 'horizontal', 'vertical'] },
    { key: 'openInNewTab', label: 'Open in new tab', type: 'toggle' },
    { key: 'showTitle', label: 'Show titles', type: 'toggle' },
    { key: 'bookmarks', label: 'Bookmarks', type: 'list',
      itemSchema: [
        { key: 'name', label: 'Name', type: 'text' },
        { key: 'url',  label: 'URL',  type: 'text' }
      ]
    }
  ],
  render(box, config) {
    const conf = { ...this.defaults, ...config }
    const list = conf.bookmarks || []
    const style = conf.bookmarksStyle || 'classic'

    for (const cls of Array.from(box.classList)) {
      if (cls.startsWith('bookmark-style-')) box.classList.remove(cls)
    }
    box.classList.add('bookmark-style-' + style)

    if (list.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'bookmarks-empty'
      empty.textContent = 'No bookmarks yet — add some in Settings → Widgets'
      box.append(empty)
      return
    }

    const grid = document.createElement('div')
    grid.className = 'bookmarks-grid'
    grid.style.setProperty('--cols', conf.columns)

    if (conf.orientation === 'horizontal') {
      grid.style.display = 'flex'
      grid.style.flexWrap = 'nowrap'
      grid.style.overflowX = 'auto'
    } else if (conf.orientation === 'vertical') {
      grid.style.display = 'flex'
      grid.style.flexDirection = 'column'
    }

    for (const bm of list) {
      const tile = document.createElement('a')
      tile.className = 'bookmark-tile'

      const url = normalizeUrl(bm.url)
      tile.href = url || '#'
      tile.setAttribute('aria-label', bm.name || url || '')
      if (conf.openInNewTab) {
        tile.target = '_blank'
        tile.rel = 'noopener,noreferrer'
      }

      const icon = createIcon(bm, url)
      tile.append(icon)

      if (conf.showTitle) {
        const hostname = url ? new URL(url).hostname : ''
        const span = document.createElement('span')
        span.className = 'bookmark-name'
        span.textContent = bm.name || hostname
        tile.append(span)
      }

      grid.append(tile)
    }

    box.append(grid)
  }
}
