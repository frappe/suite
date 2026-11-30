import { api } from '@/apps/slides/client/api'
import { fetchPinned } from '@/apps/slides/utils/offlineRequests'
import { API_CACHE_NAME } from '@/apps/slides/utils/slidesCaches'
import { isCacheable } from '@/apps/slides/utils/slidesRequests'

const CONCURRENCY = 4
const HTTP_OK = 200
const CONTROLLER_WAIT = 3000
const TEMPLATES_LIMIT = 5000

export function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function runPool(items, worker) {
  let next = 0
  const failures = []
  const lanes = Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (!failures.length && next < items.length) {
      const item = items[next++]
      try {
        await worker(item)
      } catch (err) {
        failures.push(err)
      }
    }
  })
  await Promise.all(lanes)
  if (failures.length) {
    throw failures[0]
  }
}

export async function waitForController() {
  if (!navigator.serviceWorker) {
    return false
  }

  if (navigator.serviceWorker.controller) {
    return true
  }

  const claimed = new Promise((resolve) =>
    navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
  )
  await Promise.race([claimed, delay(CONTROLLER_WAIT)])
  return !!navigator.serviceWorker.controller
}

async function warmTemplates() {
  const url = api.templates.list.path
  const cache = await caches.open(API_CACHE_NAME)
  const controller = new AbortController()
  const limit = setTimeout(() => controller.abort(), TEMPLATES_LIMIT)
  try {
    const response = await fetchCacheable(url, 'api', controller.signal)
    if (response) {
      await cache.put(url, response)
    }
  } finally {
    clearTimeout(limit)
  }
}

export function warmAssets() {
  return Promise.all([
    import('@/apps/slides/pages/Slideshow.vue').catch(() => {}),
    warmTemplates().catch(() => {}),
  ])
}

export async function fetchShell(node, signal) {
  const response = await fetchPinned(`/d/${node}`, signal)
  const build = Number(response.headers.get('X-Suite-Build'))

  if (
    response.status === HTTP_OK &&
    isCacheable('shell', response) &&
    build === Number(__SUITE_BUILD__)
  ) {
    return response
  }

  await response.body?.cancel()
  throw new Error(`The presentation page could not be stored (${response.status})`)
}

export async function fetchCacheable(url, type, signal) {
  const response = await fetchPinned(url, signal).catch(() => null)

  if (response?.status === HTTP_OK && isCacheable(type, response)) {
    return response
  }

  await response?.body?.cancel()
  return null
}

export async function fetchAllCacheable(requests, signal) {
  const responses = new Map()
  const missing = []
  await runPool(requests, async ([url, type]) => {
    const response = await fetchCacheable(url, type, signal)

    if (response) {
      responses.set(url, response)
    } else {
      missing.push(url)
    }
  })

  return { responses, missing }
}

export async function cancelBodies(responses) {
  await Promise.allSettled([...responses].map((response) => response.body?.cancel()))
}
