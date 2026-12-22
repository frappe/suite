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
  const sheetNames = ref(['Sheet1', 'Sheet2', 'Sheet3'])
  const currentSheet = ref('Sheet1')
  const area = document.body.appendChild(document.createElement('div'))
  const picker = document.body.appendChild(document.createElement('button'))
  picker.dataset.followPicker = ''
  let isEditing = false
  const grid = {
    reveal: vi.fn(),
    showTopLeft: vi.fn(),
    isEditing: () => isEditing,
  }
  const switchSheet = vi.fn((name: string) => (currentSheet.value = name))
  const shareFollowing = vi.fn()
  const scope = effectScope()
  const follow = scope.run(() =>
    useFollowPerson({
      users,
      sheetNames,
      currentSheet,
      switchSheet,
      getGrid: () => grid,
      area: () => area,
      keeps: '[data-follow-picker]',
      shareFollowing,
    }),
  )!
  const startEditing = () => (isEditing = true)
  return {
    users,
    sheetNames,
    currentSheet,
    area,
    picker,
    grid,
    switchSheet,
    shareFollowing,
    scope,
    follow,
    startEditing,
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
  document.body.innerHTML = ''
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

    h.users.value = [
      person({
        sub_sheet: 'Sheet1',
        view: { sheet: 'Sheet1', row: 200, col: 5, lastRow: 230, lastCol: 12 },
      }),
    ]
    await settle()
    expect(h.grid.showTopLeft).toHaveBeenLastCalledWith(200, 5)
    expect(h.follow.followed.value).toBe('ben@example.com')
  })

  it('shows their selection while it is in their view, even when your window is smaller', async () => {
    const view = { sheet: 'Sheet2', row: 30, col: 0, lastRow: 60, lastCol: 25 }
    h.users.value = [person({ view })]
    h.follow.follow('ben@example.com')
    await settle()
    expect(h.grid.showTopLeft).toHaveBeenLastCalledWith(30, 0)
    expect(h.grid.reveal).toHaveBeenLastCalledWith(40, 2)

    h.users.value = [person({ view, cell: { row: 45, col: 19 } })]
    await settle()
    expect(h.grid.reveal).toHaveBeenLastCalledWith(45, 19)
  })

  it('matches their view, and leaves their selection when they scrolled away from it', async () => {
    h.follow.follow('ben@example.com')
    await settle()
    const reveals = h.grid.reveal.mock.calls.length

    h.users.value = [
      person({ view: { sheet: 'Sheet2', row: 300, col: 0, lastRow: 330, lastCol: 10 } }),
    ]
    await settle()

    expect(h.grid.showTopLeft).toHaveBeenLastCalledWith(300, 0)
    expect(h.grid.reveal.mock.calls.length).toBe(reveals)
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

  it.each([
    ['click', () => new PointerEvent('pointerdown', { bubbles: true })],
    ['key press', () => new KeyboardEvent('keydown', { key: 'a', bubbles: true })],
  ])('stops on a %s anywhere on the page, not only in the grid', (_, event) => {
    document.body.dispatchEvent(event())

    expect(h.follow.followed.value).toBeNull()
  })

  it('leaves a click on an avatar to that avatar, so picking them again can stop', () => {
    h.picker.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))

    expect(h.follow.followed.value).toBe('ben@example.com')
  })

  it('stops instead of switching tabs while you are editing a cell', async () => {
    h.startEditing()
    h.switchSheet.mockClear()
    h.users.value = [person({ sub_sheet: 'Sheet1' })]
    await settle()

    expect(h.switchSheet).not.toHaveBeenCalled()
    expect(h.follow.followed.value).toBeNull()
  })

  it('leaves Enter on a button to that button, but stops on other keys there', () => {
    const button = document.body.appendChild(document.createElement('button'))
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(h.follow.followed.value).toBe('ben@example.com')

    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(h.follow.followed.value).toBeNull()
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

describe('tabs changing under you', () => {
  beforeEach(async () => {
    h.follow.follow('ben@example.com')
    await settle()
  })

  it('keeps following when the tab you are on is renamed', async () => {
    h.sheetNames.value = ['Sheet1', 'Plan', 'Sheet3']
    h.currentSheet.value = 'Plan'
    h.users.value = [person({ sub_sheet: 'Plan' })]
    await settle()

    expect(h.follow.followed.value).toBe('ben@example.com')
  })

  it('keeps following and goes back to them when the tab you are on is deleted', async () => {
    h.sheetNames.value = ['Sheet1', 'Sheet3']
    h.currentSheet.value = 'Sheet1'
    h.users.value = [person({ sub_sheet: 'Sheet3' })]
    await settle()

    expect(h.follow.followed.value).toBe('ben@example.com')
    expect(h.switchSheet).toHaveBeenLastCalledWith('Sheet3')
  })

  it('still stops when you switch tabs yourself after a switch that did not happen', async () => {
    h.switchSheet.mockImplementationOnce(() => {})
    h.users.value = [person({ sub_sheet: 'Sheet3' })]
    await settle()
    expect(h.currentSheet.value).toBe('Sheet2')

    h.currentSheet.value = 'Sheet3'
    await settle()

    expect(h.follow.followed.value).toBeNull()
  })
})

describe('the people menu', () => {
  it('leaves keys on a person in the menu to the menu, so picking them again can stop', async () => {
    h.follow.follow('ben@example.com')
    await settle()
    const item = document.body.appendChild(document.createElement('div'))
    item.dataset.followPicker = ''
    item.setAttribute('role', 'menuitem')

    item.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(h.follow.followed.value).toBe('ben@example.com')

    h.follow.follow('ben@example.com')
    expect(h.follow.followed.value).toBeNull()
  })
})
