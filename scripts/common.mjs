/**
 * Shared config and helpers for quality-gate scripts.
 * Single source for paths, parseJSONC, and default thresholds.
 */

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.resolve(__dirname, '..')

export const TEST_IMAGES_DIR = path.join(ROOT, 'test-images')
export const EXPECTED_JSONC_PATH = path.join(TEST_IMAGES_DIR, 'expected.jsonc')
export const QUALITY_THRESHOLDS_PATH = path.join(TEST_IMAGES_DIR, 'quality-thresholds.jsonc')
export const SIZE_OVERRIDES_PATH = path.join(TEST_IMAGES_DIR, 'size-overrides.jsonc')

export const DEFAULT_SIZE_TOLERANCE = 1.1
export const SSIM_THRESHOLD_DEFAULT = 0.98
export const PSNR_THRESHOLD_DEFAULT = 30

/**
 * Strip comments and trailing commas without touching string contents.
 * Walks the text once, copying string literals verbatim.
 */
function stripJSONC(text) {
  let out = ''
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    const next = text[i + 1]
    if (ch === '"') {
      let j = i + 1
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1
      out += text.slice(i, j + 1)
      i = j + 1
    } else if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++
    } else if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2)
      i = end === -1 ? text.length : end + 2
    } else if (
      ch === ',' &&
      /^\s*(?:\/\/[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*[}\]]/.test(text.slice(i + 1))
    ) {
      i++
    } else {
      out += ch
      i++
    }
  }
  return out
}

export function parseJSONC(text) {
  return JSON.parse(stripJSONC(text))
}

export function loadJSONCIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null
  return parseJSONC(fs.readFileSync(filePath, 'utf-8'))
}
