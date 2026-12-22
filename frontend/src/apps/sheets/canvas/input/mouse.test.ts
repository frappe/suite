import { afterEach, describe, expect, it, vi } from 'vitest'

import { createSelection } from '../selection.js'
import type { Hit, HitTester } from './hit-test.js'
import { createMouse, type MouseGeometry, type MouseHost, type MouseOptions } from './mouse.js'

function setup(over: Partial<MouseOptions> = {}, host: MouseHost = {}) {
  document.body.innerHTML = ''
  const canvas = document.createElement('canvas')
  canvas.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 1000, height: 600 })
  document.body.appendChild(canvas)
  let next: Hit = { kind: 'none' }
  let cellUnder: { r: number; c: number } | null = null
  let colUnder: number | null = null
  let rowUnder: number | null = null
  const hits: HitTester = { at: () => next, onFillHandle: () => false }
  const geo: MouseGeometry = {
    hitTest: () => cellUnder,
    hitTestColResize: () => null,
    hitTestRowResize: () => null,
    hitTestColHeader: () => colUnder,
    hitTestRowHeader: () => rowUnder,
    colInsertIndex: () => 4,
    rowInsertIndex: () => 6,
    colX: (c) => c * 100,
    rowY: (r) => r * 20,
    cw: () => 100,
    rh: () => 20,
  }
  const sel = createSelection({
    clamp: (r, c) => ({ r, c }),
    totalRows: () => 100,
    totalCols: () => 26,
  })
  const widths: { [c: number]: number } = {}
  const editor = { isOpen: vi.fn(() => false), commit: vi.fn(), open: vi.fn() }
  const picker = {
    target: vi.fn((): HTMLInputElement | null => null),
    pickColumn: vi.fn(),
    pickRow: vi.fn(),
    pickCell: vi.fn(),
    isDragging: () => false,
    dragTo: vi.fn(),
    endDrag: vi.fn(),
  }
  const opts: MouseOptions = {
    canvas,
    geo,
    hits,
    picker,
    editor,
    sel,
    host,
    getZoom: () => 1,
    totalRows: () => 100,
    totalCols: () => 26,
    canEdit: () => true,
    moveSel: vi.fn((r: number, c: number) => sel.moveTo(r, c)),
    extendSel: vi.fn((r: number, c: number) => sel.extendTo(r, c)),
    resetTabAnchor: vi.fn(),
    resolveMaster: (r, c) => ({ r, c }),
    crossSheetName: () => null,
    editValue: () => '=A1*2',
    hyperlinkAt: () => undefined,
    validationAt: () => null,
    hasValue: () => false,
    colWidth: (c) => widths[c] ?? 100,
    rowHeight: () => 21,
    setColWidths: vi.fn((cols: readonly number[], w: number) => {
      for (const c of cols) widths[c] = w
    }),
    setRowHeights: vi.fn(),
    autoFitCol: vi.fn(async () => {}),
    autoFitRow: vi.fn(async () => {}),
    scrollBy: vi.fn(),
    wheelStep: vi.fn(),
    reveal: vi.fn(),
    render: vi.fn(),
    ...over,
  }
  const mouse = createMouse(opts)
  const fire = (target: EventTarget, type: string, init: MouseEventInit = {}) =>
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }))
  return {
    mouse,
    opts,
    sel,
    editor,
    picker,
    canvas,
    widths,
    hit(h: Hit) {
      next = h
    },
    over(r: number, c: number) {
      cellUnder = { r, c }
    },
    overCol(c: number | null) {
      colUnder = c
    },
    overRow(r: number | null) {
      rowUnder = r
    },
    down: (init: MouseEventInit = {}) => fire(canvas, 'mousedown', { detail: 1, ...init }),
    move: (init: MouseEventInit = {}) =>
      fire(canvas, 'mousemove', { clientX: 500, clientY: 300, ...init }),
    up: (init: MouseEventInit = {}) => {
      fire(canvas, 'mouseup', init)
      fire(document, 'mouseup', init)
    },
    docMove: (init: MouseEventInit = {}) => fire(document, 'mousemove', init),
    docUp: (init: MouseEventInit = {}) => fire(document, 'mouseup', init),
    dbl: () => fire(canvas, 'dblclick'),
  }
}

