import { describe, expect, it, vi } from 'vitest'

import { createMergeEngine } from '../engine/merge.js'
import { createGrid } from './index.js'
import { createMockCtx } from './painters/test-utils.js'

function mount(...merges: [number, number, number, number][]) {
  document.body.innerHTML = ''
  const parent = document.createElement('div')
  const canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
  parent.appendChild(canvas)
  document.body.appendChild(parent)
  const merge = createMergeEngine()
  for (const m of merges) merge.merge(...m)
  const commits: [string, string][] = []
  const grid = createGrid(canvas, {
    cells: {
      getStyle: () => ({}),
      getMergeInfo: (id) => merge.getMasterInfo(id),
      isSlave: (id) => merge.isSlave(id),
      getMasterId: (id) => merge.getMasterId(id),
    },
    host: {
      canEdit: () => true,
      onCommit: (id, value) => {
        commits.push([id, value])
        grid.setCell(id, value)
      },
    },
  })
  grid.resize(900, 600)
  const editor = () => parent.querySelector('textarea')!
  const press = (...keys: string[]) => {
    for (const key of keys)
      (grid.isEditing() ? editor() : canvas).dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true }),
      )
  }
  const type = (text: string) => {
    press(text.charAt(0))
    editor().value = text
  }
  const doubleClick = (r: number, c: number) => {
    const { x, y } = grid.getCellRect(r, c)
    const at = { clientX: x + 5, clientY: y + 5, bubbles: true }
    for (const event of ['mousedown', 'mouseup', 'dblclick'])
      canvas.dispatchEvent(new MouseEvent(event, at))
  }
  return { grid, commits, editor, press, type, doubleClick }
}

describe('editing a merged cell', () => {
  it.each([
    [0, 0],
    [0, 2],
    [1, 1],
  ])('keeps its text when row %i, column %i of it is double-clicked', (r, c) => {
    const h = mount([0, 0, 1, 2])
    h.grid.setCell('A1', 'title')
    h.doubleClick(r, c)
    expect(h.editor().value).toBe('title')
    h.press('Enter')
    expect(h.commits).toEqual([['A1', 'title']])
  })

  it('edits the whole merge after arrowing in from the far side', () => {
    const h = mount([0, 0, 0, 2])
    h.grid.setCell('A1', 'title')
    h.grid.moveTo(0, 3)
    h.press('ArrowLeft', 'F2')
    expect(h.editor().value).toBe('title')
    expect(h.grid.getActiveCell()).toBe('A1')
  })

  it('writes to the merge when the selection starts on a covered cell', () => {
    const h = mount([0, 0, 0, 2])
    h.grid.setSelection({ r0: 0, c0: 2, r1: 3, c1: 2, mode: 'cell' })
    h.type('new')
    h.press('Enter')
    expect(h.commits).toEqual([['A1', 'new']])
  })
})

describe('moving off a merged cell', () => {
  it('Enter goes below it, so the next text does not land inside it', () => {
    const h = mount([0, 0, 1, 0])
    h.type('tall')
    h.press('Enter')
    h.type('below')
    h.press('Enter')
    expect(h.commits).toEqual([
      ['A1', 'tall'],
      ['A3', 'below'],
    ])
  })

  it('arrows and Tab step over the cells it covers', () => {
    const h = mount([0, 0, 1, 2])
    h.press('ArrowRight')
    expect(h.grid.getActiveCell()).toBe('D1')
    h.press('ArrowLeft')
    expect(h.grid.getActiveCell()).toBe('A1')
    h.press('ArrowDown')
    expect(h.grid.getActiveCell()).toBe('C3')
    h.grid.moveTo(0, 0)
    h.press('Tab')
    expect(h.grid.getActiveCell()).toBe('D1')
  })

  it('Tab and Enter keep the row they crossed it on', () => {
    const h = mount([0, 0, 2, 0])
    for (const [text, key] of [
      ['Fruits', 'Tab'],
      ['apple', 'Enter'],
    ] as const) {
      h.type(text)
      h.press(key)
    }
    expect(h.grid.getActiveCell()).toBe('A1')
    h.press('Tab')
    h.type('banana')
    h.press('Enter')
    expect(h.commits).toEqual([
      ['A1', 'Fruits'],
      ['B1', 'apple'],
      ['B2', 'banana'],
    ])
  })

  it('arrows keep the row and column they crossed it on', () => {
    const h = mount([0, 1, 2, 1], [4, 0, 4, 2])
    h.grid.moveTo(1, 0)
    h.press('ArrowRight', 'ArrowRight')
    expect(h.grid.getActiveCell()).toBe('C2')
    h.grid.moveTo(3, 2)
    h.press('ArrowDown', 'ArrowDown')
    expect(h.grid.getActiveCell()).toBe('C6')
    h.press('ArrowUp', 'ArrowUp')
    expect(h.grid.getActiveCell()).toBe('C4')
  })

  it('leaves upwards in one press when entered on a lower row', () => {
    const h = mount([1, 1, 3, 1])
    h.grid.moveTo(3, 0)
    h.press('ArrowRight', 'ArrowUp')
    expect(h.grid.getActiveCell()).toBe('B1')
  })

  it('skips hidden rows below it', () => {
    const h = mount([0, 0, 1, 0])
    h.grid.setHiddenRows([2, 3])
    h.press('ArrowDown')
    expect(h.grid.getActiveCell()).toBe('A5')
  })

  it('stays on a merge that reaches the last column', () => {
    const h = mount([0, 1, 0, 9999])
    h.grid.moveTo(0, 5)
    expect(h.grid.getActiveCell()).toBe('B1')
    h.press('ArrowRight')
    expect(h.grid.getActiveCell()).toBe('B1')
  })
})
