import { expect, it } from 'vitest'

import { openEditor, Sheet } from './test-editors'

it('gives a new move key each time a person types in the cell they are on', async () => {
  const sheet = new Sheet()
  const [ann, ben] = [await openEditor(sheet, 'ann'), await openEditor(sheet, 'ben')]
  ben.sync.shareSelection({ sheet: 'Main', r0: 1, c0: 1, r1: 1, c1: 1 })
  const selection = sheet.selectedBy.get('ben') ?? null
  const keyAt = (typed: number) => {
    sheet.peersSeenBy.set('ann', [
      { pid: 7, user: 'ben', arrival: 2, idleSince: null, selection, typed },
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
      { pid: 7, user: 'ben', arrival: 2, idleSince, selection, typed: 0 },
    ])
    return ann.sync.people('ann', (user) => ({ fullName: user })).cursors.get('7')?.idle
  }
  expect(idleAt(null)).toBe(false)
  expect(idleAt(500)).toBe(true)
  expect(idleAt(null)).toBe(false)
})
