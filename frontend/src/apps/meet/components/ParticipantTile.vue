<template>
  <div
    ref="tile"
    class="participant-tile group relative rounded-7 overflow-hidden min-h-0"
    :class="tileBackgroundClass"
    :data-testid="`participant-tile-${participant.user_id}`"
    :data-active-speaker="String(isActiveSpeaker)"
    :data-audio-enabled="String(isAudioEnabled)"
    :data-video-enabled="String(isVideoEnabled)"
    :data-tile-id="`${pinType}-${tileId}`"
    @mouseenter="isTileHovered = true"
    @mouseleave="isTileHovered = false"
  >
    <video
      :ref="videoRef"
      :data-participant-id="participant.user_id"
      class="block w-full h-full remote-video"
      :class="[
        videoFit === 'fit' ? 'object-contain' : 'object-cover',
        videoBackgroundClass,
        { invisible: isVideoPaused },
        zoom > 1 && (panning ? 'cursor-grabbing' : 'cursor-grab touch-none'),
        smoothZoom && 'transition-transform duration-150 ease-out',
      ]"
      :style="{ transform: videoTransform }"
      :data-zoom="zoom"
      autoplay
      muted
      playsinline
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerEnd"
      @pointercancel="onPointerEnd"
      @dblclick.stop="toggleZoom"
    />

    <LocalScreenShareCover
      v-if="participant.isLocalScreenShare && showBlur"
      :show-copy="showScreenShareCopy"
    />

    <div
      v-if="showAvatar && (!isVideoEnabled || isVideoPaused) && !participant.isLocalScreenShare"
      class="absolute inset-0 flex items-center justify-center pointer-events-none"
      :class="avatarBackgroundClass"
    >
      <div class="participant-avatar">
        <MeetAvatar
          size="3xl"
          :image="participant.avatar"
          :label="participant.user_name || participant.initials"
        />
      </div>
    </div>

    <NamePill :name="resolvedDisplayName" :size="labelSize" :position="labelPosition">
      <span v-if="isVideoPaused" role="img" :aria-label="__('Video paused')" class="shrink-0">
        <lucide-pause class="block size-3" aria-hidden="true" />
      </span>
      <template v-if="showAudioState">
        <AudioIndicator
          v-if="isAudioEnabled && audioStream"
          :media-stream="audioStream"
          :is-active="true"
          :max-height="12"
          :sensitivity="3.0"
          active-color-class="bg-white"
        />
        <lucide-mic-off
          v-else-if="!isAudioEnabled"
          class="w-3 h-3 shrink-0 -scale-x-100 text-white"
        />
      </template>
    </NamePill>

    <div
      v-if="showReaction && currentReaction"
      class="absolute top-1 px-2 py-1 rounded-4 text-2xl pointer-events-none animate-pop"
      :class="{ 'left-2': !isHandRaised, 'left-10': isHandRaised }"
      :aria-label="__('Reaction {0} from {1}', [currentReaction.emoji, resolvedDisplayName])"
      role="img"
    >
      <span class="text-3xl">{{ currentReaction.emoji }}</span>
    </div>

    <div
      v-if="showRaisedHand && isHandRaised"
      class="absolute top-2 left-2 px-2 py-1 rounded-full !bg-[#e54e17] text-white pointer-events-none flex items-center justify-center"
      :aria-label="__('{0} has raised their hand', [resolvedDisplayName])"
    >
      <lucide-hand class="w-4 h-4" :class="{ wave: isAnimating }" />
    </div>

    <NetworkIndicator
      v-if="showNetworkState"
      class="absolute top-2 right-2"
      :health="isLocal ? meetingCtx?.networkHealth?.value : undefined"
      :quality="
        isLocal ? (meetingCtx ?? stage)?.localNetworkQuality?.value : participant.networkQuality
      "
      :updated-at="participant.networkQualityUpdatedAt"
      :participant-name="resolvedDisplayName"
      :is-local="isLocal"
    />

    <div
      v-if="showActionToolbar"
      class="absolute bottom-2 right-2 flex items-center gap-0.5 rounded-full bg-gray-700 p-0.5 text-white opacity-100 [@media(hover:hover)]:opacity-0 group-hover:opacity-70 has-[:focus-visible]:!opacity-100 hover:!opacity-100 transition-opacity ring-1 ring-gray-800"
      :class="{ '!opacity-100': isTileMenuOpen }"
      @click.stop
    >
      <Button
        v-if="canShowPinButton"
        variant="ghost"
        size="xs"
        class="!rounded-full !text-white hover:!bg-gray-600"
        :class="{ '!bg-gray-600': isPinned }"
        :tooltip="
          isTileHovered ? (isPinned ? __('Unpin participant') : __('Pin participant')) : undefined
        "
        @click="togglePin"
      >
        <template #icon>
          <lucide-pin-off v-if="isPinned" class="w-3.5 h-3.5" />
          <lucide-pin v-else class="w-3.5 h-3.5" />
        </template>
      </Button>
      <Button
        v-if="canResumeVideo"
        variant="ghost"
        size="xs"
        icon="lucide-play"
        class="!rounded-full !text-white hover:!bg-gray-600"
        :aria-label="__('Resume video')"
        @click="emit('toggle-video-pause')"
      />
      <Button
        v-if="canShowHostControls && isAudioEnabled"
        variant="ghost"
        size="xs"
        class="!rounded-full !text-white hover:!bg-gray-600"
        :tooltip="isTileHovered ? __('Mute participant') : undefined"
        @click="handleMute"
      >
        <template #icon>
          <lucide-mic-off class="w-3.5 h-3.5 -scale-x-100" />
        </template>
      </Button>
      <Button
        v-if="canShowHostControls"
        variant="ghost"
        size="xs"
        class="!rounded-full !text-white hover:!bg-gray-600"
        :tooltip="isTileHovered ? __('Remove participant') : undefined"
        @click="confirmRemove"
      >
        <template #icon>
          <lucide-user-x class="w-3.5 h-3.5" />
        </template>
      </Button>
      <Dropdown
        v-if="tileActions.length"
        v-model:open="isTileMenuOpen"
        :options="tileActions"
        side="top"
        align="end"
      >
        <Button
          variant="ghost"
          size="xs"
          icon="lucide-ellipsis"
          class="!rounded-full !text-white hover:!bg-gray-600"
          :aria-label="__('Tile options for {0}', [resolvedDisplayName])"
        />
      </Dropdown>
    </div>
    <Button
      v-if="isFullscreen"
      class="exit-tile-fullscreen absolute right-3 top-3"
      icon="lucide-minimize"
      :aria-label="__('Exit full screen')"
      :tooltip="__('Exit full screen')"
      @click="exitFullscreen"
    />
  </div>
