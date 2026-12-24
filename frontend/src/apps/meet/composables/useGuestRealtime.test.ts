import { fromPartial } from '@total-typescript/shoehorn'
import type { Socket } from 'socket.io-client'
import { describe, expect, it, vi } from 'vitest'

import { createGuestRealtimeLifecycle } from './useGuestRealtime'

const session = { guestId: 'guest_private', guestSessionToken: 'private-proof' }

function createSocket() {
  const listeners = new Map<string, (...args: unknown[]) => void>()
  const emit = vi.fn()
  return {
    listeners,
    socket: fromPartial<Socket>({
      on: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
        listeners.set(event, listener)
      }),
      off: vi.fn((event: string) => listeners.delete(event)),
      emit,
    }),
    emit,
  }
}

function createLifecycle(socket: Socket, readSession: () => typeof session | null = () => session) {
  const onError = vi.fn()
  return {
    onError,
    lifecycle: createGuestRealtimeLifecycle({ socket, meetingId: 'room-1', readSession, onError }),
  }
}

describe('guest realtime lifecycle', () => {
  it('subscribes a guest once with private proof and resubscribes on reconnect', () => {
    const { socket, emit, listeners } = createSocket()
    const { lifecycle } = createLifecycle(socket)

    lifecycle.start()
    lifecycle.start()
    expect(emit).toHaveBeenCalledExactlyOnceWith(
      'guest_subscribe',
      {
        guest_id: 'guest_private',
        meeting_id: 'room-1',
        guest_session_token: 'private-proof',
      },
      expect.any(Function),
    )
    listeners.get('connect')?.()
    expect(emit).toHaveBeenCalledTimes(2)
  })

  it.each(['rejected', 'banned', 'expired'] as const)(
    'handles terminal %s status and unsubscribes',
    (status) => {
      const { socket, emit } = createSocket()
      const { lifecycle, onError } = createLifecycle(socket)
      lifecycle.start()

      const acknowledge = fromPartial<(response: unknown) => void>(emit.mock.calls[0][2])
      acknowledge({ ok: false, error: 'unauthorized', status })

      expect(onError).not.toHaveBeenCalled()
      expect(emit).toHaveBeenLastCalledWith('guest_unsubscribe', {
        guest_id: 'guest_private',
        meeting_id: 'room-1',
        guest_session_token: 'private-proof',
      })
    },
  )

  it('surfaces invalid request acknowledgement failures', () => {
    const { socket, emit } = createSocket()
    const { lifecycle, onError } = createLifecycle(socket)
    lifecycle.start()

    const acknowledge = fromPartial<(response: unknown) => void>(emit.mock.calls[0][2])
    acknowledge({ ok: false, error: 'invalid_request' })

    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('invalid_request') }),
    )
  })

  it('retries transient validation failures without terminating the guest', async () => {
    vi.useFakeTimers()
    try {
      const { socket, emit } = createSocket()
      const { lifecycle, onError } = createLifecycle(socket)
      lifecycle.start()

      const acknowledge = fromPartial<(response: unknown) => void>(emit.mock.calls[0][2])
      acknowledge({ ok: false, error: 'validation_failed' })

      expect(onError).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(5_000)
      expect(emit).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('cancels a pending validation retry when stopped', async () => {
    vi.useFakeTimers()
    try {
      const { socket, emit } = createSocket()
      const { lifecycle } = createLifecycle(socket)
      lifecycle.start()

      const acknowledge = fromPartial<(response: unknown) => void>(emit.mock.calls[0][2])
      acknowledge({ ok: false, error: 'validation_failed' })
      lifecycle.stop()
      await vi.advanceTimersByTimeAsync(5_000)

      expect(emit.mock.calls.filter(([event]) => event === 'guest_subscribe')).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('surfaces validation failure after bounded exponential retries', async () => {
    vi.useFakeTimers()
    try {
      const { socket, emit } = createSocket()
      const { lifecycle, onError } = createLifecycle(socket)
      lifecycle.start()

      for (const delay of [5_000, 10_000, 20_000, 40_000]) {
        const acknowledge = fromPartial<(response: unknown) => void>(emit.mock.calls.at(-1)?.[2])
        acknowledge({ ok: false, error: 'validation_failed' })
        await vi.advanceTimersByTimeAsync(delay)
      }
      const acknowledge = fromPartial<(response: unknown) => void>(emit.mock.calls.at(-1)?.[2])
      acknowledge({ ok: false, error: 'validation_failed' })

      expect(onError).toHaveBeenCalledOnce()
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Could not verify your guest session. Please reconnect.',
        }),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('uses the cached session to unsubscribe after storage is cleared', () => {
    const { socket, emit } = createSocket()
    let storedSession: typeof session | null = session
    const { lifecycle } = createLifecycle(socket, () => storedSession)
    lifecycle.start()
    storedSession = null

    lifecycle.stop()

    expect(emit).toHaveBeenLastCalledWith('guest_unsubscribe', {
      guest_id: 'guest_private',
      meeting_id: 'room-1',
      guest_session_token: 'private-proof',
    })
    expect(socket.off).toHaveBeenCalledOnce()
  })
})