describe('press', () => {
  it('on a cell commits the editor and selects it', () => {
    const h = setup()
    h.hit({ kind: 'cell', r: 2, c: 3 })
    h.down()
    expect(h.editor.commit).toHaveBeenCalled()
    expect(h.opts.resetTabAnchor).toHaveBeenCalled()
    expect(h.sel.anchor).toEqual({ r: 2, c: 3 })
  })

  it('drag over cells extends the selection, release stops it', () => {
    const h = setup()
    h.hit({ kind: 'cell', r: 0, c: 0 })
    h.down()
    h.over(3, 2)
    h.move()
    expect(h.sel.range()).toMatchObject({ r0: 0, c0: 0, r1: 3, c1: 2 })
    h.up()
    h.over(5, 5)
    h.move()
    expect(h.sel.range()).toMatchObject({ r1: 3, c1: 2 })
  })

  it('reports a selecting drag until release and repaints on release', () => {
    const h = setup()
    h.hit({ kind: 'cell', r: 0, c: 0 })
    h.down()
    expect(h.mouse.selecting()).toBe(false)
    h.over(3, 2)
    h.move()
    expect(h.mouse.selecting()).toBe(true)
    vi.mocked(h.opts.render).mockClear()
    h.up()
    expect(h.mouse.selecting()).toBe(false)
    expect(h.opts.render).toHaveBeenCalled()
  })

  it('ends a selecting drag released outside the grid', () => {
    const h = setup()
    h.hit({ kind: 'cell', r: 0, c: 0 })
    h.down()
    h.over(3, 2)
    h.move()
    vi.mocked(h.opts.render).mockClear()
    h.docUp()
    expect(h.mouse.selecting()).toBe(false)
    expect(h.opts.render).toHaveBeenCalled()
  })

  it('ends a selecting drag released over an overlay that keeps the mouseup to itself', () => {
    const h = setup()
    const overlay = document.createElement('div')
    overlay.addEventListener('mouseup', (e) => e.stopPropagation())
    document.body.appendChild(overlay)
    try {
      h.hit({ kind: 'cell', r: 0, c: 0 })
      h.down()
      h.over(3, 2)
      h.move()
      overlay.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
      expect(h.mouse.selecting()).toBe(false)
    } finally {
      overlay.remove()
    }
  })

  it('ends a fill drag released outside the grid, the same as on it', () => {
    const onFill = vi.fn()
    const released = (up: (h: ReturnType<typeof setup>) => void) => {
      const h = setup({}, { onFill })
      h.hit({ kind: 'fillHandle' })
      h.down({ clientX: 0, clientY: 0 })
      h.over(4, 0)
      h.move({ clientX: 0, clientY: 80 })
      up(h)
      const after = h.mouse.fillTarget()
      h.over(9, 0)
      h.move({ clientX: 0, clientY: 180 })
      return { after, later: h.mouse.fillTarget(), range: h.sel.range() }
    }
    const onCanvas = released((h) => h.up({ clientX: 0, clientY: 80 }))
    const offCanvas = released((h) => h.docUp({ clientX: 0, clientY: 80 }))
    expect(onFill).toHaveBeenCalledTimes(2)
    expect(offCanvas).toEqual(onCanvas)
    expect(offCanvas.later).toBeNull()
    expect(offCanvas.range).toMatchObject({ r0: 0, r1: 4 })
  })

  it('does not report a selecting drag for a press that has not moved', () => {
    const h = setup()
    h.hit({ kind: 'cell', r: 1, c: 1 })
    h.down()
    h.hit({ kind: 'cell', r: 4, c: 3 })
    h.down({ shiftKey: true })
    expect(h.sel.range()).toMatchObject({ r0: 1, c0: 1, r1: 4, c1: 3 })
    expect(h.mouse.selecting()).toBe(false)
    h.over(4, 3)
    h.move()
    expect(h.mouse.selecting()).toBe(false)
    h.over(5, 3)
    h.move()
    expect(h.mouse.selecting()).toBe(true)
  })

  it('does not report a selecting drag for header presses', () => {
    const h = setup()
    h.hit({ kind: 'rowHeader', row: 2 })
    h.down()
    expect(h.mouse.selecting()).toBe(false)
    h.hit({ kind: 'colHeader', col: 1 })
    h.down()
    expect(h.mouse.selecting()).toBe(false)
  })

  it('on a column header selects the column and reports it', () => {
    const onSelect = vi.fn()
    const h = setup({}, { onSelect })
    h.hit({ kind: 'colHeader', col: 1 })
    h.down()
    expect(h.sel.mode).toBe('col')
    expect(onSelect).toHaveBeenCalledWith('B:B')
  })

  it('on the corner selects everything', () => {
    const h = setup()
    h.hit({ kind: 'corner' })
    h.down()
    expect(h.sel.range()).toMatchObject({ r0: 0, c0: 0, r1: 99, c1: 25, mode: 'all' })
  })

  it('while a formula is focused, picks instead of selecting', () => {
    const h = setup()
    const input = document.createElement('input')
    h.picker.target.mockReturnValue(input)
    h.hit({ kind: 'cell', r: 4, c: 1 })
    h.down({ shiftKey: true })
    expect(h.picker.pickCell).toHaveBeenCalledWith(input, 4, 1, true)
    expect(h.editor.commit).not.toHaveBeenCalled()
    expect(h.sel.anchor).toEqual({ r: 0, c: 0 })
  })

  it('picking the cell being edited does nothing', () => {
    const h = setup()
    h.picker.target.mockReturnValue(document.createElement('input'))
    h.editor.isOpen.mockReturnValue(true)
    h.hit({ kind: 'cell', r: 0, c: 0 })
    h.down()
    expect(h.picker.pickCell).not.toHaveBeenCalled()
  })

  it('right-click inside the selection keeps the range', () => {
    const h = setup()
    h.sel.moveTo(0, 0)
    h.sel.extendTo(3, 3)
    h.over(2, 2)
    h.hit({ kind: 'cell', r: 2, c: 2 })
    h.down({ button: 2 })
    expect(h.sel.range()).toMatchObject({ r1: 3, c1: 3 })
    expect(h.mouse.preMousedownSel()).toMatchObject({ r1: 3, c1: 3 })
  })

  describe('on a row number, with rows 10 to 12 selected', () => {
    function rowsSelected() {
      const h = setup()
      h.sel.set({ r0: 9, c0: 0, r1: 11, c1: 25, mode: 'row' })
      return h
    }

    it('a right-click inside keeps the three rows', () => {
      const h = rowsSelected()
      h.hit({ kind: 'rowHeader', row: 10 })
      h.down({ button: 2 })
      expect(h.sel.range()).toEqual({ r0: 9, c0: 0, r1: 11, c1: 25, mode: 'row' })
    })

    it('a right-click outside selects only that row', () => {
      const h = rowsSelected()
      h.hit({ kind: 'rowHeader', row: 20 })
      h.down({ button: 2 })
      expect(h.sel.range()).toEqual({ r0: 20, c0: 0, r1: 20, c1: 25, mode: 'row' })
    })

    it('a left-click inside selects only that row', () => {
      const h = rowsSelected()
      h.hit({ kind: 'rowHeader', row: 10 })
      h.down()
      expect(h.sel.range()).toEqual({ r0: 10, c0: 0, r1: 10, c1: 25, mode: 'row' })
    })
  })

  describe('shift-click on a header', () => {
    it('extends a row selection from row 1 to row 3', () => {
      const onSelect = vi.fn()
      const h = setup({}, { onSelect })
      h.hit({ kind: 'rowHeader', row: 0 })
      h.down()
      h.hit({ kind: 'rowHeader', row: 2 })
      h.down({ shiftKey: true })
      expect(h.sel.range()).toEqual({ r0: 0, c0: 0, r1: 2, c1: 25, mode: 'row' })
      expect(onSelect).toHaveBeenLastCalledWith('1:3')
    })

    it('extends upwards from row 5 to row 2', () => {
      const onSelect = vi.fn()
      const h = setup({}, { onSelect })
      h.hit({ kind: 'rowHeader', row: 4 })
      h.down()
      h.hit({ kind: 'rowHeader', row: 1 })
      h.down({ shiftKey: true })
      expect(h.sel.range()).toEqual({ r0: 1, c0: 0, r1: 4, c1: 25, mode: 'row' })
      expect(onSelect).toHaveBeenLastCalledWith('2:5')
    })

    it('extends a column selection from A to C', () => {
      const onSelect = vi.fn()
      const h = setup({}, { onSelect })
      h.hit({ kind: 'colHeader', col: 0 })
      h.down()
      h.up()
      h.hit({ kind: 'colHeader', col: 2 })
      h.down({ shiftKey: true })
      expect(h.sel.range()).toEqual({ r0: 0, c0: 0, r1: 99, c1: 2, mode: 'col' })
      expect(onSelect).toHaveBeenLastCalledWith('A:C')
    })

    it('from a cell selects the rows between, keeping the active cell', () => {
      const onSelect = vi.fn()
      const h = setup({}, { onSelect })
      h.hit({ kind: 'cell', r: 4, c: 1 })
      h.down()
      h.up()
      h.hit({ kind: 'rowHeader', row: 1 })
      h.down({ shiftKey: true })
      expect(h.sel.range()).toEqual({ r0: 1, c0: 0, r1: 4, c1: 25, mode: 'row' })
      expect(h.sel.anchor).toEqual({ r: 4, c: 1 })
      expect(onSelect).toHaveBeenLastCalledWith('2:5')
    })
  })

  describe('right-click on a header with cells A1:F12 selected', () => {
    const cellsSelected = () => {
      const onSelect = vi.fn()
      const h = setup({}, { onSelect })
      h.sel.set({ r0: 0, c0: 0, r1: 11, c1: 5, mode: 'cell' })
      return { ...h, onSelect }
    }

    it('selects all of their columns', () => {
      const h = cellsSelected()
      h.hit({ kind: 'colHeader', col: 2 })
      h.down({ button: 2 })
      expect(h.sel.range()).toEqual({ r0: 0, c0: 0, r1: 99, c1: 5, mode: 'col' })
      expect(h.onSelect).toHaveBeenLastCalledWith('A:F')
    })

    it('selects all of their rows', () => {
      const h = cellsSelected()
      h.hit({ kind: 'rowHeader', row: 4 })
      h.down({ button: 2 })
      expect(h.sel.range()).toEqual({ r0: 0, c0: 0, r1: 11, c1: 25, mode: 'row' })
      expect(h.onSelect).toHaveBeenLastCalledWith('1:12')
    })

    it('selects only a header outside them', () => {
      const h = cellsSelected()
      h.hit({ kind: 'colHeader', col: 8 })
      h.down({ button: 2 })
      expect(h.sel.range()).toEqual({ r0: 0, c0: 8, r1: 99, c1: 8, mode: 'col' })
      h.sel.set({ r0: 0, c0: 0, r1: 11, c1: 5, mode: 'cell' })
      h.hit({ kind: 'rowHeader', row: 20 })
      h.down({ button: 2 })
      expect(h.sel.range()).toEqual({ r0: 20, c0: 0, r1: 20, c1: 25, mode: 'row' })
    })

    it('a left-click selects only the header clicked', () => {
      const h = cellsSelected()
      h.hit({ kind: 'colHeader', col: 2 })
      h.down()
      expect(h.sel.range()).toEqual({ r0: 0, c0: 2, r1: 99, c1: 2, mode: 'col' })
    })

    it('then a right-click on the other header selects the rows or columns of those cells', () => {
      const h = cellsSelected()
      h.hit({ kind: 'colHeader', col: 2 })
      h.down({ button: 2 })
      h.hit({ kind: 'rowHeader', row: 4 })
      h.down({ button: 2 })
      expect(h.sel.range()).toEqual({ r0: 0, c0: 0, r1: 11, c1: 25, mode: 'row' })
      h.sel.set({ r0: 0, c0: 0, r1: 11, c1: 5, mode: 'cell' })
      h.hit({ kind: 'rowHeader', row: 4 })
      h.down({ button: 2 })
      h.hit({ kind: 'colHeader', col: 2 })
      h.down({ button: 2 })
      expect(h.sel.range()).toEqual({ r0: 0, c0: 0, r1: 99, c1: 5, mode: 'col' })
    })

    it('a right-click on a row header after columns picked by hand selects only that row', () => {
      const h = cellsSelected()
      h.hit({ kind: 'colHeader', col: 2 })
      h.down({ button: 2 })
      h.hit({ kind: 'colHeader', col: 0 })
      h.down()
      h.hit({ kind: 'colHeader', col: 5 })
      h.down({ shiftKey: true })
      h.hit({ kind: 'rowHeader', row: 4 })
      h.down({ button: 2 })
      expect(h.sel.range()).toEqual({ r0: 4, c0: 0, r1: 4, c1: 25, mode: 'row' })
    })
  })

  it.each<Hit>([
    { kind: 'rowHeader', row: 10 },
    { kind: 'colHeader', col: 3 },
  ])('a right-click on a $kind keeps the whole sheet selected', (hit) => {
    const h = setup()
    h.sel.set({ r0: 0, c0: 0, r1: 99, c1: 25, mode: 'all' })
    h.hit(hit)
    h.down({ button: 2 })
    expect(h.sel.range()).toEqual({ r0: 0, c0: 0, r1: 99, c1: 25, mode: 'all' })
  })
})

