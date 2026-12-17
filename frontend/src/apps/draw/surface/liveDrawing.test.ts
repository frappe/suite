import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import * as Y from 'yjs'

import type { DocumentSession } from '@/apps/drive'

import { createLiveDrawing } from './liveDrawing'

const shared: {
  cursors: unknown[]
  doc: Y.Doc | null
  opens: number
  closes: number
  closeGate: Promise<void> | null
  onClose: (() => void) | null
  opened: Record<string, unknown> | null
  restores: { seq: number; docBefore: string[] }[]
  status: Record<string, unknown>
  statusChanged: () => void
} = vi.hoisted(() => ({
  opened: null,
  status: {},
  statusChanged: () => {},
  restores: [],
  cursors: new Array<unknown>(),
  doc: null,
  opens: 0,
  closes: 0,
  closeGate: null,
  onClose: null,
}))

const nodes = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@/api', () => ({
  api: { drive: { nodes: { get: 'drive.nodes.get' } } },
  client: { query: nodes.query },
  useUpload: () => ({}),
}))
vi.mock('@/platform/collab/peers', () => ({
  peerName: () => 'Ana',
  peopleOf: () => [],
  presenceColours: () => new Map(),
}))
vi.mock('@/platform/collab', () => ({
  isRecoverable: () => true,
  watchConversion: () => ({ stop() {} }),
  openCollabRoom: async (options: Record<string, unknown>) => {
    shared.opens += 1
    shared.opened = options
    const listeners = new Set<() => void>()
    const status = (shared.status = {
      canWrite: true,
      saveState: 'clean',
      blockReason: null,
      isReopenNeeded: false,
      unsentCount: 0,
    })
    const notify = () => {
      for (const listener of listeners) listener()
    }
    return {
      state: 'live',
      room: {
        doc: shared.doc,
        status,
        presence: {
          peers: [],
          ownPid: 1,
          ownArrival: 0,
          onChange: () => () => {},
          awareness: {
            setLocalStateField: (_field: string, value: unknown) => shared.cursors.push(value),
            getStates: () => new Map(),
            on() {},
            off() {},
          },
        },
        onChange: (listener: () => void) => {
          listeners.add(listener)
          shared.statusChanged = notify
          return () => {
            listeners.delete(listener)
            shared.statusChanged = () => {}
          }
        },
        loseAccess: async () => {
          status.canWrite = false
          notify()
        },
        regainAccess: async (mayEdit: () => boolean) => {
          if (mayEdit()) {
            status.canWrite = true
            notify()
          }
        },
        close: async () => {
          shared.onClose?.()
          if (shared.closeGate) await shared.closeGate
          shared.closes += 1
        },
        flush: async () => {},
        restoreVersion: async (seq: number, edit: () => void) => {
          shared.restores.push({ seq, docBefore: [...shared.doc!.getMap('rectangles').keys()] })
          shared.doc!.transact(edit, 'restore')
          return { outcome: 'landed' }
        },
      },
    }
  },
}))

function session() {
  return fromPartial<DocumentSession>({
    nodeId: 'node-1',
    state: ref('Active'),
    access: ref({ role: 40 }),
  })
}

function box(id: string, fields: Record<string, unknown>) {
  const shape = new Y.Map<unknown>()
  for (const [key, value] of Object.entries(fields)) shape.set(key, value)
  return [id, shape] as const
}

