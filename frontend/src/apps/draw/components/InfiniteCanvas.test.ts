import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, provide, ref, type App } from 'vue'
import * as Y from 'yjs'

import { toast } from '@/platform/feedback'

import { bigDrawing } from '../canvas/bigDrawing.fakes'
import {
  DRAWING_DOCUMENT,
  type CanvasHost,
  type DrawingDocument,
  type PeerOnCanvas,
} from '../canvas/drawingDocument'
import { freeDrawPath, moveFreeDraw, type FreeDrawShape } from '../canvas/scene'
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
    LoadingIndicator: passthrough('LoadingIndicator'),
    Select: passthrough('Select'),
    TextInput: passthrough('TextInput', 'input'),
    Tooltip: passthrough('Tooltip'),
    TooltipProvider: passthrough('TooltipProvider'),
  }
})
vi.mock('../canvas/scene', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../canvas/scene')>()
  return { ...actual, freeDrawPath: vi.fn(actual.freeDrawPath) }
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
  phone?: boolean
  loading?: boolean
  fitted?: boolean
}

async function mountCanvas(options: CanvasOptions = {}) {
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    run(0)
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  const unfollow = vi.fn()
  const doc = new Y.Doc()
  const editable = ref(options.editable ?? false)
  const peers = ref<PeerOnCanvas[]>([])
  const loading = ref(options.loading ?? false)
  let live: LiveScene | null = null
  const settle = vi.fn(() => live?.settle())
  const drawing = fromPartial<DrawingDocument>({
    loading,
    editable,
    canUndo: ref(false),
    canRedo: ref(false),
    peers,
    followedView: ref(options.fitted ? null : { x: 0, y: 0, scale: 1 }),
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
    commit: vi.fn((continueStep?: boolean) => {
      live?.push(continueStep)
    }),
    settle,
    undo: () => live?.undo() ?? false,
    redo: () => live?.redo() ?? false,
    storePicture: vi.fn(async () => ''),
    pictureUrl: () => '',
    pointAt: vi.fn(),
    select: vi.fn(),
    preview: vi.fn(),
    laser: vi.fn(),
    showView: vi.fn(),
    unfollow,
    ownsKeyboard: () => true,
  })
  host = document.createElement('div')
  document.body.append(host)
  app = createApp({
    setup() {
      provide(DRAWING_DOCUMENT, drawing)
      return () =>
        h(InfiniteCanvas, { activeTool: options.activeTool ?? null, phone: options.phone })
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
  return { canvas, unfollow, doc, settle, editable, drawing, peers, loading }
}

describe('showing a pen stroke and the laser to others while they happen', () => {
  it('keeps the shared pointer under the mouse while the view scrolls beneath it, until it leaves', async () => {
    const { canvas, drawing } = await mountCanvas()
    mouse(canvas, 'pointermove', 140, 120)
    const scroll = async () => {
      canvas.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 100 }),
      )
      await nextTick()
    }
    const shared = () => vi.mocked(drawing.pointAt).mock.calls.at(-1)?.[0]
    const before = shared()!

    await scroll()
    expect(shared()).toEqual({ x: before.x, y: before.y + 100 })

    canvas.dispatchEvent(new MouseEvent('pointerleave'))
    await scroll()
    expect(shared()).toBeNull()
  })

  it('hands each laser move to the room and lets go when the button lifts', async () => {
    const { canvas, drawing } = await mountCanvas({ editable: true, activeTool: 'laser' })
    mouse(canvas, 'pointerdown', 100, 100)
    mouse(canvas, 'pointermove', 140, 120)
    mouse(canvas, 'pointerup', 180, 120)

    const calls = vi.mocked(drawing.laser).mock.calls
    expect(calls.map(([point]) => point && Math.round(point.x))).toEqual([100, 140, 180, null])
    expect(calls[0]?.[1]).toBe(true)
  })

  it('names the stroke preview with the id the finished stroke is saved under', async () => {
    const { canvas, drawing, doc } = await mountCanvas({
      editable: true,
      activeTool: 'draw',
      liveScene: true,
    })
    mouse(canvas, 'pointerdown', 20, 20)
    mouse(canvas, 'pointermove', 60, 60)
    mouse(canvas, 'pointermove', 90, 40)
    await nextTick()
    mouse(canvas, 'pointerup', 120, 80)
    await nextTick()

    const previewed = vi
      .mocked(drawing.preview)
      .mock.calls.flatMap(([draft]) => (draft?.kind === 'freedraw' ? [draft] : []))
    expect(previewed.at(-1)?.points.length).toBeGreaterThan(1)
    const ids = readScene(doc).rectangles.map((shape) => shape.id)
    expect(previewed[0]?.id).toMatch(/^draw-/)
    expect(ids).toContain(previewed[0]?.id)
  })
})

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

