import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { cellId } from '../utils/cells.js'
import { createEditor, type EditorOverlay } from './input/editor.js'
import { createOverlay } from './overlay.js'
import { createRenderer } from './renderer.js'

const CHAR_W = 7

function recordingCtx() {
  const texts: string[] = []
  const state = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    lineDashOffset: 0,
    globalAlpha: 1,
  } satisfies Record<string, unknown>
  const ctx = new Proxy<Record<string, unknown>>(state, {
    get(target, key: string) {
      if (key in target) return target[key]
      if (key === 'measureText') return (t: string) => ({ width: String(t).length * CHAR_W })
      if (key === 'fillText') return (t: string) => texts.push(String(t))
      return () => {}
    },
    set(target, key: string, value) {
      target[key] = value
      return true
    },
  })
  return { ctx, texts }
}

function paint(editing: boolean) {
  const { ctx, texts } = recordingCtx()
  const renderer = createRenderer(fromPartial(ctx), {
    cw: () => 100,
    rh: () => 24,
    colX: (c: number) => 50 + c * 100,
    rowY: (r: number) => 24 + r * 24,
    firstVisCol: () => 0,
    firstVisRow: () => 0,
    lastVisCol: () => 5,
    lastVisRow: () => 6,
    frozenW: () => 0,
    frozenH: () => 0,
    totalRows: () => 1000,
    totalCols: () => 26,
    hiddenByHandFrom: () => false,
  })
  const values = new Map([
    [cellId(2, 2), 'a long value that spills well past its own column'],
    [cellId(3, 2), 'neighbour'],
  ])
  renderer.render(
    fromPartial({
      cssW: 700,
      cssH: 200,
      getValue: (id: string) => values.get(id) ?? '',
      cells: { getStyle: () => ({}) },
      sel: { r: 2, c: 2 },
      selEnd: { r: 2, c: 2 },
      selMode: 'cell',
      editing,
      freeze: { rows: 0, cols: 0 },
      getDiffFor: null,
      marchAnts: null,
      marchPhase: 0,
      pickerRect: null,
      filterRect: null,
      colDrag: null,
      rowDrag: null,
      fillPreview: null,
      zoom: 1,
    }),
  )
  return texts
}

describe('the grid under an open editor', () => {
  it('does not paint the edited cell or its overflow', () => {
    expect(paint(false)).toContain('a long value that spills well past its own column')
    const texts = paint(true)
    expect(texts).not.toContain('a long value that spills well past its own column')
    expect(texts).toContain('neighbour')
  })
})

describe('the editor box', () => {
  beforeEach(() => {
    class FakeOffscreenCanvas {
      getContext() {
        const ctx = {
          font: '13px Inter',
          textBaseline: 'alphabetic',
          measureText(t: string) {
            const size = parseFloat(/(\d+(?:\.\d+)?)px/.exec(ctx.font)![1])
            return {
              width: t.length * CHAR_W,
              fontBoundingBoxAscent: size * 0.97,
              fontBoundingBoxDescent: size * 0.24,
              actualBoundingBoxAscent: size * 0.73,
            }
          },
        }
        return ctx
      }
    }
    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  function open(value: string, fmt = {}, x = 250, w = 100, parentW = 1000) {
    const parent = document.createElement('div')
    Object.defineProperty(parent, 'clientWidth', { value: parentW })
    document.body.appendChild(parent)
    const overlay = createOverlay(parent)
    overlay.position(x, 48, w, 21, fmt, 1)
    const before = {
      left: parseFloat(overlay.el.style.left),
      width: parseFloat(overlay.el.style.width),
    }
    overlay.show(value)
    const s = overlay.el.style
    const box = { left: parseFloat(s.left), width: parseFloat(s.width) }
    return { overlay, before, box }
  }

  const long = 'x'.repeat(40)

  it('keeps the cell size for text that fits', () => {
    const { before, box } = open('short')
    expect(box).toEqual(before)
  })

  it('grows to the right to fit text wider than the cell', () => {
    const { before, box } = open(long)
    expect(box.left).toBe(before.left)
    expect(box.width).toBeGreaterThanOrEqual(before.width - 100 + long.length * CHAR_W + 8)
  })

  it('keeps growing as the user types', () => {
    const { overlay, box } = open(long)
    overlay.el.value = long + 'x'.repeat(10)
    overlay.el.dispatchEvent(new Event('input'))
    expect(parseFloat(overlay.el.style.width)).toBeGreaterThanOrEqual(box.width + 10 * CHAR_W)
  })

  it('grows to the left for right-aligned text', () => {
    const { before, box } = open(long, { align: 'right' })
    expect(box.left + box.width).toBe(before.left + before.width)
    expect(box.left).toBeLessThan(before.left)
  })

  it('stops at the right edge of the grid', () => {
    const { box } = open('x'.repeat(200), {}, 250, 100, 600)
    expect(box.left + box.width).toBeLessThanOrEqual(600)
  })

  it('does not grow for wrapped or multi-line text', () => {
    expect(open(long, { wrapText: true }).box.width).toBe(open('').before.width)
    expect(open(long + '\nab').box.width).toBe(open('').before.width)
  })
})

describe('closing the editor on blur', () => {
  it('writes the value before the grid repaints', () => {
    const el = document.createElement('textarea')
    document.body.appendChild(el)
    const order: string[] = []
    const overlay: EditorOverlay = {
      el,
      position: () => {},
      show(v) {
        el.value = v
      },
      hide() {
        el.value = ''
        order.push('hide')
      },
      getValue: () => el.value,
    }
    const editor = createEditor({
      overlay,
      picker: {
        isKeyPicking: () => false,
        keyStart: () => {},
        keyMove: () => {},
        keyCommit: () => {},
        keyCancel: () => {},
        clear: () => {},
      },
      autocomplete: { update: () => {}, hide: () => {}, handleKey: () => false },
      activeCell: () => ({ r: 0, c: 0 }),
      selectMaster: vi.fn(),
      cellRect: () => ({ x: 0, y: 0, w: 100, h: 21 }),
      formatAt: () => ({}),
      getZoom: () => 1,
      canEdit: () => true,
      isCellEditable: () => true,
      onBlockedEdit: () => {},
      collapseSelection: () => {},
      ensureVisible: () => {},
      onInput: () => {},
      onCommit: (v) => order.push('commit ' + v),
      hasFinalValue: () => true,
      onCancel: () => {},
      leave: () => {},
      focusGrid: () => {},
      render: () => order.push('render'),
    })
    editor.open('old')
    el.value = 'new'
    order.length = 0
    el.dispatchEvent(new Event('blur'))
    editor.afterRender()
    expect(order).toEqual(['commit new', 'render', 'hide'])
  })
})
