import { describe, expect, it, vi } from 'vitest'

import { createSelection } from '../selection.js'
import { autoFillDownExtent, createFillHandle } from './fill-handle.js'

describe('autoFillDownExtent', () => {
  const has = (cells: string[]) => (r: number, c: number) => cells.includes(`${r},${c}`)
  it('follows the left neighbour column down', () => {
    expect(
      autoFillDownExtent({ r0: 0, c0: 1, r1: 0, c1: 1 }, has(['1,0', '2,0', '3,0']), 100, 26),
    ).toBe(3)
  })
  it('falls back to the right neighbour', () => {
    expect(autoFillDownExtent({ r0: 0, c0: 1, r1: 0, c1: 1 }, has(['1,2', '2,2']), 100, 26)).toBe(2)
  })
  it('returns r1 when neither neighbour has data below', () => {
    expect(autoFillDownExtent({ r0: 0, c0: 1, r1: 0, c1: 1 }, has([]), 100, 26)).toBe(0)
  })
})

function setup(hasValue = (_r: number, _c: number) => false) {
  const sel = createSelection({
    clamp: (r, c) => ({ r, c }),
    totalRows: () => 100,
    totalCols: () => 26,
  })
  const onFill = vi.fn()
  const reveal = vi.fn()
  const render = vi.fn()
  const fill = createFillHandle({
    range: () => sel.range(),
    anchor: () => sel.anchor,
    setAnchor: (r, c) => {
      sel.anchor = { r, c }
    },
    extendSel: (r, c) => sel.extendTo(r, c),
    reveal,
    render,
    hasValue,
    totalRows: () => 100,
    totalCols: () => 26,
    onFill,
  })
  return { sel, fill, onFill, reveal, render }
}

