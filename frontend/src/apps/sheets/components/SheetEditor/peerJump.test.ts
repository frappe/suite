import { afterEach, describe, expect, it, vi } from 'vitest'

import { createGrid } from '../../canvas/index.js'
import { createMockCtx } from '../../canvas/painters/test-utils.js'
import { jumpToPerson } from './peerJump'

const VIEW_W = 800
const VIEW_H = 600

function mountGrid() {
  const parent = document.createElement('div')
  const canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
  parent.appendChild(canvas)
  document.body.appendChild(parent)
  const onSelect = vi.fn()
  const grid = createGrid(canvas, {
    cells: { getStyle: () => ({}) },
    host: { canEdit: () => true, onSelect },
  })
  grid.resize(VIEW_W, VIEW_H)
  return { grid, onSelect }
}

function isOnScreen(rect: { x: number; y: number; width: number; height: number }) {
  return (
    rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= VIEW_W && rect.y + rect.height <= VIEW_H
  )
}

function sheetsWith(current: string) {
  const sheet = { current }
  const openSheet = vi.fn((name: string) => {
    sheet.current = name
  })
  return { sheet, openSheet }
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('jumping to a person in the sheet', () => {
  it('opens their tab and scrolls their off-screen cell into view, leaving my selection alone', async () => {
    const { grid, onSelect } = mountGrid()
    const { sheet, openSheet } = sheetsWith('Sheet1')
    expect(isOnScreen(grid.getCellRect(500, 20))).toBe(false)

    const went = await jumpToPerson(
      { sub_sheet: 'Sheet2', cell: { row: 500, col: 20 } },
      {
        currentSheet: () => sheet.current,
        sheetNames: () => ['Sheet1', 'Sheet2'],
        openSheet,
        getGrid: () => grid,
      },
    )

    expect(went).toBe(true)
    expect(openSheet).toHaveBeenCalledExactlyOnceWith('Sheet2')
    expect(isOnScreen(grid.getCellRect(500, 20))).toBe(true)
    expect(grid.getActiveCell()).toBe('A1')
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('only scrolls when they are on my tab', async () => {
    const { grid } = mountGrid()
    const { sheet, openSheet } = sheetsWith('Sheet1')

    await jumpToPerson(
      { sub_sheet: 'Sheet1', cell: { row: 200, col: 3 } },
      {
        currentSheet: () => sheet.current,
        sheetNames: () => ['Sheet1', 'Sheet2'],
        openSheet,
        getGrid: () => grid,
      },
    )

    expect(openSheet).not.toHaveBeenCalled()
    expect(isOnScreen(grid.getCellRect(200, 3))).toBe(true)
    expect(grid.getActiveCell()).toBe('A1')
  })

  it('stays put when their tab is gone', async () => {
    const { grid } = mountGrid()
    const { sheet, openSheet } = sheetsWith('Sheet1')

    const went = await jumpToPerson(
      { sub_sheet: 'Deleted', cell: { row: 200, col: 3 } },
      {
        currentSheet: () => sheet.current,
        sheetNames: () => ['Sheet1'],
        openSheet,
        getGrid: () => grid,
      },
    )

    expect(went).toBe(false)
    expect(openSheet).not.toHaveBeenCalled()
    expect(isOnScreen(grid.getCellRect(200, 3))).toBe(false)
  })
})
