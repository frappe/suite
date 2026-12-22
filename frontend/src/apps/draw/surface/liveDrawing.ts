import { computed, ref, shallowRef, watch, type ComputedRef, type Ref } from 'vue'
import * as Y from 'yjs'

import { api, client, useUpload } from '@/api'
import type { DocumentSession } from '@/apps/drive'
import {
  isRecoverable,
  openCollabRoom,
  watchConversion,
  type CollabRoom,
  type RoomPresence,
  type RoomStatus,
  type VersionRestored,
} from '@/platform/collab'
import { peerName, peopleOf, presenceColours } from '@/platform/collab/peers'
import type { RestoreNotice } from '@/platform/collab/restoreNotices'
import { randomId } from '@/platform/random-id'
import { translate as __ } from '@/platform/translation'

import type {
  CanvasHost,
  CanvasView,
  DrawingDocument,
  PeerOnCanvas,
} from '../canvas/drawingDocument'
import type { Point } from '../canvas/geometry'
import {
  isImage,
  isPictureNode,
  readableScene,
  TooManyShapes,
  type ReadableScene,
  type Scene,
} from '../canvas/selection'
import { drawAdapter } from '../collab/adapter'
import { openLiveScene, type LiveScene } from '../collab/liveScene'
import {
  moveLaser,
  PeerPaths,
  presenceCursor,
  startLaser,
  type LaserSource,
  type PeerDraft,
} from '../collab/presence'
import { readScene, ROOT, type PlainScene, type StoredScene } from '../collab/scene'
import { restoreVersion, withinFlushWait } from './restoreVersion'

const EDIT_ROLE = 40
const READ_ROLE = 10
const CONVERSION_POLL_MS = 5000
const POINTER_FRAME_MS = 50

export type DrawingMode = 'opening' | 'live' | 'converting' | 'refused' | 'failed'
export type SizeLimit = 'near' | 'full' | null

export interface LiveDrawing extends DrawingDocument {
  readonly mode: Readonly<Ref<DrawingMode>>
  readonly readable: ComputedRef<boolean>
  readonly writable: ComputedRef<boolean>
  readonly saveState: ComputedRef<'clean' | 'saving' | 'unsaved' | 'failed'>
  readonly isPaused: ComputedRef<boolean>
  readonly isUnreadable: Readonly<Ref<boolean>>
  readonly hasTooManyShapes: Readonly<Ref<boolean>>
  readonly skippedShapes: Readonly<Ref<number>>
  readonly refusedReason: Readonly<Ref<string | null>>
  readonly sizeLimit: ComputedRef<SizeLimit>
  readonly hasUnsent: ComputedRef<boolean>
  readonly collaborators: Readonly<Ref<ReturnType<typeof peopleOf>>>
  readonly room: Readonly<Ref<CollabRoom | null>>
  open: () => Promise<void>
  reopen: () => Promise<void>
  close: () => void
  currentView: () => CanvasView | null
  currentScene: () => Scene
  currentSelection: () => readonly string[]
  loadPicture: (source: string) => Promise<string>
  pictureName: (source: string) => Promise<string>
  saveFirst: () => Promise<void>
  restoreVersion: (seq: number, bytes: Uint8Array) => Promise<RestoreNotice>
  adoptPictures: (sources: readonly string[]) => Promise<Map<string, string>>
  addShapes: (scene: Scene) => boolean
  restoreShapes: (scene: Scene) => Promise<void>
}

const PICTURE_WAIT_MS = 5000
const UPLOAD_PREFIX = /^[\da-f]{8} /
const EMBEDDED_PICTURE = /^data:(image\/(png|jpe?g|gif|webp));base64,/i
const MOVE_ORIGIN = 'draw-move-pictures'

function oldScene(content: string): Scene {
  try {
    return readableScene(JSON.parse(content)).scene
  } catch {
    return { rectangles: [], lines: [] }
  }
}

function embeddedPicture(source: string): File | null {
  const found = EMBEDDED_PICTURE.exec(source)
  if (!found) return null
  const binary = atob(source.slice(found[0].length).replace(/\s/g, ''))
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  const extension = found[2].toLowerCase().replace('jpeg', 'jpg')
  return new File([bytes], `Picture.${extension}`, { type: found[1].toLowerCase() })
}

