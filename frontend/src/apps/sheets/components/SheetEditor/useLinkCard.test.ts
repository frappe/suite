import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

// @ts-expect-error — plain JS composable, no type declarations.
import { useLinkCard } from './useLinkCard.js'

vi.mock('../../services/linkPreview.js', () => ({ fetchLinkPreview: () => new Promise(() => {}) }))

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function setup() {
  const scroll = { x: 0, y: 0 }
  const grid = {
    getCellRect: (r: number, c: number) => ({
      x: 46 + c * 100 - scroll.x,
      y: 24 + r * 21 - scroll.y,
      width: 100,
      height: 21,
    }),
  }
  const card = useLinkCard({
    readOnly: ref(false),
    gridWrapRef: ref({ offsetWidth: 1200, offsetHeight: 800 }),
    getGrid: () => grid,
  })
  const render = () => card.onGridRender()
  const hover = () => {
    card.onLinkHover({ id: 'B3', r: 2, c: 1, url: 'mailto:someone@example.com' })
    vi.advanceTimersByTime(300)
  }
  return { card, scroll, render, hover }
}

describe('useLinkCard', () => {
  it('keeps the card open while the sheet redraws without moving', () => {
    const { card, render, hover } = setup()
    hover()
    expect(card.linkCard.open).toBe(true)
    render()
    expect(card.linkCard.open).toBe(true)
  })

  it.each([
    ['down', { x: 0, y: 63 }],
    ['sideways', { x: 100, y: 0 }],
  ])('closes the card when the sheet scrolls %s by any means', (_, by) => {
    const { card, scroll, render, hover } = setup()
    hover()
    Object.assign(scroll, by)
    render()
    expect(card.linkCard.open).toBe(false)
  })
})