describe('a pen stroke and the laser shown to others', () => {
  async function opened() {
    shared.doc = new Y.Doc()
    shared.cursors.length = 0
    const drawing = createLiveDrawing(session())
    await drawing.open()
    return drawing
  }

  it('sends the last points of a finished stroke marked done, then clears it', async () => {
    const drawing = await opened()
    const points = [
      { x: 0, y: 0 },
      { x: 5, y: 5 },
    ]
    drawing.preview({ kind: 'freedraw', id: 'draw-1', points })
    points.push({ x: 9, y: 3 })
    drawing.preview(null, true)

    expect(shared.cursors.at(-1)).toMatchObject({
      draft: { kind: 'freedraw', id: 'draw-1', from: 0, tail: [0, 0, 5, 5, 9, 3], done: 1 },
    })
    await vi.waitFor(() => expect(shared.cursors.at(-1) ?? {}).not.toHaveProperty('draft'))
    drawing.close()
  })

  it('clears a cancelled stroke without marking it done', async () => {
    const drawing = await opened()
    drawing.preview({ kind: 'freedraw', id: 'draw-1', points: [{ x: 0, y: 0 }] })
    drawing.preview(null)

    expect(shared.cursors.some((cursor) => JSON.stringify(cursor).includes('"done"'))).toBe(false)
    expect(shared.cursors.at(-1) ?? {}).not.toHaveProperty('draft')
    drawing.close()
  })

  it('sends the laser with its last points and keeps one id until it lifts', async () => {
    const drawing = await opened()
    drawing.laser({ x: 1, y: 1 }, true)
    drawing.laser({ x: 2, y: 2 })
    drawing.laser({ x: 3, y: 4 })
    drawing.laser(null)

    expect(shared.cursors.at(-1)).toMatchObject({
      laser: { from: 0, tail: [1, 1, 2, 2, 3, 4] },
    })
    await vi.waitFor(() => expect(shared.cursors.at(-1) ?? {}).not.toHaveProperty('laser'))
    drawing.close()
  })
})

describe('a whiteboard joining a call', () => {
  it('shares the view the canvas showed before the room opened, so followers land on it', async () => {
    shared.doc = new Y.Doc()
    const drawing = createLiveDrawing(
      fromPartial<DocumentSession>({
        nodeId: 'node-1',
        state: ref('Active'),
        access: ref({ role: 40 }),
      }),
    )
    drawing.showView({ x: 120, y: -40, scale: 2 })

    await drawing.open()

    expect(shared.cursors.at(-1)).toMatchObject({ view: { x: 120, y: -40, scale: 2 } })
    drawing.close()
  })

  it('reopens in place by closing the current room and opening a fresh one', async () => {
    shared.doc = new Y.Doc()
    shared.opens = 0
    shared.closes = 0
    const drawing = createLiveDrawing(session())
    drawing.attach({
      scene: () => ({ rectangles: [], lines: [] }),
      show: () => {},
      isBusy: () => false,
    })
    await drawing.open()
    const first = drawing.room.value

    await drawing.reopen()

    expect([shared.opens, shared.closes]).toEqual([2, 1])
    expect(drawing.room.value).not.toBe(first)
    expect(drawing.mode.value).toBe('live')
    drawing.close()
  })

  it('opens only one room when Reload is pressed twice before the old room closes', async () => {
    shared.doc = new Y.Doc()
    shared.opens = 0
    shared.closes = 0
    let releaseClose = () => {}
    const closeStarted = new Promise<void>((resolve) => {
      shared.onClose = resolve
    })
    shared.closeGate = new Promise<void>((resolve) => {
      releaseClose = resolve
    })
    const drawing = createLiveDrawing(session())
    drawing.attach({
      scene: () => ({ rectangles: [], lines: [] }),
      show: () => {},
      isBusy: () => false,
    })
    await drawing.open()

    const first = drawing.reopen()
    const second = drawing.reopen()
    await closeStarted
    await Promise.resolve()
    expect(shared.opens).toBe(1)

    releaseClose()
    shared.closeGate = null
    shared.onClose = null
    await Promise.all([first, second])

    expect([shared.opens, shared.closes]).toEqual([2, 1])
    expect(drawing.mode.value).toBe('live')
    drawing.close()
  })

  it('keeps the last scene and pauses editing when the merged scene cannot be drawn', async () => {
    const doc = new Y.Doc()
    shared.doc = doc
    const geometry = { x: 0, y: 0, width: 10, height: 10, rotation: 0, cornerRadius: 0 }
    doc.getMap('rectangles').set(...box('kept', geometry))
    const drawing = createLiveDrawing(session())
    const shown: unknown[] = []
    drawing.attach({
      scene: () => ({ rectangles: [], lines: [] }),
      show: (scene) => shown.push(scene),
      isBusy: () => false,
    })
    await drawing.open()
    expect([drawing.editable.value, shown.length]).toEqual([true, 2])

    const remote = new Y.Doc()
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(doc))
    remote.getMap('rectangles').set(...box('broken', { ...geometry, x: 'left' }))
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(remote), 'remote')

    expect([drawing.editable.value, drawing.isUnreadable.value, shown.length]).toEqual([
      false,
      true,
      2,
    ])
    drawing.close()
  })

  it('switches between view and edit in place without closing or reopening the room', async () => {
    shared.doc = new Y.Doc()
    shared.opens = 0
    shared.closes = 0
    const access = ref({ role: 40 })
    const drawing = createLiveDrawing(
      fromPartial<DocumentSession>({
        nodeId: 'node-1',
        state: ref('Active'),
        access,
      }),
    )
    await drawing.open()
    const first = drawing.room.value
    expect(drawing.editable.value).toBe(true)

    access.value = { role: 10 }
    await vi.waitFor(() => expect(drawing.editable.value).toBe(false))
    expect([shared.opens, shared.closes, drawing.room.value]).toEqual([1, 0, first])

    access.value = { role: 40 }
    await vi.waitFor(() => expect(drawing.editable.value).toBe(true))
    expect([shared.opens, shared.closes, drawing.room.value]).toEqual([1, 0, first])
    drawing.close()
  })
})

