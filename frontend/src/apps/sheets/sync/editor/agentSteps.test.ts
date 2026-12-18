import { gzipSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'

import { agentRequest } from '../agentRequest'
import { packedFiles } from '../nextCopy'
import { emptyCopy } from '../test-workbook'
import { openEditor, settle, Sheet, shownIn, type, type Editor } from './test-editors'
import { isRecord } from './values'

const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('frappe-ui', () => ({ toast }))

function agentAsk(sheet: Sheet, steps: unknown[], base = sheet.server.head) {
  const { server } = sheet
  const saved = server.changes(0)
  const parts = [
    ...packedFiles(emptyCopy).map((file) => Buffer.from(file, 'base64')),
    ...saved.map(({ change }) => gzipSync(JSON.stringify(change))),
  ]
  const browser = server.session(`agent ${server.head}`)
  const revs = saved.map(({ rev }) => rev)
  const write = { kind: 'steps', steps }
  return agentRequest({ revs, kind: 'write', write, browser, isNew: false, base }, parts)
}

async function agentSteps(sheet: Sheet, steps: unknown[], base?: number): Promise<number> {
  const { server } = sheet
  const answer = await agentAsk(sheet, steps, base)
  if (!('ops' in answer)) throw new Error(JSON.stringify(answer))
  const browser = server.session(`agent ${server.head}`)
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
  return landed.rev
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

describe(
  'agent colour rules, dropdowns and charts seen live in an open tab',
  { timeout: 20_000 },
  () => {
    it('shows the rule, the dropdown and the chart in the tab’s stores as they land, and takes them away on undo', async () => {
      const sheet = new Sheet()
      const ann = await openEditor(sheet, 'ann')
      await type(ann, { A1: 'Month', B1: 'Sales', A2: 'Jan', B2: '10', A3: 'Feb', B3: '20' })
      await settle()

      const rev = await agentSteps(sheet, [
        {
          op: 'add_rule',
          range: 'Main!B2:B3',
          condition: { type: 'gt', value: 15 },
          format: { backgroundColor: '#ffcccc' },
        },
        { op: 'set_validation', range: 'Main!C2:C3', type: 'list', options: ['Open', 'Done'] },
        { op: 'add_chart', type: 'line', source: 'Main!A1:B3', anchor: 'Main!E2', title: 'Sales' },
      ])

      const [rule] = ann.stores.condFormat.snapshot().Main ?? []
      expect(rule).toMatchObject({
        range: { r0: 1, c0: 1, r1: 2, c1: 1 },
        condition: { type: 'gt', value: '15' },
        format: { backgroundColor: '#ffcccc' },
      })
      expect(Object.keys(ann.stores.validation.snapshot().Main ?? {}).sort()).toEqual(['C2', 'C3'])
      expect(ann.stores.validation.snapshot().Main?.C2).toMatchObject({
        type: 'list',
        options: ['Open', 'Done'],
      })
      expect(Object.values(ann.stores.charts.snapshot().charts)).toEqual([
        expect.objectContaining({
          chartType: 'line',
          title: 'Sales',
          sourceSheet: 'Main',
          sourceRange: 'A1:B3',
          encoding: { x: 0, y: [1] },
          position: { sheet: 'Main', x: 450, y: 52, width: 480, height: 320 },
        }),
      ])

      await agentSteps(sheet, [{ op: 'undo', rev }], rev - 1)

      expect(ann.stores.condFormat.snapshot().Main ?? []).toEqual([])
      expect(ann.stores.validation.snapshot().Main ?? {}).toEqual({})
      expect(ann.stores.charts.snapshot().charts).toEqual({})
    })
  },
)

describe('an agent undo seen live in an open tab', { timeout: 20_000 }, () => {
  it('takes back the agent’s change, and Ctrl+Z still undoes only the tab’s own typing', async () => {
    const sheet = new Sheet()
    const ann = await openEditor(sheet, 'ann')
    const bob = await openEditor(sheet, 'bob')
    await type(ann, { A1: 'Item', A2: 'Rent' })
    await settle()
    const rev = await agentSteps(sheet, [
      { op: 'set', range: 'Main!B1', rows: [['Cost'], [1200]] },
      { op: 'format', range: 'Main!A1:B1', set: { bold: true } },
    ])
    await type(ann, { C1: 'note' })
    await settle()
    expect(await shownIn(ann)).toEqual({
      A1: 'Item',
      A2: 'Rent',
      B1: 'Cost',
      B2: '1200',
      C1: 'note',
    })

    await agentSteps(sheet, [{ op: 'undo', rev }], rev - 1)

    expect(await shownIn(ann)).toEqual({ A1: 'Item', A2: 'Rent', C1: 'note' })
    expect(ann.stores.formats.get('A1', 'Main') ?? {}).toEqual({})
    expect(await shownIn(bob)).toEqual({ A1: 'Item', A2: 'Rent', C1: 'note' })
    await bob.sync.undo()
    await ann.sync.undo()
    await settle()
    expect(await shownIn(ann)).toEqual({ A1: 'Item', A2: 'Rent' })
    expect(await shownIn(bob)).toEqual({ A1: 'Item', A2: 'Rent' })
  })

  it('is refused, naming the cell, when the tab typed over what the agent wrote', async () => {
    const sheet = new Sheet()
    const ann = await openEditor(sheet, 'ann')
    const rev = await agentSteps(sheet, [{ op: 'set', range: 'Main!A1', rows: [['agent']] }])
    await type(ann, { A1: 'ann' })
    await settle()

    const answer = await agentAsk(sheet, [{ op: 'undo', rev }], rev - 1)

    expect(answer).toEqual({
      refused: { reason: 'undo_changed', sheet: 'Main', cell: 'A1', step: 1 },
    })
    expect(await shownIn(ann)).toEqual({ A1: 'ann' })
  })
})
