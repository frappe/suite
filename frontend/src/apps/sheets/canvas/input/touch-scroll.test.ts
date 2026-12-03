import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { createGrid } from '../index.js'
import { createMockCtx } from '../painters/test-utils.js'
import type { Grid } from '../types.js'

let canvas: HTMLCanvasElement
let grid: Grid
let start: { x: number; y: number }

beforeEach(() => {
  vi.useFakeTimers()
  const parent = document.createElement('div')
  canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
  parent.appendChild(canvas)
  document.body.appendChild(parent)
  grid = createGrid(canvas, { host: { canEdit: () => true } })
  grid.resize(400, 600)
  start = grid.getCellRect(0, 0)
})

afterEach(() => {
  grid.destroy()
  vi.useRealTimers()
})

function pointer(type: string, clientX: number, clientY: number, pointerType = 'touch'): void {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY })
  canvas.dispatchEvent(Object.assign(e, { pointerType, pointerId: 1, isPrimary: true }))
}

function drag(dx: number, dy: number, pointerType = 'touch'): void {
  pointer('pointerdown', 300, 500, pointerType)
  for (let i = 1; i <= 10; i++) {
    vi.advanceTimersByTime(16)
    pointer('pointermove', 300 + (dx * i) / 10, 500 + (dy * i) / 10, pointerType)
  }
}

function scrolled() {
  const { x, y } = grid.getCellRect(0, 0)
  return { x: start.x - x, y: start.y - y }
}

it.each([1, 2])('moves the sheet with the finger, both ways, at zoom %i', (zoom) => {
  grid.setZoom(zoom)
  start = grid.getCellRect(0, 0)
  drag(-100, -200)
  expect(scrolled()).toEqual({ x: 100, y: 200 })
})

it('keeps moving after a flick, slows to a stop, and stops at once when touched', () => {
  drag(0, -200)
  pointer('pointerup', 300, 300)
  vi.advanceTimersByTime(100)
  const early = scrolled().y
  expect(early).toBeGreaterThan(200)

  pointer('pointerdown', 300, 300)
  pointer('pointerup', 300, 300)
  vi.advanceTimersByTime(500)
  expect(scrolled().y).toBe(early)

  drag(0, -200)
  pointer('pointerup', 300, 300)
  vi.advanceTimersByTime(5000)
  const rest = scrolled().y
  vi.advanceTimersByTime(1000)
  expect(scrolled().y).toBe(rest)
})

it('stays where the finger let go after holding still', () => {
  drag(0, -200)
  vi.advanceTimersByTime(300)
  pointer('pointerup', 300, 300)
  vi.advanceTimersByTime(1000)
  expect(scrolled().y).toBe(200)
})

it('does not scroll for a tap that wobbles or for a mouse drag', () => {
  drag(3, -4)
  pointer('pointerup', 303, 496)
  drag(-100, -200, 'mouse')
  pointer('pointerup', 200, 300, 'mouse')
  vi.advanceTimersByTime(1000)
  expect(scrolled()).toEqual({ x: 0, y: 0 })
})
