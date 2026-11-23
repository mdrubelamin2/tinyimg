import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const repoRoot = path.resolve(import.meta.dirname, '../../../..')
const FEATURES = {
  'config-apply': configApply,
  downloads,
  'intake-optimize': intakeOptimize,
  'preview-compare': previewCompare,
  'theme-faq': themeAndFaq,
  warm,
}
const IMAGES = {
  heic: 'heic.heic',
  png1: 'png-1.png',
  png3: 'png-3.png',
  svgRaster: 'svg-raster.svg',
  svgVector: 'svg-vector.svg',
}
const SETTLE_TIMEOUT_MS = 120_000

const options = parseArgs(process.argv.slice(2))
const featureName = options.feature
const feature = FEATURES[featureName]
if (!options.base || !options.out || !feature) {
  console.error(
    `usage: drive.mjs --base <url> --feature <${Object.keys(FEATURES).join('|')}> --out <dir>`,
  )
  process.exit(2)
}
fs.mkdirSync(options.out, { recursive: true })

const { chromium } = await import(
  pathToFileURL(path.join(repoRoot, 'node_modules/playwright/index.mjs')).href
)
const browser = await chromium.launch()
const context = await browser.newContext({
  acceptDownloads: true,
  viewport: { height: 900, width: 1440 },
})
const page = await context.newPage()
const checks = []
const consoleErrors = []
const pageErrors = []
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 200))
})
page.on('pageerror', (error) => pageErrors.push(String(error.message).slice(0, 200)))

