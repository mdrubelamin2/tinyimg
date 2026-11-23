export interface HardwareCapabilities {
  webCodecsAv1: boolean
  webGpu: boolean
}

export async function probeHardwareSupport(): Promise<HardwareCapabilities> {
  let isWebCodecsAv1 = false
  let isWebGpu = false

  if (typeof VideoEncoder !== 'undefined') {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec: 'av01.0.04M.08',
        height: 1080,
        width: 1920,
      })
      isWebCodecsAv1 = support.supported === true
    } catch {
      isWebCodecsAv1 = false
    }
  }

  if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
    try {
      const gpu = (
        navigator as unknown as {
          gpu: { requestAdapter: () => Promise<unknown> }
        }
      ).gpu
      if (gpu) {
        const adapter = await gpu.requestAdapter()
        isWebGpu = !!adapter
      }
    } catch {
      isWebGpu = false
    }
  } else {
    isWebGpu = false
  }

  return { webCodecsAv1: isWebCodecsAv1, webGpu: isWebGpu }
}