function withShapes(scene: Scene, added: Scene): Scene {
  const ids = new Set(added.rectangles.map((shape) => shape.id))
  const lineIds = new Set(added.lines.map((shape) => shape.id))
  return {
    rectangles: [...scene.rectangles.filter((shape) => !ids.has(shape.id)), ...added.rectangles],
    lines: [...scene.lines.filter((shape) => !lineIds.has(shape.id)), ...added.lines],
  }
}

function canReopenSafely(status: RoomStatus) {
  return (
    status.isReopenNeeded &&
    (!status.unsentCount || (status.isKeptOnDevice && !status.hasCopyFailed))
  )
}

function isStopped(status: RoomStatus) {
  return (
    status.saveState === 'failed' ||
    (status.blockReason !== null && !isRecoverable(status.blockReason)) ||
    status.isReopenNeeded
  )
}

export interface LiveDrawingOptions {
  follow?: () => string | null
  onUnfollow?: () => void
  ownsKeyboard?: () => boolean
  onVersionRestored?: (restored: VersionRestored) => void
  mayEdit?: () => boolean
}

export function createLiveDrawing(
  session: DocumentSession,
  options: LiveDrawingOptions = {},
): LiveDrawing {
  const mode = ref<DrawingMode>('opening')
  const room = shallowRef<CollabRoom | null>(null)
  const status = shallowRef<RoomStatus | null>(null)
  const isUnreadable = ref(false)
  const hasTooManyShapes = ref(false)
  const skippedShapes = ref(0)
  const refusedReason = ref<string | null>(null)
  const steps = ref({ undo: false, redo: false })
  const people = shallowRef<readonly PeerOnCanvas[]>([])
  const collaborators = shallowRef<ReturnType<typeof peopleOf>>([])
  const role = computed(() => session.access.value.role ?? 0)
  const readable = computed(() => session.state.value !== 'Refused' && role.value >= READ_ROLE)
  const writable = computed(
    () =>
      mode.value === 'live' &&
      session.state.value === 'Active' &&
      role.value >= EDIT_ROLE &&
      !!status.value?.canWrite &&
      !isStopped(status.value) &&
      status.value.blockReason === null &&
      !isUnreadable.value,
  )
  const editable = computed(() => writable.value && (options.mayEdit?.() ?? true))
  const mayEdit = computed(() => role.value >= EDIT_ROLE && (options.mayEdit?.() ?? true))
  watch(editable, (now) => {
    if (now && room.value) void moveEmbeddedPictures(room.value)
  })
  const saveState = computed(() => status.value?.saveState ?? 'clean')
  const isPaused = computed(
    () =>
      mode.value === 'live' && (isUnreadable.value || (!!status.value && isStopped(status.value))),
  )
  const hasUnsent = computed(() => !!status.value?.unsentCount)
  const sizeLimit = computed<SizeLimit>(() => {
    if (status.value?.stopReason === 'document_full') return 'full'
    return status.value?.isAtLimit ? 'near' : null
  })
  const peers = computed(() =>
    people.value.filter((peer) => peer.pointer || peer.selection.length || peer.draft),
  )
  const followedView = computed(() => {
    const user = options.follow?.()
    if (!user) return null
    return people.value.find((peer) => peer.user === user && peer.view)?.view ?? null
  })
  const loading = computed(() => mode.value === 'opening')
  let host: CanvasHost | null = null
  let shown: Scene = { rectangles: [], lines: [] }
  let unread: StoredScene = { rectangles: [], lines: [] }
  let movingPictures: Y.Doc | null = null
  let live: LiveScene | null = null
  let leave = () => {}
  let isClosed = false
  let pointer: Point | null = null
  let selection: string[] = []
  let draft: PeerDraft | null = null
  let laser: LaserSource | null = null
  let view: CanvasView | null = null
  const peerPaths = new PeerPaths()
  let pointerTimer: ReturnType<typeof setTimeout> | undefined
  let stopWaiting = () => {}
  let opening = 0
  let closing: Promise<void> = Promise.resolve()

  function closeRoom(opened: CollabRoom | null | undefined) {
    const closingRoom = closing.then(async () => {
      await opened?.close()
    })
    closing = closingRoom.catch(() => {})
    return closingRoom
  }

  function show(scene: Scene) {
    shown = scene
    host?.show(scene)
  }

  function showLive(stored: StoredScene) {
    let readable: ReadableScene
    try {
      readable = readableScene(stored)
    } catch (error) {
      hasTooManyShapes.value = error instanceof TooManyShapes
      isUnreadable.value = true
      return
    }
    isUnreadable.value = false
    hasTooManyShapes.value = false
    const skipped = new Set(readable.skipped)
    unread = {
      rectangles: stored.rectangles.filter((shape) => skipped.has(shape.id)),
      lines: stored.lines.filter((shape) => skipped.has(shape.id)),
    }
    skippedShapes.value = unread.rectangles.length + unread.lines.length
    show(readable.scene)
  }

  function withUnread(scene: Scene): PlainScene {
    if (!skippedShapes.value) return scene
    return {
      rectangles: [...scene.rectangles, ...unread.rectangles],
      lines: [...scene.lines, ...unread.lines],
    }
  }

  function refreshSteps() {
    steps.value = { undo: !!live?.canUndo(), redo: !!live?.canRedo() }
  }

  function publish() {
    clearTimeout(pointerTimer)
    pointerTimer = undefined
    const awareness = room.value?.presence?.awareness
    if (!awareness) return
    awareness.setLocalStateField(
      'cursor',
      presenceCursor({ pointer, selection, draft, view, laser }),
    )
  }

  function sendLastThen(clear: () => void) {
    publish()
    clear()
    pointerTimer ??= setTimeout(publish, POINTER_FRAME_MS)
  }

  function readPeople(presence: RoomPresence) {
    const colours = presenceColours(presence)
    const states = presence.awareness.getStates()
    collaborators.value = peopleOf(presence.peers, colours)
    peerPaths.keep(new Set(presence.peers.map((peer) => peer.pid)))
    people.value = presence.peers.map((peer) => {
      const position = peerPaths.read(peer.pid, states.get(peer.pid)?.cursor)
      return {
        pid: peer.pid,
        user: peer.user,
        name: peerName(peer.user, peer.pid),
        colour: colours.get(peer.pid),
        pointer: position?.pointer ?? null,
        selection: position?.selection ?? [],
        draft: position?.draft ?? null,
        laser: position?.laser ?? null,
        view: position?.view ?? null,
      }
    })
  }

  function seat(opened: CollabRoom) {
    live = openLiveScene(opened.doc, {
      scene: () => withUnread(host?.scene() ?? shown),
      show: showLive,
      isBusy: () => !!host?.isBusy(),
      canWrite: () => editable.value,
      onSteps: refreshSteps,
    })
    const liveScene = live
    showLive(readScene(opened.doc))
    const presence = opened.presence
    const stopPresence = presence?.onChange(() => readPeople(presence)) ?? (() => {})
    const onAwareness = () => presence && readPeople(presence)
    presence?.awareness.on('change', onAwareness)
    if (presence) readPeople(presence)
    const stopStatus = opened.onChange(() => {
      status.value = { ...opened.status }
      if (canReopenSafely(opened.status)) void reopen()
    })
    status.value = { ...opened.status }
    if (pointer || selection.length || view) publish()
    leave = () => {
      stopPresence()
      presence?.awareness.off('change', onAwareness)
      stopStatus()
      liveScene.stop()
      live = null
      people.value = []
      collaborators.value = []
      refreshSteps()
    }
  }

  async function showOldScene(request: number) {
    const body = await client.query(
      api.draw.documents.get,
      { node: session.nodeId },
      { context: session.credentials.context },
    )
    if (request !== opening || isClosed) return
    show(oldScene(body.content))
    const conversion = body.conversion
    refusedReason.value = conversion?.state === 'refused' ? (conversion.reason ?? null) : null
    mode.value = conversion?.state === 'refused' ? 'refused' : 'converting'
    if (mode.value === 'converting') {
      const keys = conversion?.rooms?.keys ?? []
      const watching = watchConversion(keys, () => void open())
      const poll = setInterval(() => void open(), CONVERSION_POLL_MS)
      stopWaiting = () => {
        watching.stop()
        clearInterval(poll)
        stopWaiting = () => {}
      }
    }
  }

  async function open() {
    const request = ++opening
    stopWaiting()
    try {
      const opened = await openCollabRoom({
        session,
        adapter: drawAdapter,
        onVersionRestored: options.onVersionRestored,
      })
      if (request !== opening || isClosed) {
        if (opened.state === 'live') void opened.room.close()
        return
      }
      if (opened.state !== 'live') {
        await showOldScene(request)
        return
      }
      room.value = opened.room
      mode.value = 'live'
      seat(opened.room)
    } catch {
      if (request === opening && !isClosed) mode.value = 'failed'
    }
  }

  function resetRoom() {
    stopWaiting()
    clearTimeout(pointerTimer)
    pointerTimer = undefined
    leave()
    leave = () => {}
    const opened = room.value
    room.value = null
    status.value = null
    isUnreadable.value = false
    hasTooManyShapes.value = false
    skippedShapes.value = 0
    unread = { rectangles: [], lines: [] }
    return opened
  }

  async function reopen() {
    if (isClosed) return
    const request = ++opening
    const closed = closeRoom(resetRoom())
    mode.value = 'opening'
    await closed
    if (!isClosed && request === opening) await open()
  }

  function close() {
    isClosed = true
    opening += 1
    void closeRoom(resetRoom()).catch(() => {})
  }

  watch(role, async (now, before) => {
    const opened = room.value
    if (!opened || now === before) return
    if (now < EDIT_ROLE && before >= EDIT_ROLE) {
      await opened.loseAccess(now >= READ_ROLE ? 'lost_edit' : 'lost_read').catch(() => {})
    } else if (now >= EDIT_ROLE && before < EDIT_ROLE) {
      await opened.regainAccess(() => role.value >= EDIT_ROLE).catch(() => {})
    }
  })

  async function adoptPicture(source: string): Promise<string> {
    const embedded = embeddedPicture(source)
    if (embedded) return storePicture(embedded)
    if (!isPictureNode(source)) return source
    const context = session.credentials.context
    const node = await client.query(api.drive.nodes.get, { node: source }, { context })
    if (node.parent_node === session.nodeId) return source
    const bytes = await client.query(api.drive.nodes.download, { node: source }, { context })
    const name = node.title.replace(UPLOAD_PREFIX, '')
    return storePicture(new File([bytes], name, { type: bytes.type }))
  }

  async function adoptPictures(sources: readonly string[]) {
    const adopted = new Map<string, string>()
    for (const source of new Set(sources)) {
      try {
        adopted.set(source, await adoptPicture(source))
      } catch {
        continue
      }
    }
    return adopted
  }

  async function moveEmbeddedPictures(opened: CollabRoom) {
    if (movingPictures === opened.doc) return
    const shapes = opened.doc.getMap<unknown>(ROOT.rectangles)
    const sources = new Set<string>()
    for (const item of shapes.values()) {
      const source = item instanceof Y.Map ? item.get('src') : undefined
      if (typeof source === 'string' && EMBEDDED_PICTURE.test(source)) sources.add(source)
    }
    if (!sources.size) return
    movingPictures = opened.doc
    const stored = await adoptPictures([...sources])
    if (room.value !== opened || !editable.value) {
      movingPictures = null
      return
    }
    opened.doc.transact(() => {
      for (const item of shapes.values()) {
        const source = item instanceof Y.Map ? item.get('src') : undefined
        const node = typeof source === 'string' ? stored.get(source) : undefined
        if (item instanceof Y.Map && node && node !== source) item.set('src', node)
      }
    }, MOVE_ORIGIN)
  }

  function addShapes(added: Scene) {
    const liveScene = live
    if (!liveScene || !host || !editable.value) return false
    return liveScene.apply(withUnread(withShapes(host.scene(), added)))
  }

  async function saveFirst() {
    live?.push()
    const opened = room.value
    if (opened) await withinFlushWait(opened.flush())
    if (opened?.status.unsentCount)
      throw new Error(__('Some changes have not reached the server yet. Try again in a moment.'))
  }

  async function restoreShapes(scene: Scene) {
    const sources = scene.rectangles.flatMap((shape) => (isImage(shape) ? [shape.src] : []))
    const stored = await adoptPictures(sources)
    if (sources.some((source) => !stored.has(source)))
      throw new Error(
        __('Some pictures could not be stored in this drawing, so nothing was restored.'),
      )
    const rectangles = scene.rectangles.map((shape) =>
      isImage(shape) ? { ...shape, src: stored.get(shape.src) ?? shape.src } : shape,
    )
    if (!addShapes({ ...scene, rectangles }))
      throw new Error(__("This drawing can't be edited right now. Try again in a moment."))
    await saveFirst()
    if (sizeLimit.value === 'full')
      throw new Error(__('These changes do not fit in this drawing, so they were not saved.'))
  }

  async function storePicture(file: File) {
    const upload = useUpload(api.drive.uploads.transfer, { silent: true })
    const node = await upload.run({
      parent_node: session.nodeId,
      file,
      filename: `${randomId().slice(0, 8)} ${file.name}`,
    })
    return node.name
  }

  function loadPicture(source: string): Promise<string> {
    if (!isPictureNode(source)) return Promise.resolve(source)
    const handle = session.media(source)
    return new Promise((resolve) => {
      const settled = () => {
        if (handle.status.value === 'refused') return ''
        return handle.status.value === 'ready' ? handle.src.value || undefined : undefined
      }
      const now = settled()
      if (now !== undefined) return resolve(now)
      const timer = setTimeout(() => finish(''), PICTURE_WAIT_MS)
      const stop = watch([handle.status, handle.src], () => {
        const url = settled()
        if (url !== undefined) finish(url)
      })
      function finish(url: string) {
        clearTimeout(timer)
        stop()
        resolve(url)
      }
    })
  }

  async function pictureName(source: string): Promise<string> {
    if (!isPictureNode(source)) return __('Untitled picture')
    try {
      const node = await client.query(
        api.drive.nodes.get,
        { node: source },
        { context: session.credentials.context },
      )
      return node.title.replace(UPLOAD_PREFIX, '')
    } catch {
      return __('Untitled picture')
    }
  }

  function pictureUrl(source: string) {
    if (!isPictureNode(source)) return source
    const handle = session.media(source)
    return handle.status.value === 'refused' ? '' : (handle.src.value ?? '')
  }

  return {
    mode,
    room,
    readable,
    editable,
    mayEdit,
    writable,
    loading,
    saveState,
    isPaused,
    isUnreadable,
    hasTooManyShapes,
    skippedShapes,
    refusedReason,
    sizeLimit,
    hasUnsent,
    collaborators,
    peers,
    followedView,
    canUndo: computed(() => editable.value && steps.value.undo),
    canRedo: computed(() => editable.value && steps.value.redo),
    attach(next) {
      host = next
      if (live) showLive(readScene(live.doc))
      else next.show(shown)
      return () => {
        if (host === next) host = null
      }
    },
    commit(continueStep) {
      if (host) live?.push(continueStep)
    },
    settle() {
      live?.settle()
    },
    undo: () => !!host && !!live?.undo(),
    redo: () => !!host && !!live?.redo(),
    async flush() {
      if (host) live?.push()
      await room.value?.flush()
    },
    storePicture,
    pictureUrl,
    loadPicture,
    pictureName,
    pointAt(point) {
      pointer = point
      pointerTimer ??= setTimeout(publish, POINTER_FRAME_MS)
    },
    select(ids) {
      selection = [...ids]
      publish()
    },
    preview(next, finished = false) {
      if (!next && !draft) return
      if (
        !next &&
        finished &&
        (draft?.kind === 'freedraw' || draft?.kind === 'move' || draft?.kind === 'reshape')
      ) {
        draft = { ...draft, done: true }
        sendLastThen(() => (draft = null))
        return
      }
      draft = next
      if (!draft) publish()
      else pointerTimer ??= setTimeout(publish, POINTER_FRAME_MS)
    },
    laser(point, newStroke = false) {
      if (!point) {
        if (laser) sendLastThen(() => (laser = null))
        return
      }
      const trail = newStroke || !laser ? startLaser(randomId().slice(0, 12)) : laser
      laser = moveLaser(trail, point)
      pointerTimer ??= setTimeout(publish, POINTER_FRAME_MS)
    },
    showView(next) {
      view = next
      pointerTimer ??= setTimeout(publish, POINTER_FRAME_MS)
    },
    unfollow() {
      if (options.follow?.()) options.onUnfollow?.()
    },
    ownsKeyboard: () => options.ownsKeyboard?.() ?? true,
    open,
    reopen,
    close,
    currentView: () => view,
    currentScene: () => host?.scene() ?? shown,
    currentSelection: () => [...selection],
    saveFirst,
    async restoreVersion(seq, bytes) {
      const opened = room.value
      const liveScene = live
      if (!opened || !liveScene || !editable.value)
        return {
          isRestored: false,
          message: __("This drawing can't be edited right now, so nothing was restored"),
        }
      liveScene.push()
      return restoreVersion(opened, seq, bytes, () => liveScene.forgetSteps())
    },
    adoptPictures,
    addShapes,
    restoreShapes,
  }
}
