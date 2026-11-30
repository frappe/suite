import { createPartialResponse } from 'workbox-range-requests'

import { canonicalMediaKey } from './utils/canonicalMediaKey'
import {
  API_CACHE_NAME,
  ASSETS_CACHE_NAME,
  MEDIA_CACHE_NAME,
  PIN_HEADER,
  PINNED_CACHE_NAME,
  SHELL_CACHE_NAME,
  VISITED_CACHE_NAME,
  VISITED_NODE_HEADER,
  VISITED_SHELL_KEY,
  withCachedTime,
} from './utils/slidesCaches'
import {
  getRequestType,
  isBundleAsset,
  isCacheable,
  isPinnable,
  shellKey,
} from './utils/slidesRequests'

const DAY = 24 * 60 * 60 * 1000

const CACHE_MAX_AGE = {
  [MEDIA_CACHE_NAME]: DAY,
  [ASSETS_CACHE_NAME]: 30 * DAY,
}

self.addEventListener('install', () => {
  self.skipWaiting()
})

const openCache = (name) => caches.open(name).catch(() => null)
const matchCache = (cache, request) => cache.match(request).catch(() => null)

const cleanupOldCacheEntry = async (cache, request, response, maxAge) => {
  const now = Date.now()

  const cachedTimeHeader = response.headers.get('x-cached-time')
  if (!cachedTimeHeader) return

  const cachedTime = parseInt(cachedTimeHeader, 10)
  if (isNaN(cachedTime)) return

  const age = now - cachedTime

  if (age > maxAge) {
    await cache.delete(request)
  }
}

const cleanupOldCacheEntries = async (name, maxAge) => {
  const cache = await openCache(name)
  if (!cache) return

  for (const request of await cache.keys()) {
    const response = await matchCache(cache, request)
    if (!response) continue

    await cleanupOldCacheEntry(cache, request, response, maxAge)
  }
}

const handleSWActivate = async () => {
  await self.clients.claim()
  await Promise.all([
    ...Object.entries(CACHE_MAX_AGE).map(([name, maxAge]) =>
      cleanupOldCacheEntries(name, maxAge).catch(() => {}),
    ),
    caches.delete(SHELL_CACHE_NAME).catch(() => {}),
  ])
}

self.addEventListener('activate', (event) => {
  event.waitUntil(handleSWActivate())
})

const slidesClientState = new Map()

const forgetClosedClients = async () => {
  const clients = await self.clients.matchAll({ type: 'window' })
  const open = new Set(clients.map((client) => client.id))
  for (const clientId of slidesClientState.keys()) {
    if (!open.has(clientId)) slidesClientState.delete(clientId)
  }
}

self.addEventListener('message', (event) => {
  const clientId = event.source?.id
  if (!clientId) return
  if (event.data === 'slides-entered') slidesClientState.set(clientId, 'entered')
  if (event.data === 'slides-left') slidesClientState.set(clientId, 'left')
  event.ports[0]?.postMessage(true)
  event.waitUntil(forgetClosedClients().catch(() => {}))
})

const addCacheEntry = async (type, cache, request, response) => {
  if (!isCacheable(type, response)) return

  const modifiedResponse = withCachedTime(response.clone())
  await cache.put(request, modifiedResponse)
}

const fetchAndCache = async (event, type, cache) => {
  const response = await fetch(event.request)
  if (response.ok && response.status === 200) {
    const written = addCacheEntry(type, cache, event.request, response).catch((err) => {
      console.warn('Slides SW cache write failed:', err)
    })
    event.waitUntil(written)
  }
  return response
}

const networkFirst = async (event, type, cache) => {
  const network = fetchAndCache(event, type, cache)
  try {
    return await network
  } catch {}

  const cached = await matchCache(cache, event.request)
  if (!cached) return network

  return cached
}

const rangeFromCache = async (event, cached) => {
  const partial = await createPartialResponse(event.request, cached)
  if (partial.status === 416) return fetch(event.request)
  return partial
}

const respondFromCache = (event, cached) =>
  event.request.headers.has('range') ? rangeFromCache(event, cached) : cached

