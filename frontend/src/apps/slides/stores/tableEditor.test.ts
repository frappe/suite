import { AllSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, type Ref } from 'vue'

vi.mock('@/apps/slides/utils/mediaUploads', () => ({ getAttachmentUrl: () => '' }))
vi.mock('@/apps/slides/router', () => ({ router: { replace: () => Promise.resolve() } }))

const {
  getEmptyTableCells,
  getInitialTableContent,
  activeElementIds,
  focusElementId,
  setEditableState,
} = await import('./element')
const { slides: storeSlides, slideIndex } = await import('./slide')
const slides = fromAny<
  Ref<(Record<string, unknown> & { elements: Record<string, unknown>[] })[]>,
  unknown
>(storeSlides)
const { hasTableNode, ZWSP } = await import('./tiptapSetup')
const { useTextEditor } = await import('@/apps/slides/composables/useTextEditor')
const { useCommandHistory } = await import('@/apps/slides/composables/useCommandHistory')
const { actionOrder, actions, setCommandHistory } = await import('./historyMeta')
const { setRowCount } = await import('@/apps/slides/utils/tableStructure')
const { getTableWidth } = await import('@/apps/slides/utils/tableWidths')

const { activeEditor, initTextEditor } = useTextEditor()

const filled =
  '<table><tbody><tr><td><p>one</p></td><td><p>two</p></td></tr><tr><td><p>three</p></td><td><p>four</p></td></tr></tbody></table>'

const seeded = (rows = 2, columns = 2) =>
  getInitialTableContent(getEmptyTableCells(rows, columns), Array(columns).fill(150), {
    fontFamily: 'Inter',
    fontSize: 18,
  })

const bareTable = (rows: number, columns: number) =>
  `<table><tbody>${`<tr>${'<td><p>x</p></td>'.repeat(columns)}</tr>`.repeat(rows)}</tbody></table>`

const cellPositions = () => {
  const positions: number[] = []
  activeEditor.value!.state.doc.descendants((node: any, pos: number) => {
    if (['tableCell', 'tableHeader'].includes(node.type.name)) positions.push(pos)
  })
  return positions
}

const caretInCell = (index = 0) => {
  const pos = cellPositions().at(index)! + 2
  activeEditor.value!.commands.setTextSelection(pos)
  return pos
}

const selectCells = (from: number, to: number) => {
  const { view } = activeEditor.value!
  view.dispatch(view.state.tr.setSelection(CellSelection.create(view.state.doc, from, to)))
}

const pressKey = (key: string) =>
  activeEditor.value!.view.someProp('handleKeyDown', (handler: any) =>
    handler(activeEditor.value!.view, new KeyboardEvent('keydown', { key })),
  )

const typedText = () => activeEditor.value!.state.doc.textContent.replaceAll(ZWSP, '')

const mountTable = async (content: string, editable = true) => {
  slides.value = [{ clientId: 'c1', elements: [{ id: '1', type: 'table', content }] }]
  slideIndex.value = 0
  activeElementIds.value = ['1']
  focusElementId.value = editable ? '1' : null
  await nextTick()

  initTextEditor(1, content, editable)
  await nextTick()
}

beforeEach(async () => {
  activeElementIds.value = []
  focusElementId.value = null
  await nextTick()
})

afterEach(() => {
  activeEditor.value?.destroy()
  activeEditor.value = null
})

describe('how the editor draws a table', () => {
  it('renders no wrapper element around it', () => {
    initTextEditor('t1', filled, true)

    expect(activeEditor.value!.view.dom.querySelector('.tableWrapper')).toBe(null)
    expect(activeEditor.value!.view.dom.querySelector('table')?.parentElement).toBe(
      activeEditor.value!.view.dom,
    )
  })
})

describe('where Tab leaves the caret', () => {
  it('collapses to a caret in a cell that has not been typed in', async () => {
    await mountTable(seeded())
    caretInCell()

    activeEditor.value!.commands.goToNextCell()

    expect(activeEditor.value!.state.selection.empty).toBe(true)
  })

  it('still selects the contents of a cell that has text', async () => {
    await mountTable(filled)
    caretInCell()

    activeEditor.value!.commands.goToNextCell()

    const { from, to } = activeEditor.value!.state.selection
    expect(activeEditor.value!.state.doc.textBetween(from, to)).toBe('two')
  })

  it('seeds the row it appends at the last cell', async () => {
    await mountTable(seeded())
    caretInCell(-1)

    pressKey('Tab')

    const html = activeEditor.value!.getHTML()
    expect(html.match(/text-align: left/g)).toHaveLength(6)
    expect(html.match(/font-size: 18px/g)).toHaveLength(6)
  })

  it('leaves a selection the user drew across two lines alone', async () => {
    await mountTable(
      `<table><tbody><tr><td><p>abc</p><p>${ZWSP}</p></td><td><p>two</p></td></tr></tbody></table>`,
    )
    const cell = caretInCell()

    activeEditor.value!.commands.setTextSelection({ from: cell + 3, to: cell + 6 })

    expect(activeEditor.value!.state.selection.empty).toBe(false)
  })
})

