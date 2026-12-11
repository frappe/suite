import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vitest'

import { cellId } from '../utils/cells.js'
import { COLORS } from './constants.js'
import { createRenderer } from './renderer.js'

type Call = { op: string; fillStyle: string; args: unknown[] }

function createRecordingCtx() {
  const calls: Call[] = []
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
  const ctx = new Proxy(state, {
    get(target, key: string) {
      if (key in target) return target[key]
      if (key === 'measureText') return (t: string) => ({ width: String(t).length * 7 })
      return (...args: unknown[]) => {
        calls.push({ op: key, fillStyle: String(target.fillStyle), args })
      }
    },
    set(target, key: string, value) {
      target[key] = value
      return true
    },
  })
  return { ctx, calls }
}

function createGeometry() {
  return {
    cw: () => 100,
    rh: () => 24,
    colX: (c: number) => 50 + c * 100,
    rowY: (r: number) => 24 + r * 24,
    firstVisCol: () => 0,
    firstVisRow: () => 0,
    lastVisCol: () => 3,
    lastVisRow: () => 6,
    frozenW: () => 0,
    frozenH: () => 0,
    totalRows: () => 1000,
    totalCols: () => 26,
    hiddenByHandFrom: () => false,
  }
}

function paintWithPicker() {
  const { ctx, calls } = createRecordingCtx()
  const renderer = createRenderer(fromPartial(ctx), createGeometry())
  const values = {
    [cellId(1, 2)]: '12',
    [cellId(2, 2)]: '45',
    [cellId(3, 2)]: '78',
  } satisfies Record<string, string>
  renderer.render(
    fromPartial({
      cssW: 400,
      cssH: 200,
      getValue: (id: string) => values[id] ?? '',
      cells: { getStyle: () => ({}) },
      sel: { r: 4, c: 2 },
      selEnd: { r: 4, c: 2 },
      selMode: 'cell',
      editing: true,
      freeze: { rows: 0, cols: 0 },
      getDiffFor: null,
      marchAnts: null,
      marchPhase: 0,
      pickerRect: { r0: 1, c0: 2, r1: 3, c1: 2 },
      colDrag: null,
      rowDrag: null,
      fillPreview: null,
      zoom: 1,
    }),
  )
  return calls
}

describe('formula range highlight', () => {
  it('paints its fill before the values it frames', () => {
    const calls = paintWithPicker()
    const fill = calls.findIndex((c) => c.op === 'fillRect' && c.fillStyle === COLORS.pickerFill)
    const text = calls.findIndex((c) => c.op === 'fillText' && c.args[0] === '12')

    expect(fill).toBeGreaterThanOrEqual(0)
    expect(text).toBeGreaterThanOrEqual(0)
    expect(fill).toBeLessThan(text)
  })

  it('paints no fill over the values after drawing them', () => {
    const calls = paintWithPicker()
    const lastText = calls.findLastIndex((c) => c.op === 'fillText' && c.args[0] === '78')
    const laterFill = calls
      .slice(lastText + 1)
      .some((c) => c.op === 'fillRect' && c.fillStyle === COLORS.pickerFill)

    expect(laterFill).toBe(false)
  })

  it('still draws its dashed border on top of the values', () => {
    const calls = paintWithPicker()
    const lastText = calls.findLastIndex((c) => c.op === 'fillText' && c.args[0] === '78')
    const dashed = calls.findIndex(
      (c, i) => i > lastText && c.op === 'setLineDash' && fromPartial<number[]>(c.args[0])[0] === 6,
    )

    expect(dashed).toBeGreaterThan(lastText)
  })
})
