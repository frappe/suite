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
        zoomClass,
      ]"
      :style="{ transform: zoomTransform }"
      :data-zoom="zoomLevel"
      autoplay
      muted
      playsinline
      @pointerdown="onZoomPointerDown"
      @pointermove="onZoomPointerMove"
      @pointerup="onZoomPointerEnd"
      @pointercancel="onZoomPointerEnd"
      @dblclick.stop="onZoomDoubleClick"
      @loadeddata="hasPicture = true"
      @emptied="hasPicture = false"
    />

    <LocalScreenShareCover
      v-if="participant.isLocalScreenShare && showBlur"
      :show-copy="showScreenShareCopy"
    />

    <Transition leave-active-class="transition-opacity delay-100" leave-to-class="opacity-0">
      <div
        v-if="
          showAvatar &&
          (!isVideoEnabled || isVideoPaused || (!isLocal && !hasPicture)) &&
          !participant.isLocalScreenShare
        "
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
    </Transition>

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
      class="absolute top-2 left-2 px-2 py-1 rounded-full !bg-meet text-white pointer-events-none flex items-center justify-center"
      :aria-label="__('{0} has raised their hand', [resolvedDisplayName])"
    >
      <span class="lucide-hand w-4 h-4" :class="{ wave: isAnimating }" aria-hidden="true" />
    </div>

    <NetworkIndicator
      v-if="showNetworkState"
      class="absolute top-2 right-2"
      :quality="stage?.localNetworkQuality?.value"
    />

    <div class="pointer-events-none absolute inset-x-2 bottom-2 flex items-center gap-2">
      <NamePill :name="resolvedDisplayName" :size="labelSize">
        <span v-if="isVideoPaused" role="img" :aria-label="__('Video paused')" class="shrink-0">
          <span class="lucide-pause block size-3" aria-hidden="true" />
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
          <span
            v-else-if="!isAudioEnabled"
            class="lucide-mic-off w-3 h-3 shrink-0 -scale-x-100 text-white"
            aria-hidden="true"
          />
        </template>
      </NamePill>

      <div
        v-if="showActionToolbar"
        class="pointer-events-auto ml-auto flex h-7 shrink-0 items-center gap-0.5 rounded-full bg-black/60 p-0.5 text-white opacity-100 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 has-[:focus-visible]:!opacity-100 transition-opacity"
        :class="{ '!opacity-100': isTileMenuOpen }"
        @click.stop
      >
        <Button
          v-if="canShowPinButton && !isToolbarFolded"
          variant="ghost"
          size="xs"
          :class="[toolbarButtonClass, { '!bg-white/20': isPinned }]"
          :tooltip="
            isTileHovered ? (isPinned ? __('Unpin participant') : __('Pin participant')) : undefined
          "
          @click="togglePin"
        >
          <template #icon>
            <span v-if="isPinned" class="lucide-pin-off w-3.5 h-3.5" aria-hidden="true" />
            <span v-else class="lucide-pin w-3.5 h-3.5" aria-hidden="true" />
          </template>
        </Button>
        <Button
          v-if="canResumeVideo && !isToolbarFolded"
          variant="ghost"
          size="xs"
          icon="lucide-play"
          :class="toolbarButtonClass"
          :aria-label="__('Resume video')"
          @click="emit('toggle-video-pause')"
        />
        <Button
          v-if="canMute && !isToolbarFolded"
          variant="ghost"
          size="xs"
          :class="toolbarButtonClass"
          :tooltip="isTileHovered ? __('Mute participant') : undefined"
          @click="handleMute"
        >
          <template #icon>
            <span class="lucide-mic-off w-3.5 h-3.5 -scale-x-100" aria-hidden="true" />
          </template>
        </Button>
        <Button
          v-if="canShowHostControls && !isToolbarFolded"
          variant="ghost"
          size="xs"
          :class="toolbarButtonClass"
          :tooltip="isTileHovered ? __('Remove participant') : undefined"
          @click="confirmRemove"
        >
          <template #icon>
            <span class="lucide-user-x w-3.5 h-3.5" aria-hidden="true" />
          </template>
        </Button>
        <Dropdown
          v-if="menuActions.length"
          v-model:open="isTileMenuOpen"
          :options="menuActions"
          side="top"
          align="end"
        >
          <Button
            variant="ghost"
            size="xs"
            icon="lucide-ellipsis"
            :class="toolbarButtonClass"
            :aria-label="__('Tile options for {0}', [resolvedDisplayName])"
          />
        </Dropdown>
      </div>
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
import { useElementSize, useEventListener } from '@vueuse/core'
import { Button, Dropdown, toast, type DropdownActionOption } from 'frappe-ui'
import { computed, inject, ref, watch, type ComputedRef, type Ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import { useMeetingStage } from '../composables/useMeetingStage'
import { useResponsiveGrid } from '../composables/useResponsiveGrid'
import { useTileZoom } from '../composables/useTileZoom'
import { defaultVideoFit, type VideoFit } from '../data/mediaPreferences'
import type { Participant } from '../types'
import { confirmRemoveParticipant } from '../utils/confirmRemoveParticipant'
import AudioIndicator from './AudioIndicator.vue'
import LocalScreenShareCover from './LocalScreenShareCover.vue'
import MeetAvatar from './MeetAvatar.vue'
import NamePill from './NamePill.vue'
import NetworkIndicator from './NetworkIndicator.vue'

type TileSize = 'xs' | 'sm' | 'md'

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
const hasPicture = ref(false)
const isFullscreen = ref(false)
const isTileMenuOpen = ref(false)

const canZoomVideo = computed(
  () =>
    props.interactive &&
    props.isVideoEnabled &&
    !props.isVideoPaused &&
    !props.participant.isLocalScreenShare,
)

const {
  level: zoomLevel,
  transform: zoomTransform,
  videoClass: zoomClass,
  actions: zoomActions,
  onPointerDown: onZoomPointerDown,
  onPointerMove: onZoomPointerMove,
  onPointerEnd: onZoomPointerEnd,
  onDoubleClick: onZoomDoubleClick,
} = useTileZoom(tile, {
  enabled: () => canZoomVideo.value,
  mirror: () => props.isLocal,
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
  actions.push(...zoomActions.value)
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
  if (
    props.pinType === 'screenshare' &&
    isPinned.value &&
    canShowPinButton.value &&
    !grid?.isOnStage('screenshare', tileId.value)
  ) {
    actions.push({
      label: __('Show in main area'),
      icon: 'lucide-maximize-2',
      onClick: () => grid?.spotlight('screenshare', tileId.value),
    })
  }
  if (isPinned.value && canShowPinButton.value && (grid?.pinnedTiles.value.length ?? 0) > 1) {
    actions.push({
      label: __('Unpin all'),
      icon: 'lucide-pin-off',
      onClick: () => grid?.unpinAll(),
    })
  }
  return actions
})

const stage = useMeetingStage()
const grid = stage?.grid
const { maxPinnedPeople } = useResponsiveGrid()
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
  return !grid?.pinnedTiles.value.length || grid.isOnStage(props.pinType, tileId.value)
})

