import type { Socket } from 'socket.io-client'

import { isUnknownRecord } from '../types'

interface GuestSession {
  guestId: string
  guestSessionToken: string
}

const RETRY_DELAY_MS = 5_000
const MAX_RETRIES = 4

export function createGuestRealtimeLifecycle({
  socket,
  meetingId,
  readSession,
  onError,
}: {
  socket: Socket | null
  meetingId: string
  readSession: () => GuestSession | null
  onError: (error: Error) => void
}) {
  let started = false
  let subscribed: GuestSession | null = null
  let retryTimeout: ReturnType<typeof setTimeout> | null = null
  let retries = 0

  const proofOf = (session: GuestSession) => ({
    guest_id: session.guestId,
    meeting_id: meetingId,
    guest_session_token: session.guestSessionToken,
  })

  function clearRetry() {
    if (retryTimeout) clearTimeout(retryTimeout)
    retryTimeout = null
  }

  function unsubscribe() {
    if (!socket || !subscribed) return
    socket.emit('guest_unsubscribe', proofOf(subscribed))
    subscribed = null
  }

  function stop() {
    unsubscribe()
    clearRetry()
    retries = 0
    if (started) socket?.off('connect', handleReconnect)
    started = false
  }

  function handleAcknowledgement(value: unknown) {
    if (!isUnknownRecord(value) || typeof value.ok !== 'boolean') {
      onError(new Error('Invalid guest subscription acknowledgement'))
      return
    }
    if (value.ok) {
      retries = 0
      return
    }
    if (['rejected', 'banned', 'expired'].includes(String(value.status))) {
      stop()
      return
    }
    const reason = typeof value.error === 'string' ? value.error : 'invalid_request'
    if (reason !== 'validation_failed') {
      onError(new Error(`Guest realtime subscription failed: ${reason}`))
      return
    }
    if (retries >= MAX_RETRIES) {
      onError(new Error('Could not verify your guest session. Please reconnect.'))
      return
    }
    retryTimeout ??= setTimeout(
      () => {
        retryTimeout = null
        subscribe()
      },
      RETRY_DELAY_MS * 2 ** retries++,
    )
  }

  function subscribe() {
    const session = readSession()
    if (!socket || !session) return
    clearRetry()
    if (
      subscribed &&
      (subscribed.guestId !== session.guestId ||
        subscribed.guestSessionToken !== session.guestSessionToken)
    )
      unsubscribe()
    subscribed = session
    socket.emit('guest_subscribe', proofOf(session), handleAcknowledgement)
  }

  function handleReconnect() {
    retries = 0
    subscribe()
  }

  function start() {
    if (!socket || started || !readSession()) return
    started = true
    socket.on('connect', handleReconnect)
    subscribe()
  }

  return { start, stop }
}
