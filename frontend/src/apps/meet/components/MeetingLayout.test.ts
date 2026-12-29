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
  isOnStage: (_type: string, id: string) => id === 'pinned',
  displayScreenShares: ref([]),
}
const participants = Object.fromEntries(rows.value.map((p) => [p.user_id, p]))
vi.mock('../composables/useLayout', () => ({
  useLayout: () => ({
    allParticipants: rows,
    mode: ref('grid'),
    displayParticipants: ref({ list: [], extra: 0, hidden: [] }),
  }),
}))
vi.mock('../composables/useMeetingStage', () => ({
  useMeetingStage: () => ({
    grid,
    participants: ref(participants),
    video: {},
    activeSpeakerIds: ref([]),
    audioStream: () => null,
    setVisibleParticipants: vi.fn(),
  }),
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

it('mounts only the tiles on screen, pinned or in fullscreen', async () => {
  rows.value[0].isVisible = true
  const root = document.createElement('div')
  const app = createApp(MeetingLayout, { showLocalTile: false })
  app.mount(root)
  try {
    const tile = (id: string) => root.querySelector('[data-tile-id="participant-' + id + '"]')
    expect(tile('hidden')).toBeNull()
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
})

it('leaves tiles where they are in the page when pinning reorders them', async () => {
  rows.value = [
    { user_id: 'asha', isVisible: true },
    { user_id: 'ben', isVisible: true },
  ]
  const root = document.createElement('div')
  const app = createApp(MeetingLayout, { showLocalTile: false })
  app.mount(root)
  try {
    const tiles = () => [...root.querySelectorAll('[data-tile-id]')]
    const before = tiles()
    rows.value = [rows.value[1], rows.value[0]]
    await nextTick()
    expect(before).toHaveLength(2)
    expect(tiles().every((tile, index) => tile === before[index])).toBe(true)
  } finally {
    app.unmount()
  }
})
