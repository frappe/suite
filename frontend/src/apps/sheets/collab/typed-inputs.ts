import type * as Y from 'yjs'

import { axis, cellKey, roots } from './schema'
import { docSheets } from './stores'

export type TypedInputs = (row: number, col: number) => string | undefined

export function typedInputs(doc: Y.Doc, sheet: string): TypedInputs | null {
  const id = docSheets(doc).find((s) => s.name === sheet)?.id
  if (id === undefined) return null
  const rows = axis(doc, id, 'rows')
  const cols = axis(doc, id, 'cols')
  const { inputs } = roots(doc)
  return (row, col) => {
    const rowId = rows.idAt(row)
    const colId = cols.idAt(col)
    if (rowId === undefined || colId === undefined) return undefined
    return inputs.get(cellKey(id, rowId, colId))
  }
}
