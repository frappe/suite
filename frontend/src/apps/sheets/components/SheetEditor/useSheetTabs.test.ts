import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { useSheetTabs } from './useSheetTabs.js'

function setup(
  initial = ['Sheet1'],
  grid: Record<string, unknown> | null = null,
  settled?: () => Promise<void>,
) {
  const list = [...initial]
  const sent: Array<[string, Record<string, unknown>]> = []
  const run = (type: string, payload: Record<string, unknown>) => sent.push([type, payload])
  const currentSheet = ref(initial[0])
  const activeCell = ref('C3')
  const showInput = vi.fn()
  const tabs = useSheetTabs({
    names: () => [...list],
    run,
    currentSheet,
    formats: null,
    getGrid: () => grid,
    activeCell,
    showInput,
    refreshActiveFormat: () => {},
    settled,
  })
  return { tabs, list, sent, currentSheet, activeCell, showInput }
}

describe('sheet tabs', () => {
  it('adds a sheet with the next free name and opens it', () => {
    const { tabs, sent, currentSheet, activeCell, showInput } = setup(['Sheet1', 'Sheet2'])
    tabs.renameSheet('Sheet2', 'Data')
    sent.length = 0
    expect(tabs.addSheet()).toBe('Sheet3')
    expect(sent).toEqual([['addSheet', { name: 'Sheet3' }]])
    expect(tabs.sheetNames.value).toEqual(['Sheet1', 'Data', 'Sheet3'])
    expect(currentSheet.value).toBe('Sheet3')
    expect(activeCell.value).toBe('A1')
    expect(showInput).toHaveBeenCalledWith('A1')
  })

  it('skips a name that is taken', () => {
    const { tabs } = setup(['Sheet1', 'Sheet2', 'Sheet4'])
    expect(tabs.addSheet()).toBe('Sheet5')
  })

  it('renames the open sheet, and refuses a name in use', () => {
    const { tabs, sent, currentSheet } = setup(['Sheet1', 'Sheet2'])
    expect(tabs.renameSheet('Sheet1', 'Sheet2')).toBe(false)
    expect(tabs.renameSheet('Sheet1', '  Totals ')).toBe(true)
    expect(sent).toEqual([['renameSheet', { sheet: 'Sheet1', name: 'Totals' }]])
    expect(currentSheet.value).toBe('Totals')
  })

  it('duplicates next to the source under a free name', () => {
    const { tabs, sent } = setup(['A', 'A copy', 'B'])
    expect(tabs.duplicateSheet('A')).toBe('A copy 2')
    expect(sent).toEqual([['duplicateSheet', { sheet: 'A', name: 'A copy 2' }]])
    expect(tabs.sheetNames.value).toEqual(['A', 'A copy 2', 'A copy', 'B'])
  })

  it('deletes a sheet and opens the first when it was open, but never the last one', () => {
    const { tabs, sent, currentSheet } = setup(['A', 'B'])
    tabs.switchSheet('B')
    expect(tabs.deleteSheet('B')).toBe(true)
    expect(sent).toEqual([['deleteSheet', { sheet: 'B' }]])
    expect(currentSheet.value).toBe('A')
    expect(tabs.deleteSheet('A')).toBe(false)
  })

  it('reorders with one move per tab out of place', () => {
    const { tabs, sent } = setup(['A', 'B', 'C'])
    tabs.reorderSheets(['C', 'A', 'B'])
    expect(sent).toEqual([['moveSheet', { sheet: 'C', index: 0 }]])
    expect(tabs.sheetNames.value).toEqual(['C', 'A', 'B'])
  })

  it("takes IronCalc's list, and leaves a tab that no longer exists", () => {
    const { tabs, list, currentSheet } = setup(['A', 'B'])
    tabs.switchSheet('B')
    list.splice(1, 1, 'Renamed')
    tabs.syncNames()
    expect(tabs.sheetNames.value).toEqual(['A', 'Renamed'])
    expect(currentSheet.value).toBe('A')
  })

  it('stays on a sheet it just added while IronCalc still answers from before the add', async () => {
    let settle = () => {}
    const settled = () => new Promise<void>((resolve) => (settle = resolve))
    const { tabs, list, currentSheet } = setup(['Sheet1'], null, settled)
    expect(tabs.addSheet()).toBe('Sheet2')
    tabs.syncNames()
    expect(currentSheet.value).toBe('Sheet2')
    expect(tabs.sheetNames.value).toEqual(['Sheet1', 'Sheet2'])
    list.push('Sheet2')
    settle()
    await new Promise((resolve) => setTimeout(resolve))
    expect(currentSheet.value).toBe('Sheet2')
    expect(tabs.sheetNames.value).toEqual(['Sheet1', 'Sheet2'])
  })

  it('leaves a sheet it added once IronCalc has settled without it', async () => {
    const { tabs, currentSheet } = setup(['Sheet1'], null, () => Promise.resolve())
    tabs.addSheet()
    await new Promise((resolve) => setTimeout(resolve))
    expect(currentSheet.value).toBe('Sheet1')
    expect(tabs.sheetNames.value).toEqual(['Sheet1'])
  })

  it('stays on a copy it just made while IronCalc still answers from before the duplicate', async () => {
    let settle = () => {}
    const settled = () => new Promise<void>((resolve) => (settle = resolve))
    const { tabs, list, currentSheet } = setup(['Sheet1', 'Sheet2'], null, settled)
    expect(tabs.duplicateSheet('Sheet1')).toBe('Sheet1 copy')
    tabs.syncNames()
    expect(currentSheet.value).toBe('Sheet1 copy')
    expect(tabs.sheetNames.value).toEqual(['Sheet1', 'Sheet1 copy', 'Sheet2'])
    list.splice(1, 0, 'Sheet1 copy')
    settle()
    await new Promise((resolve) => setTimeout(resolve))
    expect(currentSheet.value).toBe('Sheet1 copy')
    expect(tabs.sheetNames.value).toEqual(['Sheet1', 'Sheet1 copy', 'Sheet2'])
  })

  it('keeps the open sheet renamed while IronCalc still answers from before the rename', async () => {
    let settle = () => {}
    const settled = () => new Promise<void>((resolve) => (settle = resolve))
    const { tabs, list, currentSheet } = setup(['Sheet1', 'Sheet2'], null, settled)
    tabs.switchSheet('Sheet2')
    expect(tabs.renameSheet('Sheet2', 'Totals')).toBe(true)
    tabs.syncNames()
    expect(currentSheet.value).toBe('Totals')
    expect(tabs.sheetNames.value).toEqual(['Sheet1', 'Totals'])
    list.splice(1, 1, 'Totals')
    settle()
    await new Promise((resolve) => setTimeout(resolve))
    expect(currentSheet.value).toBe('Totals')
    expect(tabs.sheetNames.value).toEqual(['Sheet1', 'Totals'])
  })

  it('leaves a copy it made once IronCalc has settled without it', async () => {
    const { tabs, currentSheet } = setup(['Sheet1', 'Sheet2'], null, () => Promise.resolve())
    tabs.duplicateSheet('Sheet2')
    await new Promise((resolve) => setTimeout(resolve))
    expect(currentSheet.value).toBe('Sheet1')
    expect(tabs.sheetNames.value).toEqual(['Sheet1', 'Sheet2'])
  })

  it('switching to another tab still opens it at A1', () => {
    const grid = {
      viewSnapshot: vi.fn(() => ({})),
      viewRestore: vi.fn(),
      clearAll: vi.fn(),
      moveTo: vi.fn(),
    }
    const { tabs, activeCell, currentSheet } = setup(['Sheet1', 'Sheet2'], grid)
    tabs.switchSheet('Sheet2')
    expect(currentSheet.value).toBe('Sheet2')
    expect(activeCell.value).toBe('A1')
    expect(grid.moveTo).toHaveBeenCalledWith(0, 0)
  })

  it('switching to the sheet already open still redraws it', () => {
    const grid = {
      viewSnapshot: vi.fn(() => ({})),
      viewRestore: vi.fn(),
      clearAll: vi.fn(),
      moveTo: vi.fn(),
    }
    const { tabs, activeCell } = setup(['Sheet1', 'Sheet2'], grid)
    tabs.switchSheet('Sheet1')
    expect(grid.clearAll).toHaveBeenCalled()
    expect(activeCell.value).toBe('A1')
  })

  it('marks a view restore of the open sheet as the same sheet keeping its fitted rows and filter hides, and a tab switch as neither', () => {
    const grid = {
      viewSnapshot: vi.fn(() => ({})),
      viewRestore: vi.fn(),
      clearAll: vi.fn(),
      moveTo: vi.fn(),
    }
    const { tabs } = setup(['Sheet1', 'Sheet2'], grid)
    tabs.viewRestore({ Sheet1: { totalRows: 39 } })
    expect(grid.viewRestore).toHaveBeenLastCalledWith(
      { totalRows: 39 },
      { sameSheet: true, keepFits: true, keepFilter: true },
    )
    tabs.switchSheet('Sheet2', { preserveEdit: true })
    expect(grid.viewRestore).toHaveBeenLastCalledWith({}, undefined)
  })

  it('keeps a held cell edit through a switch that preserves the edit, and only then', () => {
    const grid = {
      viewSnapshot: vi.fn(() => ({})),
      viewRestore: vi.fn(),
      clearAll: vi.fn(),
      moveTo: vi.fn(),
    }
    const { tabs } = setup(['Sheet1', 'Sheet2'], grid)
    tabs.switchSheet('Sheet2', { preserveEdit: true })
    expect(grid.clearAll).toHaveBeenLastCalledWith({ keepEdit: true })
    tabs.switchSheet('Sheet1')
    expect(grid.clearAll).toHaveBeenLastCalledWith({ keepEdit: false })
  })
})
