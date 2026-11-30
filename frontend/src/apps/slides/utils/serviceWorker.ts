import { adoptLegacyDrafts } from '@/apps/slides/utils/drafts'
import {
  RECORD_PREFIX,
  USER_CACHE_NAMES,
  VISITED_CACHE_NAME,
} from '@/apps/slides/utils/slidesCaches'

export function slidesWorkerEnabled() {
  return import.meta.env.PROD || import.meta.env.VITE_SLIDES_SW === '1'
}

export async function registerSlidesWorker() {
  if (!('serviceWorker' in navigator) || !slidesWorkerEnabled()) return

  if (window.disable_slides_service_worker) {
    const registration = await navigator.serviceWorker.getRegistration('/').catch(() => null)
    await registration?.unregister().catch(() => {})
    await clearSlidesUserData().catch(() => {})
    return
  }

  try {
    await navigator.serviceWorker.register('/service-worker.js')
  } catch (err) {
    console.warn('Slides Service Worker registration failed:', err)
  }
}

const ACK_TIMEOUT = 500

export const postToServiceWorker = (message: string): Promise<void> => {
  const controller = navigator.serviceWorker?.controller
  if (!controller) return Promise.resolve()
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const timer = setTimeout(resolve, ACK_TIMEOUT)
    channel.port1.onmessage = () => {
      clearTimeout(timer)
      resolve()
    }
    controller.postMessage(message, [channel.port2])
  })
}

const CACHES_USER_KEY = 'slides-caches-user'

export const clearSlidesUserData = async () => {
  Object.keys(localStorage)
    .filter((k) => k.startsWith(RECORD_PREFIX))
    .forEach((k) => localStorage.removeItem(k))
  if (!('caches' in window)) return
  await Promise.all(USER_CACHE_NAMES.map((name) => caches.delete(name)))
}

export async function clearVisitedCopies() {
  if ('caches' in window) {
    await caches.delete(VISITED_CACHE_NAME)
  }
}

let hasAdoptedDrafts = false

export const claimSlidesCachesFor = async (user: string) => {
  const previous = localStorage.getItem(CACHES_USER_KEY)
  if (!hasAdoptedDrafts) {
    hasAdoptedDrafts = true
    await adoptLegacyDrafts(previous).catch(() => {})
  }
  if (previous === user) return

  await clearSlidesUserData()
  localStorage.setItem(CACHES_USER_KEY, user)
}
