import { loadSettings, saveSettings } from './storage.js'
import { applyBackground } from './theme.js'
import { applyGroupLayout, relayoutWidget, setWidgetGap } from './layout.js'
import { getWidget } from './registry.js'
import { applyWidgetCSS } from './customCSS.js'
import { renderSchemaForm } from './schemaForm.js'
import { mountWidgetManager } from './widgetManager.js'
import { saveImageBlob, loadImageBlob, saveVideoBlob, loadVideoBlob, deleteVideoBlob } from './imageStore.js'
import { MAX_VIDEO_BYTES, validateVideoFile } from './mediaLimits.js'
import { applyWidgetStyle } from './widgetStyle.js'
import { renderWidgetStyleForm } from './styleForm.js'
import { renderStylePresets } from './stylePresets.js'

/** @type {HTMLElement | null} */
let panel = null
/** @type {HTMLElement | null} */
let content = null
/** @type {import('./types.js').Settings | null} */
let draft = null
/** @type {import('./types.js').Settings | null} */
let originalSettings = null

/** @type {string[]} */
let previewUrls = []
let previewGeneration = 0

function revokePreviewUrls() {
    for (const url of previewUrls) URL.revokeObjectURL(url)
    previewUrls = []
}

function renderAppearance() {
    previewGeneration++
    revokePreviewUrls()
    content.innerHTML = ''

    const bg = draft.background || {}

    // Background type selector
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
        if (opt === (bg.type || 'color')) option.selected = true
        typeSelect.append(option)
    }
    typeSelect.addEventListener('change', () => {
        const next = typeSelect.value === 'image' || typeSelect.value === 'video' ? typeSelect.value : 'color'
        draft.background = draft.background || {}
        draft.background.type = /** @type {any} */ (next)
        applyBackground(draft.background)
        renderAppearance()
    })
    typeRow.append(typeLabel, typeSelect)
    content.append(typeRow)

    // Background animation selector (not applicable to video backgrounds)
    if (bg.type !== 'video') {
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
                if (opt === (bg.animation || 'none')) option.selected = true
                groupEl.append(option)
            }
            animSelect.append(groupEl)
        }
        animSelect.addEventListener('change', () => {
            draft.background = draft.background || {}
            draft.background.animation = /** @type {any} */ (animSelect.value)
            applyBackground(draft.background)
        })
        animRow.append(animLabel, animSelect)
        content.append(animRow)
    }

    // Color picker (only when type=color)
    if ((bg.type || 'color') === 'color') {
        /** @type {import('./types.js').Field[]} */
        const colorSchema = [
            { key: 'value', label: 'Color', type: 'color' }
        ]
        const colorForm = renderSchemaForm(colorSchema, bg, (key, val) => {
            draft.background = draft.background || {}
            draft.background[key] = val
            applyBackground(draft.background)
        })
        content.append(colorForm)
    }

    // File upload (only when type=image)
    if (bg.type === 'image') {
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
            draft.background = draft.background || {}
            draft.background.type = 'image'
            await applyBackground(draft.background)
            renderAppearance()
        })

        fileSection.append(fileLabel, fileInput)

        // Show current image preview if one exists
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

        content.append(fileSection)
    }

    // Video upload (only when type=video)
    if (bg.type === 'video') {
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
            draft.background = draft.background || {}
            draft.background.type = 'video'
            await applyBackground(draft.background)
            renderAppearance()
        })

        const info = document.createElement('div')
        info.className = 'appearance-video-info'

        const removeBtn = document.createElement('button')
        removeBtn.type = 'button'
        removeBtn.className = 'appearance-remove-btn'
        removeBtn.textContent = 'Remove video'
        removeBtn.addEventListener('click', async () => {
            await deleteVideoBlob()
            draft.background = draft.background || {}
            if (draft.background.type === 'video') draft.background.type = 'color'
            applyBackground(draft.background)
            renderAppearance()
        })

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
                const sizeMb = (blob.size / (1024 * 1024)).toFixed(1)
                const name = /** @type {any} */ (blob).name
                info.textContent = (name ? name + ' · ' : '') + sizeMb + ' MB · ' + (blob.type || 'video')
            }
        })

        fileSection.append(fileLabel, hint, fileInput, status, info, removeBtn, preview)
        content.append(fileSection)
    }

    // Blur and Dim sliders
    /** @type {import('./types.js').Field[]} */
    const slidersSchema = [
        { key: 'blur', label: 'Blur', type: 'range', min: 0, max: 20, step: 1 },
        { key: 'dim', label: 'Dim', type: 'range', min: 0, max: 80, step: 5 }
    ]
    const slidersForm = renderSchemaForm(slidersSchema, bg, (key, val) => {
        draft.background = draft.background || {}
        draft.background[key] = val
        applyBackground(draft.background)
    })
    content.append(slidersForm)

    // Widget layout gap
    const layoutSection = document.createElement('div')
    layoutSection.className = 'widget-style-section'

    const layoutTitle = document.createElement('div')
    layoutTitle.className = 'wm-form-section-title'
    layoutTitle.textContent = 'Layout'
    layoutSection.append(layoutTitle)

    const gapForm = renderSchemaForm(
        [{ key: 'widgetGap', label: 'Widget gap (px)', type: 'range', min: 0, max: 160, step: 4 }],
        { widgetGap: draft.widgetGap ?? 32 },
        (_key, val) => {
            draft.widgetGap = Number(val)
            setWidgetGap(draft.widgetGap)
        }
    )
    layoutSection.append(gapForm)
    content.append(layoutSection)

    // Global widget typography / scale
    const styleSection = document.createElement('div')
    styleSection.className = 'widget-style-section'

    const styleTitle = document.createElement('div')
    styleTitle.className = 'wm-form-section-title'
    styleTitle.textContent = 'Widget Style'
    styleSection.append(styleTitle)

    const presets = renderStylePresets(draft.widgetStyle, (style) => {
        draft.widgetStyle = { ...style }
        applyAllWidgetStyles()
        renderAppearance()
    })
    styleSection.append(presets)

    const styleForm = renderWidgetStyleForm(draft.widgetStyle, (key, val) => {
        draft.widgetStyle = draft.widgetStyle || {}
        draft.widgetStyle[key] = val
        applyAllWidgetStyles()
    })
    styleSection.append(styleForm)
    content.append(styleSection)
}