describe('looking at a drawing that cannot be edited here, by touch', () => {
  const wide: Scene = {
    rectangles: [
      { id: 'wide', x: 0, y: 0, width: 2000, height: 1000, rotation: 0, cornerRadius: 0 },
    ],
    lines: [],
  }

  async function mountPhoneCanvas(phone = true) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, width: 390, height: 700 }),
    )
    const mounted = await mountCanvas({ liveScene: true, initial: wide, phone, fitted: true })
    const zoom = () => mounted.canvas.querySelector('.zoom-label')?.textContent
    const tap = (x: number, y: number) => {
      mounted.canvas.dispatchEvent(pointerEvent('pointerdown', 1, x, y))
      mounted.canvas.dispatchEvent(pointerEvent('pointerup', 1, x, y))
    }
    return { ...mounted, zoom, tap }
  }

  afterEach(() => vi.restoreAllMocks())

  it('opens fitted to the whole drawing, on a phone and on a larger screen', async () => {
    const { zoom, canvas } = await mountPhoneCanvas(true)
    expect(zoom()).toBe('18%')
    expect(canvas.querySelector('.history-controls')).toBeNull()
    app?.unmount()
    host?.remove()

    const larger = await mountPhoneCanvas(false)
    expect(larger.zoom()).toBe('18%')
    expect(larger.canvas.querySelector('.history-controls')).not.toBeNull()
  })

  it('opens at 1280x800 fitted with a 5% margin, never past 100%, and an empty one centred at 100%', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, width: 1280, height: 800 }),
    )
    const view = (canvas: Element) =>
      canvas.querySelector('svg g[transform]')?.getAttribute('transform')
    const label = (canvas: Element) => canvas.querySelector('.zoom-label')?.textContent
    const hidden = (canvas: Element) =>
      canvas.querySelector('.canvas-surface')?.classList.contains('is-hidden')

    const blank = await mountCanvas({
      liveScene: true,
      initial: { rectangles: [], lines: [] },
      fitted: true,
    })
    expect(label(blank.canvas)).toBe('100%')
    expect(view(blank.canvas)).toBe('translate(640 400) scale(1)')
    expect(hidden(blank.canvas)).toBe(false)
    app?.unmount()
    host?.remove()

    const small = await mountCanvas({
      fitted: true,
      liveScene: true,
      initial: {
        rectangles: [{ id: 's', x: 0, y: 0, width: 40, height: 20, rotation: 0, cornerRadius: 0 }],
        lines: [],
      },
    })
    expect(label(small.canvas)).toBe('100%')
    expect(view(small.canvas)).toBe('translate(620 390) scale(1)')
    app?.unmount()
    host?.remove()

    const large = await mountCanvas({ fitted: true, liveScene: true, initial: wide })
    expect(label(large.canvas)).toBe('58%')
    expect(view(large.canvas)).toBe('translate(64 112) scale(0.576)')
  })

  it('shows a loading indicator, not the board, until the drawing has loaded and been fitted', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, width: 390, height: 700 }),
    )
    const { canvas, loading } = await mountCanvas({
      liveScene: true,
      fitted: true,
      initial: wide,
      loading: true,
    })
    const surface = () => canvas.querySelector('.canvas-surface')
    expect(canvas.querySelector('.canvas-loading')?.textContent).toContain('Opening drawing…')
    expect(surface()?.classList.contains('is-hidden')).toBe(true)

    expect(canvas.querySelector('.viewport-panel')?.classList.contains('is-hidden')).toBe(true)
    loading.value = false
    await nextTick()
    await nextTick()

    expect(canvas.querySelector('.canvas-loading')).toBeNull()
    expect(surface()?.classList.contains('is-hidden')).toBe(false)
    expect(canvas.querySelector('.viewport-panel')?.classList.contains('is-hidden')).toBe(false)
    expect(canvas.querySelector('.zoom-label')?.textContent).toBe('18%')
  })

  it('fits the whole drawing on screen after a double tap', async () => {
    const { canvas, zoom, tap } = await mountPhoneCanvas()
    canvas.dispatchEvent(pointerEvent('pointerdown', 1, 100, 300))
    canvas.dispatchEvent(pointerEvent('pointerdown', 2, 200, 300))
    canvas.dispatchEvent(pointerEvent('pointermove', 1, 0, 300))
    canvas.dispatchEvent(pointerEvent('pointerup', 1, 0, 300))
    canvas.dispatchEvent(pointerEvent('pointerup', 2, 200, 300))
    await nextTick()
    expect(zoom()).toBe('35%')

    tap(200, 300)
    await nextTick()
    expect(zoom()).toBe('35%')
    tap(204, 302)
    await nextTick()

    expect(zoom()).toBe('18%')
  })

  it('leaves the view alone for taps far apart or after a drag', async () => {
    const { canvas, tap } = await mountPhoneCanvas()
    const view = () => canvas.querySelector('svg g[transform]')?.getAttribute('transform')

    tap(50, 50)
    tap(300, 600)
    canvas.dispatchEvent(pointerEvent('pointerdown', 1, 300, 600))
    canvas.dispatchEvent(pointerEvent('pointermove', 1, 360, 600))
    canvas.dispatchEvent(pointerEvent('pointerup', 1, 360, 600))
    await nextTick()
    const dragged = view()
    tap(300, 600)
    await nextTick()

    expect(view()).toBe(dragged)
  })

  it('never selects or changes a shape when it is tapped or dragged', async () => {
    const { canvas, doc, tap } = await mountPhoneCanvas()
    const before = JSON.stringify(readScene(doc))

    tap(100, 100)
    canvas.dispatchEvent(pointerEvent('pointerdown', 1, 100, 100))
    canvas.dispatchEvent(pointerEvent('pointermove', 1, 200, 150))
    canvas.dispatchEvent(pointerEvent('pointerup', 1, 200, 150))
    await nextTick()

    expect(canvas.querySelector('.selection-handle')).toBeNull()
    expect(JSON.stringify(readScene(doc))).toBe(before)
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
    return { ...mounted, at, click, drag, shape, zoomTo }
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

  it('lines up a text box drawn by dragging with the edge of a shape nearby', async () => {
    const { at, canvas } = await mountView('text', [box('ref', 200, 0, 100, 50)])
    const preview = () => canvas.querySelector('.text-box-preview')

    at('pointerdown', { x: 0, y: 100 })
    at('pointermove', { x: 100, y: 105 })
    at('pointermove', { x: 197, y: 105 })
    await nextTick()

    expect(preview()?.getAttribute('x')).toBe('0')
    expect(preview()?.getAttribute('width')).toBe('200')
    expect(canvas.querySelectorAll('.snap-guide-line').length).toBeGreaterThan(0)
  })

  it('keeps a click with the text tool a click when it lands a few pixels from a shape edge', async () => {
    const { at, canvas } = await mountView('text', [box('ref', 200, 0, 100, 50)])

    at('pointerdown', { x: 195, y: 100 })
    at('pointerup', { x: 195, y: 100 })
    await nextTick()

    const editor = canvas.querySelector('.text-editor')
    expect(editor).not.toBeNull()
    expect(editor?.classList.contains('is-wrapped-editor')).toBe(false)
  })

  it('snaps the corner of a single text box resized by its corner', async () => {
    const text = {
      ...box('t', 0, 100, 40, 25),
      kind: 'text' as const,
      text: 'Hi',
      fontSize: 20,
      wrap: true,
    }
    vi.stubGlobal(
      'FormData',
      class {
        constructor(private form: HTMLFormElement) {}
        get() {
          return this.form.querySelector('textarea')?.value ?? ''
        }
      },
    )
    const { at, click, shape } = await mountView('select', [text, box('ref', 200, 0, 100, 50)])
    await click({ x: 20, y: 110 })

    at('pointerdown', { x: 43, y: 128 })
    for (const point of [
      { x: 60, y: 140 },
      { x: 120, y: 180 },
      { x: 216, y: 232 },
    ])
      at('pointermove', point)
    at('pointerup', { x: 216, y: 232 })
    await nextTick()

    const resized = shape('t')!
    expect(resized.x).toBeCloseTo(0)
    expect(resized.x + resized.width).toBeCloseTo(200)
  })
})

