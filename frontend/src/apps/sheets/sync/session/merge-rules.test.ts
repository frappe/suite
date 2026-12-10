import { describe, expect, it } from 'vitest'

import '../test-workbook'

import { runCase } from './simulation/cases'
import { HARSH, makeScript, type Mix } from './simulation/people'
import { flaws, races } from './simulation/races'
import { World } from './simulation/world'

const only = (kinds: Record<string, number>): Mix => ({ ...HARSH, kinds })

const MIXES: [string, Mix][] = [
  [
    'cell values',
    only({ text: 20, formula: 12, odd: 3, block: 4, copy: 4, paste: 5, undo: 6, redo: 3 }),
  ],
  [
    'formats',
    only({
      text: 6,
      format: 20,
      size: 6,
      insert: 3,
      delete: 3,
      insertCol: 2,
      deleteCol: 2,
      sort: 2,
      undo: 8,
      redo: 3,
    }),
  ],
  [
    'row and column inserts and deletes',
    only({
      text: 10,
      formula: 10,
      insert: 8,
      insertText: 3,
      delete: 8,
      insertCol: 4,
      deleteCol: 4,
      move: 4,
      undo: 8,
      redo: 3,
    }),
  ],
  [
    'sort',
    only({
      text: 12,
      formula: 6,
      sort: 12,
      insert: 3,
      delete: 3,
      format: 2,
      move: 2,
      undo: 8,
      redo: 3,
      copy: 2,
      paste: 2,
    }),
  ],
  [
    'merges and other sheet objects',
    only({
      text: 10,
      put: 14,
      insert: 5,
      delete: 5,
      insertCol: 3,
      deleteCol: 3,
      sort: 3,
      undo: 8,
      redo: 3,
    }),
  ],
  [
    'sheet add, delete, rename and reorder',
    only({
      text: 10,
      formula: 10,
      addTab: 5,
      deleteTab: 5,
      renameTab: 6,
      copyTab: 3,
      moveTab: 5,
      undo: 8,
      redo: 3,
      name: 2,
    }),
  ],
  [
    'undo and redo',
    only({
      text: 10,
      formula: 6,
      format: 3,
      insert: 3,
      delete: 3,
      insertCol: 1,
      deleteCol: 1,
      sort: 3,
      put: 2,
      deleteTab: 1,
      renameTab: 1,
      addTab: 1,
      moveTab: 1,
      undo: 25,
      redo: 12,
    }),
  ],
]

describe('each merge rule with two and three people', { timeout: 60_000 }, () => {
  it.each(MIXES)('%s: seeded runs end up with the same sheet', async (_, mix) => {
    for (const people of [2, 3])
      for (const seed of [1, 2, 31]) {
        const { failures } = await new World(makeScript(seed, people, mix)).run()
        expect(failures, `${people} people, seed ${seed}`).toEqual([])
      }
  })

  it.each(races)('%s', async (_, race) => {
    const result = await runCase(race)
    expect(result.failures).toEqual([])
    expect(result.isRight).toBe(true)
  })

  it.fails.each(flaws)('%s', async (_, race) => {
    const result = await runCase(race)
    expect(result.failures).toEqual([])
    expect(result.isRight).toBe(true)
  })
})
