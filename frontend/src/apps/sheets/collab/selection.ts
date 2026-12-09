import type * as Y from 'yjs'

import { axis, type AxisName } from './schema'
import { docSheets } from './stores'

export interface Selection {
  sheet: string
  r0: number
  c0: number
  r1: number
  c1: number
}

type End = string | number

export interface SavedSelection {
  sheetId: string
  r0: End
  c0: End
  r1: End
  c1: End
}

export function selectionToIds(doc: Y.Doc, sel: Selection | null): SavedSelection | null {
  if (!sel) return null
  const sheetId = docSheets(doc).find((s) => s.name === sel.sheet)?.id
  if (!sheetId) return null
  const end = (name: AxisName, pos: number): End => axis(doc, sheetId, name).idAt(pos) ?? pos
  return {
    sheetId,
    r0: end('rows', sel.r0),
    c0: end('cols', sel.c0),
    r1: end('rows', sel.r1),
    c1: end('cols', sel.c1),
  }
}

export function selectionFromIds(
  doc: Y.Doc,
  saved: SavedSelection | null | undefined,
): Selection | null {
  if (!saved) return null
  const sheet = docSheets(doc).find((s) => s.id === saved.sheetId)?.name
  if (sheet === undefined) return null
  const pos = (name: AxisName, end: End) =>
    typeof end === 'number' ? end : axis(doc, saved.sheetId, name).posOf(end)
  const sel = {
    sheet,
    r0: pos('rows', saved.r0),
    c0: pos('cols', saved.c0),
    r1: pos('rows', saved.r1),
    c1: pos('cols', saved.c1),
  }
  return sel.r0 < 0 || sel.c0 < 0 || sel.r1 < 0 || sel.c1 < 0 ? null : sel
}

export function landOn(selection: Selection | null, sheet: string | undefined): Selection | null {
  if (sheet === undefined || selection?.sheet === sheet) return selection
  return { sheet, r0: 0, c0: 0, r1: 0, c1: 0 }
}

const isEnd = <Value>(v: Value): v is Value & End =>
  (typeof v === 'string' && v.length > 0 && v.length <= 64) ||
  (typeof v === 'number' && Number.isInteger(v) && v >= 0)

export function readSavedSelection(raw: unknown): SavedSelection | null {
  if (typeof raw !== 'object' || raw === null) return null
  if (!('sheetId' in raw) || !('r0' in raw) || !('c0' in raw) || !('r1' in raw) || !('c1' in raw))
    return null
  const { sheetId, r0, c0, r1, c1 } = raw
  if (typeof sheetId !== 'string' || !sheetId || sheetId.length > 64) return null
  if (!isEnd(r0) || !isEnd(c0) || !isEnd(r1) || !isEnd(c1)) return null
  return { sheetId, r0, c0, r1, c1 }
}
