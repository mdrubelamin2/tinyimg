import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  EXPECTED_JSONC_PATH,
  loadJSONCIfExists,
  parseJSONC,
  QUALITY_THRESHOLDS_PATH,
  SIZE_OVERRIDES_PATH,
} from '../../scripts/common.mjs'

describe('JSONC parsing', () => {
  it('accepts comments and trailing commas', () => {
    const text = '{\n  // note\n  "a": [1, 2,],\n  "b": { "c": 1, },\n}\n'

    expect(parseJSONC(text)).toEqual({ a: [1, 2], b: { c: 1 } })
  })

  it.each([EXPECTED_JSONC_PATH, QUALITY_THRESHOLDS_PATH, SIZE_OVERRIDES_PATH])(
    'parses the checked-in file %s',
    (file) => {
      const text = fs.readFileSync(file, 'utf8')

      expect(() => parseJSONC(text)).not.toThrow()
    },
  )

  it('reports a malformed file instead of treating it as missing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jsonc-'))
    const file = path.join(dir, 'bad.jsonc')
    const missing = path.join(dir, 'missing.jsonc')
    fs.writeFileSync(file, '{ "a": ')

    expect(() => loadJSONCIfExists(file)).toThrow()
    expect(loadJSONCIfExists(missing)).toBeNull()
  })
})
