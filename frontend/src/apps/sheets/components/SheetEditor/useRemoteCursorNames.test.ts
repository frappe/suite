import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef } from 'vue'

import { useRemoteCursorNames } from './useRemoteCursorNames'

type Cursor = { moveKey: string; labelPeers: string[]; idle?: boolean }
type Shown = { user: string; label: string | null; labelPeers: string[]; x: number; y: number }

function setup(
  start: Record<string, Cursor>,
  shownAt = { x: 100, y: 50 },
  measure = (_text: string) => 100,
) {
  const cursors = shallowRef(new Map(Object.entries(start)))
  const shown = shallowRef<Shown[]>(
    [...cursors.value].map(([user, cursor]) => ({
      user,
      label: cursor.labelPeers.length ? user : null,
      labelPeers: cursor.labelPeers,
      ...shownAt,
    })),
  )
  const scope = effectScope()
  const names = scope.run(() => useRemoteCursorNames(cursors, shown, measure))!
  const set = async (next: Record<string, Cursor>) => {
    cursors.value = new Map(Object.entries(next))
    await nextTick()
  }
  return { names, set, scope, shown }
}

const solo = (moveKey: string): Cursor => ({ moveKey, labelPeers: ['7'] })
const wait = async (ms: number) => {
  vi.advanceTimersByTime(ms)
  await nextTick()
}

