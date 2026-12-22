import { describe, expect, it } from 'vitest'

import type { Peer } from '@/platform/collab'
import { roomColours } from '@/platform/collab/colours'

import { peopleHere, type Person } from './presence'
import type { Selection } from './sheetSync'

const peer = (pid: number, user: string, arrival: number): Peer => ({
  pid,
  user,
  arrival,
  idleSince: null,
})

interface Shared {
  selection?: Selection
  typed?: number
  view?: Selection
  following?: number
}

function seen(
  peers: Peer[],
  shared: Record<number, Shared> = {},
  person: (user: string) => Person = names,
) {
  return peopleHere(
    { peers, ownPid: 1, ownArrival: 1 },
    'me@x',
    person,
    ({ pid }) => {
      const at = shared[pid]
      return at?.selection
        ? { selection: at.selection, moveKey: JSON.stringify([at.selection, at.typed ?? null]) }
        : null
    },
    ({ pid }) => ({ view: shared[pid]?.view ?? null, following: shared[pid]?.following ?? null }),
  )
}

const cell = (r0: number, c0: number, sheet = 'Sheet1', r1 = r0, c1 = c0): Selection => ({
  sheet,
  r0,
  c0,
  r1,
  c1,
})

const names = (user: string) => ({ fullName: user === 'ann@x' ? 'Ann Lee' : user })

