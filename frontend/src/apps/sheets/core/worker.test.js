import fs from 'node:fs'
import { createRequire } from 'node:module'
import { initSync } from '@ironcalc/wasm'
import { beforeEach, describe, expect, it } from 'vitest'

import { CommandTypes } from './commands.js'
import { MAX_FIND_RESULTS, MAX_VIEWPORT_CELLS } from './limits.js'
import { createWorkerHost } from './worker.js'

const require = createRequire(import.meta.url)
initSync({ module: fs.readFileSync(require.resolve('@ironcalc/wasm/wasm_bg.wasm')) })

let seq = 0
const cmd = (type, payload) => ({ id: `c${seq++}`, actor: 'test', ts: seq, type, payload })
const setInput = (sheet, row, col, input) => cmd(CommandTypes.setInput, { sheet, row, col, input })

let host
let reqId
const send = (type, payload = {}) => host.handle({ reqId: ++reqId, type, payload })
const ok = (type, payload) => {
  const res = send(type, payload)
  expect(res.error).toBeUndefined()
  expect(res.reqId).toBe(reqId)
  return res.result
}

beforeEach(() => {
  host = createWorkerHost()
  reqId = 0
})

describe('worker host — init', () => {
  it('creates an empty workbook', () => {
    expect(ok('init', { snapshotBytes: null })).toEqual({ version: 0, sheets: ['Sheet1'] })
  })

  it('restores from snapshot bytes', () => {
    ok('init', { snapshotBytes: null })
    ok('apply', { commands: [setInput('Sheet1', 1, 1, '42')] })
    const { bytes } = ok('toBytes')
    expect(bytes).toBeInstanceOf(Uint8Array)

    host = createWorkerHost()
    ok('init', { snapshotBytes: bytes })
    expect(ok('readViewport', { sheet: 'Sheet1', r1: 1, c1: 1, r2: 1, c2: 1 }).values).toEqual([
      ['42'],
    ])
  })

  it('rejects requests before init', () => {
    const res = send('readViewport', { sheet: 'Sheet1', r1: 1, c1: 1, r2: 1, c2: 1 })
    expect(res.error.message).toMatch(/not initialised/)
  })
})

describe('worker host — apply', () => {
  beforeEach(() => ok('init', { snapshotBytes: null }))

  it('applies commands and bumps the version once per command', () => {
    const a = setInput('Sheet1', 1, 1, '10')
    const b = setInput('Sheet1', 2, 1, '=A1*2')
    const result = ok('apply', { commands: [a, b] })
    expect(result).toEqual({
      version: 2,
      results: [
        { id: a.id, ok: true },
        { id: b.id, ok: true },
      ],
      sheets: ['Sheet1'],
    })
  })

  it('reports a bad command without stopping the rest', () => {
    const bad = setInput('Nope', 1, 1, 'x')
    const good = setInput('Sheet1', 1, 1, 'y')
    const { version, results } = ok('apply', { commands: [bad, good] })
    expect(results[0]).toMatchObject({ id: bad.id, ok: false })
    expect(results[0].error).toMatch(/unknown sheet/)
    expect(results[1]).toEqual({ id: good.id, ok: true })
    expect(version).toBe(1)
  })

  it('reports an invalid command with id null when it has no id', () => {
    const { results } = ok('apply', { commands: [{ type: 'setInput' }] })
    expect(results[0]).toMatchObject({ id: null, ok: false })
  })

  it('rejects a payload without a commands array', () => {
    expect(send('apply', {}).error.message).toMatch(/commands/)
  })
})

