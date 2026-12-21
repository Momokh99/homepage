import type { RegisteredWidget, WidgetConfig } from '../core/types'

type ClockStyle =
  | 'classic'
  | 'minimal'
  | 'bold'
  | 'neon'
  | 'segmented'
  | 'flip'
  | 'terminal'
  | 'braun'
  | 'ring'
  | 'neon-analog'

type ClockFormat = '12h' | '24h'

type ClockConfig = {
  clockStyle: ClockStyle
  format: ClockFormat
  fontSize: number
  color: string
}

const CLOCK_STYLE_IDS: readonly ClockStyle[] = [
  'classic',
  'minimal',
  'bold',
  'neon',
  'segmented',
  'flip',
  'terminal',
  'braun',
  'ring',
  'neon-analog'
]

type ClockTimer = { id: ReturnType<typeof setInterval> | null; update: () => void }

const timers = new WeakMap<HTMLElement, ClockTimer>()
let clockVisibilityBound = false

function ensureClockVisibilityHook(): void {
  if (clockVisibilityBound) return
  clockVisibilityBound = true
  document.addEventListener('visibilitychange', () => {
    for (const box of Array.from(document.querySelectorAll<HTMLElement>('.widget[data-type="clock"]'))) {
      const timer = timers.get(box)
      if (!timer) continue
      if (document.hidden) {
        if (timer.id != null) {
          clearInterval(timer.id)
          timer.id = null
        }
      } else {
        timer.update()
        if (timer.id == null) timer.id = setInterval(timer.update, 1000)
      }
    }
  })
}

export const CLOCK_STYLES: readonly { id: ClockStyle; label: string }[] = [
  { id: 'classic', label: 'Classic' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'bold', label: 'Bold' },
  { id: 'neon', label: 'Neon' },
  { id: 'segmented', label: 'Seven-segment' },
  { id: 'flip', label: 'Flip' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'braun', label: 'Analog — Braun' },
  { id: 'ring', label: 'Ring' },
  { id: 'neon-analog', label: 'Analog — Neon' }
]

const ANALOG_STYLES = new Set<ClockStyle>(['braun', 'neon-analog'])

const CLOCK_DEFAULTS: ClockConfig = {
  clockStyle: 'classic',
  format: '12h',
  fontSize: 48,
  color: 'hsl(0 0% 85%)'
}

function isClockStyle(value: unknown): value is ClockStyle {
  return (
    typeof value === 'string' &&
    CLOCK_STYLE_IDS.some(id => id === value)
  )
}

function readClockConfig(raw: WidgetConfig): ClockConfig {
  const fontSize = Number(raw.fontSize)
  return {
    clockStyle: isClockStyle(raw.clockStyle) ? raw.clockStyle : CLOCK_DEFAULTS.clockStyle,
    format: raw.format === '24h' ? '24h' : '12h',
    fontSize: Number.isFinite(fontSize) && fontSize > 0 ? fontSize : CLOCK_DEFAULTS.fontSize,
    color: typeof raw.color === 'string' ? raw.color : CLOCK_DEFAULTS.color
  }
}

function timeParts(date: Date, hour12: boolean): {
  h: string
  m: string
  s: string
  ampm: string
} {
  let hours = date.getHours()
  const ampm = hours >= 12 ? 'PM' : 'AM'
  if (hour12) hours = hours % 12 || 12
  return {
    h: String(hours).padStart(2, '0'),
    m: String(date.getMinutes()).padStart(2, '0'),
    s: String(date.getSeconds()).padStart(2, '0'),
    ampm
  }
}

function span(text: string, className: string): HTMLSpanElement {
  const el = document.createElement('span')
  el.className = className
  el.textContent = text
  return el
}

function renderDigital(box: HTMLElement, conf: ClockConfig): () => void {
  const hour12 = conf.format === '12h'

  if (conf.clockStyle === 'classic') {
    return () => {
      box.textContent = new Date().toLocaleTimeString([], {
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hour12
      })
    }
  }

  if (conf.clockStyle === 'segmented') {
    return renderSegmented(box, conf)
  }

  if (conf.clockStyle === 'flip') {
    return renderFlip(box, conf)
  }

  const wrap = document.createElement('div')
  wrap.className = 'clock-digital'

  const main = span('', 'clock-main')

  if (conf.clockStyle === 'terminal') {
    const line = document.createElement('div')
    line.className = 'clock-terminal-line'
    line.append(span('>', 'clock-prompt'), main)
    const cursor = span('▌', 'clock-cursor')
    line.append(cursor)
    const dateLine = span('', 'clock-terminal-date')
    wrap.append(line, dateLine)
    box.append(wrap)

    return () => {
      const now = new Date()
      const t = timeParts(now, hour12)
      main.textContent = t.h + ':' + t.m + ':' + t.s
      dateLine.textContent = now.toLocaleDateString([], {
        weekday: 'short', month: 'short', day: '2-digit'
      }).toLowerCase()
    }
  }

  const seconds = span('', 'clock-seconds')
  const ampm = span('', 'clock-ampm')
  wrap.append(main, seconds)
  if (hour12) wrap.append(ampm)
  box.append(wrap)

  return () => {
    const t = timeParts(new Date(), hour12)
    main.textContent = t.h + ':' + t.m
    seconds.textContent = t.s
    ampm.textContent = t.ampm
  }
}

