import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, provide, ref, type App } from 'vue'
import * as Y from 'yjs'

import { toast } from '@/platform/feedback'

import { DRAWING_DOCUMENT, type CanvasHost, type DrawingDocument } from '../canvas/drawingDocument'
import { parseScene, type Scene } from '../canvas/selection'
import type { DrawingTool } from '../canvas/tools'
import { openLiveScene, type LiveScene } from '../collab/liveScene'
import { readScene, writeScene } from '../collab/scene'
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
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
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
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  id: number,
  x: number,
  y: number,
  pointerType = 'touch',
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
  })
  Object.defineProperty(event, 'pointerId', { value: id })
  Object.defineProperty(event, 'pointerType', { value: pointerType })
  Object.defineProperty(event, 'pressure', { value: 0.5 })
  return event
}

interface CanvasOptions {
  editable?: boolean
  activeTool?: DrawingTool | null
  liveScene?: boolean
  initial?: Scene
  capturesPointer?: boolean
}

async function mountCanvas(options: CanvasOptions = {}) {
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    run(0)
    return 0
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  const unfollow = vi.fn()
  const doc = new Y.Doc()
  const editable = ref(options.editable ?? false)
  let live: LiveScene | null = null
  const settle = vi.fn(() => live?.settle())
  const drawing = fromPartial<DrawingDocument>({
    loading: ref(false),
    editable,
    canUndo: ref(false),
    canRedo: ref(false),
    peers: ref([]),
    followedView: ref(null),
    attach: (canvasHost: CanvasHost) => {
      if (!options.liveScene) return () => {}
      if (options.initial) writeScene(doc, options.initial)
      live = openLiveScene(doc, {
        scene: () => canvasHost.scene(),
        show: (stored) => canvasHost.show(parseScene(stored)),
        isBusy: () => canvasHost.isBusy(),
        canWrite: () => editable.value,
      })
      canvasHost.show(parseScene(readScene(doc)))
      return () => {
        live?.stop()
        live = null
      }
    },
    flush: vi.fn(async () => {}),
    commit: vi.fn(() => {
      live?.push()
    }),
    settle,
    undo: () => false,
    redo: () => false,
    storePicture: vi.fn(async () => ''),
    pictureUrl: () => '',
    pointAt: vi.fn(),
    select: vi.fn(),
    preview: vi.fn(),
    showView: vi.fn(),
    unfollow,
    ownsKeyboard: () => true,
  })
  host = document.createElement('div')
  document.body.append(host)
  app = createApp({
    setup() {
      provide(DRAWING_DOCUMENT, drawing)
      return () => h(InfiniteCanvas, { activeTool: options.activeTool ?? null })
    },
  })
  app.mount(host)
  await nextTick()
  await nextTick()
  const canvas = host.querySelector('section')
  if (!canvas) throw new Error('The canvas is missing')
  const captured = new Set<number>()
  Object.assign(
    canvas,
    options.capturesPointer
      ? {
          setPointerCapture: vi.fn((id: number) => captured.add(id)),
          hasPointerCapture: vi.fn((id: number) => captured.has(id)),
          releasePointerCapture: vi.fn((id: number) => {
            if (!captured.delete(id)) return
            const event = new MouseEvent('lostpointercapture', { bubbles: true })
            Object.defineProperty(event, 'pointerId', { value: id })
            canvas.dispatchEvent(event)
          }),
        }
      : {
          setPointerCapture: vi.fn(),
          releasePointerCapture: vi.fn(),
          hasPointerCapture: vi.fn(() => false),
        },
  )
  return { canvas, unfollow, doc, settle, editable }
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

describe('text typed when edit access goes', () => {
  it('can still be copied, since it could not be added to the drawing', async () => {
    const { canvas, editable } = await mountCanvas({ editable: true, activeTool: 'text' })
    canvas.dispatchEvent(pointerEvent('pointerdown', 1, 20, 20, 'mouse'))
    canvas.dispatchEvent(pointerEvent('pointerup', 1, 20, 20, 'mouse'))
    await nextTick()
    const editor = canvas.querySelector<HTMLTextAreaElement>('.text-editor')!
    editor.value = 'Ship it on Friday'
    editor.dispatchEvent(new Event('input'))
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    vi.mocked(toast.warning).mockClear()
    editable.value = false
    await nextTick()
    const action = vi.mocked(toast.warning).mock.lastCall?.[1]?.action
    if (!action || typeof action !== 'object' || !('onClick' in action))
      throw new Error('The copy action is missing')
    action.onClick(new MouseEvent('click'))
    expect(writeText).toHaveBeenCalledWith('Ship it on Friday')
  })

  it('says nothing when only spaces were typed', async () => {
    const { canvas, editable } = await mountCanvas({ editable: true, activeTool: 'text' })
    canvas.dispatchEvent(pointerEvent('pointerdown', 1, 20, 20, 'mouse'))
    canvas.dispatchEvent(pointerEvent('pointerup', 1, 20, 20, 'mouse'))
    await nextTick()
    const editor = canvas.querySelector<HTMLTextAreaElement>('.text-editor')!
    editor.value = '   '
    editor.dispatchEvent(new Event('input'))
    vi.mocked(toast.warning).mockClear()
    editable.value = false
    await nextTick()
    expect(toast.warning).not.toHaveBeenCalled()
  })
})

function remoteShape() {
  return { id: 'remote', x: 60, y: 60, width: 20, height: 20, rotation: 0, cornerRadius: 0 }
}

const MOUSE_GESTURES: ReadonlyArray<readonly [string, DrawingTool]> = [
  ['rectangle', 'rectangle'],
  ['line', 'line'],
  ['pen', 'draw'],
  ['eraser', 'eraser'],
  ['marquee', 'select'],
  ['lasso', 'lasso'],
]

describe('a remote change while a mouse gesture is in progress', () => {
  it.each(MOUSE_GESTURES)(
    'waits for a %s drag to end before replacing the canvas',
    async (_name, activeTool) => {
      const { canvas, doc } = await mountCanvas({ editable: true, activeTool, liveScene: true })
      canvas.dispatchEvent(pointerEvent('pointerdown', 1, 20, 20, 'mouse'))
      await nextTick()
      writeScene(doc, { rectangles: [remoteShape()], lines: [] })
      await nextTick()
      expect(canvas.querySelector('[data-shape-id="remote"]')).toBeNull()

      canvas.dispatchEvent(pointerEvent('pointerup', 1, 40, 40, 'mouse'))
      await nextTick()
      await nextTick()
      expect(canvas.querySelector('[data-shape-id="remote"]')).not.toBeNull()
    },
  )

  it('shows the remote change once a mouse text gesture is cancelled', async () => {
    const { canvas, doc } = await mountCanvas({
      editable: true,
      activeTool: 'text',
      liveScene: true,
    })
    canvas.dispatchEvent(pointerEvent('pointerdown', 1, 20, 20, 'mouse'))
    await nextTick()
    writeScene(doc, { rectangles: [remoteShape()], lines: [] })
    await nextTick()
    expect(canvas.querySelector('[data-shape-id="remote"]')).toBeNull()

    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(canvas.querySelector('[data-shape-id="remote"]')).not.toBeNull()
  })

  it('settles immediately when an empty new text box is closed, revealing the remote change', async () => {
    const { canvas, doc, settle } = await mountCanvas({
      editable: true,
      activeTool: 'text',
      liveScene: true,
    })
    canvas.dispatchEvent(pointerEvent('pointerdown', 1, 20, 20, 'mouse'))
    canvas.dispatchEvent(pointerEvent('pointerup', 1, 20, 20, 'mouse'))
    await nextTick()
    const editor = canvas.querySelector<HTMLTextAreaElement>('.text-editor')
    if (!editor) throw new Error('The text editor is missing')
    writeScene(doc, { rectangles: [remoteShape()], lines: [] })
    await nextTick()
    expect(canvas.querySelector('[data-shape-id="remote"]')).toBeNull()
    settle.mockClear()

    editor.dispatchEvent(new FocusEvent('blur'))
    expect(settle).toHaveBeenCalled()
    await nextTick()
    expect(canvas.querySelector('[data-shape-id="remote"]')).not.toBeNull()
  })

  it('keeps a pen stroke committed before releasing capture when a remote change waits', async () => {
    const { canvas, doc } = await mountCanvas({
      editable: true,
      activeTool: 'draw',
      liveScene: true,
      capturesPointer: true,
    })
    canvas.dispatchEvent(pointerEvent('pointerdown', 1, 20, 20, 'mouse'))
    canvas.dispatchEvent(pointerEvent('pointermove', 1, 60, 60, 'mouse'))
    await nextTick()
    writeScene(doc, { rectangles: [remoteShape()], lines: [] })
    await nextTick()
    expect(canvas.querySelector('[data-shape-id="remote"]')).toBeNull()

    canvas.dispatchEvent(pointerEvent('pointerup', 1, 80, 80, 'mouse'))
    await nextTick()
    await nextTick()

    const ids = readScene(doc).rectangles.map((shape) => shape.id)
    expect(ids).toContain('remote')
    expect(ids.some((id) => id.startsWith('draw'))).toBe(true)
  })

  it('keeps a moved shape committed before releasing capture when a remote change waits', async () => {
    const initial = {
      id: 'local',
      x: 20,
      y: 20,
      width: 60,
      height: 60,
      rotation: 0,
      cornerRadius: 0,
    }
    const { canvas, doc } = await mountCanvas({
      editable: true,
      activeTool: 'select',
      liveScene: true,
      capturesPointer: true,
      initial: { rectangles: [initial], lines: [] },
    })
    await nextTick()
    canvas.dispatchEvent(pointerEvent('pointerdown', 1, 40, 40, 'mouse'))
    canvas.dispatchEvent(pointerEvent('pointermove', 1, 80, 80, 'mouse'))
    await nextTick()
    writeScene(doc, { rectangles: [initial, remoteShape()], lines: [] })
    await nextTick()
    expect(canvas.querySelector('[data-shape-id="remote"]')).toBeNull()

    canvas.dispatchEvent(pointerEvent('pointerup', 1, 80, 80, 'mouse'))
    await nextTick()
    await nextTick()

    const moved = readScene(doc).rectangles.find((shape) => shape.id === 'local')
    expect(moved).toMatchObject({ x: 60, y: 60 })
    expect(readScene(doc).rectangles.map((shape) => shape.id)).toContain('remote')
  })

  it.each(['rectangle', 'lasso'] as const)(
    'shows the remote change when a %s drag is cancelled by pointercancel',
    async (activeTool) => {
      const { canvas, doc } = await mountCanvas({
        editable: true,
        activeTool,
        liveScene: true,
      })
      canvas.dispatchEvent(pointerEvent('pointerdown', 1, 20, 20, 'mouse'))
      await nextTick()
      writeScene(doc, { rectangles: [remoteShape()], lines: [] })
      await nextTick()
      expect(canvas.querySelector('[data-shape-id="remote"]')).toBeNull()

      canvas.dispatchEvent(pointerEvent('pointercancel', 1, 20, 20, 'mouse'))
      await nextTick()
      expect(canvas.querySelector('[data-shape-id="remote"]')).not.toBeNull()
    },
  )

  it('shows the remote change once a crop gesture is cancelled', async () => {
    const image = {
      id: 'img',
      kind: 'image' as const,
      src: 'data:image/png;base64,AAAA',
      naturalWidth: 100,
      naturalHeight: 100,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      rotation: 0,
      cornerRadius: 0,
    }
    const { canvas, doc } = await mountCanvas({
      editable: true,
      activeTool: 'select',
      liveScene: true,
      initial: { rectangles: [image], lines: [] },
    })
    await nextTick()
    canvas.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 50, clientY: 50 }))
    await nextTick()
    canvas.dispatchEvent(pointerEvent('pointerdown', 1, 20, 20, 'mouse'))
    await nextTick()
    writeScene(doc, { rectangles: [remoteShape()], lines: [] })
    await nextTick()
    expect(canvas.querySelector('[data-shape-id="remote"]')).toBeNull()

    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(canvas.querySelector('[data-shape-id="remote"]')).not.toBeNull()
  })
})
