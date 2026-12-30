import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vitest'
import { ref } from 'vue'

import type { Participant } from '../types'
import type { PinnedTile } from './useGridLayout'
import { useLayout as layoutOnStage } from './useLayout'

const viewport = { sidebarColumns: 1 }

function useLayout(
  participants: Parameters<typeof layoutOnStage>[0],
  pins: Parameters<typeof layoutOnStage>[1],
  extra: Parameters<typeof layoutOnStage>[3],
  options: { localTileCount?: 0 | 1 } = {},
) {
  const shape = ref({
    galleryCapacity: 4,
    isStripBelow: false,
    stripRows: 4,
    stripMaxColumns: viewport.sidebarColumns,
  })
  return layoutOnStage(participants, pins, ref([]), extra, { ...options, shape })
}

describe('useLayout', () => {
  it('uses the tile normally reserved for local media when configured with zero local tiles', () => {
    const participants = Object.fromEntries(
      Array.from({ length: 4 }, (_, index) => [
        `p${index}`,
        { user_id: `p${index}`, user_name: `P${index}` },
      ]),
    )
    const normal = useLayout(fromPartial(ref(participants)), ref([]), ref(0))
    const recorder = useLayout(fromPartial(ref(participants)), ref([]), ref(0), {
      localTileCount: 0,
    })

    expect(normal.displayParticipants.value.list).toHaveLength(2)
    expect(recorder.displayParticipants.value.list).toHaveLength(4)
  })

  it('names only the first three hidden people so the tooltip fits on screen', () => {
    const participants = Object.fromEntries(
      Array.from({ length: 10 }, (_, index) => [
        `p${index}`,
        { user_id: `p${index}`, user_name: `P${index}` },
      ]),
    )
    const layout = useLayout(fromPartial(ref(participants)), ref([]), ref(3))

    expect(layout.displayParticipants.value.hidden).toHaveLength(10)
    expect(layout.hiddenParticipantsTooltip.value).toBe('P0, P1, P2 and 7 more')
  })
})

function setupLayout() {
  const participants = ref<Record<string, Participant>>(
    Object.fromEntries(
      ['a', 'b', 'c', 'd', 'e'].map((id) => [
        id,
        {
          user_id: id,
          user_name: id,
          avatar: null,
          initials: id,
          video_enabled: true,
        },
      ]),
    ),
  )
  return { participants }
}

it('widens a small pinned strip once when joins overflow it and keeps it through departures', () => {
  viewport.sidebarColumns = 2
  try {
    const { participants } = setupLayout()
    delete participants.value.b
    delete participants.value.c
    delete participants.value.d
    const pins = ref<PinnedTile[]>([{ type: 'participant', id: 'e' }])
    const layout = useLayout(participants, pins, ref(0))
    expect(layout.stripColumns.value).toBe(1)
    participants.value.b = { ...participants.value.a, user_id: 'b' }
    participants.value.c = { ...participants.value.a, user_id: 'c' }
    expect(layout.stripColumns.value).toBe(1)
    for (const id of ['d', 'f', 'g'])
      participants.value[id] = { ...participants.value.a, user_id: id }
    expect(layout.stripColumns.value).toBe(2)
    expect(layout.displayParticipants.value.list.map((p) => p.user_id)).toEqual([
      'a',
      'b',
      'c',
      'd',
      'f',
      'g',
      'e',
    ])
    expect(layout.displayParticipants.value.extra).toBe(0)
    for (const id of ['b', 'c', 'd', 'f']) delete participants.value[id]
    expect(layout.stripColumns.value).toBe(2)
  } finally {
    viewport.sidebarColumns = 1
  }
})

it.each([
  { pinned: 2, span: 2, others: 2, extra: 2 },
  { pinned: 3, span: 2, others: 0, extra: 3 },
  { pinned: 4, span: 1, others: 2, extra: 0 },
])(
  'keeps $pinned people pinned beside a share in the strip and fits the rest around them',
  ({ pinned, span, others, extra }) => {
    viewport.sidebarColumns = 2
    try {
      const { participants } = setupLayout()
      participants.value.f = { ...participants.value.a, user_id: 'f' }
      const people = ['f', 'e', 'd', 'c'].slice(0, pinned)
      const layout = useLayout(
        participants,
        ref<PinnedTile[]>([
          ...people.map((id) => ({ type: 'participant' as const, id })),
          { type: 'screenshare', id: 'screen' },
        ]),
        ref(0),
      )
      const shown = layout.displayParticipants.value.list.map((p) => p.user_id)
      expect(layout.stripPinSpan.value).toBe(span)
      expect(shown.filter((id) => people.includes(id))).toEqual(people)
      expect(shown).toHaveLength(pinned + others)
      expect(layout.displayParticipants.value.extra).toBe(extra)
      expect(pinned * span + 1 + others + (extra ? 1 : 0)).toBeLessThanOrEqual(8)
    } finally {
      viewport.sidebarColumns = 1
    }
  },
)
