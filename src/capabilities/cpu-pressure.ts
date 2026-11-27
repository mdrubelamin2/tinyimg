import { useImageStore } from '@/store/image-store'
import { computeConcurrency } from '@/workers/worker-pool-v2'

function noop(): void {}

const PRESSURE_SAMPLE_MS = 10_000
const IS_OBSERVE_PRESSURE = false

interface PressureObserverInstance {
  disconnect: () => void
  observe: (source: string) => void
}
interface PressureRecord {
  state?: string
}

/**
 * Surfaces CPU pressure (Chrome 125+) to dynamically reduce the worker pool concurrency.
 */
export function subscribeCpuPressureToast(): () => void {
  type PressureObserverCtor = new (
    callback: (records: PressureRecord[]) => void,
    opts?: { sampleInterval?: number },
  ) => PressureObserverInstance
  const PO = (globalThis as unknown as { PressureObserver?: PressureObserverCtor }).PressureObserver
  if (!PO || !IS_OBSERVE_PRESSURE) {
    return noop
  }
  let last: null | string = null
  const observer = new PO(
    (records) => {
      const state = records[0]?.state
      if (!state || state === last) return
      last = state
      const imageStore = useImageStore.getState()
      const pool = imageStore._getPool()
      pool.setConcurrencyLimit(
        (state === 'serious' || state === 'critical') && pool.activeCount > 0
          ? Math.max(1, Math.floor(pool.concurrencyLimit / 2))
          : Math.min(computeConcurrency(), pool.concurrencyLimit * 2),
      )
    },
    { sampleInterval: PRESSURE_SAMPLE_MS },
  )
  try {
    observer.observe('cpu')
  } catch {
    return noop
  }
  return () => {
    try {
      observer.disconnect()
    } catch {
      /* noop */
    }
  }
}
