import type { Cell, IndexMap, SelMode, ViewSnapshot } from '../core/view-model.js'
import type { SparkSpec } from '../engine/sparkline.js'
import type { CellPos } from '../engine/types.js'
import type { ValidationRule } from '../engine/validation.js'
import type { SelRange } from './selection.js'

export type CellValue = string | number | boolean | null | undefined

export interface BorderSpec {
  style?: 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted' | string
  color?: string
}

export interface CellFormat {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strikethrough?: boolean
  fontSize?: number
  fontFamily?: string
  align?: string
  valign?: string
  color?: string
  backgroundColor?: string
  bg?: string
  textWrap?: string
  wrapText?: boolean
  hyperlink?: string
  borderTop?: BorderSpec
  borderBottom?: BorderSpec
  borderLeft?: BorderSpec
  borderRight?: BorderSpec
}

export interface DataBar {
  value?: number
  negative?: boolean
  negativeColor?: string
  color?: string
}

export interface CondIcon {
  shape: string
  color?: string
}

export interface CondFormat extends CellFormat {
  dataBar?: DataBar
  icon?: CondIcon
}

export interface MergeInfo {
  rowSpan: number
  colSpan: number
}

export interface CellBlock {
  r0: number
  c0: number
  r1: number
  c1: number
}

export interface DropdownPos {
  x: number
  y: number
  w: number
}

export interface LinkHover {
  r: number
  c: number
  id: string
  url: string
}

export interface CellProvider {
  getDisplay?(id: string): CellValue
  getEditValue?(id: string): CellValue
  getCellIds?(): string[]
  getUsedKeys?(): Float64Array
  readDisplays?(ids: readonly string[]): Promise<ReadonlyMap<string, CellValue> | null>
  getStyle?(id: string): CellFormat | null | undefined
  isNumber?(id: string): boolean | undefined
  hasFinalValue?(id: string): boolean
  getMergeInfo?(id: string): MergeInfo | null | undefined
  isSlave?(id: string): boolean
  getMasterId?(id: string): string | null | undefined
  getComment?(id: string): boolean | null | undefined
  getValidation?(id: string): ValidationRule | null | undefined
  getCondFormat?(id: string, value: CellValue): CondFormat | null | undefined
  getSparkline?(id: string): SparkSpec | null | undefined
  getRightInset?(id: string): number
  isCellEditable?(r: number, c: number): boolean
  hidesGridlines?(): boolean
}

export type CellEditPlace = 'tools' | 'popup' | null

export interface GridHost {
  onSelect?(label: string): void
  onInput?(id: string, value: string): void
  onCommit?(id: string, value: string, isTypedOver?: boolean): void
  onCancel?(id: string): void
  onBatchCommit?(cells: { id: string; value: string }[]): void
  onFill?(src: CellBlock, total: SelRange, opts: { withModifier: boolean }): void
  onBlockedEdit?(): void
  cellEditPlace?(next: Element, held: boolean): CellEditPlace
  onHyperlinkClick?(url: string): void
  onLinkHover?(info: LinkHover | null): void
  onDropdownClick?(id: string, rule: ValidationRule, pos: DropdownPos): void
  onCheckboxToggle?(id: string): void
  onPivotDrill?(r: number, c: number): boolean | undefined
  onResizeEnd?(): void
  onColMove?(fromCol: number, toCol: number, count: number): void
  onRowMove?(fromRow: number, toRow: number, count: number): void

  canEdit?(): boolean
  canResize?(): boolean
  getSheetNames?(): string[]
  getCurrentSheet?(): string
  getEditingHomeSheet?(): string | null | undefined
}

export interface GridOptions {
  cells?: CellProvider
  host?: GridHost
  lazyValues?: boolean
  onMac?: () => boolean
}

export interface PxRect {
  x: number
  y: number
  width: number
  height: number
}

export interface RowHeightChange {
  before: { [row: number]: number }
  after: { [row: number]: number }
}

export interface Grid {
  resize(w: number, h: number): void
  render(): void
  scheduleRender(): void
  setCell(id: string, value: CellValue): void
  batchSetCells(map: { [id: string]: CellValue }): void
  clearAll(opts?: { keepEdit?: boolean }): void
  getCell(id: string): CellValue
  getActiveCell(): string
  getDrawnAlign(id: string): string
  isEditingFormula(): boolean
  isEditing(): boolean
  readonly editorElement: HTMLTextAreaElement
  refreshEditor(): void
  retype(text: string): void
  enterText(text: string): void
  getSelection(): SelRange
  setSelection(range?: Partial<SelRange>): void
  getPreMousedownSel(): SelRange | null
  moveTo(r: number, c: number): void
  reveal(r: number, c: number): void
  openAt(topLeft: Cell, active?: Cell | null): void
  getVisible(): CellBlock
  showTopLeft(r: number, c: number): void

  getColWidth(c: number): number
  setColWidth(c: number, w: number): void
  getRowHeight(r: number): number
  setRowHeight(r: number, h: number): void
  shiftRowHeights(atRow: number, delta: number): void
  shiftColWidths(atCol: number, delta: number): void
  remapColsMeta(mapCol: IndexMap): void
  remapRowsMeta(mapRow: IndexMap): void
  getHitRegion(
    ex: number,
    ey: number,
  ): { headerCol: number | null; headerRow: number | null; cell: Cell | null }

  setFreeze(rows: number, cols: number): void
  setHiddenRows(rows: Iterable<number>): void
  setHiddenCols(cols: Iterable<number>): void
  setFilterHiddenRows(rows: Iterable<number>): void
  getHiddenRows(): Set<number>
  getHiddenCols(): Set<number>

  getColumnHeaderRects(): { c: number; x: number; width: number }[]
  getRow0Rect(): { y: number; height: number }
  getRowRect(r: number): { y: number; height: number }
  getCellRect(r: number, c: number): PxRect
  getViewportSize(): { w: number; h: number }
  onRender(cb: () => void): () => void

  setMarchingAnts(rect: Partial<CellBlock> | null | undefined): void
  setFilterRange(rect: CellBlock | null): void
  setDiffOverlay(diffBySheet: { [sheet: string]: { [id: string]: boolean } } | null): void
  setActiveDiffSheet(sheet: string | null): void

  autoFitCol(c: number, last?: number, opts?: { dataInSelection?: boolean }): Promise<void>
  autoFitRow(r: number, last?: number, opts?: { dataInSelection?: boolean }): Promise<void>
  refitRows(r0: number, r1: number): Promise<void>
  fitWrappedRows(changedCells?: readonly CellPos[]): Promise<boolean>
  holdRefits(): (step: 'undo' | 'redo' | null) => void
  refitRowsFor(writes: { [id: string]: CellValue }): RowHeightChange | null

  expandRows(by?: number): void
  expandCols(by?: number): void
  getTotalRows(): number
  getTotalCols(): number
  isNearBottom(threshold?: number): boolean
  setZoom(z: number): void
  getZoom(): number

  viewSnapshot(): ViewSnapshot
  viewRestore(
    snap: Partial<ViewSnapshot> | null | undefined,
    opts?: { sameSheet?: boolean; keepFits?: boolean; keepFilter?: boolean },
  ): void
  setLazyValues(on: boolean): void
  isLazyValues(): boolean
  destroy(): void
}

export type { Cell, IndexMap, SelMode, SelRange, SparkSpec, ValidationRule, ViewSnapshot }
