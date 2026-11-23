import { batch, observable, observe } from '@legendapp/state'
import { toast } from 'sonner'

import type { ImageItem } from '@/lib/queue/types'

import { STATUS_ERROR, STATUS_PENDING, STATUS_PROCESSING, STATUS_SUCCESS } from '@/constants'
import { syncIntakeProgressToast } from '@/notifications/toast-emitter'
import { imageStore$, intake$ } from '@/store/image-store'

/** Heuristic typical savings % by MIME for pre-result estimate (instant feedback). */
const SAVINGS_TYPICAL_BY_MIME: Record<string, number> = {
  'image/avif': 15,
  'image/bmp': 50,
  'image/gif': 40,
  'image/jpeg': 35,
  'image/png': 55,
  'image/svg+xml': 35,
  'image/tiff': 30,
  'image/webp': 25,
}

export interface QueueStats {
  allDone: boolean
  /** Every row finished with success (e.g. confetti, no errors). */
  allSuccessful: boolean
  doneCount: number
  /** Typical savings % × bytes for pending/processing rows (UI hint only). */
  estimatedOptimizedBytes: number
  estimatedSavingsLabel: string
  hasFinishedItems: boolean
  itemCount: number
  processingCount: number
  savingsPercent: string
  successfulCount: number
  successfulOutputCount: number
  totalOutputCount: number
}

function areStatsEqual(a: QueueStats, b: QueueStats): boolean {
  return (
    a.savingsPercent === b.savingsPercent &&
    a.allDone === b.allDone &&
    a.successfulCount === b.successfulCount &&
    a.hasFinishedItems === b.hasFinishedItems &&
    a.processingCount === b.processingCount &&
    a.doneCount === b.doneCount &&
    a.itemCount === b.itemCount &&
    a.estimatedOptimizedBytes === b.estimatedOptimizedBytes &&
    a.estimatedSavingsLabel === b.estimatedSavingsLabel &&
    a.allSuccessful === b.allSuccessful &&
    a.totalOutputCount === b.totalOutputCount &&
    a.successfulOutputCount === b.successfulOutputCount
  )
}

function computeQueueStats(): QueueStats {
  const order = imageStore$.itemOrder.peek()
  const itemCount = order.length
  let totalOriginal = 0
  let totalOptimized = 0
  let estimatedOptimizedBytes = 0

  let successfulCount = 0
  let hasFinishedItems = false
  let processingCount = 0

  let totalOutputCount = 0
  let successfulOutputCount = 0

  for (const id of order) {
    const item = imageStore$.items[id]?.peek() as ImageItem | undefined
    if (!item) continue

    totalOriginal += item.originalSize

    if (item.status === STATUS_SUCCESS) successfulCount++
    if (item.status === STATUS_SUCCESS || item.status === STATUS_ERROR) {
      hasFinishedItems = true
    }
    if (item.status === STATUS_PROCESSING) processingCount++

    if (item.status === STATUS_PENDING || item.status === STATUS_PROCESSING) {
      const mime = mimeForItem(item)
      const pct = SAVINGS_TYPICAL_BY_MIME[mime] ?? 28
      estimatedOptimizedBytes += item.originalSize * (1 - pct / 100)
    }

    for (const res of Object.values(item.results)) {
      totalOutputCount += 1
      if (!(res.status === STATUS_SUCCESS && res.size && res.size > 0)) {
        continue
      }

      totalOptimized += res.size
      successfulOutputCount += 1
    }
  }

  const savingsPercent =
    totalOptimized !== 0 && totalOriginal > 0
      ? (((totalOriginal - totalOptimized) / totalOriginal) * 100).toFixed(1)
      : '0'

  const isAllDone =
    itemCount > 0 &&
    order.every((id) => {
      const item = imageStore$.items[id]?.peek() as ImageItem | undefined
      return item?.status === STATUS_SUCCESS || item?.status === STATUS_ERROR
    })

  const isAllSuccessful =
    itemCount > 0 &&
    order.every((id) => {
      const item = imageStore$.items[id]?.peek() as ImageItem | undefined
      return item?.status === STATUS_SUCCESS
    })

  const estLabel =
    itemCount > 0 && totalOriginal > 0
      ? `~${((1 - estimatedOptimizedBytes / totalOriginal) * 100).toFixed(0)}% est. while processing`
      : ''

  return {
    allDone: isAllDone,
    allSuccessful: isAllSuccessful,
    doneCount: successfulCount,
    estimatedOptimizedBytes,
    estimatedSavingsLabel: estLabel,
    hasFinishedItems,
    itemCount,
    processingCount,
    savingsPercent,
    successfulCount,
    successfulOutputCount,
    totalOutputCount,
  }
}

function mimeForItem(item: ImageItem): string {
  if (item.mimeType) return item.mimeType
  const ext = item.originalFormat.toLowerCase()
  return ext === 'jpg' ? 'image/jpeg' : `image/${ext}`
}

/**
 * Aggregated queue metrics for the UI. Updates are debounced to at most once per animation frame
 * when the store churns (e.g. many worker completions per frame), capping main-thread work.
 */
export const queueStats$ = observable<QueueStats>(computeQueueStats())

let rafId = 0
let isConfettiFiredForAllSuccessful = false

function maybeFireAllSuccessfulConfetti(prev: QueueStats, next: QueueStats): void {
  if (!next.allSuccessful) {
    isConfettiFiredForAllSuccessful = false
    return
  }
  if (isConfettiFiredForAllSuccessful || prev.allSuccessful) return
  isConfettiFiredForAllSuccessful = true
}

function scheduleStatsFlush(): void {
  if (rafId !== 0) return
  rafId = requestAnimationFrame(() => {
    rafId = 0
    const next = computeQueueStats()
    const prev = queueStats$.peek()
    if (areStatsEqual(prev, next)) return
    maybeFireAllSuccessfulConfetti(prev, next)
    batch(() => {
      queueStats$.set(next)
    })
  })
}

function showStatToast(stats: QueueStats): void {
  if (stats.processingCount > 0) {
    toast.loading(
      `Optimized ${stats.successfulOutputCount} of ${stats.totalOutputCount} image${stats.processingCount > 1 ? 's' : ''}... Saved ${stats.savingsPercent}% so far!`,
      { id: 'progress-toast' },
    )
  }
  if (stats.allDone && !stats.allSuccessful) {
    const failed = stats.totalOutputCount - stats.successfulOutputCount
    toast.warning(
      `Optimized ${stats.successfulOutputCount} image${stats.successfulCount > 1 ? 's' : ''}! Total savings: ${stats.savingsPercent}%. ${failed} image${failed > 1 ? 's' : ''} failed to optimize.`,
      { id: 'progress-toast' },
    )
  }
  if (stats.allSuccessful) {
    toast.success(
      `Optimized ${stats.successfulOutputCount} image${stats.successfulCount > 1 ? 's' : ''}! Total savings: ${stats.savingsPercent}%`,
      { id: 'progress-toast' },
    )
  }
}

observe(() => {
  const order = imageStore$.itemOrder.get()
  for (const id of order) {
    const node = imageStore$.items[id]
    if (!node) {
      continue
    }

    node.status.get()
    node.results.get()
  }
  scheduleStatsFlush()
})

observe(() => {
  const stats = queueStats$.get()
  showStatToast(stats)
})

observe(() => {
  syncIntakeProgressToast(
    intake$.active.get(),
    intake$.label.get(),
    intake$.processed.get(),
    intake$.total.get(),
  )
})
