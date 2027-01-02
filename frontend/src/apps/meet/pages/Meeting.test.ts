import { CallError } from '@frappe/finch'
import { fromPartial } from '@total-typescript/shoehorn'
import { toast } from 'frappe-ui'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { createApp, nextTick, ref, shallowRef, type Ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'

import { useConnectionState } from '../composables/useConnectionState'
import { autoHideToolbar, setSelectedCameraId } from '../data/mediaPreferences'
import { presenceToastsEnabled } from '../data/notificationPreferences'
import { callSnapshot, person } from '../media/callFixtures'
import type { CallSnapshot } from '../media/sdk'
import Meeting from './Meeting.vue'

interface ShareState {
  share: Ref<{ name: string } | null> | null
  canShare: Ref<boolean> | null
  leave: ReturnType<typeof vi.fn>
}

const shareState: ShareState = vi.hoisted(() => ({
  share: null,
  canShare: null,
  leave: vi.fn(async () => {}),
}))

interface GuestState {
  proof: { guest_id: string; guest_session_token: string } | null
  listeners: Map<string, (...args: unknown[]) => void>
  emit: ReturnType<typeof vi.fn>
  socket: {
    on: ReturnType<typeof vi.fn>
    off: ReturnType<typeof vi.fn>
    emit: ReturnType<typeof vi.fn>
  }
}

const guest: GuestState = vi.hoisted(() => {
  const listeners = new Map<string, (...args: unknown[]) => void>()
  const emit = vi.fn()
  return {
    proof: null,
    listeners,
    emit,
    socket: {
      on: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
        listeners.set(event, listener)
      }),
      off: vi.fn((event: string) => {
        listeners.delete(event)
      }),
      emit,
    },
  }
})
const connection: {
  initial: string
  enter: ReturnType<typeof vi.fn>
  leave: ReturnType<typeof vi.fn>
  push: ReturnType<typeof vi.fn>
  state: Ref<string> | null
  snapshot: Ref<CallSnapshot | undefined> | null
  callState: Ref<unknown> | null
  setSource: ReturnType<typeof vi.fn>
  call: object
} = vi.hoisted(() => {
  const setSource = vi.fn(async (_source: string, _on: boolean, _device?: string) => {})
  const input = (source: string) => {
    let device: string | undefined
    return {
      setDevice: async (id?: string) => void (device = id),
      enable: () => setSource(source, true, device),
      disable: () => setSource(source, false),
    }
  }
  return {
    initial: 'joined',
    enter: vi.fn(),
    leave: vi.fn(async () => {}),
    push: vi.fn(async () => {}),
    state: null,
    snapshot: null,
    callState: null,
    setSource,
    call: {
      on: () => () => {},
      diagnostics: { health: () => [], inboundStats: async () => [] },
      advanced: { publications: () => [], setLayerDemand: async () => {} },
      mic: input('mic'),
      camera: input('camera'),
      speaker: { setDevice: async () => {} },
    },
  }
})
const chimePlayer = vi.hoisted(() => ({ play: vi.fn() }))
const empty = vi.hoisted(() => ({ inheritAttrs: false, setup: () => () => null }))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    Avatar: empty,
    Breadcrumbs: empty,
    Button: {
      inheritAttrs: false,
      props: ['label'],
      emits: ['click'],
      setup:
        (
          props: { label?: string },
          { attrs, emit }: { attrs: object; emit: (e: 'click') => void },
        ) =>
        () =>
          h('button', { ...attrs, onClick: () => emit('click') }, props.label),
    },
    Dialog: {
      props: ['open', 'title'],
      setup: (props: { open?: boolean; title?: string }) => () =>
        props.open ? h('div', { role: 'dialog' }, props.title) : null,
    },
    usePageMeta: vi.fn(),
    toast: Object.assign(vi.fn(), {
      error: vi.fn(),
      success: vi.fn(),
      info: vi.fn(),
      dismiss: vi.fn(),
      loading: vi.fn(),
    }),
  }
})
vi.mock('@/api', () => ({
  api: { meet: { rooms: { preview: {} }, chat: { history: {} } } },
  client: { mutation: vi.fn() },
  useQuery: () => ({ data: { title: 'Weekly' } }),
}))
vi.mock('@/platform/feedback', () => ({ confirm: vi.fn(async () => true) }))
vi.mock('vue-router', () => ({
  onBeforeRouteLeave: vi.fn(),
  useRouter: () => ({ push: connection.push }),
}))
vi.mock('@/platform/session', async () => {
  const { ref } = await import('vue')
  return {
    getCookieSessionUser: () => 'me@example.com',
    useSession: () => ({
      status: ref('authenticated'),
      user: ref({ fullName: 'Me' }),
      onLogout: () => {},
    }),
  }
})
vi.mock('../composables/useContentShare', () => {
  shareState.share = ref(null)
  shareState.canShare = ref(false)
  return {
    provideContentShare: () => ({
      share: shareState.share,
      canShare: shareState.canShare,
      leave: shareState.leave,
    }),
  }
})
vi.mock('../media/useConnection', () => ({
  useConnection: () => ({
    client: shallowRef(connection.call),
    snapshot: (connection.snapshot = shallowRef()),
    encryption: shallowRef(undefined),
    state: (connection.state = ref(connection.initial)),
    error: ref(''),
    closeCode: ref(''),
    route: ref({
      call: 'call-1',
      transport: 'direct-or-relay',
      end_to_end_encrypted: false,
      captions: false,
      recording: false,
      transcription: false,
    }),
    routeLoaded: Promise.resolve(),
    callState: (connection.callState = shallowRef()),
    chatAccess: shallowRef(undefined),
    chatParams: () => undefined,
    guestName: ref(''),
    enter: connection.enter,
    control: vi.fn(),
    endHostMute: vi.fn(),
    refreshStatus: vi.fn(),
    leave: connection.leave,
    isRecovering: ref(false),
    guestProof: () => guest.proof,
  }),
}))
vi.mock('../chimes/chimePlayer', () => ({
  createChimePlayer: () => ({ play: chimePlayer.play, close: vi.fn() }),
}))
vi.mock('../socket', () => ({ useSocket: () => guest.socket }))
vi.mock('./Home.vue', () => ({ default: empty }))
vi.mock('../components/LobbyOverlay.vue', () => ({ default: empty }))
vi.mock('../components/MeetingLayout.vue', () => ({ default: empty }))
vi.mock('../components/MeetingPictureInPicture.vue', () => ({ default: empty }))
vi.mock('../components/MeetingPreview.vue', () => ({ default: empty }))
vi.mock('../components/MeetingToolbar.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      inheritAttrs: false,
      emits: ['visibility-change', 'end-call'],
      setup:
        (_props: unknown, { emit }: { emit: (event: string, value?: boolean) => void }) =>
        () =>
          h('div', { 'data-toolbar': '' }, [
            h(
              'button',
              { 'data-hide-toolbar': '', onClick: () => emit('visibility-change', false) },
              'Hide toolbar',
            ),
            h(
              'button',
              { 'data-show-toolbar': '', onClick: () => emit('visibility-change', true) },
              'Show toolbar',
            ),
            h('button', { 'data-end-call': '', onClick: () => emit('end-call') }, 'End call'),
          ]),
    },
  }
})

