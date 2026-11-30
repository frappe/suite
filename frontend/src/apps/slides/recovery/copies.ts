import * as Y from 'yjs'

import { api, client } from '@/api'
import { slidesAdapter } from '@/apps/slides/collab/adapter'
import { drawnSlides } from '@/apps/slides/collab/drawnDeck'
import {
  discardRecovery,
  readRecovery,
  recoveryEntries,
  recoveryFile,
  recoveryNodes,
  saveThroughBrowser,
} from '@/apps/slides/surface/recovery'
import {
  deleteDraft,
  deleteUnownedDraft,
  settleDrafts,
  unownedDrafts,
} from '@/apps/slides/utils/drafts'
import { openSignedInDeviceStore, type RecoveryRecord } from '@/platform/collab'
import { getCookieSessionUser } from '@/platform/session'

export interface RecoveryCopy {
  key: string
  node: string | null
  title: string
  savedAt: Date
  slides: unknown[]
  size: number
}

interface OldDraft {
  id: string
  content: unknown[]
  updatedAt: number
}

type RecoveryName = { presentation: string; node: string; title: string; can_edit: boolean }

const DRAFT_PREFIX = 'draft:'
const SHARED_PREFIX = 'shared:'
const STORE_PREFIX = 'store:'
const PAGE_PREFIX = 'page:'

function oldDrafts(id?: string): Promise<OldDraft[]> {
  return settleDrafts(getCookieSessionUser(), id).catch(() => [])
}

function sharedDrafts(id?: string): Promise<OldDraft[]> {
  return unownedDrafts(id).catch(() => [])
}

export async function oldDraftCopies(
  presentation: string,
  node: string,
  title: string,
  { isEditor }: { isEditor: boolean },
) {
  const name = { presentation, node, title, can_edit: isEditor }
  const [drafts, shared] = await Promise.all([
    oldDrafts(presentation),
    isEditor ? sharedDrafts(presentation) : [],
  ])
  return newestFirst([
    ...drafts.map((draft) => draftCopy(draft, name)),
    ...shared.map((draft) => draftCopy(draft, name, SHARED_PREFIX)),
  ])
}

function draftCopy(draft: OldDraft, name?: RecoveryName, prefix = DRAFT_PREFIX): RecoveryCopy {
  const slides = draft.content
  const fields = { node: name?.node ?? null, title: name?.title ?? '', slides }
  return {
    ...fields,
    key: `${prefix}${draft.id}`,
    savedAt: new Date(draft.updatedAt),
    size: sizeOf(slides),
  }
}

async function storeRecords() {
  const store = await openSignedInDeviceStore(slidesAdapter.app)
  return (await store?.allRecovery().catch(() => [])) ?? []
}

function storeCopy(record: RecoveryRecord): RecoveryCopy[] {
  const doc = new Y.Doc()
  try {
    Y.applyUpdate(doc, record.state ?? Y.mergeUpdates(record.entries.map((entry) => entry.bytes)))
  } catch {
    return []
  }

  const slides = drawnSlides(doc)
  const fields = { node: record.doc, title: record.title ?? '', slides }
  return [
    {
      ...fields,
      key: `${STORE_PREFIX}${record.id}`,
      savedAt: new Date(record.created),
      size: sizeOf(slides),
    },
  ]
}

function pageCopies(names: Map<string, RecoveryName>): RecoveryCopy[] {
  return recoveryNodes().flatMap((node) =>
    recoveryEntries(node).map(({ id, copy }) => ({
      key: `${PAGE_PREFIX}${node}:${id}`,
      node: names.get(node)?.node ?? null,
      title: names.get(node)?.title ?? '',
      savedAt: new Date(copy.savedAt),
      slides: copy.slides,
      size: sizeOf(copy.slides),
    })),
  )
}

const NAMES_LIMIT = 200

