import { gzipSync } from 'node:zlib'
import * as Y from 'yjs'

import { axis, isDocDayFirst, parseCellKey, roots } from '../collab/schema'
import { docSheets, readEntries, restoreStores, type Entry } from '../collab/stores'
import { createCommentsEngine } from '../engine/comments'
import { createCondFormatEngine } from '../engine/cond-format'
import type { MergeSlice } from '../engine/merge'
import { createValidationEngine } from '../engine/validation'
import { cellId } from '../utils/cells'
import type { SavedCopy } from './copy'
import { ObjectIds } from './editor/objectIds'
import { ObjectsRead } from './editor/objectKind'
import { comments, condFormat, validation } from './editor/tabKinds'
import { NEW_TAB } from './ids'
import { rowOf, workbookOf, type ImportedView, type TabContent } from './importWorkbook'
import type { Lists, Tab } from './lists'
import { nextCopy, toFiles } from './nextCopy'
import type { ObjectType, Step, Style } from './steps'
import type { SharedWorkbook } from './workbook'

export interface YjsCopy {
  files: string[]
  html: string
  fast: string | null
  dropped: string[]
}

type YjsTab = Required<TabContent>

const CELL_OBJECTS: ReadonlySet<string> = new Set(['comments', 'validations'])

class TabIds extends ObjectIds {
  override at(type: ObjectType, { id }: Tab, key: string): string {
    return `${id}/${type}/${key}`
  }
}

function objectSteps(entries: Entry[], lists: Lists): Step[] {
  const stores = {
    comments: createCommentsEngine(),
    validation: createValidationEngine(),
    condFormat: createCondFormatEngine(),
  }
  restoreStores(stores, entries)
  const into = new ObjectsRead(lists, new TabIds())
  for (const kind of [comments, validation, condFormat]) kind.read(stores, into)
  return Array.from(into.objects, ([id, { sheet, type, value }]): Step => ({
    op: 'put',
    sheet,
    type,
    id,
    value,
    before: null,
  }))
}

function docOf(parts: readonly Uint8Array[]): Y.Doc {
  const doc = new Y.Doc()
  for (const part of parts) if (part.length) Y.applyUpdate(doc, part)
  return doc
}

function workbookFromYjs(
  parts: readonly Uint8Array[],
): { workbook: SharedWorkbook; dropped: string[] } | null {
  const doc = docOf(parts)
  const sheets = docSheets(doc)
  if (!sheets.length) return null
  const tabs = sheets.map(({ name }): YjsTab => ({
    name,
    cells: [],
    rows: NEW_TAB.row,
    cols: NEW_TAB.col,
    formats: {},
    rowFormats: [],
    colFormats: [],
    view: {},
    merges: {},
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
  const entries = readEntries(doc, sheets)
  for (const entry of entries) {
    const kind = entry.root === 'sheetState' ? entry.key : entry.root
    const tab = byName.get(entry.sheet)
    // SAFETY: style is read only for the formats, rowFormats and colFormats roots, whose values are the Format objects the format store wrote.
    const style = entry.value as Style
    if (!tab) {
      dropped.add(kind)
    } else if (CELL_OBJECTS.has(kind)) {
      reach(tab, entry.row, entry.col)
    } else if (kind === 'condFormats') {
      continue
    } else if (kind === 'formats') {
      tab.formats[cellId(entry.row, entry.col)] = style
      reach(tab, entry.row, entry.col)
    } else if (kind === 'rowFormats') {
      tab.rowFormats.push([entry.row, style])
      reach(tab, entry.row, 0)
    } else if (kind === 'colFormats') {
      tab.colFormats.push([entry.col, style])
      reach(tab, 0, entry.col)
    } else if (kind === 'view') {
      // SAFETY: the view state key holds the ViewSnapshot that the view store wrote, unchanged by readEntries.
      tab.view = entry.value as ImportedView
    } else if (kind === 'merge') {
      // SAFETY: the merge state key holds the MergeSlice snapshot that the merge store wrote, unchanged by readEntries.
      tab.merges = (entry.value as Pick<MergeSlice, 'masterMap'>).masterMap ?? {}
      for (const { r, c, rowSpan, colSpan } of Object.values(tab.merges))
        reach(tab, r + rowSpan - 1, c + colSpan - 1)
    } else {
      dropped.add(kind)
    }
  }

  const dayFirst = isDocDayFirst(doc)
  doc.destroy()
  const workbook = workbookOf(tabs, dayFirst)
  try {
    workbook.apply({ ops: objectSteps(entries, workbook.lists) })
  } catch (error) {
    workbook.free()
    throw error
  }
  return { workbook, dropped: [...dropped].toSorted() }
}

export function yjsCopy(
  parts: readonly Uint8Array[],
  isMemoryLow: () => boolean = () => false,
): YjsCopy {
  const converted = workbookFromYjs(parts)
  if (!converted) return { files: [], html: '', fast: null, dropped: [] }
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
  return { ...answer, dropped }
}
