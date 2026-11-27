import type { StorageAdapter } from '@/storage/storage-adapter'

import { createNfsaAdapter } from '@/storage/nfsa-adapter'

const LOCK_CLAIM = 'tinyimg-session-claim'
const LOCK_OPEN = 'tinyimg-session-open'

let cached: null | StorageAdapter = null

/**
 * Wipes leftover binaries from earlier sessions, but only when no other tab of this origin is open.
 * Every open tab holds a shared lock; a tab that can take the lock exclusively is alone.
 */
export async function clearSessionStorage(): Promise<void> {
  const storage = await getSessionBinaryStorage()
  if (!navigator.locks) {
    await storage.clear()
    return
  }

  await navigator.locks.request(LOCK_CLAIM, async () => {
    await navigator.locks.request(LOCK_OPEN, { ifAvailable: true }, async (lock) => {
      if (lock) await storage.clear()
    })
    await new Promise<void>((held) => {
      void navigator.locks.request(LOCK_OPEN, { mode: 'shared' }, () => {
        held()
        return new Promise<never>(() => {})
      })
    })
  })
}

/**
 * Session hybrid binary storage: cleared on app mount via {@link clearSessionStorage}.
 *
 * Single NFSA-backed implementation: native OPFS when available, else NFSA IndexedDB, else NFSA memory (Vitest / no IDB).
 */
export async function getSessionBinaryStorage(): Promise<StorageAdapter> {
  if (cached) return cached
  cached = await createNfsaAdapter()
  return cached
}

export function resetSessionStorage(): void {
  cached = null
}
