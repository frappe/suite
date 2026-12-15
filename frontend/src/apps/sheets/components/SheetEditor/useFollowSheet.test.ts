import { describe, expect, it } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'

import { useFollowSheet } from './useFollowSheet'

function followed(user: string | null = 'ana@example.com', remote: string | null = 'Sheet1') {
  const users = ref<{ user: string; sub_sheet: string | null }[]>([
    { user: 'ana@example.com', sub_sheet: remote },
  ])
  const currentSheet = ref('Sheet1')
  const sheetNames = ref(['Sheet1', 'Budget'])
  const unfollowed: string[] = []
  effectScope().run(() =>
    useFollowSheet({
      followUser: () => user,
      users,
      sheetNames,
      currentSheet,
      switchSheet: (name) => (currentSheet.value = name),
      unfollow: () => unfollowed.push(currentSheet.value),
    }),
  )
  return { users, sheetNames, currentSheet, unfollowed }
}

describe('following someone through a spreadsheet', () => {
  it('opens the sheet they move to, and stops following once this person opens another', async () => {
    const { users, currentSheet, unfollowed } = followed()

    users.value = [{ user: 'ana@example.com', sub_sheet: 'Budget' }]
    await nextTick()
    expect([currentSheet.value, unfollowed]).toEqual(['Budget', []])

    currentSheet.value = 'Sheet1'
    await nextTick()
    expect(unfollowed).toEqual(['Sheet1'])
  })

  it('opens a sheet they made once it reaches this tab, after their move did', async () => {
    const { users, sheetNames, currentSheet } = followed()

    users.value = [{ user: 'ana@example.com', sub_sheet: 'Sheet3' }]
    await nextTick()
    expect(currentSheet.value).toBe('Sheet1')

    sheetNames.value = [...sheetNames.value, 'Sheet3']
    await nextTick()
    expect(currentSheet.value).toBe('Sheet3')
  })

  it('stops following when this person opens another tab before the followed one moves', async () => {
    const { currentSheet, unfollowed } = followed('ana@example.com', null)

    currentSheet.value = 'Budget'
    await nextTick()

    expect([currentSheet.value, unfollowed]).toEqual(['Budget', ['Budget']])
  })

  it('stays following when the current tab is renamed or removed', async () => {
    const { sheetNames, currentSheet, unfollowed } = followed()

    sheetNames.value = ['Budget']
    currentSheet.value = 'Budget'
    await nextTick()

    expect([currentSheet.value, unfollowed]).toEqual(['Budget', []])
  })

  it('moves nobody when following no one', async () => {
    const { users, currentSheet, unfollowed } = followed(null)

    users.value = [{ user: 'ana@example.com', sub_sheet: 'Budget' }]
    await nextTick()
    currentSheet.value = 'Budget'
    await nextTick()

    expect([currentSheet.value, unfollowed]).toEqual(['Budget', []])
  })
})
