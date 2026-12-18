import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { createNamedRanges } from '../../engine/named-ranges.js'
import { cellKey } from '../../utils/cells.js'
import { useWorkbook } from './useWorkbook.js'

interface Sent {
  type: string
  payload: { name?: string; formula?: string; commands?: Sent[] }
}

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const client = vi.hoisted(() => ({
  sheets: fromPartial<string[]>([]),
  sent: fromPartial<unknown[]>([]),
  sheetsCb: fromPartial<null | (() => void)>(null),
  cells: fromPartial<null | number[]>(null),
  formulas: fromPartial<undefined | number[]>(undefined),
  watched: fromPartial<{ sheet: string; cells?: number[] }[]>([]),
  changed: fromPartial<number[]>([]),
  requestRender: fromPartial<null | (() => void)>(null),
}))
vi.mock('../../core/client', () => ({
  createWorkbookClient: async () => ({
    get sheets() {
      return client.sheets
    },
    dispatch: (c: unknown) => client.sent.push(c),
    onCommandError: () => {},
    onSheets: (cb: () => void) => {
      client.sheetsCb = cb
      return () => {}
    },
    onVersion: () => () => {},
    onCrash: () => () => {},
    usedAndFormulaCells: () =>
      client.cells
        ? Promise.resolve({ cells: client.cells, formulas: client.formulas ?? [] })
        : new Promise(() => {}),
    changedDisplays: (args: { sheet: string; cells?: number[] }) => {
      client.watched.push(args)
      return Promise.resolve({ cells: client.changed })
    },
    terminate: () => {},
  }),
}))
vi.mock('../../core/cell-provider', () => ({
  createCellProvider: (opts: { requestRender: () => void }) => {
    client.requestRender = opts.requestRender
    return { dispose() {} }
  },
}))

const setSheets = (sheets: string[]) => {
  client.sheets = sheets
  client.sheetsCb?.()
}

const namesSent = () => {
  const out: string[] = []
  const walk = (c: Sent) => {
    if (c.type === 'batch') c.payload.commands?.forEach(walk)
    else out.push(`${c.type} ${c.payload.name}${c.payload.formula ? ` ${c.payload.formula}` : ''}`)
  }
  fromPartial<Sent[]>(client.sent.splice(0)).forEach(walk)
  return out
}

describe('syncDefinedNames and the sheet list', () => {
  async function start() {
    client.sheets = ['Sheet1', 'Data']
    client.sent = []
    const namedRanges = createNamedRanges()
    namedRanges.add({ name: 'rng', sheet: 'Sheet1', range: 'A1:A3' })
    namedRanges.add({ name: 'far', sheet: 'data', range: 'A1' })
    const tabs = ref<string[]>([])
    const wb = useWorkbook({
      currentSheet: ref('Sheet1'),
      namedRanges: () => namedRanges,
      getGrid: () => null,
      sheetNames: () => tabs.value,
      syncNames: () => (tabs.value = client.sheets),
      onVersion: () => {},
      onUsedExtent: () => {},
      onCrash: () => {},
    })
    await wb.startEngine()
    return { wb, namedRanges, tabs }
  }

  it('sends every name whose sheet exists on start, matching it case-insensitively', async () => {
    await start()
    expect(namesSent()).toEqual([
      "setDefinedName rng 'Sheet1'!$A$1:$A$3",
      "setDefinedName far 'data'!$A$1",
    ])
  })

  it('never sends a name on a sheet the tab list lacks', async () => {
    const { wb, namedRanges, tabs } = await start()
    namesSent()
    tabs.value = ['Sheet1']
    namedRanges.update('rng', { range: 'A1:A2' })
    wb.syncDefinedNames()
    expect(namesSent()).toEqual(["setDefinedName rng 'Sheet1'!$A$1:$A$2", 'deleteDefinedName far'])
    namedRanges.add({ name: 'ghost', sheet: 'Gone', range: 'B2' })
    wb.syncDefinedNames()
    expect(namesSent()).toEqual(['deleteDefinedName ghost'])
  })

  it('re-syncs when IronCalc reports a new sheet list', async () => {
    const { wb, tabs } = await start()
    tabs.value = ['Sheet1']
    wb.syncDefinedNames()
    namesSent()
    setSheets(['Sheet1', 'Data'])
    expect(tabs.value).toEqual(['Sheet1', 'Data'])
    expect(namesSent()).toEqual(["setDefinedName far 'data'!$A$1"])
  })
})

