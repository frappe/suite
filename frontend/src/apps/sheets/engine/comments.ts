import { colLabel, parseCellId } from '../utils/cells.js'
import { deepClone } from '../utils/deep-clone.js'
import { remapCellKeys } from './ref-remap.js'
import type { CellPos, IndexMap } from './types.js'

export interface CommentReply {
  author?: string | undefined
  name?: string | undefined
  text: string
  ts?: number | null | undefined
  mentions?: string[] | undefined
}

export interface CommentThread {
  resolved: boolean
  thread: CommentReply[]
}

export type StoredComment = CommentThread | string

export type CommentsSnapshot = Record<string, Record<string, StoredComment>>

export interface ReplyInput {
  author?: string | undefined
  name?: string | undefined
  text?: string
  ts?: number | null | undefined
  mentions?: string[] | undefined
}

export type CommentsEngine = ReturnType<typeof createCommentsEngine>

function isCommentReply(value: unknown): value is CommentReply {
  return (
    !!value &&
    typeof value === 'object' &&
    'text' in value &&
    typeof value.text === 'string' &&
    (!('author' in value) || value.author === undefined || typeof value.author === 'string') &&
    (!('name' in value) || value.name === undefined || typeof value.name === 'string') &&
    (!('ts' in value) ||
      value.ts === undefined ||
      value.ts === null ||
      typeof value.ts === 'number') &&
    (!('mentions' in value) ||
      value.mentions === undefined ||
      (Array.isArray(value.mentions) &&
        value.mentions.every((mention) => typeof mention === 'string')))
  )
}

function isCommentThread(value: unknown): value is CommentThread {
  return (
    !!value &&
    typeof value === 'object' &&
    'resolved' in value &&
    typeof value.resolved === 'boolean' &&
    'thread' in value &&
    Array.isArray(value.thread) &&
    value.thread.every(isCommentReply)
  )
}

function _migrate(v: unknown): CommentThread | null {
  if (v == null) return null
  if (typeof v === 'string') {
    const t = v.trim()
    return t ? { resolved: false, thread: [{ author: '', name: '', text: t, ts: null }] } : null
  }
  return isCommentThread(v) ? v : null
}

interface CommentEntry {
  id: string
  p: CellPos
  val: StoredComment
}

function _entries(
  st: Record<string, StoredComment>,
  pred: (p: CellPos) => boolean,
): CommentEntry[] {
  return Object.entries(st)
    .map(([id, val]) => ({ id, p: parseCellId(id), val }))
    .filter((e): e is CommentEntry => !!e.p && pred(e.p))
}

