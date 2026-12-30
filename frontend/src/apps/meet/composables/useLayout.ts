import { computed, shallowRef, watch, watchEffect, type ComputedRef, type Ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import type { StageStanding } from '../media/stageRanking'
import type { Participant } from '../types'
import type { StageShape } from './stageBoxes'
import { StageSeats } from './stageSeats'
import { arrangePins, type PinnedTile } from './useGridLayout'

interface DisplayParticipantsResult {
  list: Participant[]
  hidden: Participant[]
  extra: number
}

interface LayoutParticipant extends Participant {
  isVisible: boolean
}

interface UseLayoutReturn {
  mode: ComputedRef<'grid' | 'sidebar'>
  stripColumns: ComputedRef<number>
  stripPinSpan: ComputedRef<number>
  displayParticipants: Readonly<Ref<DisplayParticipantsResult>>
  allParticipants: ComputedRef<LayoutParticipant[]>
  hiddenParticipantsTooltip: ComputedRef<string>
}

interface LayoutOptions {
  shape: Ref<StageShape>
  localTileCount?: 0 | 1
}

export function useLayout(
  participants: Ref<Record<string, Participant>>,
  pinnedTiles: Ref<PinnedTile[]>,
  standings: Ref<readonly StageStanding[]>,
  extraTiles: Ref<number>,
  options: LayoutOptions,
): UseLayoutReturn {
  const localTileCount = options.localTileCount ?? 1
  const { shape } = options
  const isStripBelow = computed(() => shape.value.isStripBelow)

  const mode = computed<'grid' | 'sidebar'>(() =>
    pinnedTiles.value.length > 0 ? 'sidebar' : 'grid',
  )

  const getPinnedParticipantId = (): string[] =>
    pinnedTiles.value.filter((t) => t.type === 'participant').map((t) => t.id)

  const stripPinCount = computed(() => arrangePins(pinnedTiles.value).strip.length)

  const sidebarColumnsFor = (): number => {
    if (isStripBelow.value) return 1
    const pinned = new Set(getPinnedParticipantId())
    const count =
      Object.keys(participants.value).filter((id) => !pinned.has(id)).length +
      localTileCount +
      extraTiles.value +
      stripPinCount.value
    return Math.min(shape.value.stripMaxColumns, count > shape.value.stripRows ? 2 : 1)
  }
  const sidebarColumns = shallowRef(1)
  watch(
    () =>
      JSON.stringify([
        pinnedTiles.value,
        isStripBelow.value,
        shape.value.stripRows,
        shape.value.stripMaxColumns,
        extraTiles.value,
      ]),
    () => {
      sidebarColumns.value = sidebarColumnsFor()
    },
    { immediate: true, flush: 'sync' },
  )
  watch(
    () => Object.keys(participants.value).length,
    () => {
      sidebarColumns.value = Math.max(sidebarColumns.value, sidebarColumnsFor())
    },
    { flush: 'sync' },
  )

  const maxVisibleTiles = computed<number>(() => {
    if (mode.value === 'sidebar') {
      if (isStripBelow.value) return 3
      return sidebarColumns.value * shape.value.stripRows
    }
    return shape.value.galleryCapacity
  })

  const stripPinSpan = computed<number>(() => {
    const pinned = new Set(getPinnedParticipantId())
    const hasOthers = Object.keys(participants.value).some((id) => !pinned.has(id))
    const reserved = localTileCount + extraTiles.value + (hasOthers ? 1 : 0)
    const columns = sidebarColumns.value
    return stripPinCount.value * columns + reserved <= maxVisibleTiles.value ? columns : 1
  })

  const seats = new StageSeats()
  const displayParticipants = shallowRef<DisplayParticipantsResult>({
    list: [],
    hidden: [],
    extra: 0,
  })
  watchEffect(
    () => {
      const present = participants.value
      const isRosterLoading = !Object.keys(present).length && standings.value.length > 0
      if (isRosterLoading) {
        displayParticipants.value = { list: [], hidden: [], extra: 0 }
        return
      }
      const ranked = standings.value.filter(({ id }) => id in present)
      const rankedIds = new Set(ranked.map(({ id }) => id))
      const everyone = [
        ...ranked,
        ...Object.values(present)
          .filter(({ user_id }) => !rankedIds.has(user_id))
          .map(({ user_id, video_enabled }): StageStanding => ({
            id: user_id,
            speaking: false,
            spokeAt: 0,
            handRaisedAt: null,
            camera: !!video_enabled,
            cameraTurn: 0,
          })),
      ]
      const pinnedIds = [...new Set(getPinnedParticipantId())].filter((id) => id in present)
      const reserved = localTileCount + extraTiles.value + stripPinCount.value * stripPinSpan.value
      const unpinned = everyone.length - pinnedIds.length
      const room = maxVisibleTiles.value - reserved
      const { seated, hidden } = seats.arrange(
        everyone,
        unpinned <= room ? unpinned : Math.max(0, room - 1),
        pinnedIds,
      )
      displayParticipants.value = {
        list: [...seated, ...pinnedIds].map((id) => present[id]),
        hidden: hidden.map((id) => present[id]),
        extra: hidden.length,
      }
    },
    { flush: 'sync' },
  )

  const allParticipants = computed<LayoutParticipant[]>(() => {
    const { list, hidden } = displayParticipants.value
    return [
      ...list.map((p) => ({ ...p, isVisible: true })),
      ...hidden.map((p) => ({ ...p, isVisible: false })),
    ]
  })

  const hiddenParticipantsTooltip = computed<string>(() => {
    const hidden = displayParticipants.value.hidden || []
    if (!hidden.length) return ''
    const names = hidden.map((p) => p.user_name || p.user_id)
    const shown = names.slice(0, 3)
    const remaining = names.length - shown.length
    if (remaining > 0) return __('{0} and {1} more', [shown.join(', '), remaining])
    if (shown.length === 1) return shown[0]
    if (shown.length === 2) return __('{0} and {1}', [shown[0], shown[1]])
    return __('{0} and {1}', [shown.slice(0, -1).join(', '), shown[shown.length - 1]])
  })

  return {
    mode,
    stripColumns: computed(() => sidebarColumns.value),
    stripPinSpan,
    displayParticipants,
    allParticipants,
    hiddenParticipantsTooltip,
  }
}
