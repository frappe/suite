<template>
  <div
    ref="container"
    class="relative isolate min-h-0 flex-1"
    data-testid="meeting-layout"
    :class="{ 'pointer-events-none': !interactive }"
  >
    <TransitionGroup
      name="tile"
      tag="div"
      class="stage-tiles absolute inset-0"
      :class="{ 'is-following': isFollowing }"
    >
      <ParticipantTile
        v-if="showLocalTile"
        key="local"
        :participant="localParticipant"
        :interactive="interactive"
        :is-local="true"
        :is-video-enabled="isCameraOn"
        :is-audio-enabled="isMicOn"
        :is-active-speaker="activeSpeakerIds.includes(localParticipant.user_id)"
        :video-ref="stage.video.local"
        :show-reaction="showActivity && pinnedTiles.length === 0"
        :show-raised-hand="showActivity"
        :show-network-state="!!stage.localNetworkQuality"
        :audio-stream="stage.audioStream(localParticipant.user_id)"
        :style="tileStyle(LOCAL_KEY)"
      />

      <ContentShareTile
        v-if="contentShared"
        :key="`content-${contentShared.name}`"
        :share="contentShared"
        :pinned="grid.isOnStage('content', contentShared.name)"
        :interactive="interactive"
        :style="tileStyle(tileKey('content', contentShared.name))"
      />
      <ParticipantTile
        v-for="shareTile in allScreenShareTiles"
        :key="shareTile.pinId"
        v-bind="getScreenShareTileBindings(shareTile)"
      />

      <template
        v-for="participant in renderedParticipants"
        :key="`group-${participant.tile_key ?? participant.user_id}`"
      >
        <ParticipantTile
          v-bind="getParticipantTileBindings(participant)"
          @toggle-video-pause="toggleVideoPause(participant.user_id)"
        />
      </template>

      <GroupTile
        v-if="displayParticipants.extra > 0"
        key="layout-group"
        :count="displayParticipants.extra"
        :tooltip="hiddenParticipantsTooltip"
        :participants="displayParticipants.hidden"
        :size="mode === 'sidebar' ? 'xl' : '2xl'"
        :style="tileStyle(OVERFLOW_KEY)"
        @click="interactive && emit('open-people-panel')"
      />
    </TransitionGroup>

    <FloatingReactions
      v-if="showActivity"
      class="!z-[60] overflow-hidden"
      :reactions="floatingReactions"
      :container-ref="container || undefined"
    />
  </div>
</template>

<script setup lang="ts">
import { useElementSize, useEventListener } from '@vueuse/core'
import { computed, onBeforeUnmount, ref, watch, type StyleValue } from 'vue'

import { translate as __ } from '@/platform/translation'

import { arrangeStage, stageShape } from '../composables/stageBoxes'
import { useContentShare } from '../composables/useContentShare'
import { arrangePins, type PinnedTile } from '../composables/useGridLayout'
import { useLayout } from '../composables/useLayout'
import { useMeetingStage } from '../composables/useMeetingStage'
import { useScreenShareTiles, type ScreenShareTile } from '../composables/useScreenShareTiles'
import { useStageMotion } from '../composables/useStageMotion'
import type { Participant } from '../types'
import { getInitials } from '../utils/text'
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

const stage = useMeetingStage()!
const showActivity = Boolean(stage.activity)
const { grid } = stage
const getParticipantName = (id: string) => stage.participants.value[id]?.user_name ?? 'Unknown'

const container = ref<HTMLElement | null>(null)
const { width: stageWidth, height: stageHeight } = useElementSize(container)

const LOCAL_KEY = 'local'
const OVERFLOW_KEY = 'overflow'
const tileKey = (type: PinnedTile['type'], id: string) => `${type}-${id}`

const videoRefHandlers = new Map<string, (el: unknown) => void>()
const getRemoteVideoRef = (participantId: string): ((el: unknown) => void) => {
  if (!videoRefHandlers.has(participantId)) {
    videoRefHandlers.set(participantId, (el: unknown) => {
      stage.video.remote(participantId, el instanceof HTMLVideoElement ? el : null)
    })
  }
  return videoRefHandlers.get(participantId)!
}

const {
  participants,
  local: currentUser,
  cameraOn: isCameraOn,
  micOn: isMicOn,
  activeSpeakerIds,
} = stage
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
  const isPinned = grid.isOnStage('screenshare', shareTile.pinId)
  const wrappedVideoRef = (el: unknown) => {
    stage.video.screen(shareTile.consumerId, el instanceof HTMLVideoElement ? el : null)
  }

  return {
    participant: shareTile.participant,
    isLocal: false,
    interactive: interactive.value,
    isVideoEnabled: true,
    isAudioEnabled: false,
    videoRef: wrappedVideoRef,
    style: tileStyle(tileKey('screenshare', shareTile.pinId)),
    pinType: 'screenshare' as const,
    pinId: shareTile.pinId,
    videoBackgroundClass: isPinned ? 'bg-gray-900' : undefined,
    tileBackgroundClass: isPinned ? 'bg-black' : undefined,
    showAvatar: !isPinned,
    showReaction: showActivity && !isPinned,
    showPinButton: interactive.value,
    showRaisedHand: showActivity && !isPinned,
    showAudioState: !isPinned,
    showNetworkState: false,
  }
}

