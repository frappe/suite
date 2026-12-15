<template>
  <div
    ref="container"
    class="flex-1 min-h-0"
    data-testid="meeting-layout"
    :class="[
      mode === 'sidebar'
        ? 'relative flex flex-col md:flex-row overflow-hidden rounded-6'
        : 'relative h-full rounded-6 overflow-hidden',
      !interactive ? 'pointer-events-none' : '',
    ]"
  >
    <div
      v-if="mode === 'sidebar' && pinnedTiles.length > 0"
      class="relative flex flex-1 gap-3 min-h-0 pointer-events-none"
    >
      <div
        v-for="tile in shownPinnedTiles"
        :key="`${tile.type}-${tile.id}`"
        :ref="(el) => setPinnedPanelRef(el, tile)"
        class="relative rounded-6 overflow-hidden flex-1 h-full"
      ></div>
    </div>

    <TransitionGroup
      name="tile"
      tag="div"
      class="gap-2"
      :class="[
        isDocumentFocused
          ? 'h-0 w-0 overflow-hidden'
          : mode === 'sidebar' && isMobile
            ? 'flex shrink-0 h-[120px] max-h-[120px] mt-3 overflow-x-auto overflow-y-hidden'
            : mode === 'sidebar'
              ? 'grid auto-rows-fr md:auto-rows-[calc((100%-1.5rem)/4)] content-start mt-3 md:mt-0 md:ml-3 overflow-hidden'
              : 'flex h-full flex-wrap justify-center content-start overflow-hidden',
        mode === 'sidebar' && !isMobile && !isDocumentFocused
          ? gridColumns === 2
            ? 'w-72'
            : 'w-64'
          : '',
      ]"
      :style="{
        gridTemplateColumns:
          mode === 'sidebar' ? `repeat(${gridColumns}, minmax(0, 1fr))` : undefined,
      }"
    >
      <ParticipantTile
        v-if="showLocalTile"
        v-show="!isDocumentFocused"
        :key="`local-${localParticipant.user_id}`"
        :participant="localParticipant"
        :interactive="interactive"
        :is-local="true"
        :is-video-enabled="isCameraOn"
        :is-audio-enabled="isMicOn"
        :is-active-speaker="activeSpeakerIds.includes(localParticipant.user_id)"
        :video-ref="setLocalVideoRef"
        :show-reaction="showActivity && pinnedTiles.length === 0"
        :show-raised-hand="showActivity"
        :show-network-state="!stage || !!stage.localNetworkQuality"
        :audio-stream="stage?.audioStream(localParticipant.user_id)"
        :style="tileStyle"
      />

      <ContentShareTile
        v-if="contentShared"
        :key="`content-${contentShared.name}`"
        :share="contentShared"
        :pinned="isPinnedContent"
        :interactive="interactive"
        :class="isPinnedContent ? 'pinned-tile' : undefined"
        :style="isPinnedContent ? pinnedTileStyles[`content-${contentShared.name}`] : tileStyle"
      />
      <ContentShareCard
        v-else-if="recordedShare"
        :key="`content-${RECORDED_SHARE_TILE}`"
        :share="recordedShare"
        :class="isPinnedContent ? 'pinned-tile' : undefined"
        :style="isPinnedContent ? pinnedTileStyles[`content-${RECORDED_SHARE_TILE}`] : tileStyle"
      />

      <ParticipantTile
        v-for="shareTile in allScreenShareTiles"
        v-show="!isDocumentFocused"
        :key="shareTile.pinId"
        v-bind="getScreenShareTileBindings(shareTile)"
      />

      <div
        v-for="slot in vacantStripSlots"
        v-show="!isDocumentFocused"
        :key="`vacant-${slot}`"
        aria-hidden="true"
        :style="{ ...tileStyle, order: slot + 1 }"
      />

      <template v-for="participant in allParticipants" :key="`group-${participant.user_id}`">
        <ParticipantTile
          v-show="!isDocumentFocused"
          v-bind="getParticipantTileBindings(participant)"
          @toggle-video-pause="toggleVideoPause(participant.user_id)"
        />
      </template>

      <GroupTile
        v-if="displayParticipants.extra > 0"
        v-show="!isDocumentFocused"
        key="layout-group"
        :count="displayParticipants.extra"
        :tooltip="hiddenParticipantsTooltip"
        :participants="displayParticipants.hidden"
        :size="mode === 'sidebar' ? 'xl' : '2xl'"
        :style="{ ...tileStyle, order: overflowSlotIndex + 1 }"
        @click="interactive && emit('open-people-panel')"
      />
    </TransitionGroup>

    <FloatingReactions
      v-if="showActivity"
      class="!z-[60]"
      :reactions="floatingReactions"
      :container-ref="container || undefined"
    />
  </div>
