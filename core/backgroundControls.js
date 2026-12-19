import { renderSchemaForm } from './schemaForm.js'
import {
  saveImageBlob,
  loadImageBlob,
  saveVideoBlob,
  loadVideoBlob,
  deleteVideoBlob
} from './imageStore.js'
import { MAX_VIDEO_BYTES, validateVideoFile } from './mediaLimits.js'

/** @type {readonly string[]} */
export const BACKGROUND_TYPES = ['color', 'image', 'video']

const VIDEO_HINT =
  'Muted loop, max 100 MB. Short seamless 720p clips look best. Playback pauses automatically with Reduce Motion.'

/**
 * Renders the shared Appearance/Background controls (type, animation, colour,
 * image/video upload, blur/dim) into `container`.
 *
 * Mutates `background` in place and calls `apply`/`rerender` so both the
 * settings panel and the setup wizard stay in sync with the same behavior.
 *
 * @param {HTMLElement} container
 * @param {import('./types.js').BackgroundConfig} background
 * @param {{
 *   previews: ReturnType<typeof import('./previewUrls.js').createPreviewResources>,
 *   apply: () => void | Promise<void>,
 *   rerender: () => void,
 *   allowRemoveVideo?: boolean
 * }} options
 */
export function renderBackgroundControls(container, background, options) {
  const { previews, apply, rerender, allowRemoveVideo = false } = options
  const previewGen = previews.generation()

  const typeRow = document.createElement('div')
  typeRow.className = 'appearance-bg-type'
  const typeLabel = document.createElement('span')
  typeLabel.className = 'schema-label'
  typeLabel.textContent = 'Background Type'
  const typeSelect = document.createElement('select')
  for (const opt of BACKGROUND_TYPES) {
    const option = document.createElement('option')
    option.value = opt
    option.textContent = opt.charAt(0).toUpperCase() + opt.slice(1)
    if (opt === (background.type || 'color')) option.selected = true
    typeSelect.append(option)
  }
  typeSelect.addEventListener('change', () => {
    const next = /** @type {import('./types.js').BackgroundConfig['type']} */ (
      BACKGROUND_TYPES.includes(typeSelect.value) ? typeSelect.value : 'color'
    )
    background.type = next
    apply()
    rerender()
  })
  typeRow.append(typeLabel, typeSelect)
  container.append(typeRow)

  if (background.type !== 'video') {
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
        if (opt === (background.animation || 'none')) option.selected = true
        groupEl.append(option)
      }
      animSelect.append(groupEl)
    }
    animSelect.addEventListener('change', () => {
      background.animation = /** @type {any} */ (animSelect.value)
      apply()
    })
    animRow.append(animLabel, animSelect)
    container.append(animRow)
  }

  if ((background.type || 'color') === 'color') {
    /** @type {import('./types.js').Field[]} */
    const colorSchema = [{ key: 'value', label: 'Color', type: 'color' }]
    container.append(renderSchemaForm(colorSchema, background, (_key, val) => {
      background.value = /** @type {string} */ (val)
      apply()
    }))
  }

  if (background.type === 'image') {
    container.append(renderImageUpload(background, previews, previewGen, apply, rerender))
  }

  if (background.type === 'video') {
    container.append(
      renderVideoUpload(background, previews, previewGen, apply, rerender, allowRemoveVideo)
    )
  }

  /** @type {import('./types.js').Field[]} */
  const slidersSchema = [
    { key: 'blur', label: 'Blur', type: 'range', min: 0, max: 20, step: 1 },
    { key: 'dim', label: 'Dim', type: 'range', min: 0, max: 80, step: 5 }
  ]
  container.append(renderSchemaForm(slidersSchema, background, (key, val) => {
    background[key] = /** @type {any} */ (val)
    apply()
  }))
}

/**
 * @param {import('./types.js').BackgroundConfig} background
 * @param {ReturnType<typeof import('./previewUrls.js').createPreviewResources>} previews
 * @param {number} previewGen
 * @param {() => void | Promise<void>} apply
 * @param {() => void} rerender
 * @returns {HTMLElement}
 */
function renderImageUpload(background, previews, previewGen, apply, rerender) {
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
    const file = fileInput.files?.[0]
    if (!file) return
    await saveImageBlob(file)
    background.type = 'image'
    await apply()
    rerender()
  })

  fileSection.append(fileLabel, fileInput)

  const preview = document.createElement('div')
  preview.className = 'appearance-image-preview'
  const img = document.createElement('img')
  loadImageBlob().then(blob => {
    if (!previews.isCurrent(previewGen) || !blob) return
    img.src = previews.add(blob)
    preview.append(img)
  })
  fileSection.append(preview)

  return fileSection
}

/**
 * @param {import('./types.js').BackgroundConfig} background
 * @param {ReturnType<typeof import('./previewUrls.js').createPreviewResources>} previews
 * @param {number} previewGen
 * @param {() => void | Promise<void>} apply
 * @param {() => void} rerender
 * @param {boolean} allowRemove
 * @returns {HTMLElement}
 */
function renderVideoUpload(background, previews, previewGen, apply, rerender, allowRemove) {
  const fileSection = document.createElement('div')
  fileSection.className = 'appearance-file-upload'

  const fileLabel = document.createElement('span')
  fileLabel.className = 'schema-label'
  fileLabel.textContent = 'Video (mp4 or webm, max 100 MB)'
  fileLabel.style.display = 'block'
  fileLabel.style.marginBottom = '4px'

  const hint = document.createElement('div')
  hint.className = 'appearance-hint'
  hint.textContent = VIDEO_HINT

  const fileInput = document.createElement('input')
  fileInput.type = 'file'
  fileInput.accept = 'video/mp4,video/webm'

  const status = document.createElement('div')
  status.className = 'appearance-video-status'

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0]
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
    background.type = 'video'
    await apply()
    rerender()
  })

  fileSection.append(fileLabel, hint, fileInput, status)

  const info = document.createElement('div')
  info.className = 'appearance-video-info'
  let removeBtn = null
  if (allowRemove) {
    removeBtn = document.createElement('button')
    removeBtn.type = 'button'
    removeBtn.className = 'appearance-remove-btn'
    removeBtn.textContent = 'Remove video'
    removeBtn.addEventListener('click', async () => {
      await deleteVideoBlob()
      if (background.type === 'video') background.type = 'color'
      await apply()
      rerender()
    })
  }

  const preview = document.createElement('div')
  preview.className = 'appearance-image-preview'
  const video = document.createElement('video')
  video.muted = true
  video.loop = true
  video.autoplay = true
  video.playsInline = true
  video.setAttribute('playsinline', '')
  loadVideoBlob().then(blob => {
    if (!previews.isCurrent(previewGen) || !blob) return
    video.src = previews.add(blob)
    preview.append(video)
    const sizeMb = (blob.size / (1024 * 1024)).toFixed(1)
    info.textContent = sizeMb + ' MB · ' + (blob.type || 'video')
  })

  if (removeBtn) fileSection.append(info, removeBtn)
  fileSection.append(preview)

  return fileSection
}