describe('fill drag', () => {
  it('ignores jitter, then extends and reports the fill on release', () => {
    const h = setup()
    h.fill.start(0, 0)
    h.fill.move(2, 2, { r: 5, c: 0 })
    expect(h.sel.range().r1).toBe(0)
    h.fill.move(0, 40, { r: 3, c: 0 })
    h.fill.end(true)
    expect(h.onFill).toHaveBeenCalledWith(
      { r0: 0, c0: 0, r1: 0, c1: 0 },
      expect.objectContaining({ r1: 3 }),
      { withModifier: true },
    )
    expect(h.fill.active()).toBe(false)
  })

  it('keeps the selection while dragging and previews the target, then selects it on release', () => {
    const h = setup()
    h.sel.moveTo(1, 1)
    h.fill.start(0, 0)
    h.fill.move(0, 40, { r: 5, c: 1 })
    expect(h.sel.range()).toMatchObject({ r0: 1, c0: 1, r1: 1, c1: 1 })
    expect(h.fill.target()).toEqual({ r0: 1, c0: 1, r1: 5, c1: 1 })
    expect(h.reveal).toHaveBeenLastCalledWith(5, 1)
    expect(h.render).toHaveBeenCalled()
    expect(h.onFill).not.toHaveBeenCalled()
    h.fill.end(false)
    expect(h.fill.target()).toBeNull()
    expect(h.sel.range()).toMatchObject({ r0: 1, c0: 1, r1: 5, c1: 1 })
    expect(h.onFill).toHaveBeenCalledWith(
      { r0: 1, c0: 1, r1: 1, c1: 1 },
      expect.objectContaining({ r0: 1, c0: 1, r1: 5, c1: 1 }),
      { withModifier: false },
    )
  })

  it('shows no preview while the pointer is still over the source', () => {
    const h = setup()
    h.fill.start(0, 0)
    h.fill.move(0, 40, { r: 0, c: 0 })
    expect(h.fill.target()).toBeNull()
  })

  it('a drag that stays inside a whole-row source fills nothing', () => {
    const h = setup()
    h.sel.set({ r0: 2, c0: 0, r1: 2, c1: 25, mode: 'row' })
    h.fill.start(0, 0)
    h.fill.move(0, 40, { r: 2, c: 5 })
    expect(h.fill.target()).toBeNull()
    h.fill.end(false)
    expect(h.onFill).not.toHaveBeenCalled()
  })

  it('dragging up from a two-row source fills above it and keeps the whole source', () => {
    const h = setup()
    h.sel.set({ r0: 2, c0: 0, r1: 3, c1: 0, mode: 'cell' })
    h.fill.start(0, 0)
    h.fill.move(0, -40, { r: 0, c: 0 })
    expect(h.fill.target()).toEqual({ r0: 0, c0: 0, r1: 3, c1: 0 })
    h.fill.end(false)
    expect(h.onFill).toHaveBeenCalledWith(
      { r0: 2, c0: 0, r1: 3, c1: 0 },
      expect.objectContaining({ r0: 0, c0: 0, r1: 3, c1: 0 }),
      { withModifier: false },
    )
    expect(h.sel.range()).toMatchObject({ r0: 0, c0: 0, r1: 3, c1: 0 })
  })

  it('dragging left from a two-column source fills before it and keeps the whole source', () => {
    const h = setup()
    h.sel.set({ r0: 0, c0: 2, r1: 0, c1: 3, mode: 'cell' })
    h.fill.start(0, 0)
    h.fill.move(-40, 0, { r: 0, c: 0 })
    expect(h.fill.target()).toEqual({ r0: 0, c0: 0, r1: 0, c1: 3 })
    h.fill.end(false)
    expect(h.onFill).toHaveBeenCalledWith(
      { r0: 0, c0: 2, r1: 0, c1: 3 },
      expect.objectContaining({ r0: 0, c0: 0, r1: 0, c1: 3 }),
      { withModifier: false },
    )
    expect(h.sel.range()).toMatchObject({ r0: 0, c0: 0, r1: 0, c1: 3 })
  })

  it('dragging down from a source selected bottom-up keeps the whole source', () => {
    const h = setup()
    h.sel.set({ r0: 3, c0: 0, r1: 2, c1: 0, mode: 'cell' })
    h.fill.start(0, 0)
    h.fill.move(0, 40, { r: 5, c: 0 })
    expect(h.fill.target()).toEqual({ r0: 2, c0: 0, r1: 5, c1: 0 })
    h.fill.end(false)
    expect(h.sel.range()).toMatchObject({ r0: 2, c0: 0, r1: 5, c1: 0 })
  })

  it('dragging the handle back inside the source still shrinks to the dragged cell', () => {
    const h = setup()
    h.sel.set({ r0: 2, c0: 0, r1: 5, c1: 0, mode: 'cell' })
    h.fill.start(0, 0)
    h.fill.move(0, -40, { r: 3, c: 0 })
    expect(h.fill.target()).toEqual({ r0: 2, c0: 0, r1: 3, c1: 0 })
    h.fill.end(false)
    expect(h.onFill).toHaveBeenCalledWith(
      { r0: 2, c0: 0, r1: 5, c1: 0 },
      expect.objectContaining({ r0: 2, c0: 0, r1: 3, c1: 0 }),
      { withModifier: false },
    )
    expect(h.sel.range()).toMatchObject({ r0: 2, c0: 0, r1: 3, c1: 0 })
  })

  it('a click without a drag reports nothing', () => {
    const h = setup()
    h.fill.start(0, 0)
    h.fill.end(false)
    expect(h.onFill).not.toHaveBeenCalled()
  })
})

describe('double-click fill down', () => {
  it('fills alongside the neighbouring column', () => {
    const h = setup((r, c) => c === 0 && r >= 1 && r <= 4)
    h.sel.moveTo(0, 1)
    h.fill.fillDown(false)
    expect(h.onFill).toHaveBeenCalledWith(
      { r0: 0, c0: 1, r1: 0, c1: 1 },
      expect.objectContaining({ r1: 4 }),
      { withModifier: false },
    )
  })

  it('does nothing with no neighbour data', () => {
    const h = setup()
    h.fill.fillDown(false)
    expect(h.onFill).not.toHaveBeenCalled()
  })
})
