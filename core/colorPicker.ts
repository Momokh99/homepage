import { renderSchemaForm } from './schemaForm'
import {
  BACKGROUND_PALETTE_EVENT,
  FALLBACK_WIDGET_COLORS,
  getCachedBackgroundPalette,
  sampleBackgroundPalette
} from './backgroundPalette'
import type { BackgroundConfig } from './types'

export interface WidgetColorPickerOptions {
  /** Optional heading shown above the swatches. */
  label?: string
  /** Background whose sampled colours populate the swatches. */
  background?: BackgroundConfig
  /** Fallback shown in the native colour input when no colour is set. */
  fallback?: string
  /** `undefined` means Default (clear the colour override). */
  onChange: (color: string | undefined) => void
}

/**
 * Renders Default + background-derived colour swatches and a native colour
 * input. Shared by the setup wizard Style step and Settings style forms.
 */
export function renderWidgetColorPicker(
  current: string | undefined,
  options: WidgetColorPickerOptions
): HTMLElement {
  const { label, background, fallback = '#d9d9d9', onChange } = options
  const wrap = document.createElement('div')
  wrap.className = 'appearance-quick-color'

  if (label) {
    const labelEl = document.createElement('span')
    labelEl.className = 'schema-label'
    labelEl.textContent = label
    wrap.append(labelEl)
  }

  const swatches = document.createElement('div')
  swatches.className = 'appearance-swatches'
  wrap.append(swatches)

  const buttons: HTMLButtonElement[] = []
  let currentValue = (current ?? '').trim().toLowerCase()

  const syncActive = (): void => {
    for (const btn of buttons) {
      const value = btn.dataset.value
      const active = value === undefined ? currentValue === '' : currentValue === value
      btn.classList.toggle('active', active)
    }
  }

  const addSwatch = (title: string, value: string | null): void => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'appearance-swatch' + (value ? '' : ' appearance-swatch-default')
    if (value) {
      btn.style.background = value
      btn.dataset.value = value.toLowerCase()
    }
    btn.title = title
    btn.setAttribute('aria-label', title)
    btn.addEventListener('click', () => {
      currentValue = (value ?? '').toLowerCase()
      syncActive()
      const input = wrap.querySelector<HTMLInputElement>('input[type="color"]')
      if (input) input.value = value ?? fallback
      onChange(value ?? undefined)
    })
    buttons.push(btn)
    swatches.append(btn)
  }

  const renderSwatches = (colors: readonly string[]): void => {
    swatches.replaceChildren()
    buttons.length = 0
    addSwatch('Default', null)
    for (const color of colors) addSwatch(color, color)
    syncActive()
  }

  const initialColors = background
    ? (getCachedBackgroundPalette(background) ?? FALLBACK_WIDGET_COLORS)
    : FALLBACK_WIDGET_COLORS
  renderSwatches(initialColors)

  if (background) {
    const refreshFromBackground = (): void => {
      const cached = getCachedBackgroundPalette(background)
      if (cached) {
        renderSwatches(cached)
        return
      }
      void sampleBackgroundPalette(background).then(colors => {
        if (wrap.isConnected) renderSwatches(colors)
      })
    }
    const onPaletteChange = (): void => {
      if (!wrap.isConnected) {
        document.removeEventListener(BACKGROUND_PALETTE_EVENT, onPaletteChange)
        return
      }
      refreshFromBackground()
    }
    document.addEventListener(BACKGROUND_PALETTE_EVENT, onPaletteChange)
    refreshFromBackground()
  }

  wrap.append(renderSchemaForm(
    [{ key: 'color', label: 'Custom color', type: 'color' }],
    { color: current ?? fallback },
    (_key, val) => {
      currentValue = typeof val === 'string' ? val.toLowerCase() : ''
      syncActive()
      onChange(typeof val === 'string' ? val : undefined)
    }
  ))

  return wrap
}
