import * as yjs from 'yjs'

export interface StoredSession {
  doc: string
  sid: string
  lineage: string
  cid: number
  bound: boolean
}

export interface StoredEntry {
  doc: string
  sid: string
  seq: number
  bytes: Uint8Array
  sha: string
  seenRev: number
}

export interface DeviceCopy {
  lineage: string
  rev: number
  canWrite: boolean
  epoch?: number
  bytes: Uint8Array
}

export interface RecoverySnapshot {
  state: Uint8Array
  title?: string
}

export interface RecoveryRecord extends Partial<RecoverySnapshot> {
  id?: number
  doc: string
  sid: string
  reason: string
  created: number
  entries: StoredEntry[]
}

export interface DeviceStore {
  sessions(doc: string): Promise<StoredSession[]>
  entries(doc: string, sid: string): Promise<StoredEntry[]>
  saveSession(session: StoredSession): Promise<void>
  capture(session: StoredSession, entries: StoredEntry[]): Promise<void>
  acknowledge(
    doc: string,
    sid: string,
    through: number,
    bytes: Uint8Array,
    lineage: string,
    epoch: number,
  ): Promise<void>
  commit(doc: string, copy: Omit<DeviceCopy, 'bytes'>, bytes: Uint8Array | null): Promise<void>
  copy(doc: string): Promise<DeviceCopy | null>
  recover(
    doc: string,
    sids: string[],
    reason: string,
    extra?: StoredEntry[],
    snapshot?: RecoverySnapshot,
  ): Promise<void>
  release(doc: string, sid: string): Promise<boolean>
  recovery(doc: string): Promise<RecoveryRecord[]>
  allRecovery(): Promise<RecoveryRecord[]>
  discard(id: number): Promise<void>
  close(): void
}

const DB_VERSION = 1
const MAX_PIECES = 64
const EMPTY_UPDATE = yjs.encodeStateAsUpdate(new yjs.Doc())

type CopyMeta = Omit<DeviceCopy, 'bytes'>

interface StoredPiece {
  id: number
  bytes: Uint8Array
}

export function openDeviceStore(name: string, timeoutMs = 3000): Promise<DeviceStore | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null)
  }

  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs)
    function settle(store: DeviceStore | null) {
      clearTimeout(timer)
      resolve(store)
    }

    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(name, DB_VERSION)
    } catch {
      settle(null)
      return
    }

    request.onupgradeneeded = () => createStores(request.result)
    request.onsuccess = () => settle(new IndexedDeviceStore(request.result))
    request.onerror = () => settle(null)
    request.onblocked = () => settle(null)
  })
}

function createStores(db: IDBDatabase) {
  const bySession: IDBObjectStoreParameters = { keyPath: ['doc', 'sid'] }
  const byEntry: IDBObjectStoreParameters = { keyPath: ['doc', 'sid', 'seq'] }
  const byDoc: IDBObjectStoreParameters = { keyPath: 'doc' }
  const numbered: IDBObjectStoreParameters = {
    keyPath: 'id',
    autoIncrement: true,
  }
  const unique: IDBIndexParameters = { unique: true }

  const sessions = db.createObjectStore('sessions', bySession)
  sessions.createIndex('cid', ['doc', 'cid'], unique)
  db.createObjectStore('entries', byEntry)
  const copies = db.createObjectStore('copies', numbered)
  copies.createIndex('doc', 'doc')
  db.createObjectStore('meta', byDoc)
  const recovery = db.createObjectStore('recovery', numbered)
  recovery.createIndex('doc', 'doc')
}

function sessionRange(doc: string, sid: string) {
  return IDBKeyRange.bound([doc, sid, 0], [doc, sid, Infinity])
}

function docRange(doc: string) {
  return IDBKeyRange.bound([doc, ''], [doc, '￿'])
}

function deleteCopyPieces(tx: IDBTransaction, doc: string) {
  const pieces = tx.objectStore('copies')
  const keys = pieces.index('doc').getAllKeys(doc)
  keys.onsuccess = () => {
    for (const key of keys.result) {
      pieces.delete(key)
    }
  }
}

