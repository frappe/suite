import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'

import { docToHtml } from './html'
import { addSheet, axis, cellKey, initDoc, roots } from './schema'

function docWith(sheets: Record<string, Record<string, string>>): Y.Doc {
  const doc = new Y.Doc()
  initDoc(doc)
  for (const [name, cells] of Object.entries(sheets)) {
    const sheetId = addSheet(doc, name)
    for (const [at, input] of Object.entries(cells)) {
      const col = at.charCodeAt(0) - 65
      const row = Number(at.slice(1)) - 1
      const key = cellKey(
        sheetId,
        axis(doc, sheetId, 'rows').ensure(row),
        axis(doc, sheetId, 'cols').ensure(col),
      )
      roots(doc).inputs.set(key, input)
    }
  }
  return doc
}

function tables(html: string): { caption: string; rows: string[][] }[] {
  const page = new DOMParser().parseFromString(html, 'text/html')
  return [...page.querySelectorAll('table')].map((table) => {
    const rows = [...table.querySelectorAll('tr')].map((tr) =>
      [...tr.children].flatMap((cell) => {
        const span = Math.min(Number(cell.getAttribute('colspan') ?? 1), 1000)
        return [cell.textContent ?? '', ...Array<string>(span - 1).fill('')]
      }),
    )
    const width = rows[0]?.length ?? 0
    return {
      caption: table.querySelector('caption')?.textContent ?? '',
      rows: rows.map((row) => [...row, ...Array<string>(width - row.length).fill('')]),
    }
  })
}

function filledSheet(rowCount: number, colCount: number): Y.Doc {
  const doc = new Y.Doc()
  initDoc(doc)
  const sheetId = addSheet(doc, 'Sheet1')
  const rows = axis(doc, sheetId, 'rows')
  const cols = axis(doc, sheetId, 'cols')
  const colIds = Array.from({ length: colCount }, (_, c) => cols.ensure(c))
  doc.transact(() => {
    for (let r = 0; r < rowCount; r++) {
      const rowId = rows.ensure(r)
      colIds.forEach((colId, c) => {
        roots(doc).inputs.set(cellKey(sheetId, rowId, colId), c ? String(r * c) : `item ${r}`)
      })
    }
  })
  return doc
}

function paste(doc: Y.Doc, top: number, left: number, size: number) {
  const sheetId = roots(doc).sheets.get(0)
  const rows = axis(doc, sheetId, 'rows')
  const cols = axis(doc, sheetId, 'cols')
  doc.transact(() => {
    for (let r = top; r < top + size; r++) {
      for (let c = left; c < left + size; c++) {
        roots(doc).inputs.set(cellKey(sheetId, rows.ensure(r), cols.ensure(c)), String(r + c))
      }
    }
  })
}

describe('docToHtml: the readable copy', () => {
  it('is one table per sheet, in tab order, named by the sheet', () => {
    const html = docToHtml(docWith({ Budget: { A1: 'Rent' }, Costs: { A1: 'Food' } }))
    expect(tables(html).map((t) => t.caption)).toEqual(['Budget', 'Costs'])
  })

  it('shows what was typed, formulas as typed, never results', () => {
    const html = docToHtml(docWith({ Sheet1: { A1: '500', A2: '=SUM(A1:A1)*2' } }))
    expect(tables(html)[0]!.rows).toEqual([
      ['', 'A'],
      ['1', '500'],
      ['2', '=SUM(A1:A1)*2'],
    ])
  })

  it('labels rows and columns by their place and leaves out empty ones', () => {
    const html = docToHtml(docWith({ Sheet1: { B2: 'x', D5: 'y' } }))
    expect(tables(html)[0]!.rows).toEqual([
      ['', 'B', 'D'],
      ['2', 'x', ''],
      ['5', '', 'y'],
    ])
  })

  it('keeps every cell in its column when the gaps between them are left out', () => {
    const html = docToHtml(docWith({ Sheet1: { A1: 'a', C2: 'c', E1: 'e', E3: 'last' } }))
    expect(tables(html)[0]!.rows).toEqual([
      ['', 'A', 'C', 'E'],
      ['1', 'a', '', 'e'],
      ['2', '', 'c', ''],
      ['3', '', '', 'last'],
    ])
  })

  it('keeps a cell in its column past a gap wider than the 1000 columns a browser spans', () => {
    const doc = filledSheet(1, 1502)
    const sheetId = roots(doc).sheets.get(0)
    const at = (row: number, col: number) =>
      cellKey(
        sheetId,
        axis(doc, sheetId, 'rows').ensure(row),
        axis(doc, sheetId, 'cols').ensure(col),
      )
    roots(doc).inputs.set(at(1, 0), 'first')
    roots(doc).inputs.set(at(1, 1501), 'last')

    const [, , second] = tables(docToHtml(doc))[0]!.rows
    expect([second!.length, second![1], second![1502]]).toEqual([1503, 'first', 'last'])
  })

  it('a 100-cell paste into new columns of a 100k-cell sheet grows the copy by under 50 KB', () => {
    const doc = filledSheet(10_000, 10)
    const before = new TextEncoder().encode(docToHtml(doc)).byteLength
    paste(doc, 1, 13, 10)
    const after = new TextEncoder().encode(docToHtml(doc)).byteLength
    expect(after - before).toBeLessThan(50_000)
  }, 30_000)

  it('follows rows to where they moved', () => {
    const doc = docWith({ Sheet1: { A1: 'first', A2: 'second' } })
    const sheetId = roots(doc).sheets.get(0)
    axis(doc, sheetId, 'rows').insert(0, 1)
    expect(tables(docToHtml(doc))[0]!.rows).toEqual([
      ['', 'A'],
      ['2', 'first'],
      ['3', 'second'],
    ])
  })

  it('leaves out a cell whose row was deleted', () => {
    const doc = docWith({ Sheet1: { A1: 'kept', A2: 'gone' } })
    const sheetId = roots(doc).sheets.get(0)
    const goneRow = axis(doc, sheetId, 'rows').idAt(1)!
    const colId = axis(doc, sheetId, 'cols').idAt(0)!
    roots(doc).rows.get(sheetId)!.delete(1, 1)
    expect(roots(doc).inputs.has(cellKey(sheetId, goneRow, colId))).toBe(true)
    expect(tables(docToHtml(doc))[0]!.rows).toEqual([
      ['', 'A'],
      ['1', 'kept'],
    ])
  })

  it('escapes what was typed, so a cell never becomes markup', () => {
    const html = docToHtml(docWith({ '<b>': { A1: '<img src=x onerror=alert(1)>&' } }))
    const page = new DOMParser().parseFromString(html, 'text/html')
    expect(page.querySelector('img')).toBeNull()
    expect(page.querySelector('b')).toBeNull()
    expect(tables(html)[0]!.rows[1]).toEqual(['1', '<img src=x onerror=alert(1)>&'])
  })

  it('an empty sheet is a table with no rows', () => {
    expect(tables(docToHtml(docWith({ Sheet1: {} })))).toEqual([{ caption: 'Sheet1', rows: [] }])
  })
})
