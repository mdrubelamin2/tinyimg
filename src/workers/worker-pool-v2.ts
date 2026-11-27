/**
 * Optimizer concurrency via Native Web Worker Pool.
 * Features 0-copy ArrayBuffer transfers, dynamic staggered scaling,
 * and immediate Web Worker termination on cancel.
 */

import * as Comlink from 'comlink'

import type { Task, TaskOptions, WorkerOutbound } from '@/lib/queue/types'

import { computeOptimalWorkerCount } from '@/capabilities/worker-count'
import { CONCURRENCY_MIN, WORKER_UNRESPONSIVE_TIMEOUT_MS } from '@/constants/limits'
import {
  DYNAMIC_SCALE_DELAY_MS,
  MIN_WORKER_STAGGER_MS,
  WORKER_IDLE_TIMEOUT_MS,
} from '@/constants/worker'

import optimizerWorkerUrl from './optimizer.worker.ts?worker&url'

export interface OptimizePayload {
  file: File
  id: string
  options: TaskOptions
}

export interface OptimizerAPI {
  optimize(payload: OptimizePayload): Promise<WorkerOutbound>
  preloadWasm(): Promise<void>
}

export interface WorkerPoolCallbacks {
  onActiveCountChange?: (count: number) => void
  onCancelled?: (taskKey: string) => void
  onError: (workerIndex: number, task: null | Task) => void
  onMessage: (workerIndex: number, data: WorkerOutbound) => void
}

type TaskKey = string

interface WorkerEntry {
  idleTimeoutId?: ReturnType<typeof setTimeout>
  worker: Worker
}

export class WorkerPool {
  private readonly active = new Map<
    TaskKey,
    { controller: AbortController; port?: MessagePort; task: Task }
  >()
  private activeWorkers = new Map<TaskKey, WorkerEntry>()
  private allWorkers = new Set<WorkerEntry>()
  private readonly callbacks: WorkerPoolCallbacks
  private idleWorkers: WorkerEntry[] = []

  private isPumping = false
  private lastWorkerCreatedMs = Date.now()
  private maxConcurrent: number

  private minConcurrent: number
  private pending: Task[] = []
  private pumpTimeoutId?: ReturnType<typeof setTimeout>

  constructor(concurrency: number, callbacks: WorkerPoolCallbacks) {
    this.callbacks = callbacks
    const { max, min } = dynamicPoolBounds(concurrency)
    this.minConcurrent = min
    this.maxConcurrent = max
  }

  private notifyActiveChange() {
    this.callbacks.onActiveCountChange?.(this.activeCount)
  }

  private async primeWasmIdleWorker(): Promise<void> {
    this.lastWorkerCreatedMs = Date.now()
    const worker = new Worker(optimizerWorkerUrl, { type: 'module' })
    const workerEntry: WorkerEntry = { worker }
    this.allWorkers.add(workerEntry)

    const channel = new MessageChannel()
    const port1 = channel.port1
    const port2 = channel.port2

    try {
      worker.postMessage({ port: port2, type: 'TASK_START' }, [port2])
      const proxy = Comlink.wrap<OptimizerAPI>(port1)
      const failedToStart = new Promise<never>((_resolve, reject) => {
        worker.addEventListener(
          'error',
          () => {
            reject(new Error('Optimizer worker failed to start'))
          },
          { once: true },
        )
      })
      await Promise.race([proxy.preloadWasm(), failedToStart])
      proxy[Comlink.releaseProxy]()
    } catch (error) {
      worker.terminate()
      this.allWorkers.delete(workerEntry)
      throw error
    } finally {
      port1.close()
    }

    this.releaseWorker(workerEntry)
  }

