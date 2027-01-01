import { computed, ref } from 'vue'

import { TransportError } from '@/platform/transport'

export type SaveFailure =
  | { kind: 'offline' }
  | { kind: 'unavailable'; cause?: 'server' | 'connection'; retryAfterMs?: number }
  | { kind: 'refused'; message: string }

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'failed' | 'gone'

export interface WriteOptions {
  signal?: AbortSignal
  keepalive?: boolean
}

export interface DraftSaverOptions {
  read: () => string
  canSave: () => boolean
  prepare?: () => Promise<unknown>
  write: (options: WriteOptions) => Promise<void>
  keepCopy: () => void
  dropCopy: () => void
  isCopyKept: () => boolean
  onRefused?: (message: string) => void
  onStopped?: () => void
  isOnline?: () => boolean
  debounceMs?: number
}

const DEBOUNCE_MS = 2000
const RETRY_BASE_MS = 2000
const RETRY_MAX_MS = 30_000
const QUIET_FAILURE_MS = 30_000
const WRITE_TIMEOUT_MS = 30_000
const FLUSH_LIMIT_MS = 3000

export const classifySaveError = (
  error: unknown,
  isOnline = true,
): SaveFailure | { kind: 'gone' } => {
  const unanswered: SaveFailure = isOnline
    ? { kind: 'unavailable', cause: 'connection' }
    : { kind: 'offline' }
  if (error instanceof TransportError) {
    if (error.status === 404) return { kind: 'gone' }
    if (error.status === 0) return unanswered
    if (error.status >= 500 || error.status === 429 || error.type === 'SessionExpired')
      return {
        kind: 'unavailable',
        cause: error.status >= 500 ? 'server' : undefined,
        retryAfterMs: error.retryAfterMs,
      }
    return { kind: 'refused', message: error.message }
  }
  if (typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError')
    return unanswered
  return { kind: 'refused', message: error instanceof Error ? error.message : String(error) }
}

const live = new Set<DraftSaver>()

export const flushDraftSavers = async () => {
  await Promise.race([
    Promise.allSettled([...live].map((saver) => saver.saveNow())),
    new Promise((resolve) => setTimeout(resolve, FLUSH_LIMIT_MS)),
  ])
}

export const stopDraftSavers = () => [...live].forEach((saver) => saver.stop())

export type DraftSaver = ReturnType<typeof createDraftSaver>

export const createDraftSaver = (options: DraftSaverOptions) => {
  const { read, canSave, prepare, write, keepCopy, dropCopy, isCopyKept, onRefused } = options
  const isOnline = options.isOnline ?? (() => navigator.onLine)
  const debounceMs = options.debounceMs ?? DEBOUNCE_MS

  const status = ref<SaveStatus>('idle')
  const failure = ref<SaveFailure>()
  const failedTries = ref(0)
  const isQuietOver = ref(false)
  const isWriting = ref(false)
  const lastSavedAt = ref<string>()
  const isDirty = ref(false)

  let onServer: string | undefined
  let hasDraft = false
  let inFlight: Promise<void> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let quietTimer: ReturnType<typeof setTimeout> | undefined
  let retries = 0
  let triedAt = 0
  let held = false
  let stopped = false
  let lastRefusal: string | undefined

  const clearTimer = () => {
    clearTimeout(timer)
    timer = undefined
  }
  const schedule = (ms: number) => {
    clearTimer()
    timer = setTimeout(() => void attempt(), ms)
  }
  const nextRetryMs = () => {
    if (failure.value?.kind === 'refused') return RETRY_MAX_MS
    const wanted = failure.value?.kind === 'unavailable' ? failure.value.retryAfterMs : undefined
    return wanted ?? Math.min(RETRY_BASE_MS * 2 ** retries, RETRY_MAX_MS)
  }
  const refreshDirty = () => (isDirty.value = read() !== onServer)
  const startQuiet = (since: number) => {
    quietTimer ??= setTimeout(
      () => (isQuietOver.value = true),
      Math.max(0, since + QUIET_FAILURE_MS - Date.now()),
    )
  }
  const endQuiet = () => {
    clearTimeout(quietTimer)
    quietTimer = undefined
    isQuietOver.value = false
  }
  const clearFailure = () => {
    failure.value = undefined
    failedTries.value = 0
    endQuiet()
    retries = 0
  }

  const settle = () => {
    if (stopped) return
    refreshDirty()
    if (status.value === 'gone') return keepCopy()
    if (isDirty.value && !canSave()) {
      clearTimer()
      clearFailure()
      status.value = 'idle'
      return dropCopy()
    }
    if (failure.value) {
      status.value = 'failed'
      keepCopy()
      if (!held) {
        schedule(nextRetryMs())
        retries += 1
      }
      return
    }
    if (isDirty.value) {
      status.value = 'saving'
      if (!held) schedule(debounceMs)
      return
    }
    status.value = hasDraft ? 'saved' : 'idle'
    retries = 0
    dropCopy()
  }

  const fail = (error: unknown, since = Date.now()) => {
    const result = classifySaveError(error, isOnline())
    if (result.kind === 'gone') {
      clearTimer()
      clearFailure()
      hasDraft = false
      status.value = 'gone'
      return
    }
    failure.value = result
    failedTries.value += 1
    startQuiet(since)
    if (result.kind === 'refused' && result.message !== lastRefusal) {
      lastRefusal = result.message
      onRefused?.(result.message)
    }
  }

  const run = async (writeOptions: WriteOptions) => {
    const controller = new AbortController()
    let timeout: ReturnType<typeof setTimeout> | undefined
    isWriting.value = true
    triedAt = Date.now()
    try {
      if (prepare) await prepare()
      if (stopped) return
      timeout = setTimeout(() => controller.abort(), WRITE_TIMEOUT_MS)
      const sending = read()
      await write({ ...writeOptions, signal: controller.signal })
      onServer = sending
      hasDraft = true
      lastSavedAt.value = new Date().toISOString()
      clearFailure()
      lastRefusal = undefined
    } catch (error) {
      if (!stopped) fail(error, triedAt)
    } finally {
      clearTimeout(timeout)
      isWriting.value = false
      inFlight = undefined
    }
    settle()
  }

  const attempt = (writeOptions: WriteOptions = {}, force = false): Promise<void> => {
    clearTimer()
    if (inFlight) return inFlight
    if (stopped || held || status.value === 'gone') return Promise.resolve()
    refreshDirty()
    if (!isDirty.value || !canSave()) {
      settle()
      return Promise.resolve()
    }
    if (!force && !isOnline()) {
      failure.value = { kind: 'offline' }
      failedTries.value += 1
      startQuiet(Date.now())
      settle()
      return Promise.resolve()
    }
    if (!failure.value) status.value = 'saving'
    inFlight = run(writeOptions)
    return inFlight
  }

  const onBackOnline = () => {
    if (!failure.value || stopped) return
    retries = 0
    void attempt()
  }
  const onVisible = () => {
    if (document.visibilityState === 'visible' && Date.now() - triedAt >= RETRY_BASE_MS)
      onBackOnline()
  }

  const saver = {
    status,
    failure,
    isWriting,
    lastSavedAt,
    isDirty,
    isFailing: computed(
      () =>
        status.value === 'gone' ||
        (status.value === 'failed' &&
          (failure.value?.kind !== 'unavailable' ||
            isQuietOver.value ||
            (!isCopyKept() && failedTries.value > 1))),
    ),

    hasUnsaved: () => status.value === 'gone' || (refreshDirty() && canSave()),

    baseline(hasServerCopy: boolean) {
      onServer = read()
      hasDraft = hasServerCopy
      isDirty.value = false
      status.value = hasServerCopy ? 'saved' : 'idle'
    },

    edited() {
      if (stopped) return
      refreshDirty()
      if (status.value === 'gone') return keepCopy()
      if (!isDirty.value || !canSave()) {
        clearTimer()
        clearFailure()
        if (!inFlight) settle()
        return
      }
      if (failure.value) keepCopy()
      else if (!inFlight) status.value = 'saving'
      if (!held && !inFlight) schedule(debounceMs)
    },

    async saveNow(writeOptions: WriteOptions = {}): Promise<boolean> {
      for (;;) {
        await inFlight
        if (stopped || held || status.value === 'gone') break
        refreshDirty()
        if (!isDirty.value || !canSave()) break
        await attempt(writeOptions)
        if (failure.value) break
      }
      return !isDirty.value && !failure.value && status.value !== 'gone'
    },

    async hold() {
      held = true
      clearTimer()
      await inFlight
    },
    resume(sendError: unknown) {
      held = false
      if (stopped) return
      const result = classifySaveError(sendError, isOnline())
      if (result.kind === 'offline' || result.kind === 'unavailable') onServer = undefined
      if (result.kind !== 'refused') fail(sendError)
      settle()
    },

    startOver() {
      held = false
      status.value = 'saving'
      clearFailure()
      onServer = undefined
      hasDraft = false
      return attempt({}, true)
    },

    stop() {
      if (stopped) return
      stopped = true
      held = false
      clearTimer()
      endQuiet()
      window.removeEventListener('online', onBackOnline)
      document.removeEventListener('visibilitychange', onVisible)
      live.delete(saver)
      options.onStopped?.()
    },
  }

  window.addEventListener('online', onBackOnline)
  document.addEventListener('visibilitychange', onVisible)
  live.add(saver)
  return saver
}
