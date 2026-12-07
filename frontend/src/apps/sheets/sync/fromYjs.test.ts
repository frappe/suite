import fs from 'node:fs'
import { createRequire } from 'node:module'
import { gunzipSync } from 'node:zlib'
import { initSync } from '@ironcalc/wasm'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'

import { convertSheetsData } from '../collab/conversion'
import { axis, roots } from '../collab/schema'
import { docSheets, writeStores } from '../collab/stores'
import { createCommentsEngine } from '../engine/comments'
import { createCondFormatEngine } from '../engine/cond-format'
import { createMergeEngine } from '../engine/merge'
import { createValidationEngine } from '../engine/validation'
import { fromFiles, type CopyFile } from './copyFiles'
import { writeObjects } from './editor/storeObjects'
import { yjsCopy } from './fromYjs'
import { SharedWorkbook } from './workbook'

const require = createRequire(import.meta.url)
initSync({ module: fs.readFileSync(require.resolve('@ironcalc/wasm/wasm_bg.wasm')) })

const TIMEOUT = 60_000

async function yjsState(body: Record<string, unknown>): Promise<Uint8Array> {
  const answer = await convertSheetsData(JSON.stringify(body), 64 * 1024 * 1024)
  if (answer.kind !== 'converted') throw new Error(`not converted: ${JSON.stringify(answer)}`)
  return answer.state
}

function opened(files: string[]): SharedWorkbook {
  const unpacked = files.map((file): CopyFile =>
    JSON.parse(gunzipSync(Buffer.from(file, 'base64')).toString()),
  )
  const copy = fromFiles(unpacked)
  const workbook = new SharedWorkbook(copy, () => copy)
  workbook.evaluate()
  return workbook
}

const at = (n: number) => `0.${n + 1}`

function oldStores() {
  return {
    comments: createCommentsEngine(),
    validation: createValidationEngine(),
    condFormat: createCondFormatEngine(),
  }
}

type OldStores = ReturnType<typeof oldStores>

async function oldSheet(fill: (stores: OldStores) => void) {
  const doc = new Y.Doc()
  Y.applyUpdate(
    doc,
    await yjsState({
      sheet: { v: 2, sheets: { Budget: { rows: { '0': ['Item'] } }, Notes: { rows: {} } } },
    }),
  )
  const stores = oldStores()
  fill(stores)
  writeStores(doc, stores, docSheets(doc))
  return { state: Y.encodeStateAsUpdate(doc), stores }
}

function openedStores(files: string[]): OldStores {
  const workbook = opened(files)
  const stores = oldStores()
  const tabs = workbook.lists.live().map((tab) => {
    const { rows, cols } = workbook.looks(tab.id) ?? { rows: [], cols: [] }
    return { tab, objects: workbook.objects(tab.id), rows, cols }
  })
  writeObjects(stores, workbook.lists, tabs)
  workbook.free()
  return stores
}

