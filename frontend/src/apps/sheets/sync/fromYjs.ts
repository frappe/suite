import { gzipSync } from 'node:zlib'
import * as Y from 'yjs'

import { axis, isDocDayFirst, parseCellKey, roots } from '../collab/schema'
import { docSheets, readEntries } from '../collab/stores'
import type { MergeSlice } from '../engine/merge'
import { cellId } from '../utils/cells'
import type { SavedCopy } from './copy'
import { NEW_TAB } from './ids'
import {
  formatSteps,
  grouped,
  objectSteps,
  rowOf,
  runsOf,
  sizeSteps,
  type ImportedView,
} from './importWorkbook'
import { nextCopy, toFiles } from './nextCopy'
import type { CellEdit, Step, Style } from './steps'
import { SharedWorkbook } from './workbook'

const CARRIED_STATE = new Set(['merge', 'view'])

interface YjsTab {
  id: string
  name: string
  cells: CellEdit[]
  formats: Record<string, Style>
  rowFormats: [at: number, style: Style][]
  colFormats: [at: number, style: Style][]
  view: ImportedView
  merges: MergeSlice['masterMap']
  rows: number
  cols: number
}

export interface YjsCopy {
  files: string[]
  html: string
  fast: string | null
  dropped: string[]
}

function docOf(parts: readonly Uint8Array[]): Y.Doc {
  const doc = new Y.Doc()
  for (const part of parts) if (part.length) Y.applyUpdate(doc, part)
  return doc
}

function lineSteps(sheet: string, axis: 'row' | 'col', lines: [number, Style][]): Step[] {
  return Array.from(grouped(lines), ({ value, at }): Step => ({
    op: 'format',
    sheet,
    ranges: [axis === 'row' ? [runsOf(at), null] : [null, runsOf(at)]],
    set: value,
  }))
}

export function workbookFromYjs(parts: readonly Uint8Array[]): {
  workbook: SharedWorkbook
  dropped: string[]
} | null {
  const doc = docOf(parts)
  const sheets = docSheets(doc)
  if (!sheets.length) return null
  const tabs = sheets.map(({ name }, i): YjsTab => ({
    id: `0.${i + 1}`,
    name,
    cells: [],
    formats: {},
    rowFormats: [],
    colFormats: [],
    view: {},
    merges: {},
    rows: NEW_TAB.row,
    cols: NEW_TAB.col,
  }))
  const bySheetId = new Map(sheets.map(({ id }, i) => [id, tabs[i]!]))
  const byName = new Map(tabs.map((tab) => [tab.name, tab]))
  const reach = (tab: YjsTab, row: number, col: number) => {
    tab.rows = Math.max(tab.rows, row + 1)
    tab.cols = Math.max(tab.cols, col + 1)
  }

  roots(doc).inputs.forEach((input, key) => {
    const at = parseCellKey(key)
    const tab = at && bySheetId.get(at.sheetId)
    if (!at || !tab || typeof input !== 'string' || input === '') return
    const row = axis(doc, at.sheetId, 'rows').posOf(at.rowId)
    const col = axis(doc, at.sheetId, 'cols').posOf(at.colId)
    if (row < 0 || col < 0) return
    tab.cells.push([rowOf(row), rowOf(col), input, null, null])
    reach(tab, row, col)
  })

  const dropped = new Set<string>()
  for (const entry of readEntries(doc, sheets)) {
    const tab = byName.get(entry.sheet)
    // SAFETY: style is read only for the formats, rowFormats and colFormats roots, whose values are the Format objects the format store wrote.
    const style = entry.value as Style
    if (entry.root === 'formats' && tab) {
      tab.formats[cellId(entry.row, entry.col)] = style
      reach(tab, entry.row, entry.col)
    } else if (entry.root === 'rowFormats' && tab) {
      tab.rowFormats.push([entry.row, style])
      reach(tab, entry.row, 0)
    } else if (entry.root === 'colFormats' && tab) {
      tab.colFormats.push([entry.col, style])
      reach(tab, 0, entry.col)
    } else if (entry.root === 'sheetState' && tab && entry.key === 'view') {
      // SAFETY: the view state key holds the ViewSnapshot that the view store wrote, unchanged by readEntries.
      tab.view = entry.value as ImportedView
    } else if (entry.root === 'sheetState' && tab && entry.key === 'merge') {
      // SAFETY: the merge state key holds the MergeSlice snapshot that the merge store wrote, unchanged by readEntries.
      tab.merges = (entry.value as Pick<MergeSlice, 'masterMap'>).masterMap ?? {}
      for (const { r, c, rowSpan, colSpan } of Object.values(tab.merges))
        reach(tab, r + rowSpan - 1, c + colSpan - 1)
    } else {
      dropped.add(entry.root === 'sheetState' ? entry.key : entry.root)
    }
  }
  for (const key of CARRIED_STATE) dropped.delete(key)

  const copy: SavedCopy = {
    head: {
      schema: 1,
      engine: '0.9.0',
      rev: 0,
      locale: 'en',
      names: [],
      styles: [null],
      cells: 0,
      tabs: tabs.map(({ id, name, rows, cols }) => ({
        id,
        name,
        alive: 1,
        rows: [[0, 1, rows, 1]],
        cols: [[0, 1, cols, 1]],
      })),
    },
    chunks: {},
  }
  if (isDocDayFirst(doc)) copy.head.dateOrder = 'dmy'
  doc.destroy()
  const workbook = new SharedWorkbook(copy, () => copy)
  for (const tab of tabs) {
    const steps: Step[] = [
      { op: 'set', sheet: tab.id, cells: tab.cells },
      ...lineSteps(tab.id, 'row', tab.rowFormats),
      ...lineSteps(tab.id, 'col', tab.colFormats),
      ...formatSteps(tab.id, tab.formats),
      ...sizeSteps(tab.id, tab.view),
      ...objectSteps(tab.id, tab.view, tab.merges),
    ]
    workbook.apply({ ops: steps })
  }
  return { workbook, dropped: [...dropped].toSorted() }
}

export function yjsCopy(
  parts: readonly Uint8Array[],
  isMemoryLow: () => boolean = () => false,
): YjsCopy {
  const converted = workbookFromYjs(parts)
  if (!converted) return { files: [], html: '', fast: null, dropped: [] } satisfies YjsCopy
  const { workbook, dropped } = converted
  let copy: SavedCopy
  try {
    copy = workbook.save(0)
  } finally {
    workbook.free()
  }
  const files = toFiles(copy).map((file) => gzipSync(JSON.stringify(file)))
  const answer = nextCopy({ rev: 0, revs: [], onlyTry: false }, files, isMemoryLow)
  if ('failed' in answer) throw new Error('The converted sheet does not open')
  return { ...answer, dropped } satisfies YjsCopy
}
