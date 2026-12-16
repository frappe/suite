import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref, shallowRef, type Ref } from 'vue'

import { useConnectionState } from '../composables/useConnectionState'
import Meeting from './Meeting.vue'

const content: {
  share: Ref<{ name: string; sharer?: string } | null> | null
  canShare: Ref<boolean> | null
  leave: ReturnType<typeof vi.fn>
} = vi.hoisted(() => ({
  share: null,
  canShare: null,
  leave: vi.fn(),
}))

const noop = vi.hoisted(() => () => {})
const empty = vi.hoisted(() => ({ inheritAttrs: false, setup: () => () => null }))

vi.mock('vue-router', () => ({
  onBeforeRouteLeave: vi.fn(),
  onBeforeRouteUpdate: vi.fn(),
  useRoute: () => ({ params: { meetingId: 'room-1' } }),
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    Avatar: empty,
    Badge: { props: ['label'], setup: () => () => null },
    Breadcrumbs: empty,
    Button: {
      inheritAttrs: false,
      props: ['label'],
      emits: ['click'],
      setup:
        (
          props: { label?: string },
          {
            attrs,
            emit,
            slots,
          }: { attrs: object; emit: (e: 'click') => void; slots: { icon?: () => unknown } },
        ) =>
        () =>
          h('button', { ...attrs, type: 'button', onClick: () => emit('click') }, [
            slots.icon?.(),
            props.label,
          ]),
    },
    Dialog: empty,
    Dropdown: {
      inheritAttrs: false,
      setup:
        (_props: unknown, { slots }: { slots: { default?: () => unknown } }) =>
        () =>
          h('div', slots.default?.()),
    },
    dialog: vi.fn(),
    toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), dismiss: vi.fn(), loading: vi.fn() },
    useKeyboardShortcut: noop,
    usePageMeta: vi.fn(),
  }
})
vi.mock('@/api', async () => {
  const { ref } = await import('vue')
  return {
    api: {
      meet: {
        rooms: { preview: {}, access: {}, get: {} },
        recordings: { start: {}, stop: {}, get: {} },
      },
    },
    client: { query: vi.fn(async () => null), mutation: vi.fn() },
    useMutation: () => ({ submit: vi.fn(), loading: ref(false) }),
    useQuery: () => ({ data: { title: 'Weekly' }, refetch: vi.fn(async () => {}) }),
  }
})
vi.mock('@/platform/page-meta', () => ({ appPageMeta: vi.fn(() => ({})) }))
vi.mock('@/platform/session', async () => {
  const { ref } = await import('vue')
  return {
    getCookieSessionUser: () => 'me@example.com',
    useSession: () => ({
      status: ref('authenticated'),
      user: ref({ id: 'me@example.com', fullName: 'Me', avatar: null, timeZone: null }),
      capabilities: ref({ jmap: false, systemManager: false }),
      onLogout: noop,
      refresh: vi.fn(async () => {}),
    }),
  }
})
vi.mock('../composables/useContentShare', () => {
  content.share = ref({ name: 'share-1', sharer: 'ana@example.com' })
  content.canShare = ref(false)
  return {
    provideContentShare: () => ({
      share: content.share,
      canShare: content.canShare,
      isSharer: ref(false),
      canStop: ref(false),
      documentFocused: ref(false),
      focusDocument: vi.fn(),
      stop: vi.fn(),
      leave: content.leave,
    }),
  }
})
vi.mock('../composables/useMediaControls', () => ({
  useMediaControls: () => ({
    toggleMicrophone: vi.fn(),
    toggleCamera: vi.fn(),
    toggleScreenShare: vi.fn(),
    setLocalVideoRef: vi.fn(),
    setRemoteVideoRef: vi.fn(),
    setScreenShareVideoRef: vi.fn(),
    initializeCamera: vi.fn(async () => {}),
    applySpeakerDevice: vi.fn(async () => {}),
    cleanupLocalMedia: vi.fn(),
    republishMediaAfterE2EE: vi.fn(async () => {}),
    applyBackgroundEffectsToLocalStream: vi.fn(),
  }),
}))
vi.mock('../composables/useResponsiveGrid', async () => {
  const { ref } = await import('vue')
  return { useResponsiveGrid: () => ({ isMobile: ref(false) }) }
})
vi.mock('../composables/useSFUConnection', () => ({
  useSFUConnection: () => ({
    sfuManager: shallowRef(null),
    sfuClient: {
      on: noop,
      off: noop,
      isConnected: () => false,
      isE2EERequired: () => false,
    },
    isConnecting: ref(false),
    isSetupComplete: ref(true),
    recoveryTimeline: ref([]),
    endCall: vi.fn(async () => {}),
    removeScreenSharePreview: vi.fn(),
    attachScreenSharePreview: vi.fn(async () => {}),
    fetchExistingWaitingRoomUsers: vi.fn(),
  }),
}))
vi.mock('../socket', () => ({ useSocket: () => null }))
vi.mock('../utils/device', () => ({ canScreenShare: () => true, getPlatform: () => 'linux' }))
vi.mock('../components/MeetingInfoPopover.vue', () => ({ default: empty }))
vi.mock('../components/MeetingLayout.vue', () => ({ default: empty }))
vi.mock('../components/MeetingPictureInPicture.vue', () => ({ default: empty }))
vi.mock('../components/MeetingPreview.vue', () => ({ default: empty }))
vi.mock('../components/ReactionPicker.vue', () => ({ default: empty }))
vi.mock('../components/settings/SettingsDialog.vue', () => ({ default: empty }))

