import { gzipSync } from 'node:zlib'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { agentRequest, type AgentRequest } from './agentRequest'
import { openCopy, type SavedCopy } from './copy'
import { writeFast } from './fastFile'
import { packedFiles } from './nextCopy'
import type { Step } from './steps'
import { emptyCopy, MAIN, set, TestWorkbook } from './test-workbook'
import { APPLY_VERSION } from './version'

const opened = vi.hoisted(() => vi.fn())

vi.mock('./asked', async (importOriginal) => {
  const asked = await importOriginal<typeof import('./asked')>()
  return {
    ...asked,
    askedSheet: (...args: Parameters<typeof asked.askedSheet>) => {
      const sheet = asked.askedSheet(...args)
      const open = () => {
        opened()
        return sheet.open()
      }
      return { ...sheet, open }
    },
  }
})

function partsWith(count: number, lastRow = Math.ceil(count / 20) - 1): Uint8Array[] {
  const workbook = new TestWorkbook()
  workbook.apply({
    ops: [{ op: 'insert', sheet: MAIN, axis: 'row', ids: [9, 1, lastRow + 1], before: null }],
  })
  const tab = workbook.lists.tab(MAIN)!
  const cells: [string, string, string, null, null][] = []
  for (let at = 0; at < count; at++) {
    const row = at === count - 1 ? lastRow : Math.floor(at / 20)
    cells.push([tab.rows.at(row)!, tab.cols.at(at % 20)!, String(at), null, null])
  }
  workbook.apply({ ops: [{ op: 'set', sheet: MAIN, cells }] })
  return packedFiles(workbook.save(1)).map((file) => Buffer.from(file, 'base64'))
}

const partsOf = (copy: SavedCopy, ...ops: Step[]) => [
  ...packedFiles(copy).map((file) => Buffer.from(file, 'base64')),
  ...ops.map((op, i) => gzipSync(JSON.stringify({ v: 1, frame: i + 1, ops: [op] }))),
]

const revsOf = (...ops: Step[]) => ops.map((_, i) => i + 2)

function fastOf(copy: SavedCopy, head = copy.head): Uint8Array {
  const { grid } = openCopy(copy)
  try {
    grid.evaluate()
    return gzipSync(writeFast(grid, head, APPLY_VERSION), { level: 1 })
  } finally {
    grid.engine.free()
  }
}

const plainText = (row: number, col: number, cols: number) => String(row * cols + col)

function bigCopy(rows: number, cols: number, textAt = plainText): SavedCopy {
  const chunks: SavedCopy['chunks'] = {}
  const named: [string, number][] = []
  for (let from = 0; from < rows; from += 1000) {
    const name = `c${MAIN}-${named.length}`
    const copyRows: SavedCopy['chunks'][string]['rows'] = []
    for (let row = from; row < Math.min(rows, from + 1000); row++)
      copyRows.push([
        `0.${row + 1}`,
        Array.from({ length: cols }, (_, col) => textAt(row, col, cols)),
      ])
    chunks[name] = { v: 1, rows: copyRows }
    named.push([name, copyRows.length])
  }
  const tab = {
    id: MAIN,
    name: 'Main',
    alive: 1,
    rows: [[0, 1, rows, 1]],
    cols: [[0, 1, cols, 1]],
    chunks: named,
  }
  return { head: { ...emptyCopy.head, cells: rows * cols, tabs: [tab] }, chunks }
}

async function written(workbook: TestWorkbook, write: unknown, isNew = false) {
  const parts = packedFiles(workbook.save(1)).map((file) => Buffer.from(file, 'base64'))
  const answer = await agentRequest({ revs: [], kind: 'write', write, browser: 7, isNew }, parts)
  if (!('ops' in answer)) throw new Error(JSON.stringify(answer))
  return workbook.do(...answer.ops)
}

