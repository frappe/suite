import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'

import { createViewModel } from '../core/view-model.js'
import { COL_HEADER_H, ROW_HEADER_W } from './constants.js'
import { createGeometry } from './geometry.js'
import { createViewport, watchPixelRatio, type ViewportOptions } from './viewport.js'

function setup(over: Partial<ViewportOptions> = {}) {
  const scroll = { x: 0, y: 0 }
  const freeze = { rows: 0, cols: 0 }
  let zoom = 1
  let ratio = 1
  const geo: ViewportOptions['geo'] = {
    colX: (c) => 50 + c * 100 - scroll.x,
    rowY: (r) => 24 + r * 20 - scroll.y,
    cw: () => 100,
    rh: () => 20,
    frozenW: () => freeze.cols * 100,
    frozenH: () => freeze.rows * 20,
  }
  const vp = createViewport({
    scroll,
    geo,
    totalCols: () => 100,
    totalRows: () => 1000,
    getZoom: () => zoom,
    getFreeze: () => freeze,
    rowHeaderW: 50,
    colHeaderH: 24,
    pixelRatio: () => ratio,
    ...over,
  })
  return {
    vp,
    geo,
    scroll,
    freeze,
    setZoom: (z: number) => {
      zoom = z
    },
    setRatio: (r: number) => {
      ratio = r
    },
  }
}

describe('viewport — layout', () => {
  it('sizes the canvas to the viewport', () => {
    const { vp } = setup()
    vp.setViewportSize(800, 600)
    expect(vp.layout()).toEqual({
      cssW: 800,
      cssH: 600,
      styleW: 800,
      styleH: 600,
      backingW: 800,
      backingH: 600,
    })
  })

  it('caps the canvas at the sheet extent', () => {
    const { vp } = setup({ totalCols: () => 3 })
    vp.setViewportSize(800, 600)
    expect(vp.layout().cssW).toBe(350)
  })

  it('shrinks the logical area with zoom, keeping the on-screen size', () => {
    const { vp, setZoom } = setup()
    setZoom(2)
    vp.setViewportSize(800, 600)
    const s = vp.layout()
    expect([s.cssW, s.cssH, s.styleW, s.styleH]).toEqual([400, 300, 800, 600])
  })

  it('reads the pixel ratio at every layout, not once', () => {
    const { vp, setRatio } = setup()
    vp.setViewportSize(800, 600)
    expect(vp.layout().backingW).toBe(800)
    setRatio(2)
    expect(vp.layout().backingW).toBe(1600)
  })
})

describe('viewport — scrolling', () => {
  it('clamps scrollTo to the sheet', () => {
    const { vp, scroll } = setup()
    vp.setViewportSize(800, 600)
    vp.layout()
    vp.scrollTo(-10, 1e9)
    expect(scroll).toEqual({ x: 0, y: 20024 + 12 - 600 })
  })

  it('reports the scroll model the scrollbars draw from', () => {
    const { vp } = setup()
    vp.setViewportSize(800, 600)
    vp.layout()
    vp.scrollTo(100, 200)
    expect(vp.scrollModel()).toEqual({
      x: { pos: 100, max: 10050 + 12 - 800, view: 800, content: 10050 },
      y: { pos: 200, max: 20024 + 12 - 600, view: 600, content: 20024 },
      viewportW: 800,
      viewportH: 600,
    })
  })

  it('ensureVisible scrolls down just enough to show a cell below the view', () => {
    const { vp, scroll } = setup()
    vp.setViewportSize(800, 600)
    vp.layout()
    vp.ensureVisible(40, 0)
    expect(scroll.y).toBe(844 - 600 + 12)
    expect(scroll.x).toBe(0)
  })

  it('ensureVisible scrolls back up to a cell above the view', () => {
    const { vp, scroll } = setup()
    vp.setViewportSize(800, 600)
    vp.layout()
    vp.scrollTo(0, 1000)
    vp.ensureVisible(10, 0)
    expect(scroll.y).toBe(1000 - (24 - (24 + 200 - 1000)))
  })

  it('ensureVisible keeps A1 at the top-left before the grid has a size', () => {
    const { vp, scroll } = setup()
    vp.ensureVisible(0, 0)
    vp.setViewportSize(800, 600)
    vp.layout()
    expect(scroll).toEqual({ x: 0, y: 0 })
  })

  it('ensureVisible keeps A1 at the top-left while the grid is laid out at zero size', () => {
    const { vp, scroll } = setup()
    vp.setViewportSize(0, 0)
    vp.layout()
    vp.ensureVisible(0, 0)
    vp.setViewportSize(800, 600)
    vp.layout()
    expect(scroll).toEqual({ x: 0, y: 0 })
  })

  it('ensureVisible asked before the grid has a size shows the cell once it has one', () => {
    const { vp, scroll } = setup()
    vp.ensureVisible(40, 0)
    vp.setViewportSize(800, 600)
    vp.layout()
    expect(scroll.y).toBe(844 - 600 + 12)
  })

  it('scrollToTopLeft puts a cell at the top-left of the view', () => {
    const { vp, scroll } = setup()
    vp.setViewportSize(800, 600)
    vp.layout()
    vp.scrollToTopLeft(49, 2)
    expect(scroll).toEqual({ x: 200, y: 980 })
  })

  it('scrollToTopLeft asked before the grid has a size puts the cell there once it has one', () => {
    const { vp, scroll } = setup()
    vp.scrollToTopLeft(49, 0)
    vp.setViewportSize(800, 600)
    vp.layout()
    expect(scroll).toEqual({ x: 0, y: 980 })
  })

  it('scrollToTopLeft puts the cell right after the frozen panes', () => {
    const { vp, scroll, freeze } = setup()
    freeze.rows = 2
    vp.setViewportSize(800, 600)
    vp.layout()
    vp.scrollToTopLeft(49, 0)
    expect(scroll.y).toBe(940)
  })

  it('still scrolls vertically for a cell in a frozen column', () => {
    const { vp, scroll, freeze } = setup()
    freeze.cols = 1
    vp.setViewportSize(800, 600)
    vp.layout()
    vp.ensureVisible(40, 0)
    expect(scroll.y).toBeGreaterThan(0)
    expect(scroll.x).toBe(0)
  })
})