const record = (name, ok, detail = '') => {
  checks.push({ detail, name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`)
}
const shot = (name) =>
  page.screenshot({ path: path.join(options.out, `${featureName}-${name}.png`) })

let crashed = null
try {
  await open(page, options.base)
  await feature()
} catch (error) {
  crashed = String(error.message).split('\n')[0]
  record(`${featureName} ran to completion`, false, crashed)
}

const failed = checks.filter((check) => !check.ok).length
fs.writeFileSync(
  path.join(options.out, `${featureName}-evidence.json`),
  JSON.stringify(
    {
      base: options.base,
      checks,
      consoleErrors: [...new Set(consoleErrors)],
      feature: featureName,
      pageErrors: [...new Set(pageErrors)],
      passed: failed === 0 && crashed === null,
    },
    null,
    2,
  ),
)
console.log(`${checks.length - failed}/${checks.length} checks passed, evidence in ${options.out}`)
await browser.close()
process.exit(failed === 0 && crashed === null ? 0 : 1)

function parseArgs(argv) {
  const parsed = {}
  for (let index = 0; index < argv.length; index += 2) {
    parsed[argv[index].replace(/^--/, '')] = argv[index + 1]
  }
  return parsed
}

async function open(target, base) {
  await target.goto(base, { waitUntil: 'networkidle' })
  await target
    .evaluate(() =>
      Promise.race([
        navigator.serviceWorker.ready.then(() => 'ready'),
        new Promise((resolve) => setTimeout(() => resolve('no-sw'), 4000)),
      ]),
    )
    .catch(() => 'no-sw')
  await target.waitForLoadState('networkidle')
  await target.waitForTimeout(1500)
}

function imagePaths(...names) {
  return names.map((name) => path.join(repoRoot, 'test-images', name))
}

function rows() {
  return page.locator('[data-testid^="queue-row-"]')
}

function chipsIn(locator) {
  return locator.locator('button[aria-label^="Download "]')
}

async function intake(files) {
  await page.locator('input[type="file"]').setInputFiles(files)
  await rows().first().waitFor({ timeout: 20_000 })
}

async function settle(expectedRows) {
  const startedAt = Date.now()
  for (;;) {
    const count = await rows().count()
    let done = 0
    for (let index = 0; index < count; index++) {
      const row = rows().nth(index)
      const isBusy = (await row.locator('.animate-shimmer').count()) > 0
      const hasOutcome =
        (await chipsIn(row).count()) + (await row.getByText('Error', { exact: true }).count()) > 0
      if (!isBusy && hasOutcome) done++
    }
    if (count >= expectedRows && done >= count) return { count, done }
    if (Date.now() - startedAt > SETTLE_TIMEOUT_MS) return { count, done }
    await page.waitForTimeout(500)
  }
}

async function rowSummaries() {
  const count = await rows().count()
  const summaries = []
  for (let index = 0; index < count; index++) {
    summaries.push((await rows().nth(index).innerText()).replaceAll(/\s+/g, ' ').trim())
  }
  return summaries
}

async function warm() {
  await open(page, options.base)
  record('app shell renders', (await page.getByRole('heading', { name: 'TinyIMG' }).count()) > 0)
}

async function intakeOptimize() {
  record(
    'dropzone is present',
    (await page.getByRole('button', { name: /Drop files or click/ }).count()) > 0,
  )
  await shot('home')
  const files = imagePaths(
    IMAGES.png1,
    IMAGES.png3,
    IMAGES.svgVector,
    IMAGES.svgRaster,
    IMAGES.heic,
  )
  await intake(files)
  const { count, done } = await settle(files.length)
  await shot('results')
  record(
    'every row reaches an outcome',
    count === files.length && done === count,
    `${done}/${count}`,
  )
  const summaries = await rowSummaries()
  fs.writeFileSync(path.join(options.out, 'rows.json'), JSON.stringify(summaries, null, 2))
  record('no row ended in Error', !summaries.some((summary) => /error/i.test(summary)))
  record(
    'every row shows a savings percentage',
    summaries.every((summary) => /-\d+%/.test(summary)),
    summaries.map((summary) => summary.match(/-\d+%/)?.[0] ?? 'none').join(' '),
  )
  record(
    'queue header reports all items optimized',
    (await page.getByText(`${files.length}/${files.length}`).count()) > 0,
  )
}

async function previewCompare() {
  await intake(imagePaths(IMAGES.png1))
  await settle(1)
  await page
    .getByRole('button', { name: /^Preview / })
    .first()
    .click()
  const close = page.getByRole('button', { name: 'Close preview' })
  await close.waitFor({ timeout: 10_000 })
  await page.waitForTimeout(1200)
  await shot('open')
  record('preview opens', (await close.count()) > 0)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  record('Escape closes the preview', (await close.count()) === 0)
  await page
    .getByRole('button', { name: /^Preview / })
    .first()
    .click()
  await close.waitFor({ timeout: 10_000 })
  await close.click()
  await page.waitForTimeout(400)
  record('Close preview button closes it', (await close.count()) === 0)
}

async function configApply() {
  await intake(imagePaths(IMAGES.png1))
  await settle(1)
  const before = await chipsIn(rows().first()).count()
  await page.getByRole('button', { name: 'Custom' }).first().click()
  await page.getByRole('button', { name: 'AVIF' }).click()
  await page.getByRole('button', { name: 'Custom' }).nth(1).click()
  await page.getByRole('button', { name: /Apply to All/i }).click()
  await page.waitForTimeout(500)
  await settle(1)
  await shot('applied')
  const after = await chipsIn(rows().first()).count()
  record(
    'applying custom formats and sizes adds result chips',
    after > before,
    `${before} -> ${after}`,
  )
}

async function downloads() {
  await intake(imagePaths(IMAGES.png1, IMAGES.svgVector))
  await settle(2)
  const [single] = await Promise.all([
    page.waitForEvent('download', { timeout: 15_000 }),
    chipsIn(rows().first()).first().click(),
  ])
  const singleSize = fs.statSync(await single.path()).size
  record(
    'single result downloads',
    singleSize > 0,
    `${single.suggestedFilename()} ${singleSize} bytes`,
  )
  try {
    const [zip] = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      page.getByRole('button', { name: 'Download all as ZIP' }).click(),
    ])
    const zipPath = await zip.path()
    const magic = fs.readFileSync(zipPath).subarray(0, 2).toString('latin1')
    fs.copyFileSync(zipPath, path.join(options.out, 'downloads-batch.zip'))
    record('Download All produces a zip', magic === 'PK', `${fs.statSync(zipPath).size} bytes`)
  } catch (error) {
    record(
      'Download All produces a zip',
      false,
      `${String(error.message).split('\n')[0]} (the service worker did not stream the ZIP)`,
    )
  }
}

async function themeAndFaq() {
  await page.getByRole('button', { name: /Switch to dark mode/ }).click()
  await page.waitForTimeout(400)
  const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
  await shot('dark')
  record('theme toggle switches to dark', isDark)
  const question = page.getByText('Are there any file size limits?')
  const answer = page.getByText('upload ZIP archives up to 2GB')
  await question.scrollIntoViewIfNeeded()
  record('FAQ answer is hidden before the click', !(await answer.isVisible()))
  await question.click()
  await page.waitForTimeout(500)
  await shot('faq')
  record('FAQ answer is visible after the click', await answer.isVisible())
}