describe('drag across headers', () => {
  it('selects the columns passed over, growing and shrinking live, and does not move them', () => {
    const onSelect = vi.fn()
    const onColMove = vi.fn()
    const h = setup({}, { onSelect, onColMove })
    h.hit({ kind: 'colHeader', col: 1 })
    h.overCol(1)
    h.down({ clientX: 0, clientY: 0 })
    h.overCol(3)
    h.move({ clientX: 300, clientY: 0 })
    h.docMove({ clientX: 300, clientY: 0 })
    expect(h.sel.range()).toEqual({ r0: 0, c0: 1, r1: 99, c1: 3, mode: 'col' })
    expect(onSelect).toHaveBeenLastCalledWith('B:D')
    expect(h.mouse.colDrag()?.moved ?? false).toBe(false)
    expect(h.mouse.selecting()).toBe(true)
    h.overCol(0)
    h.move({ clientX: 100, clientY: 10 })
    expect(h.sel.range()).toEqual({ r0: 0, c0: 0, r1: 99, c1: 1, mode: 'col' })
    expect(onSelect).toHaveBeenLastCalledWith('A:B')
    h.up()
    expect(onColMove).not.toHaveBeenCalled()
    expect(h.mouse.selecting()).toBe(false)
    h.overCol(5)
    h.move()
    expect(h.sel.range()).toMatchObject({ c0: 0, c1: 1 })
  })

  it('selects the rows passed over, growing and shrinking live, and does not move them', () => {
    const onSelect = vi.fn()
    const onRowMove = vi.fn()
    const h = setup({}, { onSelect, onRowMove })
    h.hit({ kind: 'rowHeader', row: 4 })
    h.overRow(4)
    h.down({ clientX: 0, clientY: 0 })
    h.overRow(7)
    h.move({ clientX: 0, clientY: 300 })
    h.docMove({ clientX: 0, clientY: 300 })
    expect(h.sel.range()).toEqual({ r0: 4, c0: 0, r1: 7, c1: 25, mode: 'row' })
    expect(onSelect).toHaveBeenLastCalledWith('5:8')
    expect(h.mouse.rowDrag()?.moved ?? false).toBe(false)
    h.overRow(2)
    h.move({ clientX: 10, clientY: 100 })
    expect(h.sel.range()).toEqual({ r0: 2, c0: 0, r1: 4, c1: 25, mode: 'row' })
    expect(onSelect).toHaveBeenLastCalledWith('3:5')
    h.up()
    expect(onRowMove).not.toHaveBeenCalled()
  })

  it('keeps following the column under the mouse below the header, in the cells', () => {
    const h = setup()
    h.hit({ kind: 'colHeader', col: 1 })
    h.down()
    h.over(40, 4)
    h.move()
    expect(h.sel.range()).toEqual({ r0: 0, c0: 1, r1: 99, c1: 4, mode: 'col' })
  })

  it('scrolls only sideways for columns and only up or down for rows', () => {
    const h = setup()
    h.hit({ kind: 'colHeader', col: 1 })
    h.down()
    h.overCol(6)
    h.move()
    expect(h.opts.reveal).toHaveBeenLastCalledWith(-1, 6)
    h.up()
    h.overCol(null)
    h.hit({ kind: 'rowHeader', row: 1 })
    h.down()
    h.overRow(30)
    h.move()
    expect(h.opts.reveal).toHaveBeenLastCalledWith(30, -1)
  })

  describe('at the grid edge', () => {
    afterEach(() => vi.useRealTimers())

    it('keeps stepping columns while the mouse rests past the right edge, then stops', () => {
      vi.useFakeTimers()
      const h = setup()
      h.hit({ kind: 'colHeader', col: 1 })
      h.down()
      h.move({ clientX: 995, clientY: 10 })
      expect(h.sel.range()).toMatchObject({ mode: 'col', c0: 1, c1: 2 })
      vi.advanceTimersByTime(150)
      expect(h.sel.range()).toMatchObject({ c0: 1, c1: 5 })
      expect(h.opts.reveal).toHaveBeenLastCalledWith(-1, 5)
      h.docMove({ clientX: 1100, clientY: 10 })
      vi.advanceTimersByTime(50)
      expect(h.sel.range()).toMatchObject({ c1: 6 })
      h.overCol(4)
      h.move({ clientX: 500, clientY: 10 })
      vi.advanceTimersByTime(500)
      expect(h.sel.range()).toMatchObject({ c0: 1, c1: 4 })
    })

    it('steps back over the row header and stops at column A', () => {
      vi.useFakeTimers()
      const h = setup()
      h.hit({ kind: 'colHeader', col: 2 })
      h.down()
      h.move({ clientX: 20, clientY: 10 })
      vi.advanceTimersByTime(1000)
      expect(h.sel.range()).toMatchObject({ mode: 'col', c0: 0, c1: 2 })
    })

    it('steps rows past the bottom edge and stops on release', () => {
      vi.useFakeTimers()
      const h = setup()
      h.hit({ kind: 'rowHeader', row: 3 })
      h.down()
      h.docMove({ clientX: 10, clientY: 650 })
      vi.advanceTimersByTime(100)
      expect(h.sel.range()).toMatchObject({ mode: 'row', r0: 3, r1: 6 })
      expect(h.opts.reveal).toHaveBeenLastCalledWith(6, -1)
      h.docUp()
      vi.advanceTimersByTime(500)
      expect(h.sel.range()).toMatchObject({ r0: 3, r1: 6 })
    })
  })

  it('selects for viewers too', () => {
    const h = setup({ canEdit: () => false }, { onColMove: vi.fn() })
    h.hit({ kind: 'colHeader', col: 2 })
    h.down()
    h.up()
    h.down()
    h.overCol(4)
    h.move()
    expect(h.sel.range()).toMatchObject({ mode: 'col', c0: 2, c1: 4 })
  })

  it('shows the fill crosshair to editors only', () => {
    const onFillHandle = () => true
    const editor = setup({ hits: { at: () => ({ kind: 'none' }), onFillHandle } })
    editor.move()
    expect(editor.canvas.style.cursor).toBe('crosshair')
    const viewer = setup({
      canEdit: () => false,
      hits: { at: () => ({ kind: 'none' }), onFillHandle },
    })
    viewer.move()
    expect(viewer.canvas.style.cursor).toBe('default')
  })

  it('shows the grab hand only over headers that are already selected', () => {
    const h = setup({}, { onColMove: vi.fn(), onRowMove: vi.fn() })
    h.overCol(2)
    h.move()
    expect(h.canvas.style.cursor).toBe('default')
    h.hit({ kind: 'colHeader', col: 2 })
    h.down()
    h.up()
    h.move()
    expect(h.canvas.style.cursor).toBe('grab')
    h.overCol(null)
    h.overRow(5)
    h.move()
    expect(h.canvas.style.cursor).toBe('default')
  })

  it('a shift-press extends from the anchor and keeps extending while dragging', () => {
    const h = setup()
    h.hit({ kind: 'colHeader', col: 1 })
    h.down()
    h.up()
    h.hit({ kind: 'colHeader', col: 3 })
    h.down({ shiftKey: true })
    expect(h.sel.range()).toMatchObject({ mode: 'col', c0: 1, c1: 3 })
    h.overCol(5)
    h.move()
    expect(h.sel.range()).toMatchObject({ mode: 'col', c0: 1, c1: 5 })
  })
})