</template>

<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { computed, inject, onBeforeUnmount, ref, watch, type ComputedRef, type Ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import {
  RECORDED_SHARE_TILE,
  useContentShare,
  useRecordedContentShare,
} from '../composables/useContentShare'
import { useLayout } from '../composables/useLayout'
import { useMeetingContext } from '../composables/useMeetingContext'
import { useMeetingStage } from '../composables/useMeetingStage'
import { usePinnedTileAnimation } from '../composables/usePinnedTileAnimation'
import { useResponsiveGrid } from '../composables/useResponsiveGrid'
import { useScreenShareTiles, type ScreenShareTile } from '../composables/useScreenShareTiles'
import { useTileAdaptiveStreaming } from '../composables/useTileAdaptiveStreaming'
import type { Participant } from '../utils/media/ParticipantManager'
import type { SFUMeetingManager } from '../utils/SFUMeetingManager'
import { getInitials } from '../utils/text'
import ContentShareCard from './ContentShareCard.vue'
import ContentShareTile from './ContentShareTile.vue'
import FloatingReactions from './FloatingReactions.vue'
import GroupTile from './GroupTile.vue'
import ParticipantTile from './ParticipantTile.vue'

const emit = defineEmits<{
  'open-people-panel': []
}>()

const props = withDefaults(
  defineProps<{
    showLocalTile?: boolean
    interactive?: boolean
  }>(),
  {
    showLocalTile: true,
    interactive: true,
  },
)
const showLocalTile = computed(() => props.showLocalTile)
const interactive = computed(() => props.interactive)

const meetingCtx = useMeetingContext()
const stage = useMeetingStage()
const showActivity = !stage || Boolean(stage.activity)
const grid = stage?.grid ?? meetingCtx!.gridLayout
const sfuManager = inject<Ref<SFUMeetingManager | null>>('sfuManager')
const legacyLocalVideoRef = inject<(el: unknown) => void>('setLocalVideoRef') || (() => {})
const legacyRemoteVideoRef =
  inject<(participantId: string, el: HTMLVideoElement | null) => void>('setRemoteVideoRef') ||
  (() => {})
const legacyScreenVideoRef =
  inject<(consumerId: string, el: HTMLVideoElement | null) => void>('setScreenShareVideoRef')
const legacyParticipantName =
  inject<(participantId: string) => string>('getParticipantName') || (() => 'Unknown')

const setLocalVideoRef = stage?.video.local ?? legacyLocalVideoRef
const setRemoteVideoRef = stage?.video.remote ?? legacyRemoteVideoRef
const setScreenShareVideoRef = stage?.video.screen ?? legacyScreenVideoRef
const getParticipantName = (id: string) =>
  stage?.participants.value[id]?.user_name ?? legacyParticipantName(id)
const adaptiveStreaming = stage ? null : useTileAdaptiveStreaming()

const container = ref<HTMLElement | null>(null)
const pinnedPanelsMap = ref<Record<string, HTMLElement>>({})

const setPinnedPanelRef = (el: unknown, tile: { type: string; id: string }) => {
  const key = `${tile.type}-${tile.id}`
  if (el instanceof HTMLElement) {
    pinnedPanelsMap.value[key] = el
  } else {
    delete pinnedPanelsMap.value[key]
  }
}

const videoRefHandlers = new Map<string, (el: unknown) => void>()
const getRemoteVideoRef = (participantId: string): ((el: unknown) => void) => {
  if (!videoRefHandlers.has(participantId)) {
    videoRefHandlers.set(participantId, (el: unknown) => {
      const video = el instanceof HTMLVideoElement ? el : null
      setRemoteVideoRef(participantId, video)
      adaptiveStreaming?.registerTile(participantId, video)
    })
  }
  return videoRefHandlers.get(participantId)!
}

const participants: ComputedRef<Record<string, Participant>> = computed(
  () => stage?.participants.value ?? meetingCtx!.participantStore.participants,
)
const currentUser = computed(() =>
  stage ? stage.local.value : meetingCtx!.currentUser.currentUser.value,
)
const isCameraOn = computed(() => stage?.cameraOn.value ?? meetingCtx!.mediaState.isCameraOn)
const isMicOn = computed(() => stage?.micOn.value ?? meetingCtx!.mediaState.isMicOn)
const activeSpeakerIds = computed(
  () => stage?.activeSpeakerIds.value ?? meetingCtx!.participantStore.activeSpeakerIds,
)
const pinnedTiles = computed(() => grid.pinnedTiles.value)
const displayScreenShares = computed(() => grid.displayScreenShares.value)
const pausedVideoParticipants = ref(new Set<string>())
const fullscreenCameraId = ref<string>()

useEventListener(document, 'fullscreenchange', () => {
  const element = document.fullscreenElement
  const tileId =
    element instanceof HTMLElement && container.value?.contains(element)
      ? element.dataset.tileId
      : undefined
  fullscreenCameraId.value = tileId?.startsWith('participant-')
    ? tileId.slice('participant-'.length)
    : undefined
})

function toggleVideoPause(participantId: string) {
  if (!pausedVideoParticipants.value.delete(participantId)) {
    pausedVideoParticipants.value.add(participantId)
  }
}

watch(
  () => Object.keys(participants.value),
  (participantIds) => {
    const present = new Set(participantIds)
    for (const id of pausedVideoParticipants.value) {
      if (!present.has(id)) pausedVideoParticipants.value.delete(id)
    }
  },
)

watch(
  () => [pinnedTiles.value, participants.value] as const,
  () => {
    pinnedTiles.value
      .filter((tile) => tile.type === 'participant' && !participants.value[tile.id])
      .forEach((tile) => grid.unpinTile(tile.type, tile.id))
  },
  { deep: true },
)

const isPinnedParticipant = (userId: string) =>
  pinnedTiles.value.some((t) => t.type === 'participant' && t.id === userId)

const isPinnedScreenShare = (pinId: string) =>
  pinnedTiles.value.some((t) => t.type === 'screenshare' && t.id === pinId)

const { screenShareTiles: allScreenShareTiles } = useScreenShareTiles({
  displayScreenShares,
  pinnedTiles,
  gridLayout: grid,
  getParticipantName,
})

const getScreenShareTileBindings = (shareTile: ScreenShareTile) => {
  const isPinned = isPinnedScreenShare(shareTile.pinId)
  const wrappedVideoRef = (el: unknown) => {
    if (setScreenShareVideoRef) {
      const video = el instanceof HTMLVideoElement ? el : null
      setScreenShareVideoRef(shareTile.consumerId, video)
    }
  }

  return {
    participant: shareTile.participant,
    isLocal: false,
    interactive: interactive.value,
    isVideoEnabled: true,
    isAudioEnabled: false,
    videoRef: wrappedVideoRef,
    class: isPinned ? 'pinned-tile' : undefined,
    style: isPinned ? pinnedTileStyles.value[`screenshare-${shareTile.pinId}`] : tileStyle.value,
    pinType: 'screenshare' as const,
    pinId: shareTile.pinId,
    videoBackgroundClass: isPinned ? 'bg-gray-900' : undefined,
    tileBackgroundClass: isPinned ? 'bg-black' : undefined,
    showAvatar: !isPinned,
    showReaction: showActivity && !isPinned,
    showPinButton: interactive.value,
    showRaisedHand: showActivity && !isPinned,
    showAudioState: !isPinned,
    showNetworkState: !stage && !isPinned,
  }
}

const getParticipantTileBindings = (
  participant: Participant & { isVisible: boolean; slotIndex: number },
) => {
  const isPinned = isPinnedParticipant(participant.user_id)
  const isVisible = participant.isVisible || isPinned

  return {
    class: {
      'hidden-tile': !isVisible,
      'pinned-tile': isPinned,
    },
    participant,
    inert: !isVisible && fullscreenCameraId.value !== participant.user_id,
    isLocal: false,
    interactive: interactive.value,
    isVideoEnabled: participant.video_enabled,
    isVideoPaused: pausedVideoParticipants.value.has(participant.user_id),
    isAudioEnabled: participant.audio_enabled,
    isActiveSpeaker: activeSpeakerIds.value.includes(participant.user_id),
    videoRef: getRemoteVideoRef(participant.user_id),
    showReaction: showActivity && pinnedTiles.value.length === 0,
    showRaisedHand: showActivity,
    showNetworkState: !stage,
    audioStream: stage?.audioStream(participant.user_id),
    showPinButton: interactive.value,
    style: isPinned
      ? pinnedTileStyles.value[`participant-${participant.user_id}`]
      : participant.isVisible
        ? { ...tileStyle.value, order: participant.slotIndex + 1 }
        : undefined,
  }
}

const localParticipant = computed(() => {
  const userIdRaw = currentUser.value?.user_id
  const fullNameRaw = currentUser.value?.full_name
  const nameRaw = currentUser.value?.name
  const avatarRaw = currentUser.value?.avatar

  const user_id =
    typeof userIdRaw === 'string' ? userIdRaw : userIdRaw == null ? 'local' : String(userIdRaw)
  const displayNameRaw = fullNameRaw || nameRaw || __('You')
  const user_name = typeof displayNameRaw === 'string' ? displayNameRaw : String(displayNameRaw)
  const avatar =
    typeof avatarRaw === 'string' ? avatarRaw : avatarRaw == null ? '' : String(avatarRaw)

  return { user_id, user_name, avatar, initials: getInitials(user_name) }
})

const contentShare = useContentShare()
const contentShared = computed(() => contentShare?.share.value ?? null)
const recorded = useRecordedContentShare()
const recordedShare = computed(() => recorded?.value ?? null)
const contentTileId = computed(
  () => contentShared.value?.name ?? (recordedShare.value ? RECORDED_SHARE_TILE : null),
)
const isPinnedContent = computed(() =>
  pinnedTiles.value.some((t) => t.type === 'content' && t.id === contentTileId.value),
)
const isDocumentFocused = computed(
  () =>
    mode.value === 'sidebar' &&
    isPinnedContent.value &&
    !!contentShared.value &&
    !!contentShare?.documentFocused.value,
)
const shownPinnedTiles = computed(() =>
  isDocumentFocused.value
    ? pinnedTiles.value.filter((tile) => tile.type === 'content')
    : pinnedTiles.value,
)

const extraTileCount = computed(
  () =>
    allScreenShareTiles.value.filter((tile) => !isPinnedScreenShare(tile.pinId)).length +
    (contentTileId.value && !isPinnedContent.value ? 1 : 0),
)

const { isMobile } = useResponsiveGrid()

const {
  mode,
  gridColumns,
  displayParticipants,
  allParticipants,
  visibleTileCount,
  vacantStripSlots,
  overflowSlotIndex,
  hiddenParticipantsTooltip,
} = useLayout(
  participants,
  pinnedTiles,
  {
    raisedHands: computed(
      () => stage?.activity?.raisedHands.value ?? meetingCtx?.raiseHandStore.raisedHands ?? {},
    ),
    activeSpeakerIds,
    sharedStageParticipantIds: computed(
      () =>
        (stage?.sharedStage ? stage.sharedStage.value : meetingCtx?.participantStore.sharedStage)
          ?.participantIds ?? [],
    ),
    sharedStagePresentationOrders: computed(
      () =>
        (stage?.sharedStage ? stage.sharedStage.value : meetingCtx?.participantStore.sharedStage)
          ?.presentationOrders ?? {},
    ),
    stableSpeakerIds: computed(
      () => meetingCtx?.participantStore.stableSpeakerIds ?? stage?.activeSpeakerIds.value ?? [],
    ),
  },
  extraTileCount,
  { localTileCount: props.showLocalTile ? 1 : 0 },
)

watch(
  [
    () => sfuManager?.value ?? null,
    () =>
      allParticipants.value
        .filter(
          (participant) =>
            participant.isVisible ||
            isPinnedParticipant(participant.user_id) ||
            fullscreenCameraId.value === participant.user_id,
        )
        .map((participant) => participant.user_id),
    () => [...pausedVideoParticipants.value],
  ],
  ([manager, participantIds, pausedParticipantIds]) => {
    stage?.setVisibleParticipants(participantIds.filter((id) => !pausedParticipantIds.includes(id)))
    if (!manager) return
    void manager
      .setVisibleRemoteVideoParticipants(participantIds, pausedParticipantIds)
      .catch((error) => console.warn('Failed to update visible video subscriptions:', error))
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  stage?.setVisibleParticipants([])
  void sfuManager?.value
    ?.setVisibleRemoteVideoParticipants([])
    .catch((error) => console.warn('Failed to release camera subscriptions:', error))
})

const tileStyle = computed(() => {
  if (mode.value === 'sidebar') {
    if (!isMobile.value) return undefined

    return {
      flex: '0 0 calc((100% - 1rem) / 3)',
      height: '100%',
      minWidth: '0',
      minHeight: '0',
    }
  }

  const gap = '0.5rem'
  const columns = gridColumns.value
  const rows = Math.ceil(visibleTileCount.value / columns) || 1
  return {
    width: `calc((100% - ${columns - 1} * ${gap}) / ${columns})`,
    height: `calc((100% - ${rows - 1} * ${gap}) / ${rows})`,
    minWidth: '0',
    minHeight: '0',
  }
})

const { pinnedTileStyles } = usePinnedTileAnimation({
  container,
  pinnedPanelsMap,
  pinnedTiles: shownPinnedTiles,
  visibleTileCount,
})

const floatingReactions = computed(() => {
  const reactions = stage?.activity?.reactions.value ?? meetingCtx?.reactionStore.reactions ?? {}
  const currentUserId = currentUser.value?.user_id

  let sourceIds: Set<string>
  if (mode.value === 'grid') {
    sourceIds = new Set(displayParticipants.value.hidden.map((p) => p.user_id))
  } else {
    sourceIds = new Set([
      ...Object.keys(participants.value),
      ...(currentUserId ? [currentUserId] : []),
    ])
  }

  const result: Array<{
    userId: string
    userName: string
    emoji: string
    timestamp: number
    expiresAt: number
    uniqueId: string
  }> = []
  for (const [userId, reaction] of Object.entries(reactions)) {
    if (
      !sourceIds.has(userId) ||
      !reaction ||
      typeof reaction !== 'object' ||
      !('emoji' in reaction) ||
      typeof reaction.emoji !== 'string' ||
      !('expiresAt' in reaction) ||
      typeof reaction.expiresAt !== 'number'
    )
      continue
    const participant = userId === currentUserId ? currentUser.value : participants.value[userId]
    const userName =
      (participant && 'user_name' in participant ? participant.user_name : undefined) ||
      (participant && 'full_name' in participant ? participant.full_name : undefined) ||
      (participant && 'name' in participant ? participant.name : undefined) ||
      participant?.user_id ||
      'Unknown'
    result.push({
      userId,
      userName,
      emoji: reaction.emoji,
      timestamp: reaction.expiresAt - 5000,
      expiresAt: reaction.expiresAt,
      uniqueId: `${userId}-${reaction.emoji}-${reaction.expiresAt}`,
    })
  }

  return result
    .sort((a, b) => {
      const diff = b.timestamp - a.timestamp
      return diff !== 0 ? diff : a.userId.localeCompare(b.userId)
    })
    .slice(0, 6)
})
</script>

<style scoped>
.pinned-tile {
  border-radius: 0.5rem;
  overflow: hidden;
  pointer-events: auto;
  will-change: transform, top, left, width, height;
  backface-visibility: hidden;
}

.hidden-tile {
  position: absolute;
  opacity: 0;
  pointer-events: none;
  transform: scale(0);
  bottom: 0;
  right: 0;
  z-index: 0;
}

.tile-enter-from,
.tile-leave-to {
  opacity: 0;
  transform: scale(0.85);
}

.tile-enter-active,
.tile-leave-active {
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.tile-move {
  transition: transform 0.36s cubic-bezier(0.22, 1, 0.36, 1);
}

.tile-leave-active {
  position: absolute;
  z-index: 0;
}
</style>
