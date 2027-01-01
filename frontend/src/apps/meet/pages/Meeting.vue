<template>
  <MeetingShell
    v-model:header-held="isHeaderHeld"
    :meeting-id="meetingId"
    :meeting-title="title"
    :preview="showPreview"
    :header-visible="headerVisible"
  >
    <template #header>
      <RecordingIndicator
        v-if="state === 'joined' && recording.state.value"
        :recording="recording.state.value"
        :can-stop="recording.canManage.value"
        @click="recordingStopOpen = true"
      />
    </template>
    <template v-if="isOnStage">
      <MeetingStageFrame
        :panel-width="panelOpen && !isMobile ? '24rem' : '0px'"
        :panel-open="panelOpen"
        :is-mobile="isMobile"
      >
        <MeetingLayout @open-people-panel="openPeople" />
        <CaptionOverlay
          :is-captions-enabled="isCaptionsEnabled"
          :lines="captionLines"
          :participants="captionParticipants"
          :current-user="local"
        />
        <StatsForNerdsOverlay
          v-if="showStatsForNerds"
          :participant-names="participantNames"
          :source="diagnostics.statsSource"
        />
        <template #panel>
          <ChatPanel
            v-if="chatStore.isChatOpen"
            :open="true"
            :messages="chatStore.chatMessages"
            :avatar-by-user="chatAvatars"
            :name-by-user="chatNames"
            :user-id="chatUser.user_id"
            :user-name="chatUser.full_name"
            :is-host="isHost"
            :is-cohost="isCohost"
            :is-guest="local.is_guest"
            :host-only-chat="chatStore.hostOnlyChat"
            :has-unavailable-encrypted-history="chatStore.hasUnavailableEncryptedHistory"
            :pinned-message="chatStore.pinnedMessage"
            :edit-message="chat.editMessage"
            :send-message="chat.onSendChat"
            :reactions-by-message="chatStore.reactionsByMessage"
            :expired-pinned-message-id="chatStore.expiredPinnedMessageId"
            :set-reaction="chat.setReaction"
            @close="chatStore.toggleChat()"
            @pin="chat.pinMessage"
            @unpin="unpinChatMessage"
          />
          <PeoplePanel
            v-else
            :open="true"
            :current-user="local"
            :participants="participants"
            :is-mic-on="Boolean(localTracks.mic)"
            :is-camera-on="Boolean(localTracks.camera)"
            :creator-user-id="hostId"
            :co-hosts="cohostIds"
            :lobby-users="waitingUsers"
            @close="peopleOpen = false"
            @mute-participant="targetAction('mute', $event)"
            @lower-hand="lowerHand"
            @kick-participant="(id, ban) => targetAction(ban ? 'ban' : 'remove', id)"
            @promote-to-cohost="targetAction('cohost', $event)"
            @approve-lobby-user="control('admit', $event)"
            @reject-lobby-user="control('deny', $event)"
            @approve-all-lobby-users="control('admit_all')"
          />
        </template>
        <template #toolbar>
          <MeetingToolbar
            v-model:is-reaction-picker-open="isReactionPickerOpen"
            :media-encrypted="route.end_to_end_encrypted"
            :media-chat-enabled="state !== 'waiting'"
            :media-activity-enabled="Boolean(chatAccess) || isEntering"
            :is-hand-raised="isHandRaised"
            :is-chat-open="chatStore.isChatOpen"
            :has-unread="chatStore.hasUnreadMessages"
            :are-captions-available="areCaptionsAvailable"
            :is-captions-enabled="isCaptionsEnabled"
            :can-manage-recording="recording.canManage.value"
            :recording-status="recording.state.value?.status"
            :recording-loading="recording.stopping.value"
            :meeting-id="meetingId"
            :meeting-title="title"
            :is-mic-on="isOn('mic')"
            :is-camera-on="isOn('camera')"
            :is-screen-sharing="Boolean(localTracks.screen)"
            :is-fullscreen="isFullscreen"
            :stats-visible="showStatsForNerds"
            :is-people-open="peopleOpen"
            :lobby-user-count="waitingUsers.length"
            :can-share-document="contentShare.canShare.value"
            :focused="!!contentShare.share.value"
            :header-held="isHeaderHeld"
            @share-document="isShareDocumentOpen = true"
            @toggle-raise-hand="activity.toggleHand"
            @toggle-reactions="activity.sendReaction"
            @toggle-captions="toggleCaptions"
            @manage-recording="manageRecording"
            @toggle-fullscreen="toggleFullscreen"
            @toggle-stats="toggleStatsForNerds"
            @report-problem="reportProblem"
            @toggle-microphone="toggleMicrophone"
            @toggle-camera="toggleCamera"
            @toggle-screen-share="toggleSource('screen')"
            @toggle-people="peopleOpen ? (peopleOpen = false) : openPeople()"
            @toggle-chat="toggleChat"
            @device-changed="changeDevice"
            @end-call="confirmDeparture"
            @visibility-change="isToolbarVisible = $event"
          />
          <ShareDocumentDialog
            v-if="contentShare.canShare.value"
            v-model:open="isShareDocumentOpen"
            :controller="contentShare"
          />
        </template>
      </MeetingStageFrame>
      <audio
        v-for="id in remoteAudioIds"
        :key="id"
        :ref="(element) => setRemoteAudio(id, element)"
        autoplay
        :data-participant-id="id"
      />
    </template>

    <MeetStatusScreen
      v-else-if="state === 'closed' && closeCode === 'attachment_replaced'"
      icon="lucide-monitor-smartphone"
      :title="__('Meeting moved to another device')"
      :description="
        __('Your audio and video have stopped here because you joined from another device.')
      "
      :action-label="__('Back to Meet')"
      action-icon="lucide-arrow-left"
      @action="router.push({ name: 'meet-home' })"
    />

    <MeetStatusScreen
      v-else-if="state === 'closed'"
      icon="lucide-circle-alert"
      tone="danger"
      :title="__('Could not join the meeting')"
      :description="error || __('Something stopped the call from starting. Try again in a moment.')"
      :action-label="__('Try again')"
      @action="$emit('reload-route')"
    />

    <template v-else>
      <MeetingPreview
        :preview-participants="route.participants"
        :meeting-id="meetingId"
        :meeting-title="title"
        :is-camera-on="isOn('camera')"
        :is-mic-on="isOn('mic')"
        :camera-permission-granted="cameraPermission"
        :microphone-permission-granted="micPermission"
        :media-stream="previewStream"
        :current-user-name="guestName || session.user.value?.fullName || undefined"
        :set-local-video-ref="
          (element) => {
            previewElement = element
          }
        "
        @toggle-microphone="togglePreview('mic')"
        @toggle-camera="togglePreview('camera')"
        @join-from-preview="join()"
        @request-guest-join="join($event)"
        @device-changed="changeDevice"
      />
    </template>
    <Dialog
      :open="state === 'conflict'"
      :title="__('Switch to this device?')"
      :message="
        __(
          'You\'re already in this meeting on another device. Continuing will move the meeting here.',
        )
      "
      size="sm"
      :actions="[
        { label: __('Cancel') },
        {
          label: __('Switch here'),
          variant: 'solid',
          onClick: () => void enter({ switchHere: true }),
        },
      ]"
      @update:open="
        (open) => {
          if (!open && state === 'conflict') state = 'preview'
        }
      "
    />
    <LobbyOverlay v-if="state === 'waiting'" @leave="leave" />
    <MeetingPictureInPicture
      :active="state === 'joined'"
      :mic-on="Boolean(localTracks.mic)"
      :camera-on="Boolean(localTracks.camera)"
      @toggle-camera="toggleSource('camera')"
      @toggle-microphone="toggleSource('mic')"
      @leave="confirmDeparture"
    />
    <JoinRequestNotifications
      :waiting-users="waitingUsers.map((user) => ({ user_id: user.userId, user_name: user.name }))"
      @approve-user="control('admit', $event)"
      @reject-user="control('deny', $event)"
    />
    <RecordingPreflightDialog
      v-model:open="recordingDialogOpen"
      :video-only="!route.transcription"
      :confirm="recording.start"
    />
    <RecordingStopDialog
      v-model="recordingStopOpen"
      :loading="recording.stopping.value"
      :recording="recording.state.value"
      @confirm="stopRecording"
    />
    <Dialog
      :open="aloneCallReminder.open.value"
      :title="__('You’re the only one here')"
      :message="__('Do you want to stay in the meeting?')"
      size="sm"
      :dismissible="false"
      :show-close-button="false"
      :actions="[
        { label: __('Stay'), onClick: aloneCallReminder.stay },
        { label: __('Leave'), theme: 'red', variant: 'solid', onClick: leave },
      ]"
    />
    <Dialog
      v-model:open="departureOpen"
      :title="__('Leave meeting?')"
      :message="__('You will be disconnected from the meeting.')"
      :actions="[
        { label: __('Stay') },
        ...(canManage
          ? [{ label: __('End call for everyone'), onClick: () => void endForEveryone() }]
          : []),
        {
          label: __('Leave meeting'),
          variant: 'solid',
          theme: 'red',
          onClick: () => void leave(),
        },
      ]"
    />
  </MeetingShell>
