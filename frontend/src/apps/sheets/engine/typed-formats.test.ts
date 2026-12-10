import { describe, expect, it } from 'vitest'

import { clearTypedFormats, insertedLineFormat, type Rect } from './typed-formats'

interface Sent {
  type: string
  payload: unknown
}
const command = (type: string, payload: unknown): Sent => ({ type, payload })

describe('clearTypedFormats', () => {
  function setup() {
    const sent: Sent[] = []
    let reset = false
    const reads: Rect[] = []
    const deps = {
      dispatch: (cmd: unknown) => {
        // SAFETY: every command here comes from `command` above, and clearTypedFormats dispatches only batches of them.
        const batch = cmd as { payload: { commands: Sent[] } }
        for (const sub of batch.payload.commands) {
          sent.push(sub)
          if (sub.type === 'setRangeStyle') reset = true
        }
      },
      command,
      readInputs: async (_sheet: string, rect: Rect) => {
        reads.push(rect)
        return reset
          ? [
              ['0.15', '=A1*2'],
              ['45306', ''],
            ]
          : [
              ['0.15', '=A1*2'],
              ['2024-01-15', ''],
            ]
      },
    }
    return { sent, reads, deps }
  }

  it('resets each cell, then stores its plain value as the input', async () => {
    const t = setup()
    await clearTypedFormats(['A1', 'B1', 'A2'], 'Sheet1', t.deps)
    expect(t.reads).toEqual([{ r0: 0, c0: 0, r1: 1, c1: 1 }])
    expect(t.sent.filter((c) => c.type === 'setRangeStyle')).toHaveLength(3)
    expect(t.sent.filter((c) => c.type === 'setInput').map((c) => c.payload)).toEqual([
      { sheet: 'Sheet1', row: 1, col: 1, input: '0.15' },
      { sheet: 'Sheet1', row: 2, col: 1, input: '45306' },
    ])
  })

  it('sends nothing for no cells', async () => {
    const t = setup()
    await clearTypedFormats([], 'Sheet1', t.deps)
    expect(t.sent).toEqual([])
    expect(t.reads).toEqual([])
  })
})

describe('insertedLineFormat', () => {
  it.each(['dd-mm-yy', 'mm/dd/yyyy hh:mm', 'm-d-yyyy'])(
    'leaves the typed date format %s to the engine, so it follows the date order',
    (code) => expect(insertedLineFormat(code)).toBe(''),
  )

  it.each([
    ['m/d/yyyy', 'date:short'],
    ['d/m/yyyy', 'date:short'],
    ['mm/dd/yyyy', 'date:padded'],
    ['dd/mm/yyyy', 'date:padded'],
  ])('copies the short date %s in the sheet order', (code, numberFormat) =>
    expect(insertedLineFormat(code)).toBe(numberFormat),
  )

  it.each([
    ['yyyy-mm-dd', 'date:ymd'],
    ['d mmm yyyy', 'date:long'],
    ['#,##0.00', 'number:2'],
    ['0%', 'percentage:0'],
  ])('copies %s', (code, numberFormat) => expect(insertedLineFormat(code)).toBe(numberFormat))
})
