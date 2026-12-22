import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import type { PeerOnCanvas } from '../canvas/drawingDocument'
import type { Point } from '../canvas/geometry'
import type { FreeDrawShape } from '../canvas/scene'
import PeerPointers from '../components/PeerPointers.vue'
import {
  drawPosition,
  moveLaser,
  PeerPaths,
  presenceCursor,
  startLaser,
  type CursorWire,
  type LaserSource,
  type PeerDraft,
  type PeerLaser,
} from './presence'

const PRESENCE_BYTES = 2048

function spiral(length: number, size = 1): Point[] {
  return Array.from({ length }, (_, i) => ({
    x: 4000.123 * size + Math.cos(i / 25) * (i / 3.7),
    y: -3000.456 * size + Math.sin(i / 25) * (i / 3.7),
  }))
}

function rounded(point: Point): Point {
  return { x: Math.round(point.x * 10) / 10, y: Math.round(point.y * 10) / 10 }
}

function overTheWire(cursor: CursorWire | null): unknown {
  const state = { cursor, at: 123_456_789, typed: 12_345, idleFor: 299_999, hiddenFor: 59_999 }
  expect(new TextEncoder().encode(JSON.stringify(state)).byteLength).toBeLessThanOrEqual(
    PRESENCE_BYTES,
  )
  return JSON.parse(JSON.stringify(cursor))
}

function freedraw(points: Point[], id = 'draw-0123456789abcdef0123456789abcdef'): PeerDraft {
  return {
    kind: 'freedraw',
    id,
    points,
    strokeWidth: 2,
    stroke: '#1e1e1e',
    strokeStyle: 'solid',
    opacity: 1,
  }
}

function sendStroke(points: Point[], step: number, delivered: (message: number) => boolean) {
  const paths = new PeerPaths()
  const ends: number[] = []
  for (let end = 1; end < points.length; end += step) ends.push(end)
  ends.push(points.length)
  let shown: PeerDraft | undefined
  ends.forEach((end, message) => {
    const cursor = presenceCursor({
      pointer: points[end - 1]!,
      selection: [],
      draft: freedraw(points.slice(0, end)),
      view: { x: 1, y: 2, scale: 1 },
      laser: null,
    })
    const wire = overTheWire(cursor)
    if (delivered(message) || end === points.length) shown = paths.read(7, wire)?.draft
  })
  return shown
}

describe('a long pen stroke seen by others while it is drawn', () => {
  it('arrives point for point, for a 2,000-point stroke, in messages under 2 KB', () => {
    const points = spiral(2000)
    const shown = sendStroke(points, 9, () => true)
    expect(shown?.kind).toBe('freedraw')
    if (shown?.kind !== 'freedraw') return
    expect(shown.points).toEqual(points.map(rounded))
  })

  it('still arrives whole when the live server keeps only some of the messages', () => {
    const points = spiral(2000)
    const shown = sendStroke(points, 12, (message) => message % 4 === 0)
    if (shown?.kind !== 'freedraw') throw new Error('no stroke')
    expect(shown.points).toEqual(points.map(rounded))
  })

  it('stays under 2 KB with far-away points and a full selection', () => {
    const points = spiral(400, 30)
    const cursor = presenceCursor({
      pointer: points.at(-1)!,
      selection: Array.from({ length: 50 }, (_, i) => `draw-${String(i).padStart(32, '0')}`),
      draft: freedraw(points),
      view: { x: -123_456.7, y: 765_432.1, scale: 0.1234 },
      laser: null,
    })
    expect(new PeerPaths().read(7, overTheWire(cursor))?.draft?.kind).toBe('freedraw')
  })

  it('starts a new stroke over when the id changes', () => {
    const paths = new PeerPaths()
    const first = spiral(30)
    paths.read(7, overTheWire(presenceCursor({ draft: freedraw(first, 'draw-a') })))
    const second = spiral(5)
    const shown = paths.read(7, overTheWire(presenceCursor({ draft: freedraw(second, 'draw-b') })))
    if (shown?.draft?.kind !== 'freedraw') throw new Error('no stroke')
    expect(shown.draft.points).toEqual(second.map(rounded))
    expect(shown.draft.id).toBe('draw-b')
  })

  it('draws the stroke with the same curve and colour the drawer sees', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const peer: PeerOnCanvas = {
      pid: 7,
      user: 'alex@example.com',
      name: 'Alex',
      colour: undefined,
      pointer: null,
      selection: [],
      draft: {
        kind: 'freedraw',
        id: 'draw-1',
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 20, y: 10 },
          { x: 30, y: 10 },
          { x: 40, y: 0 },
        ],
        strokeWidth: 4,
        stroke: '#e03131',
        strokeStyle: 'dashed',
        opacity: 0.5,
      },
      laser: null,
      view: null,
    }
    const app = createApp({
      render: () =>
        h('svg', [
          h(PeerPointers, {
            peers: [peer],
            shapes: [],
            scale: 1,
            paintColor: (colour: string | undefined) => colour,
          }),
        ]),
    })
    app.mount(host)
    try {
      const stroke = host.querySelector<SVGPathElement>('path[data-peer-draft="7"]')
      expect(stroke?.getAttribute('d')).toBe('M 0 0 Q 10 0 15 5 Q 20 10 25 10 Q 30 10 35 5 L 40 0')
      expect(stroke?.style.stroke).toBe('rgb(224, 49, 49)')
      expect(stroke?.style.strokeWidth).toBe('4px')
      expect(stroke?.style.strokeDasharray).toBe('8 5')
      expect(stroke?.style.opacity).toBe('0.5')
    } finally {
      app.unmount()
      host.remove()
    }
  })
})

