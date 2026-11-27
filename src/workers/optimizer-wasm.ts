/**
 * WASM module initialization: Resvg (SVG rasterization) and libimagequant (PNG quantization).
 * Single responsibility: load and expose initialized WASM instances.
 */

import { initWasm } from '@resvg/resvg-wasm'
import resvgWasm from '@resvg/resvg-wasm/index_bg.wasm?url'
import { heic } from 'icodec'
import heicDecWasm from 'icodec/heic-dec.wasm?url'
import heicEncWasm from 'icodec/heic-enc.wasm?url'
import initQuant from 'libimagequant-wasm/wasm/libimagequant_wasm.js'
import quantWasm from 'libimagequant-wasm/wasm/libimagequant_wasm_bg.wasm?url'

async function fetchWasmBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status}`)
  }
  return response.arrayBuffer()
}

function loadOnce(load: () => Promise<void>): () => Promise<void> {
  let promise: null | Promise<void> = null
  return () => {
    promise ??= (async () => {
      try {
        await load()
      } catch (error) {
        promise = null
        throw error
      }
    })()
    return promise
  }
}

export const ensureHeicDecoder = loadOnce(() => heic.loadDecoder(heicDecWasm))

export const ensureHeicEncoder = loadOnce(async () => {
  if (!globalThis.crossOriginIsolated) {
    throw new Error('HEIC encoding needs a cross-origin isolated page, which this browser lacks')
  }
  await heic.loadEncoder(heicEncWasm)
})

export const ensureQuant = loadOnce(async () => {
  await initQuant({ module_or_path: await fetchWasmBytes(quantWasm) })
})

export const ensureResvg = loadOnce(async () => {
  await initWasm(await fetchWasmBytes(resvgWasm))
})

export { Resvg } from '@resvg/resvg-wasm'
