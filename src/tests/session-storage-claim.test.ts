import { afterEach, describe, expect, it, vi } from 'vitest'

import type { StorageAdapter } from '@/storage/storage-adapter'

const storage = vi.hoisted(() => ({ clear: vi.fn(() => Promise.resolve()) }))

vi.mock('@/storage/nfsa-adapter', () => ({
  createNfsaAdapter: () => Promise.resolve(storage as unknown as StorageAdapter),
}))

import { clearSessionStorage, resetSessionStorage } from '@/storage/hybrid-storage'

interface Held {
  mode: 'exclusive' | 'shared'
  name: string
}

function installLockManager() {
  const held = new Set<Held>()

  const request = async (
    name: string,
    first: unknown,
    second?: (lock: null | object) => unknown,
  ): Promise<unknown> => {
    const options = (typeof first === 'function' ? {} : first) as {
      ifAvailable?: boolean
      mode?: 'exclusive' | 'shared'
    }
    const callback = (typeof first === 'function' ? first : second) as (
      lock: null | object,
    ) => unknown
    const mode = options.mode ?? 'exclusive'
    const holders = [...held].filter((h) => h.name === name)
    const isBlocked =
      mode === 'exclusive' ? holders.length > 0 : holders.some((h) => h.mode === 'exclusive')
    if (isBlocked && options.ifAvailable) return callback(null)
    const entry: Held = { mode, name }
    held.add(entry)
    try {
      return await callback({})
    } finally {
      held.delete(entry)
    }
  }

  vi.stubGlobal('navigator', { locks: { request } })
}

describe('clearSessionStorage', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    storage.clear.mockClear()
    resetSessionStorage()
  })

  it('clears leftover files when this is the only open tab', async () => {
    installLockManager()

    await clearSessionStorage()

    expect(storage.clear).toHaveBeenCalledTimes(1)
  })

  it('leaves the files of an already open tab alone', async () => {
    installLockManager()

    await clearSessionStorage()
    await clearSessionStorage()

    expect(storage.clear).toHaveBeenCalledTimes(1)
  })

  it('still clears when the browser has no Web Locks', async () => {
    vi.stubGlobal('navigator', {})

    await clearSessionStorage()

    expect(storage.clear).toHaveBeenCalledTimes(1)
  })
})