describe('resize', () => {
  it('dragging a column edge sets the width, divided by zoom, and reports the end', () => {
    const onResizeEnd = vi.fn()
    const h = setup({ getZoom: () => 2 }, { onResizeEnd })
    h.hit({ kind: 'colResize', col: 2 })
    h.down({ clientX: 300 })
    h.docMove({ clientX: 340 })
    expect(h.widths[2]).toBe(120)
    h.up()
    expect(onResizeEnd).toHaveBeenCalledTimes(1)
  })

  it('resizes every selected column when the edge is inside the selection', () => {
    const h = setup()
    h.sel.mode = 'col'
    h.sel.anchor = { r: 0, c: 1 }
    h.sel.head = { r: 99, c: 3 }
    h.hit({ kind: 'colResize', col: 2 })
    h.down({ clientX: 0 })
    h.docMove({ clientX: 50 })
    expect(h.opts.setColWidths).toHaveBeenLastCalledWith([1, 2, 3], 150)
  })
})

describe('fill handle', () => {
  it('dragging past the threshold and releasing reports the fill', () => {
    const onFill = vi.fn()
    const h = setup({}, { onFill })
    h.hit({ kind: 'fillHandle' })
    h.down({ clientX: 0, clientY: 0 })
    h.over(4, 0)
    h.move({ clientX: 2, clientY: 2 })
    expect(h.sel.range().r1).toBe(0)
    h.move({ clientX: 0, clientY: 40 })
    expect(h.sel.range().r1).toBe(0)
    expect(h.mouse.fillTarget()).toEqual({ r0: 0, c0: 0, r1: 4, c1: 0 })
    h.up()
    expect(h.mouse.fillTarget()).toBeNull()
    expect(onFill).toHaveBeenCalledWith(
      { r0: 0, c0: 0, r1: 0, c1: 0 },
      expect.objectContaining({ r1: 4 }),
      { withModifier: false },
    )
  })
})

