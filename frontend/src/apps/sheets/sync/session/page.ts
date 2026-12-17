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

function readTyped(raw: unknown): number | null {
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
    position: readSelection,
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
  return {
    get peers() {
      const states = presence.awareness.getStates()
      return presence.peers.map((peer): SheetPeer => ({
        ...peer,
        selection: readSelection(states.get(peer.pid)?.cursor),
        typed: readTyped(states.get(peer.pid)?.typed),
        view: readSelection(states.get(peer.pid)?.view),
        following: readTyped(states.get(peer.pid)?.following),
      }))
    },
    get ownPid() {
      return presence.ownPid
    },
    get ownArrival() {
      return presence.ownArrival
    },
    select: (selection) => presence.awareness.setLocalStateField('cursor', selection),
    type() {
      const typed = readTyped(presence.awareness.getLocalState()?.typed) ?? 0
      presence.awareness.setLocalStateField('typed', typed + 1)
    },
    view: (view) => presence.awareness.setLocalStateField('view', view),
    follow: (pid) => presence.awareness.setLocalStateField('following', pid),
    onChange: (listener) => presence.onChange(listener),
  }
}