describe('presence', () => {
  it("reads each person's view and counts the people following this tab", () => {
    const peers = [peer(7, 'ann@x', 2), peer(8, 'ben@x', 3), peer(9, 'cy@x', 4)]
    const { users, followers } = seen(peers, {
      7: { view: cell(6, 1) },
      8: { following: 1 },
      9: { following: 7 },
    })

    expect(users[0]).toMatchObject({ pid: 7, view: { sheet: 'Sheet1', row: 6, col: 1 } })
    expect(users[1]?.view).toBeNull()
    expect(followers).toBe(1)
  })

  it("draws a peer's selected range in their colour, with their name", () => {
    const { users, cursors } = seen([peer(7, 'ann@x', 2)], {
      7: { selection: cell(2, 1, 'Sheet1', 4, 2) },
    })
    expect(cursors.get('7')).toMatchObject({
      row: 2,
      col: 1,
      range: { r0: 2, c0: 1, r1: 4, c1: 2 },
      subSheet: 'Sheet1',
      label: 'Ann',
    })
    expect(users).toEqual([
      expect.objectContaining({
        user: 'ann@x',
        full_name: 'Ann Lee',
        sub_sheet: 'Sheet1',
        cell: { row: 2, col: 1 },
      }),
    ])
    expect(cursors.get('7')!.colour).toBe(users[0]!.colour)
  })

  it('takes the move key the sync gives each place', () => {
    const at = cell(5, 0)
    const keyOf = (typed?: number) =>
      seen([peer(7, 'ann@x', 2)], { 7: { selection: at, typed } }).cursors.get('7')!.moveKey
    expect(keyOf(1)).not.toBe(keyOf())
    expect(keyOf(2)).not.toBe(keyOf(1))
    expect(keyOf(2)).toBe(keyOf(2))
  })

  it('shows a viewer as an avatar without a box', () => {
    const { users, cursors } = seen([peer(8, 'viewer@x', 3)])
    expect(users.map((u) => u.user)).toEqual(['viewer@x'])
    expect(users[0]!.sub_sheet).toBeNull()
    expect(users[0]!.cell).toBeNull()
    expect(cursors.size).toBe(0)
  })

  it("leaves out this person's other tabs, and shows one avatar per person", () => {
    const peers = [peer(2, 'me@x', 1), peer(3, 'ann@x', 2), peer(4, 'ann@x', 5)]
    expect(seen(peers).users.map((u) => u.user)).toEqual(['ann@x'])
  })

  it('calls a person idle only once every tab of theirs is, from the last to go', () => {
    const idle = (pid: number, user: string, idleSince: number | null) => ({
      ...peer(pid, user, pid),
      idleSince,
    })
    const peers = [
      idle(3, 'ann@x', 500),
      idle(4, 'ann@x', 900),
      idle(5, 'bob@x', 500),
      idle(6, 'bob@x', null),
    ]
    expect(seen(peers).users.map((u) => [u.user, u.idleSince])).toEqual([
      ['ann@x', 900],
      ['bob@x', null],
    ])
  })

  it("dims a person's box while every tab of theirs is idle, and not once one moves or types", () => {
    const idleAt = (ownTab: number | null, otherTab: number | null) => {
      const peers = [
        { ...peer(3, 'ann@x', 2), idleSince: ownTab },
        { ...peer(4, 'ann@x', 3), idleSince: otherTab },
      ]
      return seen(peers, { 3: { selection: cell(1, 1) } }).cursors.get('3')?.idle
    }
    expect(idleAt(null, null)).toBe(false)
    expect(idleAt(500, null)).toBe(false)
    expect(idleAt(500, 900)).toBe(true)
    expect(idleAt(null, 900)).toBe(false)
  })

  it('tells two guests apart', () => {
    const { users } = seen([peer(36, 'Guest', 2), peer(37, 'Guest', 3)], {}, (u) => ({
      fullName: u,
    }))
    const shown = users.map((u) => u.full_name)
    expect(shown).toHaveLength(2)
    expect(new Set(shown).size).toBe(2)
    for (const name of shown) expect(name).toMatch(/^Guest /)
  })

  it('gives each person the colour Writer gives them, both shades', () => {
    const peers = [peer(3, 'ann@x', 2), peer(4, 'bob@x', 3), peer(5, 'Guest', 4)]
    const own = { pid: 1, user: 'me@x', arrival: 1, idleSince: null }
    const writer = roomColours(peers, own)
    const { users } = seen(peers)
    expect(users.map((u) => u.colour)).toEqual([writer.get(3), writer.get(4), writer.get(5)])
    expect(users[0]!.colour).toHaveProperty('dark.ink')
  })

  describe('the name label on a cell', () => {
    type At = { pid: number; user: string; r0: number; c0: number; r1?: number; sheet?: string }

    function labelsOf(people: At[]) {
      const peers = people.map((x, i) => peer(x.pid, x.user, i + 2))
      const shared = Object.fromEntries(
        people.map(({ pid, sheet = 'Sheet1', r0, c0, r1 = r0 }) => [
          pid,
          { selection: cell(r0, c0, sheet, r1, c0) },
        ]),
      )
      const { cursors } = seen(peers, shared, (u) => ({ fullName: u }))
      return new Map([...cursors].map(([pid, cursor]) => [pid, cursor.label]))
    }

    it('shows both names, comma-separated, when two people are on the same cell', () => {
      const labels = labelsOf([
        { pid: 7, user: 'Asha Rao', r0: 2, c0: 1 },
        { pid: 8, user: 'Ravi Kumar', r0: 2, c0: 1 },
      ])
      expect(labels.get('7')).toBe('Asha, Ravi')
      expect(labels.get('8')).toBeNull()
    })

    it('lets either person on a shared cell bring the shared label back', () => {
      const peers = [peer(7, 'asha@x', 2), peer(8, 'ravi@x', 3)]
      const at = { selection: cell(2, 1) }
      const { cursors } = seen(peers, { 7: at, 8: at })
      expect(cursors.get('7')!.labelPeers).toEqual(['7', '8'])
      expect(cursors.get('8')!.labelPeers).toEqual([])
    })

    it('gives everyone their own label on different cells or sheets', () => {
      const labels = labelsOf([
        { pid: 7, user: 'Asha Rao', r0: 2, c0: 1 },
        { pid: 8, user: 'Ravi Kumar', r0: 3, c0: 1 },
        { pid: 9, user: 'Sam Lee', r0: 2, c0: 1, sheet: 'Sheet2' },
      ])
      expect([...labels.values()]).toEqual(['Asha', 'Ravi', 'Sam'])
    })

    it('ends a long list of names with +N', () => {
      const labels = labelsOf([
        { pid: 7, user: 'Asha Rao', r0: 0, c0: 0 },
        { pid: 8, user: 'Ravindranath K', r0: 0, c0: 0 },
        { pid: 9, user: 'Samantha Lee', r0: 0, c0: 0 },
        { pid: 10, user: 'Bo Chen', r0: 0, c0: 0 },
      ])
      expect(labels.get('7')).toBe('Asha, Ravindranath +2')
    })

    it('names a person once when two of their tabs are on the cell', () => {
      const labels = labelsOf([
        { pid: 7, user: 'Asha Rao', r0: 0, c0: 0 },
        { pid: 8, user: 'Asha Rao', r0: 0, c0: 0 },
        { pid: 9, user: 'Ravi Kumar', r0: 0, c0: 0 },
      ])
      expect(labels.get('7')).toBe('Asha, Ravi')
    })

    it('tells two guests on one cell apart', () => {
      const labels = labelsOf([
        { pid: 2847193650, user: 'Guest', r0: 0, c0: 0 },
        { pid: 1029384756, user: 'Guest', r0: 0, c0: 0 },
      ])
      expect(labels.get('2847193650')).toMatch(/^Guest \w{4}, Guest \w{4}$/)
    })

    it('drops a name at once when its person moves away', () => {
      const ravi = { pid: 8, user: 'Ravi Kumar', r0: 2, c0: 1 }
      const together = labelsOf([{ pid: 7, user: 'Asha Rao', r0: 2, c0: 1 }, ravi])
      const apart = labelsOf([{ pid: 7, user: 'Asha Rao', r0: 4, c0: 0 }, ravi])
      expect(together.get('7')).toBe('Asha, Ravi')
      expect([apart.get('7'), apart.get('8')]).toEqual(['Asha', 'Ravi'])
    })

    it('counts a range as on the cell where its label sits, its top-left', () => {
      const labels = labelsOf([
        { pid: 7, user: 'Asha Rao', r0: 2, c0: 1, r1: 6 },
        { pid: 8, user: 'Ravi Kumar', r0: 2, c0: 1 },
      ])
      expect(labels.get('7')).toBe('Asha, Ravi')
    })
  })
})
