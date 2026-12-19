import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import App from './App.vue'
import { DRAWING_DOCUMENT, type DrawingDocument } from './canvas/drawingDocument'

const picker = vi.hoisted(() => vi.fn())
vi.mock('@/platform/translation', () => ({ translate: (text: string) => text }))
vi.mock('./components/InfiniteCanvas.vue', () => ({
  default: {
    setup(_props: unknown, { expose }: { expose: (value: unknown) => void }) {
      expose({ openImagePicker: picker })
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
    ['0', 'eraser'],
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
