import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import * as Y from 'yjs'

import type { DocumentSession } from '@/apps/drive'

import type { Scene } from '../canvas/selection'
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

const nodes = vi.hoisted(() => ({ query: vi.fn(), upload: vi.fn() }))
vi.mock('@/api', () => ({
  api: {
    drive: {
      nodes: { get: 'drive.nodes.get', download: 'drive.nodes.download' },
      uploads: { transfer: 'drive.uploads.transfer' },
    },
  },
  client: { query: nodes.query },
  useUpload: () => ({ run: nodes.upload }),
}))
vi.mock('@/platform/collab/peers', () => ({
  peerName: () => 'Ana',
  peopleOf: () => [],
  presenceColours: () => new Map(),
}))
vi.mock('@/platform/realtime', () => ({ getRealtimeSocket: () => null }))
vi.mock('@/platform/collab', async (actual) => ({
  ...(await actual<typeof import('@/platform/collab')>()),
  watchConversion: () => ({ stop() {} }),
  openCollabRoom: async (
    args: Parameters<typeof import('@/platform/collab').openCollabRoom>[0],
  ) => {
    if (!shared.doc)
      return (await actual<typeof import('@/platform/collab')>()).openCollabRoom(args)
    shared.opens += 1
    shared.opened = { ...args }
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

function session(overrides: Partial<DocumentSession> = {}) {
  return fromPartial<DocumentSession>({
    nodeId: 'node-1',
    title: ref('Board'),
    state: ref('Active'),
    access: ref({ role: 40 }),
    ...overrides,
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

  it('marks a finished move done, then clears it, so others keep it until the saved move arrives', async () => {
    const drawing = await opened()
    drawing.preview({ kind: 'move', dx: 40, dy: 20, count: 2 })
    drawing.preview(null, true)

    expect(shared.cursors.at(-1)).toMatchObject({
      draft: { kind: 'move', dx: 40, dy: 20, count: 2, done: 1 },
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

  it('skips a shape it cannot read, keeps editing, and leaves that shape in the drawing', async () => {
    const doc = new Y.Doc()
    shared.doc = doc
    const geometry = { x: 0, y: 0, width: 10, height: 10, rotation: 0, cornerRadius: 0 }
    doc.getMap('rectangles').set(...box('kept', geometry))
    const drawing = createLiveDrawing(session())
    let canvas: Scene = { rectangles: [], lines: [] }
    drawing.attach({
      scene: () => canvas,
      show: (scene) => (canvas = scene),
      isBusy: () => false,
    })
    await drawing.open()

    const remote = new Y.Doc()
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(doc))
    remote.getMap('rectangles').set(...box('broken', { ...geometry, x: 'left' }))
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(remote), 'remote')

    expect([drawing.editable.value, drawing.isUnreadable.value]).toEqual([true, false])
    expect(drawing.skippedShapes.value).toBe(1)
    expect(canvas.rectangles.map((shape) => shape.id)).toEqual(['kept'])

    canvas = { ...canvas, rectangles: [{ ...canvas.rectangles[0]!, x: 5 }] }
    drawing.commit()

    const stored = doc.getMap<Y.Map<unknown>>('rectangles')
    expect(stored.get('kept')!.get('x')).toBe(5)
    expect(stored.get('broken')!.get('x')).toBe('left')
    drawing.close()
  })

  it('pauses editing and names the reason when a drawing holds more shapes than the canvas can', async () => {
    const doc = new Y.Doc()
    shared.doc = doc
    const geometry = { x: 0, y: 0, width: 1, height: 1, rotation: 0, cornerRadius: 0 }
    doc.transact(() => {
      for (let index = 0; index <= 10000; index++)
        doc.getMap('rectangles').set(...box(`b${index}`, geometry))
    })
    const drawing = createLiveDrawing(session())
    await drawing.open()

    expect(drawing.editable.value).toBe(false)
    expect([drawing.isUnreadable.value, drawing.hasTooManyShapes.value]).toEqual([true, true])
    drawing.close()
  })

  it('keeps readability and committed shapes across edit -> view -> edit with a real room', async () => {
    shared.doc = null
    document.cookie = 'user_id=member%40example.com; path=/'
    const doc = new Y.Doc()
    const g = { x: 10, y: 20, width: 40, height: 30, rotation: 0, cornerRadius: 0 }
    doc.getMap('rectangles').set(...box('rect-1', { id: 'rect-1', ...g }))
    const frame = (header: unknown, cp: Uint8Array = new Uint8Array()) => {
      const h = new TextEncoder().encode(JSON.stringify(header))
      const out = new Uint8Array(12 + h.length + cp.length)
      const view = new DataView(out.buffer)
      view.setUint32(0, h.length)
      view.setUint32(4 + h.length, cp.length)
      out.set(h, 4)
      out.set(cp, 8 + h.length)
      return new Response(out)
    }
    let [rev, refuse] = [0, false]
    const open = { proto: 1, state: 'live', lineage: 'L', can_write: true, client_id: 2 }
    const fetch = async (url: string, init?: RequestInit) => {
      if (refuse) return new Response(JSON.stringify({ collab: 'not_found' }), { status: 404 })
      if (url.endsWith('/document')) return frame(open, Y.encodeStateAsUpdate(doc))
      if (init?.method !== 'POST') return frame({ proto: 1, state: 'live' })
      const body = new Uint8Array(await new Response(init.body).arrayBuffer())
      const len = new DataView(body.buffer).getUint32(0)
      const { to } = JSON.parse(new TextDecoder().decode(body.subarray(4, 4 + len)))
      Y.applyUpdate(doc, body.subarray(4 + len))
      return new Response(JSON.stringify({ rev: ++rev, head: rev, acked: to }))
    }
    const access = ref({ role: 40 })
    let onRefresh = (_fresh: { state: 'Active'; role: number }) => {}
    const drawing = createLiveDrawing(
      session({
        access,
        credentials: fromPartial({ fetch }),
        onAccessRefresh: (fn) => ((onRefresh = fn), () => {}),
      }),
    )
    let shown: Scene = { rectangles: [], lines: [] }
    const host = { scene: () => shown, show: (s: Scene) => (shown = s), isBusy: () => false }
    let detach = drawing.attach(host)
    await drawing.open()

    shown = {
      rectangles: [...shown.rectangles, { id: 'ellipse-1', kind: 'ellipse', ...g }],
      lines: [],
    }
    drawing.commit()
    await drawing.flush()
    const rotate = async (role: number) => {
      refuse = true
      await drawing.room.value!.pull()
      expect(drawing.readable.value).toBe(true)
      refuse = false
      onRefresh({ state: 'Active', role })
      access.value = { role }
    }
    await rotate(10)
    await vi.waitFor(() => expect(drawing.room.value!.status.blockReason).toBeNull())
    expect(drawing.editable.value).toBe(false)
    detach()
    detach = drawing.attach(host)
    expect(shown.rectangles.map((s) => s.id).sort()).toEqual(['ellipse-1', 'rect-1'])

    await rotate(40)
    await vi.waitFor(() => expect(drawing.editable.value).toBe(true))
    await drawing.flush()
    expect([...doc.getMap('rectangles').keys()].sort()).toEqual(['ellipse-1', 'rect-1'])
    detach()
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

describe('pictures from elsewhere', () => {
  const PIXEL =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYGBgAAAABQABh6FO1AAAAABJRU5ErkJggg=='
  const geometry = { x: 0, y: 0, width: 10, height: 10, rotation: 0, cornerRadius: 0 }

  function picture(id: string, src: string) {
    return box(id, { ...geometry, kind: 'image', src })
  }

  function withCredentials(role = 40) {
    return session({
      access: ref({ role }),
      credentials: fromPartial({ context: { scope: 'link' } }),
    })
  }

  it('moves pictures a live drawing embeds into Drive files once someone who can edit opens it', async () => {
    nodes.upload.mockReset().mockResolvedValue({ name: 'stored-pic' })
    const doc = new Y.Doc()
    shared.doc = doc
    const embedded = `data:image/png;base64,${PIXEL}`
    doc.getMap('rectangles').set(...picture('one', embedded))
    doc.getMap('rectangles').set(...picture('two', embedded))
    doc.getMap('rectangles').set(...box('plain', geometry))
    const drawing = createLiveDrawing(withCredentials())
    await drawing.open()

    const stored = doc.getMap<Y.Map<unknown>>('rectangles')
    await vi.waitFor(() => expect(stored.get('one')!.get('src')).toBe('stored-pic'))
    expect(stored.get('two')!.get('src')).toBe('stored-pic')
    expect(stored.get('plain')!.get('x')).toBe(0)
    expect(nodes.upload).toHaveBeenCalledTimes(1)
    const [upload] = nodes.upload.mock.calls[0]!
    expect(upload.parent_node).toBe('node-1')
    expect(upload.file.type).toBe('image/png')
    expect(new Uint8Array(await upload.file.arrayBuffer()).slice(1, 4)).toEqual(
      new TextEncoder().encode('PNG'),
    )
    drawing.close()
  })

  it('leaves embedded pictures alone for a reader', async () => {
    nodes.upload.mockReset().mockResolvedValue({ name: 'stored-pic' })
    const doc = new Y.Doc()
    shared.doc = doc
    doc.getMap('rectangles').set(...picture('one', `data:image/png;base64,${PIXEL}`))
    const drawing = createLiveDrawing(withCredentials(10))
    await drawing.open()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(nodes.upload).not.toHaveBeenCalled()
    drawing.close()
  })

  it('stores a picture from another drawing below this one, and keeps its own pictures', async () => {
    const bytes = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })
    nodes.query.mockReset().mockImplementation(async (ref: string, input: { node: string }) => {
      if (ref === 'drive.nodes.download') return bytes
      return {
        name: input.node,
        title: 'abcd1234 cat.png',
        parent_node: input.node === 'own-pic' ? 'node-1' : 'other-drawing',
      }
    })
    nodes.upload.mockReset().mockResolvedValue({ name: 'stored-copy' })
    const drawing = createLiveDrawing(withCredentials())

    const adopted = await drawing.adoptPictures(['other-pic', 'own-pic', 'other-pic'])

    expect([...adopted]).toEqual([
      ['other-pic', 'stored-copy'],
      ['own-pic', 'own-pic'],
    ])
    expect(nodes.upload).toHaveBeenCalledTimes(1)
    const [upload] = nodes.upload.mock.calls[0]!
    expect(upload.parent_node).toBe('node-1')
    expect(upload.file.type).toBe('image/png')
    expect(upload.filename).toMatch(/^\S{8} cat\.png$/)
  })

  it('leaves out a picture it cannot copy', async () => {
    nodes.query.mockReset().mockRejectedValue(new Error('DriveForbidden'))
    const drawing = createLiveDrawing(withCredentials())

    expect([...(await drawing.adoptPictures(['gone-pic']))]).toEqual([])
  })
})

describe('adding shapes kept from before live editing', () => {
  it('adds and updates them in one undo step, leaving every other shape', async () => {
    const doc = new Y.Doc()
    shared.doc = doc
    const geometry = { x: 0, y: 0, width: 10, height: 10, rotation: 0, cornerRadius: 0 }
    doc.getMap('rectangles').set(...box('changed', geometry))
    doc.getMap('rectangles').set(...box('other', geometry))
    const drawing = createLiveDrawing(session())
    let canvas: Scene = { rectangles: [], lines: [] }
    drawing.attach({ scene: () => canvas, show: (scene) => (canvas = scene), isBusy: () => false })
    await drawing.open()

    const kept: Scene = {
      rectangles: [
        { id: 'changed', ...geometry, x: 9 },
        { id: 'added', ...geometry, y: 7 },
      ],
      lines: [],
    }
    expect(drawing.addShapes(kept)).toBe(true)

    const stored = doc.getMap<Y.Map<unknown>>('rectangles')
    expect([...stored.keys()].sort()).toEqual(['added', 'changed', 'other'])
    expect(stored.get('changed')!.get('x')).toBe(9)
    expect(canvas.rectangles.map((shape) => shape.id).sort()).toEqual(['added', 'changed', 'other'])

    expect(drawing.undo()).toBe(true)
    expect([...stored.keys()].sort()).toEqual(['changed', 'other'])
    expect(stored.get('changed')!.get('x')).toBe(0)
    drawing.close()
  })

  it('stores a kept picture as a file before restoring, then waits for the server', async () => {
    nodes.upload.mockReset().mockResolvedValue({ name: 'stored-pic' })
    const doc = new Y.Doc()
    shared.doc = doc
    const geometry = { x: 0, y: 0, width: 10, height: 10, rotation: 0, cornerRadius: 0 }
    const drawing = createLiveDrawing(session())
    let canvas: Scene = { rectangles: [], lines: [] }
    drawing.attach({ scene: () => canvas, show: (scene) => (canvas = scene), isBusy: () => false })
    await drawing.open()
    const PIXEL =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYGBgAAAABQABh6FO1AAAAABJRU5ErkJggg=='

    await drawing.restoreShapes({
      rectangles: [
        { id: 'pic', kind: 'image', src: `data:image/png;base64,${PIXEL}`, ...geometry },
      ],
      lines: [],
    })

    expect(doc.getMap<Y.Map<unknown>>('rectangles').get('pic')!.get('src')).toBe('stored-pic')
  })

  it('restores nothing when a kept picture cannot be stored', async () => {
    nodes.upload.mockReset().mockRejectedValue(new Error('over quota'))
    const doc = new Y.Doc()
    shared.doc = doc
    const geometry = { x: 0, y: 0, width: 10, height: 10, rotation: 0, cornerRadius: 0 }
    const drawing = createLiveDrawing(session())
    drawing.attach({
      scene: () => ({ rectangles: [], lines: [] }),
      show: () => {},
      isBusy: () => false,
    })
    await drawing.open()

    await expect(
      drawing.restoreShapes({
        rectangles: [
          { id: 'pic', kind: 'image', src: 'data:image/png;base64,iVBORw0K', ...geometry },
        ],
        lines: [],
      }),
    ).rejects.toThrow('nothing was restored')
    expect(doc.getMap('rectangles').size).toBe(0)
  })
})
