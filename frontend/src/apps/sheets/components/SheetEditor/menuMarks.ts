import { DEFAULT_FONT_SIZE } from '../../core/view-model.js'
import { numFmtFromEngine } from '../../engine/xlsx-io.js'
import { FONT_FAMILY_STACK } from '../../utils/font-stacks.js'
import { getTextWrap, type WrapMode } from '../../utils/text-wrap.js'

export const MARK_CELL_LIMIT = 5000

interface MarkFormat {
  valign?: string | undefined
  textWrap?: string | undefined
  wrapText?: boolean | undefined
  fontFamily?: string | undefined
  fontSize?: number | undefined
  numberFormat?: string | undefined
}

export interface MenuMarks {
  align: string | null
  valign: string | null
  wrap: WrapMode | null
  fontFamily: string | null
  fontSize: number | null
}

export const NO_MARKS: MenuMarks = {
  align: null,
  valign: null,
  wrap: null,
  fontFamily: null,
  fontSize: null,
}

export function commonValue<T, V>(items: readonly T[], read: (item: T) => V): V | null {
  if (!items.length || items.length > MARK_CELL_LIMIT) return null
  const first = read(items[0]!)
  for (const item of items) if (read(item) !== first) return null
  return first
}

export function menuMarks(
  ids: readonly string[],
  formatOf: (id: string) => MarkFormat,
  drawnAlignOf: (id: string) => string,
): MenuMarks {
  if (!ids.length || ids.length > MARK_CELL_LIMIT) return NO_MARKS
  const cells = ids.map((id) => ({ id, fmt: formatOf(id) || {} }))
  return {
    align: commonValue(cells, (c) => drawnAlignOf(c.id)),
    valign: commonValue(cells, (c) => c.fmt.valign || 'middle'),
    wrap: commonValue(cells, (c) => getTextWrap(c.fmt)),
    fontFamily: commonValue(cells, (c) => c.fmt.fontFamily || FONT_FAMILY_STACK.inter),
    fontSize: commonValue(cells, (c) => c.fmt.fontSize || DEFAULT_FONT_SIZE),
  }
}

export function numberFormatMark(
  ids: readonly string[],
  ownOf: (id: string) => string | undefined,
  engineFormats: Record<string, string | null | undefined>,
): string | null {
  return commonValue(ids, (id) => ownOf(id) || numFmtFromEngine(engineFormats[id], { dates: true }))
}