describe('yjsCopy', () => {
  it(
    'keeps the values, formulas, formats, tabs, sizes and merges of a sheet on today’s sync',
    async () => {
      const merge = createMergeEngine()
      merge.merge(5, 0, 5, 1, 'Budget')
      const state = await yjsState({
        sheet: {
          v: 2,
          sheets: {
            Budget: {
              rows: { '0': ['Item', 'Amount'], '1': ['Rent', '1200'], '3': [null, '=SUM(B2:B2)'] },
            },
            Notes: { rows: { '2': [null, null, 'see Budget'] } },
          },
        },
        formats: {
          Budget: {
            cells: { A1: { bold: true }, B2: { numberFormat: 'currency' } },
            rows: { 3: { fill: '#eeeeee' } },
            cols: { 2: { italic: true } },
          },
        },
        merge: merge.snapshot(),
        view: { Budget: { colW: { 1: 200 }, rowH: { 0: 40 }, freezeRows: 1 } },
      })

      const answer = yjsCopy([state])
      const workbook = opened(answer.files)
      const [budget, notes] = workbook.lists.live()

      expect([budget?.name, notes?.name]).toEqual(['Budget', 'Notes'])
      expect(workbook.cellText(budget!.id, at(0), at(0))).toBe('Item')
      expect(workbook.cellText(budget!.id, at(1), at(1))).toBe('1200')
      expect(workbook.cellText(budget!.id, at(3), at(1))).toBe('=SUM(B2:B2)')
      expect(workbook.shown(budget!.id, at(3), at(1))).toBe('1200')
      expect(workbook.cellText(notes!.id, at(2), at(2))).toBe('see Budget')
      expect(workbook.style(budget!.id, at(0), at(0))).toMatchObject({ bold: true })
      expect(workbook.style(budget!.id, at(1), at(1))).toMatchObject({ numberFormat: 'currency' })
      const looks = workbook.looks(budget!.id)!
      expect(looks.cols.find(([id]) => id === at(1))?.[2]).toMatchObject({ size: 200 })
      expect(looks.cols.find(([id]) => id === at(2))?.[1]).toMatchObject({ italic: true })
      expect(looks.rows.find(([id]) => id === at(0))?.[2]).toMatchObject({ size: 40 })
      expect(looks.rows.find(([id]) => id === at(3))?.[1]).toMatchObject({ fill: '#eeeeee' })
      expect(workbook.merges(budget!.id)).toHaveLength(1)
      expect(workbook.objects(budget!.id).map(([, type]) => type)).toContain('freeze')
      expect(answer.html).toContain('see Budget')
      expect(answer.fast).toBeNull()
      expect(answer.dropped).toEqual([])
      workbook.free()
    },
    TIMEOUT,
  )

  it(
    'keeps the cells typed after the checkpoint, and names what it could not carry',
    async () => {
      const doc = new Y.Doc()
      Y.applyUpdate(doc, await yjsState({ sheet: { v: 2, sheets: { Budget: { rows: {} } } } }))
      const checkpoint = Y.encodeStateAsUpdate(doc)
      const seen = Y.encodeStateVector(doc)
      const sheetId = doc.getArray<string>('sheets').get(0)
      const row = axis(doc, sheetId, 'rows').ensure(0)
      const col = axis(doc, sheetId, 'cols').ensure(0)
      roots(doc).inputs.set(`${sheetId}:${row}:${col}`, 'typed later')
      roots(doc).charts.set('c1', { id: 'c1', type: 'bar', sheet: 'Budget', range: 'A1:A2' })

      const answer = yjsCopy([checkpoint, Y.encodeStateAsUpdate(doc, seen)])
      const workbook = opened(answer.files)
      const [budget] = workbook.lists.live()

      expect(workbook.cellText(budget!.id, at(0), at(0))).toBe('typed later')
      expect(answer.dropped).toEqual(['charts'])
      workbook.free()
    },
    TIMEOUT,
  )

  it(
    'keeps the row’s format where a formatted row crosses a formatted column',
    async () => {
      const state = await yjsState({
        sheet: { v: 2, sheets: { Budget: { rows: { '0': ['Item'] } } } },
        formats: {
          Budget: { cells: {}, rows: { 0: { fill: '#eeeeee' } }, cols: { 0: { fill: '#ffff00' } } },
        },
      })

      const workbook = opened(yjsCopy([state]).files)
      const [budget] = workbook.lists.live()

      expect(workbook.style(budget!.id, at(0), at(0))).toMatchObject({ fill: '#eeeeee' })
      expect(workbook.style(budget!.id, at(1), at(0))).toMatchObject({ fill: '#ffff00' })
      workbook.free()
    },
    TIMEOUT,
  )

  it(
    'keeps the comments on every tab: the same cell, text and author',
    async () => {
      const old = await oldSheet((stores) => {
        stores.comments.addReply(
          'B2',
          { author: 'a@x.in', name: 'Asha', text: 'Check', ts: 1 },
          'Budget',
        )
        stores.comments.addReply(
          'B2',
          { author: 'b@x.in', name: 'Bo', text: 'Done', ts: 2 },
          'Budget',
        )
        stores.comments.addReply(
          'C5',
          { author: 'b@x.in', name: 'Bo', text: 'Why?', ts: 3 },
          'Notes',
        )
      })

      const answer = yjsCopy([old.state])
      const opened = openedStores(answer.files)

      expect(opened.comments.snapshot()).toEqual(old.stores.comments.snapshot())
      expect(answer.dropped).toEqual([])
    },
    TIMEOUT,
  )

  it(
    'keeps the dropdown lists and number rules on the same cells',
    async () => {
      const old = await oldSheet((stores) => {
        const list = { type: 'list', options: ['Yes', 'No'], colors: { Yes: '#16a34a' } }
        for (const cell of ['B2', 'B3', 'B4']) stores.validation.set(cell, list, 'Budget')
        const amount = { type: 'number', operator: 'between', min: 0, max: 100 } as const
        stores.validation.set(
          'C2',
          { ...amount, severity: 'reject', message: '0 to 100' },
          'Budget',
        )
        stores.validation.set('A1', { type: 'number', operator: 'gt', min: 5 }, 'Notes')
      })

      const answer = yjsCopy([old.state])
      const opened = openedStores(answer.files)

      expect(opened.validation.snapshot()).toEqual(old.stores.validation.snapshot())
      expect(answer.dropped).toEqual([])
    },
    TIMEOUT,
  )

  it(
    'keeps the conditional formats with their ranges, rules and colours, in the same order',
    async () => {
      const old = await oldSheet((stores) => {
        stores.condFormat.addRule(
          {
            range: { r0: 1, c0: 1, r1: 9, c1: 2 },
            condition: { type: 'gt', value: '100' },
            format: { backgroundColor: '#fee2e2', color: '#991b1b' },
          },
          'Budget',
        )
        stores.condFormat.addRule(
          {
            range: { r0: 4, c0: 2, r1: 12, c1: 3 },
            condition: { type: 'formula', value: '=$B5>$C5' },
            format: { backgroundColor: '#dcfce7' },
          },
          'Budget',
        )
        stores.condFormat.addRule(
          {
            range: { r0: 0, c0: 0, r1: 20, c1: 0 },
            kind: 'color-scale',
            scale: { variant: '2color', minColor: '#ffffff', maxColor: '#2563eb' },
          },
          'Notes',
        )
      })

      const answer = yjsCopy([old.state])
      const opened = openedStores(answer.files)
      const rules = (stores: Pick<OldStores, 'condFormat'>) =>
        Object.entries(stores.condFormat.snapshot()).map(([tab, held]) => [
          tab,
          held.map(({ id: _id, ...rule }) => rule),
        ])

      expect(rules(opened)).toEqual(rules(old.stores))
      expect(answer.dropped).toEqual([])
    },
    TIMEOUT,
  )

  it('answers no files for a sheet with no tabs, which starts as a new empty sheet', () => {
    expect(yjsCopy([Y.encodeStateAsUpdate(new Y.Doc())])).toEqual({
      files: [],
      html: '',
      fast: null,
      dropped: [],
    })
  })
})
