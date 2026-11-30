import { createDocument, getSchema } from '@tiptap/core'
import { prosemirrorJSONToYDoc } from '@tiptap/y-tiptap'
import * as yjs from 'yjs'

import { api, client } from '@/api'
import type { DocumentSession } from '@/apps/drive'
import { BODY_FIELD } from '@/apps/writer/collab'
import { writerAdapter } from '@/apps/writer/collab/adapter'
import { writerRender } from '@/apps/writer/collab/render'
import { writerSchema } from '@/apps/writer/schema'
import type { WriterDocumentRow } from '@/apps/writer/surface/writerDocument'
import { openSignedInDeviceStore } from '@/platform/collab'
import { randomId } from '@/platform/random-id'

import { keepPageCopy } from './copies'

type OldRow = Pick<WriterDocumentRow, 'content' | 'html' | 'content_modified' | 'conversion'>

const KEPT_PREFIX = 'suite:writer-device-copied:'
const schema = getSchema(writerSchema())

export async function keepDeviceCopies(session: DocumentSession, row: OldRow) {
  try {
    await keepYjsCopy(session, row)
  } catch {}

  try {
    await keepDraftCopy(session.nodeId, session.title.value, row)
  } catch {}
}

async function keepYjsCopy(session: DocumentSession, row: OldRow) {
  const node = session.nodeId
  const updates = await readFrom(`fdoc-${node}`, 'updates', (store) => store.getAll())
  if (!Array.isArray(updates) || !updates.length) {
    return
  }

  const key = `yjs:${await digest(yjs.encodeStateVector(mergedDoc(new yjs.Doc(), updates)))}`
  if (isKept(node, key)) {
    return
  }

  const base = rowDoc(await oldContent(session, row))
  const merged = mergedDoc(base, updates)
  if (yjs.equalSnapshots(yjs.snapshot(merged), yjs.snapshot(base))) {
    return
  }

  const state = yjs.encodeStateAsUpdate(merged)
  await keepOnce(node, key, () => keepState(node, session.title.value, state))
}

async function oldContent(session: DocumentSession, row: OldRow) {
  if (row.conversion) {
    return row.content
  }

  const context = session.credentials.context
  const old = await client.query(
    api.writer.documents.oldBody,
    { node: session.nodeId },
    { context },
  )
  return old.content
}

function mergedDoc(base: yjs.Doc, updates: unknown[]) {
  const merged = new yjs.Doc()
  yjs.applyUpdate(merged, yjs.encodeStateAsUpdate(base))
  for (const update of updates) {
    try {
      if (Object.prototype.toString.call(update) !== '[object Uint8Array]') continue
      // SAFETY: the native Uint8Array brand accepts restored updates across realms; Yjs reads only this byte array's numeric entries and length.
      yjs.applyUpdate(merged, update as Uint8Array)
    } catch {
      continue
    }
  }

  return merged
}

async function keepDraftCopy(node: string, title: string, row: OldRow) {
  const draft = await readFrom('Writer', 'content', (store) => store.get(node))
  if (!draft || typeof draft !== 'object' || !('val' in draft) || !('saved' in draft)) return
  const html = draft.val
  const saved = draft.saved
  if (typeof html !== 'string' || !(saved instanceof Date) || html === (row.html ?? '')) {
    return
  }

  if (row.content_modified && saved <= new Date(row.content_modified)) {
    return
  }

  const doc = prosemirrorJSONToYDoc(schema, createDocument(html, schema).toJSON(), BODY_FIELD)
  const stamp = saved.toISOString()
  await keepOnce(node, `draft:${stamp}`, () => keepState(node, title, yjs.encodeStateAsUpdate(doc)))
}

function rowDoc(content: string | null | undefined) {
  const doc = new yjs.Doc()
  if (!content) {
    return doc
  }

  try {
    yjs.applyUpdate(
      doc,
      Uint8Array.from(atob(content), (char) => char.charCodeAt(0)),
    )
  } catch {
    return new yjs.Doc()
  }

  return doc
}

async function digest(bytes: Uint8Array) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))
  return btoa(String.fromCharCode(...hash))
}

function keptKeys(node: string): string[] {
  return JSON.parse(localStorage.getItem(`${KEPT_PREFIX}${node}`) ?? '[]')
}

function isKept(node: string, key: string) {
  return keptKeys(node).includes(key)
}

async function keepOnce(node: string, key: string, keep: () => Promise<boolean>) {
  if (!navigator.locks) {
    await keepUnlessKept(node, key, keep)
    return
  }

  await navigator.locks.request(`${KEPT_PREFIX}${node}`, () => keepUnlessKept(node, key, keep))
}

async function keepUnlessKept(node: string, key: string, keep: () => Promise<boolean>) {
  if (isKept(node, key) || !(await keep())) {
    return
  }

  localStorage.setItem(`${KEPT_PREFIX}${node}`, JSON.stringify([...keptKeys(node), key]))
}

async function keepState(node: string, title: string, state: Uint8Array) {
  const store = await openSignedInDeviceStore(writerAdapter.app)
  if (!store) {
    const doc = new yjs.Doc()
    yjs.applyUpdate(doc, state)
    keepPageCopy(node, title, writerRender(doc).html)
    return false
  }

  const id = randomId()
  const sid = `old-editor-${id}`
  const entry = { doc: node, sid, seq: 0, bytes: state, sha: '', seenRev: 0 }
  try {
    await store.recover(node, [sid], 'old-editor', [entry], { state, title })
  } catch {
    return false
  }

  return true
}

async function readFrom(
  name: string,
  storeName: string,
  read: (store: IDBObjectStore) => IDBRequest,
): Promise<unknown> {
  const db = await openExisting(name)
  if (!db) {
    return undefined
  }

  try {
    if (!db.objectStoreNames.contains(storeName)) {
      return undefined
    }

    return await new Promise<unknown>((resolve) => {
      const request = read(db.transaction(storeName).objectStore(storeName))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(undefined)
    })
  } finally {
    db.close()
  }
}

function openExisting(name: string): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    const request = indexedDB.open(name)
    request.onupgradeneeded = () => request.transaction?.abort()
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
  })
}
