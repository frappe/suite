import fs from 'node:fs'
import { createRequire } from 'node:module'
import { initSync } from '@ironcalc/wasm'
import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'

import { CommandTypes } from '../core/commands.js'
import { createWorkbook } from '../core/workbook.js'
import type { CondFormatOptions } from './cond-format.js'

const require = createRequire(import.meta.url)
initSync({ module: fs.readFileSync(require.resolve('@ironcalc/wasm/wasm_bg.wasm')) })

async function freshEngine(options?: CondFormatOptions) {
  vi.resetModules()
  const { createCondFormatEngine } = await import('./cond-format.js')
  return createCondFormatEngine(options)
}

function workbookWith(inputs: string[]) {
  const wb = createWorkbook()
  inputs.forEach((input, i) =>
    wb.apply({
      id: `c${i}`,
      actor: 'test',
      ts: i,
      type: CommandTypes.setInput,
      payload: { sheet: 'Sheet1', row: i + 1, col: 1, input },
    }),
  )
  const readStats: CondFormatOptions['readStats'] = async (sheet, { r0, c0, r1, c1 }) =>
    wb.numberSpan(sheet, r0 + 1, c0 + 1, r1 + 1, c1 + 1)
  return { readStats, shown: (row: number) => wb.getDisplayValue('Sheet1', row, 1) }
}

const saved = {
  S: [
    {
      id: 1,
      range: { r0: 1, c0: 1, r1: 3, c1: 1 },
      condition: { type: 'gt', value: '9' },
      format: { backgroundColor: '#fde68a' },
    },
  ],
}

const ids = (rules: readonly { id: number }[]) => rules.map((r) => r.id)

describe('CondFormatEngine ids', () => {
  it('a rule added after restore never reuses a restored id', async () => {
    const cf = await freshEngine()
    cf.restore(structuredClone(saved))
    const id = cf.addRule({ range: { r0: 5, c0: 0, r1: 5, c1: 0 } }, 'S')
    expect(id).not.toBe(1)
    expect(new Set(ids(cf.getRules('S'))).size).toBe(2)
  })

  it('pasting a ruled cell after restore gives the copy its own id (ISSUES #19)', async () => {
    const cf = await freshEngine()
    cf.restore(structuredClone(saved))
    cf.addRulesForRange({ r0: 2, c0: 1, r1: 2, c1: 1 }, { r0: 9, c0: 7, r1: 9, c1: 7 }, 'S')
    const rules = cf.getRules('S')
    expect(rules).toHaveLength(2)
    expect(new Set(ids(rules)).size).toBe(2)
  })

  it('removing the pasted copy keeps the original rule', async () => {
    const cf = await freshEngine()
    cf.restore(structuredClone(saved))
    cf.addRulesForRange({ r0: 2, c0: 1, r1: 2, c1: 1 }, { r0: 9, c0: 7, r1: 9, c1: 7 }, 'S')
    const copy = cf.getRules('S').find((r) => r.range.r0 === 9)!
    cf.removeRule(copy.id, 'S')
    expect(cf.getRules('S')).toEqual(saved.S)
  })

  it('a duplicated sheet gets rules with new ids', async () => {
    const cf = await freshEngine()
    cf.restore(structuredClone(saved))
    cf.duplicateSheet('S', 'S copy')
    const copies = cf.getRules('S copy')
    expect(copies).toHaveLength(1)
    expect(copies[0]!.id).not.toBe(1)
    expect(copies[0]!.range).toEqual(saved.S[0]!.range)
  })
})

describe('CondFormatEngine on formatted numbers', () => {
  it('compares the number a cell shows', async () => {
    const cf = await freshEngine()
    cf.addRule(
      {
        range: { r0: 0, c0: 0, r1: 3, c1: 0 },
        condition: { type: 'gt', value: '100' },
        format: { backgroundColor: '#fde68a' },
      },
      'S',
    )
    expect(cf.getFormatOverride('A1', '1,000', 'S', () => '')).toMatchObject({
      backgroundColor: '#fde68a',
    })
    expect(cf.getFormatOverride('A2', '$250', 'S', () => '')).toMatchObject({
      backgroundColor: '#fde68a',
    })
    expect(cf.getFormatOverride('A3', '99', 'S', () => '')).toBeFalsy()
  })

  it('scales colours over formatted numbers', async () => {
    const { readStats, shown } = workbookWith(['$1,000', '$0', '50%'])
    const cf = await freshEngine({ readStats })
    cf.addRule(
      fromPartial({
        kind: 'color-scale',
        range: { r0: 0, c0: 0, r1: 2, c1: 0 },
        scale: { variant: '2color' },
      }),
    )
    await cf.loadStats('Sheet1')
    expect(cf.getFormatOverride('A1', shown(1))?.backgroundColor).toBe('#0e7490')
    expect(cf.getFormatOverride('A2', shown(2))?.backgroundColor).toBe('#ffffff')
  })
})