</template>

<script setup lang="ts">
import { Dialog, toast, usePageMeta } from 'frappe-ui'
import {
  computed,
  h,
  onMounted,
  onScopeDispose,
  provide,
  ref,
  shallowRef,
  watch,
  watchEffect,
} from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'

import { api, useQuery } from '@/api'
import { confirm } from '@/platform/feedback'
import { handleLoadFailure } from '@/platform/load-failure/handled'
import { appPageMeta } from '@/platform/page-meta'
import { getCookieSessionUser, useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { useRootStore } from '@/stores/root'

import { createChimePlayer } from '../chimes/chimePlayer'
import { createMeetingChimes, type MeetingSituation } from '../chimes/meetingChimes'
import CaptionOverlay from '../components/CaptionOverlay.vue'
import ChatPanel from '../components/ChatPanel.vue'
import JoinRequestNotifications from '../components/JoinRequestNotifications.vue'
import LobbyOverlay from '../components/LobbyOverlay.vue'
import MeetAvatar from '../components/MeetAvatar.vue'
import MeetingLayout from '../components/MeetingLayout.vue'
import MeetingPictureInPicture from '../components/MeetingPictureInPicture.vue'
import MeetingPreview from '../components/MeetingPreview.vue'
import MeetingShell from '../components/MeetingShell.vue'
import MeetingStageFrame from '../components/MeetingStageFrame.vue'
import MeetingToolbar from '../components/MeetingToolbar.vue'
import MeetStatusScreen from '../components/MeetStatusScreen.vue'
import PeoplePanel from '../components/PeoplePanel.vue'
import RecordingIndicator from '../components/RecordingIndicator.vue'
import RecordingPreflightDialog from '../components/RecordingPreflightDialog.vue'
import RecordingStopDialog from '../components/RecordingStopDialog.vue'
import ShareDocumentDialog from '../components/ShareDocumentDialog.vue'
import StatsForNerdsOverlay from '../components/StatsForNerdsOverlay.vue'
import { useAloneCallReminder } from '../composables/useAloneCallReminder'
import { useChat } from '../composables/useChat'
import { useChatStore } from '../composables/useChatStore'
import { useConnectionState } from '../composables/useConnectionState'
import { provideContentShare } from '../composables/useContentShare'
import { useForcedDarkTheme } from '../composables/useForcedDarkTheme'
import { createGuestRealtimeLifecycle } from '../composables/useGuestRealtime'
import { meetingControls } from '../composables/useKeyboardShortcuts'
import { useMeetingNotifications } from '../composables/useMeetingNotifications'
import { useResponsiveGrid } from '../composables/useResponsiveGrid'
import {
  autoHideToolbar,
  cameraEnabled,
  loadMediaPreferences,
  micEnabled,
  selectedCameraId,
  selectedMicId,
  selectedSpeakerId,
  setCameraEnabled,
  setMicEnabled,
} from '../data/mediaPreferences'
import { isChimeEnabled, presenceToastsEnabled } from '../data/notificationPreferences'
import { setShowStatsForNerds, showStatsForNerds } from '../data/statsPreferences'
import { createChat } from '../media/chat'
import { captureErrorMessage, openInput, withDefaultDevice } from '../media/deviceCapture'
import { useDiagnostics } from '../media/diagnostics'
import type { CallRoute } from '../media/route'
import type { Source } from '../media/sdk'
import { useCallActivity } from '../media/useCallActivity'
import { useCaptions } from '../media/useCaptions'
import { useConnection, type HostAction } from '../media/useConnection'
import { useMediaEffects } from '../media/useMediaEffects'
import { useRecording } from '../media/useRecording'
import { useStage } from '../media/useStage'
import { useSocket } from '../socket'
import { copyMeetingLink } from '../utils/meetingLink'
import { createPresenceNotifier, PRESENCE_TOAST_DURATION_MS } from '../utils/presenceNotifier'

const session = useSession()
const router = useRouter()

const props = defineProps<{ meetingId: string; route: Promise<CallRoute> }>()
const emit = defineEmits<{ 'reload-route': [] }>()
const {
  client,
  sdk,
  snapshot,
  state,
  error,
  closeCode,
  route,
  routeLoaded,
  callState,
  chatAccess,
  chatParams,
  guestName,
  enter,
  control,
  endHostMute,
  refreshStatus,
  leave: disconnect,
  isRecovering,
  guestProof,
  encryption,
} = useConnection(
  props.meetingId,
  props.route,
  () => emit('reload-route'),
  (tracks) => {
    void setPreview('mic', Boolean(tracks.mic))
    void setPreview('camera', Boolean(tracks.camera))
    toast.info(__('Restarting the call with end-to-end encryption'))
  },
)

const { areCaptionsAvailable, isCaptionsEnabled, captionLines, toggleCaptions } = useCaptions(
  client,
  snapshot,
  () => state.value === 'joined' && route.value.captions,
)
useMediaEffects(client, snapshot)

const previewDetails = useQuery(api.meet.rooms.preview, () => ({ meeting_id: props.meetingId }))
const title = computed(() => previewDetails.data?.title || props.meetingId)
usePageMeta(() => appPageMeta(title.value, 'Meet'))
onScopeDispose(
  useRootStore().registerPaletteGroups('meet-meeting', [
    {
      commands: [
        {
          id: 'meet-copy-link',
          label: __('Copy meeting link'),
          enterHint: __('copy meeting link'),
          icon: 'lucide-link-2',
          keywords: ['share', 'url'],
          run: copyMeetingLink,
        },
      ],
    },
  ]),
)
const local = computed(() => {
  const participant = snapshot.value?.participants.find((peer) => peer.local)
  return {
    user_id: participant?.connection ?? 'local',
    full_name: participant?.name || guestName.value || session.user.value?.fullName || __('You'),
    is_guest: session.status.value !== 'authenticated',
  }
})
const callChat = createChat(chatParams, undefined, () => encryption.value, refreshStatus)
const chatUser = computed(() => ({
  user_id: chatAccess.value?.participantId,
  full_name: local.value.full_name,
}))
const activity = useCallActivity(callChat.activity, { currentUser: chatUser })
const isReactionPickerOpen = ref(false)
const isHandRaised = computed(() =>
  activity.hands.isHandRaised(chatAccess.value?.participantId ?? ''),
)
const connection = useConnectionState()
const isJoiningNewMeeting = ref(connection.justCreated === props.meetingId)
const isEntering = computed(() => isJoiningNewMeeting.value || state.value === 'connecting')
const previewMic = shallowRef<MediaStreamTrack>()
const previewCamera = shallowRef<MediaStreamTrack>()
const previewTracks = computed(() => ({ camera: previewCamera.value, mic: previewMic.value }))
const chatAvatars = computed<Record<string, string>>(() => ({
  ...Object.fromEntries(
    (route.value.participants ?? []).flatMap((person) =>
      person.avatar_url ? [[person.subject, person.avatar_url]] : [],
    ),
  ),
  ...callState.value?.chatAvatars,
}))
const expectedParticipants = computed(() =>
  (route.value.participants ?? []).filter((person) => person.user_id !== session.user.value?.id),
)
const {
  grid,
  participants,
  peers,
  localTracks,
  remoteAudioIds,
  remoteAudioBlocked,
  resumeRemoteAudio,
  setRemoteAudio,
  startSpeakerDetection,
} = useStage(
  computed(() =>
    snapshot.value?.participants.some((peer) => peer.local) ? snapshot.value : undefined,
  ),
  local,
  (element, track, ...handlers) => {
    if (sdk.value) return sdk.value.attachTrack(element, track, ...handlers)
    element.srcObject = new MediaStream([track])
    return () => (element.srcObject = null)
  },
  client,
  () => {
    toast.error(__('Could not update video quality.'))
  },
  previewTracks,
  activity,
  chatAvatars,
  expectedParticipants,
)
const hostId = computed(() => peers.value.find((peer) => peer.role === 'host')?.connection ?? '')
const cohostIds = computed(() =>
  peers.value.filter((peer) => peer.role === 'cohost').map((peer) => peer.connection),
)
const isHost = computed(() => state.value === 'joined' && callState.value?.role === 'host')
const isCohost = computed(() => state.value === 'joined' && callState.value?.role === 'cohost')
const canManage = computed(() => isHost.value || isCohost.value)
const socket = useSocket()
const contentShare = provideContentShare({
  meetingId: props.meetingId,
  socket,
  grid,
  localUserId: getCookieSessionUser,
  canModerate: () => canManage.value,
  isJoined: () => state.value === 'joined',
  guestProof,
})
const guestRealtime = createGuestRealtimeLifecycle({
  socket,
  meetingId: props.meetingId,
  readSession: () => {
    const proof = guestProof()
    if (!proof || state.value !== 'joined') return null
    return { guestId: proof.guest_id, guestSessionToken: proof.guest_session_token }
  },
  onError: (error) => console.error('Guest realtime subscription failed:', error),
})
watch(
  () => state.value === 'joined' && !!guestProof(),
  (subscribed) => {
    if (subscribed) guestRealtime.start()
    else guestRealtime.stop()
  },
  { immediate: true },
)
onScopeDispose(() => guestRealtime.stop())
const isShareDocumentOpen = ref(false)
const isToolbarVisible = ref(true)
const isHeaderHeld = ref(false)
const isLeaving = ref(false)
const isOnStage = computed(
  () =>
    isLeaving.value || isEntering.value || ['conflict', 'waiting', 'joined'].includes(state.value),
)
const headerVisible = computed(
  () =>
    !isOnStage.value ||
    (!autoHideToolbar.value && !contentShare.share.value) ||
    isToolbarVisible.value,
)
watch(isOnStage, (onStage) => {
  if (!onStage) isToolbarVisible.value = true
})
const recording = useRecording(
  client,
  snapshot,
  () => canManage.value && route.value.recording,
  () => route.value.transcription,
)
const recordingDialogOpen = ref(false)
const recordingStopOpen = ref(false)
function manageRecording() {
  if (recording.isLive.value) recordingStopOpen.value = true
  else recordingDialogOpen.value = true
}
async function stopRecording() {
  await recording.stop()
  recordingStopOpen.value = false
}
const peopleOpen = ref(false)
const chatStore = useChatStore()
const chatNames = computed(() =>
  Object.fromEntries(peers.value.map((peer) => [peer.subject, peer.name ?? peer.subject])),
)
const participantNames = computed(() =>
  Object.fromEntries(peers.value.map((peer) => [peer.connection, peer.name ?? peer.subject])),
)
const diagnostics = useDiagnostics({
  client,
  snapshot,
  route,
  active: computed(() => state.value === 'joined' && showStatsForNerds.value),
})
function toggleStatsForNerds() {
  setShowStatsForNerds(!showStatsForNerds.value)
}
async function reportProblem() {
  const { openProblemReportEmail } = await import('../utils/diagnostics/problemReport')
  await openProblemReportEmail(await diagnostics.buildProblemReport(props.meetingId))
}
const captionParticipants = computed(() =>
  Object.fromEntries(
    peers.value.map((peer) => [
      peer.connection,
      { full_name: peer.name, avatar: chatAvatars.value[peer.subject] },
    ]),
  ),
)

const chat = useChat({
  chatStore,
  currentUser: { currentUser: chatUser },
  transport: callChat.transport,
})
const panelOpen = computed(() => peopleOpen.value || chatStore.isChatOpen)

function openPeople() {
  chatStore.isChatOpen = false
  peopleOpen.value = true
}
function toggleChat() {
  peopleOpen.value = false
  chatStore.toggleChat()
}
const { showMeetingNotification, clearMeetingNotifications } = useMeetingNotifications({
  chatOpen: () => chatStore.isChatOpen,
  toggleChat,
  avatarFor: (id) => chatAvatars.value[id],
})

function unpinChatMessage() {
  const id = chatStore.pinnedMessage?.messageId
  if (id) chat.pinMessage(id, 'unpin')
}

const chimePlayer = createChimePlayer(() => selectedSpeakerId.value)
const chimes = createMeetingChimes({
  play: (chime) => void chimePlayer.play(chime),
  isEnabled: isChimeEnabled,
})
onScopeDispose(() => {
  chimes.dispose()
  chimePlayer.close()
})
function notifyActivity(notification: Parameters<typeof showMeetingNotification>[0]) {
  showMeetingNotification(notification)
  chimes.chatArrived()
}

chatStore.$reset()
watch(
  () => state.value === 'joined',
  (joined, _, onCleanup) => {
    if (!joined) return
    const disposeEvents = chat.setupChatEvents(notifyActivity)
    const disposeActivity = activity.setup(notifyActivity, chimes.handRaised)
    const stopAccess = watch(chatAccess, callChat.setAccess, { immediate: true })
    onCleanup(() => {
      stopAccess()
      callChat.setAccess(undefined)
      disposeEvents()
      clearMeetingNotifications()
      disposeActivity()
      isReactionPickerOpen.value = false
      chatStore.$reset()
    })
  },
  { immediate: true },
)

useForcedDarkTheme()
const showPreview = computed(() => !isOnStage.value && state.value !== 'closed')
watchEffect(() =>
  document.documentElement.classList.toggle('meet-in-call', state.value === 'joined'),
)
onScopeDispose(() => document.documentElement.classList.remove('meet-in-call'))
const { isMobile } = useResponsiveGrid()
const isFullscreen = ref(false)
const syncFullscreen = () => {
  isFullscreen.value = Boolean(document.fullscreenElement)
}
async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    toast.error(__('Could not change full screen mode.'))
  }
}