let app: ReturnType<typeof createApp> | null = null
let host: HTMLElement | null = null

beforeEach(() => {
  content.share!.value = { name: 'share-1', sharer: 'ana@example.com' }
  content.canShare!.value = false
})

afterEach(() => {
  app?.unmount()
  app = null
  host?.remove()
  host = null
  vi.useRealTimers()
})

async function mountInCall() {
  const pinia = createPinia()
  setActivePinia(pinia)
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(Meeting)
  app.use(pinia)
  app.mount(host)
  await settle()
  const connectionState = useConnectionState(pinia)
  connectionState.isInPreview = false
  await settle()
  return { root: host, connectionState }
}

async function settle() {
  for (let tick = 0; tick < 4; tick++) await nextTick()
}

function hiddenToolbar(root: HTMLElement) {
  const toolbar = root.querySelector<HTMLElement>('[role="toolbar"]')
  const wrapper = toolbar?.parentElement?.parentElement
  if (!wrapper) throw new Error('The toolbar is missing')
  return wrapper.classList.contains('h-0')
}

function header(root: HTMLElement) {
  const wrapper = root.querySelector('[data-meeting-component] > div')
  if (!(wrapper instanceof HTMLElement)) throw new Error('The meeting header is missing')
  return wrapper
}

describe('the meeting header in focus mode', () => {
  it('shows the header again after leaving on an error and rejoining from Try again', async () => {
    vi.useFakeTimers()
    const { root, connectionState } = await mountInCall()
    await vi.advanceTimersByTimeAsync(3000)
    await settle()
    expect(header(root).classList.contains('h-0')).toBe(true)

    connectionState.connectionError = 'down'
    await settle()
    connectionState.connectionError = ''
    connectionState.isInPreview = true
    await settle()
    connectionState.isInPreview = false
    await settle()

    expect([hiddenToolbar(root), header(root).classList.contains('h-11')]).toEqual([false, true])
  })

  it('forwards header hold from MeetingShell to MeetingToolbar to reveal both and hide on release', async () => {
    vi.useFakeTimers()
    const { root } = await mountInCall()
    await vi.advanceTimersByTimeAsync(3000)
    await settle()
    expect([hiddenToolbar(root), header(root).classList.contains('h-0')]).toEqual([true, true])

    header(root).dispatchEvent(new MouseEvent('mouseenter'))
    await settle()
    expect([hiddenToolbar(root), header(root).classList.contains('h-11')]).toEqual([false, true])

    header(root).dispatchEvent(new MouseEvent('mouseleave'))
    await vi.advanceTimersByTimeAsync(3000)
    await settle()
    expect([hiddenToolbar(root), header(root).classList.contains('h-0')]).toEqual([true, true])
  })
})
