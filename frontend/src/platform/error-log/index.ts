import type { App, ComponentPublicInstance } from 'vue'

import { useSession } from '@/platform/session'
import { transport, TransportError } from '@/platform/transport'
import { api } from '@/platform/transport/api'
import type { ErrorsPostInput } from '@/platform/transport/generated'

type Source = ErrorsPostInput['source']

const MAX_REPORTS = 10
const IGNORED_MESSAGES = ['Script error.', 'ResizeObserver loop']

const reported = new Set<string>()
const staleChunkErrors = new WeakSet<object>()

export function installErrorLog(app: App): () => void {
  const previous = app.config.errorHandler
  app.config.errorHandler = (error, instance, info) => {
    reportError(error, 'component', `Vue: ${info} in <${componentName(instance)}>`)
    if (previous) previous(error, instance, info)
    else console.error(error)
  }
  const onError = (event: ErrorEvent) => {
    if (event.error) reportError(event.error, 'script')
    else
      reportError(
        event.message,
        'script',
        event.filename ? `at ${event.filename}:${event.lineno}:${event.colno}` : '',
      )
  }
  const onRejection = (event: PromiseRejectionEvent) => reportError(event.reason, 'promise')
  const onPreloadError = (event: Event) => {
    const error = 'payload' in event ? event.payload : null
    if (typeof error === 'object' && error !== null) staleChunkErrors.add(error)
  }
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)
  window.addEventListener('vite:preloadError', onPreloadError)
  return () => {
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
    window.removeEventListener('vite:preloadError', onPreloadError)
  }
}

export function reportError(error: unknown, source: Source, context = ''): void {
  if (!isReportable(error) || useSession().status.value === 'guest') return
  const title = describe(error)
  const stack = [error instanceof Error ? error.stack : '', context].filter(Boolean).join('\n\n')
  const key = `${title}\n${stack}`
  if (reported.has(key) || reported.size >= MAX_REPORTS) return
  reported.add(key)
  const { pathname, search, hash } = window.location
  transport
    .request(
      api.errors.report,
      {
        source,
        title: redactUrlCredentials(title),
        stack: redactUrlCredentials(stack),
        route: redactUrlCredentials(pathname + search + hash),
      },
      { keepalive: true },
    )
    .catch(() => {})
}

export function redactUrlCredentials(value: string): string {
  return value
    .replace(/\/(?:drive\/)?l\/[^/?#\s"'<>]+/gi, '/l/[Filtered]')
    .replace(/([?&#])([^=&#?\s"'<>]+)=([^&#\s"'<>]*)/g, (match, separator, key) => {
      let decoded: string
      try {
        decoded = decodeURIComponent(key).toLowerCase()
      } catch {
        return `${separator}[Filtered]=[Filtered]`
      }
      return /^(link|token|s|signature|access_token|auth|authorization|password|credential|x-amz-.+|x-goog-.+)$/.test(
        decoded,
      )
        ? `${separator}${key}=[Filtered]`
        : match
    })
}

export function isServerRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const exceptionType =
    ('exc_type' in error ? error.exc_type : undefined) ??
    ('excType' in error ? error.excType : undefined)
  return exceptionType === 'PermissionError' || exceptionType === 'ValidationError'
}

function isReportable(error: unknown): boolean {
  if (error instanceof TransportError) return false
  if (typeof error === 'string')
    return !IGNORED_MESSAGES.some((ignored) => error.startsWith(ignored))
  if (typeof error !== 'object' || error === null) return true
  if ('name' in error && error.name === 'AbortError') return false
  // A deploy removed the chunk; watchBuild already offers a reload.
  if (staleChunkErrors.has(error)) return false
  return !isServerRefusal(error)
}

function describe(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error) ?? String(error)
  } catch {
    return String(error)
  }
}

function componentName(instance: ComponentPublicInstance | null): string {
  return instance?.$options.name ?? instance?.$options.__name ?? 'Anonymous'
}
