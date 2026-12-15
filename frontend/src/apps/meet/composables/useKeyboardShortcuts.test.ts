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
  const header = document.createElement('button')
  header.textContent = 'Pin'
  const documentRegion = document.createElement('div')
  documentRegion.dataset.contentShareDocument = 'share-1'
  tile.append(header, documentRegion)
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
  return { tile, header, documentRegion, outside }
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
    vi.restoreAllMocks()
  })

  it('leave Ctrl+D to the shared document after someone works in it, and take it back outside', () => {
    const toggleMicrophone = vi.spyOn(meetingControls, 'toggleMicrophone')
    const { documentRegion, outside } = mounted()

    pointAt(documentRegion)
    press({ key: 'd', code: 'KeyD', ctrlKey: true })
    expect(toggleMicrophone).not.toHaveBeenCalled()

    pointAt(outside)
    press({ key: 'd', code: 'KeyD', ctrlKey: true })
    expect(toggleMicrophone).toHaveBeenCalledOnce()
  })

  it('keep Meet shortcuts on the tile header while the document still owns them inside its body', () => {
    const toggleMicrophone = vi.spyOn(meetingControls, 'toggleMicrophone')
    const { header, documentRegion } = mounted()

    pointAt(documentRegion)
    pointAt(header)
    press({ key: 'd', code: 'KeyD', ctrlKey: true })
    expect(toggleMicrophone).toHaveBeenCalledOnce()

    pointAt(documentRegion)
    press({ key: 'd', code: 'KeyD', ctrlKey: true })
    expect(toggleMicrophone).toHaveBeenCalledOnce()
  })

  it('give Meet the keyboard back after the shared document tile is gone', () => {
    const toggleMicrophone = vi.spyOn(meetingControls, 'toggleMicrophone')
    const { tile, documentRegion } = mounted()

    pointAt(documentRegion)
    press({ key: 'd', code: 'KeyD', ctrlKey: true })
    expect(toggleMicrophone).not.toHaveBeenCalled()

    tile.remove()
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
