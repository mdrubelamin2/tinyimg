import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ImageItem } from '@/lib/queue/types'

import { DEFAULT_GLOBAL_OPTIONS, STATUS_PENDING } from '@/constants'
import { getFormatsToProcess } from '@/lib/queue/formats-to-process'

function heicItem(): ImageItem {
  return {
    fileName: 'x.heic',
    id: 'i1',
    mimeType: 'image/heic',
    originalFormat: 'heic',
    originalSize: 100,
    originalSourceKind: 'direct',
    progress: 0,
    results: {},
    status: STATUS_PENDING,
  }
}

describe('HEIC output without cross-origin isolation', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps HEIC for a HEIC original when the page is isolated', () => {
    vi.stubGlobal('crossOriginIsolated', true)

    expect(getFormatsToProcess(heicItem(), DEFAULT_GLOBAL_OPTIONS)).toEqual(['heic'])
  })

  it('writes WebP for a HEIC original when the page is not isolated', () => {
    vi.stubGlobal('crossOriginIsolated', false)

    expect(getFormatsToProcess(heicItem(), DEFAULT_GLOBAL_OPTIONS)).toEqual(['webp'])
  })

  it('drops HEIC and HEIF from a custom format list without duplicating WebP', () => {
    vi.stubGlobal('crossOriginIsolated', false)
    const options = {
      ...DEFAULT_GLOBAL_OPTIONS,
      formats: ['webp', 'heic', 'heif', 'avif'],
      useOriginalFormats: false,
    }

    expect(getFormatsToProcess(heicItem(), options)).toEqual(['webp', 'avif'])
  })
})
