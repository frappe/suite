import { expect, vi } from 'vitest'
import { ref } from 'vue'

import { useWorkbook } from '../../components/SheetEditor/useWorkbook.js'
import { createClipboard } from '../../engine/clipboard'
import { createNamedRanges } from '../../engine/named-ranges'
import { createSortFilter } from '../../engine/sortFilter'
import type { Rect } from '../../engine/types'
import { cellId } from '../../utils/cells'
import { applyNumberFmt } from '../../utils/format-number'
import type { DateOrder } from '../steps'
import { openEditor, type Editor, type Sheet } from './test-editors'

export const MAIN = 'Main'

async function readUsed(editor: Editor, dayFirst: boolean) {
  const { cells } = await editor.client.usedCells({ sheet: MAIN })
  const places = []
  for (let i = 0; i < cells.length; i += 2)
    places.push({ row: cells[i] ?? 0, col: cells[i + 1] ?? 0 })
  const read = await editor.client.readCells({
    sheet: MAIN,
    cells: places,
    what: ['input', 'display'],
    dayFirst,
  })
  return read.cells.map(({ row, col, input, display }) => ({
    id: cellId(row - 1, col - 1),
    input: input ?? '',
    display: display ?? '',
  }))
}

export async function stored(editor: Editor): Promise<Record<string, string>> {
  const cells = await readUsed(editor, false)
  return Object.fromEntries(cells.map(({ id, input }) => [id, input]))
}

export async function seen(editor: Editor): Promise<Record<string, string>> {
  const { isDayFirst } = editor.sync
  const cells = await readUsed(editor, isDayFirst)
  const look = (id: string) => editor.stores.formats.get(id, MAIN).numberFormat
  return Object.fromEntries(
    cells.map(({ id, display }) => [id, applyNumberFmt(display, look(id), isDayFirst)]),
  )
}

export async function openBook(sheet: Sheet, user: string, order: DateOrder = 'dmy') {
  let opened: Editor | null = null
  const names = createNamedRanges()
  const book = useWorkbook({
    currentSheet: ref(MAIN),
    namedRanges: () => opened?.stores.namedRanges ?? names,
    getGrid: () => null,
    sheetNames: () => opened?.client.sheets ?? [MAIN],
    syncNames: () => {},
    onVersion: () => {},
    onUsedExtent: () => {},
    onCrash: () => {},
    numberFormatOf: (id: string, sn: string) => opened?.stores.formats.get(id, sn).numberFormat,
    setNumberFormat: (id: string, sn: string, numberFormat: string) =>
      opened?.stores.formats.set(id, { numberFormat }, sn),
    isDayFirst: () => opened?.sync.isDayFirst ?? order === 'dmy',
  })
  const editor = await openEditor(sheet, user, order, async (port) => {
    await book.startEngine(null, port)
    const client = book.engineClient()
    if (!client) throw new Error('the engine did not start')
    return client
  })
  opened = editor
  book.setRoute(
    (cmd: unknown) => editor.sync.dispatch(cmd),
    (name: string) => editor.sync.typedInputs(name),
  )
  book.refreshShown()
  const { sync, stores } = editor
  const isDayFirst = () => sync.isDayFirst

  const type = async (cells: Record<string, string>, isTypedOver = false) => {
    await editor.client.idle()
    for (const id of Object.keys(cells))
      await vi.waitFor(() => expect(book.inputAt(id, MAIN)).toBeDefined())
    await book.typeInputs(MAIN, cells, isTypedOver)
    await sync.commit()
  }

  const column = async (count: number) => {
    const read = await book.readRect(MAIN, { r0: 0, c0: 0, r1: count - 1, c1: 0 })
    return { inputs: read.inputs.flat(), shown: read.displays.flat() }
  }

  const setDayFirst = (isOn: boolean) => {
    sync.setDayFirst(isOn)
    book.refreshShown()
  }

  const clipboard = () =>
    createClipboard({
      cells: {
        read: book.readRect,
        write: book.writeInputs,
        overwrite: book.overwriteInputs,
        formulas: book.readFormulas,
        copy: (area) => sync.server?.copy(area),
        copied: async () => (await sync.server?.copied()) ?? null,
        move: (from, to) => sync.server?.moveCells(from, to) ?? false,
      },
      getCurrentSheet: () => MAIN,
      formats: stores.formats,
      isDayFirst,
      hasTypedFormat: (id: string, sn: string) => book.hasTypedFormat(id, sn),
    })

  const sortFilter = () =>
    createSortFilter(
      {
        read: book.readRect,
        write: book.writeInputs,
        sort: (request) => sync.server?.sort(request) ?? false,
      },
      isDayFirst,
    )

  const rect = (r0: number, c0: number, r1 = r0, c1 = c0): Rect => ({ r0, c0, r1, c1 })

  return {
    ...editor,
    editor,
    book,
    type,
    column,
    setDayFirst,
    clipboard,
    sortFilter,
    rect,
    isDayFirst,
  }
}

export type Book = Awaited<ReturnType<typeof openBook>>
