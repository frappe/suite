import { getSchema } from '@tiptap/core'
import * as yjs from 'yjs'

import { BODY_FIELD } from '@/apps/writer/collab'
import { writerAdapter } from '@/apps/writer/collab/adapter'
import type { Removal } from '@/apps/writer/collab/removals'
import { writerRender } from '@/apps/writer/collab/render'
import { writerSchema } from '@/apps/writer/schema'
import { openSignedInDeviceStore, type DeviceStore, type RecoveryRecord } from '@/platform/collab'
import { randomId } from '@/platform/random-id'

export interface RecoveryCopy {
  key: string
  node: string
  title: string
  savedAt: Date
  html: string
  text: string
  size: number
}

interface PageCopy {
  node?: string
  title?: string
  savedAt: string
  html: string
}

const PAGE_PREFIX = 'suite:writer-recovery:'
const STORE_PREFIX = 'store:'
const PAGE_LOAD = String(Date.now() + Math.random())

export function keepPageCopy(node: string, title: string, html: string, now = new Date()) {
  const copy: PageCopy = { node, title, savedAt: now.toISOString(), html }
  localStorage.setItem(`${PAGE_PREFIX}${node}:${PAGE_LOAD}`, JSON.stringify(copy))
}

const schema = getSchema(writerSchema())
const KEPT_FIELD = 'kept'

async function storeRemovedWork(
  store: DeviceStore,
  node: string,
  title: string,
  fresh: Removal[],
  blocks: yjs.XmlElement[],
): Promise<'kept' | 'unkept'> {
  const id = randomId()
  const sid = `restructure-${id}`
  const keys = fresh.flatMap((removal) => removal.key ?? [])
  const state = removedDoc(blocks, keys)
  const entry = { doc: node, sid, seq: 0, bytes: state, sha: '', seenRev: 0 }
  try {
    await store.recover(node, [sid], 'restructure', [entry], { state, title })
    return 'kept'
  } catch {
    return 'unkept'
  }
}

export async function keepRemovedWork(
  node: string,
  title: string,
  removals: Removal[],
): Promise<'kept' | 'unkept' | null> {
  if (!removals.flatMap(blocksOf).length) {
    return null
  }

  const store = await openSignedInDeviceStore(writerAdapter.app)
  if (!store) {
    return 'unkept'
  }

  const records = await store.recovery(node).catch(() => [])
  const kept = keptKeys(records)
  const fresh = removals.filter((removal) => !removal.key || !kept.has(removal.key))
  const blocks = fresh.flatMap(blocksOf)
  if (!blocks.length) {
    return null
  }

  return storeRemovedWork(store, node, title, fresh, blocks)
}

function keptKeys(records: RecoveryRecord[]) {
  const restructures = records.filter((record) => record.reason === 'restructure')
  return new Set(restructures.flatMap(keysIn))
}

function keysIn(record: RecoveryRecord) {
  const updates = record.entries.map((entry) => entry.bytes)
  const doc = new yjs.Doc()
  try {
    yjs.applyUpdate(doc, record.state ?? yjs.mergeUpdates(updates))
  } catch {
    return []
  }

  return doc.getArray<string>(KEPT_FIELD).toArray()
}

function removedDoc(blocks: yjs.XmlElement[], keys: string[]) {
  const doc = new yjs.Doc()
  doc.getXmlFragment(BODY_FIELD).insert(0, blocks)
  doc.getArray<string>(KEPT_FIELD).push(keys)
  return yjs.encodeStateAsUpdate(doc)
}

function blocksOf(removal: Removal) {
  if (removal.kind === 'text') {
    return removal.runs
      .filter((run) => run.text.trim())
      .map((run) => {
        const text = new yjs.XmlText()
        text.insert(0, run.text, { ...run.attrs })
        return inParagraph(text)
      })
  }

  const type = schema.nodes[removal.name]
  if (!type?.isLeaf || removal.name === 'hardBreak') {
    return []
  }

  const element = new yjs.XmlElement(removal.name)
  for (const [key, value] of Object.entries(removal.attrs)) {
    // SAFETY: removed ProseMirror leaves keep structured/numeric Yjs attributes; Yjs preserves them unchanged despite XmlElement's default string generic.
    element.setAttribute(key, value as string)
  }

  if (type.isInline) {
    return [inParagraph(element)]
  }

  return [element]
}

function inParagraph(child: yjs.XmlText | yjs.XmlElement) {
  const paragraph = new yjs.XmlElement('paragraph')
  paragraph.insert(0, [child])
  return paragraph
}

