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

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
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
    await settle()
    pool.cancelTask('a:r')
    pool.addTask(task('a'))
    await settle()
    expect(comlink.optimizations).toHaveLength(2)

    comlink.optimizations[0]!.resolve(result())
    await settle()
    expect(callbacks.onMessage).not.toHaveBeenCalled()
    expect(pool.activeCount).toBe(1)

    comlink.optimizations[1]!.resolve(result())
    await settle()
    expect(callbacks.onMessage).toHaveBeenCalledTimes(1)
    expect(pool.activeCount).toBe(0)
  })

  it('replaces a task whose key is already running instead of running both', async () => {
    pool.addTask(task('a'))
    await settle()
    pool.addTask(task('a'))
    await settle()

    expect(pool.activeCount).toBe(1)
    const started = workers.filter((worker) => worker.postMessage.mock.calls.length > 0)
    expect(started).toHaveLength(2)
    expect(started.filter((worker) => worker.terminate.mock.calls.length > 0)).toHaveLength(1)

    comlink.optimizations[0]!.resolve(result())
    await settle()
    expect(callbacks.onMessage).not.toHaveBeenCalled()

    comlink.optimizations[1]!.resolve(result())
    await settle()
    expect(callbacks.onMessage).toHaveBeenCalledTimes(1)
  })

  it('does not report a task as failed when its result callback throws', async () => {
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
    await settle()
    comlink.optimizations[0]!.resolve(result())
    await settle()

    expect(callbacks.onMessage).toHaveBeenCalledTimes(1)
    expect(callbacks.onError).not.toHaveBeenCalled()
    expect(rejections).toHaveLength(1)
    expect(pool.activeCount).toBe(0)
  })

  it('fails a running task when its worker raises an error event', async () => {
    pool.addTask(task('a'))
    await settle()
    const worker = workers.find((candidate) => candidate.listeners.has('error'))!

    worker.emit('error')
    await settle()

    expect(callbacks.onError).toHaveBeenCalledTimes(1)
    expect(worker.terminate).toHaveBeenCalled()
    expect(pool.activeCount).toBe(0)
  })

  it('starts queued tasks when the limit is raised', async () => {
    makePool(1)
    pool.addTask(task('a'))
    pool.addTask(task('b'))
    await settle()
    expect(pool.activeCount).toBe(1)

    pool.setConcurrencyLimit(2)
    await settle()

    expect(pool.activeCount).toBe(2)
  })
})