describe('the ink of a stroke preview', () => {
  function inkOf(draft: PeerDraft) {
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () =>
        h('svg', [
          h(PeerPointers, {
            peers: [
              {
                pid: 7,
                user: 'alex@example.com',
                name: 'Alex',
                colour: undefined,
                pointer: null,
                selection: [],
                draft,
                laser: null,
                view: null,
              } satisfies PeerOnCanvas,
            ],
            shapes: [],
            scale: 1,
            paintColor: () => undefined,
          }),
        ]),
    })
    app.mount(host)
    const stroke = host.querySelector<SVGPathElement>('path[data-peer-draft="7"]')?.style.stroke
    app.unmount()
    host.remove()
    return stroke
  }

  it('uses the drawing ink for a default pen, not the person colour', () => {
    expect(inkOf({ kind: 'freedraw', id: 'draw-1', points: spiral(3) })).toBe('var(--draw-ink)')
  })

  it('draws no outline for a pen with no border, after the trip over the wire', () => {
    const cursor = presenceCursor({ draft: { ...freedraw(spiral(3)), stroke: null } })
    const heard = new PeerPaths().read(7, drawPosition(overTheWire(cursor)))
    if (heard?.draft?.kind !== 'freedraw') throw new Error('no stroke')
    expect(heard.draft.stroke).toBeNull()
    expect(inkOf(heard.draft)).toBe('none')
  })
})

describe('a closed loop with a fill', () => {
  it('is filled for others while it is drawn, as it is for the drawer', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const loop = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 10, y: 20 },
      { x: 0, y: 0 },
    ]
    const app = createApp({
      render: () =>
        h('svg', [
          h(PeerPointers, {
            peers: [
              {
                pid: 7,
                user: 'alex@example.com',
                name: 'Alex',
                colour: undefined,
                pointer: null,
                selection: [],
                draft: { kind: 'freedraw', id: 'draw-1', points: loop, fill: '#ffc9c9' },
                laser: null,
                view: null,
              } satisfies PeerOnCanvas,
            ],
            shapes: [],
            scale: 2,
            paintColor: (colour: string | undefined) => colour,
          }),
        ]),
    })
    app.mount(host)
    try {
      const stroke = host.querySelector<SVGPathElement>('path[data-peer-draft="7"]')
      expect(stroke?.getAttribute('d')).toMatch(/Z$/)
      expect(stroke?.style.fill).toBe('rgb(255, 201, 201)')
      expect(stroke?.classList.contains('peer-draft-freedraw')).toBe(true)
    } finally {
      app.unmount()
      host.remove()
    }
  })
})

