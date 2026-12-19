import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'

import type { Peer } from '@/platform/collab'
import { roomColours } from '@/platform/collab/colours'

import { readPresence, sendFollowing, sendSelection, sendTyping, sendView } from './presence'
import { addSheet, axis, initDoc } from './schema'
import { readSavedSelection, selectionToIds } from './selection'

function sheetDoc() {
  const doc = new Y.Doc()
  initDoc(doc)
  const id = addSheet(doc, 'Sheet1')
  addSheet(doc, 'Sheet2')
  axis(doc, id, 'rows').ensure(9)
  axis(doc, id, 'cols').ensure(4)
  return doc
}

const peer = (pid: number, user: string, arrival: number): Peer => ({
  pid,
  user,
  arrival,
  idleSince: null,
})

function presenceOf(
  doc: Y.Doc,
  peers: Peer[],
  cursors: Record<number, unknown>,
  typed: Record<number, number> = {},
) {
  const states = new Map<number, unknown>(
    Object.entries(cursors).map(([pid, cursor]) => [
      Number(pid),
      { cursor, typed: typed[Number(pid)] },
    ]),
  )
  return {
    peers,
    ownPid: 1,
    ownArrival: 1,
    awareness: fromPartial<import('y-protocols/awareness').Awareness>({ getStates: () => states }),
    doc,
  }
}

const names = (user: string) => ({ fullName: user === 'ann@x' ? 'Ann Lee' : user })