const departureOpen = ref(false)
async function confirmDeparture() {
  if (canManage.value) {
    departureOpen.value = true
    return
  }
  if (
    await confirm({
      title: __('Leave meeting?'),
      message: __('You will be disconnected from the meeting.'),
      confirmLabel: __('Leave meeting'),
      cancelLabel: __('Stay'),
      destructive: true,
    })
  )
    await leave()
}

const CONNECTING_TOAST_ID = 'meet-connecting'
const CONNECTING_TOAST_DELAY_MS = 5000
const RECONNECTING_TOAST_ID = 'meet-reconnecting'
const AUDIO_BLOCKED_TOAST_ID = 'meet-audio-blocked'
const ENDED_BY_MEETING = new Set([
  'removed',
  'banned',
  'ended',
  'denied',
  'session_ended',
  'room_ended',
])

watch(error, (message) => {
  if (!message || state.value === 'closed') return
  toast.error(message)
  error.value = ''
})
watch(state, (current) => {
  if (current !== 'closed' || !ENDED_BY_MEETING.has(closeCode.value)) return
  toast.dismiss()
  if (error.value) toast.error(error.value)
  void router.push({ name: 'meet-home' })
})
watch(
  isEntering,
  (entering, _, onCleanup) => {
    if (!entering) return
    const timer = setTimeout(
      () =>
        toast.loading(__('Connecting…'), {
          id: CONNECTING_TOAST_ID,
          duration: Number.POSITIVE_INFINITY,
        }),
      CONNECTING_TOAST_DELAY_MS,
    )
    onCleanup(() => {
      clearTimeout(timer)
      toast.dismiss(CONNECTING_TOAST_ID)
    })
  },
  { immediate: true },
)
watch(isRecovering, (recovering) => {
  if (recovering)
    toast.loading(__('Reconnecting…'), {
      id: RECONNECTING_TOAST_ID,
      duration: Number.POSITIVE_INFINITY,
    })
  else {
    toast.dismiss(RECONNECTING_TOAST_ID)
    void refreshStatus()
  }
})
watch(remoteAudioBlocked, (blocked) => {
  if (blocked)
    toast(__('Your browser paused meeting audio.'), {
      id: AUDIO_BLOCKED_TOAST_ID,
      duration: Number.POSITIVE_INFINITY,
      action: { label: __('Enable audio'), onClick: resumeRemoteAudio },
    })
  else toast.dismiss(AUDIO_BLOCKED_TOAST_ID)
})

