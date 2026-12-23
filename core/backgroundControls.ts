import { renderSchemaForm } from './schemaForm'
import {
  saveImageBlob,
  loadImageBlob,
  saveVideoBlob,
  loadVideoBlob,
  deleteVideoBlob
} from './imageStore'
import { MAX_VIDEO_BYTES, validateVideoFile } from './mediaLimits'
import { applyBackgroundColor, applyBackgroundStyle, noteImageSourceChanged, noteVideoSourceChanged } from './theme'
import { notifyBackgroundPaletteChanged } from './backgroundPalette'
import type { PreviewResources } from './previewUrls'
import type { BackgroundAnimation, BackgroundConfig, Field } from './types'

export const BACKGROUND_TYPES = ['color', 'image', 'video'] as const

const VIDEO_HINT =
  'Muted loop, max 100 MB. Short seamless 720p clips look best. Playback pauses automatically with Reduce Motion.'

const QUICK_BACKGROUND_COLORS: readonly { value: string; label: string }[] = [
  { value: 'hsl(220 15% 15%)', label: 'Slate' },
  { value: 'hsl(220 35% 14%)', label: 'Midnight' },
  { value: 'hsl(260 30% 18%)', label: 'Plum' },
  { value: 'hsl(200 30% 16%)', label: 'Ocean' },
  { value: 'hsl(20 20% 18%)', label: 'Espresso' },
  { value: 'hsl(150 20% 16%)', label: 'Forest' }
]

export interface BackgroundControlOptions {
  previews: PreviewResources
  apply: () => void | Promise<void>
  rerender: () => void
  allowRemoveVideo?: boolean
  /** Quick-start layout for the setup wizard: compact type picker + colour swatches. */
  quickPick?: boolean
}

function isBackgroundAnimation(value: string): value is BackgroundAnimation {
  return (
    value === 'none' ||
    value === 'gradient' ||
    value === 'stars' ||
    value === 'waves' ||
    value === 'shooting'
  )
}

/**
 * Renders the shared Appearance/Background controls (type, animation, colour,
 * image/video upload, blur/dim) into `container`.
 *
 * Mutates `background` in place and calls `apply`/`rerender` so both the
 * settings panel and the setup wizard stay in sync with the same behavior.
 */
export function renderBackgroundControls(
  container: HTMLElement,
  background: BackgroundConfig,
  options: BackgroundControlOptions
): void {
  const { previews, apply, rerender, allowRemoveVideo = false, quickPick = false } = options
  const previewGen = previews.generation()

  if (quickPick) {
    container.append(renderQuickTypePicker(background, () => {
      void apply()
      rerender()
    }))
  } else {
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
      const value = typeSelect.value
      const next = value === 'color' || value === 'image' || value === 'video' ? value : 'color'
      background.type = next
      apply()
      rerender()
    })
    typeRow.append(typeLabel, typeSelect)
    container.append(typeRow)
  }

  if (background.type !== 'video') {
    const animRow = document.createElement('div')
    animRow.className = 'appearance-bg-type'
    const animLabel = document.createElement('span')
    animLabel.className = 'schema-label'
    animLabel.textContent = 'Animation'
    const animSelect = document.createElement('select')
    const animGroups: { label: string; options: string[] }[] = [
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
      if (isBackgroundAnimation(animSelect.value)) background.animation = animSelect.value
      apply()
    })
    animRow.append(animLabel, animSelect)
    container.append(animRow)
  }

  if ((background.type || 'color') === 'color') {
    if (quickPick) {
      container.append(renderQuickColorPicker(background))
    } else {
      const colorSchema: Field[] = [{ key: 'value', label: 'Color', type: 'color' }]
      container.append(renderSchemaForm(colorSchema, background, (_key, val) => {
        background.value = typeof val === 'string' ? val : ''
        applyBackgroundColor(background)
        notifyBackgroundPaletteChanged()
      }))
    }
  }

  if (background.type === 'image') {
    container.append(renderImageUpload(background, previews, previewGen, apply, rerender))
  }

  if (background.type === 'video') {
    container.append(
      renderVideoUpload(background, previews, previewGen, apply, rerender, allowRemoveVideo)
    )
  }

  const blurMax = (background.type || 'color') === 'video' ? 12 : 20
  const slidersSchema: Field[] = [
    { key: 'blur', label: 'Blur', type: 'range', min: 0, max: blurMax, step: 1 },
    { key: 'dim', label: 'Dim', type: 'range', min: 0, max: 80, step: 5 }
  ]
  container.append(renderSchemaForm(slidersSchema, background, (key, val) => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return
    if (key === 'blur') background.blur = val
    else if (key === 'dim') background.dim = val
    applyBackgroundStyle(background)
  }))
}

