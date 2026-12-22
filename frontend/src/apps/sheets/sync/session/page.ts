import { Live } from '@suite/collab-client'

import type { CollabSession } from '@/platform/collab'
import { getRealtimeSocket } from '@/platform/realtime'
import { getCookieSessionUser } from '@/platform/session'
import { createTransport, type Operation } from '@/platform/transport'

import { api } from '../../client/api'
import type {
  LiveEvent,
  PeerSelection,
  SessionHost,
  SheetPeer,
  SheetPresence,
  SyncRequest,
} from './types'

export interface PageHost extends SessionHost {
  readonly presence: SheetPresence
  listen(heard: (event: LiveEvent) => void): () => void
  close(): void
}

const CHANGES_EVENT = 'suite_sheets_changes'
const CONTROL_EVENT = 'suite_collab_ctl'
const ID = /^\d{1,10}\.\d{1,15}$/

const OPERATIONS: Record<SyncRequest['address'], Operation> = {
  open: api.sync.open,
  pull: api.sync.pull,
  push: api.sync.push,
  session: api.sync.startSession,
  copy: api.sync.copyFile,
  version: api.sync.prepareVersion,
  copyVersion: api.sync.startFromVersion,
  importNotes: api.sync.importNotes,
  preview: api.sync.preview,
}

function readCount(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isSafeInteger(raw) ? raw : null
}

function readSelection(raw: unknown): PeerSelection | null {
  if (!raw || typeof raw !== 'object') return null
  const { sheet, row, col, lastRow, lastCol } = {
    sheet: '',
    row: '',
    col: '',
    lastRow: '',
    lastCol: '',
    ...raw,
  }
  const isRead = [sheet, row, col, lastRow, lastCol].every((id) => ID.test(id))
  return isRead ? { sheet, row, col, lastRow, lastCol } : null
}

interface SharedCursor {
  selection: PeerSelection | null
  view: PeerSelection | null
}

function readCursor(raw: unknown): SharedCursor {
  const view = isObject(raw) && 'view' in raw ? raw.view : null
  return { selection: readSelection(raw), view: readSelection(view) }
}

function readFollowing(state: { cursor?: unknown; following?: unknown } | undefined) {
  const cursor = state?.cursor
  const inCursor = isObject(cursor) && 'following' in cursor ? cursor.following : null
  return readCount(state?.following) ?? readCount(inCursor)
}

function writeCursor({ selection, view }: SharedCursor): object | null {
  if (!selection && !view) return null
  return { ...selection, ...(view && { view }) }
}

function isObject(raw: unknown): raw is object {
  return !!raw && typeof raw === 'object'
}

type SheetPage = Pick<CollabSession, 'nodeId' | 'credentials'>

export function syncRequester({ nodeId: node, credentials }: SheetPage): SessionHost['request'] {
  const user = getCookieSessionUser() ?? 'Guest'
  const transport = createTransport({
    fetch: (url, init) => credentials.fetch(String(url), init),
  })
  return async ({ address, body, keepalive, ...input }) => {
    const options = { headers: { 'X-Expected-User': user }, body, keepalive }
    const operation = OPERATIONS[address]
    const { status, bytes } = await transport.requestBytes(operation, { node, ...input }, options)
    return { status, bytes }
  }
}

export function pageHost(page: SheetPage, socket = getRealtimeSocket()): PageHost {
  const node = page.nodeId
  const user = getCookieSessionUser() ?? 'Guest'
  const listeners = new Set<(event: LiveEvent) => void>()
  const tell = (event: LiveEvent) => {
    for (const heard of listeners) heard(event)
  }
  const live: Live = new Live(socket, '', {
    heardRows: () => {},
    pull: () => tell({ kind: 'visible' }),
    changed: () => tell({ kind: live.live ? 'joined' : 'left' }),
    isGuest: () => user === 'Guest',
    appliedThrough: () => 0,
    showsCaret: () => true,
    position: (raw) => writeCursor(readCursor(raw)),
    controlHeard: () => ({ pull: false }),
    reconnected: () => {},
  })

  const onChanges = (message: unknown) => tell({ kind: 'changes', message })
  const onControl = (message: unknown) => tell({ kind: 'access', message })
  const onOnline = () => tell({ kind: 'online' })
  const onOffline = () => tell({ kind: 'offline' })
  socket.on(CHANGES_EVENT, onChanges)
  socket.on(CONTROL_EVENT, onControl)
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)

  return {
    node,
    user,
    presence: sheetPresence(live.presence),
    request: syncRequester(page),
    joinRooms: (rooms) => live.setRoomKeys(rooms),
    listen(heard) {
      listeners.add(heard)
      if (live.live) heard({ kind: 'joined' })
      return () => listeners.delete(heard)
    },
    close() {
      listeners.clear()
      live.close()
      socket.off(CHANGES_EVENT, onChanges)
      socket.off(CONTROL_EVENT, onControl)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    },
  }
}

function sheetPresence(presence: Live['presence']): SheetPresence {
  const own: SharedCursor = { selection: null, view: null }
  const share = (change: Partial<SharedCursor>) => {
    Object.assign(own, change)
    presence.awareness.setLocalStateField('cursor', writeCursor(own))
  }
  return {
    get peers() {
      const states = presence.awareness.getStates()
      return presence.peers.map((peer): SheetPeer => ({
        ...peer,
        ...readCursor(states.get(peer.pid)?.cursor),
        following: readFollowing(states.get(peer.pid)),
        typed: readCount(states.get(peer.pid)?.typed),
      }))
    },
    get ownPid() {
      return presence.ownPid
    },
    get ownArrival() {
      return presence.ownArrival
    },
    select: (selection) => share({ selection }),
    type() {
      const typed = readCount(presence.awareness.getLocalState()?.typed) ?? 0
      presence.awareness.setLocalStateField('typed', typed + 1)
    },
    view: (view) => share({ view }),
    follow: (following) => presence.awareness.setLocalStateField('following', following),
    onChange: (listener) => presence.onChange(listener),
  }
}
