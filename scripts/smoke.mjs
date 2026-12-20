import { chromium } from 'playwright'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const targets = ['chrome-mv3', 'firefox-mv3']
const fixturePath = join(root, 'fixtures', 'settings-wizard.json')

async function prepareExtension(target) {
  const sourceDir = join(root, '.output', target)
  if (!existsSync(join(sourceDir, 'manifest.json'))) {
    throw new Error(`Missing build output for ${target}. Run "npm run build" first.`)
  }

  const manifest = JSON.parse(await readFile(join(sourceDir, 'manifest.json'), 'utf8'))
  if (!manifest.background?.scripts) {
    return { dir: sourceDir, cleanup: async () => {} }
  }

  // Firefox builds declare background.scripts; Chromium only loads MV3
  // service-worker backgrounds, so copy the build with an equivalent manifest.
  const tempDir = await mkdtemp(join(tmpdir(), `homepage-${target}-`))
  await cp(sourceDir, tempDir, { recursive: true })
  manifest.background = { service_worker: manifest.background.scripts[0] }
  delete manifest.browser_specific_settings
  await writeFile(join(tempDir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  return {
    dir: tempDir,
    cleanup: () => rm(tempDir, { recursive: true, force: true })
  }
}

async function runTarget(target, fixture) {
  const { dir, cleanup } = await prepareExtension(target)
  const userDataDir = await mkdtemp(join(tmpdir(), 'homepage-profile-'))
  const result = {
    target,
    checks: {},
    pageErrors: [],
    consoleErrors: []
  }

  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    channel: 'chromium',
    args: [
      `--disable-extensions-except=${dir}`,
      `--load-extension=${dir}`,
      '--no-sandbox',
      '--disable-gpu'
    ]
  })

  try {
    let [worker] = context.serviceWorkers()
    if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 15000 })
    const extensionId = new URL(worker.url()).host

    const page = await context.newPage()
    page.on('pageerror', (error) => result.pageErrors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') result.consoleErrors.push(message.text())
    })

    // First run: defaults are seeded, widgets mount and the setup wizard opens.
    await page.goto(`chrome-extension://${extensionId}/newtab.html`, { waitUntil: 'load' })
    await page.waitForSelector('.widget', { timeout: 15000 })
    await page.waitForSelector('.setup-overlay', { timeout: 15000 })
    result.checks.widgetCount = await page.locator('.widget').count()
    result.checks.widgetTypes = await page.locator('.widget').evaluateAll((els) =>
      els.map((el) => el.dataset.type)
    )
    result.checks.searchInput = await page.locator('.widget[data-type="search"] .search-input').count()
    result.checks.bookmarkTiles = await page.locator('.widget[data-type="bookmarks"] .bookmark-tile').count()

    // Walk every wizard step and finish; this saves settings and reloads.
    for (let step = 0; step < 4; step++) {
      await page.locator('.setup-btn-primary').click()
    }
    await Promise.all([
      page.waitForEvent('load', { timeout: 15000 }),
      page.locator('.setup-btn-primary').click()
    ])
    await page.waitForSelector('.widget', { timeout: 15000 })
    const wizardSaved = await page.evaluate(() => chrome.storage.local.get('settings'))
    result.checks.wizardSaved =
      wizardSaved.settings?.setupComplete === true && wizardSaved.settings?.widgets?.length === 3

    // Settings panel via query parameter, tab switching and Save persistence.
    await page.goto(`chrome-extension://${extensionId}/newtab.html?settings=open`, { waitUntil: 'load' })
    await page.waitForSelector('.settings-panel.open', { timeout: 10000 })
    result.checks.settingsPanelOpens = true
    await page.locator('.settings-tab', { hasText: 'Widgets' }).click()
    await page.waitForSelector('.wm-row', { timeout: 10000 })
    result.checks.widgetRows = await page.locator('.wm-row').count()
    await page.locator('.settings-tab', { hasText: 'Appearance' }).click()
    await page.waitForSelector('.schema-range input', { timeout: 10000 })

    const gapRange = page
      .locator('.schema-row', { hasText: 'Widget gap (px)' })
      .locator('input[type="range"]')
      .first()
    await gapRange.evaluate((el) => {
      el.value = '64'
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await Promise.all([
      page.waitForEvent('load', { timeout: 15000 }),
      page.locator('.settings-footer .settings-save', { hasText: 'Save' }).click()
    ])
    await page.waitForSelector('.widget', { timeout: 15000 })
    const saved = await page.evaluate(() => chrome.storage.local.get('settings'))
    result.checks.savedWidgetGap = saved.settings?.widgetGap
    result.checks.widgetsAfterSave = await page.locator('.widget').count()

    // A captured real-settings fixture loads and renders cleanly.
    await page.evaluate(async (settings) => {
      await chrome.storage.local.set({ settings })
    }, fixture)
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('.widget', { timeout: 15000 })
    const fixtureStorage = await page.evaluate(() => chrome.storage.local.get('settings'))
    result.checks.fixtureWidgets = await page.locator('.widget').count()
    result.checks.fixtureWidgetGap = fixtureStorage.settings?.widgetGap

    const expected = [
      ['widgetCount', 3, result.checks.widgetCount],
      ['widgetTypes', 'clock,search,bookmarks', result.checks.widgetTypes?.join(',')],
      ['searchInput', 1, result.checks.searchInput],
      ['bookmarkTiles', 12, result.checks.bookmarkTiles],
      ['wizardSaved', true, result.checks.wizardSaved],
      ['settingsPanelOpens', true, result.checks.settingsPanelOpens],
      ['widgetRows', 3, result.checks.widgetRows],
      ['savedWidgetGap', 64, result.checks.savedWidgetGap],
      ['widgetsAfterSave', 3, result.checks.widgetsAfterSave],
      ['fixtureWidgets', 3, result.checks.fixtureWidgets],
      ['fixtureWidgetGap', 32, result.checks.fixtureWidgetGap]
    ]
    const failures = expected
      .filter(([, want, got]) => want !== got)
      .map(([name, want, got]) => `${name}: expected ${want}, got ${got}`)
    if (result.pageErrors.length) failures.push(`page errors: ${result.pageErrors.join('; ')}`)
    if (failures.length) result.failures = failures
  } finally {
    await context.close().catch(() => {})
    await rm(userDataDir, { recursive: true, force: true })
    await cleanup()
  }

  return result
}

const fixture = JSON.parse(await readFile(fixturePath, 'utf8'))
let failed = false
for (const target of targets) {
  const result = await runTarget(target, fixture)
  console.log(JSON.stringify(result, null, 2))
  if (result.failures?.length) failed = true
}
process.exit(failed ? 1 : 0)
