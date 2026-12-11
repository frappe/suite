import { fromPartial } from '@total-typescript/shoehorn'
import { cssVariables } from 'frappe-ui/tailwind/tokens'
import { afterEach, describe, expect, it } from 'vitest'

import { createViewModel } from '../core/view-model.js'
import { COLORS } from './constants.js'
import { createGeometry } from './geometry.js'
import { contrast, createMockCtx } from './painters/test-utils.js'
import { createRenderer } from './renderer.js'

const style = document.documentElement.style

function applyTheme(theme: 'light' | 'dark'): void {
  const vars =
    theme === 'light' ? cssVariables.light : { ...cssVariables.light, ...cssVariables.dark }
  for (const [name, value] of Object.entries(vars)) style.setProperty(name, String(value))
}

function drawMove(axis: 'col' | 'row') {
  const vm = createViewModel()
  const ctx = { ...createMockCtx(), globalAlpha: 1 }
  const geo = createGeometry(vm)
  const renderer = createRenderer(fromPartial(ctx), geo)
  const tints: { colour: string; alpha: number }[] = []
  const lines: { colour: string; width: number }[] = []
  let drawing = false
  ctx.save.mockImplementation(() => void 0)
  ctx.fillRect.mockImplementation(() => {
    if (drawing) tints.push({ colour: String(ctx.fillStyle), alpha: ctx.globalAlpha })
  })
  ctx.stroke.mockImplementation(() => {
    if (drawing) lines.push({ colour: String(ctx.strokeStyle), width: ctx.lineWidth })
  })
  const drag = { count: 1, startX: 0, startY: 0, moved: true }
  const state = {
    cssW: 1000,
    cssH: 600,
    getValue: () => '',
    cells: {},
    sel: vm.sel.anchor,
    selEnd: vm.sel.head,
    selMode: axis,
    freeze: vm.freeze,
    zoom: 1,
    colDrag: null,
    rowDrag: null,
  }
  renderer.render(fromPartial(state))
  drawing = true
  tints.length = 0
  lines.length = 0
  renderer.render(
    fromPartial({
      ...state,
      colDrag: axis === 'col' ? { ...drag, fromCol: 1, insertCol: 4 } : null,
      rowDrag: axis === 'row' ? { ...drag, fromRow: 1, insertRow: 4 } : null,
    }),
  )
  return { tints, lines }
}

describe('moving whole columns or rows', () => {
  afterEach(() => {
    style.cssText = ''
  })

  it.each([
    ['light', 'col'],
    ['dark', 'col'],
    ['light', 'row'],
    ['dark', 'row'],
  ] as const)('draws in the selection ink, not raw blue, in %s mode (%s)', (theme, axis) => {
    applyTheme(theme)
    const { tints, lines } = drawMove(axis)
    const tint = tints.filter((t) => t.alpha < 1)
    expect(tint.at(-1)?.colour).toBe(COLORS.selFill)
    expect(tint.at(-1)?.alpha).toBeGreaterThan(0)
    expect(tint.at(-1)?.alpha).toBeLessThanOrEqual(0.15)
    const line = lines.at(-1)!
    expect(line.colour).toBe(COLORS.selBorder)
    expect(line.width).toBe(2)
    expect(contrast(line.colour, COLORS.headerBg)).toBeGreaterThanOrEqual(3)
    for (const t of [...tints, ...lines]) expect(t.colour).not.toMatch(/2563eb|37, 99, 235/i)
  })
})
