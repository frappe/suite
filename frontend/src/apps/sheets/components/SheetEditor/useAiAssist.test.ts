import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useAiAssist } from './useAiAssist.js'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const asked = vi.hoisted(() => fromPartial<Array<Record<string, unknown>>>([]))

vi.mock('@/api', () => ({
  api: { sheets: { assistant: { ask: { path: 'ask' } } } },
  client: {
    query: async (_ref: unknown, args: Record<string, unknown>) => {
      asked.push(args)
      return { actions: [] }
    },
  },
}))

type Rect = { r0: number; c0: number; r1: number; c1: number }

function assist(readRect: (sn: string, rect: Rect) => Promise<unknown>, dayFirst = false) {
  return useAiAssist({
    getGrid: () => ({
      getSelection: () => ({ r0: 1, c0: 1, r1: 2, c1: 1 }),
      getActiveCell: () => 'B2',
    }),
    getDocName: () => 'sheet-1',
    currentSheet: { value: 'Data' },
    history: { pushOp: vi.fn() },
    isDirty: { value: false },
    syncFlags: vi.fn(),
    undo: vi.fn(),
    refreshActiveFormat: vi.fn(),
    readRect,
    readIds: async () => ({}),
    writeInputs: vi.fn(),
    cellSilentlyProtected: () => false,
    flashProtected: vi.fn(),
    dateOrder: () => (dayFirst ? 'dmy' : 'mdy'),
  })
}

beforeEach(() => setActivePinia(createPinia()))

describe('AI Assist context', () => {
  it("sends the sheet as the editor shows it: typed values, formulas' results", async () => {
    asked.length = 0
    const reads: Array<[string, Rect]> = []
    const ai = assist(async (sn, rect) => {
      reads.push([sn, rect])
      return {
        inputs: [
          ['', 'Amount'],
          ['', '5'],
          ['', '=B2*2'],
        ],
        displays: [
          ['', 'Amount'],
          ['', '$5.00'],
          ['', '10'],
        ],
      }
    })

    await ai.onAskSubmit('sum')

    expect(reads).toEqual([['Data', { r0: 0, c0: 0, r1: 25, c1: 40 }]])
    expect(asked).toHaveLength(1)
    expect(JSON.parse(fromPartial<string>(asked[0]!.cells))).toEqual({
      B1: 'Amount',
      B2: '5',
      B3: '10',
    })
    expect(asked[0]).toMatchObject({ name: 'sheet-1', prompt: 'sum' })
  })
})

describe('AI Assist date order', () => {
  const sheet = async () => ({ inputs: [['25/12/2026']], displays: [['25/12/2026']] })

  it('tells the assistant a day-first sheet is day first', async () => {
    asked.length = 0
    await assist(sheet, true).onAskSubmit('next day')
    expect(asked[0]).toMatchObject({ date_order: 'dmy' })
  })

  it('tells the assistant a month-first sheet is month first', async () => {
    asked.length = 0
    await assist(sheet).onAskSubmit('next day')
    expect(asked[0]).toMatchObject({ date_order: 'mdy' })
  })
})
