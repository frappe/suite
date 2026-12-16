import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { command, openEditor, settle, Sheet, shownIn, type } from '../../sync/editor/test-editors'
import { usePivotIntegration } from './usePivotIntegration.js'
import { useSheetTabs } from './useSheetTabs.js'

vi.mock('frappe-ui', () => ({ toast: { info: vi.fn(), warning: vi.fn() } }))

async function openPivotEditor() {
  const ann = await openEditor(new Sheet(), 'ann')
  await type(ann, { A1: 'Day', B1: 'Amount', A2: 'Mon', B2: '2', A3: 'Tue', B3: '3' }, 'Data')
  await settle()
  const currentSheet = ref('Data')
  const activeCell = ref('A1')
  let returnTo = (_name: string): string | null => null
  const tabs = useSheetTabs({
    names: () => ann.client.sheets,
    run: (kind: string, payload: unknown) => ann.sync.dispatch(command(kind, payload)),
    currentSheet,
    formats: ann.stores.formats,
    getGrid: () => null,
    activeCell,
    showInput: () => {},
    refreshActiveFormat: () => {},
    returnTo: (name: string) => returnTo(name),
  })
  const ui = usePivotIntegration({
    pivot: ann.stores.pivot,
    showPivot: (id: string, table: readonly unknown[][], write: () => void) =>
      ann.sync.showPivot(id, table, write),
    cells: {
      readRange: async (
        sheet: string,
        rect: { r0: number; c0: number; r1: number; c1: number },
      ) => {
        const places = []
        for (let row = rect.r0 + 1; row <= rect.r1 + 1; row++)
          for (let col = rect.c0 + 1; col <= rect.c1 + 1; col++) places.push({ row, col })
        const read = await ann.client.readCells({ sheet, cells: places, what: ['display'] })
        const out: string[][] = []
        for (const { row, col, display } of read.cells)
          (out[row - 1 - rect.r0] ??= [])[col - 1 - rect.c0] = display ?? ''
        return out
      },
      readSheet: async () => ({ inputs: [] }),
      write: () => {},
      clear: () => {},
      addSheet: (name: string) => ann.sync.dispatch(command('addSheet', { name })),
      idle: () => ann.client.idle(),
    },
    sheetNames: () => tabs.sheetNames.value,
    formats: ann.stores.formats,
    currentSheet,
    activeCell,
    renderVersion: ref(0),
    getGrid: () => null,
    contextMenu: { open: false },
    switchSheet: tabs.switchSheet,
    syncNames: tabs.syncNames,
    history: { push: () => void ann.sync.commit() },
    isDirty: ref(false),
    repopulateGrid: () => {},
  })
  returnTo = ui.returnTabFor
  const step = async (which: 'undo' | 'redo') => {
    const result = await ann.sync[which]()
    await settle()
    const sheet = result.done ? result.selection?.sheet : undefined
    if (sheet && sheet !== currentSheet.value) tabs.switchSheet(sheet)
    tabs.syncNames()
  }
  return { ann, ui, currentSheet, step }
}

describe('undo of a new pivot table', { timeout: 20_000 }, () => {
  it('removes its tab and setup and goes back to the tab it was made from; redo brings both back', async () => {
    const { ann, ui, currentSheet, step } = await openPivotEditor()
    await ui.onPivotConfirm({
      sourceSheet: 'Data',
      sourceRange: 'A1:B3',
      hasHeader: true,
      rows: ['Day'],
      cols: [],
      values: [{ field: 'Amount', agg: 'sum' }],
    })
    await settle()
    expect(ann.client.sheets).toEqual(['Main', 'Data', 'Pivot – Day'])
    expect(currentSheet.value).toBe('Pivot – Day')
    const built = await shownIn(ann, 'Pivot – Day')
    expect(built).toMatchObject({ A2: 'Mon', B2: '2', A3: 'Tue', B3: '3' })

    await step('undo')
    expect(ann.client.sheets).toEqual(['Main', 'Data'])
    expect(ann.stores.pivot.list()).toEqual([])
    expect(currentSheet.value).toBe('Data')

    await step('redo')
    expect(ann.client.sheets).toEqual(['Main', 'Data', 'Pivot – Day'])
    expect(ann.stores.pivot.list()).toHaveLength(1)
    expect(currentSheet.value).toBe('Pivot – Day')
    expect(await shownIn(ann, 'Pivot – Day')).toEqual(built)
  })
})