describe('a remote cursor name', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('shows when the peer arrives and folds after three seconds', async () => {
    const { names, shown } = setup({ '7': solo('A1') })
    await nextTick()
    expect(names.isFolded(shown.value[0]!)).toBe(false)
    await wait(2999)
    expect(names.isFolded(shown.value[0]!)).toBe(false)
    await wait(1)
    expect(names.isFolded(shown.value[0]!)).toBe(true)
  })

  it('stays folded when the peer has not moved', async () => {
    const { names, set, shown } = setup({ '7': solo('A1') })
    await wait(3000)
    await set({ '7': solo('A1') })
    expect(names.isFolded(shown.value[0]!)).toBe(true)
  })

  it('comes back when the peer moves and gets a fresh three seconds', async () => {
    const { names, set, shown } = setup({ '7': solo('A1') })
    await wait(3000)
    await set({ '7': solo('B2') })
    expect(names.isFolded(shown.value[0]!)).toBe(false)
    await wait(2000)
    await set({ '7': solo('C3') })
    await wait(2000)
    expect(names.isFolded(shown.value[0]!)).toBe(false)
    await wait(1000)
    expect(names.isFolded(shown.value[0]!)).toBe(true)
  })

  it('names both people again when the second one moves onto a shared cell', async () => {
    const shared = (ravi: string) => ({
      '7': { moveKey: 'A1', labelPeers: ['7', '8'] },
      '8': { moveKey: ravi, labelPeers: [] },
    })
    const { names, set, shown } = setup(shared('A1'))
    await wait(3000)
    expect(names.isFolded(shown.value[0]!)).toBe(true)
    await set(shared('A1-edge'))
    expect(names.isFolded(shown.value[0]!)).toBe(false)
  })

  it('does not fold a cursor that has no label to fold', async () => {
    const { names, shown } = setup({ '8': { moveKey: 'A1', labelPeers: [] } })
    await wait(3000)
    expect(names.isFolded(shown.value[0]!)).toBe(false)
  })

  it('treats a peer who left and came back as newly arrived', async () => {
    const { names, set, shown } = setup({ '7': solo('A1') })
    await wait(3000)
    await set({})
    await set({ '7': solo('A1') })
    expect(names.isFolded(shown.value[0]!)).toBe(false)
  })

  it('cancels its timers when the editor closes', async () => {
    const { scope } = setup({ '7': solo('A1') })
    await nextTick()
    expect(vi.getTimerCount()).toBe(1)
    scope.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  describe('an idle person', () => {
    it('dims while idle and comes back to full strength once they move or type', async () => {
      const { names, set, shown } = setup({ '7': { ...solo('A1'), idle: true } })
      expect(names.isIdle(shown.value[0]!)).toBe(true)
      await set({ '7': { ...solo('B2'), idle: false } })
      expect(names.isIdle(shown.value[0]!)).toBe(false)
    })

    it('keeps folding its name after three seconds as before', async () => {
      const { names, shown } = setup({ '7': { ...solo('A1'), idle: true } })
      expect(names.isFolded(shown.value[0]!)).toBe(false)
      await wait(3000)
      expect(names.isFolded(shown.value[0]!)).toBe(true)
    })

    it('dims a lone name with the person', () => {
      const { names, shown } = setup({ '7': { ...solo('A1'), idle: true } })
      expect(names.isLabelIdle(shown.value[0]!)).toBe(true)
    })

    it('keeps a shared name at full strength while anyone on the cell is active', async () => {
      const shared = (secondIdle: boolean) => ({
        '7': { moveKey: 'B2', labelPeers: ['7', '8'], idle: true },
        '8': { moveKey: 'B2', labelPeers: [], idle: secondIdle },
      })
      const { names, set, shown } = setup(shared(false))
      expect(names.isIdle(shown.value[0]!)).toBe(true)
      expect(names.isLabelIdle(shown.value[0]!)).toBe(false)
      await set(shared(true))
      expect(names.isLabelIdle(shown.value[0]!)).toBe(true)
    })
  })

  describe('hovering the dot', () => {
    function over(names: ReturnType<typeof setup>['names'], clientX: number, clientY: number) {
      const wrapper = document.createElement('div')
      wrapper.getBoundingClientRect = () => new DOMRect(10, 20, 800, 600)
      wrapper.addEventListener('mousemove', names.trackPointer)
      wrapper.dispatchEvent(new MouseEvent('mousemove', { clientX, clientY }))
    }

    it('unfolds the name while the pointer is on the dot, in the wrapper’s own space', async () => {
      const { names, shown } = setup({ '7': solo('A1') })
      await wait(3000)
      over(names, 110, 70)
      expect(names.isFolded(shown.value[0]!)).toBe(false)
      over(names, 130, 70)
      expect(names.isFolded(shown.value[0]!)).toBe(true)
    })

    it('folds again when the pointer leaves the grid', async () => {
      const { names, shown } = setup({ '7': solo('A1') })
      await wait(3000)
      over(names, 110, 70)
      names.clearPointer()
      expect(names.isFolded(shown.value[0]!)).toBe(true)
    })

    it('follows a dot the grid has scrolled away from the pointer', async () => {
      const { names, shown } = setup({ '7': solo('A1') })
      await wait(3000)
      over(names, 110, 70)
      shown.value = [{ ...shown.value[0]!, y: 400 }]
      expect(names.isFolded(shown.value[0]!)).toBe(true)
    })
  })

  describe('a long name at the edge of the grid', () => {
    function gridOf(width: number) {
      const wrap = document.createElement('div')
      Object.defineProperty(wrap, 'clientWidth', { value: width })
      return wrap
    }

    it('keeps its place when it fits', () => {
      const { names, shown } = setup({ '7': solo('A1') }, { x: 100, y: 50 })
      expect(names.labelStyle(shown.value[0]!, gridOf(800))).toEqual({})
    })

    it('moves inward until its right end meets the edge of the grid', () => {
      const { names, shown } = setup({ '7': solo('A1') }, { x: 750, y: 50 })
      expect(names.labelStyle(shown.value[0]!, gridOf(800))).toEqual({
        '--rc-label-left': '-63px',
      })
    })

    it('moves inward by its full width when the name is long', () => {
      const { names, shown } = setup({ '7': solo('A1') }, { x: 750, y: 50 }, () => 400)
      expect(names.labelStyle(shown.value[0]!, gridOf(800))).toEqual({
        '--rc-label-left': '-363px',
      })
    })

    it('shows a long name in full in a middle column', () => {
      const { names, shown } = setup({ '7': solo('A1') }, { x: 300, y: 50 }, () => 400)
      expect(names.labelStyle(shown.value[0]!, gridOf(800))).toEqual({})
    })

    it('starts at the left edge and is cut at the grid width when the name is wider than the grid', () => {
      const { names, shown } = setup({ '7': solo('A1') }, { x: 50, y: 50 })
      expect(names.labelStyle(shown.value[0]!, gridOf(100))).toEqual({
        '--rc-label-left': '-51px',
        '--rc-label-max': '100px',
      })
    })

    it('stays off screen with its cursor when the cell is scrolled past the right edge', () => {
      const { names, shown } = setup({ '7': solo('A1') }, { x: 2000, y: 50 })
      expect(names.labelStyle(shown.value[0]!, gridOf(800))).toEqual({})
    })

    it('leaves the quiet dot where it was once the name folds', async () => {
      const { names, shown } = setup({ '7': solo('A1') }, { x: 750, y: 50 })
      await wait(3000)
      expect(names.labelStyle(shown.value[0]!, gridOf(800))).toEqual({})
    })

    it('leaves a cursor without a label alone', () => {
      const { names, shown } = setup({ '8': { moveKey: 'A1', labelPeers: [] } }, { x: 790, y: 50 })
      expect(names.labelStyle(shown.value[0]!, gridOf(800))).toEqual({})
    })

    it('ends at the edge of the grid when measured with the font the label is drawn in', () => {
      const grid = gridOf(1300)
      grid.setAttribute('data-v-editor', '')
      const drawnWidth = 171.5
      const spy = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: HTMLElement) {
          const asLabel =
            this.classList.contains('sn-remote-cursor-label') &&
            this.hasAttribute('data-v-editor') &&
            this.parentElement === grid
          return new DOMRect(0, 0, asLabel ? drawnWidth : 0, 16)
        })
      const name = 'Bartholomew-Featherstonehaugh'
      const cursors = shallowRef(new Map([['7', { moveKey: 'A1' }]]))
      const shown = shallowRef<Shown[]>([
        { user: '7', label: name, labelPeers: ['7'], x: 1250, y: 50 },
      ])
      const scope = effectScope()
      const names = scope.run(() => useRemoteCursorNames(cursors, shown))!
      const style = names.labelStyle(shown.value[0]!, grid)
      spy.mockRestore()
      scope.stop()
      expect(style).toEqual({ '--rc-label-left': `${1300 - 1250 - (drawnWidth + 12) - 1}px` })
      expect(grid.children).toHaveLength(0)
    })

    it('leaves the label alone before the grid is on the page', () => {
      const { names, shown } = setup({ '7': solo('A1') }, { x: 790, y: 50 })
      expect(names.labelStyle(shown.value[0]!, null)).toEqual({})
    })
  })
})