export function createCommentsEngine() {
  const store: CommentsSnapshot = {}

  function ensure(sheet: string): Record<string, StoredComment> {
    if (!store[sheet]) store[sheet] = {}
    return store[sheet]
  }

  function getThread(id: string, sheet = 'Sheet1'): CommentThread | null {
    const st = store[sheet]
    if (!st) return null
    const v = st[id]
    if (v == null) return null
    if (typeof v === 'string') {
      const m = _migrate(v)
      if (m) st[id] = m
      return m
    }
    return v
  }

  function hasOpenComment(id: string, sheet = 'Sheet1') {
    const t = getThread(id, sheet)
    return !!(t && !t.resolved && t.thread.length)
  }

  function getAll(sheet = 'Sheet1') {
    return store[sheet] || {}
  }

  function preview(id: string, sheet = 'Sheet1') {
    return getThread(id, sheet)?.thread?.[0]?.text || ''
  }

  function addReply(
    id: string,
    { author = '', name = '', text, ts = Date.now(), mentions = [] }: ReplyInput = {},
    sheet = 'Sheet1',
  ) {
    const clean = (text || '').trim()
    if (!clean) return
    const st = ensure(sheet)
    const entry: CommentReply = { author, name, text: clean, ts }
    if (mentions.length) entry.mentions = mentions
    const t = getThread(id, sheet)
    st[id] = t
      ? { resolved: false, thread: [...t.thread, entry] }
      : { resolved: false, thread: [entry] }
  }

  function removeReply(id: string, index: number, sheet = 'Sheet1') {
    const st = store[sheet]
    const t = getThread(id, sheet)
    if (!st || !t || !t.thread[index]) return
    const thread = t.thread.filter((_, i) => i !== index)
    if (thread.length) st[id] = { ...t, thread }
    else delete st[id]
  }

  function resolve(id: string, resolved: boolean, sheet = 'Sheet1') {
    const st = store[sheet]
    const t = getThread(id, sheet)
    if (st && t) st[id] = { ...t, resolved: !!resolved }
  }

  function clear(id: string, sheet = 'Sheet1') {
    if (store[sheet]) delete store[sheet][id]
  }

  function setThread(id: string, value: CommentThread | null | undefined, sheet = 'Sheet1') {
    const st = ensure(sheet)
    if (value) st[id] = deepClone(value)
    else delete st[id]
  }

  function _shift(
    sheet: string,
    pred: (p: CellPos) => boolean,
    newIdFn: (p: CellPos) => string,
    descending: boolean,
  ) {
    const st = ensure(sheet)
    const entries = _entries(st, pred)
    entries.sort((a, b) => (descending ? b.p.row - a.p.row : a.p.row - b.p.row))
    for (const { id, p, val } of entries) {
      delete st[id]
      const nid = newIdFn(p)
      if (nid) st[nid] = val
    }
  }

  function insertRow(atRow: number, sheet = 'Sheet1') {
    _shift(
      sheet,
      (p) => p.row >= atRow,
      (p) => colLabel(p.col) + (p.row + 2),
      true,
    )
  }

  function deleteRow(atRow: number, sheet = 'Sheet1') {
    const st = ensure(sheet)
    for (const id of Object.keys(st)) {
      const p = parseCellId(id)
      if (p && p.row === atRow) delete st[id]
    }
    _shift(
      sheet,
      (p) => p.row > atRow,
      (p) => colLabel(p.col) + p.row,
      false,
    )
  }

  function insertCol(atCol: number, sheet = 'Sheet1') {
    const st = ensure(sheet)
    const entries = _entries(st, (p) => p.col >= atCol).sort((a, b) => b.p.col - a.p.col)
    for (const { id, p, val } of entries) {
      delete st[id]
      st[colLabel(p.col + 1) + (p.row + 1)] = val
    }
  }

  function deleteCol(atCol: number, sheet = 'Sheet1') {
    const st = ensure(sheet)
    for (const id of Object.keys(st)) {
      const p = parseCellId(id)
      if (p && p.col === atCol) delete st[id]
    }
    const entries = _entries(st, (p) => p.col > atCol).sort((a, b) => a.p.col - b.p.col)
    for (const { id, p, val } of entries) {
      delete st[id]
      st[colLabel(p.col - 1) + (p.row + 1)] = val
    }
  }

  function remapCols(mapCol: IndexMap, sheet = 'Sheet1') {
    if (store[sheet]) store[sheet] = remapCellKeys(store[sheet], mapCol, null)
  }

  function remapRows(mapRow: IndexMap, sheet = 'Sheet1') {
    if (store[sheet]) store[sheet] = remapCellKeys(store[sheet], null, mapRow)
  }

  function renameSheet(oldName: string, newName: string) {
    if (!store[oldName] || store[newName] || oldName === newName) return
    store[newName] = store[oldName]
    delete store[oldName]
  }

  function duplicateSheet(srcName: string, newName: string) {
    if (store[newName]) return
    store[newName] = deepClone(store[srcName] || {})
  }

  function deleteSheet(name: string) {
    delete store[name]
  }

  function snapshot() {
    return deepClone(store)
  }

  function restore(snap: Record<string, Record<string, unknown>> | null | undefined) {
    for (const k of Object.keys(store)) delete store[k]
    const clone = deepClone(snap || {})
    for (const [sheet, cells] of Object.entries(clone)) {
      const st: Record<string, StoredComment> = {}
      store[sheet] = st
      for (const [id, v] of Object.entries(cells)) {
        const m = _migrate(v)
        if (m) st[id] = m
      }
    }
  }

  return {
    getThread,
    hasOpenComment,
    getAll,
    preview,
    addReply,
    removeReply,
    resolve,
    clear,
    setThread,
    insertRow,
    deleteRow,
    insertCol,
    deleteCol,
    remapCols,
    remapRows,
    renameSheet,
    duplicateSheet,
    deleteSheet,
    snapshot,
    restore,
  }
}
