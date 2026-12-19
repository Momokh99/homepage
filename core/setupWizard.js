import { applyBackground } from './theme.js'
import { renderSchemaForm } from './schemaForm.js'
import { saveSettings } from './storage.js'
import { getWidget } from './registry.js'
import { saveImageBlob, loadImageBlob, saveVideoBlob, loadVideoBlob } from './imageStore.js'
import { MAX_VIDEO_BYTES, validateVideoFile } from './mediaLimits.js'
import { BOOKMARK_STYLES, BOOKMARK_SUGGESTIONS, renderBookmarksPreview } from '../widgets/bookmarks.js'
import { SEARCH_STYLES, renderSearchPreview } from '../widgets/search.js'
import { CLOCK_STYLES, clockWidget, renderClockPreview } from '../widgets/clock.js'
import { applyWidgetStyle } from './widgetStyle.js'
import { setWidgetGap } from './layout.js'
import { renderStylePresets } from './stylePresets.js'

/**
 * Normalizes a URL for comparing a typed bookmark against a suggestion.
 *
 * @param {unknown} raw
 * @returns {string}
 */
function comparableUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return ''
  const trimmed = raw.trim()
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : 'https://' + trimmed
  try {
    const url = new URL(withScheme)
    url.hash = ''
    return url.href.replace(/\/$/, '')
  } catch {
    return ''
  }
}

/**
 * @param {import('./types.js').Settings} settings
 */
