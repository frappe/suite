import fs from 'node:fs'
import { createRequire } from 'node:module'
import { gunzipSync } from 'node:zlib'
import { initSync } from '@ironcalc/wasm'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'

import { convertSheetsData } from '../collab/conversion'
import { axis, roots } from '../collab/schema'
import { createMergeEngine } from '../engine/merge'
import { fromFiles, type CopyFile } from './copyFiles'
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

  it('answers no files for a sheet with no tabs, which starts as a new empty sheet', () => {
    expect(yjsCopy([Y.encodeStateAsUpdate(new Y.Doc())])).toEqual({
      files: [],
      html: '',
      fast: null,
      dropped: [],
    })
  })
})
