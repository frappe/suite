// @vitest-environment jsdom
import { fromPartial } from '@total-typescript/shoehorn'
import { expect, it, onTestFinished, vi } from 'vitest'
import { computed, createApp, nextTick, ref } from 'vue'

import { createGridLayout, type DisplayScreenShare } from '../composables/useGridLayout'
import type { StageStanding } from '../media/stageRanking'
import type { Participant } from '../types'
import MeetingLayout from './MeetingLayout.vue'

const stage = vi.hoisted(() => ({ current: {}, size: { width: 0, height: 0 } }))
vi.mock('@vueuse/core', async (original) => ({
  ...(await original<typeof import('@vueuse/core')>()),
  useElementSize: () => ({ width: ref(stage.size.width), height: ref(stage.size.height) }),
}))
vi.mock('../composables/useMeetingStage', () => ({ useMeetingStage: () => stage.current }))
vi.mock('./ParticipantTile.vue', () => ({
  default: {
    props: ['participant', 'pinType'],
    template: `<div :data-tile-id="(pinType ?? 'participant') + '-' + participant.user_id" />`,
  },
}))
vi.mock('./FloatingReactions.vue', () => ({ default: { render: () => null } }))

function call(people: string, width: number, height: number) {
  const shares = ref<DisplayScreenShare[]>([])
  const grid = createGridLayout(computed(() => shares.value))
  const person = (id: string): Participant => fromPartial({ user_id: id, user_name: id })
  const standing = (id: string, changes: Partial<StageStanding> = {}): StageStanding => ({
    ...{ id, speaking: false, spokeAt: 0, handRaisedAt: null, camera: true, cameraTurn: 0 },
    ...changes,
  })
  const standings = ref([...people].map((id) => standing(id)))
  const setVisibleParticipants = vi.fn()
  stage.size = { width, height }
  stage.current = {
    grid,
    standings,
    setVisibleParticipants,
    local: ref({ user_id: 'me' }),
    participants: ref(Object.fromEntries([...people].map((id) => [id, person(id)]))),
    video: {},
    activeSpeakerIds: ref([]),
    audioStream: () => null,
  }
  const root = document.createElement('div')
  const app = createApp(MeetingLayout)
  app.mount(root)
  onTestFinished(() => app.unmount())
  const tiles = () => [...root.querySelectorAll<HTMLElement>('[data-tile-id]')]
  const tile = (id: string) => tiles().find((element) => element.dataset.tileId === id)
  return {
    grid,
    shares,
    setVisibleParticipants,
    tiles,
    tile,
    at: (id: string) => tile(id)?.style.getPropertyValue('translate'),
    change: (id: string, changes: Partial<StageStanding>) => {
      standings.value = standings.value.map((old) => (old.id === id ? standing(id, changes) : old))
      return nextTick()
    },
  }
}

it('seats a hidden speaker beside a share in a short window and keeps the fullscreen camera', async () => {
  const { shares, change, tile, at, setVisibleParticipants } = call('abc', 700, 300)
  shares.value = [{ source: 'remote', participantId: 'b', consumerId: 'x', startedAt: 0 }]
  await nextTick()
  expect(at('screenshare-b')).toBe('0px 0px')
  expect(at('participant-me')).toBe('490px 0px')
  expect(at('participant-a')).toBe('490px 103px')
  expect(setVisibleParticipants).toHaveBeenLastCalledWith(['a'])

  const camera = tile('participant-a')
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: camera })
  onTestFinished(() => void Reflect.deleteProperty(document, 'fullscreenElement'))
  document.dispatchEvent(new Event('fullscreenchange'))
  await change('c', { speaking: true, spokeAt: 1 })
  expect(at('participant-c')).toBe('490px 103px')
  expect(tile('participant-a')).toBe(camera)
  expect(setVisibleParticipants).toHaveBeenLastCalledWith(['a', 'c'])
})

it('moves a raised hand to the front without moving tiles in the page', async () => {
  const { change, tiles, at } = call('abc', 1400, 760)
  const before = tiles()
  const front = at('participant-a')
  await change('c', { handRaisedAt: '2026-10-01T10:00:00Z' })
  expect(at('participant-c')).toBe(front)
  expect(before).toHaveLength(4)
  expect(tiles()).toEqual(before)
})