describe('a finished stroke taking over from its preview', () => {
  afterEach(() => vi.useRealTimers())

  function mount(draft: () => PeerDraft | null, shapes: () => FreeDrawShape[]) {
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () =>
        h('svg', [
          h(PeerPointers, {
            peers: [
              {
                pid: 7,
                user: 'alex@example.com',
                name: 'Alex',
                colour: undefined,
                pointer: null,
                selection: [],
                draft: draft(),
                laser: null,
                view: null,
              } satisfies PeerOnCanvas,
            ],
            shapes: shapes(),
            scale: 1,
            paintColor: () => undefined,
          }),
        ]),
    })
    app.mount(host)
    return {
      shown: () => host.querySelector('[data-peer-draft="7"]'),
      unmount: () => {
        app.unmount()
        host.remove()
      },
    }
  }

  const stroke: PeerDraft = { ...freedraw(spiral(20), 'draw-done'), done: true }
  const finished: FreeDrawShape = {
    id: 'draw-done',
    kind: 'freedraw',
    points: spiral(20),
    pressures: [],
    simulatePressure: true,
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    rotation: 0,
    cornerRadius: 0,
  }

  it('keeps the preview after the pen lifts until the finished stroke arrives', async () => {
    const draft = ref<PeerDraft | null>(stroke)
    const shapes = ref<FreeDrawShape[]>([])
    const view = mount(
      () => draft.value,
      () => shapes.value,
    )
    try {
      draft.value = null
      await nextTick()
      expect(view.shown()).not.toBeNull()
      shapes.value = [finished]
      await nextTick()
      expect(view.shown()).toBeNull()
    } finally {
      view.unmount()
    }
  })

  it('lets the preview go if the finished stroke never arrives', async () => {
    vi.useFakeTimers()
    const draft = ref<PeerDraft | null>(stroke)
    const view = mount(
      () => draft.value,
      () => [],
    )
    try {
      draft.value = null
      await nextTick()
      expect(view.shown()).not.toBeNull()
      vi.advanceTimersByTime(2000)
      await nextTick()
      expect(view.shown()).toBeNull()
    } finally {
      view.unmount()
    }
  })

  it('drops a cancelled stroke at once', async () => {
    const draft = ref<PeerDraft | null>(freedraw(spiral(20), 'draw-cancelled'))
    const view = mount(
      () => draft.value,
      () => [],
    )
    try {
      draft.value = null
      await nextTick()
      expect(view.shown()).toBeNull()
    } finally {
      view.unmount()
    }
  })

  it('hides the live preview once the finished stroke is on the canvas', () => {
    const view = mount(
      () => stroke,
      () => [finished],
    )
    try {
      expect(view.shown()).toBeNull()
    } finally {
      view.unmount()
    }
  })
})

describe('the laser seen by others', () => {
  function sweep(paths: PeerPaths, points: Point[], step: number, id = 'laser-1') {
    let source: LaserSource | null = null
    let shown: PeerLaser | undefined
    points.forEach((point, index) => {
      source = moveLaser(index === 0 || !source ? startLaser(id) : source, point)
      if (index % step === step - 1 || index === points.length - 1) {
        const cursor = presenceCursor({ pointer: point, laser: source })
        shown = paths.read(7, overTheWire(cursor))?.laser
      }
    })
    return shown
  }

  it('sends each laser move, so others can draw the same trail', () => {
    const points = spiral(300)
    const shown = sweep(new PeerPaths(), points, 6)
    expect(shown?.id).toBe('laser-1')
    expect(shown && shown.from + shown.points.length).toBe(300)
    expect(shown?.points.at(-1)).toEqual(rounded(points.at(-1)!))
    expect(shown?.points.slice(-20)).toEqual(points.slice(-20).map(rounded))
  })

  it('drops the laser when it is no longer held', () => {
    const paths = new PeerPaths()
    sweep(paths, spiral(10), 3)
    expect(paths.read(7, overTheWire(presenceCursor({ pointer: { x: 1, y: 1 } })))?.laser).toBe(
      undefined,
    )
  })

  it('draws a peer laser trail in their colour', async () => {
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () =>
        h('svg', [
          h(PeerPointers, {
            peers: [
              {
                pid: 7,
                user: 'alex@example.com',
                name: 'Alex',
                colour: undefined,
                pointer: { x: 40, y: 0 },
                selection: [],
                draft: null,
                laser: {
                  id: 'laser-1',
                  from: 0,
                  points: [
                    { x: 0, y: 0 },
                    { x: 20, y: 5 },
                    { x: 40, y: 0 },
                  ],
                },
                view: null,
              } satisfies PeerOnCanvas,
            ],
            shapes: [],
            scale: 1,
            paintColor: () => undefined,
          }),
        ]),
    })
    app.mount(host)
    try {
      await vi.waitFor(() =>
        expect(host.querySelector('[data-peer-laser="7"] path')?.getAttribute('d')).toBeTruthy(),
      )
    } finally {
      app.unmount()
      host.remove()
    }
  })
})

