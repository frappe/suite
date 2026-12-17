import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, type EffectScope } from 'vue'

import { useFollowPerson, type FollowedPerson } from './useFollowPerson'

async function settle() {
  await nextTick()
  await nextTick()
}

function person(overrides: Partial<FollowedPerson> = {}): FollowedPerson {
  return {
    user: 'ben@example.com',
    pid: 7,
    sub_sheet: 'Sheet2',
    cell: { row: 40, col: 2 },
    view: null,
    ...overrides,
  }
}

function setup() {
  const users = ref<FollowedPerson[]>([person()])
  const followers = ref(0)
  const sheetNames = ref(['Sheet1', 'Sheet2'])
  const currentSheet = ref('Sheet1')
  const area = document.createElement('div')
  const renders = new Set<() => void>()
  let topLeft = { r: 0, c: 0 }
  const grid = {
    reveal: vi.fn(),
    showTopLeft: vi.fn(),
    getTopLeft: () => topLeft,
    onRender: (cb: () => void) => {
      renders.add(cb)
      return () => renders.delete(cb)
    },
  }
  const switchSheet = vi.fn((name: string) => (currentSheet.value = name))
  const shareFollowing = vi.fn()
  const shareView = vi.fn()
  const scope = effectScope()
  const follow = scope.run(() =>
    useFollowPerson({
      users,
      followers,
      sheetNames,
      currentSheet,
      switchSheet,
      getGrid: () => grid,
      area: () => area,
      shareFollowing,
      shareView,
      viewEveryMs: 100,
    }),
  )!
  const scrollTo = (r: number, c: number) => {
    topLeft = { r, c }
    for (const cb of renders) cb()
  }
  return {
    users,
    followers,
    currentSheet,
    area,
    grid,
    renders,
    switchSheet,
    shareFollowing,
    shareView,
    scope,
    follow,
    scrollTo,
  }
}

let h: ReturnType<typeof setup>
let scope: EffectScope
beforeEach(() => {
  h = setup()
  scope = h.scope
})
afterEach(() => {
  scope.stop()
  vi.useRealTimers()
})

describe('following a person', () => {
  it('goes to their tab and shows their cell, and tells them who follows', async () => {
    h.follow.follow('ben@example.com')
    await settle()

    expect(h.follow.followed.value).toBe('ben@example.com')
    expect(h.switchSheet).toHaveBeenCalledWith('Sheet2')
    expect(h.grid.reveal).toHaveBeenLastCalledWith(40, 2)
    expect(h.shareFollowing).toHaveBeenLastCalledWith(7)
  })

  it('keeps up as they move, switch tabs and share where they are looking', async () => {
    h.follow.follow('ben@example.com')
    await settle()

    h.users.value = [person({ cell: { row: 90, col: 4 } })]
    await settle()
    expect(h.grid.reveal).toHaveBeenLastCalledWith(90, 4)

    h.users.value = [person({ sub_sheet: 'Sheet1', cell: { row: 3, col: 0 } })]
    await settle()
    expect(h.switchSheet).toHaveBeenLastCalledWith('Sheet1')
    expect(h.grid.reveal).toHaveBeenLastCalledWith(3, 0)

    h.users.value = [person({ sub_sheet: 'Sheet1', view: { sheet: 'Sheet1', row: 200, col: 5 } })]
    await settle()
    expect(h.grid.showTopLeft).toHaveBeenLastCalledWith(200, 5)
    expect(h.follow.followed.value).toBe('ben@example.com')
  })

  it('does not move again when nothing about them changed', async () => {
    h.follow.follow('ben@example.com')
    await settle()
    const reveals = h.grid.reveal.mock.calls.length

    h.users.value = [person()]
    await settle()

    expect(h.grid.reveal.mock.calls.length).toBe(reveals)
  })

  it('does nothing for someone who is not here', () => {
    h.follow.follow('ann@example.com')

    expect(h.follow.followed.value).toBeNull()
    expect(h.shareFollowing).not.toHaveBeenCalled()
  })
})

describe('stopping', () => {
  beforeEach(async () => {
    h.follow.follow('ben@example.com')
    await settle()
  })

  it.each([
    ['a click', () => new PointerEvent('pointerdown', { bubbles: true })],
    ['a scroll', () => new WheelEvent('wheel', { bubbles: true })],
    ['a touch scroll', () => new Event('touchmove', { bubbles: true })],
    ['a key press', () => new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })],
  ])('stops on your own %s in the grid, and they no longer move you', async (_, event) => {
    h.area.dispatchEvent(event())

    expect(h.follow.followed.value).toBeNull()
    expect(h.shareFollowing).toHaveBeenLastCalledWith(null)
    const reveals = h.grid.reveal.mock.calls.length
    h.users.value = [person({ cell: { row: 500, col: 9 } })]
    await settle()
    expect(h.grid.reveal.mock.calls.length).toBe(reveals)
  })

  it('keeps following when only a modifier key is pressed', () => {
    h.area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }))

    expect(h.follow.followed.value).toBe('ben@example.com')
  })

  it('stops when you switch tabs yourself', async () => {
    h.currentSheet.value = 'Sheet1'
    await settle()

    expect(h.follow.followed.value).toBeNull()
  })

  it('stops when they leave', async () => {
    h.users.value = []
    await settle()

    expect(h.follow.followed.value).toBeNull()
    expect(h.shareFollowing).toHaveBeenLastCalledWith(null)
  })

  it('stops when you pick them again, and moves to someone else when you pick them', async () => {
    h.users.value = [person(), person({ user: 'cy@example.com', pid: 9 })]
    await settle()

    h.follow.follow('ben@example.com')
    expect(h.follow.followed.value).toBeNull()

    h.follow.follow('cy@example.com')
    expect(h.follow.followed.value).toBe('cy@example.com')
    expect(h.shareFollowing).toHaveBeenLastCalledWith(9)
  })

  it('stops on request', () => {
    h.follow.stop()

    expect(h.follow.followed.value).toBeNull()
    expect(h.shareFollowing).toHaveBeenLastCalledWith(null)
  })
})

describe('being followed', () => {
  it('shares nothing about the view while nobody follows', () => {
    h.scrollTo(30, 1)

    expect(h.renders.size).toBe(0)
    expect(h.shareView).not.toHaveBeenCalled()
  })

  it('shares the top-left cell while someone follows, at most once per interval, and clears it after', async () => {
    vi.useFakeTimers()
    h.followers.value = 1
    await settle()
    expect(h.shareView).toHaveBeenLastCalledWith({ sheet: 'Sheet1', r0: 0, c0: 0, r1: 0, c1: 0 })

    h.scrollTo(30, 1)
    h.scrollTo(31, 1)
    expect(h.shareView).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(100)
    expect(h.shareView).toHaveBeenCalledTimes(2)
    expect(h.shareView).toHaveBeenLastCalledWith({ sheet: 'Sheet1', r0: 31, c0: 1, r1: 31, c1: 1 })

    vi.advanceTimersByTime(100)
    h.scrollTo(31, 1)
    expect(h.shareView).toHaveBeenCalledTimes(2)

    h.followers.value = 0
    await settle()
    expect(h.shareView).toHaveBeenLastCalledWith(null)
    expect(h.renders.size).toBe(0)
  })
})