describe('worker host — reads', () => {
  beforeEach(() => {
    ok('init', { snapshotBytes: null })
    ok('apply', {
      commands: [
        setInput('Sheet1', 1, 1, '10'),
        setInput('Sheet1', 1, 2, '20'),
        setInput('Sheet1', 2, 1, '30'),
        setInput('Sheet1', 2, 2, '=AVERAGE(A1:B1)'),
        cmd(CommandTypes.setRangeStyle, {
          sheet: 'Sheet1',
          range: { r1: 1, c1: 1, r2: 1, c2: 1 },
          style: { 'font.b': true },
        }),
      ],
    })
  })

  it('readViewport returns evaluated values row by row', () => {
    const result = ok('readViewport', { sheet: 'Sheet1', r1: 1, c1: 1, r2: 2, c2: 3 })
    expect(result).toEqual({
      values: [
        ['10', '20', ''],
        ['30', '15', ''],
      ],
    })
  })

  it('readViewport includes inputs only when asked', () => {
    const { inputs } = ok('readViewport', {
      sheet: 'Sheet1',
      r1: 1,
      c1: 1,
      r2: 2,
      c2: 3,
      includeInputs: true,
    })
    expect(inputs).toHaveLength(2)
    expect(inputs[0]).toHaveLength(3)
    expect(inputs[0][2]).toBe('')
    expect(
      ok('readViewport', { sheet: 'Sheet1', r1: 1, c1: 1, r2: 1, c2: 1 }).inputs,
    ).toBeUndefined()
  })

  it('readViewport includes styles only when asked', () => {
    const { styles } = ok('readViewport', {
      sheet: 'Sheet1',
      r1: 1,
      c1: 1,
      r2: 1,
      c2: 2,
      includeStyles: true,
    })
    expect(styles[0][0].style.font.b).toBe(true)
    expect(styles[0][1].style.font.b).toBeFalsy()
    expect(
      ok('readViewport', { sheet: 'Sheet1', r1: 1, c1: 1, r2: 1, c2: 1 }).styles,
    ).toBeUndefined()
  })

  it('readViewport answers number formats alone, without styles, only when asked', () => {
    ok('apply', {
      commands: [
        cmd(CommandTypes.setRangeStyle, {
          sheet: 'Sheet1',
          range: { r1: 1, c1: 2, r2: 1, c2: 2 },
          style: { num_fmt: '0.00%' },
        }),
      ],
    })
    const read = (more) =>
      ok('readViewport', { sheet: 'Sheet1', r1: 1, c1: 1, r2: 1, c2: 2, ...more })

    expect(read({ includeNumFmts: true })).toEqual({
      values: [['10', '2000.00%']],
      numFmts: [['general', '0.00%']],
    })
    expect(read({}).numFmts).toBeUndefined()
  })

  it('readViewport rejects bad and oversized ranges', () => {
    expect(
      send('readViewport', { sheet: 'Sheet1', r1: 0, c1: 1, r2: 1, c2: 1 }).error.message,
    ).toMatch(/r1/)
    expect(
      send('readViewport', { sheet: 'Sheet1', r1: 5, c1: 1, r2: 1, c2: 1 }).error.message,
    ).toMatch(/empty range/)
    const rows = Math.ceil(MAX_VIEWPORT_CELLS / 10) + 1
    expect(
      send('readViewport', { sheet: 'Sheet1', r1: 1, c1: 1, r2: rows, c2: 10 }).error.message,
    ).toMatch(/exceeds/)
  })

  it('readViewport reports an unknown sheet', () => {
    expect(
      send('readViewport', { sheet: 'Nope', r1: 1, c1: 1, r2: 1, c2: 1 }).error.message,
    ).toMatch(/unknown sheet/)
  })

  it('readCells returns only the requested parts', () => {
    const { cells } = ok('readCells', {
      sheet: 'Sheet1',
      cells: [
        { row: 2, col: 2 },
        { row: 1, col: 1 },
      ],
      what: ['display', 'input'],
    })
    expect(cells).toEqual([
      { row: 2, col: 2, display: '15', input: '=AVERAGE(A1:B1)' },
      { row: 1, col: 1, display: '10', input: '10' },
    ])
  })

  it('readCells gives only the number format code when asked for numFmt', () => {
    const { cells } = ok('readCells', {
      sheet: 'Sheet1',
      cells: [{ row: 1, col: 1 }],
      what: ['numFmt'],
    })
    expect(cells).toEqual([{ row: 1, col: 1, numFmt: 'general' }])
  })
})

