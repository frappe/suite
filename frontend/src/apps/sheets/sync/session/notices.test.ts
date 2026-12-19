import { expect, it } from 'vitest'

import { noticeText, troubleText } from './notices'

it('asks to keep the tab open, or to copy first, only for work kept nowhere else', () => {
  const unkept = { unsent: 1, isKeptOnDevice: false }
  expect(troubleText('signed-out', { unsent: 1, isKeptOnDevice: true })).toBe(
    "You're signed out. Sign in to save your changes.",
  )
  expect(troubleText('signed-out', unkept)).toContain('Keep this tab open.')
  expect(troubleText('new-version', unkept)).toContain(
    'Copy your latest changes before you reload.',
  )
  expect(noticeText({ kind: 'needs-internet' })).toBe('You need to be online to do this')
})

it('counts the changes someone else wrote over, and keeps the words for one', () => {
  expect(noticeText({ kind: 'changed', actions: Array.from({ length: 12 }, String) })).toBe(
    "12 of your changes weren't added because someone else changed those cells",
  )
  expect(noticeText({ kind: 'changed' })).toBe(
    'Someone else just changed this, so not all of your change was added',
  )
})
