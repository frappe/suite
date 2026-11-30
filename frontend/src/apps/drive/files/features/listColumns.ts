import type { FilesColumn } from './presentation'

export const LIST_COLUMNS = [
  'access',
  'kind',
  'owner',
  'size',
  'modified',
] as const satisfies readonly FilesColumn[]

export const FITTED_WIDTHS: Record<Exclude<FilesColumn, MeasuredColumn>, number> = {
  size: 72,
  modified: 96,
}

export const MEASURED_COLUMNS = {
  access: { beside: 16 + 6, min: 80, max: 160 },
  kind: { beside: 0, min: 56, max: 112 },
  owner: { beside: 16 + 8, min: 96, max: 160 },
} as const

export type MeasuredColumn = keyof typeof MEASURED_COLUMNS

export function isMeasuredColumn(column: FilesColumn): column is MeasuredColumn {
  return column in MEASURED_COLUMNS
}

export const WIDE_ONLY: ReadonlySet<FilesColumn> = new Set(['access', 'owner', 'modified', 'kind'])

const COLUMN_GAP = 24

const DROP_RANK: Record<FilesColumn, number> = {
  kind: 0,
  size: 1,
  owner: 2,
  access: 3,
  modified: 4,
}

const NAME_MIN_WIDTH = 240
const MENU_WIDTH = 40

export function fitColumns(
  columns: readonly FilesColumn[],
  room: number,
  widthOf: (column: FilesColumn) => number,
): FilesColumn[] {
  let shown = [...columns]
  const needed = () =>
    NAME_MIN_WIDTH +
    MENU_WIDTH +
    shown.reduce((sum, column) => sum + widthOf(column), 0) +
    (shown.length + 1) * COLUMN_GAP
  for (const column of [...columns].sort((a, b) => DROP_RANK[a] - DROP_RANK[b])) {
    if (needed() <= room) break
    shown = shown.filter((item) => item !== column)
  }
  return shown
}

export function measuredWidth(column: MeasuredColumn, labelWidths: readonly number[]): number {
  const { beside, min, max } = MEASURED_COLUMNS[column]
  const widest = Math.ceil(Math.max(0, ...labelWidths) + beside)
  return Math.min(max, Math.max(min, widest))
}
