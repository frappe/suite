import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref, type Ref } from 'vue'

import { autoHideToolbar } from '../data/mediaPreferences'
import PlatformMeeting from './PlatformMeeting.vue'

const shareState: {
  share: Ref<{ name: string } | null> | null
  canShare: Ref<boolean> | null
  leave: ReturnType<typeof vi.fn>
} = vi.hoisted(() => ({
  share: null,
  canShare: null,
  leave: vi.fn(),
}))

const guest: {
  proof: { guest_id: string; guest_session_token: string } | null
  listeners: Map<string, (...args: unknown[]) => void>
  socket: {
    on: ReturnType<typeof vi.fn>
    off: ReturnType<typeof vi.fn>
    emit: ReturnType<typeof vi.fn>
  }
  emit: ReturnType<typeof vi.fn>
} = vi.hoisted(() => {
  const listeners = new Map<string, (...args: unknown[]) => void>()
  const emit = vi.fn()
  const socket = {
    on: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.set(event, listener)
    }),
    off: vi.fn((event: string) => {
      listeners.delete(event)
    }),
    emit,
  }
  return {
    proof: null,
    listeners,
    socket,
    emit,
  }
})
const platform: { state: { value: string } | null } = vi.hoisted(() => ({
  state: null,
}))

vi.mock('frappe-ui', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    Button: defineComponent({
      inheritAttrs: false,
      props: { label: String },
      emits: ['click'],
      setup(props, { attrs, emit }) {
        return () => h('button', { ...attrs, onClick: () => emit('click') }, props.label)
      },
    }),
    Dialog: defineComponent({ props: ['open'], setup: () => () => null }),
    toast: {
      error: vi.fn(),
      success: vi.fn(),
      info: vi.fn(),
      dismiss: vi.fn(),
      loading: vi.fn(),
    },
  }
})
vi.mock('@/api', () => ({
  api: { meet: { rooms: { preview: {} } } },
  useQuery: () => ({ data: { title: 'Weekly' } }),
}))
vi.mock('@/platform/feedback', () => ({ confirm: vi.fn(async () => true) }))
vi.mock('vue-router', () => ({
  onBeforeRouteLeave: vi.fn(),
  useRouter: () => ({ push: vi.fn(async () => {}) }),
}))
vi.mock('@/platform/session', async () => {
  const { ref } = await import('vue')
  return {
    getCookieSessionUser: () => 'me@example.com',
    useSession: () => ({
      status: ref('authenticated'),
      user: ref({ fullName: 'Me' }),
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
      documentFocused: ref(false),
      focusDocument: vi.fn(),
      leave: shareState.leave,
    }),
  }
})
vi.mock('../composables/useChat', () => ({
  useChat: () => ({
    onSendChat: vi.fn(),
    pinMessage: vi.fn(),
    setupChatEvents: () => () => {},
    setReaction: vi.fn(),
  }),
}))
vi.mock('../composables/useChatStore', async () => {
  const { reactive } = await import('vue')
  return {
    useChatStore: () =>
      reactive({
        isChatOpen: false,
        chatMessages: [],
        hasUnreadMessages: false,
        pinnedMessage: null,
        hostOnlyChat: false,
        reactionsByMessage: {},
        expiredPinnedMessageId: null,
        toggleChat() {
          this.isChatOpen = !this.isChatOpen
        },
        $reset() {
          this.isChatOpen = false
        },
      }),
  }
})
vi.mock('../composables/useForcedDarkTheme', () => ({ useForcedDarkTheme: () => {} }))
vi.mock('../composables/useMeetingNotifications', () => ({
  useMeetingNotifications: () => ({
    showMeetingNotification: vi.fn(),
    clearMeetingNotifications: vi.fn(),
  }),
}))
vi.mock('../composables/useResponsiveGrid', async () => {
  const { ref } = await import('vue')
  return { useResponsiveGrid: () => ({ isMobile: ref(false) }) }
})
vi.mock('../media/usePlatformActivity', () => ({
  usePlatformActivity: () => ({
    hands: { isHandRaised: () => false },
    setup: () => () => {},
    toggleHand: vi.fn(),
    sendReaction: vi.fn(),
    lowerHand: vi.fn(),
  }),
}))
vi.mock('../media/usePlatformCaptions', async () => {
  const { ref } = await import('vue')
  return {
    usePlatformCaptions: () => ({
      areCaptionsAvailable: ref(false),
      isCaptionsEnabled: ref(false),
      captionLines: ref([]),
      toggleCaptions: vi.fn(),
    }),
  }
})
vi.mock('../media/usePlatformConnection', async () => {
  const { ref, shallowRef } = await import('vue')
  return {
    usePlatformConnection: () => ({
      client: shallowRef(undefined),
      sdk: shallowRef(undefined),
      snapshot: shallowRef(undefined),
      state: (platform.state = ref('joined')),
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
      callState: shallowRef(undefined),
      chatAccess: shallowRef(undefined),
      chatParams: () => ({}),
      guestName: ref(''),
      enter: vi.fn(),
      control: vi.fn(),
      refreshStatus: vi.fn(),
      leave: vi.fn(),
      isRecovering: ref(false),
      guestProof: () => guest.proof,
    }),
  }
})
vi.mock('../media/usePlatformDiagnostics', async () => {
  const { ref } = await import('vue')
  return {
    usePlatformDiagnostics: () => ({
      statsSource: ref('native'),
      buildProblemReport: vi.fn(async () => 'report'),
    }),
  }
})
vi.mock('../media/usePlatformMediaEffects', () => ({
  usePlatformMediaEffects: () => {},
}))
vi.mock('../media/usePlatformRecording', async () => {
  const { ref } = await import('vue')
  return {
    usePlatformRecording: () => ({
      canManage: ref(false),
      state: ref(null),
      stopping: ref(false),
      isLive: ref(false),
      start: vi.fn(),
      stop: vi.fn(),
    }),
  }
})
vi.mock('../media/usePlatformStage', async () => {
  const { ref, shallowRef } = await import('vue')
  return {
    usePlatformStage: () => ({
      grid: {
        pinnedTiles: ref([]),
        displayScreenShares: shallowRef([]),
        pinTile: vi.fn(),
        unpinTile: vi.fn(),
        resetGridLayout: vi.fn(),
      },
      participants: ref({}),
      peers: ref([]),
      localTracks: ref({}),
      remoteAudioIds: ref([]),
      remoteAudioBlocked: ref(false),
      resumeRemoteAudio: vi.fn(),
      setRemoteAudio: vi.fn(),
      startSpeakerDetection: vi.fn(),
    }),
  }
})
vi.mock('../media/platformChat', () => ({
  createPlatformChat: () => ({
    activity: {},
    transport: {},
    setAccess: vi.fn(),
  }),
}))
vi.mock('../socket', () => ({ useSocket: () => guest.socket }))
vi.mock('../utils/audioNotifications', () => ({
  default: { playJoinNotification: vi.fn() },
}))
vi.mock('../components/MeetingHeader.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['meetingId', 'meetingTitle'],
      setup:
        (_props: unknown, { slots }: { slots: { right?: () => unknown } }) =>
        () =>
          h('header', { 'data-meeting-header': '' }, slots.right?.()),
    },
  }
})
vi.mock('../components/MeetingToolbar.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      inheritAttrs: false,
      props: ['headerHeld'],
      emits: ['visibility-change', 'end-call'],
      setup(
        props: { headerHeld?: boolean },
        { emit }: { emit: (event: string, value?: boolean) => void },
      ) {
        return () =>
          h(
            'div',
            {
              'data-toolbar': '',
              'data-header-held': String(Boolean(props.headerHeld)),
            },
            [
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
            ],
          )
      },
    },
  }
})

