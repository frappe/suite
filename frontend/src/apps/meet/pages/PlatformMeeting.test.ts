import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref, shallowRef, type Ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'

import { useConnectionState } from '../composables/useConnectionState'
import { autoHideToolbar } from '../data/mediaPreferences'
import PlatformMeeting from './PlatformMeeting.vue'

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
const platform: {
  initial: string
  enter: ReturnType<typeof vi.fn>
  leave: ReturnType<typeof vi.fn>
  push: ReturnType<typeof vi.fn>
  state: Ref<string> | null
  snapshot: Ref<unknown> | null
  setSource: ReturnType<typeof vi.fn>
} = vi.hoisted(() => ({
  initial: 'joined',
  enter: vi.fn(),
  leave: vi.fn(async () => {}),
  push: vi.fn(async () => {}),
  state: null,
  snapshot: null,
  setSource: vi.fn(async () => {}),
}))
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
  useRouter: () => ({ push: platform.push }),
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
vi.mock('../media/usePlatformConnection', () => ({
  usePlatformConnection: () => ({
    client: shallowRef({ setSource: platform.setSource }),
    sdk: shallowRef(undefined),
    snapshot: (platform.snapshot = shallowRef()),
    encryption: shallowRef(undefined),
    state: (platform.state = ref(platform.initial)),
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
    callState: shallowRef(undefined),
    chatAccess: shallowRef(undefined),
    chatParams: () => undefined,
    guestName: ref(''),
    enter: platform.enter,
    control: vi.fn(),
    refreshStatus: vi.fn(),
    leave: platform.leave,
    isRecovering: ref(false),
    guestProof: () => guest.proof,
  }),
}))
vi.mock('../socket', () => ({ useSocket: () => guest.socket }))
vi.mock('./Home.vue', () => ({ default: empty }))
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
  platform.initial = 'joined'
  platform.enter.mockClear()
  platform.push.mockClear()
})

afterEach(() => {
  app?.unmount()
  app = null
  host?.remove()
  host = null
  autoHideToolbar.value = false
})

function mountPlatformMeeting(justCreated = '') {
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(PlatformMeeting, {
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
  platform.initial = 'preview'
  mountPlatformMeeting('another-room')
  await settle()
  expect(platform.enter).not.toHaveBeenCalled()
  app?.unmount()
  const root = mountPlatformMeeting('room-1')
  expect(root.querySelector('[data-toolbar]')).not.toBeNull()
  await vi.waitFor(() => expect(platform.enter).toHaveBeenCalledOnce())
})

it('forgets the meeting you just created when you go away before it opens', () => {
  mountPlatformMeeting('room-1')
  const state = useConnectionState()
  expect(state.justCreated).toBe('room-1')
  void fromPartial<() => boolean>(vi.mocked(onBeforeRouteLeave).mock.lastCall![0])()
  expect(state.justCreated).toBe('')
})

it('joins with the microphone and camera you wanted, however long they take to open', async () => {
  platform.initial = 'preview'
  const stop = vi.fn()
  vi.stubGlobal('MediaStream', vi.fn())
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia: ({ audio }: MediaStreamConstraints) =>
        audio ? new Promise(() => {}) : Promise.resolve({ getTracks: () => [{ stop }] }),
    },
  })
  platform.setSource.mockImplementation(async (source: string) => {
    if (source === 'camera' && !stop.mock.calls.length) throw new Error('The camera is in use')
  })
  try {
    mountPlatformMeeting('room-1')
    await vi.waitFor(() => expect(platform.enter).toHaveBeenCalledOnce())
    await settle()
    platform.state!.value = 'joined'
    await platform.enter.mock.calls[0]![0].onJoined()
    expect(platform.setSource.mock.calls.map(([source, on]) => [source, on])).toEqual([
      ['mic', true],
      ['camera', true],
      ['camera', true],
    ])
  } finally {
    vi.unstubAllGlobals()
  }
})

it('shows the call while it connects, and the preview again when that fails', async () => {
  platform.initial = 'connecting'
  const root = mountPlatformMeeting()
  expect(root.querySelector('[data-toolbar]')).not.toBeNull()
  platform.state!.value = 'preview'
  await settle()
  expect(root.querySelector('[data-toolbar]')).toBeNull()
})

it('goes back to Meet before the server confirms you left', async () => {
  platform.leave.mockImplementationOnce(() => {
    platform.state!.value = 'preview'
    return new Promise(() => {})
  })
  const root = mountPlatformMeeting()
  await settle()
  root.querySelector<HTMLButtonElement>('[data-end-call]')!.click()
  await vi.waitFor(() => expect(platform.push).toHaveBeenCalledWith({ name: 'meet-home' }))
  await settle()
  expect(platform.leave).toHaveBeenCalledOnce()
  expect(root.querySelector('[data-toolbar]')).not.toBeNull()
})

describe('the meeting header in focus mode', () => {
  it('follows the toolbar visibility once a content share takes focus', async () => {
    const root = mountPlatformMeeting()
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
    const root = mountPlatformMeeting()
    await settle()
    autoHideToolbar.value = true
    await settle()
    root.querySelector<HTMLButtonElement>('[data-hide-toolbar]')!.click()
    await settle()
    expect(header(root).classList.contains('h-0')).toBe(true)

    platform.state!.value = 'closed'
    await settle()

    expect(header(root).classList.contains('h-11')).toBe(true)
  })
})

describe('guests on the alternate media backend', () => {
  it('subscribe to content share events, resubscribe on reconnect, and unsubscribe on leave', async () => {
    guest.proof = { guest_id: 'guest-1', guest_session_token: 'proof-1' }
    const root = mountPlatformMeeting()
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
    const me = { connection: 'me', subject: 'me', local: true }
    const ana = { connection: 'ana', subject: 'ana' }
    const root = mountPlatformMeeting()
    const show = async (participants: object[]) => {
      platform.snapshot!.value = { participants }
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