describe('agentRequest write links', () => {
  it('links a typed web address as the editor does, and leaves other text alone', async () => {
    const workbook = await written(new TestWorkbook(), {
      kind: 'cells',
      sheet: 'Main',
      start: 'A1',
      rows: [
        ['https://example.com/a?b=1', 'www.frappe.io', 'see https://example.com', '42', '=A1'],
      ],
    })

    expect(workbook.textAt('A1')).toBe('https://example.com/a?b=1')
    expect(workbook.styleAt('A1').hyperlink).toBe('https://example.com/a?b=1')
    expect(workbook.styleAt('B1').hyperlink).toBe('https://www.frappe.io')
    for (const cell of ['C1', 'D1', 'E1']) expect(workbook.styleAt(cell).hyperlink).toBeUndefined()
  })

  it('links a web address in a new sheet and in rows added past the last line', async () => {
    const workbook = await written(new TestWorkbook(), {
      kind: 'sheets',
      sheets: [{ name: 'Links', rows: [['https://example.com']] }],
    })
    const tab = workbook.lists.named('Links')!
    const linkAt = (row: number) =>
      workbook.style(tab.id, tab.rows.at(row)!, tab.cols.at(0)!).hyperlink

    expect(linkAt(0)).toBe('https://example.com')

    await written(workbook, {
      kind: 'cells',
      sheet: 'Links',
      start: 'A1001',
      rows: [['https://frappe.io']],
    })
    expect(linkAt(1000)).toBe('https://frappe.io')
  })

  it('drops the link when other text replaces a linked address, as the editor does', async () => {
    const workbook = await written(new TestWorkbook(), {
      kind: 'cells',
      sheet: 'Main',
      start: 'A1',
      rows: [['https://example.com', 'https://example.com']],
    })
    await written(workbook, {
      kind: 'cells',
      sheet: 'Main',
      start: 'A1',
      rows: [['plain text', 'https://frappe.io']],
    })

    expect(workbook.styleAt('A1').hyperlink).toBeUndefined()
    expect(workbook.styleAt('B1').hyperlink).toBe('https://frappe.io')
  })

  it('links many cells of one address in one format step', async () => {
    const parts = packedFiles(new TestWorkbook().save(1)).map((file) => Buffer.from(file, 'base64'))
    const write = {
      kind: 'cells',
      sheet: 'Main',
      start: 'A1',
      rows: [['https://a.io', 'https://a.io']],
    }
    const answer = await agentRequest(
      { revs: [], kind: 'write', write, browser: 7, isNew: false },
      parts,
    )

    expect('ops' in answer && answer.ops.filter(({ op }) => op === 'format')).toEqual([
      {
        op: 'format',
        sheet: MAIN,
        ranges: [
          [[[0, 1, 1]], [[0, 1, 1]]],
          [[[0, 1, 1]], [[0, 2, 1]]],
        ],
        set: { hyperlink: 'https://a.io' },
      },
    ])
  })
})

describe('agentRequest values', () => {
  it('refuses a sheet over 50,000 values by its size, though its rows are too many to lay out', async () => {
    const parts = partsWith(50_001, 1_000_000)

    expect(await agentRequest({ revs: [], kind: 'values' }, parts)).toEqual({
      refused: { reason: 'too_many_values' },
    })
  }, 60_000)

  it('still answers the values of a sheet of 50,000 values', async () => {
    const answer = await agentRequest({ revs: [], kind: 'values' }, partsWith(50_000))

    expect('sheets' in answer && answer.sheets[0]!.rows[2499]![19]).toBe('49999')
  }, 60_000)
})

