import { expect, type Locator, type Page, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

import { parseJSONC } from '../../../scripts/common.mjs'
import {
  E2E_BENCHMARK_CHIP_TIMEOUT_MS,
  E2E_DOWNLOAD_WAIT_MS,
  E2E_PAGE_LOAD_TIMEOUT_MS,
  E2E_SIZE_TOLERANCE,
} from './constants'
import { openApp } from './open-app'

const TEST_OUTPUT_DIR = path.join(process.cwd(), 'test-output')
const TEST_IMAGES_DIR = path.join(process.cwd(), 'test-images')
const RASTER_FORMATS = ['webp', 'avif', 'jpeg', 'png']
const REFERENCE_PROJECT = 'chromium'

const BYTES_PER_KB = 1024
const BYTES_PER_MB = 1024 * 1024
const BYTES_PER_GB = 1024 * 1024 * 1024

type Ceilings = Record<string, string>

function parseSize(size: string): number {
  const match = /^(\d+(\.\d+)?)\s*([KMG]B)$/i.exec(size.trim())
  if (!match) throw new Error(`Unparseable size ceiling: ${JSON.stringify(size)}`)
  const value = Number(match[1])
  const unit = (match[3] ?? '').toUpperCase()
  if (unit === 'KB') return value * BYTES_PER_KB
  if (unit === 'MB') return value * BYTES_PER_MB
  return value * BYTES_PER_GB
}

const sizeOverridesPath = path.join(TEST_IMAGES_DIR, 'size-overrides.jsonc')
const sizeOverrides: Record<string, Record<string, number>> = fs.existsSync(sizeOverridesPath)
  ? (parseJSONC(fs.readFileSync(sizeOverridesPath, 'utf8')) as Record<
      string,
      Record<string, number>
    >)
  : {}
const expectedData = parseJSONC(
  fs.readFileSync(path.join(TEST_IMAGES_DIR, 'expected.jsonc'), 'utf8'),
) as Record<string, Ceilings | string>

async function selectRasterFormats(page: Page) {
  await page.getByRole('button', { name: 'Custom' }).first().click()
  for (const format of RASTER_FORMATS) {
    const button = page.getByRole('button', { name: new RegExp(`^${format}$`, 'i') })
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
  }
  await page.getByRole('button', { name: /Apply to All/i }).click()
}

async function sizeInBytes(chip: Locator): Promise<number> {
  const text = await chip.innerText()
  const match = /([\d.]+)\s*(KB|MB|B)\b/i.exec(text)
  if (!match)
    throw new Error(`Cannot read a size (B, KB or MB) from chip text: ${JSON.stringify(text)}`)
  const value = Number(match[1])
  const unit = (match[2] ?? '').toUpperCase()
  if (unit === 'MB') return value * BYTES_PER_MB
  if (unit === 'KB') return value * BYTES_PER_KB
  return value
}

test.describe('Size ceilings and exported outputs', () => {
  test.beforeEach(async ({ page }) => {
    test.slow()
    fs.mkdirSync(TEST_OUTPUT_DIR, { recursive: true })
    await openApp(page)
  })

  for (const [filename, expected] of Object.entries(expectedData)) {
    test(`optimizes ${filename} within its size ceilings`, async ({
      browserName,
      page,
    }, testInfo) => {
      const filePath = path.join(TEST_IMAGES_DIR, filename)
      expect(fs.existsSync(filePath)).toBe(true)

      const ceilings: Ceilings = typeof expected === 'string' ? { svg: expected } : expected
      if (typeof expected !== 'string') await selectRasterFormats(page)

      await page.locator('input[type="file"]').setInputFiles(filePath)
      const row = page.locator('[data-testid^="queue-row-"]').first()
      await expect(row).toBeVisible({ timeout: E2E_PAGE_LOAD_TIMEOUT_MS })

      for (const [format, ceiling] of Object.entries(ceilings)) {
        const chip = row.getByRole('button', { name: new RegExp(`^Download ${format}`, 'i') })
        await expect(chip).toContainText(/\d\s*(KB|MB|B)\b/i, {
          timeout: E2E_BENCHMARK_CHIP_TIMEOUT_MS,
        })

        const isReference = testInfo.project.name === REFERENCE_PROJECT
        const tolerance =
          browserName === 'chromium'
            ? E2E_SIZE_TOLERANCE
            : (sizeOverrides[filename]?.[format] ?? E2E_SIZE_TOLERANCE)
        expect(await sizeInBytes(chip)).toBeLessThanOrEqual(parseSize(ceiling) * tolerance)

        // Only the reference project exports files; other projects just check ceilings.
        if (!isReference) continue

        const base = path.basename(filename, path.extname(filename))
        const extension = format === 'jpeg' ? 'jpg' : format
        const [download] = await Promise.all([
          page.waitForEvent('download', { timeout: E2E_DOWNLOAD_WAIT_MS }),
          chip.click(),
        ])
        await download.saveAs(path.join(TEST_OUTPUT_DIR, `${base}.${extension}`))
      }
    })
  }
})
