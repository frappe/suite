// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { createApp, nextTick, ref } from 'vue'

import MeetingLayout from './MeetingLayout.vue'

const [visible, hidden, pinned] = ['visible', 'hidden', 'pinned'].map((user_id) => ({ user_id }))
const shown = ref({ list: [visible, pinned], hidden: [hidden] })
const grid = {
  pinnedTiles: ref([{ type: 'participant', id: 'pinned' }]),
  isOnStage: (_type: string, id: string) => id === 'pinned',
  displayScreenShares: ref([]),
}
const setVisibleParticipants = vi.fn()
const participants = { visible, hidden, pinned }
vi.mock('../composables/useLayout', () => ({
  useLayout: () => ({ mode: ref('grid'), displayParticipants: shown }),
}))
vi.mock('../composables/useMeetingStage', () => ({
  useMeetingStage: () => ({
    grid,
    participants: ref(participants),
    video: {},
    activeSpeakerIds: ref([]),
    audioStream: () => null,
    setVisibleParticipants,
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
  const root = document.createElement('div')
  const app = createApp(MeetingLayout, { showLocalTile: false })
  app.mount(root)
  try {
    const tile = (id: string) => root.querySelector('[data-tile-id="participant-' + id + '"]')
    expect(tile('hidden')).toBeNull()
    expect(tile('pinned')).toBeTruthy()
    const element = tile('visible')
    expect(element).toBeTruthy()
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: element })
    document.dispatchEvent(new Event('fullscreenchange'))
    shown.value = { list: [pinned], hidden: [visible, hidden] }
    await nextTick()
    expect(tile('visible')).toBe(element)
    expect(setVisibleParticipants).toHaveBeenLastCalledWith(['pinned', 'visible'])
  } finally {
    Reflect.deleteProperty(document, 'fullscreenElement')
    app.unmount()
  }
})

it('leaves tiles where they are in the page when pinning reorders them', async () => {
  shown.value = { list: [{ user_id: 'asha' }, { user_id: 'ben' }], hidden: [] }
  const root = document.createElement('div')
  const app = createApp(MeetingLayout, { showLocalTile: false })
  app.mount(root)
  try {
    const tiles = () => [...root.querySelectorAll('[data-tile-id]')]
    const before = tiles()
    shown.value = { list: shown.value.list.toReversed(), hidden: [] }
    await nextTick()
    expect(before).toHaveLength(2)
    expect(tiles().every((tile, index) => tile === before[index])).toBe(true)
  } finally {
    app.unmount()
  }
})
