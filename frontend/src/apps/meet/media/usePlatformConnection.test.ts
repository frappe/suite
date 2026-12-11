import { afterEach, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'

import { TransportError } from '@/platform/transport'

import type { MediaSnapshot, PlatformSdk } from './platformSdk'
import type { AlternateMediaRoute } from './route'
import { usePlatformConnection } from './usePlatformConnection'

const mocks = vi.hoisted(() => {
  const scope = { setTag: vi.fn(), setContext: vi.fn() }
  return {
    mutation: vi.fn(),
    loadSdk: vi.fn(),
    scope,
    sentry: {
      withScope: vi.fn((cb: (s: typeof scope) => void) => cb(scope)),
      captureException: vi.fn(),
      addBreadcrumb: vi.fn(),
      setContext: vi.fn(),
    },
  }
})
vi.mock('@sentry/vue', () => mocks.sentry)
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
  end_to_end_encrypted: false,
  e2ee_pending: false,
  transport: 'relay-tcp',
  recording: false,
  transcription: false,
  captions: false,
}

async function fixture(onJoin?: (emit: (patch: Partial<MediaSnapshot>) => void) => Promise<void>) {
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
        if (onJoin) await onJoin(emit)
        else emit({ state: 'joined', participants: [peer] })
      }
      async leave() {}
    },
  })
  const scope = effectScope()
  const connection = scope.run(() => usePlatformConnection('test-room', route, vi.fn()))!
  await connection.enter()
  return { connection, emit, peer, recovery: recovery!, stop: () => scope.stop() }
}

afterEach(() => {
  vi.clearAllMocks()
})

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

it('reports failed joins to Sentry with flock backend context and records join/health telemetry', async () => {
  const joinError = Object.assign(new Error('Relay unavailable'), { code: 'turn_unavailable' })
  const failed = await fixture(async (emit) => {
    emit({ error: joinError })
    throw joinError
  })
  try {
    expect(mocks.sentry.captureException).toHaveBeenCalledTimes(1)
    expect(mocks.sentry.captureException).toHaveBeenCalledWith(joinError)
    expect(mocks.scope.setTag).toHaveBeenCalledWith('backend', 'flock')
    expect(mocks.scope.setTag).toHaveBeenCalledWith('meet.error_code', 'turn_unavailable')
  } finally {
    failed.stop()
  }

  const { emit, stop } = await fixture()
  try {
    expect(mocks.sentry.setContext).toHaveBeenCalledWith(
      'meet',
      expect.objectContaining({ backend: 'flock', joinTimeMs: expect.any(Number) }),
    )
    emit({ mediaHealth: [{ id: 'p1', state: 'degraded', attempts: 1 }] })
    expect(mocks.sentry.addBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'meet.telemetry',
        message: 'media_health',
        level: 'warning',
        data: expect.objectContaining({ backend: 'flock', degraded: 1, attempts: 1 }),
      }),
    )
  } finally {
    stop()
  }
})
