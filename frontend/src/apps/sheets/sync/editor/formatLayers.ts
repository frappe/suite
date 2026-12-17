import type { Format, FormatSheet } from '../../engine/formats'
import { cellId } from '../../utils/cells'
import type { Tab } from '../lists'
import type { HeldLine, Style } from '../steps'
import type { TabShown } from './messages'

function layerOf(line: Tab['rows'], held: readonly HeldLine[]): FormatSheet['rows'] {
  const out: FormatSheet['rows'] = {}
  for (const [id, style] of held) {
    const at = line.pos(id)
    if (style && at >= 0) out[at] = lookOf(style)
  }
  return out
}

function lookOf({ num_fmt: _numFmt, ...look }: Style): Format {
  return { ...look }
}

export function formatsOf(
  tab: Tab,
  { rows, cols, looks }: Omit<TabShown, 'id' | 'objects'>,
): FormatSheet {
  const cells: Record<string, Format> = {}
  for (const [r, c, style] of looks ?? []) {
    const [row, col] = [tab.rows.pos(r), tab.cols.pos(c)]
    const look = lookOf(style)
    if (row >= 0 && col >= 0 && Object.keys(look).length) cells[cellId(row, col)] = look
  }
  return { cells, rows: layerOf(tab.rows, rows), cols: layerOf(tab.cols, cols) }
}
