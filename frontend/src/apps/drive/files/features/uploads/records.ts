import { clear, createStore, del, entries, set, type UseStore } from 'idb-keyval'

import { driveLinks } from '@/apps/drive/client/links'
import { useSession } from '@/platform/session'

export interface UploadOwner {
  user: string
  link: string | null
}

export interface UploadRecord {
  upload_id: string
  owner: UploadOwner
  mode: 'chunked' | 'direct'
  parent: string
  name: string
  title?: string
  size: number
  lastModified: number
  bytesSent: number
  handle?: FileSystemFileHandle
  replaces?: string
  createdAt: number
  touchedAt: number
}

export const RECORD_LIFETIME_MS = 24 * 60 * 60 * 1000

export interface UploadRecords {
  load(): Promise<UploadRecord[]>
  save(record: Omit<UploadRecord, 'owner'>): Promise<void>
  remove(uploadId: string): Promise<void>
  clear(): Promise<void>
}

export interface UploadRecordsOptions {
  now?: () => number
  owner?: (parent: string) => UploadOwner
}

export function currentOwner(parent: string): UploadOwner {
  const user = useSession().user.value?.id ?? 'Guest'
  return { user, link: user === 'Guest' ? driveLinks.linkFor(parent) : null }
}

function isCompleteUploadRecord(record: Partial<UploadRecord>): record is UploadRecord {
  return (
    typeof record.upload_id === 'string' &&
    (record.mode === 'chunked' || record.mode === 'direct') &&
    typeof record.parent === 'string' &&
    typeof record.name === 'string' &&
    typeof record.size === 'number' &&
    typeof record.lastModified === 'number' &&
    typeof record.bytesSent === 'number' &&
    typeof record.createdAt === 'number' &&
    typeof record.touchedAt === 'number' &&
    !!record.owner &&
    typeof record.owner.user === 'string' &&
    (record.owner.link === null || typeof record.owner.link === 'string')
  )
}

export function createUploadRecords(options: UploadRecordsOptions = {}): UploadRecords {
  const now = options.now ?? Date.now
  const owner = options.owner ?? currentOwner
  let store: UseStore | null = null
  const database = () => (store ??= createStore('suite-drive-uploads', 'records'))
  const available = () => typeof indexedDB !== 'undefined'

  return {
    async load() {
      if (!available()) return []
      const live: UploadRecord[] = []
      for (const [key, record] of await entries<string, Partial<UploadRecord>>(database())) {
        const expired = now() - (record.touchedAt ?? 0) >= RECORD_LIFETIME_MS
        const current = record.parent ? owner(record.parent) : null
        const foreign = !current || record.owner?.user !== current.user
        if (expired || foreign) {
          await del(key, database())
          continue
        }
        if (record.owner?.link !== current.link) continue
        if (isCompleteUploadRecord(record)) live.push(record)
      }
      return live.sort((a, b) => a.createdAt - b.createdAt)
    },
    async save(record) {
      if (!available()) return
      const owned: UploadRecord = { ...record, owner: owner(record.parent) }
      try {
        await set(record.upload_id, owned, database())
      } catch {
        const { handle: _handle, ...plain } = owned
        await set(record.upload_id, plain, database())
      }
    },
    async remove(uploadId) {
      if (!available()) return
      await del(uploadId, database())
    },
    async clear() {
      if (!available()) return
      await clear(database())
    },
  }
}
