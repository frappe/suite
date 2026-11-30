import { getDocFromHTML } from './helpers'

const getColumnWidths = (cell: Element) =>
  (cell.getAttribute('colwidth') || '').split(',').map((width) => parseInt(width, 10))

const getFirstRow = (content: string) => getDocFromHTML(content || '').body.querySelector('tr')

export const getTableWidth = (content: string) => {
  const firstRow = getFirstRow(content)
  if (!firstRow) return null

  const widths = Array.from(firstRow.children).flatMap(getColumnWidths)
  if (!widths.length || widths.some((width) => !width)) return null

  return widths.reduce((total, width) => total + width, 0)
}

const countColumns = (row: Element) =>
  Array.from(row.children).reduce(
    (total, cell) => total + (parseInt(cell.getAttribute('colspan') || '', 10) || 1),
    0,
  )

export const getMinTableWidth = (content: string, cellMinWidth = 25) => {
  const firstRow = getFirstRow(content)
  return firstRow ? countColumns(firstRow) * cellMinWidth : 0
}

const getRows = (content: string) =>
  Array.from(getDocFromHTML(content || '').body.querySelectorAll('tr'))

const readSize = (rows: Element[]) => ({
  rows: rows.length,
  columns: rows[0] ? countColumns(rows[0]) : 0,
})

const isCellFilled = (cell: Element) => !!cell.textContent?.replace(/\u200b/g, '').trim()

const readMinSize = (rows: Element[]) => {
  const size = { rows: 1, columns: 1 }

  rows.forEach((row, index) => {
    let column = 0
    Array.from(row.children).forEach((cell) => {
      column += parseInt(cell.getAttribute('colspan') || '', 10) || 1
      if (!isCellFilled(cell)) return
      size.rows = Math.max(size.rows, index + 1)
      size.columns = Math.max(size.columns, column)
    })
  })

  return size
}

const isHeaderCell = (cell: Element | null) => cell?.tagName === 'TH'

const getFirstColumnCells = (rows: Element[]) => {
  const cells: Element[] = []
  let covered = 0

  rows.forEach((row) => {
    if (covered > 0) {
      covered -= 1
      return
    }

    const cell = row.firstElementChild
    if (!cell) return

    cells.push(cell)
    covered = (parseInt(cell.getAttribute('rowspan') || '', 10) || 1) - 1
  })

  return cells
}

const readHeaders = (rows: Element[]) => {
  const firstRowCells = Array.from(rows[0]?.children || [])
  const firstColumnCells = getFirstColumnCells(rows)

  const row = firstRowCells.length > 0 && firstRowCells.every(isHeaderCell)
  const column = firstColumnCells.length > 0 && firstColumnCells.every(isHeaderCell)

  if (row && column) {
    if (rows.length === 1) return { row: true, column: false }
    if (countColumns(rows[0]) === 1) return { row: false, column: true }
  }

  return { row, column }
}

export const getTableSize = (content: string) => readSize(getRows(content))

export const getTableInfo = (content: string) => {
  const rows = getRows(content)

  return { size: readSize(rows), minSize: readMinSize(rows), headers: readHeaders(rows) }
}

const setColgroup = (table: HTMLTableElement, widths: number[]) => {
  const colgroup =
    table.querySelector('colgroup') ||
    table.insertBefore(table.ownerDocument.createElement('colgroup'), table.firstChild)

  colgroup.replaceChildren(
    ...widths.map((width) => {
      const col = table.ownerDocument.createElement('col')
      col.style.width = `${width}px`
      return col
    }),
  )
}

export const shareTableWidth = (total: number, ratios: number[], cellMinWidth = 25) => {
  const sum = ratios.reduce((a, b) => a + b, 0)
  return ratios.map((ratio) => Math.max(cellMinWidth, Math.round((total * ratio) / sum)))
}

export const rescaleColumnWidths = (content: string, ratio: number, cellMinWidth = 25) => {
  if (!Number.isFinite(ratio) || ratio <= 0) return null

  const doc = getDocFromHTML(content || '')
  const table = doc.body.querySelector('table')
  const firstRow = table?.querySelector('tr')
  if (!table || !firstRow) return null

  const columnWidths = Array.from(firstRow.children).flatMap(getColumnWidths)
  if (!columnWidths.length || columnWidths.some((width) => !width)) return null

  const scale = (width: number) => Math.max(cellMinWidth, Math.round(width * ratio))

  table.querySelectorAll('[colwidth]').forEach((cell) => {
    cell.setAttribute('colwidth', getColumnWidths(cell).map(scale).join(','))
  })

  const scaledWidths = columnWidths.map(scale)
  setColgroup(table, scaledWidths)

  table.style.width = `${scaledWidths.reduce((total, width) => total + width, 0)}px`
  table.style.minWidth = ''

  return { content: doc.body.innerHTML, width: parseFloat(table.style.width) }
}

export const frameResizeAttribute = 'data-frame-resizing'

const readRenderedColumns = (table: HTMLTableElement) => {
  const row = table.querySelector('tr')
  if (!row) return null

  const cols = Array.from(table.querySelectorAll('col'))
  const widths = Array.from(row.children).flatMap(getColumnWidths)
  if (!widths.length || widths.length !== cols.length) return null
  if (widths.some((width) => !width)) return null

  return { cols, widths, total: widths.reduce((sum, width) => sum + width, 0) }
}

export const stretchColumnsToFrame = (table: HTMLTableElement) => {
  const columns = readRenderedColumns(table)
  if (!columns) return

  table.style.width = '100%'
  columns.cols.forEach((col, index) => {
    col.style.width = `${(columns.widths[index] / columns.total) * 100}%`
  })
}

export const restoreColumnWidths = (table: HTMLTableElement) => {
  const columns = readRenderedColumns(table)
  if (!columns) return

  table.style.width = `${columns.total}px`
  columns.cols.forEach((col, index) => {
    col.style.width = `${columns.widths[index]}px`
  })
}