const aloneCallReminder = useAloneCallReminder(() => {
  if (state.value !== 'joined') return 'inactive'
  if (isRecovering.value) return 'reconnecting'
  return peers.value.some((peer) => !peer.local) ? 'shared' : 'alone'
})

const isPresenting = computed(() => Boolean(localTracks.value.screen))
const presenceNotifier = createPresenceNotifier({
  sink: {
    show: ({ id, message, description, person }) => {
      toast(message, {
        id,
        description,
        position: 'top-right',
        icon: h(MeetAvatar, { image: person.avatar, label: person.name, size: 'sm' }),
        duration: PRESENCE_TOAST_DURATION_MS,
        onAutoClose: () => presenceNotifier.closed(id),
        onDismiss: () => presenceNotifier.closed(id),
      })
    },
    dismiss: (id) => toast.dismiss(id),
  },
  participantCount: () => peers.value.length,
  isEnabled: () => presenceToastsEnabled.value && state.value === 'joined',
  isPresenting: () => isPresenting.value,
})
watch([isPresenting, presenceToastsEnabled, state], () => presenceNotifier.sync())
onScopeDispose(() => presenceNotifier.dispose())

watch([peers, state], ([current, currentState], [previous, previousState]) => {
  if (currentState !== 'joined' || previousState !== 'joined' || isRecovering.value) return
  const existing = new Set(previous.map((peer) => peer.subject))
  const present = new Set(current.map((peer) => peer.subject))
  for (const peer of current) {
    if (peer.local || existing.has(peer.subject)) continue
    const name = peer.name || peer.subject
    presenceNotifier.joined({
      id: peer.subject,
      name,
      avatar: chatAvatars.value[peer.subject],
    })
  }
  for (const peer of previous) {
    if (peer.local || present.has(peer.subject)) continue
    presenceNotifier.left({
      id: peer.subject,
      name: peer.name || peer.subject,
      avatar: chatAvatars.value[peer.subject],
    })
  }
})