describe('arrows attached to shapes', () => {
  const VIEW = { width: 800, height: 600 }
  const box = (id: string, x: number, y: number) => ({
    id,
    x,
    y,
    width: 100,
    height: 50,
    rotation: 0,
    cornerRadius: 0,
  })
  const tied = {
    id: 'arrow-1',
    kind: 'arrow' as const,
    start: { x: 100, y: 25 },
    end: { x: 300, y: 25 },
    startBinding: { id: 'a' },
    endBinding: { id: 'b' },
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function mountView(activeTool: DrawingTool, initial: Scene) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, ...VIEW }),
    )
    const mounted = await mountCanvas({ editable: true, activeTool, liveScene: true, initial })
    await nextTick()
    const at = (
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      world: { x: number; y: number },
      init: MouseEventInit = {},
    ) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: world.x + VIEW.width / 2,
        clientY: world.y + VIEW.height / 2,
        button: 0,
        ...init,
      })
      Object.defineProperty(event, 'pointerId', { value: 1 })
      Object.defineProperty(event, 'pointerType', { value: 'mouse' })
      Object.defineProperty(event, 'pressure', { value: 0.5 })
      mounted.canvas.dispatchEvent(event)
    }
    const drag = async (
      from: { x: number; y: number },
      to: { x: number; y: number },
      init: MouseEventInit = {},
    ) => {
      at('pointerdown', from, init)
      at('pointermove', { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, init)
      at('pointermove', to, init)
      await nextTick()
      const highlighted = [...mounted.canvas.querySelectorAll('[data-testid="attach-highlight"]')]
        .length
      at('pointerup', to, init)
      await nextTick()
      await nextTick()
      return highlighted
    }
    const click = async (world: { x: number; y: number }) => {
      at('pointerdown', world)
      at('pointerup', world)
      await nextTick()
    }
    const key = async (key: string, init: KeyboardEventInit = {}) => {
      mounted.canvas.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }))
      await nextTick()
    }
    const lines = () => readScene(mounted.doc).lines
    const shape = (id: string) => readScene(mounted.doc).rectangles.find((s) => s.id === id)
    return { ...mounted, at, drag, click, key, lines, shape }
  }

  it('attaches both ends of a new arrow to the shapes it joins, lighting them up', async () => {
    const { drag, lines } = await mountView('arrow', {
      rectangles: [box('a', 0, 0), box('b', 300, 0)],
      lines: [],
    })

    const highlighted = await drag({ x: 53, y: 27 }, { x: 347, y: 22 })

    expect(highlighted).toBe(2)
    expect(lines()).toMatchObject([
      {
        start: { x: 50, y: 25 },
        end: { x: 350, y: 25 },
        startBinding: { id: 'a', at: [0.5, 0.5] },
        endBinding: { id: 'b', at: [0.5, 0.5] },
      },
    ])
  })

  it('shows the spot an end will snap to, and lands the arrowhead on the outer edge of the border', async () => {
    const { canvas, lines, at } = await mountView('arrow', {
      rectangles: [box('b', 300, 0)],
      lines: [],
    })
    const spot = () => canvas.querySelector('[data-testid="snap-spot"]')

    at('pointerdown', { x: 100, y: 60 })
    at('pointermove', { x: 200, y: 40 })
    at('pointermove', { x: 296, y: 28 })
    await nextTick()
    expect(spot()?.getAttribute('data-kind')).toBe('middle')
    expect([spot()?.getAttribute('cx'), spot()?.getAttribute('cy')]).toEqual(['300', '25'])
    at('pointerup', { x: 296, y: 28 })
    await nextTick()

    expect(spot()).toBeNull()
    expect(lines()[0]).toMatchObject({
      end: { x: 299, y: 25 },
      endBinding: { id: 'b', at: [0, 0.5] },
    })
  })

  it('puts the tip at the same place whether the end is dragged or the whole line is moved', async () => {
    const { click, drag, lines } = await mountView('select', {
      rectangles: [box('b', 300, 0)],
      lines: [
        { id: 'dragged', kind: 'arrow', start: { x: 100, y: 100 }, end: { x: 200, y: 100 } },
        {
          id: 'moved',
          kind: 'arrow',
          start: { x: 100, y: 200 },
          end: { x: 299, y: 40 },
          endBinding: { id: 'b', at: [0, 0.8] },
        },
      ],
    })

    await click({ x: 150, y: 100 })
    await drag({ x: 200, y: 100 }, { x: 296, y: 28 })
    await drag({ x: 199.5, y: 120 }, { x: 196.5, y: 103 })

    const line = (id: string) => lines().find((candidate) => candidate.id === id)
    expect(line('dragged')).toMatchObject({
      end: { x: 299, y: 25 },
      endBinding: { id: 'b', at: [0, 0.5] },
    })
    expect(line('moved')?.end).toEqual(line('dragged')?.end)
    expect(line('moved')?.endBinding).toEqual(line('dragged')?.endBinding)
  })

  it('attaches an end dropped within 8 pixels of a shape, and never while Ctrl is held', async () => {
    const { drag, lines } = await mountView('arrow', {
      rectangles: [box('b', 300, 0)],
      lines: [],
    })

    await drag({ x: 0, y: 25 }, { x: 293, y: 10 })
    await drag({ x: 0, y: 125 }, { x: 350, y: 25 }, { ctrlKey: true })

    const [near, bypassed] = lines()
    const crossing = 25 - (15 * 50) / 57
    expect(near!.endBinding).toEqual({ id: 'b', at: [0, crossing / 50] })
    expect(near!.end.x).toBeCloseTo(299)
    expect(near!.end.y).toBeCloseTo(crossing - 15 / 57)
    expect(bypassed).toMatchObject({ end: { x: 350, y: 25 } })
    expect(bypassed).not.toHaveProperty('endBinding')
    expect(bypassed).not.toHaveProperty('startBinding')
  })

  it('carries the arrow along with a moved shape, in one step that undo reverts together', async () => {
    const { drag, doc, lines, shape } = await mountView('select', {
      rectangles: [box('a', 0, 0), box('b', 300, 0)],
      lines: [tied],
    })
    const steps = new Y.UndoManager([doc.getMap('rectangles'), doc.getMap('lines')], {
      trackedOrigins: new Set(['draw-live-scene']),
      captureTimeout: 0,
    })

    await drag({ x: 350, y: 25 }, { x: 350, y: 225 })

    expect(shape('b')).toMatchObject({ x: 300, y: 200 })
    const [moved] = lines()
    expect(moved!.end.y).toBeCloseTo(199)
    expect(moved!.start.y).toBeCloseTo(51)
    expect(moved).toMatchObject({ startBinding: { id: 'a' }, endBinding: { id: 'b' } })

    steps.undo()
    expect(shape('b')).toMatchObject({ x: 300, y: 0 })
    expect(lines()).toEqual([tied])
  })

  it('detaches an attached end dragged away from its shape', async () => {
    const { drag, click, lines } = await mountView('select', {
      rectangles: [box('a', 0, 0), box('b', 300, 0)],
      lines: [tied],
    })
    await click({ x: 200, y: 25 })

    await drag({ x: 300, y: 25 }, { x: 300, y: 200 })

    expect(lines()[0]).toMatchObject({ end: { x: 300, y: 200 }, startBinding: { id: 'a' } })
    expect(lines()[0]).not.toHaveProperty('endBinding')
  })

  it('leaves the arrows of a deleted shape where they were, unattached', async () => {
    const { click, key, lines } = await mountView('select', {
      rectangles: [box('a', 0, 0), box('b', 300, 0)],
      lines: [tied],
    })
    await click({ x: 350, y: 25 })

    await key('Delete')

    const { endBinding: _gone, ...left } = tied
    expect(lines()).toEqual([{ ...left, order: expect.any(Number) }])
  })

  it('keeps copies of shapes and their arrow attached to each other', async () => {
    const { key, lines, doc } = await mountView('select', {
      rectangles: [box('a', 0, 0), box('b', 300, 0)],
      lines: [tied],
    })

    await key('a', { ctrlKey: true })
    await key('d', { ctrlKey: true })

    const copyOf = (x: number) => readScene(doc).rectangles.find((s) => s.x === x + 10)!.id
    expect(lines().find((line) => line.id !== 'arrow-1')).toMatchObject({
      start: { x: 111, y: 35 },
      end: { x: 309, y: 35 },
      startBinding: { id: copyOf(0) },
      endBinding: { id: copyOf(300) },
    })
    expect(lines().find((line) => line.id === 'arrow-1')).toEqual({
      ...tied,
      order: expect.any(Number),
    })
  })

  it('gives a free arrow when only the arrow is copied', async () => {
    const { click, key, lines } = await mountView('select', {
      rectangles: [box('a', 0, 0), box('b', 300, 0)],
      lines: [tied],
    })
    await click({ x: 200, y: 25 })

    await key('d', { ctrlKey: true })

    const copy = lines().find((line) => line.id !== 'arrow-1')
    expect(copy).toMatchObject({ start: { x: 110, y: 35 }, end: { x: 310, y: 35 } })
    expect(copy).not.toHaveProperty('startBinding')
    expect(copy).not.toHaveProperty('endBinding')
  })

  it('opens an older drawing exactly as it was saved', async () => {
    const free = {
      id: 'free',
      kind: 'arrow' as const,
      start: { x: 0, y: 0 },
      end: { x: 300, y: 25 },
    }
    const stale = { ...tied, start: { x: 1, y: 2 }, end: { x: 3, y: 4 } }
    const { lines } = await mountView('select', {
      rectangles: [box('a', 0, 0), box('b', 300, 0)],
      lines: [free, stale],
    })

    expect(lines()).toEqual([stale, free])
  })

  it('lets a corner-to-corner line inside a shape follow the pointer across a shape nested in it', async () => {
    const frame = { ...box('frame', -200, -150), width: 330, height: 304, cornerRadius: 12 }
    const inner = { ...box('inner', -200, -150), width: 330, height: 304, kind: 'diamond' as const }
    const across = {
      id: 'across',
      kind: 'line' as const,
      start: { x: -200, y: 2 },
      end: { x: 130, y: 2 },
    }
    const { at, canvas, lines } = await mountView('line', {
      rectangles: [frame, inner],
      lines: [across],
    })
    const pendingEnd = () => {
      const d = canvas.querySelector('.drawn-line.is-pending')?.getAttribute('d') ?? ''
      return d
        .match(/-?[\d.]+/g)
        ?.slice(-2)
        .map(Number)
    }

    at('pointerdown', { x: -199, y: 153 })
    const path = [
      { x: -150, y: 107 },
      { x: -90, y: 52 },
      { x: -20, y: -12 },
      { x: 40, y: -67 },
      { x: 70, y: -95 },
      { x: 100, y: -122 },
    ]
    for (const point of path) {
      at('pointermove', point)
      await nextTick()
      expect(pendingEnd()).toEqual([point.x, point.y])
    }
    at('pointermove', { x: 128, y: -148 })
    at('pointerup', { x: 128, y: -148 })
    await nextTick()

    const drawn = lines().find((line) => line.id !== 'across')
    expect(drawn?.end).toEqual({ x: 130, y: -150 })
    expect(drawn?.startBinding).toMatchObject({ id: 'frame', at: [0, 1] })
  })
})

