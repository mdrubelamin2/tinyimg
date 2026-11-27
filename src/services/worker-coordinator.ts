import { batch, observe } from '@legendapp/state'

import type { GlobalOptions } from '@/constants'
import type { ImageItem, ImageResult, Task, WorkerOutbound } from '@/lib/queue/types'

import { ERR_WORKER, STATUS_ERROR, STATUS_PROCESSING, STATUS_SUCCESS } from '@/constants'
import { buildOutputSlots } from '@/lib/queue/output-slots'
import { resolveOriginalSourceFile } from '@/storage/queue-binary'
import {
  imageStore$,
  inFlightTasks$,
  intake$,
  isLargeFileInFlight$,
  pendingTasks$,
  poolStats$,
} from '@/store/queue-store'
import { useSettingsStore } from '@/store/settings-store'
import { prioritizeThumbnails } from '@/thumbnails/thumbnail-generator'
import { computeConcurrency, WorkerPool } from '@/workers/worker-pool-v2'

import { schedulePersistWorkerResults } from './storage-sync'

let pool: null | WorkerPool = null
const responseBuffer: WorkerOutbound[] = []
const errorBuffer: (null | Task)[] = []
let isFlushScheduled = false
let isScheduling = false
let isRescheduleRequested = false

export function applyWorkerError(task: null | Task): void {
  errorBuffer.push(task)
  if (isFlushScheduled) {
    return
  }

  isFlushScheduled = true
  requestAnimationFrame(() => {
    batchApplyResults()
  })
}

export function applyWorkerResult(response: WorkerOutbound): void {
  if (response.type === 'RESULT') {
    batch(() => {
      // 1. Mark success in the store immediately (UI response)
      const item = imageStore$.items[response.id]?.peek()
      if (item) {
        const rid = response.resultId
        const prev = item.results[rid]
        const nextItem = {
          ...item,
          results: {
            ...item.results,
            [rid]: {
              ...(prev ?? { format: response.format, resultId: rid, variantLabel: '' }),
              formattedSize: response.formattedSize,
              size: response.size,
              status: STATUS_SUCCESS,
            },
          },
        }
        imageStore$.items[response.id]!.set(nextItem)
      }

      // 2. Schedule the heavy binary persistence
      schedulePersistWorkerResults([response])
    })
    return
  }

  responseBuffer.push(response)
  if (isFlushScheduled) {
    return
  }

  isFlushScheduled = true
  requestAnimationFrame(() => {
    batchApplyResults()
  })
}

export function batchApplyResults(): void {
  const responses = [...responseBuffer]
  const errors = [...errorBuffer]
  responseBuffer.length = 0
  errorBuffer.length = 0
  isFlushScheduled = false

  if (responses.length === 0 && errors.length === 0) return

  batch(() => {
    for (const response of responses) {
      if (response.type !== 'ERROR') {
        continue
      }

      const item = imageStore$.items[response.id]?.peek()
      if (!item) continue

      const rid = response.resultId
      const prev = item.results[rid]
      const nextItem = { ...item }
      const merged: ImageResult = {
        ...(prev ?? {
          format: response.format,
          resultId: rid,
          status: STATUS_PROCESSING,
          variantLabel: '',
        }),
        error: response.error,
        format: response.format,
        resultId: rid,
        status: STATUS_ERROR,
      }
      nextItem.results = {
        ...item.results,
        [rid]: merged,
      }

      if (isTerminal(nextItem)) {
        nextItem.status = STATUS_ERROR
        nextItem.progress = 100
      }

      imageStore$.items[response.id]!.set(nextItem)
      inFlightTasks$[`${response.id}:${rid}`]?.delete()
    }

    for (const task of errors) {
      if (!task) continue
      const item = imageStore$.items[task.id]?.peek()
      if (!item) continue

      const rid = task.resultId
      const prev = item.results[rid]
      const nextItem = { ...item }
      const merged: ImageResult = {
        ...(prev ?? {
          format: task.format,
          resultId: rid,
          status: STATUS_PROCESSING,
          variantLabel: '',
        }),
        error: ERR_WORKER,
        format: task.format,
        resultId: rid,
        status: STATUS_ERROR,
      }
      nextItem.results = {
        ...item.results,
        [rid]: merged,
      }

      if (isTerminal(nextItem)) {
        nextItem.status = STATUS_ERROR
        nextItem.progress = 100
      }

      imageStore$.items[task.id]!.set(nextItem)
      inFlightTasks$[`${task.id}:${rid}`]?.delete()
    }
  })
}

export function deliverWorkerResult(response: WorkerOutbound): void {
  try {
    applyWorkerResult(response)
  } catch (error) {
    console.error('Failed to apply worker result', error)
    if (response.type !== 'RESULT') throw error
    applyWorkerResult({
      error: ERR_WORKER,
      format: response.format,
      id: response.id,
      resultId: response.resultId,
      type: 'ERROR',
    })
  }
}

export async function destroyPool() {
  if (!pool) {
    return
  }

  await pool.destroy()
  pool = null
}

