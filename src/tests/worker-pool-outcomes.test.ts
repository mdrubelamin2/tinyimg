import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Task, TaskOptions, WorkerOutbound } from '@/lib/queue/types'

import { WorkerPool, type WorkerPoolCallbacks } from '@/workers/worker-pool-v2'

const comlink = vi.hoisted(() => ({
  optimizations: [] as {
    id: string
    reject: (reason: unknown) => void
    resolve: (value: unknown) => void
  }[],
  releaseProxy: Symbol('releaseProxy'),
}))

vi.mock('comlink', () => ({
  releaseProxy: comlink.releaseProxy,
  wrap: () => ({
    [comlink.releaseProxy]: () => {},
    optimize: (payload: { id: string }) =>
      new Promise((resolve, reject) => {
        comlink.optimizations.push({ id: payload.id, reject, resolve })
      }),
    preloadWasm: async () => {},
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

vi.stubGlobal('Worker', FakeWorker)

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

interface PoolInternals {
  allWorkers: Set<{ worker: FakeWorker }>
  idleWorkers: { worker: FakeWorker }[]
  runTask: (...args: unknown[]) => Promise<void>
}

function result(): WorkerOutbound {
  return { id: 'a', resultId: 'r', type: 'RESULT' } as unknown as WorkerOutbound
}

function started(count: number) {
  return vi.waitFor(() => expect(comlink.optimizations).toHaveLength(count))
}

function task(id: string): Task {
  return { file: new File([], `${id}.webp`), format: 'webp', id, options: OPTIONS, resultId: 'r' }
}

describe('WorkerPool task outcomes', () => {
  let callbacks: WorkerPoolCallbacks
  let workers: FakeWorker[]
  let internals: PoolInternals
  let pool: WorkerPool

  function makePool(limit: number, onMessage: WorkerPoolCallbacks['onMessage'] = vi.fn()) {
    callbacks = { onActiveCountChange: vi.fn(), onError: vi.fn(), onMessage }
    pool = new WorkerPool(limit, callbacks)
    internals = pool as unknown as PoolInternals
    workers = []
    for (let index = 0; index < 4; index++) {
      const worker = new FakeWorker()
      workers.push(worker)
      const entry = { worker }
      internals.allWorkers.add(entry)
      internals.idleWorkers.push(entry)
    }
  }

  beforeEach(() => {
    comlink.optimizations.length = 0
    makePool(2)
  })

  it('ignores the late result of a cancelled run when the same key is submitted again', async () => {
    pool.addTask(task('a'))
    await started(1)
    pool.cancelTask('a:r')
    pool.addTask(task('a'))
    await started(2)

    // The cancelled run settles first; delivering it would make the final count 2.
    comlink.optimizations[0]!.resolve(result())
    comlink.optimizations[1]!.resolve(result())
    await vi.waitFor(() => expect(pool.activeCount).toBe(0))

    expect(callbacks.onMessage).toHaveBeenCalledTimes(1)
  })

  it('replaces a task whose key is already running instead of running both', async () => {
    pool.addTask(task('a'))
    await started(1)
    pool.addTask(task('a'))
    await started(2)

    expect(pool.activeCount).toBe(1)
    const used = workers.filter((worker) => worker.postMessage.mock.calls.length > 0)
    expect(used).toHaveLength(2)
    expect(used.filter((worker) => worker.terminate.mock.calls.length > 0)).toHaveLength(1)

    comlink.optimizations[0]!.resolve(result())
    comlink.optimizations[1]!.resolve(result())
    await vi.waitFor(() => expect(pool.activeCount).toBe(0))

    expect(callbacks.onMessage).toHaveBeenCalledTimes(1)
  })

  // The pool lets a throwing onMessage reject runTask (it is not a task failure, so onError
  // stays silent). Catching it is the consumer's job: see deliverWorkerResult in worker-coordinator.
  it('rejects runTask without calling onError when the result callback throws', async () => {
    makePool(
      2,
      vi.fn(() => {
        throw new Error('observer failed')
      }),
    )
    const rejections: unknown[] = []
    const original = internals.runTask.bind(pool)
    internals.runTask = async (...args) => {
      try {
        await original(...args)
      } catch (error) {
        rejections.push(error)
      }
    }

    pool.addTask(task('a'))
    await started(1)
    comlink.optimizations[0]!.resolve(result())
    await vi.waitFor(() => expect(rejections).toHaveLength(1))

    expect(callbacks.onMessage).toHaveBeenCalledTimes(1)
    expect(callbacks.onError).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(pool.activeCount).toBe(0))
  })

  it('fails a running task when its worker raises an error event', async () => {
    pool.addTask(task('a'))
    await vi.waitFor(() => expect(workers.some((w) => w.listeners.has('error'))).toBe(true))
    const worker = workers.find((candidate) => candidate.listeners.has('error'))!

    worker.emit('error')
    await vi.waitFor(() => expect(callbacks.onError).toHaveBeenCalledTimes(1))

    expect(worker.terminate).toHaveBeenCalled()
    await vi.waitFor(() => expect(pool.activeCount).toBe(0))
  })

  it('starts queued tasks when the limit is raised', async () => {
    makePool(1)
    pool.addTask(task('a'))
    pool.addTask(task('b'))
    await started(1)
    expect(pool.activeCount).toBe(1)

    pool.setConcurrencyLimit(2)
    await started(2)

    expect(pool.activeCount).toBe(2)
  })
})