describe('agentRequest fast file', () => {
  const typedCopy = (a1: string, more: Record<string, string> = {}) =>
    new TestWorkbook().do(set({ A1: a1, B1: '=A1*2', ...more })).save(1)

  it('opens the sheet from the fast file the call sends with its copy', async () => {
    const copy = typedCopy('1')
    const fast = fastOf(typedCopy('5'), copy.head)
    const parts = [...partsOf(copy), fast]

    const read = await agentRequest({ revs: [], kind: 'read', fast: true }, parts)
    const values = await agentRequest({ revs: [], kind: 'values', fast: true }, parts)

    expect(read).toEqual({
      sheets: [
        { name: 'Main', rows: [['5', '=A1*2']] },
        { name: 'Data', rows: [] },
      ],
    })
    expect('sheets' in values && values.sheets[0]!.rows).toEqual([['5', '10']])
  })

  it('makes the same write steps from the fast file as from the saved copy', async () => {
    const copy = typedCopy('1')
    const write = { kind: 'cells', sheet: 'Main', start: 'A1', rows: [['https://a.io', null, 'x']] }
    const request: AgentRequest = { revs: [], kind: 'write', write, browser: 7, isNew: false }
    const fromCopy = await agentRequest(request, partsOf(copy))
    const fromFast = await agentRequest({ ...request, fast: true }, [
      ...partsOf(copy),
      fastOf(copy),
    ])

    expect('ops' in fromFast && fromFast.ops.length).toBe(2)
    expect(fromFast).toEqual(fromCopy)
  })

  it('opens the saved copy when the fast file is of another copy or broken', async () => {
    const copy = typedCopy('1')
    for (const fast of [fastOf(typedCopy('5', { C3: 'x' })), new Uint8Array([1, 2, 3])]) {
      const read = await agentRequest({ revs: [], kind: 'read', fast: true }, [
        ...partsOf(copy),
        fast,
      ])

      expect('sheets' in read && read.sheets[0]!.rows).toEqual([['1', '=A1*2']])
    }
  })
})

describe('agentRequest read size', () => {
  function farCopy(col: number): SavedCopy {
    const row: SavedCopy['chunks'][string]['rows'][number] = ['0.990000', [col, 'x', 4, ''], [0, 1]]
    const named: [string, number][] = [['cfar-0', 1]]
    const tab = {
      id: MAIN,
      name: 'Main',
      alive: 1,
      rows: [[0, 1, 990_000, 1]],
      cols: [[0, 1, 16_000, 1]],
      chunks: named,
    }
    const head = { ...emptyCopy.head, cells: 1, styles: [null, { bold: true }], tabs: [tab] }
    return { head, chunks: { 'cfar-0': { v: 1, rows: [row] } } }
  }

  it('reads the whole sheet when a change after the copy empties or deletes what made it too large', async () => {
    const emptied: Step = {
      op: 'set',
      sheet: MAIN,
      cells: [['0.990000', '0.10001', '', null, null]],
    }
    const deleted: Step = { op: 'delete', sheet: MAIN, axis: 'row', ids: [[0, 990_000, 1]] }

    for (const change of [emptied, deleted]) {
      const parts = partsOf(farCopy(10_000), change)
      const answer = await agentRequest({ revs: revsOf(change), kind: 'read' }, parts)

      expect(answer).toEqual({ sheets: [{ name: 'Main', rows: [] }] })
    }
  }, 60_000)

  it('reads the whole sheet when deleted lines above or left of the far cell bring it inside the limit', async () => {
    const cases: [Step, number, number][] = [
      [{ op: 'delete', sheet: MAIN, axis: 'row', ids: [[0, 1, 1]] }, 989_998, 10_001],
      [{ op: 'delete', sheet: MAIN, axis: 'col', ids: [[0, 1, 1]] }, 989_999, 10_000],
    ]
    for (const [change, row, width] of cases) {
      const parts = partsOf(farCopy(10_000), change)
      const answer = await agentRequest({ revs: revsOf(change), kind: 'read' }, parts)

      expect('sheets' in answer && answer.sheets[0]!.rows[row]).toHaveLength(width)
    }
  }, 60_000)

  it('counts the rows and columns it lays out up to each last typed cell, as before', async () => {
    const inside = await agentRequest({ revs: [], kind: 'read' }, partsOf(farCopy(9_999)))
    const past = await agentRequest({ revs: [], kind: 'read' }, partsOf(farCopy(10_000)))

    expect('sheets' in inside && inside.sheets[0]!.rows[989_999]).toHaveLength(10_000)
    expect(past).toEqual({ refused: { reason: 'too_large' } })
  }, 60_000)
})

