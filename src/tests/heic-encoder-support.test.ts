import { afterEach, describe, expect, it, vi } from 'vitest'

import { ensureHeicEncoder } from '@/workers/optimizer-wasm'

describe('HEIC encoder support', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('rejects with a clear error when the page is not cross-origin isolated', async () => {
    vi.stubGlobal('crossOriginIsolated', false)

    await expect(ensureHeicEncoder()).rejects.toThrow(/cross-origin isolated/)
  })
})