function applyAllWidgetStyles() {
    for (const instance of draft?.widgets || []) {
        const box = /** @type {HTMLElement | null} */ (
            document.querySelector('.widget[data-instance-id="' + CSS.escape(instance.instanceId) + '"]')
        )
        if (box) applyWidgetStyle(box, draft?.widgetStyle, instance.config?.style)
    }
}

/** @type {Set<string>} */
const LAYOUT_KEYS = new Set(['group', 'positionX', 'positionY', 'width', 'height', 'margin'])

/**
 * Applies a draft layout change to the live page without persisting.
 *
 * @param {import('./types.js').WidgetInstance} [instance]
 * @param {string} [groupName]
 * @param {string} [changedKey]
 */
function previewDraft(instance, groupName, changedKey) {
    if (groupName != null) {
        const gc = /** @type {HTMLElement | null} */ (
            document.querySelector('.widget-group[data-group="' + CSS.escape(groupName) + '"]')
        )
        if (gc) applyGroupLayout(gc, draft?.groups?.[groupName])
        return
    }
    if (!instance) return
    const box = /** @type {HTMLElement | null} */ (
        document.querySelector('.widget[data-instance-id="' + CSS.escape(instance.instanceId) + '"]')
    )
    if (!box) return
    if (changedKey === 'customCSS') {
        applyWidgetCSS(instance.instanceId, instance.config?.customCSS)
        return
    }
    if (changedKey === 'style') {
        applyWidgetStyle(box, draft?.widgetStyle, instance.config?.style)
        return
    }
    if (changedKey === 'group') {
        const g = instance.config?.group
        const gc = g
            ? /** @type {HTMLElement | null} */ (document.querySelector('.widget-group[data-group="' + CSS.escape(g) + '"]'))
            : null
        const parent = gc || document.getElementById('widgets')
        if (parent) {
            parent.append(box)
            box.classList.toggle('widget-grouped', !!gc)
        }
        relayoutWidget(box, instance.config)
        return
    }
    if (changedKey == null || LAYOUT_KEYS.has(changedKey)) {
        relayoutWidget(box, instance.config)
        return
    }
    const def = getWidget(instance.type)
    if (!def) return
    applyWidgetStyle(box, draft?.widgetStyle, instance.config?.style)
    box.replaceChildren()
    def.render(box, instance.config)
    relayoutWidget(box, instance.config)
}

