import { getTextWrap, lineHeightFor, wrapLines } from '../utils/text-wrap.js'
import { applyCellFont, cellFontPx, cellFontWeight, chipFont } from './chip-geometry.js'
import {
  ACTIVE_W,
  COLORS,
  DEFAULT_FONT_SIZE,
  FONT_FAMILY,
  GRID_LINE,
  OUTLINE_W,
  ROW_HEADER_W,
  trackingPx,
} from './constants.js'
import type { EditorFormat, EditorOverlay } from './input/editor.js'
import { inkFor, textAlignOf } from './painters/cell-text-style.js'
import { cellMidY, centredBaseline, firstLineMid } from './painters/text-anchor.js'

const CARET_ROOM = 2

const FALLBACK = { ascent: 0.96875, descent: 0.2421875, cap: 0.727, emAscent: 0.8, emDescent: 0.2 }

function canvasRow(k: number, y: number): number {
  return Math.floor(Math.fround(Math.fround(k) * Math.fround(y)) + 0.5)
}

export interface Overlay extends EditorOverlay {
  remove(): void
}

interface Box {
  x: number
  y: number
  w: number
  h: number
  fmt: EditorFormat
  zoom: number
}

export function createOverlay(parent: HTMLElement): Overlay {
  const el = document.createElement('textarea')
  el.rows = 1
  el.wrap = 'off'
  el.spellcheck = false
  el.autocomplete = 'off'
  el.style.cssText = [
    'position:absolute',
    'display:none',
    'box-sizing:border-box',
    `border:${ACTIVE_W}px solid ${COLORS.selBorder}`,
    'background:var(--surface-base, #FFFFFF)',
    'padding:0 4px',
    `font-size:${DEFAULT_FONT_SIZE}px`,
    `font-family:${FONT_FAMILY}`,
    'font-feature-settings:inherit',
    'font-optical-sizing:inherit',
    'letter-spacing:0',
    'word-spacing:0',
    `color:${COLORS.cellText}`,
    'outline:none',
    'box-shadow:none',
    'resize:none',
    'overflow:hidden',
    '-webkit-appearance:none',
    'appearance:none',
    'z-index:var(--sn-z-grid-editor)',
  ].join(';')
  parent.appendChild(el)

  let baseH = 0
  let borderW = ACTIVE_W
  let usedBorder = ACTIVE_W
  let span = OUTLINE_W
  let measureCtx: OffscreenCanvasRenderingContext2D | null | undefined
  let box: Box | null = null
  let openLines = 1
  const baselines = new Map<string, number | null>()
  let probe: HTMLDivElement | null = null
  let mark: HTMLSpanElement | null = null

  function position(
    x: number,
    y: number,
    w: number,
    h: number,
    fmt: EditorFormat = {},
    zoom = 1,
  ): void {
    box = { x, y, w, h, fmt, zoom }
    _layout(box)
  }

  function _layout({ x, y, w, h, fmt, zoom }: Box): void {
    borderW = ACTIVE_W * zoom
    span = OUTLINE_W * zoom
    const outer = (GRID_LINE - OUTLINE_W / 2) * zoom
    el.style.left = x * zoom + outer + 'px'
    el.style.top = y * zoom + outer + 'px'
    el.style.width = w * zoom + span + 'px'
    el.style.height = h * zoom + span + 'px'
    el.style.borderWidth = borderW + 'px'
    usedBorder = parseFloat(getComputedStyle(el).borderTopWidth) || borderW
    const inner = outer + usedBorder
    const innerRight = -outer - span + usedBorder
    el.style.paddingLeft = (4 + (fmt.iconInset || 0)) * zoom - inner + 'px'
    el.style.paddingRight = (4 + (fmt.rightInset || 0)) * zoom - innerRight + 'px'
    el.style.fontWeight = String(cellFontWeight(fmt))
    el.style.fontStyle = fmt.italic ? 'italic' : 'normal'
    const size0 = cellFontPx(fmt)
    const size = size0 * zoom
    el.style.fontSize = size + 'px'
    el.style.letterSpacing = trackingPx(size0) * zoom + 'px'
    el.style.fontFamily = fmt.fontFamily || FONT_FAMILY
    el.style.setProperty('font-variation-settings', `"opsz" ${size0}`)
    el.style.textAlign = textAlignOf(fmt.align)
    const deco = [
      (fmt.underline || fmt.hyperlink) && 'underline',
      fmt.strikethrough && 'line-through',
    ]
      .filter(Boolean)
      .join(' ')
    el.style.textDecoration = deco || 'none'
    el.style.color = inkFor(fmt)
    el.style.backgroundColor = fmt.backgroundColor || COLORS.white
    el.style.borderColor = COLORS.selBorder
    const wrap = getTextWrap(fmt) === 'wrap'
    el.wrap = wrap ? 'soft' : 'off'
    let lineH = lineHeightFor(fmt) * zoom
    const drawn = _metrics(chipFont(fmt), size0)
    const css = _metrics(_font(size), size)
    const multi = wrap || openLines > 1
    const baseline0 = _canvasBaseline(h, fmt, multi, drawn)
    if (fmt.underline || fmt.hyperlink) {
      const mid = y + _canvasMid(h, fmt, multi)
      el.style.textUnderlineOffset = (Math.floor(mid + 8) - y - baseline0) * zoom + 'px'
      el.style.textDecorationThickness = zoom + 'px'
    } else {
      el.style.textUnderlineOffset = ''
      el.style.textDecorationThickness = ''
    }
    let baseline = baseline0 * zoom
    const baselineInLine = (lh: number) =>
      _layoutBaseline(lh) ?? (lh - css.ascent - css.descent) / 2 + css.ascent
    const dpr = globalThis.devicePixelRatio || 1
    if (_layoutBaseline(lineH) !== null) {
      const top = parent.getBoundingClientRect().top
      const k = dpr * zoom
      const first = canvasRow(k, y + baseline0)
      const pitch = lineHeightFor(fmt)
      let lo = -0.5
      let hi = 0.5
      for (let i = 1; i < (multi ? openLines : 1); i++) {
        const off = canvasRow(k, y + baseline0 + i * pitch) - first - i * pitch * k
        lo = Math.max(lo, off - 0.5)
        hi = Math.min(hi, off + 0.5)
      }
      const margin = Math.min(0.125, (hi - lo) / 2)
      const nudge = Math.min(Math.max(0.25, lo + margin), hi - margin)
      baseline = (Math.round(top * dpr) + first + nudge) / dpr - top - y * zoom
    }
    let padTop = baseline - inner - baselineInLine(lineH)
    for (let pass = 0; padTop < 0 && !multi && lineH > 0 && pass < 4; pass++) {
      lineH = Math.max(0, lineH + (pass === 0 ? 2 * padTop : Math.min(2 * padTop, -1 / dpr)))
      padTop = baseline - inner - baselineInLine(lineH)
    }
    el.style.lineHeight = lineH + 'px'
    el.style.paddingTop = Math.max(0, padTop) + 'px'
    baseH = h * zoom + span
    _fitWidth()
  }

  function _fitWidth(): void {
    if (!box) return
    const { x, w, fmt, zoom } = box
    const left = x * zoom + (GRID_LINE - OUTLINE_W / 2) * zoom
    const width = w * zoom + span
    let growLeft = 0
    let growRight = 0
    const ctx = _measure()
    if (ctx && getTextWrap(fmt) !== 'wrap' && !el.value.includes('\n')) {
      applyCellFont(ctx, fmt)
      const inset = (fmt.iconInset || 0) + (fmt.rightInset || 0)
      const extra = (ctx.measureText(el.value).width + 8 + inset + CARET_ROOM - w) * zoom
      if (extra > 0) {
        const align = textAlignOf(fmt.align)
        growRight = align === 'left' ? extra : align === 'center' ? extra / 2 : 0
        growLeft = extra - growRight
        const roomRight = (parent.clientWidth || Infinity) - left - width
        const roomLeft = left - ROW_HEADER_W * zoom
        growRight = Math.max(0, Math.min(growRight, roomRight))
        growLeft = Math.max(0, Math.min(growLeft, roomLeft))
      }
    }
    el.style.left = left - growLeft + 'px'
    el.style.width = width + growLeft + growRight + 'px'
  }

  function _layoutBaseline(lineH: number): number | null {
    const st = el.style
    const key = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily} ${st.getPropertyValue('font-variation-settings')}/${lineH}@${globalThis.devicePixelRatio || 1}`
    const known = baselines.get(key)
    if (known !== undefined) return known
    if (!probe) {
      probe = document.createElement('div')
      probe.setAttribute('aria-hidden', 'true')
      probe.style.cssText = [
        'position:absolute',
        'left:0',
        'top:0',
        'visibility:hidden',
        'pointer-events:none',
        'white-space:pre',
        'margin:0',
        'padding:0',
        'border:0',
        'font-feature-settings:inherit',
        'font-optical-sizing:inherit',
      ].join(';')
      mark = document.createElement('span')
      mark.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline'
      probe.append('H', mark)
      parent.appendChild(probe)
    }
    const ps = probe.style
    ps.fontStyle = st.fontStyle
    ps.fontWeight = st.fontWeight
    ps.fontSize = st.fontSize
    ps.fontFamily = st.fontFamily
    ps.setProperty('font-variation-settings', st.getPropertyValue('font-variation-settings'))
    ps.lineHeight = lineH + 'px'
    const result =
      probe.offsetHeight > 0
        ? mark!.getBoundingClientRect().top - probe.getBoundingClientRect().top
        : null
    if (document.fonts?.status !== 'loading') baselines.set(key, result)
    return result
  }

  function _font(px: number): string {
    const st = el.style
    return `${st.fontStyle} ${st.fontWeight} ${px}px ${st.fontFamily}`
  }

  function _canvasBaseline(
    h: number,
    fmt: EditorFormat,
    multi: boolean,
    m: ReturnType<typeof _metrics>,
  ): number {
    if (multi) {
      const mid = firstLineMid(0, h, fmt.valign, openLines, lineHeightFor(fmt))
      return centredBaseline(mid, m.cap)
    }
    if (fmt.valign === 'top') return 4 + m.emAscent
    if (fmt.valign === 'bottom') return h - 4 - m.emDescent
    return centredBaseline(cellMidY(0, h), m.cap)
  }

  function _canvasMid(h: number, fmt: EditorFormat, multi: boolean): number {
    if (multi) return firstLineMid(0, h, fmt.valign, openLines, lineHeightFor(fmt))
    if (fmt.valign === 'top') return 11
    if (fmt.valign === 'bottom') return h - 11
    return cellMidY(0, h)
  }

  function _measure(): OffscreenCanvasRenderingContext2D | null {
    if (measureCtx === undefined)
      measureCtx =
        typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(1, 1).getContext('2d')
    return measureCtx
  }

  function _metrics(font: string, size: number) {
    const measure = _measure()
    const fb = {
      ascent: size * FALLBACK.ascent,
      descent: size * FALLBACK.descent,
      cap: size * FALLBACK.cap,
      emAscent: size * FALLBACK.emAscent,
      emDescent: size * FALLBACK.emDescent,
    }
    if (!measure) return fb
    measure.font = font
    measure.textBaseline = 'top'
    const top = measure.measureText('H').alphabeticBaseline
    measure.textBaseline = 'bottom'
    const bottom = measure.measureText('H').alphabeticBaseline
    measure.textBaseline = 'alphabetic'
    const t = measure.measureText('H')
    return {
      ascent: t.fontBoundingBoxAscent,
      descent: t.fontBoundingBoxDescent,
      cap: t.actualBoundingBoxAscent,
      emAscent: Number.isFinite(top) ? -top : fb.emAscent,
      emDescent: Number.isFinite(bottom) ? bottom : fb.emDescent,
    }
  }

  function _countLines(): number {
    const ctx = _measure()
    if (!box || !ctx || getTextWrap(box.fmt) !== 'wrap') return el.value.split('\n').length
    const { w, fmt } = box
    applyCellFont(ctx, fmt)
    const maxW = w - (fmt.iconInset || 0) - (fmt.rightInset || 0) - 8
    return wrapLines(el.value, maxW, (t) => ctx.measureText(t).width).length
  }

  function autosize(): void {
    _fitWidth()
    el.style.height = baseH + 'px'
    if (el.scrollHeight > el.clientHeight) el.style.height = el.scrollHeight + 2 * usedBorder + 'px'
  }
  el.addEventListener('input', autosize)

  function show(value: string): void {
    el.style.display = 'block'
    el.value = value
    openLines = _countLines()
    if (box && openLines > 1) _layout(box)
    autosize()
    el.focus()
    el.setSelectionRange(value.length, value.length)
  }

  function hide(): void {
    el.style.display = 'none'
    el.value = ''
    openLines = 1
  }

  function getValue(): string {
    return el.value
  }

  function remove(): void {
    el.remove()
    probe?.remove()
  }

  return { el, position, show, hide, getValue, remove }
}
