import { fromPartial } from '@total-typescript/shoehorn'
import { toast } from 'frappe-ui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, provide, ref } from 'vue'

import { createGridLayout, type GridLayout } from '../composables/useGridLayout'
import { provideMeetingStage } from '../composables/useMeetingStage'
import { defaultVideoFit } from '../data/mediaPreferences'
import ParticipantTile from './ParticipantTile.vue'

vi.mock('frappe-ui', async (importOriginal) => {
  const original = await importOriginal<object>()
  const { defineComponent, h } = await import('vue')
  return {
    ...original,
    toast: { info: vi.fn() },
    Dropdown: defineComponent({
      props: {
        open: Boolean,
        options: { type: Array<{ label: string; onClick?: () => void }>, default: () => [] },
      },
      emits: ['update:open'],
      setup(props, { emit }) {
        return () =>
          h('div', [
            h('button', { onClick: () => emit('update:open', true) }, 'Open tile menu'),
            props.open
              ? h(
                  'div',
                  { role: 'menu' },
                  props.options.map((option) =>
                    h('span', { onClick: option.onClick }, option.label),
                  ),
                )
              : null,
          ])
      },
    }),
  }
})

function tileElement(root: ParentNode, selector: string) {
  const found = root.querySelector(selector)
  if (!(found instanceof HTMLElement)) throw new Error(`Missing ${selector}`)
  return found
}

function videoElement(root: ParentNode) {
  const found = root.querySelector('video')
  if (!(found instanceof HTMLVideoElement)) throw new Error('Missing video')
  return found
}

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  defaultVideoFit.value = undefined
})

function mountTile(
  options: {
    screenShare?: boolean
    interactive?: boolean
    host?: boolean
    grid?: GridLayout
  } = {},
) {
  const videoEnabled = ref(true)
  const root = document.createElement('div')
  const app = createApp({
    setup() {
      if (options.grid) provideMeetingStage(fromPartial({ grid: options.grid }))
      if (options.host) {
        provide('isCurrentUserHost', ref(true))
        provide('hostControls', { muteParticipant() {}, kickParticipant() {} })
      }
      return () =>
        h(ParticipantTile, {
          participant: { user_id: 'alice', user_name: 'Alice' },
          interactive: options.interactive !== false,
          pinType: options.screenShare ? 'screenshare' : 'participant',
          isVideoEnabled: videoEnabled.value,
          showNetworkState: false,
          videoRef: () => {},
        })
    },
  })
  app.mount(root)
  cleanups.push(() => app.unmount())
  return { root, videoEnabled }
}

