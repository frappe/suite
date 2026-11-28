import { fromPartial } from '@total-typescript/shoehorn'
import { beforeAll, describe, expect, it } from 'vitest'

import type { Mail, ThreadParticipant } from '@/apps/mail/types'

import { formatThreadParticipants, threadAvatarLabel, threadParticipants } from './participants'

// `__` is installed on window by the translation plugin at app boot; the util calls it at format time,
// so standing it up before the first test is enough.
beforeAll(() => {
  window.__ = (message: string) => message
})

const participant = (name: string, email: string, is_self = false): ThreadParticipant => ({
  name,
  email,
  is_self,
})

const own = new Set(['vibhav@frappe.io'])

// Who wrote, in the order they first wrote, is worked out by the server (see test_row_summary.py);
// the row marks which of them is the user.
describe('threadParticipants', () => {
  it("marks the account's own addresses, however they are cased", () => {
    const row = {
      participants: [
        { name: 'Sarfaraz Shaikh', email: 'sarfaraz@frappe.io' },
        { name: 'Vibhav Katre', email: 'Vibhav@Frappe.io' },
      ],
    }
    expect(threadParticipants(row, own).map((p) => p.is_self)).toEqual([false, true])
  })
})

describe('formatThreadParticipants', () => {
  it('names a lone sender in full', () => {
    expect(formatThreadParticipants([participant('Sarfaraz Shaikh', 'sarfaraz@frappe.io')])).toBe(
      'Sarfaraz Shaikh',
    )
  })

  it('keeps the original sender ahead of the user who replied', () => {
    const thread = [
      participant('Sarfaraz Shaikh', 'sarfaraz@frappe.io'),
      participant('Vibhav Katre', 'vibhav@frappe.io', true),
    ]
    expect(formatThreadParticipants(thread)).toBe('Sarfaraz, me')
  })

  it('capitalizes "me" only where it heads the row', () => {
    const thread = [
      participant('Vibhav Katre', 'vibhav@frappe.io', true),
      participant('Sarfaraz Shaikh', 'sarfaraz@frappe.io'),
    ]
    expect(formatThreadParticipants(thread)).toBe('Me, Sarfaraz')
    expect(formatThreadParticipants([participant('Vibhav Katre', 'vibhav@frappe.io', true)])).toBe(
      'Me',
    )
  })

  it('says "me" once however many of the user\'s addresses wrote', () => {
    const thread = [
      participant('Sarfaraz Shaikh', 'sarfaraz@frappe.io'),
      participant('Vibhav Katre', 'vibhav@frappe.io', true),
      participant('Vibhav', 'vibhav@example.com', true),
    ]
    expect(formatThreadParticipants(thread)).toBe('Sarfaraz, me')
  })

  it('lists every name up to the limit', () => {
    const thread = [
      participant('Brittany Court', 'brittany@frappe.io'),
      participant('Milind Jain', 'milind@frappe.io'),
      participant('Vibhav Katre', 'vibhav@frappe.io', true),
    ]
    expect(formatThreadParticipants(thread)).toBe('Brittany, Milind, me')
  })

  it('elides as soon as the thread runs one name past the limit', () => {
    const thread = [
      participant('Brittany Court', 'brittany@frappe.io'),
      participant('Milind Jain', 'milind@frappe.io'),
      participant('Neha Sankhe', 'neha@frappe.io'),
      participant('Vibhav Katre', 'vibhav@frappe.io', true),
    ]
    expect(formatThreadParticipants(thread)).toBe('Brittany … Neha, me')
  })

  it('elides the middle of a long thread, keeping its ends', () => {
    const thread = [
      participant('Brittany Court', 'brittany@frappe.io'),
      participant('Milind Jain', 'milind@frappe.io'),
      participant('Neha Sankhe', 'neha@frappe.io'),
      participant('Courtney Diaz', 'courtney@frappe.io'),
      participant('Vibhav Katre', 'vibhav@frappe.io', true),
    ]
    expect(formatThreadParticipants(thread)).toBe('Brittany … Courtney, me')
  })

  it('keeps what follows an initial, which names nobody on its own', () => {
    const thread = [
      participant('Jay1987', 'noreply@discuss.frappe.io'),
      participant('M Umair Sayed', 'noreply@discuss.frappe.io'),
    ]
    expect(formatThreadParticipants(thread)).toBe('Jay1987, M Umair')
    expect(
      formatThreadParticipants([
        participant('A. Sarfaraz Shaikh', 'sarfaraz@frappe.io'),
        participant('Vibhav Katre', 'vibhav@frappe.io', true),
      ]),
    ).toBe('A. Sarfaraz, me')
    // A lone initial is still all there is to go by.
    expect(
      formatThreadParticipants([
        participant('M', 'noreply@discuss.frappe.io'),
        participant('Jay1987', 'noreply@discuss.frappe.io'),
      ]),
    ).toBe('M, Jay1987')
  })

  it('falls back to the address of a sender who goes by no name', () => {
    expect(formatThreadParticipants([participant('', 'noreply@frappe.io')])).toBe(
      'noreply@frappe.io',
    )
    expect(
      formatThreadParticipants([
        participant('  ', 'noreply@frappe.io'),
        participant('Vibhav Katre', 'vibhav@frappe.io', true),
      ]),
    ).toBe('noreply@frappe.io, me')
  })

  it('has nothing to say about a thread with no senders', () => {
    expect(formatThreadParticipants([])).toBe('')
  })
})

describe('threadAvatarLabel', () => {
  // A mail Vibhav sent: to Sarfaraz, with Anand on Cc.
  const sent = fromPartial<Mail>({
    from_name: 'Vibhav Katre',
    from_email: 'vibhav@frappe.io',
    recipients: [
      { type: 'Cc', email: 'anand@frappe.io', display_name: 'Anand' },
      { type: 'To', email: 'sarfaraz@frappe.io', display_name: 'Sarfaraz Shaikh' },
    ],
  })
  const label = (row: Mail) =>
    threadAvatarLabel(
      threadParticipants({ participants: [{ name: row.from_name, email: row.from_email }] }, own),
      row,
      own,
    )

  it('is of who a mail nobody has answered went to, as its picture is, not of the one who sent it', () => {
    expect(label(sent)).toBe('S')
  })

  it('is of who sent a mail received, whoever else it went to', () => {
    const received = { ...sent, from_name: 'Anand', from_email: 'anand@frappe.io' }
    expect(threadAvatarLabel([], received, own)).toBe('A')
  })
})