let app: ReturnType<typeof createApp> | null = null
let host: HTMLElement | null = null

beforeEach(() => {
  autoHideToolbar.value = false
  shareState.share!.value = null
  shareState.canShare!.value = false
  guest.proof = null
  guest.listeners.clear()
  guest.emit.mockClear()
  guest.socket.on.mockClear()
  guest.socket.off.mockClear()
  connection.initial = 'joined'
  connection.enter.mockClear()
  connection.push.mockClear()
})

afterEach(() => {
  app?.unmount()
  app = null
  host?.remove()
  host = null
  autoHideToolbar.value = false
})

function mountMeeting(justCreated = '') {
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(Meeting, {
    meetingId: 'room-1',
    route: Promise.resolve(fromPartial({ call: 'call-1' })),
  })
  const pinia = createPinia()
  app.use(pinia)
  useConnectionState(pinia).justCreated = justCreated
  app.mount(host)
  return host
}

function header(root: HTMLElement) {
  const wrapper = root.querySelector('[data-meeting-component] > div')
  if (!(wrapper instanceof HTMLElement)) throw new Error('The meeting header is missing')
  return wrapper
}

async function settle() {
  for (let tick = 0; tick < 3; tick++) await nextTick()
}

it('joins a meeting you just created without the preview step', async () => {
  connection.initial = 'preview'
  mountMeeting('another-room')
  await settle()
  expect(connection.enter).not.toHaveBeenCalled()
  app?.unmount()
  const root = mountMeeting('room-1')
  expect(root.querySelector('[data-toolbar]')).not.toBeNull()
  await vi.waitFor(() => expect(connection.enter).toHaveBeenCalledOnce())
})

it('forgets the meeting you just created when you go away before it opens', () => {
  mountMeeting('room-1')
  const state = useConnectionState()
  expect(state.justCreated).toBe('room-1')
  void fromPartial<() => boolean>(vi.mocked(onBeforeRouteLeave).mock.lastCall![0])()
  expect(state.justCreated).toBe('')
})