describe('Participant tile', () => {
  it('keeps the full presentation frame until the viewer explicitly chooses Fill', async () => {
    const presentation = mountTile({ screenShare: true }).root
    const camera = mountTile().root

    expect(presentation.querySelector('video.object-contain')).not.toBeNull()
    expect(camera.querySelector('video.object-cover')).not.toBeNull()

    defaultVideoFit.value = 'fill'
    await nextTick()
    expect(presentation.querySelector('video.object-cover')).not.toBeNull()
  })

  it('keeps the menu closed when a camera comes back after turning off with the menu open', async () => {
    const { root, videoEnabled } = mountTile()
    const trigger = root.querySelector('button')
    expect(trigger).not.toBeNull()
    trigger?.click()
    await nextTick()
    expect(root.querySelector('[role="menu"]')).not.toBeNull()

    videoEnabled.value = false
    await nextTick()
    expect(root.querySelector('[role="menu"]')).toBeNull()

    videoEnabled.value = true
    await nextTick()
    expect(root.querySelector('button')).not.toBeNull()
    expect(root.querySelector('[role="menu"]')).toBeNull()
  })

  it('unpins every tile from the menu of a pinned one', async () => {
    const grid = createGridLayout()
    grid.pinTile('participant', 'alice')
    const { root } = mountTile({ grid })
    const trigger = [...root.querySelectorAll('button')].find(
      (button) => button.textContent === 'Open tile menu',
    )
    trigger?.click()
    await nextTick()
    const unpinAll = () =>
      [...root.querySelectorAll<HTMLElement>('[role="menu"] span')].find(
        (option) => option.textContent === 'Unpin all',
      )
    expect(unpinAll()).toBeUndefined()

    grid.pinTile('participant', 'bob')
    grid.pinTile('screenshare', 'bob')
    await nextTick()
    unpinAll()?.click()
    expect(grid.pinnedTiles.value).toEqual([])
  })

  it('refuses to pin more people than fit, but always shows a share', async () => {
    const grid = createGridLayout()
    for (const id of ['bob', 'chen', 'dia', 'eli']) grid.pinTile('participant', id)
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }))
    cleanups.push(() => vi.unstubAllGlobals())
    const pin = (root: ParentNode) => tileElement(root, 'button').click()

    pin(mountTile({ grid }).root)
    expect(grid.pinnedTiles.value).toHaveLength(4)
    expect(toast.info).toHaveBeenCalledWith(
      'You can pin up to 4 people. Unpin someone to pin another.',
    )

    pin(mountTile({ grid, screenShare: true }).root)
    expect(grid.isOnStage('screenshare', 'alice')).toBe(true)
  })

  it('folds host controls into the menu on a phone-sized tile', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly notify: (entries: unknown[]) => void) {}
        observe() {
          this.notify([{ contentRect: { width: 120, height: 120 } }])
        }
        unobserve() {}
        disconnect() {}
      },
    )
    cleanups.push(() => vi.unstubAllGlobals())
    const { root } = mountTile({ host: true })
    await nextTick()

    expect(root.querySelectorAll('button')).toHaveLength(1)
    root.querySelector('button')?.click()
    await nextTick()
    const menu = tileElement(root, '[role="menu"]').textContent
    expect(menu).toContain('Mute participant')
    expect(menu).toContain('Remove participant')
  })

  it('zooms from the pointer only until the frame is reset', async () => {
    const root = mountTile().root
    const tile = tileElement(root, '.participant-tile')
    const video = videoElement(root)
    const wheelIn = () =>
      tile.dispatchEvent(new WheelEvent('wheel', { deltaY: -40, bubbles: true, cancelable: true }))

    wheelIn()
    await nextTick()
    expect(video.dataset.zoom).toBe('1')

    video.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await nextTick()
    expect(video.dataset.zoom).toBe('2')

    wheelIn()
    await nextTick()
    expect(Number(video.dataset.zoom)).toBeCloseTo(2.24)

    video.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await nextTick()
    expect(video.dataset.zoom).toBe('1')

    wheelIn()
    await nextTick()
    expect(video.dataset.zoom).toBe('1')
  })

  it('pinches the zoomed frame by the change in finger distance', async () => {
    const root = mountTile().root
    const video = videoElement(root)
    const pointer = (type: string, pointerId: number, clientX: number) =>
      video.dispatchEvent(
        new PointerEvent(type, { pointerId, clientX, clientY: 80, button: 0, bubbles: true }),
      )

    video.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await nextTick()
    pointer('pointerdown', 1, 100)
    pointer('pointerdown', 2, 180)
    pointer('pointermove', 2, 260)
    await nextTick()
    expect(Number(video.dataset.zoom)).toBeCloseTo(4)

    video.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await nextTick()
    pointer('pointerdown', 1, 100)
    pointer('pointerdown', 2, 180)
    pointer('pointermove', 2, 300)
    await nextTick()
    expect(video.dataset.zoom).toBe('1')
  })

  it('shows the avatar until the first picture arrives', async () => {
    const root = mountTile().root
    const video = videoElement(root)
    expect(root.querySelector('.participant-avatar')).not.toBeNull()
    video.dispatchEvent(new Event('loadeddata'))
    await vi.waitFor(() => expect(root.querySelector('.participant-avatar')).toBeNull())
    video.dispatchEvent(new Event('emptied'))
    await nextTick()
    expect(root.querySelector('.participant-avatar')).not.toBeNull()
  })

  it('leaves a non-interactive tile at its original scale', async () => {
    const root = mountTile({ interactive: false }).root
    const tile = tileElement(root, '.participant-tile')
    tile.dispatchEvent(new WheelEvent('wheel', { deltaY: -40, bubbles: true, cancelable: true }))
    await nextTick()
    expect(root.querySelector('video')?.getAttribute('data-zoom')).toBe('1')
  })
})
