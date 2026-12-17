import * as Y from 'yjs'

import type { WorkbookClient } from '../core/client'
import { validateCommand, type CellRange, type NonBatchCommand } from '../core/commands'
import type { SheetCell } from '../engine/types'
import type { GlueStores } from '../sync/editor/glueStores'
import {
  buildWorkbookFromDoc,
  glueBatch,
  glueCommand,
  putInput,
  readSheetFormulas,
  readSheetInputs,
  writeWorkbookToDoc,
  type CellInput,
} from './load'
import {
  addSheet,
  axis,
  cellKey,
  parseCellKey,
  parseLineKey,
  removeSheet,
  roots,
  type AxisName,
} from './schema'
import {
  docSheets,
  pivotOutput,
  readEntries,
  restoreStores,
  STORE_NAMES,
  storesOfRoot,
  writeStores,
  type SheetRef,
  type StoreName,
} from './stores'

export interface RemoteChange {
  cells: boolean
  sheets: boolean
  stores: StoreName[]
  changedCells?: SheetCell[]
}

export interface CachedStart {
  engine: Uint8Array
  catchUp: Uint8Array | null
}

export interface Loaded {
  fromCache: boolean
  engine: Promise<Uint8Array> | null
}

export interface LoadOptions {
  from?: CachedStart | null
  snapshot?: boolean
}

export interface Glue {
  readonly localOrigin: object
  readonly remoteOrigin: object
  load(options?: LoadOptions): Promise<Loaded>
  dispatch(cmd: unknown): void
  localOnly<T>(fn: () => T): T
  commit(): Promise<void>
  receive(update: Uint8Array): void
  settled(): Promise<void>
  onRemote(cb: (change: RemoteChange) => void): () => void
  stop(): void
}

export interface GlueOptions {
  doc: Y.Doc
  client: WorkbookClient
  stores: GlueStores
}

interface Lists {
  rows: string[]
  cols: string[]
}

interface Mirror {
  sheets: SheetRef[]
  lists: Map<string, Lists>
}

interface Reads {
  created: Map<string, CellInput[]>
  formulas: Map<string, CellInput[]> | null
}

const STRUCTURAL = new Set([
  'insertRows',
  'deleteRows',
  'insertColumns',
  'deleteColumns',
  'moveRows',
  'moveColumns',
  'renameSheet',
  'deleteSheet',
])

const CLEAR_BY_POSITION = 4096

