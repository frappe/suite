import { TextSelection } from '@tiptap/pm/state'
import { TableMap } from '@tiptap/pm/tables'

import { activeEditor } from '@/apps/slides/composables/useTextEditor'
import { getCells, seedNewCells, ZWSP } from '@/apps/slides/stores/tiptapSetup'

const selectLastCell = ({ tr }) => {
  const cells = getCells(tr.doc)
  if (!cells.length) return false

  tr.setSelection(TextSelection.create(tr.doc, cells[cells.length - 1].pos + 2))
  return true
}

const getFirstRow = (doc) => {
  const [first] = getCells(doc)
  return first ? doc.resolve(first.pos).parent : null
}

const setEvenColumnWidths = ({ tr }) => {
  const firstRow = getFirstRow(tr.doc)
  if (!firstRow) return false

  const widths = []
  firstRow.forEach((cell) => widths.push(...(cell.attrs.colwidth || [])))
  if (!widths.length || widths.some((width) => !width)) return false

  const even = Math.round(widths.reduce((total, width) => total + width, 0) / widths.length)
  getCells(tr.doc).forEach(({ pos, node }) => {
    tr.setNodeAttribute(pos, 'colwidth', Array(node.attrs.colspan).fill(even))
  })
  return true
}

const resizeTable = (command, times) => {
  if (times < 1 || !activeEditor.value) return

  const caret = activeEditor.value.state.selection.from

  const chain = activeEditor.value.chain()
  for (let index = 0; index < times; index++) chain.command(selectLastCell)[command]()
  chain
    .command(seedNewCells)
    .command(({ tr }) => {
      tr.setSelection(TextSelection.near(tr.doc.resolve(tr.mapping.map(caret))))
      return true
    })
    .run()
}

const dropSeededParagraphs = ({ tr }) => {
  const $cell = tr.selection.$anchorCell
  if (!$cell) return true

  const cell = $cell.nodeAfter
  const blanks = []
  cell.forEach((child, offset) => {
    if (child.textContent === ZWSP)
      blanks.push({ from: $cell.pos + 1 + offset, size: child.nodeSize })
  })

  blanks
    .reverse()
    .slice(0, cell.childCount - 1)
    .forEach(({ from, size }) => tr.delete(from, from + size))

  return true
}

export const mergeCells = () =>
  activeEditor.value?.chain().focus().mergeCells().command(dropSeededParagraphs).run()

export const runTableCommand = (command) =>
  activeEditor.value?.chain().focus()[command]().command(seedNewCells).run()

export const distributeColumns = () =>
  activeEditor.value?.chain().focus().command(setEvenColumnWidths).run()

export const setTableHeaders = ({ row, column }) =>
  activeEditor.value?.commands.command(({ tr }) => {
    const { tableHeader, tableCell } = tr.doc.type.schema.nodes

    tr.doc.descendants((node, pos) => {
      if (node.type.name !== 'table') return

      const map = TableMap.get(node)
      const headers = new Set()
      map.map.forEach((offset, index) => {
        if ((row && index < map.width) || (column && index % map.width === 0)) headers.add(offset)
      })

      new Set(map.map).forEach((offset) => {
        const cell = tr.doc.nodeAt(pos + 1 + offset)
        const type = headers.has(offset) ? tableHeader : tableCell
        if (cell.type !== type) tr.setNodeMarkup(pos + 1 + offset, type, cell.attrs)
      })

      return false
    })

    return true
  })

export const setRowCount = (count, current) =>
  count > current
    ? resizeTable('addRowAfter', count - current)
    : resizeTable('deleteRow', current - count)

export const setColumnCount = (count, current) =>
  count > current
    ? resizeTable('addColumnAfter', count - current)
    : resizeTable('deleteColumn', current - count)