describe('a big drawing', () => {
  afterEach(() => vi.restoreAllMocks())

  function strokes(count: number): Scene {
    const drawn = bigDrawing(count * 5).rectangles.filter(
      (shape): shape is FreeDrawShape => 'points' in shape,
    )
    return {
      rectangles: drawn.map((stroke, index) =>
        moveFreeDraw(stroke, { x: index * 150 - stroke.x, y: -stroke.y }),
      ),
      lines: [],
    }
  }

  async function mountBig(initial: Scene) {
    vi.stubGlobal(
      'FormData',
      class {
        constructor(private form: HTMLFormElement) {}
        get() {
          return this.form.querySelector('textarea')?.value ?? ''
        }
      },
    )
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, width: 1000, height: 800 }),
    )
    const mounted = await mountCanvas({ liveScene: true, initial, editable: true })
    await nextTick()
    vi.mocked(freeDrawPath).mockClear()
    return mounted
  }

  const drawn = (canvas: HTMLElement) => canvas.querySelectorAll('[data-shape-id]')

  it('draws only the shapes near the screen, and still lists every shape', async () => {
    const { canvas } = await mountBig(bigDrawing(200))

    expect(drawn(canvas).length).toBeGreaterThan(0)
    expect(drawn(canvas).length).toBeLessThan(60)
    expect(canvas.querySelector('[role="listbox"]')?.getAttribute('aria-label')).toMatch(/of 200/)
    expect(canvas.querySelector('[data-shape-id="big-0"]')).not.toBeNull()
    expect(canvas.querySelector('[data-shape-id="big-199"]')).toBeNull()
  })

  it("doesn't redraw any shape when someone else's pointer moves", async () => {
    const { peers } = await mountBig(strokes(5))

    peers.value = [
      {
        pid: 2,
        user: 'other@example.com',
        name: 'Other',
        colour: undefined,
        pointer: { x: 40, y: 40 },
        selection: [],
        draft: null,
        view: null,
      },
    ]
    await nextTick()

    expect(freeDrawPath).not.toHaveBeenCalled()
  })

  it('redraws only the shape someone else changed', async () => {
    const initial = strokes(5)
    const { doc, canvas } = await mountBig(initial)
    const [moved, ...rest] = initial.rectangles.filter(
      (shape): shape is FreeDrawShape => 'points' in shape,
    )
    const shifted = {
      ...moved!,
      points: moved!.points.map((point) => ({ x: point.x + 30, y: point.y })),
    }

    writeScene(doc, { rectangles: [shifted, ...rest], lines: [] })
    await nextTick()

    expect(freeDrawPath).toHaveBeenCalledTimes(1)
    expect(canvas.querySelector(`[data-shape-id="${moved!.id}"] path`)?.getAttribute('d')).toBe(
      freeDrawPath(shifted),
    )
  })

  it('draws only the new shape when someone else adds one under the others', async () => {
    const initial = strokes(5)
    const { doc, canvas } = await mountBig(initial)
    const [first] = initial.rectangles.filter((shape): shape is FreeDrawShape => 'points' in shape)
    const added = { ...moveFreeDraw(first!, { x: 20, y: 200 }), id: 'added', order: -1 }

    writeScene(doc, { rectangles: [added, ...initial.rectangles], lines: [] })
    await nextTick()

    expect(freeDrawPath).toHaveBeenCalledTimes(1)
    expect(drawn(canvas)[0]?.getAttribute('data-shape-id')).toBe('added')
  })
})

