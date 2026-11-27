import * as Comlink from 'comlink'
import { describe, expect, it, vi } from 'vitest'

import type { WorkerOutbound } from '@/lib/queue/types'
import type { OptimizePayload, OptimizerAPI } from '@/workers/worker-pool-v2'

const workerScope = vi.hoisted(() => {
  const handlers: ((event: unknown) => void)[] = []
  vi.stubGlobal('addEventListener', (_type: string, handler: (event: unknown) => void) => {
    handlers.push(handler)
  })
  return { handlers }
})

const codecs = vi.hoisted(() => ({
  neverSettles: () => new Promise<void>(() => {}),
}))

vi.mock('@/workers/optimizer-wasm', () => ({
  ensureHeicDecoder: vi.fn(() => Promise.resolve()),
  ensureHeicEncoder: vi.fn(codecs.neverSettles),
  ensureQuant: vi.fn(() => Promise.resolve()),
  ensureResvg: vi.fn(() => Promise.resolve()),
}))

vi.mock('@/workers/optimize-task-core', () => ({
  runOptimizeTask: vi.fn(() =>
    Promise.resolve({
      encodedBytes: new ArrayBuffer(3),
      format: 'png',
      id: 'a',
      resultId: 'r',
      type: 'RESULT',
    }),
  ),
}))

await import('@/workers/optimizer.worker')

function connect(): Comlink.Remote<OptimizerAPI> {
  const channel = new MessageChannel()
  const onmessage = workerScope.handlers.at(-1)!
  onmessage({ data: { port: channel.port2, type: 'TASK_START' } })
  return Comlink.wrap<OptimizerAPI>(channel.port1)
}

describe('optimizer worker codec initialization', () => {
  it('optimizes a task even when a codec it does not use never initializes', async () => {
    const proxy = connect()
    const payload = {
      file: new File([], 'a.png'),
      id: 'a',
      options: { format: 'png', resultId: 'r' },
    } as unknown as OptimizePayload

    const result = (await proxy.optimize(payload)) as WorkerOutbound

    expect(result.type).toBe('RESULT')
  })

  it('finishes preloading without waiting for the HEIC encoder', async () => {
    const proxy = connect()

    await expect(proxy.preloadWasm()).resolves.toBeUndefined()
  })
})