export function mountSetupWizard(settings) {
  const searchInst = (settings.widgets || []).find(w => w.type === 'search')
  const bookmarkInst = (settings.widgets || []).find(w => w.type === 'bookmarks')
  const clockInst = (settings.widgets || []).find(w => w.type === 'clock')

  /** @type {import('./types.js').WidgetStyle} */
  let draftWidgetStyle = { ...(settings.widgetStyle || {}) }
  let draftClockStyle = clockInst?.config?.clockStyle || 'classic'
  let draftSearchStyle = searchInst?.config?.searchStyle || 'classic'
  let draftBookmarkStyle = bookmarkInst?.config?.bookmarksStyle || 'classic'
  let draftGap = typeof settings.widgetGap === 'number' ? settings.widgetGap : 32

  /** @type {string[]} */
  let previewUrls = []
  let previewGeneration = 0

  function revokePreviewUrls() {
    for (const url of previewUrls) URL.revokeObjectURL(url)
    previewUrls = []
  }

  /**
   * @param {import('./types.js').WidgetInstance} inst
   * @param {boolean} useDrafts
   */
  function renderWidgetWithStyle(inst, useDrafts) {
    const def = getWidget(inst.type)
    if (!def) return
    const box = document.querySelector(
      '.widget[data-instance-id="' + CSS.escape(inst.instanceId) + '"]'
    )
    if (!(box instanceof HTMLElement)) return
    const overrides = useDrafts
      ? {
          ...(inst.type === 'clock' ? { clockStyle: draftClockStyle } : {}),
          ...(inst.type === 'search' ? { searchStyle: draftSearchStyle } : {}),
          ...(inst.type === 'bookmarks' ? { bookmarksStyle: draftBookmarkStyle } : {})
        }
      : {}
    box.replaceChildren()
    def.render(box, { ...(inst.config || {}), ...overrides })
  }

  function applyDraftStyles() {
    for (const inst of settings.widgets || []) {
      const box = document.querySelector(
        '.widget[data-instance-id="' + CSS.escape(inst.instanceId) + '"]'
      )
      if (!(box instanceof HTMLElement)) continue
      applyWidgetStyle(box, draftWidgetStyle, inst.config?.style)
      if (inst.type === 'clock' || inst.type === 'search' || inst.type === 'bookmarks') {
        renderWidgetWithStyle(inst, true)
      }
    }
  }

  function revertDraftStyles() {
    for (const inst of settings.widgets || []) {
      const box = document.querySelector(
        '.widget[data-instance-id="' + CSS.escape(inst.instanceId) + '"]'
      )
      if (!(box instanceof HTMLElement)) continue
      applyWidgetStyle(box, settings.widgetStyle, inst.config?.style)
      if (inst.type === 'clock' || inst.type === 'search' || inst.type === 'bookmarks') {
        renderWidgetWithStyle(inst, false)
      }
    }
  }

  /** @type {import('./types.js').BackgroundConfig} */
  const draftBackground = {
    type: 'color',
    value: 'hsl(220 15% 15%)',
    blur: 0,
    dim: 0,
    ...(settings.background || {})
  }

  /** @type {any[]} */
  const draftBookmarks = (() => {
    if (Array.isArray(bookmarkInst?.config?.bookmarks)) {
      return [...bookmarkInst.config.bookmarks]
    }
    const def = getWidget('bookmarks')
    const defaults = /** @type {any[]} */ (def?.defaults?.bookmarks) || []
    return defaults.map(b => ({ ...b }))
  })()

  /** @type {any[]} */
  const draftEngines = (() => {
    if (searchInst?.config && Array.isArray(searchInst.config.destinations)) {
      return searchInst.config.destinations.map(d => ({ ...d, enabled: !!d.enabled }))
    }
    const def = getWidget('search')
    const destinations = /** @type {any[]} */ (def?.defaults?.destinations) || []
    return destinations.map(d => ({ ...d, enabled: !!d.enabled }))
  })()

  const overlay = document.createElement('div')
  overlay.className = 'setup-overlay'

  const modal = document.createElement('div')
  modal.className = 'setup-modal'

  const title = document.createElement('h2')
  title.className = 'setup-title'

  const body = document.createElement('div')
  body.className = 'setup-body'

  const dots = document.createElement('div')
  dots.className = 'setup-dots'

  const footer = document.createElement('div')
  footer.className = 'setup-footer'

  const backBtn = document.createElement('button')
  backBtn.className = 'setup-btn'
  backBtn.textContent = 'Back'

  const skipBtn = document.createElement('button')
  skipBtn.className = 'setup-btn setup-btn-ghost'
  skipBtn.textContent = 'Skip'

  const nextBtn = document.createElement('button')
  nextBtn.className = 'setup-btn setup-btn-primary'
  nextBtn.textContent = 'Next'

  footer.append(skipBtn, backBtn, nextBtn)
  modal.append(title, body, dots, footer)
  overlay.append(modal)
  document.body.append(overlay)

  /** @type {{title: string, render: (body: HTMLElement) => void}[]} */
  const steps = [
    {
      title: 'Welcome',
      render(b) {
        const p = document.createElement('p')
        p.textContent = 'This is your new homepage. Set a background, pick a style, add a few bookmarks, and choose your search engines — you can change everything later in the settings panel.'
        b.append(p)
      }
    },
    {
      title: 'Background',
      render(b) {
        // Type selector
        const typeRow = document.createElement('div')
        typeRow.className = 'appearance-bg-type'
        const typeLabel = document.createElement('span')
        typeLabel.className = 'schema-label'
        typeLabel.textContent = 'Background Type'
        const typeSelect = document.createElement('select')
        for (const opt of ['color', 'image', 'video']) {
          const option = document.createElement('option')
          option.value = opt
          option.textContent = opt.charAt(0).toUpperCase() + opt.slice(1)
          if (opt === (draftBackground.type || 'color')) option.selected = true
          typeSelect.append(option)
        }
        typeSelect.addEventListener('change', () => {
          const next = typeSelect.value === 'image' || typeSelect.value === 'video' ? typeSelect.value : 'color'
          draftBackground.type = /** @type {any} */ (next)
          applyBackground(draftBackground)
          renderStep()
        })
        typeRow.append(typeLabel, typeSelect)
        b.append(typeRow)

        if (draftBackground.type !== 'video') {
          const animRow = document.createElement('div')
          animRow.className = 'appearance-bg-type'
          const animLabel = document.createElement('span')
          animLabel.className = 'schema-label'
          animLabel.textContent = 'Animation'
          const animSelect = document.createElement('select')
          /** @type {{label: string, options: string[]}[]} */
          const animGroups = [
            { label: 'Light', options: ['none', 'gradient', 'stars'] },
            { label: 'Heavy', options: ['waves', 'shooting'] }
          ]
          for (const g of animGroups) {
            const groupEl = document.createElement('optgroup')
            groupEl.label = g.label
            for (const opt of g.options) {
              const option = document.createElement('option')
              option.value = opt
              option.textContent = opt.charAt(0).toUpperCase() + opt.slice(1)
              if (opt === (draftBackground.animation || 'none')) option.selected = true
              groupEl.append(option)
            }
            animSelect.append(groupEl)
          }
          animSelect.addEventListener('change', () => {
            draftBackground.animation = /** @type {any} */ (animSelect.value)
            applyBackground(draftBackground)
          })
          animRow.append(animLabel, animSelect)
          b.append(animRow)
        }

        if ((draftBackground.type || 'color') === 'color') {
          /** @type {import('./types.js').Field[]} */
          const colorSchema = [{ key: 'value', label: 'Color', type: 'color' }]
          b.append(renderSchemaForm(colorSchema, draftBackground, (key, val) => {
            draftBackground[key] = val
            applyBackground(draftBackground)
          }))
        }

        if (draftBackground.type === 'image') {
          const fileSection = document.createElement('div')
          fileSection.className = 'appearance-file-upload'
          const fileLabel = document.createElement('span')
          fileLabel.className = 'schema-label'
          fileLabel.textContent = 'Image'
          fileLabel.style.display = 'block'
          fileLabel.style.marginBottom = '4px'
          const fileInput = document.createElement('input')
          fileInput.type = 'file'
          fileInput.accept = 'image/*'
          fileInput.addEventListener('change', async () => {
            const file = fileInput.files[0]
            if (!file) return
            await saveImageBlob(file)
            draftBackground.type = 'image'
            await applyBackground(draftBackground)
            renderStep()
          })
          fileSection.append(fileLabel, fileInput)
          const preview = document.createElement('div')
          preview.className = 'appearance-image-preview'
          const img = document.createElement('img')
          const previewGen = previewGeneration
          loadImageBlob().then(blob => {
            if (previewGen !== previewGeneration) return
            if (blob) {
              const url = URL.createObjectURL(blob)
              previewUrls.push(url)
              img.src = url
              preview.append(img)
            }
          })
          fileSection.append(preview)
          b.append(fileSection)
        }

        if (draftBackground.type === 'video') {
          const previewGen = previewGeneration
          const fileSection = document.createElement('div')
          fileSection.className = 'appearance-file-upload'
          const fileLabel = document.createElement('span')
          fileLabel.className = 'schema-label'
          fileLabel.textContent = 'Video (mp4 or webm, max 100 MB)'
          fileLabel.style.display = 'block'
          fileLabel.style.marginBottom = '4px'
          const hint = document.createElement('div')
          hint.className = 'appearance-hint'
          hint.textContent = 'Muted loop, max 100 MB. Short seamless 720p clips look best. Playback pauses automatically with Reduce Motion.'
          const fileInput = document.createElement('input')
          fileInput.type = 'file'
          fileInput.accept = 'video/mp4,video/webm'
          const status = document.createElement('div')
          status.className = 'appearance-video-status'
          fileInput.addEventListener('change', async () => {
            const file = fileInput.files[0]
            if (!file) return
            if (file.size > MAX_VIDEO_BYTES) {
              alert('Video is too large. Maximum size is 100 MB.')
              fileInput.value = ''
              return
            }
            status.textContent = 'Checking video…'
            try {
              await validateVideoFile(file)
            } catch (err) {
              status.textContent = ''
              alert(err instanceof Error ? err.message : 'This video cannot be played.')
              fileInput.value = ''
              return
            }
            status.textContent = 'Saving…'
            fileInput.disabled = true
            try {
              await saveVideoBlob(file)
            } catch (err) {
              status.textContent = ''
              fileInput.disabled = false
              alert('Could not save video: ' + (err instanceof Error ? err.message : 'storage error'))
              return
            }
            draftBackground.type = 'video'
            await applyBackground(draftBackground)
            renderStep()
          })
          fileSection.append(fileLabel, hint, fileInput, status)
          const preview = document.createElement('div')
          preview.className = 'appearance-image-preview'
          const video = document.createElement('video')
          video.muted = true
          video.loop = true
          video.autoplay = true
          video.playsInline = true
          video.setAttribute('playsinline', '')
          loadVideoBlob().then(blob => {
            if (previewGen !== previewGeneration) return
            if (blob) {
              const url = URL.createObjectURL(blob)
              previewUrls.push(url)
              video.src = url
              preview.append(video)
            }
          })
          fileSection.append(preview)
          b.append(fileSection)
        }

        /** @type {import('./types.js').Field[]} */
        const slidersSchema = [
          { key: 'blur', label: 'Blur', type: 'range', min: 0, max: 20, step: 1 },
          { key: 'dim', label: 'Dim', type: 'range', min: 0, max: 80, step: 5 }
        ]
        b.append(renderSchemaForm(slidersSchema, draftBackground, (key, val) => {
          draftBackground[key] = val
          applyBackground(draftBackground)
        }))
      }
    },
    {
      title: 'Style',
      render(b) {
        const p = document.createElement('p')
        p.textContent = 'Choose designs for your clock, search, and bookmarks, plus a typography style. You can fine-tune everything later in Settings → Appearance and Widgets.'
        b.append(p)

        const clockTitle = document.createElement('div')
        clockTitle.className = 'setup-subhead'
        clockTitle.textContent = 'Clock style'
        b.append(clockTitle)

        const grid = document.createElement('div')
        grid.className = 'setup-clock-grid'
        for (const preset of CLOCK_STYLES) {
          const tile = document.createElement('button')
          tile.type = 'button'
          tile.className = 'setup-clock-tile' + (preset.id === draftClockStyle ? ' active' : '')

          const preview = document.createElement('div')
          preview.className = 'clock-preview'
          const sample = document.createElement('div')
          sample.className = 'clock-preview-clock'
          renderClockPreview(sample, preset.id)
          preview.append(sample)

          const label = document.createElement('span')
          label.className = 'setup-clock-tile-label'
          label.textContent = preset.label

          tile.append(preview, label)
          tile.addEventListener('click', () => {
            draftClockStyle = preset.id
            applyDraftStyles()
            renderStep()
          })
          grid.append(tile)
        }
        b.append(grid)

        const gapTitle = document.createElement('div')
        gapTitle.className = 'setup-subhead'
        gapTitle.textContent = 'Layout'
        b.append(gapTitle)

        const gapForm = renderSchemaForm(
          [{ key: 'widgetGap', label: 'Widget gap (px)', type: 'range', min: 0, max: 160, step: 4 }],
          { widgetGap: draftGap },
          (_key, val) => {
            draftGap = Number(val)
            setWidgetGap(draftGap)
          }
        )
        b.append(gapForm)

        /**
         * @param {string} titleText
         * @param {{ id: string, label: string }[]} presets
         * @param {string} currentId
         * @param {(box: HTMLElement, id: string) => void} renderPreview
         * @param {(id: string) => void} onPick
         */
        const renderPresetTiles = (titleText, presets, currentId, renderPreview, onPick) => {
          const titleEl = document.createElement('div')
          titleEl.className = 'setup-subhead'
          titleEl.textContent = titleText
          b.append(titleEl)

          const presetGrid = document.createElement('div')
          presetGrid.className = 'setup-clock-grid setup-preset-grid'
          for (const preset of presets) {
            const tile = document.createElement('button')
            tile.type = 'button'
            tile.className = 'setup-clock-tile setup-preset-tile' + (preset.id === currentId ? ' active' : '')

            const preview = document.createElement('div')
            preview.className = 'clock-preview preset-preview'
            const sample = document.createElement('div')
            sample.className = 'preset-preview-inner'
            renderPreview(sample, preset.id)
            preview.append(sample)

            const label = document.createElement('span')
            label.className = 'setup-clock-tile-label'
            label.textContent = preset.label

            tile.append(preview, label)
            tile.addEventListener('click', () => {
              onPick(preset.id)
              applyDraftStyles()
              renderStep()
            })
            presetGrid.append(tile)
          }
          b.append(presetGrid)
        }

        renderPresetTiles('Search style', SEARCH_STYLES, draftSearchStyle, renderSearchPreview, (id) => {
          draftSearchStyle = id
        })
        renderPresetTiles('Bookmarks style', BOOKMARK_STYLES, draftBookmarkStyle, renderBookmarksPreview, (id) => {
          draftBookmarkStyle = id
        })

        const styleTitle2 = document.createElement('div')
        styleTitle2.className = 'setup-subhead'
        styleTitle2.textContent = 'Widget style'
        b.append(styleTitle2)

        b.append(renderStylePresets(draftWidgetStyle, (style) => {
          draftWidgetStyle = { ...style }
          applyDraftStyles()
          renderStep()
        }))
      }
    },
    {
      title: 'Bookmarks',
      render(b) {
        const p = document.createElement('p')
        p.textContent = 'Pick a few starting links, or add your own. You can change these any time in Settings → Widgets.'
        b.append(p)

        const suggestionsTitle = document.createElement('div')
        suggestionsTitle.className = 'setup-subhead'
        suggestionsTitle.textContent = 'Suggestions'
        b.append(suggestionsTitle)

        /** @type {{ url: string, cb: HTMLInputElement }[]} */
        const checks = []

        const has = (url) => {
          const key = comparableUrl(url)
          return !!key && draftBookmarks.some(bm => comparableUrl(bm.url) === key)
        }
        const add = (s) => {
          if (!has(s.url)) draftBookmarks.push({ name: s.name, url: s.url })
        }
        const remove = (url) => {
          const key = comparableUrl(url)
          const idx = draftBookmarks.findIndex(bm => comparableUrl(bm.url) === key)
          if (idx !== -1) draftBookmarks.splice(idx, 1)
        }

        const listMount = document.createElement('div')

        const syncChecks = () => {
          for (const { url, cb } of checks) cb.checked = has(url)
        }

        const renderList = () => {
          listMount.innerHTML = ''
          listMount.append(renderSchemaForm([
            {
              key: 'bookmarks', label: 'Your links', type: 'list',
              itemSchema: [
                { key: 'name', label: 'Name', type: 'text' },
                { key: 'url', label: 'URL', type: 'text' }
              ]
            }
          ], { bookmarks: draftBookmarks }, (key, val) => {
            draftBookmarks.length = 0
            draftBookmarks.push(...val)
            syncChecks()
          }))
        }

        const grid = document.createElement('div')
        grid.className = 'setup-suggestions'
        for (const s of BOOKMARK_SUGGESTIONS) {
          const label = document.createElement('label')
          label.className = 'setup-suggestion'
          const cb = document.createElement('input')
          cb.type = 'checkbox'
          cb.checked = has(s.url)
          const name = document.createElement('span')
          name.textContent = s.name
          label.append(cb, name)
          cb.addEventListener('change', () => {
            if (cb.checked) add(s)
            else remove(s.url)
            renderList()
          })
          grid.append(label)
          checks.push({ url: s.url, cb })
        }
        b.append(grid)

        const listTitle = document.createElement('div')
        listTitle.className = 'setup-subhead'
        listTitle.textContent = 'Your bookmarks'
        b.append(listTitle, listMount)

        renderList()
      }
    },
    {
      title: 'Search engines',
      render(b) {
        const p = document.createElement('p')
        p.textContent = 'Choose which engines appear as chips in the search widget.'
        b.append(p)
        const list = document.createElement('div')
        list.className = 'setup-engines'
        for (const eng of draftEngines) {
          const row = document.createElement('label')
          row.className = 'setup-engine-row'
          const checkbox = document.createElement('input')
          checkbox.type = 'checkbox'
          checkbox.checked = !!eng.enabled
          checkbox.addEventListener('change', () => { eng.enabled = checkbox.checked })
          const name = document.createElement('span')
          name.textContent = eng.name ?? ''
          row.append(checkbox, name)
          list.append(row)
        }
        b.append(list)
      }
    }
  ]

  let current = 0

  function renderStep() {
    previewGeneration++
    revokePreviewUrls()
    title.textContent = steps[current].title
    body.innerHTML = ''
    steps[current].render(body)
    backBtn.style.display = current === 0 ? 'none' : ''
    nextBtn.textContent = current === steps.length - 1 ? 'Finish' : 'Next'
    dots.innerHTML = ''
    for (let i = 0; i < steps.length; i++) {
      const dot = document.createElement('span')
      dot.className = 'setup-dot' + (i === current ? ' active' : '')
      dots.append(dot)
    }
  }

  async function finish() {
    settings.background = draftBackground
    settings.widgetStyle = { ...draftWidgetStyle }
    settings.widgetGap = draftGap
    if (clockInst) {
      clockInst.config = clockInst.config || {}
      clockInst.config.clockStyle = draftClockStyle
    }
    if (searchInst) {
      searchInst.config = searchInst.config || {}
      searchInst.config.searchStyle = draftSearchStyle
      searchInst.config.destinations = draftEngines
    }
    if (bookmarkInst) {
      bookmarkInst.config = bookmarkInst.config || {}
      bookmarkInst.config.bookmarksStyle = draftBookmarkStyle
      bookmarkInst.config.bookmarks = draftBookmarks
    }
    settings.setupComplete = true
    await saveSettings(settings)
    revokePreviewUrls()
    location.reload()
  }

  async function skip() {
    settings.setupComplete = true
    revokePreviewUrls()
    // Background may have been modified in the draft; restore the saved one.
    settings.background = settings.background || draftBackground
    revertDraftStyles()
    setWidgetGap(settings.widgetGap ?? 32)
    await saveSettings(settings)
    await applyBackground(settings.background)
    overlay.remove()
  }

  backBtn.addEventListener('click', () => {
    if (current > 0) {
      current--
      renderStep()
    }
  })
  nextBtn.addEventListener('click', async () => {
    if (current === steps.length - 1) await finish()
    else {
      current++
      renderStep()
    }
  })
  skipBtn.addEventListener('click', skip)

  renderStep()
}