/** Segments per digit: a top, b top-right, c bottom-right, d bottom, e bottom-left, f top-left, g middle */
const SEGMENT_MAP: Record<string, string> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abged',
  '3': 'abgcd',
  '4': 'fgbc',
  '5': 'afgcd',
  '6': 'afgecd',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg'
}

function createSevenDigit(): { el: HTMLElement; set: (digit: string) => void } {
  const el = document.createElement('div')
  el.className = 'seg-digit'
  const segs: Record<string, HTMLElement> = {}
  for (const name of 'abcdefg') {
    const seg = document.createElement('span')
    seg.className = 'seg seg-' + name
    el.append(seg)
    segs[name] = seg
  }
  return {
    el,
    set(digit) {
      const active = SEGMENT_MAP[digit] || ''
      for (const name of 'abcdefg') {
        segs[name]?.classList.toggle('on', active.includes(name))
      }
    }
  }
}

function renderSegmented(box: HTMLElement, conf: ClockConfig): () => void {
  const hour12 = conf.format === '12h'
  const wrap = document.createElement('div')
  wrap.className = 'clock-seven'
  const line = document.createElement('div')
  line.className = 'clock-seven-line'

  const digits = [createSevenDigit(), createSevenDigit(), createSevenDigit(), createSevenDigit()]
  const [d0, d1, d2, d3] = digits
  if (d0 && d1 && d2 && d3) {
    line.append(d0.el, d1.el, span(':', 'clock-seven-colon'), d2.el, d3.el)
  }

  const seconds = span('', 'clock-seven-seconds')
  const ampm = span('', 'clock-ampm')
  wrap.append(line)
  if (hour12) wrap.append(ampm)
  wrap.append(seconds)
  box.append(wrap)

  return () => {
    const t = timeParts(new Date(), hour12)
    ;[t.h, t.m].join('').split('').forEach((d, i) => digits[i]?.set(d))
    seconds.textContent = t.s
    ampm.textContent = t.ampm
  }
}

function renderFlip(box: HTMLElement, conf: ClockConfig): () => void {
  const hour12 = conf.format === '12h'
  const wrap = document.createElement('div')
  wrap.className = 'clock-flip'
  const line = document.createElement('div')
  line.className = 'clock-flip-line'

  const cards: HTMLElement[] = []
  const values: HTMLElement[] = []
  const makeCard = (): HTMLElement => {
    const card = document.createElement('div')
    card.className = 'flip-card'
    const value = span('0', 'flip-value')
    card.append(value)
    cards.push(card)
    values.push(value)
    return card
  }

  line.append(makeCard(), makeCard(), span(':', 'clock-flip-colon'), makeCard(), makeCard())
  const seconds = span('', 'clock-flip-seconds')
  const ampm = span('', 'clock-ampm')
  wrap.append(line, seconds)
  if (hour12) wrap.append(ampm)
  box.append(wrap)

  const flip = (index: number, next: string): void => {
    const value = values[index]
    if (!value || value.textContent === next) return
    value.textContent = next
    const card = cards[index]
    if (!card) return
    card.classList.remove('flipping')
    void card.offsetWidth
    card.classList.add('flipping')
  }

  return () => {
    const t = timeParts(new Date(), hour12)
    ;[t.h, t.m].join('').split('').forEach((d, i) => flip(i, d))
    seconds.textContent = t.s
    ampm.textContent = t.ampm
  }
}

