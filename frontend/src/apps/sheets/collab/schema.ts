import * as Y from 'yjs'

import type { DateOrder } from '../core/date-order'

export const SCHEMA_VERSION = 1
const DATE_ORDER = 'dateOrder'

export const ROOT = {
  meta: 'meta',
  sheets: 'sheets',
  sheetMeta: 'sheetMeta',
  rows: 'rows',
  cols: 'cols',
  inputs: 'inputs',
  formats: 'formats',
  rowFormats: 'rowFormats',
  colFormats: 'colFormats',
  charts: 'charts',
  pivots: 'pivots',
  condFormats: 'condFormats',
  validations: 'validations',
  comments: 'comments',
  slicers: 'slicers',
  names: 'names',
  sheetState: 'sheetState',
  tails: 'tails',
} as const

export type AxisName = 'rows' | 'cols'

type Format = Record<string, unknown>

interface SheetMeta {
  name: string
  [field: string]: unknown
}

export interface Roots {
  meta: Y.Map<unknown>
  sheets: Y.Array<string>
  sheetMeta: Y.Map<SheetMeta>
  rows: Y.Map<Y.Array<string>>
  cols: Y.Map<Y.Array<string>>
  inputs: Y.Map<string>
  formats: Y.Map<Format>
  rowFormats: Y.Map<Format>
  colFormats: Y.Map<Format>
  charts: Y.Map<unknown>
  pivots: Y.Map<unknown>
  condFormats: Y.Map<unknown>
  validations: Y.Map<unknown>
  comments: Y.Map<unknown>
  slicers: Y.Map<unknown>
  names: Y.Map<unknown>
  sheetState: Y.Map<unknown>
  tails: Y.Map<number>
}

export function roots(doc: Y.Doc): Roots {
  return {
    meta: doc.getMap(ROOT.meta),
    sheets: doc.getArray(ROOT.sheets),
    sheetMeta: doc.getMap(ROOT.sheetMeta),
    rows: doc.getMap(ROOT.rows),
    cols: doc.getMap(ROOT.cols),
    inputs: doc.getMap(ROOT.inputs),
    formats: doc.getMap(ROOT.formats),
    rowFormats: doc.getMap(ROOT.rowFormats),
    colFormats: doc.getMap(ROOT.colFormats),
    charts: doc.getMap(ROOT.charts),
    pivots: doc.getMap(ROOT.pivots),
    condFormats: doc.getMap(ROOT.condFormats),
    validations: doc.getMap(ROOT.validations),
    comments: doc.getMap(ROOT.comments),
    slicers: doc.getMap(ROOT.slicers),
    names: doc.getMap(ROOT.names),
    sheetState: doc.getMap(ROOT.sheetState),
    tails: doc.getMap(ROOT.tails),
  }
}

export function initDoc(doc: Y.Doc): void {
  const { meta } = roots(doc)
  if (!meta.has('schemaVersion')) meta.set('schemaVersion', SCHEMA_VERSION)
}

export function isDocDayFirst(doc: Y.Doc): boolean {
  return roots(doc).meta.get(DATE_ORDER) === 'dmy'
}

export function setDateOrder(doc: Y.Doc, order: DateOrder, origin?: unknown): void {
  doc.transact(() => roots(doc).meta.set(DATE_ORDER, order), origin)
}

export function cellKey(sheetId: string, rowId: string, colId: string): string {
  return `${sheetId}:${rowId}:${colId}`
}

export function parseCellKey(
  key: string,
): { sheetId: string; rowId: string; colId: string } | null {
  const [sheetId, rowId, colId, extra] = key.split(':')
  if (!sheetId || !rowId || !colId || extra !== undefined) return null
  return { sheetId, rowId, colId }
}

export function lineKey(sheetId: string, id: string): string {
  return `${sheetId}:${id}`
}

