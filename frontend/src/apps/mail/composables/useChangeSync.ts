import { useEventListener } from '@vueuse/core'
import type { Socket } from 'socket.io-client'
import { inject, onScopeDispose, provide, type InjectionKey } from 'vue'

import { api, client } from '@/api'
import { onNotificationOpened } from '@/platform/pwa'

const SYNC_INTERVAL = 15_000
const MAX_SYNC_INTERVAL = 5 * 60_000
const SYNC_TIMEOUT = 30_000

export function useChangeSync(socket: Socket, serverUnavailable: () => boolean) {
  let inFlight: Promise<void> | undefined
  let failures = 0
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const stopped = () => disposed || serverUnavailable()
  const hear = (event: string, ...args: unknown[]) =>
    socket.listeners(event).forEach((listener) => listener(...args))
  const scheduleNext = () => {
    clearTimeout(timer)
    if (stopped()) return
    timer = setTimeout(sync, Math.min(SYNC_INTERVAL * 2 ** failures, MAX_SYNC_INTERVAL))
  }
  function sync(): Promise<void> {
    if (inFlight) return inFlight
    if (stopped()) return Promise.resolve()
    if (document.visibilityState !== 'visible' || !navigator.onLine) {
      scheduleNext()
      return Promise.resolve()
    }
    if (!socket.active) socket.connect()
    const heardLive = socket.connected
    const timeout = new AbortController()
    const giveUp = setTimeout(() => timeout.abort(), SYNC_TIMEOUT)
    inFlight = client
      .mutation(api.mail.changes.sync, undefined, {
        queued: false,
        silent: true,
        signal: timeout.signal,
      })
      .then((found) => {
        failures = found.failed ? failures + 1 : 0
        if (heardLive && socket.connected) return
        if (found.new_mail_in.length) hear('new_mail_created', found.new_mail_in)
        if (found.changed) hear('mail_changed')
      })
      .catch(() => {
        failures += 1
      })
      .finally(() => {
        clearTimeout(giveUp)
        inFlight = undefined
        scheduleNext()
      })
    return inFlight
  }
  const syncUnlessFailing = () => {
    if (!failures) void sync()
  }

  void sync()
  useEventListener(document, 'visibilitychange', syncUnlessFailing)
  useEventListener(window, 'online', syncUnlessFailing)
  socket.io.on('reconnect', syncUnlessFailing)
  const stopFollowingTaps = onNotificationOpened(() => hear('mail_changed'))
  onScopeDispose(() => {
    disposed = true
    clearTimeout(timer)
    socket.io.off('reconnect', syncUnlessFailing)
    stopFollowingTaps()
  })
  return sync
}

const changeSyncKey: InjectionKey<() => Promise<void>> = Symbol('mailChangeSync')

export const provideChangeSync = (sync: () => Promise<void>) => provide(changeSyncKey, sync)

export const useSyncNow = () => inject(changeSyncKey, () => Promise.resolve())
