import * as Y from 'yjs'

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
}

export const MIN_CACHED_CELLS = 20_000
export const MAX_PIECES = 8
const KEEP_SHEETS = 4
const STORE = 'engines'

export type Cover = 'same' | 'behind' | 'apart'

export function compareDocs(room: Y.Doc, saved: Y.Doc): Cover {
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
      const tx = d.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      store.put({ doc, ...entry, used: Date.now() })
      const keys = store.index('used').getAllKeys()
      keys.onsuccess = () => {
        const old = keys.result.filter((k) => k !== doc)
        for (const k of old.slice(0, Math.max(0, old.length - (KEEP_SHEETS - 1)))) store.delete(k)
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
