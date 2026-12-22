import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import App from './App.vue'
import { DRAWING_DOCUMENT, type DrawingDocument } from './canvas/drawingDocument'

const picker = vi.hoisted(() => vi.fn())
const zoom = vi.hoisted(() => ({ step: vi.fn(), reset: vi.fn(), fit: vi.fn() }))
vi.mock('@/platform/translation', () => ({ translate: (text: string) => text }))
vi.mock('./components/InfiniteCanvas.vue', () => ({
  default: {
    setup(_props: unknown, { expose }: { expose: (value: unknown) => void }) {
      expose({
        openImagePicker: picker,
        stepZoom: zoom.step,
        resetZoom: zoom.reset,
        fitAll: zoom.fit,
      })
      return () => h('div')
    },
  },
}))
vi.mock('./components/DrawingToolbar.vue', () => ({
  default: {
    props: ['activeTool'],
    setup(props: { activeTool: string }) {
      return () => h('span', { 'data-tool': props.activeTool })
    },
  },
}))
let cleanup: () => void

function mountWith(editable: boolean, mayEdit = editable) {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App)
  app.provide(
    DRAWING_DOCUMENT,
    fromPartial<DrawingDocument>({
      editable: ref(editable),
      mayEdit: ref(mayEdit),
      loading: ref(false),
      ownsKeyboard: () => true,
    }),
  )
  app.mount(host)
  cleanup = () => {
    app.unmount()
    host.remove()
  }
  return host
}
const ownsKeyboard = ref(true)

afterEach(() => {
  ownsKeyboard.value = true
  cleanup?.()
  vi.clearAllMocks()
})

it('routes tool shortcuts through one activation owner and ignores text inputs, modifiers and a call that holds the keyboard', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App)
  app.provide(
    DRAWING_DOCUMENT,
    fromPartial<DrawingDocument>({
      editable: ref(true),
      mayEdit: ref(true),
      loading: ref(false),
      ownsKeyboard: () => ownsKeyboard.value,
    }),
  )
  app.mount(host)
  cleanup = () => {
    app.unmount()
    host.remove()
  }
  for (const [key, tool] of [
    ['r', 'rectangle'],
    ['d', 'diamond'],
    ['o', 'ellipse'],
    ['l', 'line'],
    ['a', 'arrow'],
    ['t', 'text'],
    ['p', 'draw'],
    ['e', 'eraser'],
    ['v', 'select'],
    ['k', 'laser'],
  ]) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }))
    await nextTick()
    expect(host.querySelector('[data-tool]')?.getAttribute('data-tool')).toBe(tool)
  }
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', cancelable: true }))
  expect(picker).toHaveBeenCalledOnce()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true }))
  const input = document.createElement('input')
  host.append(input)
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true }))
  await nextTick()
  expect(host.querySelector('[data-tool]')?.getAttribute('data-tool')).toBe('image')

  ownsKeyboard.value = false
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', cancelable: true }))
  await nextTick()
  expect(host.querySelector('[data-tool]')?.getAttribute('data-tool')).toBe('image')
})

it('hides the tool bar on a phone, where the drawing is only looked at', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App, { phone: true })
  app.provide(
    DRAWING_DOCUMENT,
    fromPartial<DrawingDocument>({
      editable: ref(false),
      mayEdit: ref(false),
      loading: ref(false),
      ownsKeyboard: () => true,
    }),
  )
  app.mount(host)
  cleanup = () => {
    app.unmount()
    host.remove()
  }

  expect(host.querySelector('[data-tool]')).toBeNull()
})

it('zooms the canvas with Ctrl or Cmd plus, minus and zero, and stays out of text inputs', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App)
  app.provide(
    DRAWING_DOCUMENT,
    fromPartial<DrawingDocument>({
      editable: ref(true),
      mayEdit: ref(true),
      loading: ref(false),
      ownsKeyboard: () => true,
    }),
  )
  app.mount(host)
  cleanup = () => {
    app.unmount()
    host.remove()
  }
  const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = window) => {
    const event = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true, ...init })
    target.dispatchEvent(event)
    return event
  }
  expect(press('=', { ctrlKey: true }).defaultPrevented).toBe(true)
  press('+', { metaKey: true })
  expect(zoom.step.mock.calls).toEqual([[1], [1]])
  press('-', { ctrlKey: true })
  expect(zoom.step).toHaveBeenLastCalledWith(-1)
  press('0', { ctrlKey: true })
  expect(zoom.reset).toHaveBeenCalledOnce()
  press('0')
  expect(zoom.reset).toHaveBeenCalledOnce()

  const input = document.createElement('input')
  host.append(input)
  expect(press('-', { ctrlKey: true }, input).defaultPrevented).toBe(true)
  expect(zoom.step).toHaveBeenCalledTimes(3)
  expect(host.querySelector('[data-tool]')?.getAttribute('data-tool')).toBe('select')
})

it('fits everything on Shift+1, also when the drawing is read only, but not while typing', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App)
  app.provide(
    DRAWING_DOCUMENT,
    fromPartial<DrawingDocument>({
      editable: ref(false),
      mayEdit: ref(false),
      loading: ref(false),
      ownsKeyboard: () => ownsKeyboard.value,
    }),
  )
  app.mount(host)
  cleanup = () => {
    app.unmount()
    host.remove()
  }
  const press = (target: EventTarget, init: KeyboardEventInit = {}) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        code: 'Digit1',
        key: '!',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    )

  press(window)
  expect(zoom.fit).toHaveBeenCalledOnce()

  const input = document.createElement('input')
  host.append(input)
  press(input)
  press(window, { ctrlKey: true })
  press(window, { shiftKey: false })
  ownsKeyboard.value = false
  press(window)
  expect(zoom.fit).toHaveBeenCalledOnce()
})

it('shows the drawing tools to someone who can edit and none to someone who can only view', () => {
  expect(mountWith(true).querySelector('[data-tool]')).not.toBeNull()
  cleanup()

  expect(mountWith(false).querySelector('[data-tool]')).toBeNull()
  cleanup()

  expect(mountWith(false, true).querySelector('[data-tool]')).not.toBeNull()
})
