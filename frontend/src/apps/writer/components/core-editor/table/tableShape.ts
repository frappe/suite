import { type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model'
import { findTable, rowIsHeader, TableMap } from '@tiptap/pm/tables'

export type Axis = 'row' | 'column'

export class TableShape {
  readonly map: TableMap

  constructor(
    readonly node: PMNode,
    readonly start: number,
  ) {
    this.map = TableMap.get(node)
  }

  static around($pos: ResolvedPos): TableShape | null {
    const table = findTable($pos)
    return table && new TableShape(table.node, table.start)
  }

  static at(doc: PMNode, pos: number): TableShape | null {
    if (pos < 0 || pos > doc.content.size) return null
    return TableShape.around(doc.resolve(pos))
  }

  count(axis: Axis) {
    return axis === 'row' ? this.map.height : this.map.width
  }

  cellPos(row: number, column: number) {
    return this.start + this.map.map[row * this.map.width + column]
  }

  cellIndex(pos: number) {
    const rect = this.map.findCell(pos - this.start)
    return { row: rect.top, column: rect.left }
  }

  lineCells(axis: Axis, index: number): number[] {
    const cells = new Set<number>()
    const other: Axis = axis === 'row' ? 'column' : 'row'
    for (let i = 0; i < this.count(other); i++) {
      cells.add(axis === 'row' ? this.cellPos(index, i) : this.cellPos(i, index))
    }
    return [...cells].sort((a, b) => a - b)
  }

  canDuplicate(doc: PMNode, axis: Axis, index: number) {
    const span = axis === 'row' ? 'rowspan' : 'colspan'
    return this.lineCells(axis, index).every((pos) => doc.nodeAt(pos)?.attrs[span] === 1)
  }

  get headerRows() {
    let rows = 0
    while (rows < this.map.height && rowIsHeader(this.map, this.node, rows)) rows++
    return rows
  }
}
