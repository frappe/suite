import { computed, shallowRef, watch, watchEffect, type Ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import type { StageStanding } from '../media/stageRanking'
import type { Participant } from '../types'
import type { StageShape } from './stageBoxes'
import { StageSeats } from './stageSeats'
import { arrangePins, type PinnedTile } from './useGridLayout'

interface DisplayParticipantsResult {
  list: Participant[]
  hidden: Participant[]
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
  { shape, localTileCount = 1 }: LayoutOptions,
) {
  const isStripBelow = computed(() => shape.value.isStripBelow)

  const mode = computed<'grid' | 'sidebar'>(() =>
    pinnedTiles.value.length > 0 ? 'sidebar' : 'grid',
  )

  const pinnedIds = computed(() => {
    const ids = pinnedTiles.value.filter((t) => t.type === 'participant').map((t) => t.id)
    return [...new Set(ids)].filter((id) => id in participants.value)
  })
  const unpinnedCount = computed(
    () => Object.keys(participants.value).length - pinnedIds.value.length,
  )
  const stripPinCount = computed(() => arrangePins(pinnedTiles.value).strip.length)

  const sidebarColumnsFor = (): number => {
    if (isStripBelow.value) return 1
    const count = unpinnedCount.value + localTileCount + extraTiles.value + stripPinCount.value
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
    const reserved = localTileCount + extraTiles.value + Math.min(1, unpinnedCount.value)
    const columns = sidebarColumns.value
    return stripPinCount.value * columns + reserved <= maxVisibleTiles.value ? columns : 1
  })

  const seats = new StageSeats()
  const displayParticipants = shallowRef<DisplayParticipantsResult>({ list: [], hidden: [] })
  watchEffect(
    () => {
      const present = participants.value
      const isRosterLoading = !Object.keys(present).length && standings.value.length > 0
      if (isRosterLoading) {
        displayParticipants.value = { list: [], hidden: [] }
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
      const reserved = localTileCount + extraTiles.value + stripPinCount.value * stripPinSpan.value
      const room = maxVisibleTiles.value - reserved
      const { seated, hidden } = seats.arrange(
        everyone,
        unpinnedCount.value <= room ? unpinnedCount.value : Math.max(0, room - 1),
        pinnedIds.value,
      )
      displayParticipants.value = {
        list: [...seated, ...pinnedIds.value].map((id) => present[id]),
        hidden: hidden.map((id) => present[id]),
      }
    },
    { flush: 'sync' },
  )

  const hiddenParticipantsTooltip = computed<string>(() => {
    const hidden = displayParticipants.value.hidden
    if (!hidden.length) return ''
    const names = hidden.map((p) => p.user_name || p.user_id)
    const shown = names.slice(0, 3)
    const remaining = names.length - shown.length
    if (remaining > 0) return __('{0} and {1} more', [shown.join(', '), remaining])
    if (shown.length === 1) return shown[0]
    return __('{0} and {1}', [shown.slice(0, -1).join(', '), shown[shown.length - 1]])
  })

  return {
    mode,
    stripColumns: sidebarColumns,
    stripPinSpan,
    displayParticipants,
    hiddenParticipantsTooltip,
  }
}