  private async pump(): Promise<void> {
    if (this.isPumping) return
    this.isPumping = true

    try {
      while (this.active.size < this.maxConcurrent && this.pending.length > 0) {
        if (this.idleWorkers.length > 0) {
          const workerEntry = this.idleWorkers.pop()!
          clearTimeout(workerEntry.idleTimeoutId)
          const task = this.pending.shift()!
          const key = taskKey(task)
          const controller = new AbortController()
          this.active.set(key, { controller, task })
          this.activeWorkers.set(key, workerEntry)
          this.notifyActiveChange()
          void this.runTask(key, task, workerEntry)
          continue
        }

        const now = Date.now()
        const elapsed = now - this.lastWorkerCreatedMs

        let targetDelay: null | number = null
        if (this.allWorkers.size < this.minConcurrent) {
          targetDelay = MIN_WORKER_STAGGER_MS
        } else if (this.allWorkers.size < this.maxConcurrent) {
          targetDelay = DYNAMIC_SCALE_DELAY_MS
        }

        if (targetDelay !== null && elapsed < targetDelay) {
          const delay = targetDelay - elapsed
          clearTimeout(this.pumpTimeoutId)
          this.isPumping = false
          this.pumpTimeoutId = setTimeout(() => {
            void this.pump()
          }, delay)
          return
        }

        if (this.pending.length === 0) break

        const task = this.pending.shift()!
        const key = taskKey(task)
        const controller = new AbortController()

        this.lastWorkerCreatedMs = Date.now()
        const worker = new Worker(optimizerWorkerUrl, { type: 'module' })
        const workerEntry: WorkerEntry = { worker }
        this.allWorkers.add(workerEntry)

        this.active.set(key, { controller, task })
        this.activeWorkers.set(key, workerEntry)
        this.notifyActiveChange()
        void this.runTask(key, task, workerEntry)
      }
    } finally {
      this.isPumping = false
    }
  }

  private releaseWorker(entry: WorkerEntry) {
    if (!this.allWorkers.has(entry)) {
      return
    }

    entry.idleTimeoutId = setTimeout(() => {
      if (!this.allWorkers.has(entry)) {
        return
      }

      entry.worker.terminate()
      this.allWorkers.delete(entry)
      this.idleWorkers = this.idleWorkers.filter((e) => e !== entry)
    }, WORKER_IDLE_TIMEOUT_MS)
    this.idleWorkers.push(entry)
  }

  private async runTask(key: TaskKey, task: Task, workerEntry: WorkerEntry): Promise<void> {
    const channel = new MessageChannel()
    const port1 = channel.port1
    const port2 = channel.port2

    const activeEntry = this.active.get(key)
    if (activeEntry) {
      activeEntry.port = port1
    }

    const isCurrent = () => this.active.get(key) === activeEntry

    const cleanup = () => {
      port1.close()
      if (!isCurrent()) return
      this.activeWorkers.delete(key)
      this.active.delete(key)
      this.notifyActiveChange()
    }

    const handleError = () => {
      cleanup()
      workerEntry.worker.terminate()
      this.allWorkers.delete(workerEntry)
      this.callbacks.onError(0, task)
      void this.pump()
    }

    const onWorkerError = () => {
      if (!isCurrent()) return
      console.error('Optimizer worker raised an error event')
      handleError()
    }
    workerEntry.worker.addEventListener('error', onWorkerError)
    const watchdogId = setTimeout(() => {
      if (!isCurrent()) return
      console.error('Optimizer worker stopped responding')
      handleError()
    }, WORKER_UNRESPONSIVE_TIMEOUT_MS)

    let result: WorkerOutbound
    try {
      workerEntry.worker.postMessage({ port: port2, type: 'TASK_START' }, [port2])
      const proxy = Comlink.wrap<OptimizerAPI>(port1)

      const payload: OptimizePayload = {
        file: task.file,
        id: task.id,
        options: task.options,
      }

      result = await proxy.optimize(payload)
      proxy[Comlink.releaseProxy]()
      port1.close()
    } catch (error) {
      if (isCurrent()) {
        console.error('Failed to run optimize task via Comlink', error)
        handleError()
      }
      return
    } finally {
      clearTimeout(watchdogId)
      workerEntry.worker.removeEventListener('error', onWorkerError)
    }

    if (!isCurrent()) {
      this.releaseWorker(workerEntry)
      return
    }

    cleanup()
    try {
      this.callbacks.onMessage(0, result)
    } finally {
      this.releaseWorker(workerEntry)
      void this.pump()
    }
  }

