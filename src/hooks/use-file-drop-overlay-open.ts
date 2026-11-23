import { useSyncExternalStore } from 'react'

import { isFileDropOverlayOpen, subscribeFileDropOverlay } from '@/bootstrap/file-drop-overlay'

export function useFileDropOverlayOpen(): boolean {
  return useSyncExternalStore(
    subscribeFileDropOverlay,
    isFileDropOverlayOpen,
    isFileDropOverlayOpen,
  )
}
