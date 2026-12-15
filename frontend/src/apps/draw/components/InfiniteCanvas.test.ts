import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, provide, ref, type App } from 'vue'

import { DRAWING_DOCUMENT, type DrawingDocument } from '../canvas/drawingDocument'
import InfiniteCanvas from './InfiniteCanvas.vue'

const empty = vi.hoisted(() => (name: string) => ({
  name,
  inheritAttrs: false,
  setup: () => () => null,
}))

vi.mock('frappe-ui', async () => {
  const { defineComponent, h } = await import('vue')
  const passthrough = (name: string, tag = 'div') =>
    defineComponent({
      name,
      inheritAttrs: false,
      props: ['label', 'text', 'name', 'modelValue', 'options', 'open', 'disabled'],
      emits: ['click', 'update:open', 'update:modelValue'],
      setup(_props, { attrs, slots }) {
        return () => h(tag, attrs, slots.default?.())
      },
    })
  return {
    Button: passthrough('Button', 'button'),
    Icon: passthrough('Icon'),
    Select: passthrough('Select'),
    TextInput: passthrough('TextInput', 'input'),
    Tooltip: passthrough('Tooltip'),
    TooltipProvider: passthrough('TooltipProvider'),
  }
})
vi.mock('@/platform/feedback', () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}))
vi.mock('@/platform/theme', async () => {
  const { ref } = await import('vue')
  return { useTheme: () => ({ resolvedMode: ref('light') }) }
})
vi.mock('./ArrowShape.vue', () => ({ default: empty('ArrowShape') }))
vi.mock('./CanvasMinimap.vue', () => ({ default: empty('CanvasMinimap') }))
vi.mock('./LaserTrail.vue', async () => {
  const { defineComponent } = await import('vue')
  return {
    default: defineComponent({
      setup(_props, { expose }) {
        expose({ add: vi.fn(), clear: vi.fn() })
        return () => null
      },
    }),
  }
})
vi.mock('./PeerPointers.vue', () => ({ default: empty('PeerPointers') }))
vi.mock('./ShapeColorPicker.vue', () => ({ default: empty('ShapeColorPicker') }))
vi.mock('./SnapGuides.vue', () => ({ default: empty('SnapGuides') }))

let app: App | null = null
let host: HTMLElement | null = null

afterEach(() => {
  app?.unmount()
  app = null
  host?.remove()
  host = null
  vi.unstubAllGlobals()
})

function pointerEvent(
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  id: number,
  x: number,
  y: number,
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
  })
  Object.defineProperty(event, 'pointerId', { value: id })
  Object.defineProperty(event, 'pointerType', { value: 'touch' })
  return event
}

async function mountCanvas() {
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    run(0)
    return 0
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  const unfollow = vi.fn()
  const drawing = fromPartial<DrawingDocument>({
    loading: ref(false),
    editable: ref(false),
    canUndo: ref(false),
    canRedo: ref(false),
    peers: ref([]),
    followedView: ref(null),
    attach: () => () => {},
    flush: vi.fn(async () => {}),
    commit: vi.fn(),
    settle: vi.fn(),
    undo: () => false,
    redo: () => false,
    storePicture: vi.fn(async () => ''),
    pictureUrl: () => '',
    pointAt: vi.fn(),
    select: vi.fn(),
    showView: vi.fn(),
    unfollow,
    ownsKeyboard: () => true,
  })
  host = document.createElement('div')
  document.body.append(host)
  app = createApp({
    setup() {
      provide(DRAWING_DOCUMENT, drawing)
      return () => h(InfiniteCanvas, { activeTool: null })
    },
  })
  app.mount(host)
  await nextTick()
  await nextTick()
  const canvas = host.querySelector('section')
  if (!canvas) throw new Error('The canvas is missing')
  Object.assign(canvas, {
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
  })
  return { canvas, unfollow }
}

describe('pinching the drawing canvas', () => {
  it('stops following a shared view when two fingers zoom or pan', async () => {
    const { canvas, unfollow } = await mountCanvas()
    canvas.dispatchEvent(pointerEvent('pointerdown', 1, 100, 100))
    await nextTick()
    unfollow.mockClear()

    canvas.dispatchEvent(pointerEvent('pointerdown', 2, 200, 100))
    canvas.dispatchEvent(pointerEvent('pointermove', 1, 80, 100))

    expect(unfollow).toHaveBeenCalledOnce()
  })
})
