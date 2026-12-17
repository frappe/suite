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

const remoteShape = () => ({
  id: 'remote',
  x: 60,
  y: 60,
  width: 20,
  height: 20,
  rotation: 0,
  cornerRadius: 0,
})
const hasRemote = (canvas: Element) => canvas.querySelector('[data-shape-id="remote"]') !== null
const pushRemote = async (doc: Y.Doc, extra: Scene['rectangles'] = []) => {
  writeScene(doc, { rectangles: [...extra, remoteShape()], lines: [] })
  await nextTick()
}
const mouse = (
  canvas: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  x: number,
  y: number,
) => canvas.dispatchEvent(pointerEvent(type, 1, x, y, 'mouse'))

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
      mouse(canvas, 'pointerdown', 20, 20)
      await nextTick()
      await pushRemote(doc)
      expect(hasRemote(canvas)).toBe(false)

      mouse(canvas, 'pointerup', 40, 40)
      await nextTick()
      await nextTick()
      expect(hasRemote(canvas)).toBe(true)
    },
  )

  it('shows the remote change once a mouse text gesture is cancelled', async () => {
    const { canvas, doc } = await mountCanvas({
      editable: true,
      activeTool: 'text',
      liveScene: true,
    })
    mouse(canvas, 'pointerdown', 20, 20)
    await nextTick()
    await pushRemote(doc)
    expect(hasRemote(canvas)).toBe(false)

    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(hasRemote(canvas)).toBe(true)
  })

  it('settles immediately when an empty new text box is closed, revealing the remote change', async () => {
    const { canvas, doc, settle } = await mountCanvas({
      editable: true,
      activeTool: 'text',
      liveScene: true,
    })
    mouse(canvas, 'pointerdown', 20, 20)
    mouse(canvas, 'pointerup', 20, 20)
    await nextTick()
    const editor = canvas.querySelector<HTMLTextAreaElement>('.text-editor')!
    await pushRemote(doc)
    expect(hasRemote(canvas)).toBe(false)
    settle.mockClear()

    editor.dispatchEvent(new FocusEvent('blur'))
    expect(settle).toHaveBeenCalled()
    await nextTick()
    expect(hasRemote(canvas)).toBe(true)
  })

  it('keeps a pen stroke committed before releasing capture when a remote change waits', async () => {
    const { canvas, doc } = await mountCanvas({
      editable: true,
      activeTool: 'draw',
      liveScene: true,
      capturesPointer: true,
    })
    mouse(canvas, 'pointerdown', 20, 20)
    mouse(canvas, 'pointermove', 60, 60)
    await nextTick()
    await pushRemote(doc)
    expect(hasRemote(canvas)).toBe(false)

    mouse(canvas, 'pointerup', 80, 80)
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
    mouse(canvas, 'pointerdown', 40, 40)
    mouse(canvas, 'pointermove', 80, 80)
    await nextTick()
    await pushRemote(doc, [initial])
    expect(hasRemote(canvas)).toBe(false)

    mouse(canvas, 'pointerup', 80, 80)
    await nextTick()
    await nextTick()

    expect(readScene(doc).rectangles.find((s) => s.id === 'local')).toMatchObject({ x: 60, y: 60 })
    expect(readScene(doc).rectangles.map((s) => s.id)).toContain('remote')
  })

  it.each(['rectangle', 'lasso'] as const)(
    'shows the remote change when a %s drag is cancelled by pointercancel',
    async (activeTool) => {
      const { canvas, doc } = await mountCanvas({ editable: true, activeTool, liveScene: true })
      mouse(canvas, 'pointerdown', 20, 20)
      await nextTick()
      await pushRemote(doc)
      expect(hasRemote(canvas)).toBe(false)

      mouse(canvas, 'pointercancel', 20, 20)
      await nextTick()
      expect(hasRemote(canvas)).toBe(true)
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
    mouse(canvas, 'pointerdown', 20, 20)
    await nextTick()
    await pushRemote(doc)
    expect(hasRemote(canvas)).toBe(false)

    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(hasRemote(canvas)).toBe(true)
  })
})

