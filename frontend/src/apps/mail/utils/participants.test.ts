import { fromPartial } from '@total-typescript/shoehorn'
import { beforeAll, describe, expect, it } from 'vitest'

import type { Mail, ThreadParticipant } from '@/apps/mail/types'

import {
  formatThreadParticipants,
  threadAvatarLabel,
  threadParticipants,
  threadSenderParts,
} from './participants'

beforeAll(() => {
  window.__ = (message: string) => message
})

const participant = (
  name: string,
  email: string,
  is_self = false,
  unread = false,
): ThreadParticipant => ({ name, email, is_self, unread })

const own = new Set(['vibhav@frappe.io'])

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
    expect(
      formatThreadParticipants([
        participant('Vibhav Katre', 'vibhav@frappe.io', true),
        participant('Sarfaraz Shaikh', 'sarfaraz@frappe.io'),
        participant('Vibhav', 'vibhav@example.com', true),
      ]),
    ).toBe('Me, Sarfaraz')
  })

  it('names who started the thread first and once, even when they wrote last', () => {
    const thread = [
      participant('Raj Patel', 'raj@frappe.io'),
      { ...participant('Ana Ruiz', 'ana@frappe.io'), first: true },
    ]
    expect(formatThreadParticipants(thread)).toBe('Ana, Raj')
    expect(threadAvatarLabel(thread, {}, own)).toBe('A')
  })

  it('puts "me" where the user last wrote, whichever address it was from', () => {
    const thread = [
      participant('Brittany Court', 'brittany@frappe.io'),
      participant('Vibhav Katre', 'vibhav@frappe.io', true),
      participant('Milind Jain', 'milind@frappe.io'),
      participant('Vibhav', 'vibhav@example.com', true),
      participant('Neha Sankhe', 'neha@frappe.io'),
    ]
    expect(formatThreadParticipants(thread)).toBe('Brittany … me, Neha')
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
    expect(
      formatThreadParticipants([
        participant('M', 'noreply@discuss.frappe.io'),
        participant('Jay1987', 'noreply@discuss.frappe.io'),
      ]),
    ).toBe('M, Jay1987')
  })

  it('drops the comma of a name written surname first', () => {
    const thread = [
      participant('Patel, Raj', 'raj@frappe.io'),
      participant('Iyer, Meera', 'meera@frappe.io'),
    ]
    expect(formatThreadParticipants(thread)).toBe('Patel, Iyer')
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

describe('threadSenderParts', () => {
  const bold = (parts: { text: string; unread: boolean }[]) =>
    parts.flatMap((part) => (part.unread ? [part.text] : []))

  it('bolds only the senders with unread mail in an unread row', () => {
    const thread = [
      participant('Brittany Court', 'brittany@frappe.io', false, true),
      participant('Milind Jain', 'milind@frappe.io'),
      participant('Vibhav Katre', 'vibhav@frappe.io', true),
    ]
    expect(bold(threadSenderParts(thread, true))).toEqual(['Brittany'])
    expect(bold(threadSenderParts(thread, false))).toEqual([])
  })

  it('bolds everyone but the user in a row just marked unread, which marks all their mail', () => {
    const thread = [
      participant('Brittany Court', 'brittany@frappe.io'),
      participant('Milind Jain', 'milind@frappe.io'),
      participant('Vibhav Katre', 'vibhav@frappe.io', true),
    ]
    expect(bold(threadSenderParts(thread, true))).toEqual(['Brittany', 'Milind'])
  })

  it('names the sender with unread mail even when others have written since', () => {
    const thread = [
      { ...participant('Brittany Court', 'brittany@frappe.io'), first: true },
      participant('Neha Sankhe', 'neha@frappe.io', false, true),
      participant('Milind Jain', 'milind@frappe.io'),
      participant('Vibhav Katre', 'vibhav@frappe.io', true),
    ]
    const parts = threadSenderParts(thread, true)
    expect(parts.map((part) => part.text).join('')).toBe('Brittany … Neha, me')
    expect(bold(parts)).toEqual(['Neha'])
  })

  it('bolds the user when the only unread mail is their own', () => {
    const own = participant('Vibhav Katre', 'vibhav@frappe.io', true, true)
    expect(bold(threadSenderParts([own], true))).toEqual(['Me'])
    expect(
      bold(threadSenderParts([participant('Milind Jain', 'milind@frappe.io'), own], true)),
    ).toEqual(['me'])
  })
})

describe('threadAvatarLabel', () => {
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

  it('is of the latest person other than the user to write', () => {
    const thread = [
      participant('Anand', 'anand@frappe.io'),
      participant('Sarfaraz Shaikh', 'sarfaraz@frappe.io'),
      participant('Vibhav Katre', 'vibhav@frappe.io', true),
    ]
    expect(threadAvatarLabel(thread, sent, own)).toBe('S')
  })

  it('is of who sent a mail received, whoever else it went to', () => {
    const received = { ...sent, from_name: 'Anand', from_email: 'anand@frappe.io' }
    expect(threadAvatarLabel([], received, own)).toBe('A')
  })
})
