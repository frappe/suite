import { fromPartial } from '@total-typescript/shoehorn'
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
    sessionOptions: vi.fn(),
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
  api: {
    meet: {
      media: { enter: 'enter', renew: 'renew', leave: 'leave', status: 'status' },
      keys: { offer: 'offer', commit: 'commit', changes: 'changes' },
    },
  },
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

async function fixture(
  onJoin?: (emit: (patch: Partial<MediaSnapshot>) => void) => Promise<void>,
  admittedRoute = route,
) {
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
    route: admittedRoute,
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
        mocks.sessionOptions(options)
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
  const onRestart = vi.fn()
  const scope = effectScope()
  const connection = scope.run(() =>
    usePlatformConnection('test-room', Promise.resolve(route), vi.fn(), onRestart),
  )!
  await connection.enter()
  return { connection, emit, onRestart, peer, recovery: recovery!, stop: () => scope.stop() }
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

it('gives its place back when you leave before the server lets you in', async () => {
  const { connection, stop } = await fixture()
  await connection.leave(Promise.resolve())
  mocks.mutation.mockReset()
  let admit: (response: unknown) => void = () => {}
  mocks.mutation.mockReturnValueOnce(new Promise((resolve) => (admit = resolve)))
  const entering = connection.enter()
  await vi.waitFor(() => expect(mocks.mutation).toHaveBeenCalledOnce())
  const { connection_id } = mocks.mutation.mock.calls[0]![1]
  stop()
  admit({ status: 'joined', route: { ...route, call: 'next-call' } })
  await entering
  expect(mocks.mutation).toHaveBeenLastCalledWith(
    'leave',
    expect.objectContaining({ connection_id, call_id: 'next-call' }),
    expect.anything(),
  )
})

it.each(['joined', 'waiting'])('gives its place back when you go away once %s', async (status) => {
  let joins = 0
  const { connection, stop } = await fixture(() =>
    joins++ ? new Promise(() => {}) : Promise.resolve(),
  )
  const admission = await mocks.mutation.mock.results[0]!.value
  await connection.leave(Promise.resolve())
  mocks.mutation.mockReset()
  mocks.mutation.mockResolvedValueOnce({ ...admission, status })
  void connection.enter()
  await vi.waitFor(() => expect(joins === 2 || connection.state.value === 'waiting').toBe(true))
  const { connection_id } = mocks.mutation.mock.calls[0]![1]
  stop()
  await vi.waitFor(() =>
    expect(mocks.mutation).toHaveBeenLastCalledWith(
      'leave',
      expect.objectContaining({ connection_id, call_id: 'test-call' }),
      expect.anything(),
    ),
  )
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

it('reconnects where the renewed grant points when the call moves to another server', async () => {
  const { recovery, stop } = await fixture()
  const grant = {
    token: 'renewed',
    project: 'project',
    room: 'room',
    session: 'session',
    incarnation: 1,
    protocol: 1,
  }
  const signaling_url = 'wss://other.invalid/signal'
  try {
    mocks.mutation.mockResolvedValueOnce({ status: 'joined', route, signaling_url, grant })
    await expect(recovery.freshGrant()).resolves.toMatchObject({ token: 'renewed', signaling_url })

    mocks.mutation.mockResolvedValueOnce({
      status: 'joined',
      route,
      signaling_url,
      grant: { ...grant, session: 'another-session' },
    })
    await expect(recovery.freshGrant()).rejects.toMatchObject({ code: 'scope_mismatch' })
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

it('refuses an encrypted call in a browser that cannot encrypt before asking to enter', async () => {
  mocks.mutation.mockReset()
  const scope = effectScope()
  const encrypted = { ...route, end_to_end_encrypted: true }
  const connection = scope.run(() =>
    usePlatformConnection('test-room', Promise.resolve(encrypted), vi.fn()),
  )!
  await connection.enter()
  expect(connection.state.value).toBe('preview')
  expect(connection.error.value).toContain('Update your browser')
  expect(mocks.mutation).not.toHaveBeenCalled()
  scope.stop()
})

it('switches to encryption when the call it enters turns out to be encrypted', async () => {
  vi.stubGlobal('RTCRtpScriptTransform', class {})
  const { connection, stop } = await fixture(() => Promise.reject(new Error('stop here')), {
    ...route,
    end_to_end_encrypted: true,
  })
  try {
    expect(connection.route.value.end_to_end_encrypted).toBe(true)
    expect(mocks.sessionOptions.mock.calls.map(([options]) => options.videoCodec)).toEqual([
      undefined,
      'vp9',
    ])
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

it('joins again when a call ends to restart with encryption, and stays out when it just ends', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    for (const next_call_encrypted of [true, false]) {
      const { connection, emit, onRestart, stop } = await fixture()
      const localTracks = { mic: fromPartial<MediaStreamTrack>({}) }
      emit({ localTracks })
      await Promise.resolve()
      const calls: { action: string; call: string | null }[] = []
      mocks.mutation.mockImplementation(
        async (action: string, input: { call_id: string | null }) => {
          calls.push({ action, call: input.call_id })
          if (action === 'status')
            return calls.length < 2
              ? { status: 'ended', next_call_encrypted }
              : { status: 'waiting' }
          return { status: calls.length < 4 ? 'route_changed' : 'waiting', route }
        },
      )
      const error = Object.assign(new Error('ended'), { code: 'session_ended' })
      emit({ localTracks: {} })
      emit({ state: 'closed', error })
      await vi.advanceTimersByTimeAsync(3000)

      expect(calls[0]).toEqual({ action: 'status', call: 'test-call' })
      if (next_call_encrypted) {
        expect(onRestart).toHaveBeenCalledExactlyOnceWith(localTracks)
        expect(calls.slice(1, 4)).toEqual(Array(3).fill({ action: 'enter', call: null }))
        expect(connection.state.value).toBe('waiting')
      } else {
        expect(calls).toHaveLength(1)
        expect(connection.state.value).toBe('closed')
        expect(connection.closeCode.value).toBe('session_ended')
      }
      stop()
    }
  } finally {
    vi.useRealTimers()
  }
})

it('reports a call that closes while it waits for the first encryption key', async () => {
  vi.stubGlobal('RTCRtpScriptTransform', class {})
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const joining = fixture(
    async (emit) => {
      emit({ state: 'joined' })
      setTimeout(() => emit({ state: 'closed', error: new Error('dropped') }), 100)
    },
    { ...route, end_to_end_encrypted: true },
  )
  try {
    await vi.advanceTimersByTimeAsync(200)
    const { connection, stop } = await joining
    expect(connection.state.value).toBe('preview')
    expect(connection.error.value).not.toBe('')
    stop()
  } finally {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
