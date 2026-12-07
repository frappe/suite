import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { afterAll, describe, expect, it } from 'vitest'

import type { SavedCopy } from './copy'
import { fromFiles } from './copyFiles'
import { NEW_TAB, type Axis } from './ids'
import type { TabLines } from './lists'
import { nextCopy, toFiles } from './nextCopy'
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

const pack = (value: unknown) => gzipSync(JSON.stringify(value))
const unpack = (file: string) => JSON.parse(gunzipSync(Buffer.from(file, 'base64')).toString())

function madeInBackground(copy: SavedCopy, changes: RecordedRun['changes'], old: SavedCopy[]) {
  const rev = changes.at(-1)?.[0] ?? copy.head.rev
  const parts = [...toFiles(copy), ...changes.map(([, ops]) => ({ ops })), ...old.flatMap(toFiles)]
  const request = { rev, revs: changes.map(([at]) => at), onlyTry: false }
  const answer = nextCopy(request, parts.map(pack), () => false)
  if (!('files' in answer)) throw new Error(`It failed at ${answer.failed}`)
  return fromFiles(answer.files.map(unpack))
}

describe("the simulation's recorded runs", () => {
  it.each(runs)('in background jobs: $name', ({ start, new_tab, changes, old_copies, end }) => {
    Object.assign(NEW_TAB, new_tab)
    const copies = [start]
    let from = 0
    for (const to of [...old_copies, Infinity]) {
      const since = changes.filter(([rev]) => rev > from && rev <= to)
      copies.push(madeInBackground(copies.at(-1)!, since, copies))
      from = to
    }
    const workbook = new TestWorkbook(copies.at(-1))
    workbook.evaluate()
    expect(textsOf(workbook)).toEqual(end.texts)
  })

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