describe('column move', () => {
  it('drags a selected header past the threshold and reports the drop column', () => {
    const onColMove = vi.fn()
    const h = setup({}, { onColMove })
    h.hit({ kind: 'colHeader', col: 1 })
    h.down()
    h.up()
    h.down({ clientX: 0, clientY: 0 })
    h.docMove({ clientX: 30, clientY: 0 })
    expect(h.mouse.colDrag()).toMatchObject({ fromCol: 1, moved: true, insertCol: 4 })
    h.up()
    expect(onColMove).toHaveBeenCalledWith(1, 4, 1)
    expect(h.mouse.colDrag()).toBeNull()
  })

  it('moves a selected block of columns together', () => {
    const onColMove = vi.fn()
    const h = setup({}, { onColMove })
    h.hit({ kind: 'colHeader', col: 1 })
    h.down()
    h.up()
    h.hit({ kind: 'colHeader', col: 3 })
    h.down({ shiftKey: true })
    h.up()
    h.hit({ kind: 'colHeader', col: 2 })
    h.down({ clientX: 0, clientY: 0 })
    h.docMove({ clientX: 30, clientY: 0 })
    h.up()
    expect(onColMove).toHaveBeenCalledWith(1, 4, 3)
  })

  it('is not armed for viewers', () => {
    const h = setup({ canEdit: () => false }, { onColMove: vi.fn() })
    h.hit({ kind: 'colHeader', col: 1 })
    h.down()
    expect(h.mouse.colDrag()).toBeNull()
  })
})