const staleWhileRevalidate = async (event, cache) => {
  const cached = await matchCache(cache, event.request)
  const network = fetchAndCache(event, 'asset', cache)
  if (!cached) return network

  event.waitUntil(network.catch(() => {}))
  return cached
}

const cacheFirst = async (event, type, cache) => {
  const cached = await matchCache(cache, event.request)
  if (cached) return respondFromCache(event, cached)
  return fetchAndCache(event, type, cache)
}

const matchPinned = (request) => {
  const key = canonicalMediaKey(request.url)
  if (!key) return null

  return caches.match(key, { cacheName: PINNED_CACHE_NAME }).catch(() => null)
}

const getPinnedResponse = async (event) => {
  const pinned = await matchPinned(event.request)
  return pinned ? respondFromCache(event, pinned) : null
}

const getMediaResponse = async (event) => {
  const pinned = await getPinnedResponse(event)
  if (pinned) return pinned

  const cache = await openCache(MEDIA_CACHE_NAME)
  return cache ? cacheFirst(event, 'media', cache) : fetch(event.request)
}

const getAssetResponse = async (event, url) => {
  const cache = await openCache(ASSETS_CACHE_NAME)
  if (!cache) return fetch(event.request)

  if (isBundleAsset(url)) return cacheFirst(event, 'asset', cache)
  return staleWhileRevalidate(event, cache)
}

const getResponseForRequest = async (event, type, url) => {
  if (type === 'media') return getMediaResponse(event)
  if (type === 'asset') return getAssetResponse(event, url)

  const cache = await openCache(API_CACHE_NAME)
  if (!cache) return fetch(event.request)

  return networkFirst(event, 'api', cache)
}

function pinnedKey(request, url) {
  if (request.mode === 'navigate') {
    return shellKey(url.pathname)
  }

  return canonicalMediaKey(url.href) ?? `${url.pathname}${url.search}`
}

function matchPinnedKey(key) {
  if (!key) {
    return null
  }

  return caches.match(key, { cacheName: PINNED_CACHE_NAME }).catch(() => null)
}

async function pinnedOnFailure(event, url, answer) {
  try {
    return await answer
  } catch (err) {
    const pinned = await matchPinnedKey(pinnedKey(event.request, url))
    if (pinned) {
      return respondFromCache(event, pinned)
    }

    throw err
  }
}

function matchVisited(key) {
  return caches.match(key, { cacheName: VISITED_CACHE_NAME }).catch(() => null)
}

async function getVisitedResponse(request, url) {
  const marker = shellKey(url.pathname)
  if (request.mode !== 'navigate') {
    if (marker) {
      return null
    }

    const entry = await matchVisited(`${url.pathname}${url.search}`)
    const node = entry?.headers.get(VISITED_NODE_HEADER)
    if (node && !(await matchVisited(`/d/${node}`))) {
      return null
    }

    return entry
  }

  if (marker && (await matchVisited(marker))) {
    return matchVisited(VISITED_SHELL_KEY)
  }

  return null
}

async function getOfflineResponse(event, type, url) {
  const key = pinnedKey(event.request, url)
  const pinned = await matchPinnedKey(key)

  if (pinned) {
    return respondFromCache(event, pinned)
  }

  const visited = await getVisitedResponse(event.request, url)
  if (visited) {
    return respondFromCache(event, visited)
  }

  const stored =
    type === 'other' &&
    key &&
    (await caches.match(key, { cacheName: MEDIA_CACHE_NAME }).catch(() => null))
  if (stored) {
    return respondFromCache(event, stored)
  }

  if (type === 'other' || type === 'shell') {
    return fetch(event.request)
  }

  return getResponseForRequest(event, type, url)
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)

  if (request.method !== 'GET' || url.origin !== self.location.origin) return

  if (request.headers.has(PIN_HEADER)) return

  const requestType = getRequestType(request, slidesClientState.get(event.clientId))
  if (!self.navigator.onLine) {
    event.respondWith(getOfflineResponse(event, requestType, url))
    return
  }

  if (requestType === 'other' || requestType === 'shell') {
    if (!isPinnable(request, url)) return

    event.respondWith(pinnedOnFailure(event, url, fetch(request)))
    return
  }

  event.respondWith(pinnedOnFailure(event, url, getResponseForRequest(event, requestType, url)))
})
