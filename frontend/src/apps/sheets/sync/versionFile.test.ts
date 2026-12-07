import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'

import { MAIN, TestWorkbook } from './test-workbook'
import { readVersion } from './versionFile'

const stored = path.join(import.meta.dirname, '__fixtures__/version.bin')

it('opens a version that the server stored, without the change that was taken back', async () => {
  const version = (await readVersion(new Uint8Array(fs.readFileSync(stored))))!
  const workbook = new TestWorkbook(version.copy, version.oldCopy)
  const texts = version.changes.map((change) => {
    workbook.apply(change)
    return [workbook.cellText(MAIN, '0.1', '0.1'), workbook.cellText(MAIN, '0.2', '0.1')]
  })
  expect(version.rev).toBe(3)
  expect(texts).toEqual([
    ['kept', ''],
    ['', 'after'],
  ])
})

it('leaves a version from before the new sync to its own reader', async () => {
  expect(
    await readVersion(new TextEncoder().encode('{"schema": "sheets-document/2"}\n')),
  ).toBeNull()
})
