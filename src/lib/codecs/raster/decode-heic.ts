import { heic } from 'icodec'

import { ensureHeicDecoder } from '@/workers/optimizer-wasm'

export async function decodeHeic(buffer: ArrayBuffer): Promise<ImageData> {
  await ensureHeicDecoder()
  return heic.decode(new Uint8Array(buffer))
}
