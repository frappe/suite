import { readRecovery, recoveryNodes } from '@/apps/slides/surface/recovery'
import { settleDrafts } from '@/apps/slides/utils/drafts'
import { openSignedInDeviceStore } from '@/platform/collab'
import { getCookieSessionUser } from '@/platform/session'

export interface OldDraft {
  id: string
  content: unknown[]
  updatedAt: number
}

export const openSlidesStore = () => openSignedInDeviceStore('slides')

export function oldDrafts(id?: string): Promise<OldDraft[]> {
  return settleDrafts(getCookieSessionUser(), id).catch(() => [])
}

export async function storeRecords() {
  const store = await openSlidesStore()
  return (await store?.allRecovery().catch(() => [])) ?? []
}

export async function copyEntries() {
  const [drafts, records] = await Promise.all([oldDrafts(), storeRecords()])
  const pages = recoveryNodes().flatMap((node) => readRecovery(node).map(() => node))
  return [...drafts.map((draft) => draft.id), ...records.map((record) => record.doc), ...pages].map(
    (document) => ({ document }),
  )
}