export async function listCopies(node?: string): Promise<RecoveryCopy[]> {
  const copies = [...(await storeCopies(node)), ...pageCopies(node)]
  return copies.sort((first, second) => second.savedAt.getTime() - first.savedAt.getTime())
}

export async function copyEntries() {
  const store = await openSignedInDeviceStore(writerAdapter.app)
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

export async function discardCopy(copy: RecoveryCopy) {
  if (!copy.key.startsWith(STORE_PREFIX)) {
    localStorage.removeItem(copy.key)
    return
  }

  const store = await openSignedInDeviceStore(writerAdapter.app)
  await store?.discard(Number(copy.key.slice(STORE_PREFIX.length)))
}

async function storeCopies(node?: string) {
  const store = await openSignedInDeviceStore(writerAdapter.app)
  if (!store) {
    return []
  }

  const records = await recordsOf(store, node).catch(() => [])
  return records.flatMap(readableCopy)
}

function readableCopy(record: RecoveryRecord): RecoveryCopy[] {
  try {
    return [fromRecord(record)]
  } catch {
    return []
  }
}

function recordsOf(store: DeviceStore, node?: string) {
  if (node) {
    return store.recovery(node)
  }

  return store.allRecovery()
}

function fromRecord(record: RecoveryRecord): RecoveryCopy {
  const updates = record.entries.map((entry) => entry.bytes)
  const doc = new yjs.Doc()
  yjs.applyUpdate(doc, record.state ?? yjs.mergeUpdates(updates))
  const { html, text } = writerRender(doc)
  const fields = { node: record.doc, title: record.title ?? '', html, text }
  const key = `${STORE_PREFIX}${record.id}`
  return { ...fields, key, savedAt: new Date(record.created), size: sizeOf(html) }
}

function pageCopies(node?: string) {
  const keys = pageKeys().filter((key) => isPageCopyOf(key, node))
  return keys.map(readPageCopy).filter((copy): copy is RecoveryCopy => copy !== null)
}

function pageKeys() {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(PAGE_PREFIX))
  } catch {
    return []
  }
}

function isPageCopyOf(key: string, node?: string) {
  if (node === undefined) {
    return key.startsWith(PAGE_PREFIX)
  }

  const nodeKey = `${PAGE_PREFIX}${node}`
  return key === nodeKey || key.startsWith(`${nodeKey}:`)
}

function storedPageCopy(key: string): (PageCopy & { node: string }) | null {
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

function readPageCopy(key: string): RecoveryCopy | null {
  const stored = storedPageCopy(key)
  if (!stored) {
    return null
  }

  const html = stored.html
  const text = new DOMParser().parseFromString(html, 'text/html').body.textContent ?? ''
  const fields = { key, node: stored.node, title: stored.title ?? '', html, text }
  return { ...fields, savedAt: new Date(stored.savedAt), size: sizeOf(html) }
}

function sizeOf(html: string) {
  return new TextEncoder().encode(html).byteLength
}

export function recoveryFile(copy: Pick<RecoveryCopy, 'title' | 'savedAt' | 'html'>): File {
  const title = copy.title || 'Document'
  const name = title.replace(/[<>:"/\\|?*]/g, '').trim() || 'Document'
  const escapedTitle = escapeText(title)
  const savedAt = copy.savedAt.toISOString()
  const page = [
    '<!doctype html>',
    '<html><head><meta charset="utf-8">',
    `<title>${escapedTitle}</title>`,
    `<meta name="recovered-at" content="${savedAt}">`,
    '</head><body>',
    copy.html,
    '</body></html>',
  ].join('\n')
  return new File([page], `${name} (recovered).html`, { type: 'text/html' })
}

export function downloadCopy(copy: Pick<RecoveryCopy, 'title' | 'savedAt' | 'html'>) {
  const file = recoveryFile(copy)
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

export async function copyToClipboard(copy: RecoveryCopy) {
  if (typeof ClipboardItem === 'undefined') {
    await navigator.clipboard.writeText(copy.text)
    return
  }

  const item = new ClipboardItem({
    'text/html': new Blob([copy.html], { type: 'text/html' }),
    'text/plain': new Blob([copy.text], { type: 'text/plain' }),
  })
  await navigator.clipboard.write([item])
}

function escapeText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const SAVED_AT = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function savedAtLabel(copy: RecoveryCopy) {
  return SAVED_AT.format(copy.savedAt)
}