describe('row move', () => {
  it('drags a selected row header past the threshold and reports the drop row', () => {
    const onRowMove = vi.fn()
    const h = setup({}, { onRowMove })
    h.hit({ kind: 'rowHeader', row: 2 })
    h.down()
    h.up()
    h.down({ clientX: 0, clientY: 0 })
    expect(h.sel.range()).toMatchObject({ mode: 'row', r0: 2, r1: 2 })
    h.docMove({ clientX: 0, clientY: 30 })
    expect(h.mouse.rowDrag()).toMatchObject({ fromRow: 2, moved: true, insertRow: 6 })
    h.up()
    expect(onRowMove).toHaveBeenCalledWith(2, 6, 1)
    expect(h.mouse.rowDrag()).toBeNull()
  })

  it('moves a selected block of rows together', () => {
    const onRowMove = vi.fn()
    const h = setup({}, { onRowMove })
    h.hit({ kind: 'rowHeader', row: 1 })
    h.down()
    h.up()
    h.hit({ kind: 'rowHeader', row: 3 })
    h.down({ shiftKey: true })
    h.up()
    h.hit({ kind: 'rowHeader', row: 2 })
    h.down({ clientX: 0, clientY: 0 })
    expect(h.sel.range()).toMatchObject({ mode: 'row', r0: 1, r1: 3 })
    h.docMove({ clientX: 0, clientY: 30 })
    h.up()
    expect(onRowMove).toHaveBeenCalledWith(1, 6, 3)
  })

  function blockOfRows(h: ReturnType<typeof setup>) {
    h.hit({ kind: 'rowHeader', row: 1 })
    h.down()
    h.up()
    h.hit({ kind: 'rowHeader', row: 3 })
    h.down({ shiftKey: true })
    h.up()
  }

  it('a click inside a selected block of rows selects just that row, released anywhere', () => {
    const onRowMove = vi.fn()
    const h = setup({}, { onRowMove })
    blockOfRows(h)
    h.hit({ kind: 'rowHeader', row: 2 })
    h.down()
    expect(h.sel.range()).toMatchObject({ mode: 'row', r0: 1, r1: 3 })
    h.docUp()
    expect(h.sel.range()).toMatchObject({ mode: 'row', r0: 2, r1: 2 })
    expect(onRowMove).not.toHaveBeenCalled()
  })

  it('a block dropped off the grid leaves the next click alone', () => {
    const onRowMove = vi.fn()
    const h = setup({}, { onRowMove })
    blockOfRows(h)
    h.hit({ kind: 'rowHeader', row: 2 })
    h.down({ clientX: 0, clientY: 0 })
    h.docMove({ clientX: 0, clientY: 30 })
    h.docUp()
    expect(onRowMove).toHaveBeenCalledWith(1, 6, 3)
    h.hit({ kind: 'cell', r: 7, c: 2 })
    h.down()
    h.up()
    expect(h.sel.range()).toMatchObject({ mode: 'cell', r0: 7, c0: 2, r1: 7, c1: 2 })
  })

  it('a click on a row header still selects just that row', () => {
    const onRowMove = vi.fn()
    const h = setup({}, { onRowMove })
    h.hit({ kind: 'rowHeader', row: 4 })
    h.down()
    h.up()
    expect(h.sel.range()).toMatchObject({ mode: 'row', r0: 4, r1: 4 })
    expect(onRowMove).not.toHaveBeenCalled()
  })

  it('is not armed for viewers', () => {
    const h = setup({ canEdit: () => false }, { onRowMove: vi.fn() })
    h.hit({ kind: 'rowHeader', row: 1 })
    h.down()
    expect(h.mouse.rowDrag()).toBeNull()
  })
})

