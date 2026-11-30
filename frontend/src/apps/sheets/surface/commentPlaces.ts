import type { CommentAnchors, DocumentThread, ThreadPlace, ThreadPlaces } from '@/apps/drive'
import { parseCellId } from '@/apps/sheets/utils/cells'

import { readAnchor, type CellAnchor } from './records'

const ROWS = 16_777_216
const COLUMNS = 32_768

export function cellLabel(cell: CellAnchor) {
  return `${cell.sheet} · ${cell.cell}`
}

export const cellCommentAnchors: CommentAnchors = {
  quote: (anchor) => {
    const cell = readAnchor(anchor)
    if (!cell) {
      return ''
    }

    return cellLabel(cell)
  },
  ends: () => [],
}

export function cellPlaces(
  threads: readonly DocumentThread[],
  sheets: readonly string[],
): ThreadPlaces {
  return new Map(threads.map((thread) => [thread.name, placeOf(thread.anchor, sheets)]))
}

function placeOf(anchor: string, sheets: readonly string[]): ThreadPlace {
  const cell = readAnchor(anchor)
  const at = cell && parseCellId(cell.cell)
  if (!cell || !at) {
    return { kind: 'document' }
  }

  const missing = sheets.length
  const index = sheets.indexOf(cell.sheet)
  const sheet = index < 0 ? missing : index
  const from = (sheet * ROWS + at.row) * COLUMNS + at.col
  return { kind: 'text', from, to: from, quote: cellLabel(cell) }
}
