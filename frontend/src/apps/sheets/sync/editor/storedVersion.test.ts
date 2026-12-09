import fs from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, expect, it, vi } from 'vitest'

import { packedFiles } from '../nextCopy'
import type { Step } from '../steps'
import { emptyCopy, MAIN, set } from '../test-workbook'
import { SharedWorkbook } from '../workbook'
import { changesSince, openVersion, workbookOf } from './storedVersion'

afterEach(() => void vi.restoreAllMocks())

const stored = () =>
  new Uint8Array(fs.readFileSync(path.join(import.meta.dirname, '../__fixtures__/version.bin')))

it('shows a stored version as it was, and never edits it', async () => {
  const session = await openVersion(stored())
  expect(session.workbook.cellText(MAIN, '0.2', '0.1')).toBe('after')
  expect(session.status.canEdit).toBe(false)
  expect(session.edit([]).state).toBe('nothing')
  await session.close()
})

it('marks the cells that differ from now, and none when nothing changed', async () => {
  const same = (await workbookOf(stored())).save(0)
  expect(await changesSince(stored(), same)).toEqual([])
  expect(await changesSince(stored(), emptyCopy)).toEqual([{ sheet: 'Sheet1', cell: 'A2' }])
})

function versionOf(...changes: Step[][]): Uint8Array<ArrayBuffer> {
  const copy = packedFiles(emptyCopy).map((file) => Buffer.from(file, 'base64'))
  const packed = changes.map((ops) => gzipSync(JSON.stringify({ v: 1, frame: 0, ops })))
  const head = {
    schema: 'sheets-sync/1',
    rev: changes.length,
    copies: [[0, copy.map((file) => file.length)]],
    changes: packed.map((part, i) => [i + 1, part.length]),
    voided: [],
  }
  const line = Buffer.from(`${JSON.stringify(head)}\n`)
  return new Uint8Array(Buffer.concat([line, ...copy, ...packed]))
}

it('leaves out a change that the server could not replay, as a restore does', async () => {
  const bad: Step = { op: 'name', name: 'not a name', formula: '=Main!$A$1', before: null }
  const bytes = () => versionOf([bad, set({ A1: 'lost' })], [set({ A3: 'kept' })])
  const session = await openVersion(bytes())
  expect(session.workbook.cellText(MAIN, '0.1', '0.1')).toBe('')
  expect(session.workbook.cellText(MAIN, '0.3', '0.1')).toBe('kept')
  await session.close()
  expect(await changesSince(bytes(), emptyCopy)).toEqual([{ sheet: 'Main', cell: 'A3' }])
})

it('leaves out the change that the server blames by halves when the sheet cannot be calculated', async () => {
  const evaluate = SharedWorkbook.prototype.evaluate
  vi.spyOn(SharedWorkbook.prototype, 'evaluate').mockImplementation(function (
    this: SharedWorkbook,
  ) {
    const has = (row: string) => this.cellText(MAIN, row, '0.1') !== ''
    if ((has('0.1') && !has('0.2')) || has('0.3')) throw new Error('not calculated')
    evaluate.call(this)
  })
  const bytes = () =>
    versionOf(
      [set({ A1: 'one' })],
      [set({ A2: 'two' })],
      [set({ A3: 'three' })],
      [set({ A4: 'four' })],
    )
  const session = await openVersion(bytes())
  const texts = ['0.1', '0.2', '0.3', '0.4'].map((row) =>
    session.workbook.cellText(MAIN, row, '0.1'),
  )
  expect(texts).toEqual(['one', 'two', '', 'four'])
  await session.close()
  expect(await changesSince(bytes(), emptyCopy)).toEqual([
    { sheet: 'Main', cell: 'A1' },
    { sheet: 'Main', cell: 'A2' },
    { sheet: 'Main', cell: 'A4' },
  ])
})
