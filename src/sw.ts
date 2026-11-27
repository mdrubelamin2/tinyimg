import type { PrecacheEntry } from 'workbox-precaching'

import { downloadZip } from 'client-zip'
import { setCacheNameDetails } from 'workbox-core'
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching'

import { createNfsaAdapter } from './storage/nfsa-adapter'

declare const __BUILD_TIME__: string

const BUILD_TIME = typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : 'dev'

// Force a new cache name on every build to avoid collision with stale content
setCacheNameDetails({
  prefix: 'tinyimg',
  suffix: BUILD_TIME,
})

const WASM_CACHE_NAME = `tinyimg-wasm-${BUILD_TIME}`

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: (PrecacheEntry | string)[]
}

// An in-memory map to store ZIP manifests sent from the main thread
interface ManifestItem {
  path: string
  payloadKey: string
}

const zipManifests = new Map<string, ManifestItem[]>()

self.addEventListener('message', (event) => {
  if (!(event.data && event.data.type === 'PREPARE_ZIP_STREAM')) {
    return
  }

  const { batchId, manifest } = event.data
  if (!(batchId && manifest)) {
    return
  }

  zipManifests.set(batchId, manifest)

  // Send acknowledgment back to main thread
  event.ports[0]?.postMessage({ batchId, type: 'MANIFEST_READY' })

  // Auto-cleanup if the download is never triggered (e.g. 5 minutes)
  setTimeout(
    () => {
      zipManifests.delete(batchId)
    },
    5 * 60 * 1000,
  )
})

async function cacheFirst(request: Request): Promise<Response> {
  const cache = await caches.open(WASM_CACHE_NAME)
  const cached = await cache.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) await cache.put(request, response.clone())
  return response
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  const isOwnWasm =
    url.origin === self.location.origin &&
    url.pathname.startsWith('/assets/') &&
    url.pathname.endsWith('.wasm')
  if (isOwnWasm) event.respondWith(cacheFirst(event.request))
})

// Register our custom fetch handler BEFORE Serwist to intercept ZIP downloads
// Use capture phase to ensure we run before Serwist
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)

  if (!url.pathname.startsWith('/_/download-zip/')) {
    return
  }

  // Prevent Serwist's fetch handler from running
  event.respondWith(
    (async () => {
      // Drain preload response
      if ('preloadResponse' in event && event.preloadResponse) {
        await event.preloadResponse
      }

      const parts = url.pathname.split('/')
      const batchId = parts[3] ?? ''
      const filename = parts.slice(4).join('/') || 'images.zip'

      const manifest = zipManifests.get(batchId)
      if (!manifest) {
        console.error(`[SW] Manifest not found for batchId: ${batchId}`)
        return new Response('Not Found', { status: 404 })
      }
      zipManifests.delete(batchId)

      try {
        const storage = await createNfsaAdapter()

        // Send diagnostic info to all clients
        const clients = await self.clients.matchAll()
        for (const client of clients) {
          client.postMessage({
            message: `Starting ZIP with ${manifest.length} files`,
            type: 'SW_DIAGNOSTIC',
          })
        }

        // Create async generator that yields files as they're retrieved
        async function* fileSource() {
          if (!manifest) {
            console.error('[SW] Manifest is undefined in fileSource')
            return
          }

          let filesYielded = 0

          for (const entry of manifest) {
            const fileData = await storage.getBackedFile(entry.payloadKey)

            if (fileData) {
              yield { input: fileData, name: entry.path }
              filesYielded++

              // Send progress to clients
              const clients = await self.clients.matchAll()
              for (const client of clients) {
                client.postMessage({
                  message: `Added ${filesYielded}/${manifest.length} files`,
                  type: 'SW_DIAGNOSTIC',
                })
              }
            } else {
              console.warn(`[SW] Missing file: ${entry.path}`)
            }
          }

          // Send final stats to clients
          const clients = await self.clients.matchAll()
          for (const client of clients) {
            client.postMessage({
              message: `Complete - ${filesYielded} files zipped`,
              type: 'SW_DIAGNOSTIC',
            })
          }
        }

        const zipOutput = downloadZip(fileSource())

        return new Response(zipOutput.body, {
          headers: {
            'Content-Disposition': `attachment; filename="${filename}"`,
            'Content-Type': 'application/zip',
            'Cross-Origin-Embedder-Policy': 'credentialless',
            'Cross-Origin-Resource-Policy': 'same-origin',
          },
        })
      } catch (error) {
        // Send error to clients
        const clients = await self.clients.matchAll()
        const errorMessage = error instanceof Error ? error.message : String(error)
        for (const client of clients) {
          client.postMessage({
            message: `SW: ERROR - ${errorMessage}`,
            type: 'SW_DIAGNOSTIC',
          })
        }

        return new Response('Streaming Failed', { status: 500 })
      }
    })(),
  )
})

// Cleanup old caches from previous versions
cleanupOutdatedCaches()

// Precache all assets generated by Vite
precacheAndRoute(self.__WB_MANIFEST ?? [])

async function deleteStaleCaches() {
  // Manual cleanup of old caches just in case Workbox's helper missed something
  const cacheNames = await caches.keys()
  return Promise.all(
    cacheNames
      .filter((name) => name.startsWith('tinyimg-') && !name.endsWith(BUILD_TIME))
      .map((name) => caches.delete(name)),
  )
}

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(Promise.all([self.clients.claim(), deleteStaleCaches()]))
})
