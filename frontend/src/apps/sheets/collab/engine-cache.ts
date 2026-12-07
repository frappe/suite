import * as Y from 'yjs'

import { getCookieSessionUser } from '@/platform/session'

import type { CachedStart } from './glue'
import { roots } from './schema'

export interface CachedEngine {
  build: string
  lineage: string
  pieces: Uint8Array[]
  engine: Uint8Array
}

export interface EngineCache {
  readonly build: string
  readonly minCells: number
  read(doc: string): Promise<CachedEngine | null>
  write(doc: string, entry: CachedEngine): Promise<void>
  drop(doc: string): Promise<void>
  touch(doc: string): Promise<void>
}

const MIN_CACHED_CELLS = 20_000
const MAX_PIECES = 8
const KEEP_SHEETS = 4
const STORE = 'engines'

type Cover = 'same' | 'behind' | 'apart'

function compareDocs(room: Y.Doc, saved: Y.Doc): Cover {
  const have = Y.snapshot(room)
  const kept = Y.snapshot(saved)
  for (const [client, clock] of kept.sv) if ((have.sv.get(client) ?? 0) < clock) return 'apart'
  for (const [client, ranges] of kept.ds.clients) {
    const deleted = have.ds.clients.get(client) ?? []
    let j = 0
    for (const { clock, len } of ranges) {
      while (j < deleted.length && deleted[j]!.clock + deleted[j]!.len <= clock) j++
      const d = deleted[j]
      if (!d || d.clock > clock || d.clock + d.len < clock + len) return 'apart'
    }
  }
  return Y.equalSnapshots(have, kept) ? 'same' : 'behind'
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'))
  })
}

function openDb(name: string): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    let req: IDBOpenDBRequest
    try {
      req = indexedDB.open(name, 1)
    } catch {
      resolve(null)
      return
    }
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'doc' }).createIndex('used', 'used')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)
    req.onblocked = () => resolve(null)
  })
}

export function openEngineCache(
  name: string,
  build: string,
  minCells = MIN_CACHED_CELLS,
): EngineCache | null {
  if (typeof indexedDB === 'undefined') return null
  let db: Promise<IDBDatabase | null> | null = null
  const ready = () => (db ??= openDb(name))
  return {
    build,
    minCells,
    async read(doc) {
      const d = await ready()
      if (!d) return null
      const row = await request<(CachedEngine & { doc: string }) | undefined>(
        d.transaction(STORE).objectStore(STORE).get(doc),
      )
      return row
        ? { build: row.build, lineage: row.lineage, pieces: row.pieces, engine: row.engine }
        : null
    },
    async write(doc, entry) {
      const d = await ready()
      if (!d) return
      const evict = d.transaction(STORE, 'readwrite')
      const store = evict.objectStore(STORE)
      const keys = store.index('used').getAllKeys()
      keys.onsuccess = () => {
        const old = keys.result.filter((k) => k !== doc)
        for (const k of old.slice(0, Math.max(0, old.length - (KEEP_SHEETS - 1)))) store.delete(k)
      }
      await done(evict)
      const tx = d.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put({ doc, ...entry, used: Date.now() })
      await done(tx)
    },
    async touch(doc) {
      const d = await ready()
      if (!d) return
      const tx = d.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      const row = store.get(doc)
      row.onsuccess = () => {
        if (row.result) store.put({ ...row.result, used: Date.now() })
      }
      await done(tx)
    },
    async drop(doc) {
      const d = await ready()
      if (!d) return
      const tx = d.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).delete(doc)
      await done(tx)
    },
  }
}

const deviceCaches = new Map<string, EngineCache | null>()

export function deviceEngineCache(): EngineCache | null {
  if (typeof indexedDB === 'undefined' || typeof __SUITE_BUILD__ === 'undefined') return null
  const user = getCookieSessionUser() ?? 'Guest'
  if (user === 'Guest') return null
  const name = `sheets-engine-cache:${location.host}:${user}`
  if (!deviceCaches.has(name)) deviceCaches.set(name, openEngineCache(name, __SUITE_BUILD__))
  return deviceCaches.get(name)!
}

export interface RoomState {
  readonly doc: Y.Doc
  readonly lineage: string
}

export interface EngineStart {
  doc: Y.Doc
  from: CachedStart | null
  snapshot: boolean
  save(engine: Promise<Uint8Array> | null): Promise<void>
}

interface Resumed {
  doc: Y.Doc
  pieces: Uint8Array[]
  from: CachedStart
}

function resume(room: RoomState, saved: CachedEngine, newDoc: () => Y.Doc): Resumed | null {
  const doc = newDoc()
  try {
    for (const piece of saved.pieces) Y.applyUpdate(doc, piece)
    const cover = compareDocs(room.doc, doc)
    if (cover === 'same')
      return { doc, pieces: saved.pieces, from: { engine: saved.engine, catchUp: null } }
    if (cover === 'behind') {
      const catchUp = Y.encodeStateAsUpdate(room.doc, Y.encodeStateVector(doc))
      return { doc, pieces: [...saved.pieces, catchUp], from: { engine: saved.engine, catchUp } }
    }
  } catch {}
  doc.destroy()
  return null
}

export async function readSavedEngine(
  cache: EngineCache | null,
  name: string,
): Promise<CachedEngine | null> {
  return cache ? cache.read(name).catch(() => null) : null
}

export function startEngine(
  cache: EngineCache | null,
  name: string,
  saved: CachedEngine | null,
  room: RoomState,
  newDoc: () => Y.Doc,
): EngineStart {
  const usable = saved && cache && saved.build === cache.build && saved.lineage === room.lineage
  const resumed = usable ? resume(room, saved, newDoc) : null
  if (saved && !resumed) void cache?.drop(name).catch(() => {})
  let doc: Y.Doc
  let pieces: Uint8Array[]
  if (resumed) {
    ;({ doc, pieces } = resumed)
  } else {
    doc = newDoc()
    const copy = Y.encodeStateAsUpdate(room.doc)
    Y.applyUpdate(doc, copy)
    pieces = [copy]
  }
  const worth = !!cache && roots(room.doc).inputs.size >= cache.minCells
  return {
    doc,
    from: resumed?.from ?? null,
    snapshot: worth,
    async save(engine) {
      if (!cache) return
      if (!worth) {
        await cache.drop(name).catch(() => {})
        return
      }
      if (!engine) {
        if (resumed) await cache.touch(name).catch(() => {})
        return
      }
      try {
        const bytes = await engine
        const kept = pieces.length > MAX_PIECES ? [Y.mergeUpdates(pieces)] : pieces
        await cache.write(name, {
          build: cache.build,
          lineage: room.lineage,
          pieces: kept,
          engine: bytes,
        })
      } catch {}
    },
  }
}
