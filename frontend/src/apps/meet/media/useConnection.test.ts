import {
  CallError,
  type CallEvents,
  type CallOptions,
  type JoinOptions,
  type MediaHealth,
} from '@frappe/finch'
import { afterEach, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'

import { TransportError } from '@/platform/transport'

import { callSnapshot, person } from './callFixtures'
import type { CallRoute } from './route'
import type { CallSnapshot } from './sdk'
import { useConnection } from './useConnection'

const mocks = vi.hoisted(() => {
  const scope = { setTag: vi.fn(), setContext: vi.fn() }
  return {
    mutation: vi.fn(),
    loadSdk: vi.fn(),
    callOptions: vi.fn(),
    disableMic: vi.fn(),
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
      media: {
        enter: 'enter',
        renew: 'renew',
        leave: 'leave',
        status: 'status',
        control: 'control',
      },
      keys: { offer: 'offer', commit: 'commit', changes: 'changes' },
    },
  },
}))
vi.mock('@/platform/session', () => ({
  useSession: () => ({ status: ref('authenticated') }),
}))
vi.mock('./sdk', async (original) => ({
  ...(await original<typeof import('./sdk')>()),
  loadSdk: mocks.loadSdk,
}))

const route: CallRoute = {
  call: 'test-call',
  end_to_end_encrypted: false,
  e2ee_pending: false,
  transport: 'relay-tcp',
  recording: false,
  transcription: false,
  captions: false,
}

async function fixture(
  onJoin?: (emit: (patch: Partial<CallSnapshot>) => void) => Promise<void>,
  admittedRoute = route,
) {
  let snapshot = callSnapshot({ status: 'idle' })
  let health: MediaHealth[] = []
  let getGrant: JoinOptions['getGrant'] | undefined
  const peer = person('remote-connection', { userId: 'remote-participant' })
  const listeners = new Set<() => void>()
  const onEnded = new Set<(event: CallEvents['ended']) => void>()
  const emit = (patch: Partial<CallSnapshot>, nextHealth = health) => {
    snapshot = { ...snapshot, ...patch }
    health = nextHealth
    for (const listener of listeners) listener()
    if (patch.status !== 'ended') return
    for (const listener of onEnded) listener({ reason: 'connection_lost', error: snapshot.error })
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
    CallError,
    Call: class {
      constructor(options: CallOptions) {
        mocks.callOptions(options)
      }
      get snapshot() {
        return snapshot
      }
      diagnostics = { health: () => health }
      mic = { disable: mocks.disableMic }
      subscribe(listener: () => void) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      }
      on(event: string, listener: (event: CallEvents['ended']) => void) {
        if (event !== 'ended') return () => {}
        onEnded.add(listener)
        return () => onEnded.delete(listener)
      }
      async join(options: JoinOptions) {
        getGrant = options.getGrant
        if (onJoin) await onJoin(emit)
        else emit({ status: 'joined', participants: [peer] })
      }
      async leave() {}
    },
  })
  const reloadRoute = vi.fn()
  const onRestart = vi.fn()
  const scope = effectScope()
  const connection = scope.run(() =>
    useConnection('test-room', Promise.resolve(route), reloadRoute, onRestart),
  )!
  await connection.enter()
  return {
    connection,
    emit,
    onRestart,
    reloadRoute,
    peer,
    renew: () => getGrant!({ reason: 'renew', clientId: '', signal: new AbortController().signal }),
    stop: () => scope.stop(),
  }
}

afterEach(() => {
  vi.clearAllMocks()
})

it('keeps the meeting open while the call reconnects', async () => {
  const { connection, emit, peer, stop } = await fixture()
  try {
    emit({ status: 'reconnecting' })
    await Promise.resolve()

    expect(connection.state.value).toBe('joined')
    expect(connection.isRecovering.value).toBe(true)
    expect(connection.snapshot.value?.participants).toEqual([peer])

    const replacement = { ...peer, id: 'replacement' }
    emit({ status: 'joined', participants: [replacement] })
    expect(connection.snapshot.value?.participants).toEqual([replacement])
    expect(connection.isRecovering.value).toBe(false)
  } finally {
    stop()
  }
})

it('updates who is waiting as soon as a host lets someone in', async () => {
  const { connection, stop } = await fixture()
  const waiting = [{ user_id: 'ana', full_name: 'Ana', is_guest: true }]
  let admitted = false
  mocks.mutation.mockImplementation(async (action: string) => {
    if (action === 'control') admitted = true
    return { status: 'joined', role: 'host', waiting: admitted ? [] : waiting }
  })
  try {
    await vi.waitFor(() => expect(connection.callState.value?.waiting).toEqual(waiting))
    await connection.control('admit', 'ana')
    await vi.waitFor(() => expect(connection.callState.value?.waiting).toEqual([]))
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
  const { renew, stop } = await fixture()
  try {
    const intermediary = new TransportError({
      type: 'RequestError',
      status: 403,
      message: 'Request failed',
    })
    mocks.mutation.mockRejectedValueOnce(intermediary)
    await expect(renew()).rejects.toBe(intermediary)

    mocks.mutation.mockRejectedValueOnce(
      new TransportError({
        type: 'PermissionError',
        status: 403,
        message: 'Meeting access denied.',
      }),
    )
    await expect(renew()).rejects.toMatchObject({ code: 'access_denied' })
  } finally {
    stop()
  }
})

it('reconnects where the renewed grant points when the call moves to another server', async () => {
  const { renew, stop } = await fixture()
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
    await expect(renew()).resolves.toMatchObject({ token: 'renewed', signaling_url })
  } finally {
    stop()
  }
})

