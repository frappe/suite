import { TransportError } from '@/platform/transport'

const TRANSIENT_STATUSES = new Set([0, 408, 429, 502, 503, 504])
const WAKE_SPREAD_MS = 500

export function isTransient(cause: unknown): cause is TransportError {
  return cause instanceof TransportError && TRANSIENT_STATUSES.has(cause.status)
}

export function pause(ms: number, signal: AbortSignal, { wake = false } = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason)
    const listening = new AbortController()
    const done = () => {
      listening.abort()
      resolve()
    }
    let timer = setTimeout(done, ms)
    const soon = () => {
      clearTimeout(timer)
      timer = setTimeout(done, Math.random() * WAKE_SPREAD_MS)
    }
    const options = { signal: listening.signal }
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        listening.abort()
        reject(signal.reason)
      },
      options,
    )
    if (!wake) return
    window.addEventListener('online', soon, options)
    document.addEventListener(
      'visibilitychange',
      () => document.visibilityState === 'visible' && soon(),
      options,
    )
  })
}

export async function online(signal: AbortSignal): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason)
    const listening = new AbortController()
    const options = { signal: listening.signal }
    window.addEventListener(
      'online',
      () => {
        listening.abort()
        resolve()
      },
      options,
    )
    signal.addEventListener(
      'abort',
      () => {
        listening.abort()
        reject(signal.reason)
      },
      options,
    )
  })
  await pause(Math.random() * WAKE_SPREAD_MS, signal)
}
