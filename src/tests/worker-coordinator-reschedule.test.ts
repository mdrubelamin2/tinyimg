import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/capabilities/worker-count', () => ({
  computeOptimalWorkerCount: () => 8,
}))

const source = vi.hoisted(() => ({
  release: [] as (() => void)[],
}))

vi.mock('@/storage/queue-binary', () => ({
  deleteItemPayloads: vi.fn().mockResolvedValue(undefined),
  deleteOutputPayloadKey: vi.fn().mockResolvedValue(undefined),
  outKey: vi.fn().mockReturnValue('out:mock'),
  outKeyPrefix: vi.fn().mockReturnValue('out:'),
  persistBufferedOriginalSource: vi.fn().mockResolvedValue(undefined),
  persistEncodedOutput: vi.fn().mockResolvedValue({ payloadKey: 'out:mock:key' }),
  resolveOriginalSourceFile: vi.fn(
    () =>
      new Promise<File>((resolve) => {
        source.release.push(() => {
          resolve(new File(['x'], 'x.png', { type: 'image/png' }))
        })
      }),
  ),
  srcKey: vi.fn().mockReturnValue('src:mock'),
}))

import type { ImageItem } from '@/lib/queue/types'

import { DEFAULT_GLOBAL_OPTIONS, STATUS_PENDING } from '@/constants'
import { buildOutputSlots } from '@/lib/queue/output-slots'
import { destroyPool, getPool, processNextAsync } from '@/services/worker-coordinator'
import { imageStore$ } from '@/store/queue-store'

function pendingItem(id: string): ImageItem {
  const item: ImageItem = {
    fileName: `${id}.png`,
    id,
    mimeType: 'image/png',
    originalFormat: 'png',
    originalSize: 1,
    originalSourceKind: 'direct',
    progress: 0,
    results: {},
    status: STATUS_PENDING,
  }
  for (const slot of buildOutputSlots(item, DEFAULT_GLOBAL_OPTIONS)) {
    item.results[slot.resultId] = {
      format: slot.format,
      resultId: slot.resultId,
      status: STATUS_PENDING,
      variantLabel: slot.variantLabel,
    }
  }
  return item
}

async function releaseNextSource() {
  await vi.waitFor(() => {
    expect(source.release.length).toBeGreaterThan(0)
  })
  source.release.shift()!()
}

describe('processNextAsync', () => {
  afterEach(async () => {
    vi.restoreAllMocks()
    source.release.length = 0
    imageStore$.items.set({})
    imageStore$.itemOrder.set([])
    await destroyPool()
  })

  it('dispatches work that arrived while a scheduling pass was waiting on a source file', async () => {
    const added: string[] = []
    vi.spyOn(getPool(), 'addTask').mockImplementation((task) => {
      added.push(task.id)
    })
    imageStore$.items.set({ a: pendingItem('a') })
    imageStore$.itemOrder.set(['a'])

    const firstPass = processNextAsync(DEFAULT_GLOBAL_OPTIONS)
    await vi.waitFor(() => {
      expect(source.release.length).toBe(1)
    })

    imageStore$.items.set({ a: imageStore$.items.peek()['a']!, b: pendingItem('b') })
    imageStore$.itemOrder.set(['a', 'b'])
    await processNextAsync(DEFAULT_GLOBAL_OPTIONS)

    await releaseNextSource()
    await firstPass
    await releaseNextSource()
    await vi.waitFor(() => {
      expect(new Set(added)).toEqual(new Set(['a', 'b']))
    })
  })
})