describe('double-click', () => {
  it('on a cell opens the editor with its formula', () => {
    const h = setup()
    h.hit({ kind: 'cell', r: 1, c: 1 })
    h.dbl()
    expect(h.editor.open).toHaveBeenCalledWith('=A1*2', 'edit')
  })

  it('on a header or resize edge auto-fits', () => {
    const h = setup()
    h.hit({ kind: 'colHeader', col: 3 })
    h.dbl()
    h.hit({ kind: 'rowResize', row: 5 })
    h.dbl()
    expect(h.opts.autoFitCol).toHaveBeenCalledWith(3)
    expect(h.opts.autoFitRow).toHaveBeenCalledWith(5)
  })

  it('leaves sizes alone when the host does not allow resizing yet', () => {
    const h = setup({}, { canResize: () => false })
    const at = vi.spyOn(h.opts.hits, 'at')
    h.hit({ kind: 'colHeader', col: 3 })
    h.dbl()
    h.hit({ kind: 'rowResize', row: 5 })
    h.dbl()
    h.down({ clientX: 300 })
    expect(h.opts.autoFitCol).not.toHaveBeenCalled()
    expect(h.opts.autoFitRow).not.toHaveBeenCalled()
    expect(at).toHaveBeenLastCalledWith(300, expect.any(Number), expect.anything(), {
      resize: false,
      fill: true,
    })
  })

  it.each([
    { hit: { kind: 'rowResize', row: 5 }, fit: 'autoFitRow' },
    { hit: { kind: 'colResize', col: 5 }, fit: 'autoFitCol' },
  ] as const)(
    'records $fit from a double-click as one undo step, after the fit',
    async ({ hit, fit }) => {
      const onResizeEnd = vi.fn()
      const h = setup({}, { onResizeEnd })
      let finishFit = () => {}
      vi.mocked(h.opts[fit]).mockReturnValue(new Promise((done) => (finishFit = done)))
      h.hit(hit)
      h.dbl()
      await Promise.resolve()
      expect(h.opts[fit]).toHaveBeenCalledTimes(1)
      expect(onResizeEnd).not.toHaveBeenCalled()
      finishFit()
      await Promise.resolve()
      expect(onResizeEnd).toHaveBeenCalledTimes(1)
    },
  )

  it('lets the host drill into a pivot instead of editing', () => {
    const h = setup({}, { onPivotDrill: () => true })
    h.hit({ kind: 'cell', r: 1, c: 1 })
    h.dbl()
    expect(h.editor.open).not.toHaveBeenCalled()
  })

  it('does nothing for viewers', () => {
    const h = setup({ canEdit: () => false })
    h.hit({ kind: 'cell', r: 1, c: 1 })
    h.dbl()
    expect(h.editor.open).not.toHaveBeenCalled()
  })
})

