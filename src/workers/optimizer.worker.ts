import * as Comlink from 'comlink'

import type { WorkerOutbound } from '@/lib/queue/types'

import type { OptimizePayload, OptimizerAPI } from './worker-pool-v2'

import { runOptimizeTask } from './optimize-task-core'
import { ensureHeicDecoder, ensureHeicEncoder, ensureQuant, ensureResvg } from './optimizer-wasm'

void Promise.allSettled([ensureResvg(), ensureQuant(), ensureHeicDecoder(), ensureHeicEncoder()])

const optimizer: OptimizerAPI = {
  async optimize(payload: OptimizePayload): Promise<WorkerOutbound> {
    const result = await runOptimizeTask({
      file: payload.file,
      id: payload.id,
      options: payload.options,
    })

    return result.type === 'RESULT' &&
      result.encodedBytes instanceof ArrayBuffer &&
      result.encodedBytes.byteLength > 0
      ? Comlink.transfer(result, [result.encodedBytes])
      : result
  },

  async preloadWasm() {
    await Promise.all([ensureResvg(), ensureQuant()])
  },
}

globalThis.addEventListener(
  'message',
  (event: MessageEvent<{ port: MessagePort; type: string }>) => {
    if (event.data?.type !== 'TASK_START') {
      return
    }

    const port = event.data.port
    Comlink.expose(optimizer, port)
    port.start()
  },
)
