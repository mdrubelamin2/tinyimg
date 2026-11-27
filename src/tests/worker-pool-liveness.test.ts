import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Task, TaskOptions, WorkerOutbound } from '@/lib/queue/types'

import { WORKER_UNRESPONSIVE_TIMEOUT_MS } from '@/constants/limits'
import { WorkerPool, type WorkerPoolCallbacks } from '@/workers/worker-pool-v2'

const comlink = vi.hoisted(() => ({
  optimizations: [] as { resolve: (value: unknown) => void }[],
  preload: { current: () => Promise.resolve() } as { current: () => Promise<void> },
  releaseProxy: Symbol('releaseProxy'),
}))

vi.mock('comlink', () => ({
  releaseProxy: comlink.releaseProxy,
  wrap: () => ({
    [comlink.releaseProxy]: () => {},
    optimize: () =>
      new Promise((resolve) => {
        comlink.optimizations.push({ resolve })
      }),
    preloadWasm: () => comlink.preload.current(),
  }),
}))

class FakeWorker {
  listeners = new Map<string, (() => void)[]>()
  postMessage = vi.fn()
  terminate = vi.fn()

  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  emit(type: string) {
    const handlers = this.listeners.get(type) ?? []
    for (const listener of handlers) listener()
  }

  removeEventListener(type: string, listener: () => void) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((candidate) => candidate !== listener),
    )
  }
}

const START_MS = 5000
const created: FakeWorker[] = []

class TrackedWorker extends FakeWorker {
  constructor() {
    super()
    created.push(this)
  }
}

vi.stubGlobal('Worker', TrackedWorker)

const OPTIONS: TaskOptions = {
  format: 'webp',
  losslessEncoding: 'none',
  originalSize: 10,
  qualityPercent: 80,
  resizePreset: { kind: 'native' },
  resultId: 'r',
  stripMetadata: true,
  svgDisplayDpr: 1,
  svgExportDensity: 'display',
  svgInternalFormat: 'webp',
  svgRasterizer: 'auto',
}

function task(): Task {
  return { file: new File([], 'a.webp'), format: 'webp', id: 'a', options: OPTIONS, resultId: 'r' }
}

describe('WorkerPool liveness', () => {
  let callbacks: WorkerPoolCallbacks

  beforeEach(() => {
    vi.useFakeTimers()
    created.length = 0
    comlink.optimizations.length = 0
    comlink.preload.current = () => Promise.resolve()
    callbacks = { onActiveCountChange: vi.fn(), onError: vi.fn(), onMessage: vi.fn() }
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('fails a task whose worker goes silent without raising an error event', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const pool = new WorkerPool(1, callbacks)

    pool.addTask(task())
    await vi.advanceTimersByTimeAsync(START_MS)
    await vi.advanceTimersByTimeAsync(WORKER_UNRESPONSIVE_TIMEOUT_MS - START_MS - 1)
    expect(callbacks.onError).not.toHaveBeenCalled()
    expect(pool.activeCount).toBe(1)

    await vi.advanceTimersByTimeAsync(START_MS + 1)
    expect(callbacks.onError).toHaveBeenCalledTimes(1)
    expect(pool.activeCount).toBe(0)
    expect(created[0]!.terminate).toHaveBeenCalled()
  })

  it('does not fail a task that finished before the deadline', async () => {
    const pool = new WorkerPool(1, callbacks)

    pool.addTask(task())
    await vi.advanceTimersByTimeAsync(START_MS)
    comlink.optimizations[0]!.resolve({ id: 'a', resultId: 'r', type: 'RESULT' } as WorkerOutbound)
    await vi.advanceTimersByTimeAsync(WORKER_UNRESPONSIVE_TIMEOUT_MS * 2)

    expect(callbacks.onMessage).toHaveBeenCalledTimes(1)
    expect(callbacks.onError).not.toHaveBeenCalled()
  })

  it('keeps the worker of a finished task when its result callback resubmits the same key', async () => {
    const pool = new WorkerPool(1, callbacks)
    callbacks.onMessage = vi.fn(() => {
      pool.addTask(task())
    })
    ;(pool as unknown as { callbacks: WorkerPoolCallbacks }).callbacks = callbacks

    pool.addTask(task())
    await vi.advanceTimersByTimeAsync(START_MS)
    comlink.optimizations[0]!.resolve({ id: 'a', resultId: 'r', type: 'RESULT' } as WorkerOutbound)
    await vi.advanceTimersByTimeAsync(START_MS)

    expect(created[0]!.terminate).not.toHaveBeenCalled()
    expect(comlink.optimizations).toHaveLength(2)
  })

  it('settles warmup instead of hanging when a worker fails to start', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    comlink.preload.current = () => new Promise<void>(() => {})
    const pool = new WorkerPool(2, callbacks)

    const warmed = pool.warmup()
    await vi.advanceTimersByTimeAsync(START_MS)
    for (const worker of created) worker.emit('error')

    await expect(warmed).resolves.toBeUndefined()
  })
})
