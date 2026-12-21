import { readableScene, type Scene } from '../canvas/selection'
import { recordOf } from '../collab/scene'

const DATABASE = 'draw-next-drafts'
const STORE = 'drafts'

export interface OldDraft {
  key: string
  scene: Scene
  content: unknown
  savedAt: number | null
}

export type DraftChoice = 'restored' | 'downloaded' | 'later'

export interface DraftOffer {
  user: string
  docname: string
  current: () => Scene
  ask: (draft: OldDraft) => Promise<DraftChoice>
}

function openDrafts(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DATABASE)
    } catch {
      resolve(null)
      return
    }
    request.onupgradeneeded = () => request.transaction?.abort()
    request.onsuccess = () => {
      const db = request.result
      if (db.objectStoreNames.contains(STORE)) resolve(db)
      else {
        db.close()
        resolve(null)
      }
    }
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
}

function belongs(key: IDBValidKey, prefix: string): key is string {
  return typeof key === 'string' && (key === prefix || key.startsWith(`${prefix}:`))
}

function asDraft(key: string, value: unknown): OldDraft | null {
  if (!value || typeof value !== 'object') return null
  const content = 'content' in value ? value.content : undefined
  const updatedAt = 'updatedAt' in value ? value.updatedAt : undefined
  try {
    const { scene } = readableScene(content)
    const savedAt = typeof updatedAt === 'number' && Number.isFinite(updatedAt) ? updatedAt : null
    return { key, scene, content, savedAt }
  } catch {
    return null
  }
}

export async function readOldDrafts(user: string, docname: string): Promise<OldDraft[]> {
  if (!user || !docname || typeof indexedDB === 'undefined') return []
  const db = await openDrafts()
  if (!db) return []
  const prefix = `${user}:${docname}`
  try {
    return await new Promise<OldDraft[]>((resolve, reject) => {
      const transaction = db.transaction(STORE)
      const store = transaction.objectStore(STORE)
      const drafts: OldDraft[] = []
      const request = store.openCursor()
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        if (belongs(cursor.key, prefix)) {
          const draft = asDraft(cursor.key, cursor.value)
          if (draft) drafts.push(draft)
        }
        cursor.continue()
      }
      transaction.oncomplete = () =>
        resolve(drafts.sort((one, other) => (other.savedAt ?? 0) - (one.savedAt ?? 0)))
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}

export async function removeOldDraft(key: string): Promise<void> {
  const db = await openDrafts()
  if (!db) return
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite')
      transaction.objectStore(STORE).delete(key)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}

export function sameScene(draft: Scene, current: Scene): boolean {
  const before = recordOf(draft)
  const now = recordOf(current)
  if (before.size !== now.size) return false
  for (const [id, shape] of before) {
    const kept = now.get(id)
    if (!kept || kept.root !== shape.root || kept.fields.size !== shape.fields.size) return false
    for (const [key, value] of shape.fields) if (kept.fields.get(key) !== value) return false
  }
  return true
}

export function addsToScene(draft: Scene, current: Scene): boolean {
  const now = recordOf(current)
  for (const [id, shape] of recordOf(draft)) {
    const kept = now.get(id)
    if (!kept || kept.root !== shape.root || kept.fields.size !== shape.fields.size) return true
    for (const [key, value] of shape.fields) if (kept.fields.get(key) !== value) return true
  }
  return false
}

export function draftFile(draft: OldDraft): Blob {
  return new Blob([JSON.stringify({ format: 'draw', scene: draft.content })], {
    type: 'application/json',
  })
}

export async function offerOldDrafts(offer: DraftOffer): Promise<DraftChoice | null> {
  const drafts = await readOldDrafts(offer.user, offer.docname).catch(() => [])
  for (const draft of drafts) {
    if (!sameScene(draft.scene, offer.current())) {
      const choice = await offer.ask(draft)
      if (choice === 'later') return choice
    }
    await removeOldDraft(draft.key).catch(() => {})
  }
  return null
}