describe('worker host — protocol errors', () => {
  it('echoes reqId on errors', () => {
    const res = host.handle({ reqId: 7, type: 'bogus', payload: {} })
    expect(res).toEqual({ reqId: 7, error: { message: 'unknown request type "bogus"' } })
  })

  it('answers a request without reqId with reqId -1', () => {
    expect(host.handle({ type: 'init', payload: {} }).reqId).toBe(-1)
    expect(host.handle(null).reqId).toBe(-1)
  })
})

describe('worker host — findCells', () => {
  it('returns cells whose input contains the query, row by row', () => {
    ok('init', { snapshotBytes: null })
    ok('apply', {
      commands: [
        setInput('Sheet1', 3, 1, 'apple pie'),
        setInput('Sheet1', 1, 2, 'Apple'),
        setInput('Sheet1', 2, 1, 'banana'),
        setInput('Sheet1', 900000, 5, 'crab apple'),
        setInput('Sheet1', 4, 1, '=UPPER("apple")'),
      ],
    })
    expect(ok('findCells', { sheet: 'Sheet1', query: 'APPLE' }).cells).toEqual([
      { row: 1, col: 2, input: 'Apple' },
      { row: 3, col: 1, input: 'apple pie' },
      { row: 4, col: 1, input: '=UPPER("apple")' },
      { row: 900000, col: 5, input: 'crab apple' },
    ])
  })

  it('stops at the display limit for Find, and finds every match when asked for all', () => {
    ok('init', { snapshotBytes: null })
    const total = MAX_FIND_RESULTS + 1
    const commands = Array.from({ length: total }, (_, i) => setInput('Sheet1', i + 1, 1, 'North'))
    ok('apply', { commands: [cmd(CommandTypes.batch, { commands })] })
    expect(ok('findCells', { sheet: 'Sheet1', query: 'north' }).cells).toHaveLength(
      MAX_FIND_RESULTS,
    )
    const all = ok('findCells', { sheet: 'Sheet1', query: 'north', all: true }).cells
    expect(all).toHaveLength(total)
    expect(all.at(-1)).toEqual({ row: total, col: 1, input: 'North' })
  })

  it('finds nothing for an empty query', () => {
    ok('init', { snapshotBytes: null })
    ok('apply', { commands: [setInput('Sheet1', 1, 1, 'x')] })
    expect(ok('findCells', { sheet: 'Sheet1', query: '' }).cells).toEqual([])
  })
})

describe('worker host — rangeStats', () => {
  it('counts non-empty cells and sums the numbers, formula results included', () => {
    ok('init', { snapshotBytes: null })
    ok('apply', {
      commands: [
        setInput('Sheet1', 1, 1, '5'),
        setInput('Sheet1', 2, 1, 'hi'),
        setInput('Sheet1', 3, 1, '=2*3'),
        setInput('Sheet1', 4, 1, '50%'),
        setInput('Sheet1', 5, 2, '100'),
      ],
    })
    expect(ok('rangeStats', { sheet: 'Sheet1', r1: 1, c1: 1, r2: 1048576, c2: 1 })).toEqual({
      count: 4,
      numCount: 3,
      sum: 11.5,
    })
  })
})

describe('worker host — rangeStats over dates', () => {
  it('counts dates without adding them to Sum and Avg', () => {
    ok('init', { snapshotBytes: null })
    ok('apply', {
      commands: [
        setInput('Sheet1', 1, 1, '2026-01-15'),
        setInput('Sheet1', 2, 1, '1/5/2026'),
        setInput('Sheet1', 3, 1, '=DATE(2026,4,1)'),
        setInput('Sheet1', 4, 1, '7'),
      ],
    })
    expect(ok('rangeStats', { sheet: 'Sheet1', r1: 1, c1: 1, r2: 4, c2: 1 })).toEqual({
      count: 4,
      numCount: 1,
      sum: 7,
    })
  })
})