function revertDraft() {
    if (!originalSettings) return
    applyBackground(originalSettings.background)
    setWidgetGap(originalSettings.widgetGap ?? 32)
    for (const [name, g] of Object.entries(originalSettings.groups || {})) {
        const gc = /** @type {HTMLElement | null} */ (
            document.querySelector('.widget-group[data-group="' + CSS.escape(name) + '"]')
        )
        if (gc) applyGroupLayout(gc, g)
    }
    const instances = originalSettings.widgets || []
    for (const el of document.querySelectorAll('.widget[data-instance-id]')) {
        const box = /** @type {HTMLElement} */ (el)
        const inst = instances.find(w => w.instanceId === box.dataset.instanceId)
        if (!inst) continue
        applyWidgetStyle(box, originalSettings.widgetStyle, inst.config?.style)
        const def = getWidget(inst.type)
        if (def) {
            box.replaceChildren()
            def.render(box, inst.config)
        }
        applyWidgetCSS(inst.instanceId, inst.config?.customCSS)
        relayoutWidget(box, inst.config)
    }
}

function renderWidgets() {
    content.innerHTML = ''
    mountWidgetManager(content, draft, previewDraft)
}

const tabRenderers = {
    Appearance: renderAppearance,
    Widgets: renderWidgets
}

function exportSettings() {
    const json = JSON.stringify(draft, null, 2)
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'homepage-settings.json'
    a.click()
    URL.revokeObjectURL(url)
}

function importSettings() {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json'
    input.addEventListener('change', async () => {
        const file = input.files[0]
        if (!file) return
        try {
            const text = await file.text()
            const data = JSON.parse(text)
            if (typeof data !== 'object' || data === null) throw new Error('Invalid')
            if (!data.background || !Array.isArray(data.widgets)) throw new Error('Missing fields')
            await saveSettings(data)
            location.reload()
        } catch (e) {
            alert('Invalid settings file: ' + e.message)
        }
    })
    input.click()
}

let activeTab = 'Appearance'

export function openPanel() {
    panel?.classList.add('open')
}

export function closePanel() {
    revertDraft()
    revokePreviewUrls()
    draft = null
    panel?.classList.remove('open')
}

export function mountSettings() {
    panel = document.createElement('div')
    panel.className = 'settings-panel'

    // Header
    const header = document.createElement('div')
    header.className = 'settings-header'
    header.textContent = 'Settings'

    const closeBtn = document.createElement('button')
    closeBtn.className = 'settings-close'
    closeBtn.textContent = '✕'
    closeBtn.addEventListener('click', closePanel)
    header.append(closeBtn)

    // Tabs
    const tabs = document.createElement('div')
    tabs.className = 'settings-tabs'

    const tabNames = ['Appearance', 'Widgets']

    content = document.createElement('div')
    content.className = 'settings-content'

    for (const name of tabNames) {
        const tab = document.createElement('button')
        tab.className = 'settings-tab' + (name === activeTab ? ' active' : '')
        tab.textContent = name
        tab.addEventListener('click', () => {
            activeTab = name
            tabs.querySelectorAll('.settings-tab').forEach(t =>
                t.classList.toggle('active', t.textContent === name))
            tabRenderers[name]()
        })
        tabs.append(tab)
    }

    // Footer with Export, Import, Save buttons
    const footer = document.createElement('div')
    footer.className = 'settings-footer'

    const exportBtn = document.createElement('button')
    exportBtn.className = 'settings-save'
    exportBtn.textContent = 'Export'
    exportBtn.addEventListener('click', exportSettings)

    const importBtn = document.createElement('button')
    importBtn.className = 'settings-save'
    importBtn.textContent = 'Import'
    importBtn.addEventListener('click', importSettings)

    const saveBtn = document.createElement('button')
    saveBtn.className = 'settings-save'
    saveBtn.textContent = 'Save'
    saveBtn.addEventListener('click', async () => {
        if (draft) {
            await saveSettings(draft)
        }
        location.reload()
    })
    footer.append(exportBtn, importBtn, saveBtn)

    panel.append(header, tabs, content, footer)
    document.body.append(panel)
}

// Intercept openPanel to create draft
const originalOpen = openPanel
export function openPanelWithDraft() {
    loadSettings().then(settings => {
        originalSettings = JSON.parse(JSON.stringify(settings))
        draft = JSON.parse(JSON.stringify(settings))
        activeTab = 'Appearance'
        panel?.querySelectorAll('.settings-tab').forEach(t =>
            t.classList.toggle('active', t.textContent === activeTab))
        tabRenderers[activeTab]()
        originalOpen()
    })
}