describe('the used-cell list', () => {
  it('redraws the grid on its next frame when it refreshes', async () => {
    client.sheets = ['Sheet1']
    client.cells = [1, 1]
    const scheduleRender = vi.fn()
    const wb = useWorkbook({
      currentSheet: ref('Sheet1'),
      namedRanges: () => createNamedRanges(),
      getGrid: () => ({ scheduleRender }),
      sheetNames: () => ['Sheet1'],
      syncNames: () => {},
      onVersion: () => {},
      onUsedExtent: () => {},
      onCrash: () => {},
    })
    await wb.startEngine()
    await vi.waitFor(() => expect(wb.usedCellIds()).toEqual(['A1']))
    scheduleRender.mockClear()
    client.cells = [1, 1, 5, 1]
    wb.refreshUsedCells()
    await vi.waitFor(() => expect(wb.usedCellIds()).toEqual(['A1', 'A5']))
    expect(scheduleRender).toHaveBeenCalled()
  })

  it('keeps the used-cell keys in row then column order', async () => {
    client.sheets = ['Sheet1']
    client.cells = [2, 3, 1, 2, 2, 1, 1, 5]
    const wb = useWorkbook({
      currentSheet: ref('Sheet1'),
      namedRanges: () => createNamedRanges(),
      getGrid: () => null,
      sheetNames: () => ['Sheet1'],
      syncNames: () => {},
      onVersion: () => {},
      onUsedExtent: () => {},
      onCrash: () => {},
    })
    await wb.startEngine()
    await vi.waitFor(() => expect(wb.usedCellIds()).toHaveLength(4))
    expect([...wb.usedCellKeys()]).toEqual([
      cellKey(0, 1),
      cellKey(0, 4),
      cellKey(1, 0),
      cellKey(1, 2),
    ])
  })

  it('keeps the same list when a refresh finds the same cells, and reports every refresh', async () => {
    client.sheets = ['Sheet1']
    client.cells = [1, 1, 3, 2]
    client.formulas = [3, 2]
    const onUsedCells = vi.fn()
    const wb = useWorkbook({
      currentSheet: ref('Sheet1'),
      namedRanges: () => createNamedRanges(),
      getGrid: () => null,
      sheetNames: () => ['Sheet1'],
      syncNames: () => {},
      onVersion: () => {},
      onUsedExtent: () => {},
      onUsedCells,
      onCrash: () => {},
    })
    await wb.startEngine()
    await vi.waitFor(() => expect(onUsedCells).toHaveBeenCalledOnce())
    const ids = wb.usedCellIds()
    const keys = wb.usedCellKeys()
    const formulas = wb.formulaCellKeys()
    expect(ids).toEqual(['A1', 'B3'])
    expect([...formulas]).toEqual([cellKey(2, 1)])
    client.cells = [1, 1, 3, 2]
    client.formulas = [3, 2]
    wb.refreshUsedCells()
    await vi.waitFor(() => expect(onUsedCells).toHaveBeenCalledTimes(2))
    expect(wb.usedCellIds()).toBe(ids)
    expect(wb.usedCellKeys()).toBe(keys)
    expect(wb.formulaCellKeys()).toBe(formulas)
    client.cells = [1, 1, 3, 3]
    client.formulas = []
    wb.refreshUsedCells()
    await vi.waitFor(() => expect(onUsedCells).toHaveBeenCalledTimes(3))
    expect(wb.usedCellIds()).toEqual(['A1', 'C3'])
    expect([...wb.usedCellKeys()]).toEqual([cellKey(0, 0), cellKey(2, 2)])
    expect([...wb.formulaCellKeys()]).toEqual([])
    client.formulas = undefined
  })
})