it('reports failed joins to Sentry with flock backend context and records join/health telemetry', async () => {
  const joinError = new CallError('relay_unavailable', 'Relay unavailable', {
    detail: 'turn_unavailable',
  })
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
    emit({}, [{ participantId: 'p1', source: 'mic', state: 'degraded', attempts: 1 }])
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
    useConnection('test-room', Promise.resolve(encrypted), vi.fn(), vi.fn()),
  )!
  await connection.enter()
  expect(connection.state.value).toBe('preview')
  expect(connection.error.value).toContain('Update your browser')
  expect(mocks.mutation).not.toHaveBeenCalled()
  scope.stop()
})

it('joins the encrypted call that replaced the one it saw before joining', async () => {
  vi.stubGlobal('RTCRtpScriptTransform', class {})
  const { connection, stop } = await fixture(() => Promise.reject(new Error('stop here')), {
    ...route,
    call: 'restarted-call',
    end_to_end_encrypted: true,
  })
  try {
    expect(connection.route.value.end_to_end_encrypted).toBe(true)
    expect(mocks.callOptions.mock.calls.map(([options]) => options.videoCodec)).toEqual([
      undefined,
      'vp9',
    ])
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

it.each([
  { next_call_encrypted: true, state: 'waiting' },
  { next_call_encrypted: false, state: 'closed' },
])('$state after a call ends: $next_call_encrypted', async ({ state, ...ended }) => {
  vi.stubGlobal('RTCRtpScriptTransform', class {})
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const { connection, emit, onRestart, stop } = await fixture()
  try {
    const on = { enabled: true, pending: false }
    const off = { enabled: false, pending: false }
    emit({ mic: { ...on, muted: false }, camera: off })
    await Promise.resolve()
    mocks.mutation
      .mockResolvedValueOnce({ status: 'ended', ...ended })
      .mockResolvedValueOnce({ status: 'route_changed' })
      .mockResolvedValue({ status: 'waiting', route: { ...route, end_to_end_encrypted: true } })
    const error = new CallError('session_ended', 'ended')
    emit({ mic: { ...off, muted: true }, status: 'ended', error })
    await vi.advanceTimersByTimeAsync(1500)

    expect(connection.state.value).toBe(state)
    expect(onRestart.mock.calls).toEqual(
      ended.next_call_encrypted ? [[{ mic: true, camera: false }]] : [],
    )
  } finally {
    stop()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

it('joins without a second click while the previous call is still ending', async () => {
  const { connection, stop } = await fixture()
  await connection.leave(Promise.resolve())
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    mocks.mutation
      .mockResolvedValueOnce({ status: 'route_changed' })
      .mockResolvedValue({ status: 'waiting', route })
    void connection.enter()
    await vi.advanceTimersByTimeAsync(1000)

    expect(connection.state.value).toBe('waiting')
  } finally {
    stop()
    vi.useRealTimers()
  }
})

it('asks again before joining a new call when the one a guest waited for has ended', async () => {
  const { connection, reloadRoute, stop } = await fixture()
  await connection.leave(Promise.resolve())
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    mocks.mutation
      .mockResolvedValueOnce({ status: 'waiting', route })
      .mockResolvedValueOnce({ status: 'approved' })
      .mockResolvedValueOnce({ status: 'route_changed' })
      .mockResolvedValue({ status: 'waiting', route })
    await connection.enter()
    expect(connection.state.value).toBe('waiting')
    await vi.advanceTimersByTimeAsync(10000)

    expect(reloadRoute).toHaveBeenCalledOnce()
    expect(connection.state.value).not.toBe('waiting')
  } finally {
    stop()
    vi.useRealTimers()
  }
})

it('reports a call that closes while it waits for the first encryption key', async () => {
  vi.stubGlobal('RTCRtpScriptTransform', class {})
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const joining = fixture(
    async (emit) => {
      emit({ status: 'joined' })
      setTimeout(
        () => emit({ status: 'ended', error: new CallError('connection_lost', 'dropped') }),
        100,
      )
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

it('turns the microphone off once per host mute, trying again when that fails', async () => {
  const { connection, stop } = await fixture()
  const muted = (mute: string) =>
    mocks.mutation.mockResolvedValue({ status: 'joined', route, role: 'member', mute })
  try {
    muted('first')
    mocks.disableMic.mockRejectedValueOnce(new Error('Not connected'))
    await connection.refreshStatus()
    await connection.refreshStatus()
    await connection.refreshStatus()
    expect(mocks.disableMic).toHaveBeenCalledTimes(2)

    muted('second')
    await connection.refreshStatus()
    expect(mocks.disableMic).toHaveBeenCalledTimes(3)
  } finally {
    stop()
  }
})

it('applies a host mute again after a reload only while the person has not unmuted', async () => {
  const reload = async () => {
    const page = await fixture()
    mocks.disableMic.mockClear()
    mocks.mutation.mockResolvedValue({ status: 'joined', route, role: 'member', mute: 'first' })
    await page.connection.refreshStatus()
    return page
  }
  const pages = [await reload()]
  try {
    expect(mocks.disableMic).toHaveBeenCalledOnce()

    pages.push(await reload())
    expect(mocks.disableMic).toHaveBeenCalledOnce()

    pages[1].connection.endHostMute()
    pages.push(await reload())
    expect(mocks.disableMic).not.toHaveBeenCalled()
  } finally {
    for (const page of pages) page.stop()
  }
})