const NUMBER_CHARS = /^[^='a-df-z]*$/i
function isLongNumber(input: string): boolean {
  if (input.length <= 15 || !NUMBER_CHARS.test(input)) return false
  return input.replace(/\D/g, '').length > 15
}

type SheetRoot = ReturnType<typeof roots>[keyof ReturnType<typeof roots>]

const touchedIn = (tr: Y.Transaction, type: SheetRoot) => {
  for (const changed of tr.changed.keys()) if (changed === type) return true
  return false
}
const changedKeys = (tr: Y.Transaction, type: SheetRoot): Iterable<string | null> => {
  for (const [changed, keys] of tr.changed) if (changed === type) return keys
  return []
}

const renameTmp = (sheetId: string) => `~glue~${sheetId}`

export function createGlue({ doc, client, stores }: GlueOptions): Glue {
  const localOrigin = { glue: 'local' }
  const remoteOrigin = { glue: 'remote' }
  const r = roots(doc)
  const rootName = new Map<unknown, string>(Object.entries(r).map(([name, type]) => [type, name]))

  let pending: NonBatchCommand[] = []
  let localOnlyDepth = 0
  let committing = false
  let chain: Promise<void> = Promise.resolve()
  const held: Uint8Array[] = []
  let mirror: Mirror = { sheets: [], lists: new Map() }
  let loaded = false
  let loading = false
  let catchingUp = false
  let stopped = false
  const listeners = new Set<(change: RemoteChange) => void>()
  const warned = new Set<string>()

  const synced = new Map<StoreName, string>()
  const fingerprint = (s: StoreName) => JSON.stringify(stores[s]?.snapshot() ?? null)
  function markSynced(names: readonly StoreName[]): void {
    for (const s of names) if (stores[s]) synced.set(s, fingerprint(s))
  }
  function changedStores(all: boolean): GlueStores {
    const out: GlueStores = {}
    for (const s of STORE_NAMES) {
      if (stores[s] && (all || fingerprint(s) !== synced.get(s)))
        Object.assign(out, { [s]: stores[s] })
    }
    return out
  }

  function readMirror(tr?: Y.Transaction): Mirror {
    const sheets = docSheets(doc)
    const lists = new Map<string, Lists>()
    for (const s of sheets) {
      const old = mirror.lists.get(s.id)
      const list = (name: AxisName) => {
        const y = r[name].get(s.id)
        const same = old && tr && y && !touchedIn(tr, y) && !touchedIn(tr, r[name])
        return same ? old[name] : axis(doc, s.id, name).ids()
      }
      lists.set(s.id, { rows: list('rows'), cols: list('cols') })
    }
    return { sheets, lists }
  }

  async function restoreEngine(bytes: Uint8Array): Promise<boolean> {
    try {
      await client.restore(bytes, { dropDefinedNames: true })
      return true
    } catch {
      return false
    }
  }

  async function catchUp(from: CachedStart, snapshot: boolean): Promise<Loaded | null> {
    const blank = client.snapshot()
    blank.catch(() => {})
    if (!(await restoreEngine(from.engine))) return null
    mirror = readMirror()
    loaded = true
    let failed = false
    const off = client.onCommandError(() => (failed = true))
    let engine: Promise<Uint8Array> | null = null
    try {
      try {
        catchingUp = true
        if (from.catchUp) Y.applyUpdate(doc, from.catchUp, remoteOrigin)
      } finally {
        catchingUp = false
      }
      if (snapshot && from.catchUp) engine = client.snapshot()
      await client.idle()
    } catch {
      failed = true
    } finally {
      off()
    }
    if (!failed) {
      restoreStores(stores, readEntries(doc, docSheets(doc)))
      return { fromCache: true, engine }
    }
    loaded = false
    engine?.catch(() => {})
    await client.restore(await blank)
    return null
  }

  async function load({ from = null, snapshot = false }: LoadOptions = {}): Promise<Loaded> {
    loading = true
    let result: Loaded
    try {
      const cached = from && docSheets(doc).length ? await catchUp(from, snapshot) : null
      result = cached ?? (await build(from, snapshot))
    } finally {
      loading = false
    }
    mirror = readMirror()
    markSynced(STORE_NAMES)
    loaded = true
    flushHeld()
    return result
  }

  async function build(from: CachedStart | null, snapshot: boolean): Promise<Loaded> {
    let engine: Promise<Uint8Array> | null = null
    if (from?.catchUp) Y.applyUpdate(doc, from.catchUp, remoteOrigin)
    if (docSheets(doc).length) {
      const building = buildWorkbookFromDoc(doc, client, stores)
      if (snapshot) engine = client.snapshot()
      await building
    } else {
      await client.idle()
      await writeWorkbookToDoc(doc, client, stores, { origin: localOrigin })
    }
    return { fromCache: false, engine }
  }

  function dispatch(cmd: unknown): void {
    const c = validateCommand(cmd)
    client.dispatch(c)
    if (localOnlyDepth) return
    if (c.type === 'batch') pending.push(...c.payload.commands)
    else pending.push(c)
  }

  function localOnly<T>(fn: () => T): T {
    localOnlyDepth++
    try {
      return fn()
    } finally {
      localOnlyDepth--
    }
  }

  function commit(): Promise<void> {
    const run = chain.then(commitNow)
    chain = run.catch(() => {})
    return run
  }

  async function commitNow(): Promise<void> {
    if (stopped) return
    committing = true
    try {
      const commands: NonBatchCommand[] = []
      let reads: Reads
      do {
        commands.push(...pending)
        pending = []
        reads = await readsFor(commands)
      } while (pending.length)
      doc.transact(() => writeLocal(commands, reads), localOrigin)
      mirror = readMirror()
      markSynced(STORE_NAMES)
      if (reads.formulas) retypeLongNumbers()
    } finally {
      committing = false
      flushHeld()
    }
  }

  function retypeLongNumbers(): void {
    const nameOf = new Map(mirror.sheets.map((s) => [s.id, s.name]))
    const commands: NonBatchCommand[] = []
    for (const [key, input] of r.inputs.entries()) {
      const place = isLongNumber(input) ? placeOf(key, nameOf) : null
      if (place) commands.push(glueCommand('setInput', { ...place, input }))
    }
    if (commands.length) client.dispatch(glueBatch(commands))
  }

  function placeOf(key: string, nameOf: ReadonlyMap<string, string>) {
    const k = parseCellKey(key)
    const sheet = k ? nameOf.get(k.sheetId) : undefined
    if (!k || sheet === undefined) return null
    const row = axis(doc, k.sheetId, 'rows').posOf(k.rowId) + 1
    const col = axis(doc, k.sheetId, 'cols').posOf(k.colId) + 1
    return row && col ? { sheet, row, col } : null
  }

  function createdNames(commands: NonBatchCommand[]): string[] {
    const names: string[] = []
    for (const c of commands) {
      const p: { sheet?: string; name?: string } = c.payload
      if ((c.type === 'addSheet' || c.type === 'duplicateSheet') && p.name) names.push(p.name)
      if (c.type === 'renameSheet' && p.name) {
        const at = names.indexOf(p.sheet ?? '')
        if (at >= 0) names[at] = p.name
      }
      if (c.type === 'deleteSheet') {
        const at = names.indexOf(p.sheet ?? '')
        if (at >= 0) names.splice(at, 1)
      }
    }
    return names
  }

  async function readsFor(commands: NonBatchCommand[]): Promise<Reads> {
    await client.idle()
    const sheets = new Set(client.sheets)
    const created = new Map<string, CellInput[]>()
    for (const name of createdNames(commands))
      if (sheets.has(name)) created.set(name, await readSheetInputs(client, name))
    let formulas: Reads['formulas'] = null
    if (commands.some((c) => STRUCTURAL.has(c.type))) {
      formulas = new Map()
      for (const name of client.sheets) formulas.set(name, await readSheetFormulas(client, name))
    }
    return { created, formulas }
  }

  function sheetIdOf(name: string): string | undefined {
    return docSheets(doc).find((s) => s.name === name)?.id
  }

  function writeLocal(commands: NonBatchCommand[], reads: Reads): void {
    for (const c of commands) writeCommand(c)
    const sheets = docSheets(doc)
    const idOf = new Map(sheets.map((s) => [s.name, s.id]))
    const derived = pivotOutput(stores)
    for (const [name, cells] of reads.created) {
      const sheetId = idOf.get(name)
      if (!sheetId) continue
      for (const cell of cells)
        if (!derived?.(name, cell.row - 1, cell.col - 1)) putInput(doc, sheetId, cell)
    }
    for (const [name, cells] of reads.formulas ?? []) {
      const sheetId = idOf.get(name)
      if (sheetId) for (const cell of cells) putInput(doc, sheetId, cell)
    }
    reconcileSheetOrder()
    const moved = commands.some((c) => STRUCTURAL.has(c.type))
    writeStores(doc, changedStores(moved), docSheets(doc), pivotOutput(stores))
  }

  function writeCommand(c: NonBatchCommand): void {
    switch (c.type) {
      case 'setDefinedName':
      case 'deleteDefinedName':
        return
      case 'setRangeStyle':
      case 'setColumnsWidth':
      case 'setRowsHeight':
      case 'setFrozen':
        if (!warned.has(c.type)) console.warn('[sheets] collab: not synced:', c.type)
        warned.add(c.type)
        return
      case 'addSheet':
      case 'duplicateSheet':
        if (c.payload.name && sheetIdOf(c.payload.name) === undefined) addSheet(doc, c.payload.name)
        return
      case 'renameSheet': {
        const id = sheetIdOf(c.payload.sheet)
        const meta = id && r.sheetMeta.get(id)
        if (id && meta) r.sheetMeta.set(id, { ...meta, name: c.payload.name })
        return
      }
      case 'deleteSheet': {
        const id = sheetIdOf(c.payload.sheet)
        if (id) removeSheet(doc, id)
        return
      }
      case 'moveSheet':
        return
    }
    const sheetId = sheetIdOf(c.payload.sheet)
    if (sheetId === undefined) return
    switch (c.type) {
      case 'setInput':
      case 'setArrayFormula': {
        const { row, col, input } = c.payload
        if (input === '') clearRange(sheetId, { r1: row, c1: col, r2: row, c2: col })
        else putInput(doc, sheetId, { row, col, input })
        return
      }
      case 'clearContents':
        clearRange(sheetId, c.payload.range)
        return
      case 'insertRows':
        axis(doc, sheetId, 'rows').insert(c.payload.row - 1, c.payload.count)
        return
      case 'insertColumns':
        axis(doc, sheetId, 'cols').insert(c.payload.col - 1, c.payload.count)
        return
      case 'deleteRows':
        axis(doc, sheetId, 'rows').remove(c.payload.row - 1, c.payload.count)
        return
      case 'deleteColumns':
        axis(doc, sheetId, 'cols').remove(c.payload.col - 1, c.payload.count)
        return
      case 'moveRows':
        axis(doc, sheetId, 'rows').move(c.payload.row - 1, c.payload.count, c.payload.delta)
        return
      case 'moveColumns':
        axis(doc, sheetId, 'cols').move(c.payload.col - 1, c.payload.count, c.payload.delta)
        return
    }
  }

  function clearRange(sheetId: string, range: CellRange): void {
    const rows = axis(doc, sheetId, 'rows')
    const cols = axis(doc, sheetId, 'cols')
    const area = (range.r2 - range.r1 + 1) * (range.c2 - range.c1 + 1)
    if (area <= CLEAR_BY_POSITION) {
      for (let row = range.r1; row <= range.r2; row++) {
        const rowId = rows.idAt(row - 1)
        if (rowId === undefined) break
        for (let col = range.c1; col <= range.c2; col++) {
          const colId = cols.idAt(col - 1)
          if (colId === undefined) break
          r.inputs.delete(cellKey(sheetId, rowId, colId))
        }
      }
      return
    }
    for (const key of [...r.inputs.keys()]) {
      const k = parseCellKey(key)
      if (k?.sheetId !== sheetId) continue
      const row = rows.posOf(k.rowId) + 1
      const col = cols.posOf(k.colId) + 1
      if (row >= range.r1 && row <= range.r2 && col >= range.c1 && col <= range.c2)
        r.inputs.delete(key)
    }
  }

  function reconcileSheetOrder(): void {
    const want = client.sheets
    for (const name of want) if (sheetIdOf(name) === undefined) addSheet(doc, name)
    const ids = want.map((name) => sheetIdOf(name)).filter((id): id is string => !!id)
    if (
      ids.join() ===
      docSheets(doc)
        .map((s) => s.id)
        .join()
    )
      return
    const moving = new Set(ids)
    const raw = r.sheets.toArray()
    for (let i = raw.length - 1; i >= 0; i--) if (moving.has(raw[i]!)) r.sheets.delete(i, 1)
    r.sheets.push(ids)
  }

  function receive(update: Uint8Array): void {
    if (stopped) return
    if (!loaded || loading || committing || pending.length) held.push(update)
    else Y.applyUpdate(doc, update, remoteOrigin)
  }

  function flushHeld(): void {
    while (held.length && loaded && !loading && !pending.length && !committing && !stopped)
      Y.applyUpdate(doc, held.shift()!, remoteOrigin)
  }

  function onAfterTransaction(tr: Y.Transaction): void {
    if (!loaded || stopped || tr.origin === localOrigin || tr.changed.size === 0) return
    applyRemote(tr, catchingUp)
  }

  function applyRemote(tr: Y.Transaction, fresh: boolean): void {
    const before = mirror
    const after = readMirror(tr)
    const commands: NonBatchCommand[] = []
    const sheetsChanged = sheetCommands(before, after, commands)
    let structural = sheetsChanged
    const appeared = new Map<string, Set<string>>()
    for (const s of after.sheets) {
      const old = before.lists.get(s.id)
      const now = after.lists.get(s.id)!
      if (!old) continue
      for (const name of ['rows', 'cols'] as const) {
        if (old[name] === now[name]) continue
        structural = axisCommands(s.name, name, old[name], now[name], commands) || structural
        const had = new Set(old[name])
        for (const id of now[name]) {
          if (had.has(id)) continue
          if (!appeared.has(s.id)) appeared.set(s.id, new Set())
          appeared.get(s.id)!.add(id)
        }
      }
    }
    const onAppeared = (k: { sheetId: string; rowId: string; colId: string } | null) =>
      !!k &&
      !!appeared.get(k.sheetId) &&
      (appeared.get(k.sheetId)!.has(k.rowId) || appeared.get(k.sheetId)!.has(k.colId))

    const keys = new Set<string>()
    for (const key of changedKeys(tr, r.inputs)) if (key) keys.add(key)
    const edited = fresh ? new Set(keys) : null
    const added = new Set(after.sheets.filter((s) => !before.lists.has(s.id)).map((s) => s.id))
    if (structural || added.size || appeared.size) {
      for (const [key, input] of r.inputs.entries()) {
        const k = parseCellKey(key)
        if (!k) continue
        if (
          added.has(k.sheetId) ||
          (structural && (input.startsWith('=') || isLongNumber(input))) ||
          onAppeared(k)
        )
          keys.add(key)
      }
    }
    const nameOf = new Map(after.sheets.map((s) => [s.id, s.name]))
    for (const key of keys) {
      const place = placeOf(key, nameOf)
      if (!place) continue
      const { sheet, row, col } = place
      const input = r.inputs.get(key)
      const range = { r1: row, c1: col, r2: row, c2: col }
      if (edited?.has(key) || (fresh && onAppeared(parseCellKey(key))))
        commands.push(glueCommand('setRangeStyle', { sheet, range, style: { num_fmt: 'general' } }))
      commands.push(
        input
          ? glueCommand('setInput', { sheet, row, col, input })
          : glueCommand('clearContents', { sheet, range }),
      )
    }
    if (commands.length === 1) client.dispatch(commands[0])
    else if (commands.length > 1) client.dispatch(glueBatch(commands))

    const touched = new Set<StoreName>()
    if (structural) for (const s of STORE_NAMES) touched.add(s)
    for (const type of tr.changed.keys()) {
      for (const s of storesOfRoot(rootName.get(type) ?? '')) touched.add(s)
    }
    if (appeared.size) {
      for (const [root, map] of [
        ['formats', r.formats],
        ['comments', r.comments],
        ['validations', r.validations],
      ] as const) {
        for (const key of map.keys()) {
          if (!onAppeared(parseCellKey(key))) continue
          for (const s of storesOfRoot(root)) touched.add(s)
          break
        }
      }
      for (const [root, map] of [
        ['rowFormats', r.rowFormats],
        ['colFormats', r.colFormats],
      ] as const) {
        for (const key of map.keys()) {
          const k = parseLineKey(key)
          if (!k || !appeared.get(k.sheetId)?.has(k.id)) continue
          for (const s of storesOfRoot(root)) touched.add(s)
          break
        }
      }
    }
    const restored = STORE_NAMES.filter((s) => touched.has(s) && stores[s])
    if (restored.length) {
      restoreStores(stores, readEntries(doc, after.sheets), new Set(restored))
      markSynced(restored)
    }

    mirror = after
    const change = { cells: commands.length > 0, sheets: sheetsChanged, stores: restored }
    for (const cb of listeners) cb(change)
  }

  function sheetCommands(before: Mirror, after: Mirror, out: NonBatchCommand[]): boolean {
    const want = new Map(after.sheets.map((s) => [s.id, s.name]))
    const had = new Set(before.sheets.map((s) => s.id))
    const order: SheetRef[] = []
    const start = out.length
    for (const s of before.sheets) {
      if (want.has(s.id)) order.push({ ...s })
      else out.push(glueCommand('deleteSheet', { sheet: s.name }))
    }
    const renamed = order.filter((s) => want.get(s.id) !== s.name)
    for (const s of renamed)
      out.push(glueCommand('renameSheet', { sheet: s.name, name: renameTmp(s.id) }))
    for (const s of renamed) {
      s.name = want.get(s.id)!
      out.push(glueCommand('renameSheet', { sheet: renameTmp(s.id), name: s.name }))
    }
    for (const s of after.sheets) {
      if (had.has(s.id)) continue
      out.push(glueCommand('addSheet', { name: s.name }))
      order.push({ ...s })
    }
    after.sheets.forEach((s, i) => {
      if (order[i]?.id === s.id) return
      const j = order.findIndex((o) => o.id === s.id)
      out.push(glueCommand('moveSheet', { sheet: s.name, index: i }))
      order.splice(i, 0, ...order.splice(j, 1))
    })
    return out.length > start
  }

  function axisCommands(
    sheet: string,
    name: AxisName,
    old: string[],
    now: string[],
    out: NonBatchCommand[],
  ): boolean {
    const rows = name === 'rows'
    const del = (at: number, count: number) =>
      rows
        ? glueCommand('deleteRows', { sheet, row: at + 1, count })
        : glueCommand('deleteColumns', { sheet, col: at + 1, count })
    const ins = (at: number, count: number) =>
      rows
        ? glueCommand('insertRows', { sheet, row: at + 1, count })
        : glueCommand('insertColumns', { sheet, col: at + 1, count })
    const move = (at: number, count: number, delta: number) =>
      rows
        ? glueCommand('moveRows', { sheet, row: at + 1, count, delta })
        : glueCommand('moveColumns', { sheet, col: at + 1, count, delta })
    const start = out.length
    const keep = new Set(now)
    const had = new Set(old)
    const cur = [...old]
    for (let i = cur.length - 1; i >= 0; i--) {
      if (keep.has(cur[i]!)) continue
      let j = i
      while (j > 0 && !keep.has(cur[j - 1]!)) j--
      out.push(del(j, i - j + 1))
      cur.splice(j, i - j + 1)
      i = j
    }
    const target = now.filter((id) => had.has(id))
    for (let i = 0; i < target.length; i++) {
      if (cur[i] === target[i]) continue
      const j = cur.indexOf(target[i]!, i)
      let n = 1
      while (i + n < target.length && cur[j + n] === target[i + n]) n++
      out.push(move(j, n, i - j))
      cur.splice(i, 0, ...cur.splice(j, n))
    }
    for (let i = 0; i < now.length && i < cur.length; i++) {
      if (cur[i] === now[i]) continue
      let n = 1
      while (i + n < now.length && !had.has(now[i + n]!)) n++
      out.push(ins(i, n))
      cur.splice(i, 0, ...now.slice(i, i + n))
      i += n - 1
    }
    return out.length > start
  }

  async function settled(): Promise<void> {
    await chain
    await client.idle()
  }

  function onRemote(cb: (change: RemoteChange) => void): () => void {
    listeners.add(cb)
    return () => listeners.delete(cb)
  }

  function stop(): void {
    stopped = true
    doc.off('afterTransaction', onAfterTransaction)
    listeners.clear()
  }

  doc.on('afterTransaction', onAfterTransaction)

  return {
    localOrigin,
    remoteOrigin,
    load,
    dispatch,
    localOnly,
    commit,
    receive,
    settled,
    onRemote,
    stop,
  }
}
