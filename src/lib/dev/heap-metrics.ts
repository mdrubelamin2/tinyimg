/**
 * Dev-only helpers for investigating main-thread spikes around worker RESULT
 * persistence. No-op in production builds (`import.meta.env.PROD`).
 *
 * Chrome: Memory > Heap snapshot (filter Detached / ArrayBuffer). Performance
 * > record with "Memory" checked, then inspect allocation stacks on
 * `persistEncodedOutput` / `createObjectUrlForStoredPayload`.
 */

const isEnabled = import.meta.env.DEV

let concurrentPersistPipelines = 0
let peakResultBatchCount = 0
let peakResultBatchBytes = 0

function log(...args: unknown[]): void {
  if (isEnabled) console.info('[heap-metrics]', ...args)
}

export const heapMetrics = {
  persistDurationMs(ms: number, payloadBytes: number): void {
    if (!isEnabled) return
    if (ms > 32 || payloadBytes > 2 * 1024 * 1024) {
      log('persist', { ms: Math.round(ms * 10) / 10, payloadBytes })
    }
  },

  persistPipelineEnter(): void {
    if (!isEnabled) return
    concurrentPersistPipelines++
    if (concurrentPersistPipelines > 1) {
      console.warn('[heap-metrics] overlapping persist pipelines', concurrentPersistPipelines)
    }
  },

  persistPipelineExit(): void {
    if (!isEnabled) return
    concurrentPersistPipelines = Math.max(0, concurrentPersistPipelines - 1)
  },

  /** Logged when a RAF flush sees N RESULT messages before persistence. */
  resultBatchReceived(count: number, totalEncodedBytes: number): void {
    if (!isEnabled) return
    peakResultBatchCount = Math.max(peakResultBatchCount, count)
    peakResultBatchBytes = Math.max(peakResultBatchBytes, totalEncodedBytes)
    if (count > 1 || totalEncodedBytes > 512 * 1024) {
      log('RESULT batch', {
        count,
        peakResultBatchBytes,
        peakResultBatchCount,
        totalEncodedBytes,
      })
    }
  },
}
