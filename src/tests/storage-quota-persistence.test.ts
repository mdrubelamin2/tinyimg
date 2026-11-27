import { afterEach, describe, expect, it, vi } from 'vitest'

import { requestPersistence } from '@/storage/quota'

describe('requestPersistence', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('resolves false instead of rejecting when the browser refuses the request', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('navigator', {
      storage: { persist: () => Promise.reject(new Error('SecurityError')) },
    })

    await expect(requestPersistence()).resolves.toBe(false)
  })
})
