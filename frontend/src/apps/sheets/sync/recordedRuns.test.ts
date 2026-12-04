import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterAll, describe, expect, it } from 'vitest'

import type { SavedCopy } from './copy'
import { NEW_TAB, type Axis } from './ids'
import type { TabLines } from './lists'
import { fromIds, type CellText } from './refs'
import type { Step } from './steps'
import { TestWorkbook } from './test-workbook'

interface RecordedRun {
  name: string
  start: SavedCopy
  new_tab: Record<Axis, number>
  changes: [rev: number, ops: Step[]][]
  old_copies: number[]
  end: {
    texts: Record<string, string>
    lists: TabLines[]
    names: { name: string; formula: string }[]
  }
}

const file = path.join(import.meta.dirname, '__fixtures__/recorded-runs.json.gz')
const runs: RecordedRun[] = JSON.parse(gunzipSync(fs.readFileSync(file)).toString())

const newTab = { ...NEW_TAB }
afterAll(() => void Object.assign(NEW_TAB, newTab))

function textsOf(workbook: TestWorkbook) {
  const cells = Object.entries(workbook.everything()).map(([cell, [text]]) => [cell, text])
  return Object.fromEntries(cells.filter(([, text]) => text))
}

describe("the simulation's recorded runs", () => {
  it.each(runs)('$name', ({ start, new_tab, changes, old_copies, end }) => {
    Object.assign(NEW_TAB, new_tab)
    const copies = new Map([[0, start]])
    const oldCopy = (rev = 0) => copies.get(rev) ?? start
    const first = new TestWorkbook(start, oldCopy)
    let late: TestWorkbook | undefined
    let fast: TestWorkbook | undefined
    for (const [i, [rev, ops]] of changes.entries()) {
      if (i === Math.floor(changes.length / 2)) {
        late = new TestWorkbook(first.save(rev), oldCopy)
        fast = first.reopenedFast(oldCopy)
      }
      for (const workbook of [first, late, fast]) {
        workbook?.apply({ ops })
        if (rev % 3 === 0 && workbook === first) workbook.evaluate()
      }
      if (old_copies.includes(rev)) copies.set(rev, first.save(rev))
    }
    const copy = first.save(changes.length)
    const reopened = new TestWorkbook(copy, oldCopy)
    for (const workbook of [first, late, fast, reopened]) workbook?.evaluate()

    expect(textsOf(first)).toEqual(end.texts)
    expect(first.lists.toJSON()).toEqual(end.lists)
    const names = copy.head.names.map(({ name, formula }: { name: string; formula: CellText }) => ({
      name,
      formula: fromIds(formula, null, first.lists).replace(/^=/, ''),
    }))
    expect(names).toEqual(end.names)
    for (const other of [late, fast, reopened]) {
      expect(other?.everything()).toEqual(first.everything())
      expect(JSON.stringify(other?.save(changes.length))).toBe(JSON.stringify(copy))
    }
  })
})