describe('small keyboard and clipboard fixes', () => {
  const VIEW = { width: 800, height: 600 }
  const box = (id: string): Scene['rectangles'][number] => ({
    id,
    x: 0,
    y: 0,
    width: 50,
    height: 50,
    rotation: 0,
    cornerRadius: 0,
  })
  async function mountScene() {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, ...VIEW }),
    )
    const mounted = await mountCanvas({
      editable: true,
      activeTool: 'select',
      liveScene: true,
      initial: { rectangles: [box('a')], lines: [] },
    })
    await nextTick()
    return mounted
  }
  const press = async (key: string, init: KeyboardEventInit = {}) => {
    host!
      .querySelector('section')!
      .dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
      )
    await nextTick()
  }
  const paste = (data: Record<string, string>) => {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: { items: [], getData: (type: string) => data[type] ?? '' },
    })
    document.dispatchEvent(event)
    return event
  }

  it('turns pasted plain text into a text box, without an error message', async () => {
    const { doc } = await mountScene()
    const event = paste({ 'text/plain': 'Ship it on Friday' })
    await nextTick()

    expect(event.defaultPrevented).toBe(true)
    const added = readScene(doc).rectangles.filter((shape) => shape.id !== 'a')
    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({ kind: 'text', text: 'Ship it on Friday' })
    expect(document.body.textContent).not.toContain('valid Draw drawing')
  })

  it('shows a visible message when a picture is too big or the wrong type', async () => {
    await mountScene()
    vi.mocked(toast.error).mockClear()
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
    const big = new File(['x'], 'big.png', { type: 'image/png' })
    Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 })
    Object.defineProperty(input, 'files', { value: [big], configurable: true })
    input.dispatchEvent(new Event('change'))
    await nextTick()
    expect(toast.error).toHaveBeenCalledWith('Use a PNG, JPEG, GIF, or WebP image up to 10 MB.')
  })

  it('shows a visible message when a picture cannot be stored', async () => {
    const { drawing } = await mountScene()
    vi.mocked(drawing.storePicture).mockRejectedValueOnce(new Error('upload failed'))
    vi.mocked(toast.error).mockClear()
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 10
        naturalHeight = 10
        onload: (() => void) | null = null
        set src(_value: string) {
          queueMicrotask(() => this.onload?.())
        }
      },
    )
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
    const file = new File(['x'], 'photo.png', { type: 'image/png' })
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    input.dispatchEvent(new Event('change'))
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not add photo.png.'))
  })

  it('undoes a run of arrow-key nudges as one step', async () => {
    const { doc, drawing } = await mountScene()
    await press('a', { ctrlKey: true })
    await press('ArrowRight')
    await press('ArrowRight')
    await press('ArrowDown', { shiftKey: true })
    expect(readScene(doc).rectangles[0]).toMatchObject({ x: 2, y: 10 })

    drawing.undo()
    expect(readScene(doc).rectangles[0]).toMatchObject({ x: 0, y: 0 })
  })
})

