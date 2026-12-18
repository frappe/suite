import { gzipSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'

import { agentRequest } from '../agentRequest'
import { packedFiles } from '../nextCopy'
import { emptyCopy } from '../test-workbook'
import { openEditor, settle, Sheet, shownIn, type, type Editor } from './test-editors'
import { isRecord } from './values'

const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('frappe-ui', () => ({ toast }))

async function agentSteps(sheet: Sheet, steps: unknown[]) {
  const { server } = sheet
  const saved = server.changes(0)
  const parts = [
    ...packedFiles(emptyCopy).map((file) => Buffer.from(file, 'base64')),
    ...saved.map(({ change }) => gzipSync(JSON.stringify(change))),
  ]
  const browser = server.session('agent')
  const revs = saved.map(({ rev }) => rev)
  const write = { kind: 'steps', steps }
  const answer = await agentRequest(
    { revs, kind: 'write', write, browser, isNew: false, base: server.head },
    parts,
  )
  if (!('ops' in answer)) throw new Error(JSON.stringify(answer))
  const head = server.head
  const change = { v: 1, frame: head, batch: 1, ops: answer.ops }
  const push = { lineage: server.lineage, epoch: server.epoch, apply: server.apply }
  const [landed] = server.push({
    ...push,
    session: browser,
    changes: [{ seq: 1, tries: 0, change }],
  }).answers
  if (!landed?.rev) throw new Error(JSON.stringify(landed))
  const message = { lineage: server.lineage, epoch: server.epoch, head: server.head }
  sheet.tell({ kind: 'changes', message: { ...message, changes: server.changes(head) } })
  await settle()
}

const viewOf = (editor: Editor, name: string) => {
  const view = editor.stores.view.snapshot()[name]
  return isRecord(view) ? view : {}
}

describe('an agent steps call seen live in an open tab', { timeout: 20_000 }, () => {
  it('shows the formats, merge, freeze, sort, filter and tab rename as they land', async () => {
    const sheet = new Sheet()
    const ann = await openEditor(sheet, 'ann')
    await type(ann, { A1: 'Item', B1: 'Cost', A2: 'Rent', B2: '1200', A3: 'Food', B3: '300' })
    await settle()

    await agentSteps(sheet, [
      { op: 'format', range: 'Main!A1:B1', set: { bold: true } },
      { op: 'sort', range: 'Main!A1:B3', header: true, by: [{ col: 'B' }] },
      { op: 'merge', range: 'Main!D1:E1' },
      { op: 'freeze', sheet: 'Main', rows: 1 },
      { op: 'filter', range: 'Main!A1:B3', columns: { B: { operator: 'gt', value: 500 } } },
      { op: 'rename_tab', sheet: 'Main', name: 'Costs' },
    ])

    expect(ann.stores.formats.get('A1', 'Costs')).toEqual({ bold: true })
    expect(await shownIn(ann, 'Costs')).toEqual({
      A1: 'Item',
      B1: 'Cost',
      A2: 'Food',
      B2: '300',
      A3: 'Rent',
      B3: '1200',
    })
    expect(Object.keys(ann.stores.merge.snapshot().Costs?.masterMap ?? {})).toEqual(['D1'])
    expect(viewOf(ann, 'Costs').freezeRows).toBe(1)
    expect(ann.stores.sortFilter.snapshot().Costs?.range).toEqual({ r0: 0, c0: 0, r1: 2, c1: 1 })
  })

  it('leaves the agent’s change in place when the tab undoes its own typing', async () => {
    const sheet = new Sheet()
    const ann = await openEditor(sheet, 'ann')
    await type(ann, { A1: 'mine' })
    await settle()

    await agentSteps(sheet, [
      { op: 'format', range: 'Main!A1', set: { italic: true } },
      { op: 'add_tab', name: 'Notes' },
    ])
    await ann.sync.undo()
    await settle()

    expect(await shownIn(ann)).toEqual({})
    expect(ann.stores.formats.get('A1', 'Main')).toEqual({ italic: true })
    expect(ann.stores.view.snapshot()).toHaveProperty('Notes')
  })
})