export function getPool(): WorkerPool {
  if (pool) return pool
  pool = new WorkerPool(computeConcurrency(), {
    onActiveCountChange: (count) => {
      batch(() => {
        poolStats$.activeCount.set(count)
        if (pool) {
          poolStats$.limit.set(pool.concurrencyLimit)
        }
      })
    },
    onError: (_workerIndex, task) => {
      applyWorkerError(task)
    },
    onMessage: (_workerIndex, data) => {
      deliverWorkerResult(data as WorkerOutbound)
    },
  })
  return pool
}

export async function processNextAsync(options: GlobalOptions): Promise<void> {
  if (isScheduling) {
    isRescheduleRequested = true
    return
  }
  isScheduling = true

  try {
    const currentPool = getPool()
    const inFlightCount = Object.keys(inFlightTasks$.peek()).length
    const limit = poolStats$.limit.peek()
    const remainingCapacity = limit - inFlightCount

    if (remainingCapacity <= 0) return

    const rawPending = pendingTasks$.peek()
    if (rawPending.length === 0) return

    const visibleSet = new Set(imageStore$.visibleItemIds.get())
    const prioritized: typeof rawPending = []
    const deferred: typeof rawPending = []

    for (const p of rawPending) {
      if (visibleSet.has(p.itemId)) {
        prioritized.push(p)
      } else {
        deferred.push(p)
      }
    }
    const pending = [...prioritized, ...deferred]

    const isLargeBusy = isLargeFileInFlight$.peek()
    if (isLargeBusy) return

    const items = imageStore$.items.peek()
    let capacity = remainingCapacity

    const tasksByItem = new Map<string, { isLarge: boolean; resultIds: string[] }>()
    for (const p of pending) {
      if (!tasksByItem.has(p.itemId)) {
        tasksByItem.set(p.itemId, { isLarge: p.isLarge, resultIds: [] })
      }
      tasksByItem.get(p.itemId)!.resultIds.push(p.resultId)
    }

    for (const [itemId, info] of tasksByItem) {
      if (capacity <= 0) break

      const item = items[itemId]
      if (!item) continue

      if (info.isLarge) {
        if (inFlightCount > 0 || capacity < remainingCapacity) {
          break
        }
        const sourceFile = await resolveOriginalSourceFile(itemId, item)
        if (!sourceFile) continue

        const toDispatch = info.resultIds.slice(0, Math.min(2, capacity))
        const count = dispatchRowToPool(itemId, item, sourceFile, currentPool, options, toDispatch)
        capacity -= count
        break
      }

      const sourceFile = await resolveOriginalSourceFile(itemId, item)
      if (!sourceFile) continue

      const toDispatch = info.resultIds.slice(0, capacity)
      const count = dispatchRowToPool(itemId, item, sourceFile, currentPool, options, toDispatch)

      capacity -= count
    }
  } finally {
    isScheduling = false
    if (isRescheduleRequested) {
      isRescheduleRequested = false
      void processNextAsync(options)
    }
  }
}

function dispatchRowToPool(
  id: string,
  candidateItem: ImageItem,
  sourceFile: File,
  currentPool: WorkerPool,
  options: GlobalOptions,
  resultIds: string[],
): number {
  const processingItem: ImageItem = {
    ...candidateItem,
    status: STATUS_PROCESSING,
  }
  let dispatchedCount = 0

  const slots = buildOutputSlots(processingItem, options)

  batch(() => {
    for (const rid of resultIds) {
      const res = processingItem.results[rid]
      if (!res || res.status === STATUS_SUCCESS || res.status === STATUS_PROCESSING) continue

      const slot = slots.find((s) => s.resultId === rid)
      if (!slot) continue

      const task: Task = {
        file: sourceFile,
        format: slot.format,
        id: processingItem.id,
        options: {
          format: slot.format,
          losslessEncoding: options.losslessEncoding,
          originalExtension: processingItem.originalFormat,
          originalSize: processingItem.originalSize,
          qualityPercent: processingItem.qualityPercentOverride ?? options.qualityPercent,
          resizePreset: slot.resizePreset,
          resultId: rid,
          stripMetadata: options.stripMetadata,
          svgDisplayDpr: 2,
          svgExportDensity: 'display' as const,
          svgInternalFormat: options.svgInternalFormat,
          svgRasterizer: 'resvg' as const,
        },
        resultId: rid,
      }

      currentPool.addTask(task)
      processingItem.results = {
        ...processingItem.results,
        [rid]: { ...res, status: STATUS_PROCESSING },
      }
      inFlightTasks$[`${id}:${rid}`]!.set(true)
      dispatchedCount++
    }

    imageStore$.items[id]!.set(processingItem)
  })

  return dispatchedCount
}

function isTerminal(item: ImageItem): boolean {
  return Object.values(item.results).every(
    (r) => !(r.status === 'processing' || r.status === 'pending'),
  )
}

// Reactive queue scheduler
observe(() => {
  const pending = pendingTasks$.get()
  const inFlightCount = Object.keys(inFlightTasks$.get()).length
  const limit = poolStats$.limit.get()
  const isLargeBusy = isLargeFileInFlight$.get()
  const isIntakeActive = intake$.active.get()

  if (!isLargeBusy && !isIntakeActive && pending && pending.length > 0 && inFlightCount < limit) {
    void processNextAsync(useSettingsStore.getState().options)
  }
})

// Reactive thumbnail prioritizer
observe(() => {
  const visibleIds = imageStore$.visibleItemIds.get()
  prioritizeThumbnails(visibleIds)
})