describe('wrapped cells whose shown value changed', () => {
  async function start() {
    client.sheets = ['Sheet1']
    client.watched = []
    const wb = useWorkbook({
      currentSheet: ref('Sheet1'),
      namedRanges: () => createNamedRanges(),
      getGrid: () => null,
      sheetNames: () => ['Sheet1'],
      syncNames: () => {},
      onVersion: () => {},
      onUsedExtent: () => {},
      onCrash: () => {},
    })
    await wb.startEngine()
    return wb
  }

  it('sends the cells to watch only when the list changes, and answers the changed ones', async () => {
    const wb = await start()
    const ids = ['A1', 'C4']
    client.changed = [4, 3]
    expect(await wb.changedDisplays('Sheet1', ids)).toEqual([{ sheet: 'Sheet1', row: 3, col: 2 }])
    client.changed = []
    expect(await wb.changedDisplays('Sheet1', ids)).toEqual([])
    await wb.changedDisplays('Sheet1', ['A1'])
    expect(client.watched).toEqual([
      { sheet: 'Sheet1', cells: [1, 1, 4, 3] },
      { sheet: 'Sheet1' },
      { sheet: 'Sheet1', cells: [1, 1] },
    ])
  })

  it('asks nothing while no wrapped formula cell is watched', async () => {
    const wb = await start()
    expect(await wb.changedDisplays('Sheet1', [])).toEqual([])
    expect(await wb.changedDisplays('Sheet1', [])).toEqual([])
    expect(client.watched).toEqual([])
  })

  it('tells the worker once when the last watched cell goes', async () => {
    const wb = await start()
    await wb.changedDisplays('Sheet1', ['A1'])
    await wb.changedDisplays('Sheet1', [])
    await wb.changedDisplays('Sheet1', [])
    expect(client.watched).toEqual([
      { sheet: 'Sheet1', cells: [1, 1] },
      { sheet: 'Sheet1', cells: [] },
    ])
  })
})

describe('writing cells', () => {
  it('reports the cells it writes, so their rows can fit their text', async () => {
    client.sheets = ['Sheet1']
    client.sent = []
    const onWritten = vi.fn()
    const wb = useWorkbook({
      currentSheet: ref('Sheet1'),
      namedRanges: () => createNamedRanges(),
      getGrid: () => null,
      sheetNames: () => ['Sheet1'],
      syncNames: () => {},
      onVersion: () => {},
      onUsedExtent: () => {},
      onWritten,
      onCrash: () => {},
    })
    await wb.startEngine()
    wb.writeInputs('Sheet1', { C4: 'long text', D5: '' })
    expect(onWritten).toHaveBeenCalledWith('Sheet1', ['C4', 'D5'])
    onWritten.mockClear()
    wb.writeInputs('Sheet1', {})
    expect(onWritten).not.toHaveBeenCalled()
  })
})

interface FakeGrid {
  render: () => void
  scheduleRender: () => void
}

describe('cells arriving from IronCalc', () => {
  const start = (grid: FakeGrid, onCellsShown = () => {}) =>
    useWorkbook({
      currentSheet: ref('Sheet1'),
      namedRanges: () => createNamedRanges(),
      getGrid: () => grid,
      sheetNames: () => ['Sheet1'],
      syncNames: () => {},
      onVersion: () => {},
      onUsedExtent: () => {},
      onCrash: () => {},
      onCellsShown,
    }).startEngine()

  it('redraws the grid on its next frame and reports them, so the toolbar menus can mark them', async () => {
    client.sheets = ['Sheet1']
    const grid = { render: vi.fn(), scheduleRender: vi.fn() }
    const onCellsShown = vi.fn()
    await start(grid, onCellsShown)
    grid.scheduleRender.mockClear()
    client.requestRender?.()
    expect(grid.scheduleRender).toHaveBeenCalledOnce()
    expect(onCellsShown).toHaveBeenCalledOnce()
  })

  it('ask the grid for a paint on its next frame, not a paint now', async () => {
    client.sheets = ['Sheet1']
    client.cells = [1, 1]
    const grid = { render: vi.fn(), scheduleRender: vi.fn() }
    await start(grid)
    grid.render.mockClear()
    grid.scheduleRender.mockClear()
    for (let i = 0; i < 20; i++) client.requestRender?.()
    expect(grid.render).not.toHaveBeenCalled()
    expect(grid.scheduleRender.mock.calls.length).toBeGreaterThanOrEqual(20)
  })
})
