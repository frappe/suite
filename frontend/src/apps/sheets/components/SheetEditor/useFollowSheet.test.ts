import { describe, expect, it } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'

import { useFollowSheet } from './useFollowSheet'

function followed(user: string | null = 'ana@example.com') {
  const users = ref<{ user: string; sub_sheet: string | null }[]>([
    { user: 'ana@example.com', sub_sheet: 'Sheet1' },
  ])
  const currentSheet = ref('Sheet1')
  const unfollowed: string[] = []
  effectScope().run(() =>
    useFollowSheet({
      followUser: () => user,
      users,
      sheetNames: ref(['Sheet1', 'Budget']),
      currentSheet,
      switchSheet: (name) => (currentSheet.value = name),
      unfollow: () => unfollowed.push(currentSheet.value),
    }),
  )
  return { users, currentSheet, unfollowed }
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

  it('moves nobody when following no one', async () => {
    const { users, currentSheet, unfollowed } = followed(null)

    users.value = [{ user: 'ana@example.com', sub_sheet: 'Budget' }]
    await nextTick()
    currentSheet.value = 'Budget'
    await nextTick()

    expect([currentSheet.value, unfollowed]).toEqual(['Budget', []])
  })
})