describe('snapping while drawing and moving', () => {
  const VIEW = { width: 800, height: 600 }
  const box = (id: string, x: number, y: number, width: number, height: number) => ({
    id,
    x,
    y,
    width,
    height,
    rotation: 0,
    cornerRadius: 0,
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function mountView(activeTool: DrawingTool, rectangles: Scene['rectangles']) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, ...VIEW }),
    )
    const mounted = await mountCanvas({
      editable: true,
      activeTool,
      liveScene: true,
      initial: { rectangles, lines: [] },
    })
    await nextTick()
    let zoom = 1
    const at = (
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      world: { x: number; y: number },
      init: MouseEventInit = {},
    ) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: world.x * zoom + VIEW.width / 2,
        clientY: world.y * zoom + VIEW.height / 2,
        button: 0,
        ...init,
      })
      Object.defineProperty(event, 'pointerId', { value: 1 })
      Object.defineProperty(event, 'pointerType', { value: 'mouse' })
      Object.defineProperty(event, 'pressure', { value: 0.5 })
      mounted.canvas.dispatchEvent(event)
    }
    const click = async (world: { x: number; y: number }, init: MouseEventInit = {}) => {
      at('pointerdown', world, init)
      at('pointerup', world, init)
      await nextTick()
    }
    const drag = async (
      from: { x: number; y: number },
      to: { x: number; y: number },
      init: MouseEventInit = {},
    ) => {
      at('pointerdown', from)
      at('pointermove', { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, init)
      at('pointermove', to, init)
      at('pointerup', to, init)
      await nextTick()
      await nextTick()
    }
    const shape = (id: string) => readScene(mounted.doc).rectangles.find((s) => s.id === id)
    const zoomTo = async (scale: number) => {
      mounted.canvas.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
          clientX: VIEW.width / 2,
          clientY: VIEW.height / 2,
          deltaY: -Math.log(scale) / 0.002,
        }),
      )
      zoom = scale
      await nextTick()
    }
    return { ...mounted, click, drag, shape, zoomTo }
  }

  it('lines up the corner of a new rectangle with the edge of a shape nearby', async () => {
    const { drag, doc } = await mountView('rectangle', [box('ref', 200, 0, 100, 50)])

    await drag({ x: 0, y: 100 }, { x: 197, y: 160 })

    const created = readScene(doc).rectangles.find((s) => s.id !== 'ref')
    expect(created).toMatchObject({ x: 0, y: 100, width: 200, height: 60 })
  })

  it('lines up the real edges of a multi-selection, not its padded frame', async () => {
    const { click, drag, shape } = await mountView('select', [
      box('a', 0, 0, 40, 40),
      box('b', 60, 0, 40, 40),
      box('ref', 200, 200, 100, 50),
    ])
    await click({ x: 10, y: 10 })
    await click({ x: 80, y: 20 }, { shiftKey: true })

    await drag({ x: 20, y: 20 }, { x: 217, y: 20 })

    expect(shape('a')).toMatchObject({ x: 200, y: 0 })
    expect(shape('b')).toMatchObject({ x: 260, y: 0 })
  })

  it('lines up the real edges of a multi-selection at 200% zoom', async () => {
    const { click, drag, shape, zoomTo } = await mountView('select', [
      box('a', 0, 0, 40, 40),
      box('b', 60, 0, 40, 40),
      box('ref', 150, 100, 100, 40),
    ])
    await zoomTo(2)
    await click({ x: 10, y: 10 })
    await click({ x: 80, y: 20 }, { shiftKey: true })

    await drag({ x: 20, y: 20 }, { x: 168.5, y: 20 })

    expect(shape('a')!.x).toBeCloseTo(150)
    expect(shape('b')!.x).toBeCloseTo(210)
  })

  it('does not snap a new rectangle while Ctrl is held', async () => {
    const { drag, doc } = await mountView('rectangle', [box('ref', 200, 0, 100, 50)])

    await drag({ x: 0, y: 100 }, { x: 197, y: 160 }, { ctrlKey: true })

    const created = readScene(doc).rectangles.find((s) => s.id !== 'ref')
    expect(created).toMatchObject({ x: 0, y: 100, width: 197, height: 60 })
  })

  it('keeps snapping along the free direction while Shift locks the other', async () => {
    const { drag, shape } = await mountView('select', [
      box('a', 0, 0, 40, 40),
      box('ref', 200, 100, 40, 40),
    ])

    await drag({ x: 20, y: 20 }, { x: 217, y: 25 }, { shiftKey: true })

    expect(shape('a')).toMatchObject({ x: 200, y: 0 })
  })

  it('ignores shapes that are off screen', async () => {
    const { drag, shape } = await mountView('select', [
      box('a', 0, 0, 40, 40),
      box('ref', 200, 1000, 100, 50),
    ])
    await drag({ x: 20, y: 20 }, { x: 217, y: 20 })

    expect(shape('a')).toMatchObject({ x: 197, y: 0 })
  })

  it('snaps a corner resize of a selection that includes text', async () => {
    const text = {
      ...box('t', 60, 0, 40, 40),
      kind: 'text' as const,
      text: 'Hi',
      fontSize: 20,
      wrap: false,
    }
    const { click, drag, shape } = await mountView('select', [
      box('a', 0, 0, 40, 40),
      text,
      box('ref', 200, 0, 100, 100),
    ])
    await click({ x: 10, y: 10 })
    await click({ x: 80, y: 20 }, { shiftKey: true })

    await drag({ x: 103, y: 43 }, { x: 200, y: 81.8 })

    const resized = shape('a')!
    expect(resized.x).toBeCloseTo(0)
    expect(resized.y).toBeCloseTo(0)
    expect(resized.width).toBeCloseTo(80)
    expect(resized.height).toBeCloseTo(80)
  })
})