function renderAnalog(box: HTMLElement, conf: ClockConfig): () => void {
  const face = document.createElement('div')
  face.className = 'clock-analog'

  const ticks = document.createElement('div')
  ticks.className = 'clock-ticks'
  for (let i = 0; i < 12; i++) {
    const tick = document.createElement('span')
    tick.className = 'clock-tick' + (i % 3 === 0 ? ' major' : '')
    tick.style.setProperty('--tick-angle', i * 30 + 'deg')
    ticks.append(tick)
  }
  face.append(ticks)

  if (conf.clockStyle === 'braun') {
    const numerals = document.createElement('div')
    numerals.className = 'clock-numerals'
    for (let i = 1; i <= 12; i++) {
      const n = span(String(i), 'clock-numeral')
      n.style.setProperty('--num-angle', i * 30 + 'deg')
      numerals.append(n)
    }
    face.append(numerals)
  }

  const hourHand = document.createElement('div')
  hourHand.className = 'clock-hand clock-hand-hour'
  const minuteHand = document.createElement('div')
  minuteHand.className = 'clock-hand clock-hand-minute'
  const secondHand = document.createElement('div')
  secondHand.className = 'clock-hand clock-hand-second'
  const pin = document.createElement('div')
  pin.className = 'clock-pin'
  face.append(hourHand, minuteHand, secondHand, pin)
  box.append(face)

  return () => {
    const now = new Date()
    const sec = now.getSeconds()
    const min = now.getMinutes()
    const hr = now.getHours() % 12
    face.style.setProperty('--hour-angle', hr * 30 + min * 0.5 + 'deg')
    face.style.setProperty('--minute-angle', min * 6 + sec * 0.1 + 'deg')
    face.style.setProperty('--second-angle', sec * 6 + 'deg')
  }
}

function renderRing(box: HTMLElement, conf: ClockConfig): () => void {
  const hour12 = conf.format === '12h'
  const ring = document.createElement('div')
  ring.className = 'clock-ring'

  const inner = document.createElement('div')
  inner.className = 'clock-ring-inner'
  const time = span('', 'clock-ring-time')
  const label = span('', 'clock-ring-label')
  inner.append(time, label)
  ring.append(inner)
  box.append(ring)

  return () => {
    const now = new Date()
    const t = timeParts(now, hour12)
    time.textContent = t.h + ':' + t.m
    label.textContent = now.toLocaleDateString([], { weekday: 'short', day: '2-digit' }).toLowerCase()
    const progress = (now.getSeconds() + now.getMilliseconds() / 1000) / 60 * 360
    ring.style.setProperty('--ring-progress', progress + 'deg')
  }
}

/**
 * Renders a static, non-ticking clock sample into a preview box (used by the
 * setup wizard's preset grid). The element should carry the `clock-style-*`
 * class for the preset.
 */
export function renderClockPreview(box: HTMLElement, preset: string): void {
  const style: ClockStyle = isClockStyle(preset) ? preset : 'classic'
  const conf: ClockConfig = {
    clockStyle: style,
    format: '12h',
    fontSize: 20,
    color: ''
  }
  box.classList.add('clock-style-' + style)
  let update: () => void
  if (ANALOG_STYLES.has(style)) update = renderAnalog(box, conf)
  else if (style === 'ring') update = renderRing(box, conf)
  else update = renderDigital(box, conf)
  update()
}

export const clockWidget: RegisteredWidget = {
  id: 'clock',
  name: 'Clock',
  defaults: CLOCK_DEFAULTS,
  settingsSchema: [
    {
      key: 'clockStyle',
      label: 'Preset',
      type: 'select',
      options: CLOCK_STYLES.map(s => s.id),
      optionLabels: Object.fromEntries(CLOCK_STYLES.map(s => [s.id, s.label]))
    },
    { key: 'format',   label: 'Format',   type: 'select', options: ['12h', '24h'] },
    { key: 'fontSize', label: 'Font Size', type: 'range', min: 12, max: 200, step: 2 },
    { key: 'color',    label: 'Color',    type: 'color' }
  ],
  render(box, rawConfig) {
    const config = readClockConfig(rawConfig)
    const preset = config.clockStyle

    for (const cls of Array.from(box.classList)) {
      if (cls.startsWith('clock-style-')) box.classList.remove(cls)
    }
    box.classList.add('clock-style-' + preset)

    // Scale with the global / per-widget font scale custom property.
    box.style.fontSize = `calc(${config.fontSize}px * var(--widget-font-scale, 1))`
    box.style.setProperty(
      '--clock-size',
      `calc(${Math.round(config.fontSize * 2.2)}px * var(--widget-font-scale, 1))`
    )
    if (rawConfig.color) box.style.color = config.color
    else box.style.removeProperty('color')

    box.replaceChildren()

    let update: () => void
    if (ANALOG_STYLES.has(preset)) update = renderAnalog(box, config)
    else if (preset === 'ring') update = renderRing(box, config)
    else update = renderDigital(box, config)

    update()
    ensureClockVisibilityHook()
    const prev = timers.get(box)
    if (prev?.id != null) clearInterval(prev.id)
    const id = document.hidden ? null : setInterval(update, 1000)
    timers.set(box, { id, update })
  }
}
