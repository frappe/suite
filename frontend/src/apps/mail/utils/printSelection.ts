export const PRINT_LIMIT = 500
export const PRINT_BATCH = 25

export type PrintChoice =
  | { kind: 'all' }
  | { kind: 'newest' }
  | { kind: 'oldest' }
  | { kind: 'dates'; from: string; to: string }

interface Dated {
  received_at: string
}

export const asksWhichToPrint = (count: number) => count > PRINT_LIMIT

export const printedRange = <M extends Dated>(
  messages: readonly M[],
  choice: PrintChoice,
): { start: number; end: number } | null => {
  const count = messages.length
  if (choice.kind === 'all') return count <= PRINT_LIMIT ? { start: 0, end: count } : null
  if (choice.kind === 'newest') return { start: Math.max(count - PRINT_LIMIT, 0), end: count }
  if (choice.kind === 'oldest') return { start: 0, end: Math.min(PRINT_LIMIT, count) }
  const start = messages.findIndex((message) => message.received_at.slice(0, 10) >= choice.from)
  const after = messages.findIndex((message) => message.received_at.slice(0, 10) > choice.to)
  const end = after === -1 ? count : after
  if (start === -1 || end <= start || end - start > PRINT_LIMIT) return null
  return { start, end }
}

export const printedLabel = (range: { start: number; end: number }, count: number): string =>
  range.start === 0 && range.end === count
    ? ''
    : __('Messages {0}–{1} of {2}', [
        (range.start + 1).toLocaleString('en'),
        range.end.toLocaleString('en'),
        count.toLocaleString('en'),
      ])
