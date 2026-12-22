// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { createApp, nextTick, ref } from 'vue'

import MeetingLayout from './MeetingLayout.vue'

const rows = ref([
  { user_id: 'visible', isVisible: true },
  { user_id: 'hidden', isVisible: false },
  { user_id: 'pinned', isVisible: false },
])
const grid = {
  pinnedTiles: ref([{ type: 'participant', id: 'pinned' }]),
  displayScreenShares: ref([]),
}
const participants = Object.fromEntries(rows.value.map((p) => [p.user_id, p]))
let platform = true
vi.mock('../composables/useLayout', () => ({
  useLayout: () => ({
    allParticipants: rows,
    mode: ref('grid'),
    gridColumns: ref(2),
    displayParticipants: ref({ extra: 0, hidden: [] }),
    visibleTileCount: ref(1),
    vacantStripSlots: ref([]),
  }),
}))
vi.mock('../composables/useMeetingStage', () => ({
  useMeetingStage: () =>
    platform
      ? {
          grid,
          participants: ref(participants),
          video: {},
          activeSpeakerIds: ref([]),
          audioStream: () => null,
          setVisibleParticipants: vi.fn(),
        }
      : null,
}))
vi.mock('../composables/useMeetingContext', () => ({
  useMeetingContext: () => ({
    gridLayout: grid,
    participantStore: { participants, activeSpeakerIds: [] },
    reactionStore: { reactions: {} },
    currentUser: { currentUser: ref({}) },
  }),
}))
vi.mock('../composables/useTileAdaptiveStreaming', () => ({ useTileAdaptiveStreaming: () => null }))
vi.mock('../composables/usePinnedTileAnimation', () => ({
  usePinnedTileAnimation: () => ({ pinnedTileStyles: ref({}) }),
}))
vi.mock('../composables/useResponsiveGrid', () => ({
  useResponsiveGrid: () => ({ isMobile: ref(false) }),
}))
vi.mock('./ParticipantTile.vue', () => ({
  default: {
    props: ['participant'],
    template: '<div :data-tile-id="\'participant-\'+participant.user_id" />',
  },
}))
vi.mock('./FloatingReactions.vue', () => ({ default: { render: () => null } }))

it.each([true, false])(
  'mounts only required tiles on platform and all legacy tiles (platform %s)',
  async (enabled) => {
    platform = enabled
    rows.value[0].isVisible = true
    const root = document.createElement('div')
    const app = createApp(MeetingLayout, { showLocalTile: false })
    app.mount(root)
    try {
      const tile = (id: string) => root.querySelector('[data-tile-id="participant-' + id + '"]')
      expect(Boolean(tile('hidden'))).toBe(!enabled)
      expect(tile('pinned')).toBeTruthy()
      const visible = tile('visible')
      expect(visible).toBeTruthy()
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: visible })
      document.dispatchEvent(new Event('fullscreenchange'))
      rows.value[0].isVisible = false
      await nextTick()
      expect(tile('visible')).toBe(visible)
    } finally {
      Reflect.deleteProperty(document, 'fullscreenElement')
      app.unmount()
    }
  },
)