describe('live peer drawing drafts in presence', () => {
  it('parses valid drafts and drops malformed ones', () => {
    expect(
      drawPosition({
        draft: { kind: 'rectangle', x: 10, y: 20, width: 80, height: 40, cornerRadius: 8 },
      }),
    ).toEqual({
      draft: { kind: 'rectangle', x: 10, y: 20, width: 80, height: 40, cornerRadius: 8 },
    })
    expect(
      drawPosition({ draft: { kind: 'arrow', start: { x: 0, y: 0 }, end: { x: 50, y: 30 } } }),
    ).toEqual({
      draft: { kind: 'arrow', start: { x: 0, y: 0 }, end: { x: 50, y: 30 } },
    })
    expect(
      drawPosition({ draft: { kind: 'rectangle', x: 0, y: 0, width: -5, height: 10 } }),
    ).toBeNull()
    expect(drawPosition({ draft: { kind: 'freedraw', points: [] } })).toBeNull()
    expect(drawPosition({ draft: { kind: 'unknown', x: 0, y: 0 } })).toBeNull()
  })

  it('renders a peer draft live on canvas and clears it when drawing ends', async () => {
    const draft = ref<PeerDraft | null>({
      kind: 'rectangle',
      x: 10,
      y: 20,
      width: 100,
      height: 60,
    })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      setup() {
        return () =>
          h('svg', [
            h(PeerPointers, {
              peers: [
                {
                  pid: 7,
                  user: 'alex@example.com',
                  name: 'Alex',
                  colour: undefined,
                  pointer: { x: 110, y: 80 },
                  selection: [],
                  draft: draft.value,
                  laser: null,
                  view: null,
                } satisfies PeerOnCanvas,
              ],
              shapes: [],
              scale: 1,
              paintColor: () => undefined,
            }),
          ])
      },
    })
    app.mount(host)
    try {
      expect(host.querySelector('rect[data-peer-draft="7"]')).not.toBeNull()

      draft.value = {
        kind: 'freedraw',
        points: [
          { x: 0, y: 0 },
          { x: 15, y: 25 },
        ],
        strokeWidth: 4,
      }
      await nextTick()
      const stroke = host.querySelector('path[data-peer-draft="7"]')
      expect(stroke).not.toBeNull()
      expect(stroke?.getAttribute('d')).toBe('M 0 0 L 15 25')

      draft.value = null
      await nextTick()
      expect(host.querySelector('[data-peer-draft="7"]')).toBeNull()
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('keeps a pointer, a selection and a view, and drops what does not read as one', () => {
    expect(
      drawPosition({
        pointer: { x: 1, y: 2 },
        selection: ['a', 3],
        view: { x: 5, y: 6, scale: 2 },
      }),
    ).toEqual({ pointer: { x: 1, y: 2 }, selection: ['a'], view: { x: 5, y: 6, scale: 2 } })
    expect(drawPosition({ view: { x: 5, y: 6, scale: 0 } })).toBeNull()
    expect(drawPosition({ view: { x: 5, y: 6, scale: 1 } })).toEqual({
      view: { x: 5, y: 6, scale: 1 },
    })
  })
})

describe('a shape moved or resized by someone else, while they drag', () => {
  const ids = Array.from({ length: 50 }, (_, i) => `rectangle-${String(i).padStart(32, '0')}`)

  it('sends a move as one small step for the whole selection, well under 2 KB', () => {
    const selection = ids.slice(0, 30)
    const cursor = presenceCursor({
      pointer: { x: 10, y: 10 },
      selection,
      draft: { kind: 'move', dx: 12.345, dy: -7.891, count: selection.length },
      view: { x: -123_456.7, y: 765_432.1, scale: 0.1234 },
    })

    const heard = new PeerPaths().read(3, overTheWire(cursor))
    expect(heard?.selection).toEqual(selection)
    expect(heard?.draft).toEqual({ kind: 'move', dx: 12.3, dy: -7.9, count: 30 })
  })

  it('says how big the selection was, so a selection cut to fit is not moved half-way', () => {
    const cursor = presenceCursor({
      pointer: { x: 10, y: 10 },
      selection: ids,
      draft: { kind: 'move', dx: 1, dy: 1, count: ids.length },
    })

    const heard = new PeerPaths().read(3, overTheWire(cursor))
    expect(heard?.selection?.length).toBeLessThan(50)
    expect(heard?.draft).toMatchObject({ kind: 'move', count: 50 })
  })

  it('sends a resize or turn of one shape as its new box, and the last one as done', () => {
    const cursor = presenceCursor({
      pointer: null,
      selection: ['box'],
      draft: {
        kind: 'reshape',
        id: 'box',
        x: 1,
        y: 2,
        width: 30,
        height: 40,
        rotation: 15,
        done: true,
      },
    })

    expect(new PeerPaths().read(3, overTheWire(cursor))?.draft).toEqual({
      kind: 'reshape',
      id: 'box',
      x: 1,
      y: 2,
      width: 30,
      height: 40,
      rotation: 15,
      done: true,
    })
  })

  it('drops a move for a selection too big to share, and a malformed one', () => {
    expect(
      drawPosition({ selection: ['a'], draft: { kind: 'move', dx: 1, dy: 1, count: 51 } }),
    ).toEqual({ selection: ['a'] })
    expect(drawPosition({ draft: { kind: 'move', dx: 'far', dy: 1, count: 1 } })).toBeNull()
    expect(
      drawPosition({ draft: { kind: 'reshape', id: 'a', x: 0, y: 0, width: -1, height: 1 } }),
    ).toBeNull()
  })
})
