import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { afterAll, describe, expect, it, vi } from 'vitest'

import type { SavedCopy } from './copy'
import { NEW_TAB, type Axis } from './ids'
import { fromFiles, nextCopy, toFiles, type CopyAnswer } from './nextCopy'
import type { Step } from './steps'
import { emptyCopy, set } from './test-workbook'

interface RecordedRun {
  name: string
  start: SavedCopy
  new_tab: Record<Axis, number>
  changes: [rev: number, ops: Step[]][]
  old_copies: number[]
}

const file = path.join(import.meta.dirname, '__fixtures__/recorded-runs.json.gz')
const runs: RecordedRun[] = JSON.parse(gunzipSync(fs.readFileSync(file)).toString())

const newTab = { ...NEW_TAB }
afterAll(() => {
  Object.assign(NEW_TAB, newTab)
  vi.restoreAllMocks()
})

const packed = (value: unknown) => gzipSync(JSON.stringify(value))

function copyFrom(answer: CopyAnswer): SavedCopy {
  if (!('files' in answer)) throw new Error(`Failed at ${answer.failed}: ${answer.reason}`)
  return fromFiles(
    answer.files.map((text) => JSON.parse(gunzipSync(Buffer.from(text, 'base64')).toString())),
  )
}

function makeNext(copy: SavedCopy, changes: { rev: number; ops: Step[] }[], old: SavedCopy[] = []) {
  const files = toFiles(copy)
  return nextCopy(
    {
      files: files.length,
      rev: changes.at(-1)?.rev ?? copy.head.rev,
      revs: changes.map(({ rev }) => rev),
      old: old.map((oldCopy) => [oldCopy.head.rev, toFiles(oldCopy).length]),
    },
    [...files, ...changes.map(({ ops }) => ({ ops })), ...old.flatMap(toFiles)].map(packed),
    () => false,
  )
}

describe('a saved copy made in the background', () => {
  it.each(runs)('opens as the same sheet: $name', ({ start, new_tab, changes, old_copies }) => {
    Object.assign(NEW_TAB, new_tab)
    const all = changes.map(([rev, ops]) => ({ rev, ops }))
    const old: SavedCopy[] = []
    let copy = start
    let from = 0
    for (const to of [...old_copies, all.length]) {
      const part = all.filter(({ rev }) => rev > from && rev <= to)
      copy = copyFrom(makeNext(copy, part, old))
      old.push(copy)
      from = to
    }
    const last = all.at(-1)?.rev ?? 0
    expect(copy.head.rev).toBe(last)
  })

  it('names the change that the engine refuses', () => {
    const bad: Step = { op: 'name', name: 'not a name', formula: '=Main!$A$1', before: null }
    const changes = [
      { rev: 1, ops: [set({ A1: 'kept' })] },
      { rev: 2, ops: [bad] },
    ]
    expect(makeNext(emptyCopy, changes)).toMatchObject({ failed: 2 })
  })

  it('splits a large copy into files that make the same copy again', () => {
    const text = 'x'.repeat(900_000)
    const chunks: SavedCopy['chunks'] = {
      a: { v: 1, rows: [['0.1', [text]]] },
      b: { v: 1, rows: [['0.2', [text]]] },
      c: { v: 1, rows: [['0.3', [text]]] },
    }
    const copy = { ...emptyCopy, chunks }
    const files = toFiles(copy)
    expect(files.map(({ chunks: inFile }) => Object.keys(inFile).length)).toEqual([2, 1])
    expect(files[0]?.files).toBe(2)
    expect(fromFiles(files)).toEqual(copy)
  })
})