const waitingUsers = computed(() =>
  (callState.value?.waiting ?? []).map((user) => ({
    userId: user.user_id,
    name: user.full_name,
    isGuest: user.is_guest,
  })),
)
const hasCallClosed = computed(
  () => state.value === 'joined' && snapshot.value?.state === 'closed' && !isRecovering.value,
)
watch(
  (): MeetingSituation => ({
    state: hasCallClosed.value ? 'closed' : state.value,
    recovering: isRecovering.value,
    participants: peers.value.length,
    company: peers.value.filter((peer) => !peer.local).map((peer) => peer.subject),
    presenting: isPresenting.value,
    managing: canManage.value,
    waiting: waitingUsers.value.map((user) => user.userId),
    recording: recording.isLive.value,
  }),
  chimes.update,
  { immediate: true },
)

function lowerHand(connection: string) {
  const target = peers.value.find((participant) => participant.connection === connection)
  if (target) void activity.lowerHand(target.subject)
}
async function targetAction(action: HostAction, id: string) {
  const peer = peers.value.find((participant) => participant.connection === id)
  if (!peer) return
  let target = callState.value?.participants?.[peer.subject]
  if (!target) {
    await refreshStatus()
    target = callState.value?.participants?.[peer.subject]
  }
  if (target) void control(action, target)
}
provide('isCurrentUserHost', canManage)
provide('hostControls', {
  muteParticipant: (id: string) => targetAction('mute', id),
  kickParticipant: (id: string, ban: boolean) => targetAction(ban ? 'ban' : 'remove', id),
})
async function endForEveryone() {
  departureOpen.value = false
  if (
    await confirm({
      title: __('End call for everyone?'),
      message: __('Everyone will be disconnected from the meeting.'),
      confirmLabel: __('End call'),
      cancelLabel: __('Stay'),
      destructive: true,
    })
  )
    await control('end')
}