const empty = vi.hoisted(() => (name: string) => ({
  name,
  inheritAttrs: false,
  setup: () => () => null,
}))

vi.mock('../components/CaptionOverlay.vue', () => ({ default: empty('CaptionOverlay') }))
vi.mock('../components/ChatPanel.vue', () => ({ default: empty('ChatPanel') }))
vi.mock('../components/JoinRequestNotifications.vue', () => ({
  default: empty('JoinRequestNotifications'),
}))
vi.mock('../components/LobbyOverlay.vue', () => ({ default: empty('LobbyOverlay') }))
vi.mock('../components/MeetAvatar.vue', () => ({ default: empty('MeetAvatar') }))
vi.mock('../components/MeetingLayout.vue', () => ({ default: empty('MeetingLayout') }))
vi.mock('../components/MeetingPictureInPicture.vue', () => ({
  default: empty('MeetingPictureInPicture'),
}))
vi.mock('../components/MeetingPreview.vue', () => ({ default: empty('MeetingPreview') }))
vi.mock('../components/MeetStatusScreen.vue', () => ({ default: empty('MeetStatusScreen') }))
vi.mock('../components/PeoplePanel.vue', () => ({ default: empty('PeoplePanel') }))
vi.mock('../components/RecordingIndicator.vue', () => ({
  default: empty('RecordingIndicator'),
}))
vi.mock('../components/RecordingPreflightDialog.vue', () => ({
  default: empty('RecordingPreflightDialog'),
}))
vi.mock('../components/RecordingStopDialog.vue', () => ({
  default: empty('RecordingStopDialog'),
}))
vi.mock('../components/ShareDocumentDialog.vue', () => ({
  default: empty('ShareDocumentDialog'),
}))
vi.mock('../components/StatsForNerdsOverlay.vue', () => ({
  default: empty('StatsForNerdsOverlay'),
}))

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
  if (platform.state) platform.state.value = 'joined'
})

afterEach(() => {
  app?.unmount()
  app = null
  host?.remove()
  host = null
  autoHideToolbar.value = false
})

function mountPlatformMeeting() {
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(PlatformMeeting, {
    meetingId: 'room-1',
    route: fromPartial({
      call: 'call-1',
      transport: 'direct-or-relay',
      end_to_end_encrypted: false,
      captions: false,
      recording: false,
      transcription: false,
    }),
  })
  app.mount(host)
  return host
}

function header(host: HTMLElement) {
  const wrapper = host.querySelector('[data-meeting-component] > div')
  if (!(wrapper instanceof HTMLElement)) throw new Error('The meeting header is missing')
  return wrapper
}

async function settle() {
  for (let tick = 0; tick < 3; tick++) await nextTick()
}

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

  it('holds the toolbar while the header is hovered or focused', async () => {
    const root = mountPlatformMeeting()
    await settle()
    const wrapper = header(root)
    const held = () => root.querySelector('[data-toolbar]')?.getAttribute('data-header-held')
    expect(held()).toBe('false')

    wrapper.dispatchEvent(new MouseEvent('mouseenter'))
    await settle()
    expect(held()).toBe('true')

    wrapper.dispatchEvent(new MouseEvent('mouseleave'))
    await settle()
    expect(held()).toBe('false')

    wrapper.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await settle()
    expect(held()).toBe('true')

    wrapper.dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }),
    )
    await settle()
    expect(held()).toBe('false')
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