</template>

<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import LucideHand from '~icons/lucide/hand'
import LucideMicOff from '~icons/lucide/mic-off'
import LucidePause from '~icons/lucide/pause'
import LucidePin from '~icons/lucide/pin'
import LucidePinOff from '~icons/lucide/pin-off'
import LucideUserX from '~icons/lucide/user-x'
import { Button, Dropdown, toast, type DropdownActionOption } from 'frappe-ui'
import {
  computed,
  inject,
  onMounted,
  onUnmounted,
  ref,
  watch,
  type ComputedRef,
  type Ref,
} from 'vue'

import { translate as __ } from '@/platform/translation'

import { useAudioStream } from '../composables/useAudioLevels'
import { useMeetingContext } from '../composables/useMeetingContext'
import { useMeetingStage } from '../composables/useMeetingStage'
import { defaultVideoFit, type VideoFit } from '../data/mediaPreferences'
import { confirmRemoveParticipant } from '../utils/confirmRemoveParticipant'
import type { Participant } from '../utils/media/ParticipantManager'
import AudioIndicator from './AudioIndicator.vue'
import LocalScreenShareCover from './LocalScreenShareCover.vue'
import MeetAvatar from './MeetAvatar.vue'
import NamePill from './NamePill.vue'
import NetworkIndicator from './NetworkIndicator.vue'

type TileSize = 'xs' | 'sm' | 'md'
type TilePosition = 'bottom-left' | 'top-left' | 'top-right' | 'bottom-right'

interface Props {
  participant: Participant
  isLocal?: boolean
  isVideoEnabled?: boolean
  isVideoPaused?: boolean
  interactive?: boolean
  isAudioEnabled?: boolean
  isActiveSpeaker?: boolean
  videoRef: (el: unknown) => void
  labelSize?: TileSize
  labelPosition?: TilePosition
  pinType?: 'screenshare' | 'participant'
  pinId?: string | null
  showPinButton?: boolean
  showAvatar?: boolean
  showReaction?: boolean
  showRaisedHand?: boolean
  showAudioState?: boolean
  audioStream?: MediaStream | null
  showNetworkState?: boolean
  tileBackgroundClass?: string
  avatarBackgroundClass?: string
  videoBackgroundClass?: string
  displayName?: string
}