  private terminateWorkerForTask(key: TaskKey) {
    const entry = this.activeWorkers.get(key)
    if (entry) {
      entry.worker.terminate()
      this.activeWorkers.delete(key)
      this.allWorkers.delete(entry)
    }
    const active = this.active.get(key)
    if (active?.port) {
      active.port.close()
    }
  }

  get activeCount(): number {
    return this.active.size
  }

  get concurrencyLimit(): number {
    return this.maxConcurrent
  }

  abortInFlightForItem(id: string): void {
    this.removeTasksForItem(id)
    let isChanged = false
    for (const [key, entry] of this.active) {
      if (entry.task.id !== id) {
        continue
      }

      this.terminateWorkerForTask(key)
      entry.controller.abort()
      this.active.delete(key)
      this.callbacks.onCancelled?.(key)
      isChanged = true
    }
    if (isChanged) this.notifyActiveChange()
    void this.pump()
  }

  addTask(task: Task): void {
    const key = taskKey(task)
    if (this.active.has(key) || this.pending.some((queued) => taskKey(queued) === key)) {
      this.cancelTask(key)
    }
    this.pending.push(task)
    void this.pump()
  }

  cancelTask(taskId: string): void {
    this.pending = this.pending.filter((t) => `${t.id}:${t.resultId}` !== taskId)
    let isChanged = false
    for (const [key, entry] of this.active) {
      if (`${entry.task.id}:${entry.task.resultId}` !== taskId) {
        continue
      }

      this.terminateWorkerForTask(key)
      entry.controller.abort()
      this.active.delete(key)
      this.callbacks.onCancelled?.(taskId)
      isChanged = true
    }
    if (isChanged) this.notifyActiveChange()
    void this.pump()
  }

  async destroy(): Promise<void> {
    clearTimeout(this.pumpTimeoutId)
    this.pending.length = 0
    for (const entry of this.active.values()) {
      entry.controller.abort()
      entry.port?.close()
    }
    this.active.clear()

    for (const entry of this.allWorkers) {
      clearTimeout(entry.idleTimeoutId)
      entry.worker.terminate()
    }
    this.allWorkers.clear()
    this.idleWorkers.length = 0
    this.activeWorkers.clear()
  }

  removeTasksForItem(id: string): void {
    this.pending = this.pending.filter((t) => t.id !== id)
  }

  setConcurrencyLimit(limit: number): void {
    const { max, min } = dynamicPoolBounds(limit)
    this.minConcurrent = min
    this.maxConcurrent = max
    this.callbacks.onActiveCountChange?.(this.activeCount)
    void this.pump()
  }

  async warmup(): Promise<void> {
    const primings = Array.from({ length: this.minConcurrent }, () => this.primeWasmIdleWorker())
    const outcomes = await Promise.allSettled(primings)
    for (const outcome of outcomes) {
      if (outcome.status === 'rejected') console.warn('Worker warmup failed', outcome.reason)
    }
  }
}

export function computeConcurrency(): number {
  return computeOptimalWorkerCount()
}

function dynamicPoolBounds(maxWorkers: number): { max: number; min: number } {
  const max = Math.max(1, maxWorkers)
  if (max === 1) return { max: 1, min: 0 }
  let min = Math.max(1, CONCURRENCY_MIN)
  if (min >= max) min = Math.max(0, max - 1)
  return { max, min }
}

function taskKey(task: Task): TaskKey {
  return `${task.id}:${task.resultId}`
}
