import * as Y from 'yjs'

import { openCollabRoom, type CollabRoom, type CollabSession, type Opened } from '@/platform/collab'
import { getCookieSessionUser } from '@/platform/session'

import type { WorkbookClient } from '../core/client'
import { sheetsAdapter } from './adapter'
import {
  compareDocs,
  MAX_PIECES,
  openEngineCache,
  type CachedEngine,
  type EngineCache,
} from './engine-cache'
import { createGlue, type CachedStart, type Glue } from './glue'
import { roots } from './schema'
import type { GlueStores } from './stores'

export interface SheetRoom {
  readonly room: CollabRoom
  readonly doc: Y.Doc
  readonly glue: Glue
  readonly fromCache: boolean
  readonly cacheSaved: Promise<void>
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
}

const FORWARDED = Symbol('sheets-forwarded')

function pinClientID(doc: Y.Doc, id: number): void {
  Object.defineProperty(doc, 'clientID', { get: () => id, set: () => {}, configurable: true })
}

const engineCaches = new Map<string, EngineCache | null>()

function deviceEngineCache(): EngineCache | null {
  if (typeof indexedDB === 'undefined' || typeof __SUITE_BUILD__ === 'undefined') return null
  const user = getCookieSessionUser() ?? 'Guest'
  if (user === 'Guest') return null
  const name = `sheets-engine-cache:${location.host}:${user}`
  if (!engineCaches.has(name)) engineCaches.set(name, openEngineCache(name, __SUITE_BUILD__))
  return engineCaches.get(name)!
}

export async function openSheetRoom({
  session,
  client,
  stores,
  open = openCollabRoom,
  cache: given,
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
    const saved = cache ? await cache.read(session.nodeId).catch(() => null) : null
    return {
      state: 'live',
      sheet: await glueRoom(room, client, stores, cache && { cache, doc: session.nodeId, saved }),
    }
  } catch (error) {
    await room.close()
    throw error
  }
}

interface CacheUse {
  cache: EngineCache
  doc: string
  saved: CachedEngine | null
}

interface Start {
  doc: Y.Doc
  pieces: Uint8Array[]
  from: CachedStart | null
}

function newDoc(clientID: number): Y.Doc {
  const doc = new Y.Doc()
  pinClientID(doc, clientID)
  return doc
}

function startFromSaved(room: CollabRoom, use: CacheUse | null): Start | null {
  const saved = use?.saved
  if (!saved || saved.build !== use.cache.build || saved.lineage !== room.lineage) return null
  const doc = newDoc(room.doc.clientID)
  try {
    for (const piece of saved.pieces) Y.applyUpdate(doc, piece)
    const cover = compareDocs(room.doc, doc)
    if (cover !== 'apart') {
      const catchUp =
        cover === 'same' ? null : Y.encodeStateAsUpdate(room.doc, Y.encodeStateVector(doc))
      return { doc, pieces: saved.pieces, from: { engine: saved.engine, catchUp } }
    }
  } catch {}
  doc.destroy()
  return null
}

async function saveEngine(
  use: CacheUse,
  lineage: string,
  pieces: Uint8Array[],
  engine: Promise<Uint8Array>,
): Promise<void> {
  const bytes = await engine
  const kept = pieces.length > MAX_PIECES ? [Y.mergeUpdates(pieces)] : pieces
  await use.cache.write(use.doc, { build: use.cache.build, lineage, pieces: kept, engine: bytes })
}

async function glueRoom(
  room: CollabRoom,
  client: WorkbookClient,
  stores: GlueStores,
  use: CacheUse | null,
): Promise<SheetRoom> {
  const clientID = room.doc.clientID
  pinClientID(room.doc, clientID)
  const start = startFromSaved(room, use)
  if (use?.saved && !start) void use.cache.drop(use.doc).catch(() => {})
  const doc = start?.doc ?? newDoc(clientID)
  const glue = createGlue({ doc, client, stores })
  let pieces: Uint8Array[]
  if (start) {
    pieces = start.from?.catchUp ? [...start.pieces, start.from.catchUp] : start.pieces
  } else {
    const copy = Y.encodeStateAsUpdate(room.doc)
    Y.applyUpdate(doc, copy, glue.remoteOrigin)
    pieces = [copy]
  }
  const worth = !!use && roots(room.doc).inputs.size >= use.cache.minCells

  const fromRoom = (update: Uint8Array, origin: unknown) => {
    if (origin !== FORWARDED) glue.receive(update)
  }
  const toRoom = (update: Uint8Array, origin: unknown) => {
    if (origin !== glue.remoteOrigin) Y.applyUpdate(room.doc, update, FORWARDED)
  }
  room.doc.on('update', fromRoom)
  doc.on('update', toRoom)
  const unhook = () => {
    room.doc.off('update', fromRoom)
    doc.off('update', toRoom)
    glue.stop()
  }

  let cacheSaved = Promise.resolve()
  let fromCache = false
  try {
    const loaded = await glue.load({ from: start?.from ?? null, snapshot: worth })
    fromCache = loaded.fromCache
    if (use && loaded.engine)
      cacheSaved = saveEngine(use, room.lineage, pieces, loaded.engine).catch(() => {})
    else if (use && !worth) void use.cache.drop(use.doc).catch(() => {})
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
    fromCache,
    cacheSaved,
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
