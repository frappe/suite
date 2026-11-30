export interface Scroll {
  x: number
  y: number
}

export interface ViewportGeometry {
  colX(c: number): number
  rowY(r: number): number
  cw(c: number): number
  rh(r: number): number
  frozenW?(): number
  frozenH?(): number
}

export interface ViewportOptions {
  scroll: Scroll
  geo: ViewportGeometry
  totalCols(): number
  totalRows(): number
  getZoom(): number
  getFreeze(): { rows: number; cols: number }
  rowHeaderW: number
  colHeaderH: number
  pixelRatio?(): number
}

export interface CanvasSize {
  cssW: number
  cssH: number
  styleW: number
  styleH: number
  backingW: number
  backingH: number
}

interface Axis {
  pos: number
  max: number
  view: number
  content: number
}

export interface ScrollModel {
  x: Axis
  y: Axis
  viewportW: number
  viewportH: number
}

export interface Viewport {
  setViewportSize(w: number, h: number): void
  layout(): CanvasSize
  scrollTo(x: number, y: number): void
  clampScroll(): void
  ensureVisible(r: number, c: number): void
  scrollModel(): ScrollModel
  readonly cssW: number
  readonly cssH: number
  readonly viewportW: number
  readonly viewportH: number
}

const EDGE_PAD = 8

export function createViewport(o: ViewportOptions): Viewport {
  const pixelRatio = o.pixelRatio ?? (() => window.devicePixelRatio || 1)
  let viewportW = 0,
    viewportH = 0
  let cssW = 0,
    cssH = 0
  let contentW = o.rowHeaderW,
    contentH = o.colHeaderH

  function recomputeExtent(): void {
    let w = 0
    for (let c = 0, n = o.totalCols(); c < n; c++) w += o.geo.cw(c)
    let h = 0
    for (let r = 0, n = o.totalRows(); r < n; r++) h += o.geo.rh(r)
    contentW = w + o.rowHeaderW
    contentH = h + o.colHeaderH
  }

  const maxScrollX = () => Math.max(0, contentW - cssW)
  const maxScrollY = () => Math.max(0, contentH - cssH)

  function clampScroll(): void {
    o.scroll.x = Math.max(0, Math.min(o.scroll.x, maxScrollX()))
    o.scroll.y = Math.max(0, Math.min(o.scroll.y, maxScrollY()))
  }

  function layout(): CanvasSize {
    recomputeExtent()
    const zoom = o.getZoom()
    cssW = Math.min(viewportW / zoom, contentW)
    cssH = Math.min(viewportH / zoom, contentH)
    const styleW = cssW * zoom
    const styleH = cssH * zoom
    const dpr = pixelRatio()
    clampScroll()
    return {
      cssW,
      cssH,
      styleW,
      styleH,
      backingW: Math.round(styleW * dpr),
      backingH: Math.round(styleH * dpr),
    }
  }

  function ensureVisible(r: number, c: number): void {
    const freeze = o.getFreeze()
    if (c >= (freeze.cols || 0)) {
      const minX = o.rowHeaderW + (o.geo.frozenW?.() ?? 0)
      const x = o.geo.colX(c),
        w = o.geo.cw(c)
      if (x < minX) o.scroll.x = Math.max(0, o.scroll.x - (minX - x))
      else if (x + w > cssW) o.scroll.x += x + w - cssW + EDGE_PAD
    }
    if (r >= (freeze.rows || 0)) {
      const minY = o.colHeaderH + (o.geo.frozenH?.() ?? 0)
      const y = o.geo.rowY(r),
        h = o.geo.rh(r)
      if (y < minY) o.scroll.y = Math.max(0, o.scroll.y - (minY - y))
      else if (y + h > cssH) o.scroll.y += y + h - cssH + EDGE_PAD
    }
    clampScroll()
  }

  recomputeExtent()

  return {
    setViewportSize(w, h) {
      viewportW = w
      viewportH = h
    },
    layout,
    scrollTo(x, y) {
      o.scroll.x = x
      o.scroll.y = y
      clampScroll()
    },
    clampScroll,
    ensureVisible,
    scrollModel: () => ({
      x: { pos: o.scroll.x, max: maxScrollX(), view: cssW, content: contentW },
      y: { pos: o.scroll.y, max: maxScrollY(), view: cssH, content: contentH },
      viewportW,
      viewportH,
    }),
    get cssW() {
      return cssW
    },
    get cssH() {
      return cssH
    },
    get viewportW() {
      return viewportW
    },
    get viewportH() {
      return viewportH
    },
  }
}

export function watchPixelRatio(onChange: () => void, win: Window = window): () => void {
  if (typeof win.matchMedia !== 'function') return () => {}
  let query: MediaQueryList | null = null
  const handler = () => {
    arm()
    onChange()
  }
  function arm(): void {
    query?.removeEventListener('change', handler)
    query = win.matchMedia(`(resolution: ${win.devicePixelRatio || 1}dppx)`)
    query.addEventListener('change', handler)
  }
  arm()
  return () => query?.removeEventListener('change', handler)
}