describe('pasting shapes copied from another drawing', () => {
  function pasteEvent(scene: unknown) {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    const text = JSON.stringify({ format: 'draw', scene })
    Object.defineProperty(event, 'clipboardData', {
      value: { items: [], getData: (type: string) => (type === 'text/plain' ? text : '') },
    })
    return event
  }

  const geometry = { x: 0, y: 0, width: 10, height: 10, rotation: 0, cornerRadius: 0 }

  it('adds a picture that names a file this drawing holds, not the other drawing', async () => {
    const { doc, drawing } = await mountCanvas({ editable: true, liveScene: true })
    const adoptPictures = vi.fn(
      async (sources: readonly string[]) =>
        new Map(sources.map((source) => [source, `here-${source}`])),
    )
    Object.assign(drawing, { adoptPictures })

    document.dispatchEvent(
      pasteEvent({
        rectangles: [
          { id: 'pic', kind: 'image', src: 'there-pic', ...geometry },
          { id: 'box', ...geometry },
        ],
        lines: [],
      }),
    )

    await vi.waitFor(() => expect(readScene(doc).rectangles).toHaveLength(2))
    expect(adoptPictures).toHaveBeenCalledWith(['there-pic'])
    const sources = readScene(doc).rectangles.map((shape) => shape.src)
    expect(sources).toContain('here-there-pic')
    expect(sources).not.toContain('there-pic')
  })

  it('says when a picture could not be copied', async () => {
    const warning = vi.spyOn(toast, 'warning').mockImplementation(() => '')
    const { doc, drawing } = await mountCanvas({ editable: true, liveScene: true })
    Object.assign(drawing, { adoptPictures: vi.fn(async () => new Map()) })

    document.dispatchEvent(
      pasteEvent({
        rectangles: [{ id: 'pic', kind: 'image', src: 'gone-pic', ...geometry }],
        lines: [],
      }),
    )

    await vi.waitFor(() => expect(readScene(doc).rectangles).toHaveLength(1))
    expect(warning).toHaveBeenCalledWith(
      'Some pictures could not be copied into this drawing, so others may not see them.',
    )
    warning.mockRestore()
  })

  it('pastes the shapes it can read and says how many it left out', async () => {
    const warning = vi.spyOn(toast, 'warning').mockImplementation(() => '')
    const { doc, drawing } = await mountCanvas({ editable: true, liveScene: true })
    Object.assign(drawing, { adoptPictures: vi.fn(async () => new Map()) })

    document.dispatchEvent(
      pasteEvent({
        rectangles: [
          { id: 'box', ...geometry },
          { ...geometry, id: 'odd', x: 'left' },
        ],
        lines: [],
      }),
    )

    await vi.waitFor(() => expect(readScene(doc).rectangles).toHaveLength(1))
    expect(warning).toHaveBeenCalledWith(
      "1 of the copied shapes can't be read by this version of Draw, so they were left out.",
    )
    warning.mockRestore()
  })
})