class IndexedDeviceStore implements DeviceStore {
  constructor(private readonly db: IDBDatabase) {}

  sessions(doc: string) {
    return this.read<StoredSession[]>('sessions', (tx) =>
      tx.objectStore('sessions').getAll(docRange(doc)),
    )
  }

  entries(doc: string, sid: string) {
    return this.read<StoredEntry[]>('entries', (tx) =>
      tx.objectStore('entries').getAll(sessionRange(doc, sid)),
    )
  }

  recovery(doc: string) {
    return this.read<RecoveryRecord[]>('recovery', (tx) =>
      tx.objectStore('recovery').index('doc').getAll(doc),
    )
  }

  allRecovery() {
    return this.read<RecoveryRecord[]>('recovery', (tx) => tx.objectStore('recovery').getAll())
  }

  discard(id: number) {
    return this.write(['recovery'], (tx) => tx.objectStore('recovery').delete(id))
  }

  async copy(doc: string): Promise<DeviceCopy | null> {
    const tx = this.db.transaction(['meta', 'copies'])
    const metaRequest = tx.objectStore('meta').get(doc)
    const piecesRequest = tx.objectStore('copies').index('doc').getAll(doc)
    const [meta, pieces] = await Promise.all([
      requestResult<CopyMeta | undefined>(metaRequest),
      requestResult<StoredPiece[]>(piecesRequest),
    ])
    if (!meta) {
      return null
    }

    let bytes: Uint8Array = EMPTY_UPDATE
    if (pieces.length) {
      bytes = yjs.mergeUpdates(pieces.map((piece) => piece.bytes))
    }

    return {
      lineage: meta.lineage,
      rev: meta.rev,
      canWrite: meta.canWrite,
      epoch: meta.epoch,
      bytes,
    }
  }

  saveSession(session: StoredSession) {
    return this.write(['sessions'], (tx) => tx.objectStore('sessions').put(session))
  }

  capture(session: StoredSession, entries: StoredEntry[]) {
    function putAll(tx: IDBTransaction) {
      tx.objectStore('sessions').put(session)
      for (const entry of entries) {
        tx.objectStore('entries').put(entry)
      }
    }

    return this.write(['sessions', 'entries'], putAll)
  }

  acknowledge(
    doc: string,
    sid: string,
    through: number,
    bytes: Uint8Array,
    lineage: string,
    epoch: number,
  ) {
    function moveToCopy(tx: IDBTransaction) {
      const acked = IDBKeyRange.bound([doc, sid, 0], [doc, sid, through])
      tx.objectStore('entries').delete(acked)

      const metaRequest = tx.objectStore('meta').get(doc)
      metaRequest.onsuccess = () => {
        const storedMeta = metaRequest.result
        const sameCopy = storedMeta?.lineage === lineage && (storedMeta.epoch ?? 0) <= epoch
        if (bytes.byteLength && sameCopy) {
          addPiece(tx, doc, bytes)
        }
      }
    }

    return this.write(['entries', 'meta', 'copies'], moveToCopy)
  }

  commit(doc: string, copy: CopyMeta, bytes: Uint8Array | null) {
    function addToCopy(tx: IDBTransaction) {
      const metaStore = tx.objectStore('meta')
      const metaRequest = metaStore.get(doc)
      metaRequest.onsuccess = () => {
        const storedMeta = metaRequest.result
        const sameLineage = storedMeta?.lineage === copy.lineage
        const storedEpoch = storedMeta?.epoch ?? 0
        const newEpoch = copy.epoch ?? 0
        if (sameLineage && storedEpoch > newEpoch) return

        const outdated = storedMeta && (!sameLineage || storedEpoch < newEpoch)
        if (outdated) {
          deleteCopyPieces(tx, doc)
        }

        metaStore.put({ doc, ...copy })
        if (bytes?.byteLength) {
          addPiece(tx, doc, bytes)
        }
      }
    }

    return this.write(['meta', 'copies'], addToCopy)
  }