it('joins with the microphone and camera you wanted, however long they take to open', async () => {
  connection.initial = 'preview'
  const stop = vi.fn()
  vi.stubGlobal('MediaStream', vi.fn())
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia: ({ audio }: MediaStreamConstraints) =>
        audio ? new Promise(() => {}) : Promise.resolve({ getTracks: () => [{ stop }] }),
    },
  })
  connection.setSource.mockImplementation(async (source: string) => {
    if (source === 'camera' && !stop.mock.calls.length) throw new Error('The camera is in use')
  })
  try {
    mountMeeting('room-1')
    await vi.waitFor(() => expect(connection.enter).toHaveBeenCalledOnce())
    await settle()
    connection.state!.value = 'joined'
    await connection.enter.mock.calls[0]![0].onJoined()
    expect(connection.setSource.mock.calls.map(([source, on]) => [source, on])).toEqual([
      ['mic', true],
      ['camera', true],
      ['camera', true],
    ])
  } finally {
    vi.unstubAllGlobals()
  }
})

describe('opening the camera', () => {
  const missing = () => Object.assign(new Error('Missing'), { name: 'OverconstrainedError' })

  beforeEach(() => {
    connection.initial = 'preview'
    connection.setSource.mockReset()
    vi.mocked(toast.error).mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('MediaStream', vi.fn())
  })
  afterEach(() => {
    setSelectedCameraId('')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  function stubCapture(openCamera: (video: MediaStreamConstraints['video']) => Promise<unknown>) {
    const getUserMedia = ({ audio, video }: MediaStreamConstraints) =>
      audio ? new Promise(() => {}) : openCamera(video)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
  }

  it('uses the default camera, before and in the call, when the saved one is gone', async () => {
    setSelectedCameraId('unplugged')
    const stream = { getTracks: vi.fn(() => [{ stop: vi.fn() }]) }
    stubCapture(async (video) => {
      if (JSON.stringify(video).includes('unplugged')) throw missing()
      return stream
    })
    let isPublished = false
    connection.setSource.mockImplementation(async (source: string, on: boolean, id?: string) => {
      if (source !== 'camera' || !on) return
      if (id === 'unplugged')
        throw new CallError('device_not_found', 'Missing', { detail: 'OverconstrainedError' })
      isPublished = true
    })
    mountMeeting('room-1')
    await vi.waitFor(() => expect(stream.getTracks).toHaveBeenCalled())
    await vi.waitFor(() => expect(connection.enter).toHaveBeenCalled())
    await settle()
    connection.state!.value = 'joined'
    await connection.enter.mock.lastCall![0].onJoined()

    expect(isPublished).toBe(true)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it.each([
    ['NotAllowedError', 'Camera access is blocked. Allow it in your browser and system settings.'],
    ['NotReadableError', 'Could not start the camera. Another app may be using it.'],
    ['NotFoundError', 'No camera found.'],
    ['AbortError', 'Could not open the camera.'],
  ])('explains a %s', async (name, message) => {
    stubCapture(() => Promise.reject(new DOMException('', name)))
    mountMeeting()
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(message))
  })
})

it('shows the call while it connects, and the preview again when that fails', async () => {
  connection.initial = 'connecting'
  const root = mountMeeting()
  expect(root.querySelector('[data-toolbar]')).not.toBeNull()
  connection.state!.value = 'preview'
  await settle()
  expect(root.querySelector('[data-toolbar]')).toBeNull()
})

it('goes back to Meet before the server confirms you left', async () => {
  connection.leave.mockImplementationOnce(() => {
    connection.state!.value = 'preview'
    return new Promise(() => {})
  })
  const root = mountMeeting()
  await settle()
  root.querySelector<HTMLButtonElement>('[data-end-call]')!.click()
  await vi.waitFor(() => expect(connection.push).toHaveBeenCalledWith({ name: 'meet-home' }))
  await settle()
  expect(connection.leave).toHaveBeenCalledOnce()
  expect(root.querySelector('[data-toolbar]')).not.toBeNull()
})

describe('the meeting header in focus mode', () => {
  it('follows the toolbar visibility once a content share takes focus', async () => {
    const root = mountMeeting()
    await settle()
    expect(header(root).classList.contains('h-11')).toBe(true)

    root.querySelector<HTMLButtonElement>('[data-hide-toolbar]')!.click()
    await settle()
    expect(header(root).classList.contains('h-11')).toBe(true)

    shareState.share!.value = { name: 'share-1' }
    await settle()
    expect(header(root).classList.contains('h-0')).toBe(true)

    root.querySelector<HTMLButtonElement>('[data-show-toolbar]')!.click()
    await settle()
    expect(header(root).classList.contains('h-11')).toBe(true)
  })

  it('shows the header again when the call leaves the stage while the toolbar is hidden', async () => {
    const root = mountMeeting()
    await settle()
    autoHideToolbar.value = true
    await settle()
    root.querySelector<HTMLButtonElement>('[data-hide-toolbar]')!.click()
    await settle()
    expect(header(root).classList.contains('h-0')).toBe(true)

    connection.state!.value = 'closed'
    await settle()

    expect(header(root).classList.contains('h-11')).toBe(true)
  })
})

describe('guests on the alternate media backend', () => {
  it('subscribe to content share events, resubscribe on reconnect, and unsubscribe on leave', async () => {
    guest.proof = { guest_id: 'guest-1', guest_session_token: 'proof-1' }
    const root = mountMeeting()
    await settle()

    expect(guest.emit).toHaveBeenNthCalledWith(
      1,
      'guest_subscribe',
      { guest_id: 'guest-1', meeting_id: 'room-1', guest_session_token: 'proof-1' },
      expect.any(Function),
    )
    guest.emit.mockClear()
    guest.listeners.get('connect')?.()
    expect(guest.emit).toHaveBeenCalledWith(
      'guest_subscribe',
      { guest_id: 'guest-1', meeting_id: 'room-1', guest_session_token: 'proof-1' },
      expect.any(Function),
    )
    guest.emit.mockClear()

    root.querySelector<HTMLButtonElement>('[data-end-call]')!.click()
    await vi.waitFor(() =>
      expect(guest.emit).toHaveBeenCalledWith('guest_unsubscribe', {
        guest_id: 'guest-1',
        meeting_id: 'room-1',
        guest_session_token: 'proof-1',
      }),
    )
  })
})

describe('a call everyone else has left', () => {
  afterEach(() => vi.useRealTimers())

  it('asks after two minutes whether to stay, and stops asking when someone returns', async () => {
    vi.useFakeTimers()
    const me = person('me', { isLocal: true })
    const ana = person('ana')
    const root = mountMeeting()
    const show = async (participants: CallSnapshot['participants']) => {
      connection.snapshot!.value = callSnapshot({ participants })
      await settle()
    }
    await show([me, ana])
    await show([me])
    await vi.advanceTimersByTimeAsync(119_000)
    expect(root.querySelector('[role=dialog]')).toBeNull()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(root.querySelector('[role=dialog]')?.textContent).toBe('You’re the only one here')

    await show([me, ana])
    expect(root.querySelector('[role=dialog]')).toBeNull()
  })
})

describe('join and leave notifications', () => {
  afterEach(() => {
    presenceToastsEnabled.value = true
    vi.useRealTimers()
  })

  it.each([
    [true, ['Ana joined the meeting', 'Ana left the meeting']],
    [false, []],
  ])('follow the notification setting when it is %s', async (enabled, messages) => {
    vi.useFakeTimers()
    vi.mocked(toast).mockClear()
    presenceToastsEnabled.value = enabled
    const me = person('me', { isLocal: true })
    const ana = person('ana', { name: 'Ana' })
    mountMeeting()
    for (const participants of [[me], [me, ana], [me]]) {
      connection.snapshot!.value = callSnapshot({ participants })
      await settle()
      await vi.advanceTimersByTimeAsync(15_000)
    }
    expect(vi.mocked(toast).mock.calls.map(([message]) => message)).toEqual(messages)
  })
})

describe('meeting chimes', () => {
  beforeEach(() => chimePlayer.play.mockClear())

  it('plays the lobby knock when someone asks a host to let them in', async () => {
    mountMeeting()
    connection.callState!.value = { role: 'host', waiting: [] }
    await settle()
    expect(chimePlayer.play).not.toHaveBeenCalled()
    connection.callState!.value = {
      role: 'host',
      waiting: [{ user_id: 'ana', full_name: 'Ana', is_guest: true }],
    }
    await settle()
    expect(chimePlayer.play.mock.calls).toEqual([['lobby']])
  })

  it('does not announce that recording stopped when the call itself ends', async () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    onTestFinished(() => hidden.mockRestore())
    mountMeeting()
    connection.snapshot!.value = callSnapshot({
      recording: {
        id: 'capture-1',
        active: true,
        startedAt: 0,
        maxDurationMs: 3_600_000,
        video: 'off',
        transcription: 'recording',
      },
    })
    await settle()
    expect(chimePlayer.play.mock.calls).toEqual([['recordingOn']])
    connection.snapshot!.value = callSnapshot({ status: 'ended' })
    await settle()
    connection.state!.value = 'closed'
    await settle()
    expect(chimePlayer.play.mock.calls).toEqual([['recordingOn']])
  })

  it('tells a waiting guest that the host let them in', async () => {
    connection.initial = 'waiting'
    mountMeeting()
    await settle()
    connection.state!.value = 'joined'
    await settle()
    expect(chimePlayer.play.mock.calls).toEqual([['admitted']])
  })
})
