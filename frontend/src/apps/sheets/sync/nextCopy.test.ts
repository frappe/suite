import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SavedCopy } from './copy'
import { fromFiles } from './copyFiles'
import { nextCopy, toFiles } from './nextCopy'
import type { Step } from './steps'
import { emptyCopy, set } from './test-workbook'
import { SharedWorkbook } from './workbook'

const BAD: Step = { op: 'name', name: 'not a name', formula: '=Main!$A$1', before: null }

function tryChanges(changes: Step[][], isMemoryLow = false) {
  const parts = [...toFiles(emptyCopy), ...changes.map((ops) => ({ ops }))]
  const revs = changes.map((_, i) => i + 1)
  return nextCopy(
    { rev: revs.length, revs, onlyTry: true },
    parts.map((part) => gzipSync(JSON.stringify(part))),
    () => isMemoryLow,
  )
}

afterEach(() => void vi.restoreAllMocks())

describe('a background job', () => {
  it('names the change that the engine refuses', () => {
    expect(tryChanges([[set({ A1: 'kept' })], [BAD]])).toMatchObject({ failed: 2 })
  })

  it('blames no change for a sheet that could not be calculated before it, or for low memory', () => {
    expect(() => tryChanges([[BAD]], true)).toThrow()
    vi.spyOn(SharedWorkbook.prototype, 'evaluate').mockImplementation(() => {
      throw new Error('unreachable')
    })
    expect(() => tryChanges([[set({ A1: 'kept' })]])).toThrow('unreachable')
  })

  it('splits a large copy into files, the head in one of its own', () => {
    const text = 'x'.repeat(900_000)
    const chunks: SavedCopy['chunks'] = {
      a: { v: 1, rows: [['0.1', [text]]] },
      b: { v: 1, rows: [['0.2', [text]]] },
      c: { v: 1, rows: [['0.3', [text]]] },
    }
    const copy = { ...emptyCopy, chunks }
    const files = toFiles(copy)
    expect(files.map((file) => [file.files, Object.keys(file.chunks)])).toEqual([
      [3, []],
      [undefined, ['a', 'b']],
      [undefined, ['c']],
    ])
    expect(fromFiles(files)).toEqual(copy)
  })
})