  recover(
    doc: string,
    sids: string[],
    reason: string,
    extra: StoredEntry[] = [],
    snapshot?: RecoverySnapshot,
  ) {
    function moveToRecovery(tx: IDBTransaction) {
      const entries = tx.objectStore('entries')
      const remaining: StoredEntry[] = []
      for (const sid of sids) {
        const remainingRequest = entries.getAll(sessionRange(doc, sid))
        remainingRequest.onsuccess = () => remaining.push(...remainingRequest.result)
      }

      const keptRequest = tx.objectStore('recovery').index('doc').getAll(doc)
      keptRequest.onsuccess = () => {
        const records: RecoveryRecord[] = keptRequest.result
        const fresh = { doc, sid: sids[0], reason, created: Date.now(), entries: [] }
        const record = records.find((kept) => kept.sid === sids[0]) ?? fresh
        putRecovery(tx, record, [...remaining, ...extra], snapshot)
        forgetSessions(tx, doc, sids)
      }
    }

    return this.write(['sessions', 'entries', 'recovery'], moveToRecovery)
  }

  async release(doc: string, sid: string) {
    let dropped = false
    function dropIfEmpty(tx: IDBTransaction) {
      const remainingCount = tx.objectStore('entries').count(sessionRange(doc, sid))
      remainingCount.onsuccess = () => {
        dropped = !remainingCount.result
        if (dropped) {
          tx.objectStore('sessions').delete([doc, sid])
        }
      }
    }

    await this.write(['sessions', 'entries'], dropIfEmpty)
    return dropped
  }

  close() {
    this.db.close()
  }

  private async read<T>(store: string, request: (tx: IDBTransaction) => IDBRequest): Promise<T> {
    const tx = this.db.transaction(store)
    return requestResult<T>(request(tx))
  }

  private write(stores: string[], work: (tx: IDBTransaction) => unknown): Promise<void> {
    const options: IDBTransactionOptions = { durability: 'strict' }
    let tx: IDBTransaction
    try {
      tx = this.db.transaction(stores, 'readwrite', options)
      work(tx)
    } catch (error) {
      return Promise.reject(error)
    }

    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve()
      function writeFailed() {
        reject(tx.error ?? new Error('IndexedDB write aborted'))
      }

      tx.onerror = writeFailed
      tx.onabort = writeFailed
    })
  }
}

function addPiece(tx: IDBTransaction, doc: string, bytes: Uint8Array) {
  const pieces = tx.objectStore('copies')
  pieces.add({ doc, bytes })
  const countRequest = pieces.index('doc').count(doc)
  countRequest.onsuccess = () => {
    if (countRequest.result <= MAX_PIECES) return

    const allRequest = pieces.index('doc').getAll(doc)
    allRequest.onsuccess = () => {
      const stored: StoredPiece[] = allRequest.result
      for (const piece of stored) {
        pieces.delete(piece.id)
      }

      const merged = {
        doc,
        bytes: yjs.mergeUpdates(stored.map((piece) => piece.bytes)),
      }
      pieces.add(merged)
    }
  }
}

function putRecovery(
  tx: IDBTransaction,
  record: RecoveryRecord,
  added: StoredEntry[],
  snapshot?: RecoverySnapshot,
) {
  const allEntries = [...record.entries, ...added]
  const byKey = new Map(allEntries.map((entry) => [`${entry.sid}:${entry.seq}`, entry]))
  if (byKey.size) {
    tx.objectStore('recovery').put({ ...record, ...snapshot, entries: [...byKey.values()] })
  }
}

function forgetSessions(tx: IDBTransaction, doc: string, sids: string[]) {
  for (const sid of sids) {
    tx.objectStore('entries').delete(sessionRange(doc, sid))
    tx.objectStore('sessions').delete([doc, sid])
  }
}

function requestResult<T>(request: IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