function renderQuickTypePicker(
  background: BackgroundConfig,
  onSelect: () => void
): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'appearance-bg-types'
  const label = document.createElement('span')
  label.className = 'schema-label'
  label.textContent = 'Background type'
  wrap.append(label)

  const row = document.createElement('div')
  row.className = 'appearance-bg-type-buttons'
  const buttons: HTMLButtonElement[] = []
  for (const opt of BACKGROUND_TYPES) {
    const active = opt === (background.type || 'color')
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'appearance-bg-type-btn' + (active ? ' active' : '')
    btn.textContent = opt.charAt(0).toUpperCase() + opt.slice(1)
    btn.setAttribute('aria-pressed', String(active))
    btn.addEventListener('click', () => {
      if (background.type === opt) return
      background.type = opt
      for (const b of buttons) {
        const isActive = b === btn
        b.classList.toggle('active', isActive)
        b.setAttribute('aria-pressed', String(isActive))
      }
      onSelect()
    })
    buttons.push(btn)
    row.append(btn)
  }
  wrap.append(row)
  return wrap
}

function renderQuickColorPicker(background: BackgroundConfig): HTMLElement {
  const wrap = document.createElement('div')
  wrap.className = 'appearance-quick-color'

  const label = document.createElement('span')
  label.className = 'schema-label'
  label.textContent = 'Background color'
  wrap.append(label)

  const swatches = document.createElement('div')
  swatches.className = 'appearance-swatches'
  const buttons: HTMLButtonElement[] = []
  for (const color of QUICK_BACKGROUND_COLORS) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'appearance-swatch'
    btn.style.background = color.value
    btn.title = color.label
    btn.setAttribute('aria-label', color.label)
    btn.addEventListener('click', () => {
      background.value = color.value
      applyBackgroundColor(background)
      notifyBackgroundPaletteChanged()
      for (const b of buttons) b.classList.toggle('active', b === btn)
    })
    buttons.push(btn)
    swatches.append(btn)
  }
  const activeIndex = QUICK_BACKGROUND_COLORS.findIndex(c => c.value === background.value)
  if (activeIndex >= 0) buttons[activeIndex]?.classList.add('active')
  wrap.append(swatches)

  const colorSchema: Field[] = [{ key: 'value', label: 'Custom color', type: 'color' }]
  wrap.append(renderSchemaForm(colorSchema, background, (_key, val) => {
    background.value = typeof val === 'string' ? val : ''
    applyBackgroundColor(background)
    notifyBackgroundPaletteChanged()
    for (const b of buttons) b.classList.remove('active')
  }))

  return wrap
}

function renderImageUpload(
  background: BackgroundConfig,
  previews: PreviewResources,
  previewGen: number,
  apply: () => void | Promise<void>,
  rerender: () => void
): HTMLElement {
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
    noteImageSourceChanged()
    background.type = 'image'
    await apply()
    rerender()
  })

  fileSection.append(fileLabel, fileInput)

  const preview = document.createElement('div')
  preview.className = 'appearance-image-preview'
  const img = document.createElement('img')
  void loadImageBlob().then(blob => {
    if (!previews.isCurrent(previewGen) || !blob) return
    img.src = previews.add(blob)
    preview.append(img)
  })
  fileSection.append(preview)

  return fileSection
}

function renderVideoUpload(
  background: BackgroundConfig,
  previews: PreviewResources,
  previewGen: number,
  apply: () => void | Promise<void>,
  rerender: () => void,
  allowRemove: boolean
): HTMLElement {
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
    noteVideoSourceChanged()
    background.type = 'video'
    await apply()
    rerender()
  })

  fileSection.append(fileLabel, hint, fileInput, status)

  const info = document.createElement('div')
  info.className = 'appearance-video-info'
  let removeBtn: HTMLButtonElement | null = null
  if (allowRemove) {
    removeBtn = document.createElement('button')
    removeBtn.type = 'button'
    removeBtn.className = 'appearance-remove-btn'
    removeBtn.textContent = 'Remove video'
    removeBtn.addEventListener('click', async () => {
      await deleteVideoBlob()
      noteVideoSourceChanged()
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
  void loadVideoBlob().then(blob => {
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
