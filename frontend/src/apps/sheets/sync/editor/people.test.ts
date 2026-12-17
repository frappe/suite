import { expect, it } from 'vitest'

import { openEditor, Sheet } from './test-editors'

it('gives a new move key each time a person types in the cell they are on', async () => {
  const sheet = new Sheet()
  const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
  ben.sync.shareSelection({ sheet: 'Main', r0: 1, c0: 1, r1: 1, c1: 1 })
  const selection = sheet.selectedBy.get('ben') ?? null
  const keyAt = (typed: number) => {
    sheet.peersSeenBy.set('ann', [
      {
        pid: 7,
        user: 'ben',
        arrival: 2,
        idleSince: null,
        selection,
        typed,
        view: null,
        following: null,
      },
    ])
    return ann.sync.people('ann', (user) => ({ fullName: user })).cursors.get('7')?.moveKey
  }
  const [once, twice] = [keyAt(1), keyAt(2)]
  expect(once).toBeDefined()
  expect(twice).not.toBe(once)
  expect(keyAt(2)).toBe(twice)
})

it('marks a person idle while every tab of theirs is, and active again once one moves or types', async () => {
  const sheet = new Sheet()
  const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
  ben.sync.shareSelection({ sheet: 'Main', r0: 1, c0: 1, r1: 1, c1: 1 })
  const selection = sheet.selectedBy.get('ben') ?? null
  const idleAt = (idleSince: number | null) => {
    sheet.peersSeenBy.set('ann', [
      {
        pid: 7,
        user: 'ben',
        arrival: 2,
        idleSince,
        selection,
        typed: 0,
        view: null,
        following: null,
      },
    ])
    return ann.sync.people('ann', (user) => ({ fullName: user })).cursors.get('7')?.idle
  }
  expect(idleAt(null)).toBe(false)
  expect(idleAt(500)).toBe(true)
  expect(idleAt(null)).toBe(false)
})

it("shares a person's view as its top-left cell, and reads it back on the right tab", async () => {
  const sheet = new Sheet()
  const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
  ben.sync.shareSelection({ sheet: 'Main', r0: 1, c0: 1, r1: 1, c1: 1 })
  ben.sync.shareView({ sheet: 'Main', r0: 40, c0: 3, r1: 40, c1: 3 })
  const [selection, view] = [sheet.selectedBy.get('ben') ?? null, sheet.viewedBy.get('ben') ?? null]
  sheet.peersSeenBy.set('ann', [
    {
      pid: 7,
      user: 'ben',
      arrival: 2,
      idleSince: null,
      selection,
      typed: 0,
      view,
      following: null,
    },
  ])

  const [ben7] = ann.sync.people('ann', (user) => ({ fullName: user })).users

  expect(view).not.toBeNull()
  expect(ben7).toMatchObject({ pid: 7, view: { sheet: 'Main', row: 40, col: 3 } })
  ben.sync.shareView(null)
  expect(sheet.viewedBy.get('ben')).toBeNull()
})

it('counts the people following me, and only them', async () => {
  const sheet = new Sheet()
  const ann = await openEditor(sheet, 'ann')
  const peer = (pid: number, following: number | null) => ({
    pid,
    user: `user${pid}`,
    arrival: pid,
    idleSince: null,
    selection: null,
    typed: 0,
    view: null,
    following,
  })
  sheet.peersSeenBy.set('ann', [peer(7, 1), peer(8, 1), peer(9, 7), peer(10, null)])

  expect(ann.sync.people('ann', (user) => ({ fullName: user })).followers).toBe(2)
  ann.sync.shareFollowing(7)
  expect(sheet.followingBy.get('ann')).toBe(7)
})
