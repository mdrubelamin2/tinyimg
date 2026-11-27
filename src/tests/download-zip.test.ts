import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/storage/hybrid-storage', () => ({
  getSessionBinaryStorage: () => Promise.resolve({ has: () => Promise.resolve(true) }),
}))

import { buildAndDownloadZip } from '@/lib/download'

function installBrowser(controller: null | object) {
  const postMessage = vi.fn((message: { batchId: string }, ports: MessagePort[]) => {
    ports[0]!.postMessage({ batchId: message.batchId, type: 'MANIFEST_READY' })
  })
  const frames: { remove: () => void; src: string; style: object }[] = []
  vi.stubGlobal('navigator', {
    serviceWorker: { controller, ready: Promise.resolve({ active: { postMessage } }) },
  })
  vi.stubGlobal('document', {
    body: {
      append: (frame: (typeof frames)[number]) => {
        frames.push(frame)
      },
    },
    createElement: () => ({ remove: vi.fn(), src: '', style: {} }),
  })
  return { frames, postMessage }
}

describe('buildAndDownloadZip', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('starts the download on a page that no service worker controls yet', async () => {
    const { frames, postMessage } = installBrowser(null)

    await buildAndDownloadZip([])

    expect(postMessage).toHaveBeenCalledTimes(1)
    expect(frames).toHaveLength(1)
    expect(frames[0]!.src).toMatch(/^\/_\/download-zip\/.+\/tinyimg-batch-\d+\.zip$/)
  })

  it('ignores a second click while the first ZIP is still being prepared', async () => {
    const { frames, postMessage } = installBrowser({})

    await Promise.all([buildAndDownloadZip([]), buildAndDownloadZip([])])

    expect(postMessage).toHaveBeenCalledTimes(1)
    expect(frames).toHaveLength(1)
  })

  it('reports a browser without service workers instead of silently doing nothing', async () => {
    vi.stubGlobal('navigator', {})

    await expect(buildAndDownloadZip([])).rejects.toThrow(/service worker/i)
  })
})