describe('list dropdown', () => {
  it('opens on release when the click stayed put', () => {
    const onDropdownClick = vi.fn()
    const rule = { type: 'list' }
    const h = setup({ validationAt: () => rule }, { onDropdownClick })
    h.hit({ kind: 'cell', r: 1, c: 2 })
    h.over(1, 2)
    h.down({ clientX: 10, clientY: 10 })
    h.up({ clientX: 11, clientY: 10 })
    expect(onDropdownClick).toHaveBeenCalledWith('C2', rule, { x: 200, y: 40, w: 100 })
  })

  it('does not open after a drag', () => {
    const onDropdownClick = vi.fn()
    const h = setup({ validationAt: () => ({ type: 'list' }) }, { onDropdownClick })
    h.hit({ kind: 'cell', r: 1, c: 2 })
    h.over(1, 2)
    h.down({ clientX: 10, clientY: 10 })
    h.up({ clientX: 60, clientY: 10 })
    expect(onDropdownClick).not.toHaveBeenCalled()
  })
})

describe('wheel', () => {
  const wheel = (h: ReturnType<typeof setup>, init: WheelEventInit) => {
    const e = new WheelEvent('wheel', { cancelable: true, ...init })
    h.canvas.dispatchEvent(e)
    return e
  }

  it('scrolls a trackpad delta freely, divided by zoom', () => {
    const h = setup({ getZoom: () => 2 })
    wheel(h, { deltaX: 10, deltaY: 30 })
    expect(h.opts.scrollBy).toHaveBeenCalledWith(5, 15)
    expect(h.opts.wheelStep).not.toHaveBeenCalled()
  })

  it('steps 4 whole rows for one mouse notch, either way', () => {
    const h = setup({ getZoom: () => 1.25 })
    const e = wheel(h, { deltaY: 100 })
    expect(e.defaultPrevented).toBe(true)
    expect(h.opts.wheelStep).toHaveBeenLastCalledWith(0, 4)
    wheel(h, { deltaY: -100, deltaMode: 0 })
    expect(h.opts.wheelStep).toHaveBeenLastCalledWith(0, -4)
    expect(h.opts.scrollBy).not.toHaveBeenCalled()
  })

  it('counts a Windows-scaled fractional notch as one notch', () => {
    const h = setup()
    wheel(h, { deltaY: 251.28 })
    expect(h.opts.wheelStep).toHaveBeenCalledTimes(1)
    expect(h.opts.wheelStep).toHaveBeenLastCalledWith(0, 4)
  })

  it('counts a line-mode event as one notch', () => {
    const h = setup()
    wheel(h, { deltaY: 3, deltaMode: 1 })
    expect(h.opts.wheelStep).toHaveBeenLastCalledWith(0, 4)
  })

  it('steps whole columns for Shift+wheel, swapped by the browser or not', () => {
    const h = setup()
    wheel(h, { deltaY: 100, shiftKey: true })
    expect(h.opts.wheelStep).toHaveBeenLastCalledWith(4, 0)
    wheel(h, { deltaX: -100, shiftKey: true })
    expect(h.opts.wheelStep).toHaveBeenLastCalledWith(-4, 0)
  })

  it('keeps a big delta in a trackpad stream free', () => {
    const h = setup()
    wheel(h, { deltaY: 12 })
    wheel(h, { deltaY: 140 })
    expect(h.opts.scrollBy).toHaveBeenLastCalledWith(0, 140)
    expect(h.opts.wheelStep).not.toHaveBeenCalled()
  })

  it('keeps Cmd+wheel scrolling by pixels as before', () => {
    const h = setup()
    wheel(h, { deltaY: 100, metaKey: true })
    expect(h.opts.scrollBy).toHaveBeenLastCalledWith(0, 100)
    expect(h.opts.wheelStep).not.toHaveBeenCalled()
  })

  it('leaves Ctrl+wheel and trackpad pinch to the browser, which zooms the page', () => {
    const h = setup()
    const e = wheel(h, { deltaY: 100, ctrlKey: true })
    expect(e.defaultPrevented).toBe(false)
    expect(h.opts.scrollBy).not.toHaveBeenCalled()
    expect(h.opts.wheelStep).not.toHaveBeenCalled()
  })
})