const resolvedDisplayName = computed(() => {
  return (
    props.displayName ||
    props.participant.user_name ||
    (props.participant.is_guest ? __('Guest') : '')
  )
})

const currentReaction = computed(
  () => stage?.activity?.reactions.value[props.participant.user_id] ?? null,
)

const isHandRaised = computed(() =>
  Boolean(stage?.activity?.raisedHands.value[props.participant.user_id]),
)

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
  } else if (props.pinType === 'screenshare') {
    grid.spotlight('screenshare', tileId.value)
  } else if (
    grid.pinnedTiles.value.filter((tile) => tile.type === 'participant').length >=
    maxPinnedPeople.value
  ) {
    toast.info(
      __('You can pin up to {0} people. Unpin someone to pin another.', [maxPinnedPeople.value]),
    )
  } else {
    grid.pinTile(props.pinType, tileId.value)
  }
}

const canShowHostControls = computed(() => {
  return !props.isLocal && isCurrentUserHost.value && !!hostControls
})

const canResumeVideo = computed(() => props.interactive && props.isVideoPaused)

const canMute = computed(() => canShowHostControls.value && props.isAudioEnabled)

const handleMute = () => {
  hostControls?.muteParticipant(props.participant.user_id)
}

const confirmRemove = () =>
  confirmRemoveParticipant({
    name: resolvedDisplayName.value,
    canBan: props.participant.is_guest === true,
    remove: (ban) => hostControls?.kickParticipant(props.participant.user_id, ban),
  })

const foldableActions = computed(() => {
  const actions: DropdownActionOption[] = []
  if (canShowPinButton.value) {
    actions.push({
      label: isPinned.value ? __('Unpin participant') : __('Pin participant'),
      icon: isPinned.value ? 'lucide-pin-off' : 'lucide-pin',
      onClick: togglePin,
    })
  }
  if (canResumeVideo.value) {
    actions.push({
      label: __('Resume video'),
      icon: 'lucide-play',
      onClick: () => emit('toggle-video-pause'),
    })
  }
  if (canMute.value) {
    actions.push({ label: __('Mute participant'), icon: 'lucide-mic-off', onClick: handleMute })
  }
  if (canShowHostControls.value) {
    actions.push({
      label: __('Remove participant'),
      icon: 'lucide-user-x',
      onClick: confirmRemove,
    })
  }
  return actions
})

const toolbarButtonClass =
  '!rounded-full !text-white hover:!bg-white/20 active:!bg-white/30 data-[state=open]:!bg-white/20'

const COMPACT_TILE_WIDTH = 240
const { width: tileWidth } = useElementSize(tile)
const actionCount = computed(() => foldableActions.value.length + tileActions.value.length)
const isToolbarFolded = computed(
  () => tileWidth.value > 0 && tileWidth.value < COMPACT_TILE_WIDTH && actionCount.value > 1,
)
const menuActions = computed(() =>
  isToolbarFolded.value ? [...foldableActions.value, ...tileActions.value] : tileActions.value,
)
const showActionToolbar = computed(() => actionCount.value > 0)

watch(
  () => menuActions.value.length,
  (length) => {
    if (length === 0) isTileMenuOpen.value = false
  },
)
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
  translate: none !important;
  scale: none !important;
  transition: none !important;
  opacity: 1;
  visibility: visible;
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
.participant-avatar {
  transition: transform 200ms ease-out;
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
