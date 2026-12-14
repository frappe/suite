import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h } from 'vue'

import { pushToTalkEnabled } from '../data/mediaPreferences'
import { meetingControls, useKeyboardShortcuts } from './useKeyboardShortcuts'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../node_modules/frappe-ui/src/composables/useKeyboardShortcut')),
}))

let unmount: (() => void) | null = null

function mounted() {
  const root = document.createElement('div')
  const tile = document.createElement('div')
  tile.dataset.contentShare = 'share-1'
  const outside = document.createElement('button')
  document.body.append(root, tile, outside)
  const app = createApp({
    setup() {
      useKeyboardShortcuts()
      return () => h('div')
    },
  })
  app.mount(root)
  unmount = () => {
    app.unmount()
    document.body.innerHTML = ''
  }
  return { tile, outside }
}

function press(init: KeyboardEventInit) {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }))
  document.body.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, ...init }))
}

function pointAt(target: Element) {
  target.dispatchEvent(new Event('pointerdown', { bubbles: true }))
}

describe('Meet shortcuts beside a shared document', () => {
  afterEach(() => {
    unmount?.()
    pushToTalkEnabled.value = false
  })

  it('leave Ctrl+D to the shared document after someone works in it, and take it back outside', () => {
    const toggleMicrophone = vi.spyOn(meetingControls, 'toggleMicrophone')
    const { tile, outside } = mounted()

    pointAt(tile)
    press({ key: 'd', code: 'KeyD', ctrlKey: true })
    expect(toggleMicrophone).not.toHaveBeenCalled()

    pointAt(outside)
    press({ key: 'd', code: 'KeyD', ctrlKey: true })
    expect(toggleMicrophone).toHaveBeenCalledOnce()
  })

  it('leave Space alone unless push-to-talk is on', () => {
    const { outside } = mounted()
    pointAt(outside)
    const space = new KeyboardEvent('keydown', {
      key: ' ',
      code: 'Space',
      bubbles: true,
      cancelable: true,
    })

    document.body.dispatchEvent(space)

    expect(space.defaultPrevented).toBe(false)
  })
})
