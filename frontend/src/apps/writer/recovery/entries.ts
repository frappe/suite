import { openSignedInDeviceStore } from '@/platform/collab'

export const PAGE_PREFIX = 'suite:writer-recovery:'

export interface PageCopy {
  node?: string
  title?: string
  savedAt: string
  html: string
}

export const openWriterStore = () => openSignedInDeviceStore('writer')

export async function copyEntries() {
  const store = await openWriterStore()
  const records = (await store?.allRecovery().catch(() => [])) ?? []
  const stored = records.map((record) => ({ document: record.doc }))
  return [...stored, ...pageKeys().flatMap(pageEntry)]
}

function pageEntry(key: string) {
  const stored = storedPageCopy(key)
  if (!stored) {
    return []
  }

  return [{ document: stored.node }]
}

export function pageKeys() {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(PAGE_PREFIX))
  } catch {
    return []
  }
}

export function storedPageCopy(key: string): (PageCopy & { node: string }) | null {
  let stored: Partial<PageCopy> | null
  try {
    stored = JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }

  if (typeof stored?.html !== 'string' || typeof stored.savedAt !== 'string') {
    return null
  }

  const node = stored.node ?? key.slice(PAGE_PREFIX.length)
  return { node, title: stored.title, html: stored.html, savedAt: stored.savedAt }
}
