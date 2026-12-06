import { expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'

import { TransportError } from '@/platform/transport'

import type { MediaSnapshot, PlatformSdk } from './platformSdk'
import type { AlternateMediaRoute } from './route'
import { usePlatformConnection } from './usePlatformConnection'

const mocks = vi.hoisted(() => ({ mutation: vi.fn(), loadSdk: vi.fn() }))
vi.mock('@/api', () => ({
  client: { mutation: mocks.mutation },
  api: { meet: { media: { enter: 'enter', renew: 'renew' } } },
}))
vi.mock('@/platform/session', () => ({
  useSession: () => ({ status: ref('authenticated') }),
}))
vi.mock('./platformSdk', () => ({ loadPlatformSdk: mocks.loadSdk }))

const route: AlternateMediaRoute = {
  backend: 'alternate',
  call: 'test-call',
  sdk_url: '/assets/meeting-sdk.mjs',
  end_to_end_encrypted: false,
  e2ee_pending: false,
  transport: 'relay-tcp',
  recording: false,
  transcription: false,
}

async function fixture() {
  class AuthorizationError extends Error {
    constructor(
      readonly code: string,
      message: string,
    ) {
      super(message)
    }
  }
  let snapshot: MediaSnapshot = {
    state: 'idle',
    participants: [],
    publications: [],
    remoteTracks: [],
    localTracks: {},
    visibleCameraLimit: 16,
  }
  const peer = { connection: 'remote-connection', subject: 'remote-participant' }
  let listener: (() => void) | undefined
  let recovery: ConstructorParameters<PlatformSdk['MeetingSession']>[0]['recovery'] | undefined
  const emit = (patch: Partial<MediaSnapshot>) => {
    snapshot = { ...snapshot, ...patch }
    listener?.()
  }
  mocks.mutation.mockReset()
  mocks.mutation.mockResolvedValueOnce({
    status: 'joined',
    route,
    signaling_url: 'wss://example.invalid/signal',
    grant: {
      token: 'fixture',
      project: 'project',
      room: 'room',
      session: 'session',
      incarnation: 1,
      protocol: 1,
    },
  })
  mocks.loadSdk.mockResolvedValue({
    AuthorizationError,
    MeetingSession: class {
      constructor(options: ConstructorParameters<PlatformSdk['MeetingSession']>[0]) {
        recovery = options.recovery
      }
      getSnapshot() {
        return snapshot
      }
      subscribe(callback: () => void) {
        listener = callback
        return () => {
          listener = undefined
        }
      }
      async join() {
        emit({ state: 'joined', participants: [peer] })
      }
      async leave() {}
    },
  })
  const scope = effectScope()
  const connection = scope.run(() => usePlatformConnection('test-room', route, vi.fn()))!
  await connection.enter()
  return { connection, emit, peer, recovery: recovery!, stop: () => scope.stop() }
}

it('keeps remote tiles visible until the replacement activation has a roster', async () => {
  const { connection, emit, peer, stop } = await fixture()
  try {
    emit({ state: 'closed', recovery: 'recovering', participants: [] })
    await Promise.resolve()

    expect(connection.state.value).toBe('joined')
    expect(connection.isRecovering.value).toBe(true)
    expect(connection.snapshot.value?.participants).toEqual([peer])

    const replacement = { ...peer, connection: 'replacement' }
    emit({ state: 'joined', recovery: 'media_pending', participants: [replacement] })
    expect(connection.snapshot.value?.participants).toEqual([replacement])
    expect(connection.isRecovering.value).toBe(false)
  } finally {
    stop()
  }
})

it('keeps an intermediary refusal retryable and forwards a typed authority denial', async () => {
  const { recovery, stop } = await fixture()
  try {
    const intermediary = new TransportError({
      type: 'RequestError',
      status: 403,
      message: 'Request failed',
    })
    mocks.mutation.mockRejectedValueOnce(intermediary)
    await expect(recovery.freshGrant()).rejects.toBe(intermediary)

    mocks.mutation.mockRejectedValueOnce(
      new TransportError({
        type: 'PermissionError',
        status: 403,
        message: 'Meeting access denied.',
      }),
    )
    await expect(recovery.freshGrant()).rejects.toMatchObject({ code: 'action_denied' })
  } finally {
    stop()
  }
})
