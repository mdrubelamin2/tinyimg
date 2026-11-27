import { afterEach, describe, expect, it, vi } from 'vitest'

const icodec = vi.hoisted(() => ({
  loadDecoder: vi.fn<() => Promise<void>>(),
}))

vi.mock('icodec', () => ({ heic: { loadDecoder: icodec.loadDecoder, loadEncoder: vi.fn() } }))

import { ensureHeicDecoder, ensureQuant } from '@/workers/optimizer-wasm'

describe('codec initialization', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('retries a codec whose first load failed instead of replaying the failure', async () => {
    icodec.loadDecoder.mockRejectedValueOnce(new Error('network blip')).mockResolvedValue()

    await expect(ensureHeicDecoder()).rejects.toThrow('network blip')
    await expect(ensureHeicDecoder()).resolves.toBeUndefined()
    expect(icodec.loadDecoder).toHaveBeenCalledTimes(2)
  })

  it('does not compile an error page as WebAssembly when the fetch fails', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response('missing', { status: 404 })))
    vi.stubGlobal('fetch', fetchMock)

    await expect(ensureQuant()).rejects.toThrow(/404/)
    await expect(ensureQuant()).rejects.toThrow(/404/)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
