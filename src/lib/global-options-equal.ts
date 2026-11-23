import type { GlobalOptions, OutputSizePreset } from '@/constants'

/** Field-wise equality for settings draft vs committed options (no JSON.stringify). */
export function areGlobalOptionsEqual(a: GlobalOptions, b: GlobalOptions): boolean {
  return (
    a.useOriginalFormats === b.useOriginalFormats &&
    a.includeOriginalInCustom === b.includeOriginalInCustom &&
    a.useOriginalSizes === b.useOriginalSizes &&
    a.includeNativeSizeInCustom === b.includeNativeSizeInCustom &&
    a.stripMetadata === b.stripMetadata &&
    a.svgInternalFormat === b.svgInternalFormat &&
    a.losslessEncoding === b.losslessEncoding &&
    areArraysEqual(a.formats, b.formats) &&
    areSizePresetsEqual(a.customSizePresets, b.customSizePresets)
  )
}

function areArraysEqual(x: string[], y: string[]): boolean {
  if (x.length !== y.length) return false
  for (const [i, element] of x.entries()) {
    if (element !== y[i]) return false
  }
  return true
}

function areSizePresetsEqual(x: OutputSizePreset[], y: OutputSizePreset[]): boolean {
  if (x.length !== y.length) return false
  for (const [i, element] of x.entries()) {
    const p = element!
    const q = y[i]!
    if (
      p.id !== q.id ||
      p.width !== q.width ||
      p.height !== q.height ||
      p.maintainAspect !== q.maintainAspect
    ) {
      return false
    }
  }
  return true
}