describe('a drawing opened where editing is not offered, such as a phone', () => {
  it('shows the drawing and live edits from others but saves nothing from this screen', async () => {
    const doc = new Y.Doc()
    shared.doc = doc
    const geometry = { x: 0, y: 0, width: 10, height: 10, rotation: 0, cornerRadius: 0 }
    const drawing = createLiveDrawing(session(), { mayEdit: () => false })
    const shown: { rectangles: { id: string }[] }[] = []
    drawing.attach({
      scene: () => ({ rectangles: [{ id: 'local', ...geometry }], lines: [] }),
      show: (scene) => shown.push(scene),
      isBusy: () => false,
    })
    await drawing.open()

    drawing.commit()
    const remote = new Y.Doc()
    remote.getMap('rectangles').set(...box('theirs', geometry))
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(remote), 'remote')

    expect([drawing.writable.value, drawing.editable.value]).toEqual([true, false])
    expect([...doc.getMap('rectangles').keys()]).toEqual(['theirs'])
    expect(shown.at(-1)?.rectangles.map((shape) => shape.id)).toEqual(['theirs'])
    drawing.close()
  })
})

describe('restoring a version', () => {
  const geometry = { x: 0, y: 0, width: 10, height: 10, rotation: 0, cornerRadius: 0 }

  async function storedVersion(...ids: string[]) {
    const then = new Y.Doc()
    for (const id of ids) then.getMap('rectangles').set(...box(id, geometry))
    const stream = new Response(new Uint8Array(Y.encodeStateAsUpdate(then))).body!.pipeThrough(
      new CompressionStream('gzip'),
    )
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer())
    const record = {
      schema: 'draw-document/2',
      codec: 'yjs1',
      state: btoa(String.fromCharCode(...compressed)),
    }
    return new TextEncoder().encode(JSON.stringify(record))
  }

  it('sends what the canvas holds first, then makes the drawing the version and forgets undo', async () => {
    shared.doc = new Y.Doc()
    shared.restores = []
    const drawing = createLiveDrawing(session())
    let scene = { rectangles: [{ id: 'drawn', ...geometry }], lines: [] }
    drawing.attach({ scene: () => scene, show: () => {}, isBusy: () => false })
    await drawing.open()
    drawing.commit()
    scene = {
      rectangles: [
        { id: 'drawn', ...geometry },
        { id: 'unsent', ...geometry },
      ],
      lines: [],
    }
    expect(drawing.canUndo.value).toBe(true)

    const notice = await drawing.restoreVersion(3, await storedVersion('kept'))

    expect(notice).toEqual({ isRestored: true, message: 'Version restored' })
    expect(shared.restores).toEqual([{ seq: 3, docBefore: ['drawn', 'unsent'] }])
    expect([...shared.doc.getMap('rectangles').keys()]).toEqual(['kept'])
    expect(drawing.canUndo.value).toBe(false)
    drawing.close()
  })

  it('restores nothing for someone who cannot edit', async () => {
    shared.doc = new Y.Doc()
    shared.restores = []
    const drawing = createLiveDrawing(
      fromPartial<DocumentSession>({
        nodeId: 'node-1',
        state: ref('Active'),
        access: ref({ role: 10 }),
      }),
    )
    await drawing.open()

    const notice = await drawing.restoreVersion(3, await storedVersion('kept'))

    expect(notice.isRestored).toBe(false)
    expect(shared.restores).toEqual([])
    drawing.close()
  })

  it('opens a fresh room when a restore leaves this one needing it and nothing unsent would be lost', async () => {
    shared.doc = new Y.Doc()
    shared.opens = 0
    shared.closes = 0
    const drawing = createLiveDrawing(session())
    await drawing.open()

    Object.assign(shared.status, { isReopenNeeded: true, unsentCount: 2, isKeptOnDevice: false })
    shared.statusChanged()
    expect([shared.opens, drawing.isPaused.value]).toEqual([1, true])

    Object.assign(shared.status, { isKeptOnDevice: true, hasCopyFailed: false })
    shared.statusChanged()
    await vi.waitFor(() => expect(shared.opens).toBe(2))

    expect(shared.closes).toBe(1)
    expect(drawing.mode.value).toBe('live')
    drawing.close()
  })

  it('hands the room who restored a version, so the panel can tell', async () => {
    shared.doc = new Y.Doc()
    const told = vi.fn()
    const drawing = createLiveDrawing(session(), { onVersionRestored: told })
    await drawing.open()

    expect(shared.opened?.onVersionRestored).toBe(told)
    drawing.close()
  })
})

