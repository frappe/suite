import * as Y from 'yjs'

import { openCollabRoom, type CollabRoom, type CollabSession, type Opened } from '@/platform/collab'
import { getCookieSessionUser } from '@/platform/session'

import type { WorkbookClient } from '../core/client'
import type { DateOrder } from '../core/date-order'
import type { GlueStores } from '../sync/editor/glueStores'
import { sheetsAdapter } from './adapter'
import { deviceEngineCache, readSavedEngine, startEngine, type EngineCache } from './engine-cache'
import { createGlue, type Glue } from './glue'
import { setDateOrder } from './schema'
import { docSheets } from './stores'

export interface SheetRoom {
  readonly room: CollabRoom
  readonly doc: Y.Doc
  readonly glue: Glue
  close(): Promise<void>
}

export type OpenedSheet =
  { state: 'live'; sheet: SheetRoom } | { state: 'disabled' } | { state: 'unconverted' }

export interface OpenSheetOptions {
  session: CollabSession
  client: WorkbookClient
  stores: GlueStores
  open?: typeof openCollabRoom
  cache?: EngineCache | null
  newSheetOrder?: DateOrder
}

const FORWARDED = Symbol('sheets-forwarded')

function pinClientID(doc: Y.Doc, getId: () => number): void {
  Object.defineProperty(doc, 'clientID', { get: getId, set: () => {}, configurable: true })
}

export async function openSheetRoom({
  session,
  client,
  stores,
  open = openCollabRoom,
  cache: given,
  newSheetOrder = 'mdy',
}: OpenSheetOptions): Promise<OpenedSheet> {
  let opened: Opened
  try {
    opened = await open({ session, adapter: sheetsAdapter })
  } catch (error) {
    if (error && typeof error === 'object' && 'status' in error && error.status === 404)
      return { state: 'disabled' }
    const reason =
      error && typeof error === 'object' && 'reason' in error ? error.reason : undefined
    if (reason === 'signed_out' && (getCookieSessionUser() ?? 'Guest') === 'Guest')
      return { state: 'disabled' }
    throw error
  }
  if (opened.state !== 'live') {
    return { state: opened.state === 'unconverted' ? 'unconverted' : 'disabled' }
  }
  const { room } = opened
  try {
    const cache = given === undefined ? deviceEngineCache() : given
    const sheet = await glueRoom(room, client, stores, cache, session.nodeId, newSheetOrder)
    return { state: 'live', sheet }
  } catch (error) {
    await room.close()
    throw error
  }
}

function newDoc(getId: () => number): Y.Doc {
  const doc = new Y.Doc()
  pinClientID(doc, getId)
  return doc
}

async function glueRoom(
  room: CollabRoom,
  client: WorkbookClient,
  stores: GlueStores,
  cache: EngineCache | null,
  name: string,
  newSheetOrder: DateOrder,
): Promise<SheetRoom> {
  const saved = await readSavedEngine(cache, name)
  let clientID = room.doc.clientID
  const getClientID = () => clientID
  pinClientID(room.doc, getClientID)
  const stopClientID = room.onChange(() => {
    if (room.doc.clientID === clientID) return
    clientID = room.doc.clientID
    pinClientID(room.doc, getClientID)
  })
  const start = startEngine(cache, name, saved, room, () => newDoc(getClientID))
  const { doc } = start
  const isNew = !docSheets(doc).length
  const glue = createGlue({ doc, client, stores })

  const fromRoom = (update: Uint8Array, origin: unknown) => {
    if (origin !== FORWARDED) glue.receive(update)
  }
  const toRoom = (update: Uint8Array, origin: unknown) => {
    if (origin !== glue.remoteOrigin) Y.applyUpdate(room.doc, update, FORWARDED)
  }
  room.doc.on('update', fromRoom)
  doc.on('update', toRoom)
  const unhook = () => {
    stopClientID()
    room.doc.off('update', fromRoom)
    doc.off('update', toRoom)
    glue.stop()
  }

  try {
    const loaded = await glue.load({ from: start.from, snapshot: start.snapshot })
    if (isNew) setDateOrder(doc, newSheetOrder, glue.localOrigin)
    void start.save(loaded.engine)
  } catch (error) {
    unhook()
    doc.destroy()
    throw error
  }

  let closing: Promise<void> | null = null
  return {
    room,
    doc,
    glue,
    close() {
      closing ??= (async () => {
        await glue.settled().catch(() => {})
        unhook()
        await room.close()
        doc.destroy()
      })()
      return closing
    },
  }
}