const getParticipantTileBindings = (participant: Participant & { isVisible: boolean }) => {
  const isPinned = isPinnedParticipant(participant.user_id)
  const isVisible = participant.isVisible || isPinned

  return {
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
    showNetworkState: false,
    audioStream: stage.audioStream(participant.user_id),
    showPinButton: interactive.value,
    style: tileStyle(tileKey('participant', participant.user_id)),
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
const isPinnedContent = computed(() =>
  pinnedTiles.value.some((t) => t.type === 'content' && t.id === contentShared.value?.name),
)

const extraTileCount = computed(
  () =>
    allScreenShareTiles.value.filter((tile) => !isPinnedScreenShare(tile.pinId)).length +
    (contentShared.value && !isPinnedContent.value ? 1 : 0),
)

const {
  mode,
  stripColumns,
  stripPinSpan,
  displayParticipants,
  allParticipants,
  hiddenParticipantsTooltip,
} = useLayout(
  participants,
  pinnedTiles,
  computed(() => stage.standings?.value ?? []),
  extraTileCount,
  {
    localTileCount: props.showLocalTile ? 1 : 0,
    shape: computed(() => stageShape({ width: stageWidth.value, height: stageHeight.value })),
  },
)

const renderedParticipants = computed(() =>
  allParticipants.value
    .filter(
      (participant) =>
        participant.isVisible ||
        isPinnedParticipant(participant.user_id) ||
        fullscreenCameraId.value === participant.user_id,
    )
    .sort((a, b) => (a.user_id < b.user_id ? -1 : a.user_id > b.user_id ? 1 : 0)),
)

watch(
  [
    () => renderedParticipants.value.map((participant) => participant.user_id),
    () => [...pausedVideoParticipants.value],
  ],
  ([participantIds, pausedParticipantIds]) =>
    stage.setVisibleParticipants(participantIds.filter((id) => !pausedParticipantIds.includes(id))),
  { immediate: true },
)

onBeforeUnmount(() => stage.setVisibleParticipants([]))

const arrangement = computed(() => {
  const pins = arrangePins(pinnedTiles.value)
  const others = [
    ...(showLocalTile.value ? [LOCAL_KEY] : []),
    ...(contentShared.value && !isPinnedContent.value
      ? [tileKey('content', contentShared.value.name)]
      : []),
    ...allScreenShareTiles.value
      .filter((tile) => !isPinnedScreenShare(tile.pinId))
      .map((tile) => tileKey('screenshare', tile.pinId)),
    ...displayParticipants.value.list
      .filter(({ user_id }) => !isPinnedParticipant(user_id))
      .map(({ user_id }) => tileKey('participant', user_id)),
    ...(displayParticipants.value.extra > 0 ? [OVERFLOW_KEY] : []),
  ]
  const area = { width: stageWidth.value, height: stageHeight.value }
  if (mode.value === 'grid') {
    return arrangeStage(area, { main: others, strip: [], stripColumns: 1 })
  }
  return arrangeStage(area, {
    main: pins.stage.map(({ type, id }) => tileKey(type, id)),
    strip: [
      ...pins.strip.map(({ type, id }) => ({ key: tileKey(type, id), span: stripPinSpan.value })),
      ...others.map((key) => ({ key, span: 1 })),
    ],
    stripColumns: stripColumns.value,
  })
})

const tileStyle = (key: string): StyleValue => {
  const box = arrangement.value.boxes.get(key)
  if (!box) return { visibility: 'hidden' }
  const isPinned = pinnedTiles.value.some((tile) => tileKey(tile.type, tile.id) === key)
  return {
    translate: `${box.left}px ${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
    zIndex: isPinned ? 1 : 0,
    '--lower-after': isPinned ? '0s' : undefined,
  }
}

const { isFollowing } = useStageMotion({
  width: stageWidth,
  height: stageHeight,
  signature: computed(() => arrangement.value.signature),
})

const floatingReactions = computed(() => {
  const reactions = stage.activity?.reactions.value ?? {}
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
.stage-tiles {
  --arrange-time: 420ms;
  --arrange: var(--arrange-time) cubic-bezier(0.4, 0, 0.1, 1);
}

.stage-tiles > :deep(*) {
  position: absolute;
  top: 0;
  left: 0;
  contain: layout paint;
  transition:
    translate var(--arrange),
    width var(--arrange),
    height var(--arrange),
    z-index 0s var(--lower-after, var(--arrange-time)),
    scale 200ms ease-out 60ms,
    opacity 200ms ease-out 60ms;
}

.stage-tiles > :deep([data-content-share]) {
  transition:
    translate var(--arrange),
    z-index 0s var(--lower-after, var(--arrange-time)),
    scale 200ms ease-out 60ms,
    opacity 200ms ease-out 60ms;
}

.stage-tiles.is-following > :deep(*) {
  transition:
    scale 200ms ease-out,
    opacity 200ms ease-out;
}

.stage-tiles > :deep(.tile-enter-from),
.stage-tiles > :deep(.tile-leave-to) {
  opacity: 0;
  scale: 0.92;
}

.stage-tiles > :deep(.tile-leave-active) {
  pointer-events: none;
  transition:
    scale 100ms ease-out,
    opacity 100ms ease-out;
}

@media (prefers-reduced-motion: reduce) {
  .stage-tiles > :deep(*),
  .stage-tiles > :deep([data-content-share]),
  .stage-tiles.is-following > :deep(*),
  .stage-tiles > :deep(.tile-leave-active) {
    transition: none;
  }
}
</style>