const props = withDefaults(defineProps<Props>(), {
  isLocal: false,
  isVideoEnabled: true,
  isVideoPaused: false,
  interactive: false,
  isAudioEnabled: true,
  isActiveSpeaker: false,
  labelSize: 'md',
  labelPosition: 'bottom-left',
  pinType: 'participant',
  pinId: null,
  showPinButton: true,
  showAvatar: true,
  showReaction: true,
  showRaisedHand: true,
  showAudioState: true,
  audioStream: null,
  showNetworkState: true,
  tileBackgroundClass: 'bg-surface-gray-3',
  avatarBackgroundClass: 'bg-surface-gray-3',
  videoBackgroundClass: '',
  displayName: '',
})

const emit = defineEmits<{
  'toggle-video-pause': []
}>()
const tile = ref<HTMLElement | null>(null)
const videoFitOverride = ref<VideoFit>()
const videoFit = computed(
  () =>
    videoFitOverride.value ??
    (props.interactive ? defaultVideoFit.value : undefined) ??
    (props.pinType === 'screenshare' ? 'fit' : 'fill'),
)
const isFullscreen = ref(false)
const isTileMenuOpen = ref(false)
const MAX_ZOOM = 4
const zoom = ref(1)
const panX = ref(0)
const panY = ref(0)
const panning = ref(false)
const smoothZoom = ref(false)
const scrollZoom = ref(false)

const canZoomVideo = computed(
  () =>
    props.interactive &&
    props.isVideoEnabled &&
    !props.isVideoPaused &&
    !props.participant.isLocalScreenShare,
)

const videoTransform = computed(() => {
  const mirror = props.isLocal ? ' scaleX(-1)' : ''
  return `translate(${panX.value}px, ${panY.value}px) scale(${zoom.value})${mirror} translateZ(0)`
})

function clampPan() {
  const bounds = tile.value
  if (!bounds || zoom.value <= 1) {
    panX.value = 0
    panY.value = 0
    return
  }
  const maxX = ((zoom.value - 1) * bounds.clientWidth) / 2
  const maxY = ((zoom.value - 1) * bounds.clientHeight) / 2
  panX.value = Math.min(maxX, Math.max(-maxX, panX.value))
  panY.value = Math.min(maxY, Math.max(-maxY, panY.value))
}

function resetZoom() {
  zoom.value = 1
  panX.value = 0
  panY.value = 0
  scrollZoom.value = false
}

function zoomBy(factor: number, smooth: boolean, anchor?: { x: number; y: number }) {
  const next = Math.min(MAX_ZOOM, Math.max(1, zoom.value * factor))
  smoothZoom.value = smooth
  if (anchor && zoom.value > 0) {
    const ratio = next / zoom.value
    panX.value = anchor.x - (anchor.x - panX.value) * ratio
    panY.value = anchor.y - (anchor.y - panY.value) * ratio
  }
  zoom.value = next
  if (next === 1) resetZoom()
  else clampPan()
}

function toggleZoom() {
  if (!canZoomVideo.value) return
  if (zoom.value > 1) {
    smoothZoom.value = true
    resetZoom()
    return
  }
  scrollZoom.value = true
  zoomBy(2, true)
}

const pointers = new Map<number, { x: number; y: number }>()
let pinchDistance = 0

function onPointerDown(event: PointerEvent) {
  if (!scrollZoom.value || zoom.value <= 1 || event.button !== 0) return
  const target = event.currentTarget
  if (!(target instanceof HTMLElement)) return
  if (typeof target.setPointerCapture === 'function') {
    try {
      target.setPointerCapture(event.pointerId)
    } catch (error) {
      if (!(error instanceof DOMException)) throw error
    }
  }
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  smoothZoom.value = false
  pinchDistance = pointers.size >= 2 ? fingerDistance() : 0
  panning.value = pointers.size === 1
}