describe('worker host — usedCells', () => {
  it('lists non-empty cells row by row, skipping cleared ones', () => {
    ok('init', { snapshotBytes: null })
    ok('apply', {
      commands: [
        setInput('Sheet1', 3, 2, 'x'),
        setInput('Sheet1', 1, 4, '=1+1'),
        setInput('Sheet1', 1, 1, 'a'),
        setInput('Sheet1', 2, 2, 'gone'),
        cmd(CommandTypes.clearContents, { sheet: 'Sheet1', range: { r1: 2, c1: 2, r2: 2, c2: 2 } }),
      ],
    })
    expect(ok('usedCells', { sheet: 'Sheet1' }).cells).toEqual([1, 1, 1, 4, 3, 2])
  })

  it('also lists the formula cells when asked', () => {
    ok('init', { snapshotBytes: null })
    ok('apply', {
      commands: [
        setInput('Sheet1', 3, 2, '=A1'),
        setInput('Sheet1', 1, 4, '=1+1'),
        setInput('Sheet1', 1, 1, 'a'),
      ],
    })
    expect(ok('usedAndFormulaCells', { sheet: 'Sheet1' })).toEqual({
      cells: [1, 1, 1, 4, 3, 2],
      formulas: [1, 4, 3, 2],
    })
  })
})

describe('worker host — changed displays', () => {
  const changed = (payload) => ok('changedDisplays', { sheet: 'Sheet1', ...payload }).cells

  it('reports the watched cells whose shown value changed since the last read', () => {
    ok('init', { snapshotBytes: null })
    ok('apply', { commands: [setInput('Sheet1', 1, 2, '=A1'), setInput('Sheet1', 2, 2, '=A2')] })
    expect(changed({ cells: [1, 2, 2, 2] })).toEqual([1, 2, 2, 2])
    expect(changed({})).toEqual([])
    ok('apply', { commands: [setInput('Sheet1', 1, 1, 'longer text')] })
    expect(changed({})).toEqual([1, 2])
    expect(changed({})).toEqual([])
  })

  it('reports a cell that is no longer watched, and starts over on another sheet', () => {
    ok('init', { snapshotBytes: null })
    ok('apply', { commands: [setInput('Sheet1', 1, 2, '=1+1'), setInput('Sheet1', 3, 3, '=2+2')] })
    changed({ cells: [1, 2, 3, 3] })
    expect(changed({ cells: [3, 3] })).toEqual([1, 2])
    expect(ok('changedDisplays', { sheet: 'Other', cells: [] }).cells).toEqual([])
    expect(changed({ cells: [3, 3] })).toEqual([3, 3])
  })

  it('rejects a cell list that is not row and column pairs', () => {
    ok('init', { snapshotBytes: null })
    expect(send('changedDisplays', { sheet: 'Sheet1', cells: [1] }).error?.message).toMatch(/cells/)
  })
})

describe('worker host — number cells', () => {
  it('marks the cells holding a number, only when asked', () => {
    ok('init', { snapshotBytes: null })
    ok('apply', {
      commands: [
        setInput('Sheet1', 5, 1, '1,000'),
        setInput('Sheet1', 5, 2, 'text'),
        setInput('Sheet1', 5, 3, '=A5*2'),
        setInput('Sheet1', 6, 2, '50%'),
        setInput('Sheet1', 6, 3, '="12"'),
      ],
    })
    const box = { sheet: 'Sheet1', r1: 5, c1: 1, r2: 6, c2: 3 }
    expect(ok('readViewport', { ...box, includeNumbers: true }).numbers).toEqual([0, 0, 0, 2, 1, 1])
    expect(ok('readViewport', box).numbers).toBeUndefined()
  })
})