describe('viewport — room for the scrollbars', () => {
  const BAR = 12
  const last = (n: number) => n - 1

  it.each([
    { zoom: 1, rows: 0, cols: 0 },
    { zoom: 1.25, rows: 0, cols: 0 },
    { zoom: 1, rows: 2, cols: 1 },
    { zoom: 1.25, rows: 2, cols: 1 },
  ])('scrolls the last row and column clear of the bars: %o', ({ zoom, rows, cols }) => {
    const vm = createViewModel()
    vm.setFreeze(rows, cols)
    vm.setZoom(zoom)
    const geo = createGeometry(vm)
    const { vp } = setup({
      scroll: vm.scroll,
      geo,
      totalCols: geo.totalCols,
      totalRows: geo.totalRows,
      getZoom: () => vm.zoom,
      getFreeze: () => vm.freeze,
      rowHeaderW: ROW_HEADER_W,
      colHeaderH: COL_HEADER_H,
    })
    vp.setViewportSize(800, 600)
    vp.layout()
    vp.scrollTo(1e9, 1e9)
    const c = last(geo.totalCols())
    const r = last(geo.totalRows())
    expect((geo.colX(c) + geo.cw(c)) * zoom).toBeCloseTo(800 - BAR)
    expect((geo.rowY(r) + geo.rh(r)) * zoom).toBeCloseTo(600 - BAR)
  })

  it('moves the selection clear of the bars at every zoom', () => {
    const { vp, geo, setZoom } = setup()
    for (const zoom of [0.5, 1, 1.25]) {
      setZoom(zoom)
      vp.setViewportSize(800, 600)
      vp.layout()
      vp.scrollTo(0, 0)
      vp.ensureVisible(500, 50)
      expect((geo.colX(50) + 100) * zoom).toBeLessThanOrEqual(800 - BAR)
      expect((geo.rowY(500) + 20) * zoom).toBeLessThanOrEqual(600 - BAR)
      vp.ensureVisible(last(1000), last(100))
      expect((geo.colX(last(100)) + 100) * zoom).toBeCloseTo(800 - BAR)
      expect((geo.rowY(last(1000)) + 20) * zoom).toBeCloseTo(600 - BAR)
    }
  })

  it('lets a column that only the vertical bar covers scroll out from under it', () => {
    const { vp } = setup({ totalCols: () => 7 })
    vp.setViewportSize(755, 600)
    vp.layout()
    const m = vp.scrollModel()
    expect(m.x.max).toBe(750 + BAR - 755)
    expect(m.y.max).toBe(20024 + BAR - 600)
  })

  it('adds no scrolling to a sheet that fits', () => {
    const { vp } = setup({ totalCols: () => 7, totalRows: () => 10 })
    vp.setViewportSize(755, 230)
    vp.layout()
    const m = vp.scrollModel()
    expect([m.x.max, m.y.max]).toEqual([0, 0])
  })
})

describe('watchPixelRatio', () => {
  it('fires on a ratio change and re-arms for the new ratio', () => {
    const queries: { media: string; listeners: (() => void)[] }[] = []
    const win = fromPartial<Window>({
      devicePixelRatio: 1,
      matchMedia(media: string) {
        const q = { media, listeners: fromPartial<(() => void)[]>([]) }
        queries.push(q)
        return {
          addEventListener: (_: string, cb: () => void) => q.listeners.push(cb),
          removeEventListener: (_: string, cb: () => void) => {
            q.listeners = q.listeners.filter((l) => l !== cb)
          },
        }
      },
    })
    const onChange = vi.fn()
    const stop = watchPixelRatio(onChange, win)
    expect(queries[0]!.media).toBe('(resolution: 1dppx)')

    Object.defineProperty(win, 'devicePixelRatio', { value: 2, configurable: true })
    queries[0]!.listeners[0]!()
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(queries[1]!.media).toBe('(resolution: 2dppx)')
    expect(queries[0]!.listeners).toHaveLength(0)

    stop()
    expect(queries[1]!.listeners).toHaveLength(0)
  })

  it('is a no-op where matchMedia does not exist', () => {
    expect(() => watchPixelRatio(() => {}, fromPartial<Window>({}))()).not.toThrow()
  })
})