const previewElement = shallowRef<HTMLVideoElement | null>(null)
const micPermission = ref(false)
const cameraPermission = ref(false)
const previewStream = computed(() => {
  const tracks = [previewMic.value, previewCamera.value].filter((track) => track !== undefined)
  return tracks.length ? new MediaStream(tracks) : null
})
watchEffect(() => {
  if (previewElement.value) previewElement.value.srcObject = previewStream.value
})
const previewGeneration = { mic: 0, camera: 0 }
const opening = ref({ mic: false, camera: false })
const previewTrack = (source: 'mic' | 'camera') => (source === 'mic' ? previewMic : previewCamera)
const isOn = (source: 'mic' | 'camera') =>
  Boolean(localTracks.value[source] ?? previewTrack(source).value) || opening.value[source]
const deviceId = (source: 'mic' | 'camera') =>
  source === 'mic' ? selectedMicId.value : selectedCameraId.value
async function setPreview(source: 'mic' | 'camera', enabled: boolean) {
  const generation = ++previewGeneration[source]
  const target = previewTrack(source)
  opening.value[source] = enabled
  if (!enabled) {
    target.value?.stop()
    target.value = undefined
    return
  }
  try {
    const captured = await openInput(source, deviceId(source))
    if (previewGeneration[source] !== generation) {
      for (const track of captured.getTracks()) track.stop()
      return
    }
    target.value?.stop()
    target.value = captured.getTracks()[0]
    ;(source === 'mic' ? micPermission : cameraPermission).value = true
  } catch (cause) {
    if (previewGeneration[source] === generation) {
      console.error(`Could not open the ${source}:`, cause)
      toast.error(
        captureErrorMessage(source, cause, {
          mic: __('Could not open the microphone.'),
          camera: __('Could not open the camera.'),
        }),
      )
    }
  } finally {
    if (previewGeneration[source] === generation) opening.value[source] = false
  }
}

