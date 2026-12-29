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

export interface GridLayout {
  pinnedTiles: Ref<PinnedTile[]>
  displayScreenShares: ComputedRef<DisplayScreenShare[]>
  pinTile: (type: PinnedTile['type'], id: string) => void
  unpinTile: (type: PinnedTile['type'], id: string) => void
  unpinAll: () => void
}

export function createGridLayout(
  displayScreenShares: ComputedRef<DisplayScreenShare[]> = computed(() => []),
): GridLayout {
  const pinnedTiles = ref<PinnedTile[]>([])
  return {
    pinnedTiles,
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
  }
}
