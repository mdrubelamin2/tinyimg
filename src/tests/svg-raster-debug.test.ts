import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

import { processSvg } from '@/workers/svg-pipeline'

function findRepoRoot(startDir: string): string {
  let dir = startDir
  for (;;) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) {
      throw new Error('Could not find package.json above test file')
    }
    dir = parent
  }
}

const PROJECT_ROOT = findRepoRoot(path.dirname(fileURLToPath(import.meta.url)))

globalThis.fetch = vi.fn().mockImplementation((url) => {
  const cleanUrl = url.toString().replace(/^file:\/\//, '')
  if (cleanUrl.startsWith('http')) {
    return Promise.reject(new Error('no network'))
  }

  let p = cleanUrl
  if (!path.isAbsolute(cleanUrl)) {
    p = cleanUrl.startsWith('/')
      ? path.join(PROJECT_ROOT, cleanUrl)
      : path.resolve(PROJECT_ROOT, cleanUrl)
  } else if (!fs.existsSync(p) && p.includes('node_modules')) {
    const parts = p.split('node_modules')
    const suffix = parts[1]
    if (suffix) {
      p = path.join(PROJECT_ROOT, 'node_modules', suffix)
    }
  }

  if (fs.existsSync(p)) {
    const buffer = fs.readFileSync(p)
    const response = {
      arrayBuffer: () => Promise.resolve(buffer.buffer),
      blob: () =>
        Promise.resolve({
          arrayBuffer: () => Promise.resolve(buffer.buffer),
          text: () => Promise.resolve(buffer.toString()),
        }),
      json: () => Promise.resolve(JSON.parse(buffer.toString())),
      ok: true,
      status: 200,
      text: () => Promise.resolve(buffer.toString()),
    }
    return Promise.resolve(response)
  }
  return Promise.reject(new Error('File not found: ' + p))
})

Object.assign(WebAssembly, {
  instantiateStreaming: async (
    pending: Promise<{ arrayBuffer: () => Promise<ArrayBuffer> }>,
    importObject?: WebAssembly.Imports,
  ) => {
    const response = await pending
    return WebAssembly.instantiate(await response.arrayBuffer(), importObject)
  },
})

globalThis.FileReader = class extends EventTarget {
  result: null | string = null
  readAsDataURL(blob: Blob) {
    void blob.arrayBuffer().then((buffer) => {
      this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`
      this.dispatchEvent(new Event('load'))
    })
  }
} as unknown as typeof FileReader

globalThis.ImageData = class {
  data: Uint8ClampedArray
  height: number
  width: number
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data
    this.width = width
    this.height = height
  }
} as unknown as typeof ImageData

if (!globalThis.Blob) {
  const { Blob } = await import('node:buffer')
  // @ts-expect-error - Blob is not on global in this version of node
  globalThis.Blob = Blob
}

globalThis.createImageBitmap = vi.fn().mockImplementation(() => {
  return Promise.resolve({
    close: () => {},
    height: 98,
    width: 98,
  })
})
globalThis.OffscreenCanvas = class {
  getContext() {
    return {
      clearRect: () => {},
      drawImage: () => {},
      getImageData: () => ({
        data: new Uint8ClampedArray(98 * 98 * 4),
        height: 98,
        width: 98,
      }),
    }
  }
} as unknown as typeof OffscreenCanvas

describe('SVG Raster Debug', { timeout: 30_000 }, () => {
  it('rasterizes svg-raster.svg into a non-empty blob', async () => {
    const content = fs.readFileSync(path.join(PROJECT_ROOT, 'test-images/svg-raster.svg'), 'utf8')
    const result = await processSvg(new TextEncoder().encode(content).buffer, {
      svgDisplayDpr: 1,
      svgInternalFormat: 'webp',
    })

    expect(result.blob.size).toBeGreaterThan(0)
  })
})
