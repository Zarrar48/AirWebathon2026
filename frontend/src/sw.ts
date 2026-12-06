/// <reference lib="webworker" />
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute, type PrecacheEntry } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<string | PrecacheEntry> }

// Static build assets only. /api/, /offer/ and document responses are never cached.
precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

// Navigations are network-first with a generic offline page. No private data is ever served from cache.
registerRoute(
  new NavigationRoute(async ({ request }) => {
    try {
      return await fetch(request)
    } catch {
      return (await matchPrecache('/offline.html')) ?? Response.error()
    }
  }, { denylist: [/^\/api\//] }),
)

self.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | undefined)?.type === 'SKIP_WAITING') void self.skipWaiting()
})
