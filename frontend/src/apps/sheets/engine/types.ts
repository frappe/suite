export interface Rect {
  r0: number
  c0: number
  r1: number
  c1: number
}

export interface CellPort {
  read(
    sheet: string,
    rect: Rect,
    opts?: { numFmts?: boolean },
  ): Promise<{ inputs: string[][]; displays: string[][]; numFmts?: string[][] }>
  write(sheet: string, map: Record<string, string>): unknown
}

export interface SheetFormulas {
  sheet: string
  cells: { row: number; col: number; input: string }[]
}

export interface CellPos {
  row: number
  col: number
}

export type SheetRect = Rect & { sheet: string }
export type SheetCell = CellPos & { sheet: string }

export interface SortRequest {
  sheet: string
  rect: Rect
  col: number
  dir: 'asc' | 'desc'
}

export interface CopiedArea {
  rect: Rect
  inputs: string[][]
}

export type IndexMap = (index: number) => number | null | undefined