describe('presence', () => {
  it("reads each person's view and counts the people following this tab", () => {
    const doc = sheetDoc()
    const view = selectionToIds(doc, { sheet: 'Sheet1', r0: 6, c0: 1, r1: 6, c1: 1 })
    const states = new Map<number, unknown>([
      [7, { view }],
      [8, { following: 1 }],
      [9, { following: 7 }],
    ])
    const p = {
      ...presenceOf(doc, [peer(7, 'ann@x', 2), peer(8, 'ben@x', 3), peer(9, 'cy@x', 4)], {}),
      awareness: fromPartial<Awareness>({ getStates: () => states }),
    }

    const { users, followers } = readPresence(p, doc, 'me@x', names)

    expect(users[0]).toMatchObject({ pid: 7, view: { sheet: 'Sheet1', row: 6, col: 1 } })
    expect(users[1]?.view).toBeNull()
    expect(followers).toBe(1)
  })

  it('sends the view and whom this tab follows as their own fields', () => {
    const doc = sheetDoc()
    const awareness = new Awareness(doc)
    sendView({ awareness }, doc, { sheet: 'Sheet2', r0: 3, c0: 0, r1: 3, c1: 0 })
    sendFollowing({ awareness }, 7)

    expect(readSavedSelection(awareness.getLocalState()?.view)).not.toBeNull()
    expect(awareness.getLocalState()?.following).toBe(7)
    awareness.destroy()
  })

  it("draws a peer's selected range in their colour, with their name", () => {
    const doc = sheetDoc()
    const cursor = selectionToIds(doc, { sheet: 'Sheet1', r0: 2, c0: 1, r1: 4, c1: 2 })
    const p = presenceOf(doc, [peer(7, 'ann@x', 2)], { 7: cursor })
    const { users, cursors } = readPresence(p, doc, 'me@x', names)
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

  describe('what counts as a move', () => {
    const moveOf = (doc: Y.Doc, cursor: unknown) => {
      const p = presenceOf(doc, [peer(7, 'ann@x', 2)], { 7: cursor })
      return readPresence(p, doc, 'me@x', names).cursors.get('7')!.moveKey
    }
    const at = { sheet: 'Sheet1', r0: 5, c0: 0, r1: 5, c1: 0 }

    it('stays the same when rows inserted above push the selection down', () => {
      const doc = sheetDoc()
      const cursor = selectionToIds(doc, at)
      const before = moveOf(doc, cursor)
      axis(doc, doc.getArray<string>('sheets').get(0), 'rows').insert(0, 2)
      expect(moveOf(doc, cursor)).toBe(before)
    })

    it('changes each time the peer types into the cell they are on', () => {
      const doc = sheetDoc()
      const cursor = selectionToIds(doc, at)
      const typedOf = (typed: number) => {
        const p = presenceOf(doc, [peer(7, 'ann@x', 2)], { 7: cursor }, { 7: typed })
        return readPresence(p, doc, 'me@x', names).cursors.get('7')!.moveKey
      }
      expect(typedOf(1)).not.toBe(moveOf(doc, cursor))
      expect(typedOf(2)).not.toBe(typedOf(1))
      expect(typedOf(2)).toBe(typedOf(2))
    })

    it('changes when the peer extends their range from the same cell', () => {
      const doc = sheetDoc()
      const extended = selectionToIds(doc, { ...at, r1: 7 })
      expect(moveOf(doc, extended)).not.toBe(moveOf(doc, selectionToIds(doc, at)))
    })
  })

  it('keeps the box on its cells when rows are inserted above it', () => {
    const doc = sheetDoc()
    const cursor = selectionToIds(doc, { sheet: 'Sheet1', r0: 5, c0: 0, r1: 5, c1: 0 })
    const sheetId = doc.getArray<string>('sheets').get(0)
    axis(doc, sheetId, 'rows').insert(0, 2)
    const p = presenceOf(doc, [peer(7, 'ann@x', 2)], { 7: cursor })
    expect(readPresence(p, doc, 'me@x', names).cursors.get('7')?.row).toBe(7)
  })

  it('shows a viewer as an avatar without a box', () => {
    const doc = sheetDoc()
    const p = presenceOf(doc, [peer(8, 'viewer@x', 3)], {})
    const { users, cursors } = readPresence(p, doc, 'me@x', names)
    expect(users.map((u) => u.user)).toEqual(['viewer@x'])
    expect(users[0]!.sub_sheet).toBeNull()
    expect(users[0]!.cell).toBeNull()
    expect(cursors.size).toBe(0)
  })

  it("leaves out this person's other tabs, and shows one avatar per person", () => {
    const doc = sheetDoc()
    const p = presenceOf(doc, [peer(2, 'me@x', 1), peer(3, 'ann@x', 2), peer(4, 'ann@x', 5)], {})
    expect(readPresence(p, doc, 'me@x', names).users.map((u) => u.user)).toEqual(['ann@x'])
  })

  it('calls a person idle only once every tab of theirs is, from the last to go', () => {
    const doc = sheetDoc()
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
    const { users } = readPresence(presenceOf(doc, peers, {}), doc, 'me@x', names)
    expect(users.map((u) => [u.user, u.idleSince])).toEqual([
      ['ann@x', 900],
      ['bob@x', null],
    ])
  })

  it("dims a person's box while every tab of theirs is idle, and not once one moves or types", () => {
    const doc = sheetDoc()
    const cursor = selectionToIds(doc, { sheet: 'Sheet1', r0: 1, c0: 1, r1: 1, c1: 1 })
    const idleAt = (ownTab: number | null, otherTab: number | null) => {
      const peers = [
        { ...peer(3, 'ann@x', 2), idleSince: ownTab },
        { ...peer(4, 'ann@x', 3), idleSince: otherTab },
      ]
      return readPresence(presenceOf(doc, peers, { 3: cursor }), doc, 'me@x', names).cursors.get(
        '3',
      )?.idle
    }
    expect(idleAt(null, null)).toBe(false)
    expect(idleAt(500, null)).toBe(false)
    expect(idleAt(500, 900)).toBe(true)
    expect(idleAt(null, 900)).toBe(false)
  })

  it('tells two guests apart', () => {
    const doc = sheetDoc()
    const p = presenceOf(doc, [peer(36, 'Guest', 2), peer(37, 'Guest', 3)], {})
    const names = readPresence(p, doc, 'me@x', (u) => ({ fullName: u })).users.map(
      (u) => u.full_name,
    )
    expect(names).toHaveLength(2)
    expect(new Set(names).size).toBe(2)
    for (const name of names) expect(name).toMatch(/^Guest /)
  })

  it('drops a selection on a deleted sheet, or one that is malformed', () => {
    const doc = sheetDoc()
    const p = presenceOf(doc, [peer(7, 'ann@x', 2), peer(9, 'bob@x', 3)], {
      7: { sheetId: 'gone', r0: 0, c0: 0, r1: 0, c1: 0 },
      9: { sheetId: 'x', r0: -1, c0: '', r1: {}, c1: 0 },
    })
    expect(readPresence(p, doc, 'me@x', names).cursors.size).toBe(0)
  })

  it('gives each person the colour Writer gives them, both shades', () => {
    const doc = sheetDoc()
    const peers = [peer(3, 'ann@x', 2), peer(4, 'bob@x', 3), peer(5, 'Guest', 4)]
    const p = presenceOf(doc, peers, {})
    const own = { pid: 1, user: 'me@x', arrival: 1, idleSince: null }
    const writer = roomColours(peers, own)
    const { users } = readPresence(p, doc, 'me@x', names)
    expect(users.map((u) => u.colour)).toEqual([writer.get(3), writer.get(4), writer.get(5)])
    expect(users[0]!.colour).toHaveProperty('dark.ink')
  })

  it("sends this tab's selection by ids", () => {
    const doc = sheetDoc()
    const setLocalStateField = vi.fn()
    sendSelection({ awareness: fromPartial({ setLocalStateField }) }, doc, {
      sheet: 'Sheet2',
      r0: 0,
      c0: 0,
      r1: 0,
      c1: 0,
    })
    const [field, sent] = setLocalStateField.mock.calls[0]!
    expect(field).toBe('cursor')
    expect(readSavedSelection(sent)).toMatchObject({ r0: 0, c0: 0, r1: 0, c1: 0 })
  })

  it('counts each keystroke typed in this tab, as Writer does', () => {
    const awareness = new Awareness(new Y.Doc())
    awareness.setLocalStateField('cursor', 'kept')
    sendTyping({ awareness })
    sendTyping({ awareness })
    expect(awareness.getLocalState()).toEqual({ cursor: 'kept', typed: 2 })
    awareness.destroy()
  })

  describe('the name label on a cell', () => {
    type At = { pid: number; user: string; r0: number; c0: number; r1?: number; sheet?: string }

    function labelsOf(people: At[]) {
      const doc = sheetDoc()
      const peers = people.map((x, i) => peer(x.pid, x.user, i + 2))
      const states = Object.fromEntries(
        people.map(({ pid, sheet = 'Sheet1', r0, c0, r1 = r0 }) => [
          pid,
          selectionToIds(doc, { sheet, r0, c0, r1, c1: c0 }),
        ]),
      )
      const full = (u: string) => ({ fullName: u })
      const { cursors } = readPresence(presenceOf(doc, peers, states), doc, 'me@x', full)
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
      const doc = sheetDoc()
      const peers = [peer(7, 'asha@x', 2), peer(8, 'ravi@x', 3)]
      const cursor = selectionToIds(doc, { sheet: 'Sheet1', r0: 2, c0: 1, r1: 2, c1: 1 })
      const p = presenceOf(doc, peers, { 7: cursor, 8: cursor })
      const { cursors } = readPresence(p, doc, 'me@x', names)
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
