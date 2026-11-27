import * as Comlink from 'comlink'
import { describe, expect, it, vi } from 'vitest'

import type { WorkerOutbound } from '@/lib/queue/types'
import type { OptimizePayload, OptimizerAPI } from '@/workers/worker-pool-v2'

// Real optimizer-wasm.ts with real ensureHeicEncoder; only the codec loaders are faked.
const workerScope = vi.hoisted(() => {
  const handlers: ((event: unknown) => void)[] = []
  vi.stubGlobal('addEventListener', (_type: string, handler: (event: unknown) => void) => {
    handlers.push(handler)
  })
  return { handlers }
})

const codecs = vi.hoisted(() => ({
  encoderLoad: vi.fn(() => new Promise<void>(() => {})),
}))

vi.stubGlobal('crossOriginIsolated', true)
vi.stubGlobal(
  'fetch',
  vi.fn(() => Promise.resolve(new Response(new ArrayBuffer(8)))),
)

vi.mock('icodec', () => ({
  heic: {
    loadDecoder: vi.fn(() => Promise.resolve()),
    loadEncoder: codecs.encoderLoad,
  },
}))
vi.mock('@resvg/resvg-wasm', () => ({ initWasm: vi.fn(() => Promise.resolve()), Resvg: vi.fn() }))
vi.mock('libimagequant-wasm/wasm/libimagequant_wasm.js', () => ({
  default: vi.fn(() => Promise.resolve()),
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

describe('optimizer worker with the real codec loader', () => {
  it('completes a PNG task and preload while the HEIC encoder load never settles', async () => {
    const { ensureHeicEncoder } = await import('@/workers/optimizer-wasm')
    const load = async () => {
      await ensureHeicEncoder()
      return 'settled'
    }
    const encoderState = await Promise.race([
      load(),
      new Promise((resolve) => setTimeout(() => resolve('pending'), 20)),
    ])
    expect(encoderState).toBe('pending')

    const channel = new MessageChannel()
    const onmessage = workerScope.handlers.at(-1)!
    onmessage({ data: { port: channel.port2, type: 'TASK_START' } })
    const proxy = Comlink.wrap<OptimizerAPI>(channel.port1)

    await expect(proxy.preloadWasm()).resolves.toBeUndefined()
    const payload = {
      file: new File([], 'a.png'),
      id: 'a',
      options: { format: 'png', resultId: 'r' },
    } as unknown as OptimizePayload
    const result = (await proxy.optimize(payload)) as WorkerOutbound

    expect(result.type).toBe('RESULT')
  })
})
