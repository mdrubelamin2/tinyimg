/**
 * File and magic-byte validation for image uploads and ZIP contents.
 * Single responsibility: validate file type and content.
 */

import {
  ERR_FILE_EXCEEDS_LIMIT,
  ERR_INVALID_FILE,
  isValidImageExtension,
  MAX_FILE_SIZE_BYTES,
  MAX_ZIP_FILE_SIZE_BYTES,
} from '@/constants'

const FILE_HEADER_READ_LENGTH = 16

/**
 * Check magic bytes from a File (reads first bytes). Reduces wrong-extension risk.
 * @param file - File to check
 * @param ext - Expected extension (e.g. 'png', 'jpg')
 * @returns true if file header matches the format
 */
export async function hasValidMagicBytes(file: File, ext: string): Promise<boolean> {
  const buffer = await file.slice(0, FILE_HEADER_READ_LENGTH).arrayBuffer()
  return hasMatchingMagicBytes(new Uint8Array(buffer), ext)
}

/**
 * Check magic bytes from a buffer (e.g. unzipped file content).
 * Used when validating ZIP contents without a File object.
 */
export function hasValidMagicBytesInBuffer(b: Uint8Array, ext: string): boolean {
  return hasMatchingMagicBytes(b, ext)
}

/**
 * Detect whether the current browser can likely decode HEIC/HEIF images.
 * Safari 17+ supports HEIC natively. Chrome/Firefox need WASM decoder.
 */
export function isHeicDecodeLikelySupported(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  const isSafari = /Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)
  return isSafari
}

/** Check if ZIP file size is within limit. */
export function isZipSizeValid(bytes: number): boolean {
  return bytes <= MAX_ZIP_FILE_SIZE_BYTES
}

/**
 * Validate a single file: type, size, and magic bytes.
 * @param file - File to validate
 * @returns { ok: true } or { ok: false, error: string } with user-facing message
 */
export async function validateFile(
  file: File,
): Promise<{ error: string; ok: false } | { ok: true }> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (!isValidImageExtension(ext)) {
    return { error: ERR_INVALID_FILE, ok: false }
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return { error: ERR_FILE_EXCEEDS_LIMIT, ok: false }
  }
  const isMagicOk = await hasValidMagicBytes(file, ext)
  return isMagicOk ? { ok: true } : { error: ERR_INVALID_FILE, ok: false }
}

/** Get MIME type for a filename; re-export for use in ZIP handling. */

/** Magic-byte signatures for image formats (for buffer validation). */
function hasMatchingMagicBytes(b: Uint8Array, ext: string): boolean {
  const isEqualAt = (offset: number, array: number[]) => array.every((v, i) => b[offset + i] === v)
  switch (ext) {
    case 'avif': {
      return b.length >= 12 && isEqualAt(4, [0x66, 0x74, 0x79, 0x70])
    } // ftyp
    case 'heic':
    case 'heif': {
      return (
        b.length >= 12 && isEqualAt(4, [0x66, 0x74, 0x79, 0x70]) // ftyp
      )
    }
    case 'jpeg':
    case 'jpg': {
      return b.length >= 3 && isEqualAt(0, [0xff, 0xd8, 0xff])
    }
    case 'png': {
      return b.length >= 8 && isEqualAt(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    }
    case 'svg': {
      return b.length >= 2 && (b[0] === 0x3c || (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf))
    }
    case 'webp': {
      return (
        b.length >= 12 &&
        isEqualAt(0, [0x52, 0x49, 0x46, 0x46]) &&
        isEqualAt(8, [0x57, 0x45, 0x42, 0x50])
      )
    }
    default: {
      return false
    }
  }
}

export { DEFAULT_MIME, getMimeType, mimeByFormat } from '@/constants'
