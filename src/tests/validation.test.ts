import { describe, expect, it } from 'vitest'

import { MAX_ZIP_FILE_SIZE_BYTES } from '@/constants'
import { getMimeType, hasValidMagicBytesInBuffer, isZipSizeValid } from '@/lib/validation'

describe('validation', () => {
  describe('hasValidMagicBytesInBuffer', () => {
    it('accepts PNG signature', () => {
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      expect(hasValidMagicBytesInBuffer(png, 'png')).toBe(true)
    })
    it('accepts JPEG signature', () => {
      const jpeg = new Uint8Array([0xff, 0xd8, 0xff])
      expect(hasValidMagicBytesInBuffer(jpeg, 'jpg')).toBe(true)
    })
    it('rejects wrong extension', () => {
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      expect(hasValidMagicBytesInBuffer(png, 'jpg')).toBe(false)
    })
    it('accepts HEIC/HEIF ftyp signature', () => {
      const buffer = new Uint8Array(12)
      buffer[4] = 0x66
      buffer[5] = 0x74
      buffer[6] = 0x79
      buffer[7] = 0x70
      expect(hasValidMagicBytesInBuffer(buffer, 'heic')).toBe(true)
      expect(hasValidMagicBytesInBuffer(buffer, 'heif')).toBe(true)
    })
  })

  describe('isZipSizeValid', () => {
    it('allows size at limit', () => {
      expect(isZipSizeValid(MAX_ZIP_FILE_SIZE_BYTES)).toBe(true)
    })
    it('rejects over limit', () => {
      expect(isZipSizeValid(MAX_ZIP_FILE_SIZE_BYTES + 1)).toBe(false)
    })
  })

  describe('getMimeType', () => {
    it('returns MIME for known extensions', () => {
      expect(getMimeType('x.png')).toBe('image/png')
      expect(getMimeType('x.jpeg')).toBe('image/jpeg')
    })
  })
})