describe('hand-test fixes: pen loops, live drags, view-only zoom and pasted pictures', () => {
  const VIEW = { width: 800, height: 600 }
  const box = (id: string, x: number, y = 0) => ({
    id,
    x,
    y,
    width: 100,
    height: 50,
    rotation: 0,
    cornerRadius: 0,
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function mountView(options: CanvasOptions) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, ...VIEW }),
    )
    const mounted = await mountCanvas({ liveScene: true, ...options })
    await nextTick()
    const at = (
      type: 'pointerdown' | 'pointermove' | 'pointerup',
      world: { x: number; y: number },
    ) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: world.x + VIEW.width / 2,
        clientY: world.y + VIEW.height / 2,
        button: 0,
      })
      Object.defineProperty(event, 'pointerId', { value: 1 })
      Object.defineProperty(event, 'pointerType', { value: 'mouse' })
      Object.defineProperty(event, 'pressure', { value: 0.5 })
      mounted.canvas.dispatchEvent(event)
    }
    const key = async (key: string) => {
      mounted.canvas.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      )
      await nextTick()
    }
    return { ...mounted, at, key }
  }

  it('saves a pen loop drawn past its start as a closed loop, so its fill shows', async () => {
    const { at, doc } = await mountView({ editable: true, activeTool: 'draw' })
    at('pointerdown', { x: 0, y: 0 })
    for (const point of [
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
      { x: 0, y: 30 },
      { x: 0, y: -20 },
    ])
      at('pointermove', point)
    at('pointerup', { x: 0, y: -20 })
    await nextTick()

    const stroke = readScene(doc).rectangles.find(
      (shape): shape is FreeDrawShape => shape.kind === 'freedraw',
    )
    if (!stroke) throw new Error('the pen stroke was not saved')
    const { points } = stroke
    expect(points[0]).toEqual(points.at(-1))
    expect(points.some((point) => point.y < 0)).toBe(false)
    expect(stroke.pressures).toHaveLength(points.length)
  })

  it('shares a drag live as one move step and says when it is done', async () => {
    const { at, drawing } = await mountView({
      editable: true,
      activeTool: 'select',
      initial: { rectangles: [box('a', 0)], lines: [] },
    })
    const sent = () => vi.mocked(drawing.preview).mock.calls

    at('pointerdown', { x: 50, y: 25 })
    at('pointermove', { x: 70, y: 35 })
    at('pointermove', { x: 90, y: 45 })
    await nextTick()
    expect(sent().at(-1)?.[0]).toEqual({ kind: 'move', dx: 40, dy: 20, count: 1 })

    at('pointerup', { x: 90, y: 45 })
    await nextTick()
    expect(sent().some(([draft, finished]) => draft === null && finished === true)).toBe(true)
  })

  it('drops the shared drag without a done step when it is cancelled with Esc', async () => {
    const { at, key, drawing } = await mountView({
      editable: true,
      activeTool: 'select',
      initial: { rectangles: [box('a', 0)], lines: [] },
    })
    at('pointerdown', { x: 50, y: 25 })
    at('pointermove', { x: 90, y: 45 })
    await nextTick()
    vi.mocked(drawing.preview).mockClear()

    await key('Escape')

    const calls = vi.mocked(drawing.preview).mock.calls
    expect(calls.at(-1)).toEqual([null])
    expect(calls.some(([, finished]) => finished)).toBe(false)
  })

  it("draws someone else's dragged shape and its attached line live, without storing them", async () => {
    const rightMiddle: [number, number] = [1, 0.5]
    const leftMiddle: [number, number] = [0, 0.5]
    const tied = {
      id: 'tie',
      kind: 'line' as const,
      start: { x: 100, y: 25 },
      end: { x: 299, y: 25 },
      startBinding: { id: 'a', at: rightMiddle },
      endBinding: { id: 'b', at: leftMiddle },
    }
    const { canvas, doc, peers } = await mountView({
      editable: true,
      activeTool: 'select',
      initial: { rectangles: [box('a', 0), box('b', 300)], lines: [tied] },
    })
    const peer = {
      pid: 9,
      user: 'bea@example.com',
      name: 'Bea',
      colour: undefined,
      pointer: null,
      laser: null,
      view: null,
      selection: ['b'],
    }

    peers.value = [{ ...peer, draft: { kind: 'move', dx: 50, dy: 100, count: 1 } }]
    await nextTick()
    await nextTick()

    const drawnBox = canvas.querySelector('[data-shape-id="b"] rect')
    expect(drawnBox?.getAttribute('x')).toBe('350')
    expect(drawnBox?.getAttribute('y')).toBe('100')
    const line = canvas.querySelector('[data-shape-id="tie"] path')?.getAttribute('d') ?? ''
    expect(line).toMatch(/349 125$/)
    expect(readScene(doc).rectangles.find((shape) => shape.id === 'b')).toMatchObject({ x: 300 })
    expect(readScene(doc).lines[0]).toMatchObject({ end: { x: 299, y: 25 } })

    peers.value = [{ ...peer, draft: null }]
    await nextTick()
    await nextTick()
    expect(canvas.querySelector('[data-shape-id="b"] rect')?.getAttribute('x')).toBe('300')
  })

  it('moves an attached arrow tip onto the outline when the shape loses its border', async () => {
    const leftMiddle: [number, number] = [0, 0.5]
    const tied = {
      id: 'tie',
      kind: 'line' as const,
      start: { x: 100, y: 25 },
      end: { x: 299, y: 25 },
      endBinding: { id: 'b', at: leftMiddle },
    }
    const { canvas, doc } = await mountView({
      editable: true,
      activeTool: 'select',
      initial: { rectangles: [box('b', 300)], lines: [tied] },
    })
    const tip = () => canvas.querySelector('[data-shape-id="tie"] path')?.getAttribute('d') ?? ''
    expect(tip()).toMatch(/299 25$/)

    writeScene(doc, { rectangles: [{ ...box('b', 300), stroke: null }], lines: [tied] })
    await nextTick()
    await nextTick()

    expect(tip()).toMatch(/300 25$/)
  })

  it('lets someone who can only view zoom with plain +, - and 0', async () => {
    const { key, canvas } = await mountView({ editable: false })
    const zoom = () => canvas.textContent?.match(/\d+%/)?.[0]

    await key('+')
    expect(zoom()).not.toBe('100%')
    await key('0')
    expect(zoom()).toBe('100%')
  })

  it('names how many pasted pictures were left out when only some are too big', async () => {
    await mountView({ editable: true, activeTool: 'select' })
    vi.mocked(toast.warning).mockClear()
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 10
        naturalHeight = 10
        onload: (() => void) | null = null
        set src(_value: string) {
          queueMicrotask(() => this.onload?.())
        }
      },
    )
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
    const big = new File(['x'], 'big.png', { type: 'image/png' })
    Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 })
    const small = new File(['x'], 'small.png', { type: 'image/png' })
    Object.defineProperty(input, 'files', { value: [big, small], configurable: true })
    input.dispatchEvent(new Event('change'))

    await vi.waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(
        '1 of 2 pictures was left out. Use PNG, JPEG, GIF, or WebP images up to 10 MB.',
      ),
    )
    expect(toast.warning).toHaveBeenCalledOnce()
  })
})