async function recoveryNames(presentations: string[], nodes: string[]) {
  const total = presentations.length + nodes.length
  const reads = Array.from({ length: Math.ceil(total / NAMES_LIMIT) }, (_, index) => {
    const [start, end] = [index * NAMES_LIMIT, (index + 1) * NAMES_LIMIT]
    const [nodeStart, nodeEnd] = [start, end].map((at) => Math.max(0, at - presentations.length))
    return {
      presentations: presentations.slice(start, end),
      nodes: nodes.slice(nodeStart, nodeEnd),
    }
  })
  const names = await Promise.all(
    reads.map((read) => client.query(api.slides.recovery.names, read).catch(() => [])),
  )
  return names.flat()
}

export async function listCopies(): Promise<RecoveryCopy[]> {
  const [drafts, shared, records] = await Promise.all([oldDrafts(), sharedDrafts(), storeRecords()])
  const nodes = recoveryNodes()
  const presentations = new Set([...drafts, ...shared].map((draft) => draft.id))
  const names = await recoveryNames([...presentations], nodes)
  const byPresentation = new Map(names.map((name) => [name.presentation, name]))
  const byNode = new Map(names.map((name) => [name.node, name]))
  const editable = shared.filter((draft) => byPresentation.get(draft.id)?.can_edit)
  return newestFirst([
    ...drafts.map((draft) => draftCopy(draft, byPresentation.get(draft.id))),
    ...editable.map((draft) => draftCopy(draft, byPresentation.get(draft.id), SHARED_PREFIX)),
    ...records.flatMap(storeCopy),
    ...pageCopies(byNode),
  ])
}

export async function roomCopies(node: string): Promise<RecoveryCopy[]> {
  const records = await storeRecords()
  return newestFirst(records.filter((record) => record.doc === node).flatMap(storeCopy))
}

function newestFirst(copies: RecoveryCopy[]) {
  return copies.sort((first, second) => second.savedAt.getTime() - first.savedAt.getTime())
}

export async function copyEntries() {
  const [drafts, records] = await Promise.all([oldDrafts(), storeRecords()])
  const pages = recoveryNodes().flatMap((node) => readRecovery(node).map(() => node))
  return [...drafts.map((draft) => draft.id), ...records.map((record) => record.doc), ...pages].map(
    (document) => ({ document }),
  )
}

export async function discardCopy(copy: Pick<RecoveryCopy, 'key' | 'savedAt' | 'slides'>) {
  const shown = { updatedAt: copy.savedAt.getTime(), content: JSON.stringify(copy.slides) }
  if (copy.key.startsWith(DRAFT_PREFIX)) {
    await deleteDraft(getCookieSessionUser(), { ...shown, id: copy.key.slice(DRAFT_PREFIX.length) })
    return
  }

  if (copy.key.startsWith(SHARED_PREFIX)) {
    await deleteUnownedDraft({ ...shown, id: copy.key.slice(SHARED_PREFIX.length) })
    return
  }

  if (copy.key.startsWith(STORE_PREFIX)) {
    const store = await openSignedInDeviceStore(slidesAdapter.app)
    await store?.discard(Number(copy.key.slice(STORE_PREFIX.length)))
    return
  }

  const place = copy.key.slice(PAGE_PREFIX.length)
  const [node, id] = [place.slice(0, place.indexOf(':')), place.slice(place.indexOf(':') + 1)]
  discardRecovery(node, id, { slides: copy.slides })
}

export function downloadCopy(copy: RecoveryCopy) {
  const kept = { savedAt: copy.savedAt.toISOString(), slides: copy.slides }
  saveThroughBrowser(recoveryFile(kept, copy.title || 'Presentation'))
}

function sizeOf(slides: unknown[]) {
  return new TextEncoder().encode(JSON.stringify(slides)).byteLength
}

const SAVED_AT = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function savedAtLabel(copy: Pick<RecoveryCopy, 'savedAt'>) {
  return SAVED_AT.format(copy.savedAt)
}
