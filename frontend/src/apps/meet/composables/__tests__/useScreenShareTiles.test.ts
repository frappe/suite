import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

import { createGridLayout } from '../useGridLayout'
import { useScreenShareTiles } from '../useScreenShareTiles'

describe('useScreenShareTiles', () => {
  it('keeps tile and pin identity when a screen consumer is replaced', async () => {
    const displayScreenShares = ref([
      { consumerId: 'consumer-1', participantId: 'user-1', source: 'remote' as const },
    ])
    const pinnedTiles = ref<{ type: 'screenshare' | 'participant'; id: string }[]>([])
    const pinTile = vi.fn((type, id) => pinnedTiles.value.push({ type, id }))
    const unpinTile = vi.fn()
    const { screenShareTiles } = useScreenShareTiles({
      displayScreenShares,
      pinnedTiles,
      gridLayout: {
        pinnedTiles,
        displayScreenShares: fromPartial(displayScreenShares),
        pinTile,
        unpinTile,
        unpinAll: vi.fn(),
        isOnStage: () => true,
        spotlight: vi.fn(),
      },
      getParticipantName: () => 'Alice',
    })

    expect(screenShareTiles.value[0]?.pinId).toBe('user-1')
    displayScreenShares.value = [
      { consumerId: 'consumer-2', participantId: 'user-1', source: 'remote' },
    ]
    await nextTick()

    expect(screenShareTiles.value[0]?.pinId).toBe('user-1')
    expect(pinnedTiles.value).toEqual([{ type: 'screenshare', id: 'user-1' }])
    expect(unpinTile).not.toHaveBeenCalled()
  })

  it('pins a share once, when it starts, and drops it when it stops', async () => {
    const share = (participantId: string) => ({
      consumerId: `screen-${participantId}`,
      participantId,
      source: 'remote' as const,
    })
    const displayScreenShares = ref([share('asha')])
    const grid = createGridLayout()
    useScreenShareTiles({
      displayScreenShares,
      pinnedTiles: grid.pinnedTiles,
      gridLayout: grid,
      getParticipantName: (id) => id,
    })
    grid.unpinTile('screenshare', 'asha')

    displayScreenShares.value = [share('asha'), share('ben')]
    await nextTick()
    expect(grid.pinnedTiles.value).toEqual([{ type: 'screenshare', id: 'ben' }])

    displayScreenShares.value = [share('asha')]
    await nextTick()
    expect(grid.pinnedTiles.value).toEqual([])

    displayScreenShares.value = [share('asha'), share('ben'), share('cy')]
    await nextTick()
    displayScreenShares.value = [share('asha'), share('ben')]
    await nextTick()
    expect(grid.pinnedTiles.value).toEqual([{ type: 'screenshare', id: 'ben' }])
  })

  it("names your own share 'Your screen' and anyone else's by their name", () => {
    const displayScreenShares = ref([
      { consumerId: 'local-screen', participantId: 'me', source: 'local' as const },
      { consumerId: 'consumer-2', participantId: 'user-2', source: 'remote' as const },
    ])
    const pinnedTiles = ref<{ type: 'screenshare' | 'participant'; id: string }[]>([])
    const { screenShareTiles } = useScreenShareTiles({
      displayScreenShares,
      pinnedTiles,
      gridLayout: {
        pinnedTiles,
        displayScreenShares: fromPartial(displayScreenShares),
        pinTile: vi.fn(),
        unpinTile: vi.fn(),
        unpinAll: vi.fn(),
        isOnStage: () => true,
        spotlight: vi.fn(),
      },
      getParticipantName: (id) => (id === 'user-2' ? 'Leo Park' : 'Maya Chen'),
    })

    expect(screenShareTiles.value.map((tile) => tile.participant.user_name)).toEqual([
      'Your screen',
      "Leo Park's screen",
    ])
  })
})
