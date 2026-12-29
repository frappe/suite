import { computed, ref, type ComputedRef, type Ref } from 'vue'

export interface DisplayScreenShare {
  source: 'remote' | 'local'
  participantId: string
  consumerId: string
  startedAt: number
}

export interface PinnedTile {
  type: 'screenshare' | 'participant' | 'content'
  id: string
}

interface PinArrangement {
  stage: PinnedTile[]
  strip: PinnedTile[]
}

export function arrangePins(pins: readonly PinnedTile[]): PinArrangement {
  const spotlight = pins.findLastIndex((tile) => tile.type !== 'participant')
  if (spotlight < 0) return { stage: [...pins], strip: [] }
  const others = pins.filter((_, index) => index !== spotlight)
  return {
    stage: [pins[spotlight]],
    strip: [
      ...others.filter((tile) => tile.type !== 'participant'),
      ...others.filter((tile) => tile.type === 'participant'),
    ],
  }
}

export interface GridLayout {
  pinnedTiles: Ref<PinnedTile[]>
  isOnStage: (type: PinnedTile['type'], id: string) => boolean
  displayScreenShares: ComputedRef<DisplayScreenShare[]>
  pinTile: (type: PinnedTile['type'], id: string) => void
  unpinTile: (type: PinnedTile['type'], id: string) => void
  unpinAll: () => void
  spotlight: (type: 'screenshare' | 'content', id: string) => void
}

export function createGridLayout(
  displayScreenShares: ComputedRef<DisplayScreenShare[]> = computed(() => []),
): GridLayout {
  const pinnedTiles = ref<PinnedTile[]>([])
  const onStage = computed(() => arrangePins(pinnedTiles.value).stage)
  return {
    pinnedTiles,
    isOnStage: (type, id) => onStage.value.some((tile) => tile.type === type && tile.id === id),
    displayScreenShares,
    pinTile(type, id) {
      if (!pinnedTiles.value.some((tile) => tile.type === type && tile.id === id))
        pinnedTiles.value.push({ type, id })
    },
    unpinTile(type, id) {
      pinnedTiles.value = pinnedTiles.value.filter((tile) => tile.type !== type || tile.id !== id)
    },
    unpinAll() {
      pinnedTiles.value = []
    },
    spotlight(type, id) {
      pinnedTiles.value = [
        ...pinnedTiles.value.filter((tile) => tile.type !== type || tile.id !== id),
        { type, id },
      ]
    },
  }
}
