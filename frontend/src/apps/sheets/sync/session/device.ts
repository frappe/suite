import type { SavedCopy } from '../copy'
import type { TabLines } from '../lists'
import type { SavedChange } from './forms'
import type { LandedText } from './landed'
import type { SavedWork, Sender, Unsent } from './replica'
import type { KeptEdits } from './types'

export interface CopyPlace {
  lineage: string
  epoch: number
  apply: number
  canWrite: boolean
}

export interface DeviceCopy extends CopyPlace {
  copy: SavedCopy
  changes: SavedChange[]
}

export interface Leftover {
  from: Sender
  lineage: string
  work: SavedWork
}

export interface ListsAt {
  rev: number
  lists: TabLines[]
}

export interface Device {
  copy(): Promise<DeviceCopy | null>
  keepCopy(place: CopyPlace, copy: SavedCopy, changes: readonly SavedChange[]): Promise<void>
  keepChanges(place: CopyPlace, changes: readonly SavedChange[]): Promise<void>
  forgetCopy(): Promise<void>
  leftovers(): Promise<Leftover[]>
  keepUnsent(from: Sender, lineage: string, unsent: Unsent, at: ListsAt): Promise<void>
  dropUnsent(from: Sender, seq: number): Promise<void>
  keepSender(from: Sender, lineage: string): Promise<void>
  onOtherTab(listener: () => void, signal: AbortSignal): void
  keepTexts(from: Sender, lineage: string, at: ListsAt, texts: LandedText[]): Promise<void>
  release(from: Sender): Promise<void>
  keep(edits: Omit<KeptEdits, 'id'>): Promise<void>
  kept(): Promise<KeptEdits[]>
  discard(id: string): Promise<void>
}

const VERSION = 1
const OPEN_MS = 3000
const STORES = {
  copies: 'node',
  changes: ['node', 'rev'],
  senders: ['node', 'sid'],
  lists: ['node', 'sid', 'rev'],
  unsent: ['node', 'sid', 'seq'],
  kept: ['node', 'id'],
} as const

type StoreName = keyof typeof STORES

interface CopyRow extends CopyPlace {
  node: string
  rev: number
  gz: Uint8Array
}

interface SenderRow {
  node: string
  sid: string
  browser: number | null
  openedAt: number
  lineage: string
  texts: LandedText[]
  textsAt: ListsAt
}

interface UnsentRow {
  node: string
  sid: string
  seq: number
  rev: number
  unsent: Unsent
}

async function through(bytes: BodyInit, stream: GenericTransformStream): Promise<ArrayBuffer> {
  const { body } = new Response(bytes)
  if (!body) return new ArrayBuffer(0)
  return new Response(body.pipeThrough(stream)).arrayBuffer()
}

export function randomHex(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function gzip(text: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await through(text, new CompressionStream('gzip')))
}

async function gunzip(bytes: Uint8Array): Promise<string> {
  const unpacked = await through(new Uint8Array(bytes), new DecompressionStream('gzip'))
  return new TextDecoder().decode(unpacked)
}

function result<Value>(request: IDBRequest<Value>): Promise<Value> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB read failed'))
  })
}

function openDatabase(name: string): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), OPEN_MS)
    const settle = (db: IDBDatabase | null) => {
      clearTimeout(timer)
      resolve(db)
    }
    try {
      const request = indexedDB.open(name, VERSION)
      request.onupgradeneeded = () => {
        for (const [store, key] of Object.entries(STORES))
          request.result.createObjectStore(store, {
            keyPath: typeof key === 'string' ? key : [...key],
          })
      }
      request.onsuccess = () => settle(request.result)
      request.onerror = () => settle(null)
      request.onblocked = () => settle(null)
    } catch {
      settle(null)
    }
  })
}

const databases = new Map<string, Promise<IDBDatabase | null>>()

export async function openDevice(user: string, node: string): Promise<Device | null> {
  const name = `sheets-sync:${globalThis.location?.host ?? ''}:${user}`
  const opened = databases.get(name) ?? openDatabase(name)
  databases.set(name, opened)
  const db = await opened
  return db && new IndexedDevice(db, node, `${name}:${node}`)
}

class IndexedDevice implements Device {
  private copying = Promise.resolve()

  constructor(
    private readonly db: IDBDatabase,
    private readonly node: string,
    private readonly channel: string,
  ) {}

  onOtherTab(listener: () => void, signal: AbortSignal): void {
    if (typeof BroadcastChannel === 'undefined') return
    const tabs = new BroadcastChannel(this.channel)
    tabs.addEventListener('message', listener)
    signal.addEventListener('abort', () => tabs.close())
    tabs.postMessage(null)
  }

  private range(...parts: (string | number)[]): IDBKeyRange {
    return IDBKeyRange.bound([this.node, ...parts], [this.node, ...parts, []])
  }