export function parseLineKey(key: string): { sheetId: string; id: string } | null {
  const [sheetId, id, extra] = key.split(':')
  if (!sheetId || !id || extra !== undefined) return null
  return { sheetId, id }
}

export function stateKey(sheetId: string, store: string): string {
  return `${sheetId}:${store}`
}

export function parseStateKey(key: string): { sheetId: string; store: string } | null {
  const parts = parseLineKey(key)
  return parts && { sheetId: parts.sheetId, store: parts.id }
}

const ID_CHARS = 'abcdfghijklmnopqrstuvwxyz0123456789'

function randomId(): string {
  let id = ''
  while (id.length < 8) {
    for (const b of crypto.getRandomValues(new Uint8Array(8))) {
      if (b < 245 && id.length < 8) id += ID_CHARS[b % ID_CHARS.length]
    }
  }
  return id
}

export function addSheet(doc: Y.Doc, name: string, index?: number): string {
  const r = roots(doc)
  const sheetId = randomId()
  doc.transact(() => {
    r.sheets.insert(Math.min(index ?? r.sheets.length, r.sheets.length), [sheetId])
    r.sheetMeta.set(sheetId, { name })
    r.rows.set(sheetId, new Y.Array<string>())
    r.cols.set(sheetId, new Y.Array<string>())
  })
  return sheetId
}

export function removeSheet(doc: Y.Doc, sheetId: string): void {
  const r = roots(doc)
  const prefix = sheetId + ':'
  doc.transact(() => {
    const at = r.sheets.toArray().indexOf(sheetId)
    if (at >= 0) r.sheets.delete(at, 1)
    r.sheetMeta.delete(sheetId)
    r.rows.delete(sheetId)
    r.cols.delete(sheetId)
    for (const map of [r.inputs, r.formats, r.rowFormats, r.colFormats, r.sheetState, r.tails]) {
      for (const key of [...map.keys()]) if (key.startsWith(prefix)) map.delete(key)
    }
  })
}

export interface Axis {
  readonly length: number
  ids(): string[]
  idAt(pos: number): string | undefined
  posOf(id: string): number
  ensure(pos: number): string
  insert(pos: number, count: number): string[]
  remove(pos: number, count: number): string[]
  move(pos: number, count: number, delta: number): void
}

interface Index {
  ids: string[]
  pos: Map<string, number>
  extendedIn?: Y.Transaction
}

const indexes = new WeakMap<Y.Array<string>, Index>()
const watched = new WeakSet<Y.Doc>()

function watch(doc: Y.Doc): void {
  if (watched.has(doc)) return
  watched.add(doc)
  doc.on('beforeObserverCalls', (tr: Y.Transaction) => {
    for (const type of tr.changed.keys()) {
      if (!(type instanceof Y.Array)) continue
      const index = indexes.get(type)
      if (index?.extendedIn === tr) delete index.extendedIn
      else indexes.delete(type)
    }
  })
}

function indexOf(list: Y.Array<string>): Index {
  let index = indexes.get(list)
  if (!index) {
    const ids: string[] = []
    const pos = new Map<string, number>()
    for (const id of list.toArray()) {
      if (pos.has(id)) continue
      pos.set(id, ids.length)
      ids.push(id)
    }
    index = { ids, pos }
    indexes.set(list, index)
  }
  return index
}

const ROOT_TAIL = /^e(\d+)$/
const SUFFIX_TAIL = /^(.+)\.(\d+)$/
interface TailStartResult {
  base: string
  n: number
}

function tailStart(lastId: string | undefined): TailStartResult {
  if (lastId === undefined) return { base: 'e', n: 0 }
  const root = ROOT_TAIL.exec(lastId)
  if (root) return { base: 'e', n: Number(root[1]) }
  const suffixed = SUFFIX_TAIL.exec(lastId)
  if (suffixed) return { base: suffixed[1]!, n: Number(suffixed[2]) }
  return { base: lastId, n: 0 }
}