describe('CondFormatEngine rules that compare a range', () => {
  const range = { r0: 0, c0: 0, r1: 2, c1: 0 }

  it('a data bar on formulas has its length though the grid has read no values yet', async () => {
    const { readStats, shown } = workbookWith(['=8*3', '=8*4', '=8*6'])
    const onStats = vi.fn()
    const cf = await freshEngine({ readStats, onStats })
    cf.addRule({ range, kind: 'data-bar' })
    cf.getFormatOverride('A1', '', 'Sheet1', () => '')
    await vi.waitFor(() => expect(onStats).toHaveBeenCalled())
    const bars = [1, 2, 3].map((r) => cf.getFormatOverride(`A${r}`, shown(r), 'Sheet1', () => ''))
    expect(bars.map((o) => o?.dataBar?.value)).toEqual([0, 1 / 3, 1])
  })

  it('keeps the old bars while a change is read, and reads again if one came in between', async () => {
    const answers: ((max: number) => void)[] = []
    const cf = await freshEngine({
      readStats: () =>
        new Promise((resolve) => answers.push((max) => resolve({ min: 0, max, count: 3 }))),
    })
    cf.addRule({ range, kind: 'data-bar' })
    const bar = () => cf.getFormatOverride('A1', '10')?.dataBar?.value
    const answer = async (max: number) => {
      answers.shift()?.(max)
      await Promise.resolve()
      await Promise.resolve()
    }
    bar()
    await answer(20)
    expect(bar()).toBe(0.5)

    cf.invalidate()
    expect(bar()).toBe(0.5)
    cf.invalidate()
    expect(bar()).toBe(0.5)
    expect(answers).toHaveLength(1)
    await answer(40)
    expect(bar()).toBe(0.25)
    await answer(100)
    expect(bar()).toBe(0.1)
  })

  it.each([
    { kind: 'data-bar' },
    { kind: 'color-scale', scale: { variant: '2color' } },
    { kind: 'icon-set', icons: { set: 'arrows3', thresholds: [0.33, 0.66] } },
  ] as const)('$kind uses the new range at once after its range changes', async (shape) => {
    const { readStats, shown } = workbookWith(['10', '20', '100'])
    const small = { r0: 0, c0: 0, r1: 1, c1: 0 }
    const whole = { r0: 0, c0: 0, r1: 2, c1: 0 }
    const looks = async (cf: Awaited<ReturnType<typeof freshEngine>>) => {
      await cf.loadStats('Sheet1')
      return cf.getFormatOverride('A2', shown(2), 'Sheet1', () => '')
    }
    const fromStart = await freshEngine({ readStats })
    fromStart.addRule({ ...shape, range: whole })
    const expected = await looks(fromStart)

    const cf = await freshEngine({ readStats })
    const id = cf.addRule({ ...shape, range: small })
    expect(await looks(cf)).not.toEqual(expected)
    cf.updateRule(id, { range: whole })
    expect(await looks(cf)).toEqual(expected)
  })

  it('does not read the range again when only the colours change', async () => {
    const readStats = vi
      .fn<NonNullable<CondFormatOptions['readStats']>>()
      .mockResolvedValue({ min: 0, max: 20, count: 3 })
    const cf = await freshEngine({ readStats })
    const id = cf.addRule({ range, kind: 'data-bar' })
    await cf.loadStats('Sheet1')
    cf.updateRule(id, { range: { ...range }, kind: 'data-bar', bar: { color: '#16a34a' } })
    await cf.loadStats('Sheet1')
    expect(readStats).toHaveBeenCalledTimes(1)
    expect(cf.getFormatOverride('A1', '10')?.dataBar).toMatchObject({
      value: 0.5,
      color: '#16a34a',
    })
  })

  it('reads again on the next paint after a failed read', async () => {
    const readStats = vi
      .fn<NonNullable<CondFormatOptions['readStats']>>()
      .mockRejectedValueOnce(new Error('worker terminated'))
      .mockResolvedValue({ min: 0, max: 20, count: 3 })
    const cf = await freshEngine({ readStats })
    cf.addRule({ range, kind: 'data-bar' })
    await cf.loadStats('Sheet1')
    expect(cf.getFormatOverride('A1', '10')).toBeNull()
    await cf.loadStats('Sheet1')
    expect(cf.getFormatOverride('A1', '10')?.dataBar?.value).toBe(0.5)
  })
})

describe('moveRules', () => {
  const cut = (to: string) => ({
    from: { sheet: 'Main', rect: { r0: 0, c0: 0, r1: 4, c1: 0 } },
    to,
    dr: 0,
    dc: 3,
  })
  const dest = { r0: 0, c0: 3, r1: 4, c1: 3 }

  it('moves a rule the cut covers whole and copies one it covers in part', async () => {
    const cf = await freshEngine()
    cf.addRule(
      { range: { r0: 1, c0: 0, r1: 4, c1: 0 }, condition: { type: 'gt', value: '1' } },
      'Main',
    )
    cf.addRule(
      { range: { r0: 0, c0: 0, r1: 9, c1: 0 }, condition: { type: 'lt', value: '0' } },
      'Main',
    )
    cf.moveRules(cut('Main'), dest)
    expect(cf.getRules('Main').map(({ range, condition }) => [condition?.type, range])).toEqual([
      ['gt', { r0: 1, c0: 3, r1: 4, c1: 3 }],
      ['lt', { r0: 0, c0: 0, r1: 9, c1: 0 }],
      ['lt', dest],
    ])
  })

  it('takes a whole rule to the tab the cells were pasted on', async () => {
    const cf = await freshEngine()
    cf.addRule(
      { range: { r0: 1, c0: 0, r1: 4, c1: 0 }, condition: { type: 'gt', value: '1' } },
      'Main',
    )
    cf.moveRules(cut('Data'), dest)
    expect(cf.getRules('Main')).toEqual([])
    expect(cf.getRules('Data').map(({ range }) => range)).toEqual([{ r0: 1, c0: 3, r1: 4, c1: 3 }])
  })
})