describe('pictures for an export', () => {
  function pictureSession(status: string, src: string | null) {
    const handle = { status: ref(status), src: ref(src) }
    const drawing = createLiveDrawing(
      fromPartial<DocumentSession>({
        nodeId: 'node-1',
        state: ref('Active'),
        access: ref({ role: 40 }),
        media: () => handle,
        credentials: { context: { scope: 'link' } },
      }),
    )
    return { drawing, handle }
  }

  it('waits for a loading picture, and gives up on a refused one at once', async () => {
    const { drawing, handle } = pictureSession('loading', null)
    const loading = drawing.loadPicture('pic1')
    handle.src.value = '/files/pic1.png'
    handle.status.value = 'ready'

    expect(await loading).toBe('/files/pic1.png')
    expect(await pictureSession('refused', null).drawing.loadPicture('pic2')).toBe('')
    expect(await drawing.loadPicture('https://example.com/a.png')).toBe('https://example.com/a.png')
  })

  it('gives up on a picture that never loads', async () => {
    vi.useFakeTimers()
    try {
      const loading = pictureSession('unanswered', null).drawing.loadPicture('pic3')
      await vi.advanceTimersByTimeAsync(5000)
      expect(await loading).toBe('')
    } finally {
      vi.useRealTimers()
    }
  })

  it('names a picture by its Drive title without the upload prefix', async () => {
    const { drawing } = pictureSession('ready', '/x')
    nodes.query.mockResolvedValueOnce({ title: '0a1b2c3d beach.png' })
    nodes.query.mockResolvedValueOnce({ title: 'Business plan.png' })
    nodes.query.mockRejectedValueOnce(new Error('refused'))

    expect(await drawing.pictureName('pic1')).toBe('beach.png')
    expect(await drawing.pictureName('pic2')).toBe('Business plan.png')
    expect(await drawing.pictureName('pic3')).toBe('Untitled picture')
    expect(nodes.query).toHaveBeenCalledWith(
      'drive.nodes.get',
      { node: 'pic1' },
      { context: { scope: 'link' } },
    )
  })
})