export function isTailId(id: string): boolean {
  return ROOT_TAIL.test(id) || SUFFIX_TAIL.test(id)
}

function tailId(base: string, n: number): string {
  return base === 'e' ? `e${n}` : `${base}.${n}`
}

function checkPos(pos: number, count = 1): void {
  if (!Number.isInteger(pos) || pos < 0 || !Number.isInteger(count) || count < 0) {
    throw new RangeError(`bad position ${pos} / count ${count}`)
  }
}

export function axis(doc: Y.Doc, sheetId: string, name: AxisName): Axis {
  const r = roots(doc)
  const list = r[name].get(sheetId)
  if (!list) throw new Error(`no ${name} list for sheet ${sheetId}`)
  watch(doc)
  const fresh = () => indexOf(list)
  const changed = () => indexes.delete(list)

  const api: Axis = {
    get length() {
      return fresh().ids.length
    },
    ids: () => [...fresh().ids],
    idAt: (pos) => fresh().ids[pos],
    posOf: (id) => fresh().pos.get(id) ?? -1,

    ensure(pos) {
      checkPos(pos)
      const index = fresh()
      const { ids, pos: at } = index
      const have = ids[pos]
      if (have !== undefined) return have
      const start = tailStart(ids[ids.length - 1])
      const tailsKey = `${sheetId}:${name}:${start.base}`
      let n = Math.max(start.n, r.tails.get(tailsKey) ?? 0)
      const added: string[] = []
      while (ids.length + added.length <= pos) {
        n++
        const id = tailId(start.base, n)
        if (!at.has(id)) added.push(id)
      }
      doc.transact((tr) => {
        list.push(added)
        r.tails.set(tailsKey, n)
        for (const id of added) {
          at.set(id, ids.length)
          ids.push(id)
        }
        index.extendedIn = tr
      })
      return added[added.length - 1]!
    },

    insert(pos, count) {
      checkPos(pos, count)
      const target = fresh().ids[pos]
      if (target === undefined || count === 0) return []
      const added = Array.from({ length: count }, randomId)
      list.insert(list.toArray().indexOf(target), added)
      changed()
      return added
    },

    remove(pos, count) {
      checkPos(pos, count)
      const gone = fresh().ids.slice(pos, pos + count)
      if (!gone.length) return []
      const goneSet = new Set(gone)
      const prefix = sheetId + ':'
      const lineFormats = name === 'rows' ? r.rowFormats : r.colFormats
      doc.transact(() => {
        const raw = list.toArray()
        for (let end = raw.length - 1; end >= 0; end--) {
          if (!goneSet.has(raw[end]!)) continue
          let start = end
          while (start > 0 && goneSet.has(raw[start - 1]!)) start--
          list.delete(start, end - start + 1)
          end = start
        }
        for (const map of [r.inputs, r.formats]) {
          for (const key of [...map.keys()]) {
            if (!key.startsWith(prefix)) continue
            const cell = parseCellKey(key)
            if (cell && goneSet.has(name === 'rows' ? cell.rowId : cell.colId)) map.delete(key)
          }
        }
        for (const id of gone) lineFormats.delete(lineKey(sheetId, id))
      })
      changed()
      return gone
    },

    move(pos, count, delta) {
      checkPos(pos, count)
      checkPos(pos + delta)
      if (count === 0 || delta === 0) return
      doc.transact(() => {
        api.ensure(Math.max(pos, pos + delta) + count - 1)
        const ids = fresh().ids
        const block = ids.slice(pos, pos + count)
        const rest = [...ids.slice(0, pos), ...ids.slice(pos + count)]
        const before = rest[pos + delta]
        const moving = new Set(block)
        const raw = list.toArray()
        for (let i = raw.length - 1; i >= 0; i--) if (moving.has(raw[i]!)) list.delete(i, 1)
        list.insert(before === undefined ? list.length : list.toArray().indexOf(before), block)
      })
      changed()
    },
  }
  return api
}
