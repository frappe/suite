import { fromPartial } from '@total-typescript/shoehorn'
import { expect, it } from 'vitest'
import { ref, type Ref } from 'vue'

import type { Participant } from '../types'
import type { PinnedTile } from './useGridLayout'
import { useLayout as layoutOnStage } from './useLayout'

function useLayout(
  participants: Parameters<typeof layoutOnStage>[0],
  pins: PinnedTile[] | Ref<PinnedTile[]>,
  extra: number,
  { stripMaxColumns = 1, localTileCount }: { stripMaxColumns?: number; localTileCount?: 0 } = {},
) {
  const shape = ref({ galleryCapacity: 4, isStripBelow: false, stripRows: 4, stripMaxColumns })
  return layoutOnStage(participants, ref(pins), ref([]), ref(extra), { shape, localTileCount })
}

const person = (id: string): Participant =>
  fromPartial({ user_id: id, user_name: id.toUpperCase() })
const people = (ids: string) =>
  ref<Record<string, Participant>>(Object.fromEntries([...ids].map((id) => [id, person(id)])))

it('uses the tile normally reserved for local media when configured with zero local tiles', () => {
  const shown = (options = {}) =>
    useLayout(people('abcd'), [], 0, options).displayParticipants.value.list
  expect(shown()).toHaveLength(2)
  expect(shown({ localTileCount: 0 })).toHaveLength(4)
})

it('names only the first three hidden people so the tooltip fits on screen', () => {
  const layout = useLayout(people('abcdefghij'), [], 3)
  expect(layout.displayParticipants.value.hidden).toHaveLength(10)
  expect(layout.hiddenParticipantsTooltip.value).toBe('A, B, C and 7 more')
})

it('widens a small pinned strip once when joins overflow it and keeps it through departures', () => {
  const participants = people('ae')
  const layout = useLayout(participants, [{ type: 'participant', id: 'e' }], 0, {
    stripMaxColumns: 2,
  })
  const join = (ids: string) => {
    for (const id of ids) participants.value[id] = person(id)
  }
  expect(layout.stripColumns.value).toBe(1)
  join('bc')
  expect(layout.stripColumns.value).toBe(1)
  join('dfg')
  expect(layout.stripColumns.value).toBe(2)
  const { list, hidden } = layout.displayParticipants.value
  expect(list.map((p) => p.user_id).join('')).toBe('abcdfge')
  expect(hidden).toEqual([])
  for (const id of 'bcdf') delete participants.value[id]
  expect(layout.stripColumns.value).toBe(2)
})

it.each([
  { pinned: 'fe', span: 2, others: 2, extra: 2 },
  { pinned: 'fed', span: 2, others: 0, extra: 3 },
  { pinned: 'fedc', span: 1, others: 2, extra: 0 },
])(
  'keeps $pinned pinned beside a share in the strip and fits the rest around them',
  ({ pinned, span, others, extra }) => {
    const pins: PinnedTile[] = [...pinned].map((id) => ({ type: 'participant', id }))
    const layout = useLayout(
      people('abcdef'),
      [...pins, { type: 'screenshare', id: 'screen' }],
      0,
      {
        stripMaxColumns: 2,
      },
    )
    const { list, hidden } = layout.displayParticipants.value
    const shown = list.map((p) => p.user_id)
    expect(layout.stripPinSpan.value).toBe(span)
    expect(shown.filter((id) => pinned.includes(id)).join('')).toBe(pinned)
    expect(shown).toHaveLength(pinned.length + others)
    expect(hidden).toHaveLength(extra)
    expect(pinned.length * span + 1 + others + (extra ? 1 : 0)).toBeLessThanOrEqual(8)
  },
)
