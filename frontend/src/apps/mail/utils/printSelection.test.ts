import { describe, expect, it, vi } from 'vitest'

import { asksWhichToPrint, PRINT_LIMIT, printedLabel, printedRange } from './printSelection'

vi.stubGlobal('__', (message: string, args: string[] = []) =>
  message.replace(/\{(\d+)\}/g, (_, i) => args[Number(i)]),
)

// A message a day from 2026-01-01, oldest first.
const conversation = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    received_at: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(),
  }))

describe('choosing what Print all prints', () => {
  it('prints a conversation of up to five hundred messages whole, without asking', () => {
    expect(asksWhichToPrint(PRINT_LIMIT)).toBe(false)
    expect(printedRange(conversation(500), { kind: 'all' })).toEqual({ start: 0, end: 500 })
    expect(printedLabel({ start: 0, end: 500 }, 500)).toBe('')
  })

  it('asks of a longer one, and prints its newest five hundred by default with that header', () => {
    const messages = conversation(3000)
    expect(asksWhichToPrint(messages.length)).toBe(true)
    expect(printedRange(messages, { kind: 'all' })).toBeNull()

    const range = printedRange(messages, { kind: 'newest' })!
    expect(range).toEqual({ start: 2500, end: 3000 })
    expect(printedLabel(range, 3000)).toBe('Messages 2,501–3,000 of 3,000')
  })

  it('prints the oldest five hundred', () => {
    expect(printedRange(conversation(3000), { kind: 'oldest' })).toEqual({ start: 0, end: 500 })
  })

  it('prints a range of dates of up to five hundred messages, and refuses a longer or empty one', () => {
    const messages = conversation(3000)
    expect(printedRange(messages, { kind: 'dates', from: '2026-01-11', to: '2026-01-20' })).toEqual(
      {
        start: 10,
        end: 20,
      },
    )
    expect(
      printedRange(messages, { kind: 'dates', from: '2026-01-01', to: '2028-01-01' }),
    ).toBeNull()
    expect(
      printedRange(messages, { kind: 'dates', from: '2040-01-01', to: '2040-02-01' }),
    ).toBeNull()
  })
})