function togglePreview(source: 'mic' | 'camera') {
  const enabled = !isOn(source)
  ;(source === 'mic' ? setMicEnabled : setCameraEnabled)(enabled)
  void setPreview(source, enabled)
}
async function toggleSource(
  source: Source,
  enabled = !(source === 'screen' ? localTracks.value.screen : isOn(source)),
) {
  if (source === 'mic' && enabled) endHostMute()
  if (!enabled && source !== 'screen') void setPreview(source, false)
  const change = () =>
    withDefaultDevice(source === 'screen' ? '' : deviceId(source), async (id) =>
      client.value?.setSource(source, enabled, id || undefined),
    )
  try {
    try {
      await change()
    } catch (cause) {
      if (source === 'screen' || !previewTrack(source).value) throw cause
      void setPreview(source, false)
      await change()
    }
    if (source !== 'screen') (source === 'mic' ? setMicEnabled : setCameraEnabled)(enabled)
    if (source === 'mic' && enabled && isHandRaised.value) {
      await callChat.activity.sendRaiseHand(false).catch((error: unknown) => {
        console.error('Failed to lower hand on unmute:', error)
      })
    }
  } catch (cause) {
    console.error(`Could not change the ${source}:`, cause)
    toast.error(
      source === 'screen'
        ? __('Could not change screen sharing.')
        : captureErrorMessage(source, cause, {
            mic: __('Could not change the microphone.'),
            camera: __('Could not change the camera.'),
          }),
    )
  }
}

