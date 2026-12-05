import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'

import { emptyCopy, MAIN } from '../test-workbook'
import { changesSince, openVersion, workbookOf } from './storedVersion'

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
