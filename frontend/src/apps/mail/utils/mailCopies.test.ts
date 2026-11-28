import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vitest'

import type { Mail, MailCopy } from '@/apps/mail/types'

import {
  byCopyId,
  copiesBeside,
  isMailSeen,
  mailCopies,
  mailCopyIds,
  mailCopyNames,
} from './mailCopies'

const mail = (overrides: Partial<Mail> = {}): Mail =>
  fromPartial<Mail>({ name: 'message-d1', id: 'd1', ...overrides })

// What the server hangs off a self-addressed message: the copy sitting in Sent, which the thread
// doesn't show but every action still has to reach.
const sentCopy = fromPartial<MailCopy>({ name: 'message-s1', id: 's1' })

describe('mailCopies', () => {
  it('is the message itself when the account holds only one of it', () => {
    const only = mail()
    expect(mailCopies(only)).toEqual([only])
  })

  it('leads with the message the thread shows, then the copies it stands in for', () => {
    const shown = mail({ duplicates: [sentCopy] })
    expect(mailCopies(shown)).toEqual([shown, sentCopy])
  })

  it('gives an action every id, so no copy is left behind in Sent', () => {
    expect(mailCopyIds(mail({ duplicates: [sentCopy] }))).toEqual(['d1', 's1'])
  })

  it('gives a delete every document name', () => {
    expect(mailCopyNames(mail({ duplicates: [sentCopy] }))).toEqual(['message-d1', 'message-s1'])
  })
})

describe('isMailSeen', () => {
  it('counts a reply you sent yourself as read, though its delivered copy is unread', () => {
    const delivered = mail({ seen: 0, duplicates: [{ ...sentCopy, seen: 1 }] })
    expect(isMailSeen(delivered)).toBe(true)
  })

  it('leaves a message unread while no copy of it has been read', () => {
    expect(isMailSeen(mail({ seen: 0 }))).toBe(false)
    expect(isMailSeen(mail({ seen: 0, duplicates: [{ ...sentCopy, seen: 0 }] }))).toBe(false)
  })
})

// A reply to yourself: the thread shows its Sent copy until it is delivered, and the server leads
// with the delivered copy from then on.
describe('a message whose leading copy changed', () => {
  const delivered = mail({ duplicates: [sentCopy] })

  it('is found under the copy the thread already shows', () => {
    expect(byCopyId([delivered]).get('s1')).toEqual({ message: delivered, copy: sentCopy })
    expect(byCopyId([delivered]).get('d1')).toEqual({ message: delivered, copy: delivered })
  })

  it('gives the shown copy the delivered one to act on, and not itself twice', () => {
    expect(copiesBeside(delivered, 's1').map((copy) => copy.id)).toEqual(['d1'])
    expect(copiesBeside(delivered, 'd1').map((copy) => copy.id)).toEqual(['s1'])
  })
})