async function changeDevice(event: unknown) {
  if (!event || typeof event !== 'object' || !('type' in event) || !('deviceId' in event)) return
  const change = event
  const id = change.deviceId
  if (typeof id !== 'string') return
  if (change.type === 'speaker') {
    if (state.value === 'joined' && client.value?.speakerSupported) {
      await client.value.selectSpeaker(id).catch(() => {
        toast.error(__('Could not change the speaker.'))
      })
    }
    return
  }
  if (change.type !== 'microphone' && change.type !== 'camera') return
  const source = change.type === 'microphone' ? 'mic' : 'camera'
  if (state.value === 'joined' && localTracks.value[source]) {
    await client.value?.selectDevice(source, id).catch(() => {
      toast.error(__('Could not change the input device.'))
    })
  } else if (isOn(source)) {
    await setPreview(source, true)
  }
}

function releasePreview() {
  void setPreview('mic', false)
  void setPreview('camera', false)
}
function join(name?: string) {
  startSpeakerDetection()
  void enter({
    name,
    async onJoined() {
      for (const source of ['mic', 'camera'] as const) {
        if (state.value === 'joined' && isOn(source)) await toggleSource(source, true)
        void setPreview(source, false)
      }
      if (selectedSpeakerId.value && client.value?.speakerSupported) {
        await client.value.selectSpeaker(selectedSpeakerId.value).catch(() => {})
      }
    },
  })
}
async function leave() {
  departureOpen.value = false
  peopleOpen.value = false
  const leftMeetingId = props.meetingId
  isLeaving.value = true
  guestRealtime.stop()
  const goHome = () => router.push({ name: 'meet-home' })
  const signedIn = session.status.value === 'authenticated'
  const sharing = contentShare.leave()
  const departure = disconnect(signedIn ? goHome().finally(() => sharing) : sharing).catch(() =>
    console.error('Could not confirm departure with the meeting service'),
  )
  toast.dismiss()
  if (signedIn)
    toast.success(__('You left the meeting'), {
      duration: 8000,
      action: {
        label: __('Rejoin'),
        onClick: () =>
          void departure.then(() =>
            router.push({ name: 'meet-meeting', params: { meetingId: leftMeetingId } }),
          ),
      },
    })
  await departure
  if (!signedIn) await goHome()
}

onMounted(async () => {
  document.addEventListener('fullscreenchange', syncFullscreen)
  loadMediaPreferences()
  opening.value = { mic: micEnabled.value, camera: cameraEnabled.value }
  await routeLoaded
  if (isDisposed) return
  connection.justCreated = ''
  import('./Home.vue').catch(handleLoadFailure)
  if (opening.value.mic) void setPreview('mic', true)
  if (opening.value.camera) void setPreview('camera', true)
  if (isJoiningNewMeeting.value) join()
  isJoiningNewMeeting.value = false
})
onBeforeRouteLeave(() => {
  if (connection.justCreated === props.meetingId) connection.justCreated = ''
  return state.value === 'joined' && !isLeaving.value
    ? confirm({
        title: __('Leave meeting?'),
        message: __('You will be disconnected from the meeting.'),
        confirmLabel: __('Leave meeting'),
        cancelLabel: __('Stay'),
        destructive: true,
      })
    : true
})
const toggleMicrophone = async () =>
  state.value === 'joined' ? toggleSource('mic') : togglePreview('mic')
const toggleCamera = async () =>
  state.value === 'joined' ? toggleSource('camera') : togglePreview('camera')
meetingControls.toggleMicrophone = toggleMicrophone
meetingControls.toggleCamera = toggleCamera
watchEffect(() => {
  meetingControls.isMicOn = isOn('mic')
})
let isDisposed = false
onScopeDispose(() => {
  isDisposed = true
  toast.dismiss(RECONNECTING_TOAST_ID)
  toast.dismiss(AUDIO_BLOCKED_TOAST_ID)
  document.removeEventListener('fullscreenchange', syncFullscreen)
  if (meetingControls.toggleMicrophone === toggleMicrophone) {
    meetingControls.toggleMicrophone = async () => {}
    meetingControls.toggleCamera = async () => {}
    meetingControls.isMicOn = false
  }
  releasePreview()
})
</script>
