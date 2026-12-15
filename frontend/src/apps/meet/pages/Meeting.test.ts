import { fromAny } from '@total-typescript/shoehorn'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref, type Ref } from 'vue'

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

interface ConnectionState {
  connectionError: string
  connectionMoved: boolean
  isInPreview: boolean
  justCreated: boolean
  guestAuthToken: string | null
  $reset: () => void
}

const connection: { state: ConnectionState | null } = vi.hoisted(() => ({ state: null }))

vi.mock('vue-router', () => ({
  onBeforeRouteLeave: vi.fn(),
  onBeforeRouteUpdate: vi.fn(),
  useRoute: () => ({ params: { meetingId: 'room-1' } }),
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('frappe-ui', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    Badge: defineComponent({
      props: ['label'],
      setup:
        (props, { slots }) =>
        () =>
          h('span', slots.default?.() ?? props.label),
    }),
    Button: defineComponent({
      inheritAttrs: false,
      props: {
        label: String,
        tooltip: String,
        icon: String,
        iconLeft: String,
        disabled: Boolean,
      },
      emits: ['click'],
      setup(props, { attrs, emit, slots }) {
        return () =>
          h(
            'button',
            {
              ...attrs,
              type: 'button',
              disabled: props.disabled || undefined,
              onClick: (event: MouseEvent) => {
                if (!props.disabled) emit('click', event)
              },
            },
            [slots.icon?.(), props.label],
          )
      },
    }),
    Dropdown: defineComponent({
      inheritAttrs: false,
      props: {
        options: { type: Array, default: () => [] },
        open: { type: Boolean, default: false },
      },
      emits: ['update:open'],
      setup(props, { slots, emit }) {
        const isOption = (
          value: unknown,
        ): value is { label: string; disabled?: boolean; onClick?: () => void } => {
          if (!value || typeof value !== 'object') return false
          if (!('label' in value) || typeof value.label !== 'string') return false
          return !('onClick' in value) || typeof value.onClick === 'function'
        }
        return () => {
          const options = Array.isArray(props.options) ? props.options.filter(isOption) : []
          return h('div', [
            h('div', { onClickCapture: () => emit('update:open', !props.open) }, slots.default?.()),
            ...options.map((option) =>
              h(
                'button',
                {
                  type: 'button',
                  disabled: option.disabled,
                  onClick: () => {
                    emit('update:open', false)
                    option.onClick?.()
                  },
                },
                option.label,
              ),
            ),
          ])
        }
      },
    }),
    Dialog: defineComponent({
      props: ['open', 'title', 'message', 'size', 'actions', 'dismissible', 'showCloseButton'],
      setup: () => () => null,
    }),
    toast: {
      error: vi.fn(),
      success: vi.fn(),
      info: vi.fn(),
      dismiss: vi.fn(),
      loading: vi.fn(),
    },
    useKeyboardShortcut: () => {},
    usePageMeta: vi.fn(),
  }
})
vi.mock('@/api', () => ({
  api: { meet: { rooms: { preview: {}, access: {}, get: {} } } },
  client: { query: vi.fn() },
  useQuery: () => ({ data: { title: 'Weekly' }, refetch: vi.fn(async () => {}) }),
}))
vi.mock('@/platform/page-meta', () => ({ appPageMeta: vi.fn(() => ({})) }))
vi.mock('@/platform/session', async () => {
  const { ref } = await import('vue')
  return {
    getCookieSessionUser: () => 'me@example.com',
    useSession: () => ({
      status: ref('authenticated'),
      user: ref({ id: 'me@example.com', fullName: 'Me', avatar: null, timeZone: null }),
      capabilities: ref({ jmap: false, systemManager: false }),
      refresh: vi.fn(async () => {}),
    }),
  }
})
vi.mock('../composables/useAloneCallReminder', async () => {
  const { ref } = await import('vue')
  return {
    useAloneCallReminder: () => ({ open: ref(false), stay: vi.fn() }),
  }
})
vi.mock('../composables/useBackgroundEffects', () => ({
  useBackgroundEffects: () => ({}),
}))
vi.mock('../composables/useCaptions', async () => {
  const { ref } = await import('vue')
  return {
    useCaptions: () => ({
      isAvailable: ref(false),
      isCaptionsEnabled: ref(false),
      captionLines: ref([]),
      toggleCaptions: vi.fn(),
      reset: vi.fn(),
      restoreCaptionSubscription: vi.fn(),
      disableCaptionsForE2EE: vi.fn(),
    }),
  }
})
vi.mock('../composables/useChat', () => ({
  useChat: () => ({
    onSendChat: vi.fn(),
    pinMessage: vi.fn(),
    setReaction: vi.fn(),
    setupChatEvents: () => () => {},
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
        hostOnlyChat: false,
        pinnedMessage: null,
        reactionsByMessage: {},
        expiredPinnedMessageId: null,
        hasUnavailableEncryptedHistory: false,
        toggleChat() {
          this.isChatOpen = !this.isChatOpen
        },
        $reset() {
          this.isChatOpen = false
        },
      }),
  }
})
vi.mock('../composables/useConnectionState', async () => {
  const { reactive } = await import('vue')
  return {
    readActiveGuestSession: () => null,
    useConnectionState: () => {
      connection.state = reactive({
        connectionError: '',
        connectionMoved: false,
        isInPreview: false,
        justCreated: false,
        guestAuthToken: null,
        $reset() {},
      })
      return connection.state
    },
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
vi.mock('../composables/useCurrentUser', async () => {
  const { ref } = await import('vue')
  const currentUser = ref({
    user_id: 'me@example.com',
    full_name: 'Me',
    name: 'Me',
    avatar: '',
  })
  return {
    useCurrentUser: () => ({
      currentUser,
      userInitials: ref('M'),
      userAvatar: ref(''),
      resetCurrentUser: vi.fn(),
    }),
  }
})
vi.mock('../composables/useForcedDarkTheme', () => ({ useForcedDarkTheme: () => {} }))
vi.mock('../composables/useGridLayout', async () => {
  const { ref } = await import('vue')
  return {
    useGridLayout: () => ({
      pinnedTiles: ref([]),
      displayScreenShares: ref([]),
      pinTile: vi.fn(),
      unpinTile: vi.fn(),
      resetGridLayout: vi.fn(),
    }),
  }
})
vi.mock('../composables/useLobby', () => ({
  useLobby: () => ({ approveUser: vi.fn(), rejectUser: vi.fn() }),
}))
vi.mock('../composables/useLobbyStore', async () => {
  const { reactive } = await import('vue')
  return {
    useLobbyStore: () =>
      reactive({
        isInLobby: false,
        isWaitingForApproval: false,
        isJoinRequestRejected: false,
        lobbyUsers: [],
        $reset() {},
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
vi.mock('../composables/useMediaState', async () => {
  const { reactive } = await import('vue')
  return {
    findActiveScreenShare: () => null,
    replaceActiveScreenShare: () => ({ shares: [], replaced: [] }),
    useMediaState: () =>
      reactive({
        isCameraOn: true,
        isMicOn: true,
        isScreenSharing: false,
        localStream: null,
        cameraPermissionGranted: true,
        microphonePermissionGranted: true,
        activeScreenShareConsumers: [],
        screenShareStreams: {},
        screenShareStream: null,
        processedStream: null,
        $reset() {},
      }),
  }
})
vi.mock('../composables/useMeetingContext', () => ({ provideMeetingContext: () => {} }))
vi.mock('../composables/useMeetingHandlers', () => ({
  useMeetingHandlers: () => ({
    resetToPreview: vi.fn(),
    joinMeetingFromPreview: vi.fn(async () => {}),
    handleGuestJoinComplete: vi.fn(),
    leaveWaitingRoom: vi.fn(),
    leaveLobby: vi.fn(),
    goHome: vi.fn(),
    tryJoinAgain: vi.fn(),
    toggleChat: vi.fn(),
    handleMuteParticipant: vi.fn(),
    handleKickParticipant: vi.fn(),
    handleLowerHand: vi.fn(),
    handlePromoteToCohost: vi.fn(),
    handleApproveLobbyUser: vi.fn(),
    handleApproveAllLobbyUsers: vi.fn(),
    handleRejectLobbyUser: vi.fn(),
    toggleFullscreen: vi.fn(),
    handleReportProblem: vi.fn(),
    handleDeviceChanged: vi.fn(),
  }),
}))
vi.mock('../composables/useMeetingNotifications', () => ({
  useMeetingNotifications: () => ({
    showMeetingNotification: vi.fn(),
    clearMeetingNotifications: vi.fn(),
  }),
}))
vi.mock('../composables/useNetworkQuality', async () => {
  const { ref } = await import('vue')
  return {
    useNetworkQuality: () => ({
      health: ref({ networkQuality: 'good', downlinkQuality: 'good', status: 'good' }),
      networkQuality: ref('good'),
    }),
  }
})
vi.mock('../composables/useNoiseCancellation', () => ({
  useNoiseCancellation: () => ({}),
}))
vi.mock('../composables/useParticipantStore', async () => {
  const { reactive } = await import('vue')
  return {
    useParticipantStore: () =>
      reactive({
        participants: {},
        activeSpeakerIds: [],
        stableSpeakerIds: [],
        sharedStage: null,
        getParticipantName: vi.fn(),
        $reset() {},
      }),
  }
})
vi.mock('../composables/usePoll.js', () => ({
  pollKey: Symbol('poll'),
  usePoll: () => ({ setupPollEvents: vi.fn() }),
}))
vi.mock('../composables/usePollStore.js', () => ({
  usePollStore: () => ({ $reset() {} }),
}))
vi.mock('../composables/useRaiseHand', () => ({
  useRaiseHand: () => ({ toggleRaiseHand: vi.fn(), setupRaiseHandEvents: vi.fn() }),
}))
vi.mock('../composables/useRaiseHandStore', async () => {
  const { reactive } = await import('vue')
  return {
    useRaiseHandStore: () => reactive({ raisedHands: {}, $reset() {} }),
  }
})
vi.mock('../composables/useReactions', () => ({
  useReactions: () => ({ onSendReaction: vi.fn(), setupReactionEvents: vi.fn() }),
}))
vi.mock('../composables/useReactionStore', async () => {
  const { reactive } = await import('vue')
  return {
    useReactionStore: () => reactive({ reactions: {}, $reset() {} }),
  }
})
vi.mock('../composables/useRecording', async () => {
  const { ref } = await import('vue')
  return {
    useRecording: () => ({
      isStarting: ref(false),
      isLive: ref(false),
      isCapturing: ref(false),
      state: ref(null),
      globalEnabled: ref(false),
      startLoading: ref(false),
      stopLoading: ref(false),
      start: vi.fn(),
      stop: vi.fn(),
      syncState: vi.fn(),
      beginAdmissionSync: vi.fn(),
      syncTranscriptionCapture: vi.fn(),
      setGlobalEnabled: vi.fn(),
    }),
  }
})
vi.mock('../composables/useResponsiveGrid', async () => {
  const { ref } = await import('vue')
  return { useResponsiveGrid: () => ({ isMobile: ref(false) }) }
})
vi.mock('../composables/useSFUConnection', async () => {
  const { ref, shallowRef } = await import('vue')
  return {
    useSFUConnection: () => ({
      sfuManager: shallowRef(null),
      sfuClient: shallowRef(null),
      isConnecting: ref(false),
      isSetupComplete: ref(true),
      recoveryTimeline: ref([]),
      endCall: vi.fn(async () => {}),
      removeScreenSharePreview: vi.fn(),
      attachScreenSharePreview: vi.fn(async () => {}),
      fetchExistingWaitingRoomUsers: vi.fn(),
    }),
  }
})
vi.mock('../socket', () => ({ useSocket: () => null }))
vi.mock('../utils/error', () => ({
  refusalOr: (_error: unknown, fallback: string) => fallback,
}))
vi.mock('../utils/media/DeviceManager', () => ({
  deviceManager: { isDeviceAvailable: () => true },
}))
vi.mock('../utils/device', () => ({
  canScreenShare: () => true,
  getPlatform: () => 'linux',
}))
vi.mock('../components/MeetingHeader.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['meetingId', 'meetingTitle'],
      setup:
        (_props: unknown, { slots }: { slots: { right?: () => unknown } }) =>
        () =>
          h('header', { 'data-meeting-header': '' }, [
            h('button', { 'data-header-button': '', type: 'button' }, 'Header action'),
            slots.right?.(),
          ]),
    },
  }
})
vi.mock('../components/MeetingInfoPopover.vue', () => ({
  default: {
    props: ['open', 'meetingId', 'showTooltip', 'allowEncryption'],
    emits: ['update:open'],
    setup: () => () => null,
  },
}))
vi.mock('../components/MeetingInfoContent.vue', () => ({
  default: { inheritAttrs: false, setup: () => () => null },
}))
vi.mock('../components/ReactionPicker.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['isOpen'],
      emits: ['select', 'update:open'],
      setup(_props: unknown, { slots }: { slots: { trigger?: () => unknown } }) {
        return () => h('div', slots.trigger?.())
      },
    },
  }
})
vi.mock('../components/settings/SettingsDialog.vue', () => ({
  default: {
    props: ['open', 'meetingId', 'isPreview', 'enableEncryptionForNextCall'],
    emits: ['update:open', 'device-changed'],
    setup: () => () => null,
  },
}))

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
vi.mock('../components/RejectionOverlay.vue', () => ({ default: empty('RejectionOverlay') }))
vi.mock('../components/ShareDocumentDialog.vue', () => ({
  default: empty('ShareDocumentDialog'),
}))
vi.mock('../components/StatsForNerdsOverlay.vue', () => ({
  default: empty('StatsForNerdsOverlay'),
}))

let app: ReturnType<typeof createApp> | null = null
let host: HTMLElement | null = null

beforeEach(() => {
  content.share!.value = { name: 'share-1', sharer: 'ana@example.com' }
  content.canShare!.value = false
  connection.state = null
})

afterEach(() => {
  app?.unmount()
  app = null
  host?.remove()
  host = null
  vi.useRealTimers()
})

function mountMeeting() {
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(Meeting)
  app.use(createPinia())
  app.mount(host)
  return host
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
  it('keeps the controls up while the revealed header is hovered or focused', async () => {
    vi.useFakeTimers()
    const root = mountMeeting()
    await settle()
    await vi.advanceTimersByTimeAsync(3000)
    await settle()
    expect(hiddenToolbar(root)).toBe(true)
    expect(header(root).classList.contains('h-0')).toBe(true)

    document.dispatchEvent(new MouseEvent('mousemove', { clientY: 10 }))
    await settle()
    expect(hiddenToolbar(root)).toBe(false)
    expect(header(root).classList.contains('h-11')).toBe(true)

    const headerWrapper = header(root)
    const headerButton = root.querySelector<HTMLButtonElement>('[data-header-button]')!
    headerWrapper.dispatchEvent(new MouseEvent('mouseenter'))
    await vi.advanceTimersByTimeAsync(3000)
    await settle()
    expect(hiddenToolbar(root)).toBe(false)

    headerWrapper.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientY: 10 }))
    await vi.advanceTimersByTimeAsync(3000)
    await settle()
    expect(hiddenToolbar(root)).toBe(false)

    headerButton.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    headerWrapper.dispatchEvent(new MouseEvent('mouseleave'))
    await vi.advanceTimersByTimeAsync(3000)
    await settle()
    expect(hiddenToolbar(root)).toBe(false)

    headerButton.dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }),
    )
    await vi.advanceTimersByTimeAsync(3000)
    await settle()
    expect(hiddenToolbar(root)).toBe(true)
    expect(header(root).classList.contains('h-0')).toBe(true)
  })

  it('shows the header and toolbar when keyboard focus enters the collapsed header', async () => {
    vi.useFakeTimers()
    const root = mountMeeting()
    await settle()
    await vi.advanceTimersByTimeAsync(3000)
    await settle()
    expect(hiddenToolbar(root)).toBe(true)
    expect(header(root).classList.contains('h-0')).toBe(true)

    const headerButton = root.querySelector<HTMLButtonElement>('[data-header-button]')!
    headerButton.focus()
    await settle()

    expect(document.activeElement).toBe(headerButton)
    expect(hiddenToolbar(root)).toBe(false)
    expect(header(root).classList.contains('h-11')).toBe(true)
  })

  it('keeps the header and toolbar up when sharing starts while the header is hovered', async () => {
    vi.useFakeTimers()
    content.share!.value = null
    const root = mountMeeting()
    await settle()
    const headerWrapper = header(root)
    headerWrapper.dispatchEvent(new MouseEvent('mouseenter'))
    await settle()

    content.share!.value = { name: 'share-1', sharer: 'ana@example.com' }
    await settle()
    await vi.advanceTimersByTimeAsync(3000)
    await settle()

    expect(hiddenToolbar(root)).toBe(false)
    expect(headerWrapper.classList.contains('h-11')).toBe(true)

    headerWrapper.dispatchEvent(new MouseEvent('mouseleave'))
    await settle()
    await vi.advanceTimersByTimeAsync(3000)
    await settle()
    expect(hiddenToolbar(root)).toBe(true)
    expect(headerWrapper.classList.contains('h-0')).toBe(true)
  })

  it('shows the header again after leaving on an error and rejoining from Try again', async () => {
    vi.useFakeTimers()
    const root = mountMeeting()
    await settle()
    await vi.advanceTimersByTimeAsync(3000)
    await settle()
    expect(header(root).classList.contains('h-0')).toBe(true)

    connection.state!.connectionError = 'down'
    await settle()
    connection.state!.connectionError = ''
    connection.state!.isInPreview = true
    await settle()
    connection.state!.isInPreview = false
    await settle()

    expect([hiddenToolbar(root), header(root).classList.contains('h-11')]).toEqual([false, true])
  })

  it('keeps the header held when it collapses with focus inside, instead of dropping focus', async () => {
    vi.useFakeTimers()
    const root = mountMeeting()
    await settle()
    const headerButton = root.querySelector<HTMLButtonElement>('[data-header-button]')!
    headerButton.focus()
    await settle()
    const toolbar = root.querySelector<HTMLElement>('[role="toolbar"]')!
    const toolbarRoot = toolbar.parentElement!.parentElement!
    const owner = fromAny<
      { __vueParentComponent?: { emit: (event: string, ...args: unknown[]) => void } },
      HTMLElement
    >(toolbarRoot).__vueParentComponent
    if (!owner) throw new Error('The toolbar component is missing')
    owner.emit('visibility-change', false)
    await settle()

    await vi.advanceTimersByTimeAsync(3000)
    await settle()

    expect(document.activeElement).toBe(headerButton)
    expect(hiddenToolbar(root)).toBe(false)
  })
})