function onPointerMove(event: PointerEvent) {
  const previous = pointers.get(event.pointerId)
  if (!previous || !scrollZoom.value || !tile.value) return
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  if (pointers.size >= 2 && pinchDistance > 0) {
    const distance = fingerDistance()
    const rect = tile.value.getBoundingClientRect()
    const [a, b] = [...pointers.values()]
    zoomBy(distance / pinchDistance, false, {
      x: (a.x + b.x) / 2 - rect.left - rect.width / 2,
      y: (a.y + b.y) / 2 - rect.top - rect.height / 2,
    })
    pinchDistance = distance
    return
  }
  panX.value += event.clientX - previous.x
  panY.value += event.clientY - previous.y
  clampPan()
}

function onPointerEnd(event: PointerEvent) {
  pointers.delete(event.pointerId)
  pinchDistance = pointers.size >= 2 ? fingerDistance() : 0
  panning.value = pointers.size === 1
}

function fingerDistance() {
  const [a, b] = [...pointers.values()]
  if (!a || !b) return 0
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function onWheel(event: WheelEvent) {
  if (!scrollZoom.value || zoom.value <= 1 || !canZoomVideo.value || !tile.value) return
  event.preventDefault()
  const rect = tile.value.getBoundingClientRect()
  zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12, false, {
    x: event.clientX - rect.left - rect.width / 2,
    y: event.clientY - rect.top - rect.height / 2,
  })
}

onMounted(() => tile.value?.addEventListener('wheel', onWheel, { passive: false }))
onUnmounted(() => tile.value?.removeEventListener('wheel', onWheel))

watch(canZoomVideo, (enabled) => {
  if (!enabled) resetZoom()
})

useEventListener(document, 'fullscreenchange', () => {
  isFullscreen.value = !!tile.value && document.fullscreenElement === tile.value
})

async function enterFullscreen() {
  try {
    await tile.value?.requestFullscreen()
  } catch {
    toast.error(__('Could not enter full screen'))
  }
}

async function exitFullscreen() {
  if (document.fullscreenElement !== tile.value) return
  try {
    await document.exitFullscreen()
  } catch {
    toast.error(__('Could not exit full screen'))
  }
}

const tileActions = computed(() => {
  const actions: DropdownActionOption[] = []
  if (!props.interactive) return actions

  if (
    props.isVideoEnabled &&
    !props.isVideoPaused &&
    !props.participant.isLocalScreenShare &&
    document.fullscreenEnabled
  ) {
    actions.push({
      label: __('Enter full screen'),
      icon: 'lucide-maximize',
      onClick: enterFullscreen,
    })
  }
  if (props.pinType === 'participant' && props.isVideoEnabled && !props.isVideoPaused) {
    actions.push({
      label: videoFit.value === 'fit' ? __('Fill tile') : __('Fit video to tile'),
      icon: 'lucide-square-dimensions',
      onClick: () => (videoFitOverride.value = videoFit.value === 'fit' ? 'fill' : 'fit'),
    })
  }
  if (canZoomVideo.value && zoom.value < MAX_ZOOM) {
    actions.push({
      label: __('Zoom in'),
      icon: 'lucide-zoom-in',
      onClick: () => {
        scrollZoom.value = true
        zoomBy(zoom.value === 1 ? 2 : 1.5, true)
      },
    })
  }
  if (canZoomVideo.value && zoom.value > 1) {
    actions.push({
      label: __('Reset zoom'),
      icon: 'lucide-zoom-out',
      onClick: () => {
        smoothZoom.value = true
        resetZoom()
      },
    })
  }
  if (
    props.pinType === 'participant' &&
    !props.isLocal &&
    props.isVideoEnabled &&
    !props.isVideoPaused
  ) {
    actions.push({
      label: __('Pause video'),
      icon: 'lucide-pause',
      onClick: () => {
        isTileMenuOpen.value = false
        emit('toggle-video-pause')
      },
    })
  }
  return actions
})

watch(
  () => tileActions.value.length,
  (length) => {
    if (length === 0) isTileMenuOpen.value = false
  },
)

const meetingCtx = useMeetingContext()
const stage = useMeetingStage()
const grid = stage?.grid ?? meetingCtx?.gridLayout
const isCurrentUserHost = inject<Ref<boolean> | ComputedRef<boolean>>(
  'isCurrentUserHost',
  ref(false),
)
const hostControls = inject<{
  muteParticipant: (participantId: string) => void
  kickParticipant: (participantId: string, ban: boolean) => void
}>('hostControls', null)

const tileId = computed(() => props.pinId || props.participant.user_id)

