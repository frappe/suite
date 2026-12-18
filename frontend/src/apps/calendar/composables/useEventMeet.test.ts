import { describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

import { useEventMeet } from '@/apps/calendar/composables/useEventMeet'

const saved = vi.hoisted(() => ({ room: '' }))
vi.mock('@/api', () => ({
  api: { meet: { rooms: {} } },
  useQuery: () => ({ data: saved.room && { meeting_url: saved.room, rooms: [] } }),
  useMutation: () => ({ run: vi.fn() }),
}))

const eventWithGuests = () => {
  const invited = ref(false)
  const meet = useEventMeet({ account: () => 'acc', title: () => '', invited: () => invited.value })
  const guests = async (has: boolean) => {
    invited.value = has
    await nextTick()
  }
  return { meet, guests }
}

describe('useEventMeet', () => {
  it('adds a call with the first guest and drops it with the last, until the person decides', async () => {
    saved.room = ''
    const { meet, guests } = eventWithGuests()

    await guests(true)
    expect(meet.meetOn.value).toBe(true)
    await guests(false)
    expect(meet.meetOn.value).toBe(false)

    await guests(true)
    meet.setMeet(false)
    await guests(false)
    await guests(true)
    expect(meet.meetOn.value).toBe(false)
  })

  it('keeps a call that was on before any guest when the last guest leaves', async () => {
    saved.room = 'https://suite.test/meet/team-room'
    const { meet, guests } = eventWithGuests()
    expect(meet.meetOn.value).toBe(true)

    await guests(true)
    await guests(false)

    expect(meet.meetOn.value).toBe(true)
  })
})