describe('where undo leaves the caret', () => {
  it('keeps it where it was after undoing a run of typing', async () => {
    const history = useCommandHistory(slides, { actionOrder, actions })
    setCommandHistory(history)

    await mountTable(filled)
    const endOfFirstCell = caretInCell() + 'one'.length
    activeEditor.value!.commands.setTextSelection(endOfFirstCell)

    activeEditor.value!.commands.insertContent('ABCDEFGHIJ')
    await nextTick()

    await history.undo()
    await nextTick()
    await nextTick()

    expect(activeEditor.value!.state.selection.from).toBe(endOfFirstCell)
  })

  it('keeps it there when the undo lands on an element nobody is editing', async () => {
    await mountTable(filled, false)
    const pos = caretInCell()

    slides.value[0].elements[0].content = filled.replace('one', 'edited')
    await nextTick()

    setEditableState()

    expect(activeEditor.value!.state.selection.from).toBe(pos)
  })

  it('leaves a position a caret can actually sit in when cells were selected', async () => {
    await mountTable(filled)
    const cells = cellPositions()
    selectCells(cells[0], cells.at(-1)!)

    slides.value[0].elements[0].content = filled.replace('one', 'edited')
    await nextTick()

    expect(activeEditor.value!.state.selection.$from.parent.inlineContent).toBe(true)
  })

  it('puts the same table back on redo', async () => {
    const history = useCommandHistory(slides, { actionOrder, actions })
    setCommandHistory(history)

    await mountTable(filled)
    caretInCell()

    activeEditor.value!.commands.insertContent('XYZ')
    await nextTick()
    const edited = activeEditor.value!.getHTML()

    await history.undo()
    await nextTick()
    await nextTick()
    await history.redo()
    await nextTick()
    await nextTick()

    expect(activeEditor.value!.getHTML()).toBe(edited)
  })

  it('puts it back in the cell the panel borrowed it from', async () => {
    await mountTable(filled)
    const pos = caretInCell()

    setRowCount(3, 2)

    expect(activeEditor.value!.state.selection.from).toBe(pos)
  })
})

describe('backspace over a whole table', () => {
  it('empties the cells and leaves the table standing', () => {
    initTextEditor('t1', filled, true)
    const cells = cellPositions()
    selectCells(cells[0], cells.at(-1)!)

    pressKey('Backspace')

    expect(hasTableNode(activeEditor.value!.state.doc)).toBe(true)
    expect(typedText()).toBe('')
  })

  it('empties the cells when the whole document is selected instead', () => {
    initTextEditor('t2', filled, true)
    const { view } = activeEditor.value!
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))

    pressKey('Backspace')

    expect(hasTableNode(activeEditor.value!.state.doc)).toBe(true)
    expect(typedText()).toBe('')
  })

  it('still empties just the cells that are selected', () => {
    initTextEditor('t3', filled, true)
    const cells = cellPositions()
    selectCells(cells[0], cells[1])

    pressKey('Backspace')

    expect(typedText()).toBe('threefour')
  })

  it('leaves the cells something for their styles to sit on', () => {
    initTextEditor('t4', seeded(), true)
    const cells = cellPositions()
    selectCells(cells[0], cells.at(-1)!)

    pressKey('Backspace')

    expect(typedText()).toBe('')
    expect(activeEditor.value!.getHTML().match(/font-size: 18px/g)).toHaveLength(4)
  })
})

describe('what the table can still say about its own width', () => {
  it('stays measurable after a paste grows it by a column', () => {
    initTextEditor('t1', seeded(), true)
    caretInCell(2)

    activeEditor.value!.view.pasteHTML(bareTable(1, 3), fromPartial<ClipboardEvent>({}))

    expect(getTableWidth(activeEditor.value!.getHTML())).toBe(450)
  })

  it('stays measurable after tab appends a row at the last cell', () => {
    initTextEditor('t2', seeded(), true)
    caretInCell(-1)

    activeEditor.value!.commands.addRowAfter()

    const html = activeEditor.value!.getHTML()
    expect(getTableWidth(html)).toBe(300)
    expect(html.match(/colwidth="150"/g)).toHaveLength(6)
  })

  it('invents no widths for a table that states none', () => {
    initTextEditor('t3', bareTable(1, 2), true)

    activeEditor.value!.commands.addRowAfter()

    expect(activeEditor.value!.getHTML()).not.toContain('colwidth')
  })

  it('leaves the other columns alone when one of them is dragged', () => {
    initTextEditor('t4', bareTable(2, 3), true)
    const cells = cellPositions()

    const { view } = activeEditor.value!
    const tr = view.state.tr
    ;[cells[1], cells[4]].forEach((pos) => tr.setNodeAttribute(pos, 'colwidth', [400]))
    view.dispatch(tr)

    expect(activeEditor.value!.getHTML().match(/colwidth="400"/g)).toHaveLength(2)
    expect(getTableWidth(activeEditor.value!.getHTML())).toBe(null)
  })
})
