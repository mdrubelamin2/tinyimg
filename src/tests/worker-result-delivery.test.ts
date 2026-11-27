import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ImageItem, WorkerOutboundResult } from '@/lib/queue/types'

import { STATUS_ERROR, STATUS_PROCESSING } from '@/constants'
import { batchApplyResults, deliverWorkerResult } from '@/services/worker-coordinator'
import { imageStore$ } from '@/store/queue-store'

function processingItem(): ImageItem {
  return {
    fileName: 'a.png',
    id: 'a',
    mimeType: 'image/png',
    originalFormat: 'png',
    originalSize: 100,
    originalSourceKind: 'direct',
    progress: 0,
    results: {
      r: { format: 'webp', resultId: 'r', status: STATUS_PROCESSING, variantLabel: '' },
    },
    status: STATUS_PROCESSING,
  }
}

function resultThatCannotBeApplied(): WorkerOutboundResult {
  const response = { format: 'webp', id: 'a', resultId: 'r', type: 'RESULT' }
  return Object.defineProperty(response, 'formattedSize', {
    get() {
      throw new Error('store rejected the result')
    },
  }) as unknown as WorkerOutboundResult
}

describe('deliverWorkerResult', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    imageStore$.items.set({})
  })

  it('marks the result as failed when applying it throws, so the row does not stay processing', () => {
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => callback())
    vi.spyOn(console, 'error').mockImplementation(() => {})
    imageStore$.items.set({ a: processingItem() })

    deliverWorkerResult(resultThatCannotBeApplied())
    batchApplyResults()

    expect(imageStore$.items.peek()['a']?.results['r']?.status).toBe(STATUS_ERROR)
  })
})