const showBlur = ref(props.participant.isLocalScreenShare)
const isTileHovered = ref(false)

const showScreenShareCopy = computed(() => {
  return !grid?.pinnedTiles.value.length || isPinned.value
})

const { stream } = useAudioStream(props.participant.user_id, {
  mediaState: meetingCtx?.mediaState,
  currentUser: meetingCtx?.currentUser,
})

const audioStream = computed(() => props.audioStream || stream.value)

const resolvedDisplayName = computed(() => {
  return (
    props.displayName ||
    props.participant.user_name ||
    (props.participant.is_guest ? __('Guest') : '')
  )
})

const currentReaction = computed(() => {
  const reactions = stage?.activity?.reactions.value ?? meetingCtx?.reactionStore.reactions
  return reactions?.[props.participant.user_id] ?? null
})

const isHandRaised = computed(() => {
  const hands = stage?.activity?.raisedHands.value ?? meetingCtx?.raiseHandStore?.raisedHands
  return Boolean(hands?.[props.participant.user_id])
})

const isAnimating = ref(false)

watch(isHandRaised, (newValue, oldValue) => {
  if (newValue && !oldValue) {
    isAnimating.value = true
    setTimeout(() => {
      isAnimating.value = false
    }, 1500)
  }
})

const isPinned = computed(() => {
  const pinnedList = grid?.pinnedTiles.value || []
  return pinnedList.some((p) => p.type === props.pinType && p.id === tileId.value)
})

const canShowPinButton = computed(() => {
  return !props.isLocal && props.showPinButton && !!grid?.pinTile && !!tileId.value
})

const togglePin = () => {
  if (!tileId.value || !grid) return
  if (isPinned.value) {
    grid.unpinTile(props.pinType, tileId.value)
  } else {
    grid.pinTile(props.pinType, tileId.value)
  }
}

const canShowHostControls = computed(() => {
  return !props.isLocal && isCurrentUserHost.value && !!hostControls
})

const canResumeVideo = computed(() => props.interactive && props.isVideoPaused)

const showActionToolbar = computed(
  () =>
    canShowPinButton.value ||
    canResumeVideo.value ||
    canShowHostControls.value ||
    tileActions.value.length > 0,
)

const handleMute = () => {
  hostControls?.muteParticipant(props.participant.user_id)
}

const confirmRemove = () =>
  confirmRemoveParticipant({
    name: resolvedDisplayName.value,
    canBan: props.participant.is_guest === true,
    remove: (ban) => hostControls?.kickParticipant(props.participant.user_id, ban),
  })
</script>

<style scoped>
.participant-tile {
  container: meet-tile / inline-size;
}

.participant-tile:fullscreen {
  inset: 0 !important;
  width: 100% !important;
  height: 100% !important;
  transform: none !important;
  opacity: 1;
  pointer-events: auto;
  border-radius: 0;
  background: black;
}

.participant-tile:fullscreen > video {
  object-fit: contain;
}

.participant-tile:fullscreen > :not(video, .exit-tile-fullscreen) {
  display: none;
}
@container meet-tile (min-width: 480px) {
  .participant-avatar {
    transform: scale(1.5);
  }
}
@container meet-tile (min-width: 800px) {
  .participant-avatar {
    transform: scale(2);
  }
}

.remote-video {
  background-color: #000;
  will-change: transform;
  transform: translateZ(0);
}

@-moz-document url-prefix() {
  .remote-video {
    background-color: #111;
    opacity: 0.99;
  }
}

video.remote-video::-moz-focus-inner {
  border: 0;
}

.animate-pop {
  animation: pop 360ms cubic-bezier(0.2, 0.9, 0.3, 1);
}
@keyframes pop {
  0% {
    transform: scale(0.75);
    opacity: 0;
  }
  60% {
    transform: scale(1.08);
    opacity: 1;
  }
  100% {
    transform: scale(1);
    opacity: 1;
  }
}

.wave {
  display: inline-block;
  transform-origin: 70% 70%;
  animation: hand-wave 900ms ease-in-out infinite;
}
@keyframes hand-wave {
  0% {
    transform: rotate(0deg);
  }
  15% {
    transform: rotate(20deg);
  }
  40% {
    transform: rotate(-12deg);
  }
  65% {
    transform: rotate(8deg);
  }
  100% {
    transform: rotate(0deg);
  }
}
</style>