describe('agentRequest on a sheet of 50,000 rows by 20 columns', () => {
  let parts: Uint8Array[] = []
  let fast: Uint8Array = new Uint8Array()

  beforeAll(() => {
    const copy = bigCopy(50_000, 20)
    parts = partsOf(copy)
    fast = fastOf(copy)
  }, 120_000)

  it('refuses the typed read by its size in a few seconds', async () => {
    const started = performance.now()
    const answer = await agentRequest({ revs: [], kind: 'read' }, parts)

    expect(answer).toEqual({ refused: { reason: 'too_large' } })
    expect(performance.now() - started).toBeLessThan(20_000)
  }, 60_000)

  it('opens from its fast file and refuses a values read well inside the formula time limit', async () => {
    const started = performance.now()
    const answer = await agentRequest({ revs: [], kind: 'values', fast: true }, [...parts, fast])

    expect(answer).toEqual({ refused: { reason: 'too_many_values' } })
    expect(performance.now() - started).toBeLessThan(8000)
  }, 60_000)
})

describe('agentRequest just over the values limit in its saved copy', () => {
  it('answers when changes after the copy bring it under the limit', async () => {
    const changes: Step[] = [
      { op: 'set', sheet: MAIN, cells: [['0.1', '0.1', '', null, null]] },
      { op: 'delete', sheet: MAIN, axis: 'row', ids: [[0, 2, 2]] },
      { op: 'sort', sheet: MAIN, rows: [[0, 5, 3]], cols: null, order: [2, 0, 1] },
    ]
    const parts = partsOf(bigCopy(2502, 20), ...changes)
    const answer = await agentRequest({ revs: revsOf(...changes), kind: 'values' }, parts)

    expect('sheets' in answer && answer.sheets[0]!.rows).toHaveLength(2500)
  }, 120_000)
})

describe('agentRequest on a saved copy that is slow to open', () => {
  let parts: Uint8Array[] = []
  const changes: Step[] = [
    { op: 'set', sheet: MAIN, cells: [['0.5', '0.21', 'mk1', null, null]] },
    {
      op: 'paste',
      sheet: MAIN,
      rows: [[0, 100, 200]],
      cols: [[0, 1, 20]],
      texts: Array.from({ length: 200 }, () => Array<string>(20).fill('p')),
    },
    { op: 'delete', sheet: MAIN, axis: 'row', ids: [[0, 10, 5]] },
    { op: 'insert', sheet: MAIN, axis: 'col', ids: [5, 1, 1], before: '0.3' },
    { op: 'sort', sheet: MAIN, rows: [[0, 1, 3]], cols: null, order: [2, 0, 1] },
    { op: 'move', sheet: MAIN, axis: 'row', ids: [[0, 20, 2]], before: '0.3' },
  ]

  beforeAll(() => {
    const mixed = (row: number, col: number, cols: number) =>
      col % 2 ? `t${row}-${col}` : String(row * cols + col)
    parts = partsOf(bigCopy(50_000, 20, mixed), ...changes)
  }, 120_000)

  it('refuses a values read and a typed read by their size before it opens the sheet', async () => {
    opened.mockClear()
    const values = await agentRequest({ revs: revsOf(...changes), kind: 'values' }, parts)
    const read = await agentRequest({ revs: revsOf(...changes), kind: 'read' }, parts)

    expect(values).toEqual({ refused: { reason: 'too_many_values' } })
    expect(read).toEqual({ refused: { reason: 'too_large' } })
    expect(opened).not.toHaveBeenCalled()
  }, 120_000)
})
