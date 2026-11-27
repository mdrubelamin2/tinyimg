import type { OutputFormat } from '@/constants'

const HEIC_FORMATS: ReadonlySet<string> = new Set(['heic', 'heif'])
const HEIC_FALLBACK_FORMAT = 'webp'

export function canEncodeHeic(): boolean {
  return globalThis.crossOriginIsolated
}

export function replaceUnencodableFormats(formats: OutputFormat[]): OutputFormat[] {
  if (canEncodeHeic()) return formats
  return [
    ...new Set(formats.map((f) => (HEIC_FORMATS.has(f) ? HEIC_FALLBACK_FORMAT : f))),
  ] as OutputFormat[]
}