describe('an empty drawing', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function mountEmpty(options: CanvasOptions = {}) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, width: 800, height: 600 }),
    )
    const mounted = await mountCanvas({ liveScene: true, fitted: true, ...options })
    await nextTick()
    const hint = () => mounted.canvas.querySelector('[data-empty-hint]')
    const mouse = (type: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number) =>
      mounted.canvas.dispatchEvent(pointerEvent(type, 1, x, y, 'mouse'))
    return { ...mounted, hint, mouse }
  }

  it('shows a short hint in the middle of the board to someone who can edit', async () => {
    const { hint } = await mountEmpty({ editable: true, activeTool: 'select' })

    expect(hint()?.textContent).toContain('Pick a tool above to start drawing')
    expect(hint()?.getAttribute('aria-hidden')).toBeNull()
  })

  it('hides the hint as soon as the first shape is drawn', async () => {
    const { hint, mouse, doc } = await mountEmpty({ editable: true, activeTool: 'rectangle' })
    expect(hint()).not.toBeNull()

    mouse('pointerdown', 300, 200)
    mouse('pointermove', 360, 240)
    await nextTick()
    expect(hint()).toBeNull()

    mouse('pointermove', 420, 280)
    mouse('pointerup', 420, 280)
    await nextTick()
    await nextTick()
    expect(readScene(doc).rectangles).toHaveLength(1)
    expect(hint()).toBeNull()
  })

  it('shows no hint to someone who can only view, while it opens, or once it has shapes', async () => {
    expect((await mountEmpty({ editable: false })).hint()).toBeNull()
    app?.unmount()
    host?.remove()

    expect((await mountEmpty({ editable: true, loading: true })).hint()).toBeNull()
    app?.unmount()
    host?.remove()

    const drawn = await mountEmpty({
      editable: true,
      initial: {
        rectangles: [{ id: 'a', x: 0, y: 0, width: 40, height: 40, rotation: 0, cornerRadius: 0 }],
        lines: [],
      },
    })
    expect(drawn.hint()).toBeNull()
  })
})