  private write(stores: StoreName[], work: (tx: IDBTransaction) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(stores, 'readwrite', { durability: 'strict' })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'))
      work(tx)
    })
  }

  async copy(): Promise<DeviceCopy | null> {
    const tx = this.db.transaction(['copies', 'changes'])
    const [row, stored] = await Promise.all([
      result<CopyRow | undefined>(tx.objectStore('copies').get(this.node)),
      result<{ rev: number; change: SavedChange }[]>(
        tx.objectStore('changes').getAll(this.range()),
      ),
    ])
    if (!row) return null
    const copy: SavedCopy = JSON.parse(await gunzip(row.gz))
    const changes: SavedChange[] = []
    let next = row.rev + 1
    for (const { rev, change } of stored) {
      if (rev < next) continue
      if (rev > next) break
      changes.push(change)
      next++
    }
    const { lineage, epoch, apply, canWrite } = row
    return { lineage, epoch, apply, canWrite, copy, changes }
  }

  keepCopy(place: CopyPlace, copy: SavedCopy, changes: readonly SavedChange[]): Promise<void> {
    return this.inOrder(() => this.writeCopy(place, copy, changes))
  }

  private inOrder(write: () => Promise<void>): Promise<void> {
    const written = this.copying.then(write)
    this.copying = written.catch(() => {})
    return written
  }

  private async writeCopy(place: CopyPlace, copy: SavedCopy, changes: readonly SavedChange[]) {
    const gz = await gzip(JSON.stringify(copy))
    await this.write(['copies', 'changes'], (tx) => {
      const row: CopyRow = { ...place, node: this.node, rev: copy.head.rev, gz }
      tx.objectStore('copies').put(row)
      tx.objectStore('changes').delete(this.range())
      this.putChanges(tx, changes)
    })
  }

  private putChanges(tx: IDBTransaction, changes: readonly SavedChange[]): void {
    for (const change of changes)
      tx.objectStore('changes').put({ node: this.node, rev: change.rev, change })
  }

  keepChanges(place: CopyPlace, changes: readonly SavedChange[]): Promise<void> {
    return this.inOrder(() => this.writeChanges(place, changes))
  }

  private writeChanges({ lineage, epoch }: CopyPlace, changes: readonly SavedChange[]) {
    return this.write(['copies', 'changes'], (tx) => {
      const held = tx.objectStore('copies').get(this.node)
      held.onsuccess = () => {
        const row: CopyRow | undefined = held.result
        if (row?.lineage === lineage && row.epoch === epoch) this.putChanges(tx, changes)
      }
    })
  }

  forgetCopy(): Promise<void> {
    return this.inOrder(() =>
      this.write(['copies', 'changes'], (tx) => {
        tx.objectStore('copies').delete(this.node)
        tx.objectStore('changes').delete(this.range())
      }),
    )
  }

  async leftovers(): Promise<Leftover[]> {
    const tx = this.db.transaction(['senders', 'unsent', 'lists'])
    const [senders, unsent, lists] = await Promise.all([
      result<SenderRow[]>(tx.objectStore('senders').getAll(this.range())),
      result<UnsentRow[]>(tx.objectStore('unsent').getAll(this.range())),
      result<{ sid: string; rev: number; lists: TabLines[] }[]>(
        tx.objectStore('lists').getAll(this.range()),
      ),
    ])
    return senders.map(({ sid, browser, openedAt, lineage, texts, textsAt }) => {
      const own = unsent.filter((row) => row.sid === sid)
      const known = lists.filter((row) => row.sid === sid && own.some(({ rev }) => rev === row.rev))
      const [first = textsAt] = [...known, ...(texts.length ? [textsAt] : [])].sort(
        (a, b) => a.rev - b.rev,
      )
      const work = { rev: first.rev, lists: first.lists, texts, textsRev: textsAt.rev, unsent: own }
      return { from: { sid, browser, openedAt }, lineage, work }
    })
  }

  private putSender(tx: IDBTransaction, from: Sender, lineage: string, change: Partial<SenderRow>) {
    const senders = tx.objectStore('senders')
    const held = senders.get([this.node, from.sid])
    held.onsuccess = () => {
      const row: SenderRow = {
        texts: [],
        textsAt: { rev: 0, lists: [] },
        ...held.result,
        node: this.node,
        sid: from.sid,
        browser: from.browser,
        openedAt: from.openedAt,
        lineage,
        ...change,
      }
      senders.put(row)
    }
  }

  keepUnsent(
    from: Sender,
    lineage: string,
    unsent: Unsent,
    { rev, lists }: ListsAt,
  ): Promise<void> {
    const key = { node: this.node, sid: from.sid }
    return this.write(['senders', 'unsent', 'lists'], (tx) => {
      this.putSender(tx, from, lineage, {})
      tx.objectStore('lists').put({ ...key, rev, lists })
      tx.objectStore('unsent').put({ ...key, seq: unsent.seq, rev, unsent })
    })
  }

  dropUnsent({ sid }: Sender, seq: number): Promise<void> {
    return this.write(['unsent', 'lists'], (tx) => {
      const unsent = tx.objectStore('unsent')
      unsent.delete([this.node, sid, seq])
      const left = unsent.count(this.range(sid))
      left.onsuccess = () => {
        if (!left.result) tx.objectStore('lists').delete(this.range(sid))
      }
    })
  }

  keepSender(from: Sender, lineage: string): Promise<void> {
    return this.write(['senders'], (tx) => this.putSender(tx, from, lineage, {}))
  }

  keepTexts(from: Sender, lineage: string, textsAt: ListsAt, texts: LandedText[]): Promise<void> {
    return this.write(['senders'], (tx) => this.putSender(tx, from, lineage, { texts, textsAt }))
  }

  release({ sid }: Sender): Promise<void> {
    return this.write(['senders', 'unsent', 'lists'], (tx) => {
      const left = tx.objectStore('unsent').count(this.range(sid))
      left.onsuccess = () => {
        if (left.result) return
        tx.objectStore('senders').delete([this.node, sid])
        tx.objectStore('lists').delete(this.range(sid))
      }
    })
  }

  keep(edits: Omit<KeptEdits, 'id'>): Promise<void> {
    return this.write(['kept'], (tx) => {
      tx.objectStore('kept').put({ ...edits, id: randomHex(), node: this.node })
    })
  }

  kept(): Promise<KeptEdits[]> {
    const tx = this.db.transaction('kept')
    return result<KeptEdits[]>(tx.objectStore('kept').getAll(this.range()))
  }

  discard(id: string): Promise<void> {
    return this.write(['kept'], (tx) => {
      tx.objectStore('kept').delete([this.node, id])
    })
  }
}
