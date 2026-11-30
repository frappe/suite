import * as Y from 'yjs'

import type { Glue } from './glue'
import { isTailId, parseCellKey, parseLineKey, parseStateKey, roots, type AxisName } from './schema'
import {
  readSavedSelection,
  selectionFromIds,
  selectionToIds,
  type SavedSelection,
  type Selection,
} from './selection'

export type { Selection }

interface UndoResult {
  done: boolean
  refused?: 'edited' | 'partial'
  selection?: Selection | null
}

export interface Undo {
  undo(): Promise<UndoResult>
  redo(): Promise<UndoResult>
  canUndo(): boolean
  canRedo(): boolean
  onChange(cb: () => void): () => void
  stop(): void
}

export interface UndoOptions {
  doc: Y.Doc
  glue: Glue
  getSelection?: () => Selection | null
  maxSteps?: number
}

const SELECTION = 'selection'

type StackItem = Y.UndoManager['undoStack'][number]
type DeleteSet = StackItem['deletions']
type EntryMap = { _map: Map<string, Y.Item> }

const CELL_MAPS = ['inputs', 'formats', 'comments', 'validations'] as const
const LINE_MAPS = ['rowFormats', 'colFormats'] as const
const ITEM_MAPS = ['condFormats', 'slicers'] as const

interface Step {
  lines: Map<string, Set<string>>
  sheets: Set<string>
  listChange: boolean
  keys: { map: EntryMap; key: string }[]
}

export function createUndo({ doc, glue, getSelection, maxSteps = 100 }: UndoOptions): Undo {
  const r = roots(doc)
  const scope = Object.entries(r)
    .filter(([name]) => name !== 'meta' && name !== 'tails')
    .map(([, type]) => type)
  const scopeSet = new Set<unknown>(scope)

  const um = new Y.UndoManager(scope, {
    trackedOrigins: new Set([glue.localOrigin]),
    captureTimeout: 0,
    deleteFilter: (item) => !isGrowth(item),
  })

  const listeners = new Set<() => void>()
  const changed = () => {
    for (const cb of listeners) cb()
  }

  let carry: SavedSelection | null | undefined

  um.on('stack-item-added', ({ stackItem, type }) => {
    stackItem.meta.set(SELECTION, carry !== undefined ? carry : saveSelection())
    if (type === 'undo' && um.undoStack.length > maxSteps) um.undoStack.shift()
    changed()
  })
  um.on('stack-item-popped', changed)
  um.on('stack-cleared', changed)

  function listOf(item: Y.Item): { sheetId: string; name: AxisName } | null {
    const parent = item.parent
    if (!(parent instanceof Y.Array)) return null
    const owner = parent._item
    if (!owner || typeof owner.parentSub !== 'string') return null
    if (owner.parent === r.rows) return { sheetId: owner.parentSub, name: 'rows' }
    if (owner.parent === r.cols) return { sheetId: owner.parentSub, name: 'cols' }
    return null
  }

  function isGrowth(item: Y.Item): boolean {
    return !!listOf(item) && item.content.getContent().every((id) => isTailId(String(id)))
  }

  function readStep(stackItem: StackItem): Step {
    const step: Step = { lines: new Map(), sheets: new Set(), listChange: false, keys: [] }
    const seen = new Set<string>()
    const visit = (inserted: boolean) => (struct: Y.Item | Y.GC) => {
      if (!(struct instanceof Y.Item)) return
      const parent = struct.parent
      if (struct.parentSub !== null && scopeSet.has(parent) && parent instanceof Y.AbstractType) {
        const id = `${rootName(parent)}\u0000${struct.parentSub}`
        if (!seen.has(id)) {
          seen.add(id)
          step.keys.push({ map: parent, key: struct.parentSub })
        }
        return
      }
      if (parent === r.sheets) {
        step.listChange = true
        if (inserted) for (const id of struct.content.getContent()) step.sheets.add(String(id))
        return
      }
      const list = listOf(struct)
      if (!list || isGrowth(struct)) return
      step.listChange = true
      if (!inserted) return
      if (!step.lines.has(list.sheetId)) step.lines.set(list.sheetId, new Set())
      for (const id of struct.content.getContent()) step.lines.get(list.sheetId)!.add(String(id))
    }
    doc.transact((tr) => {
      Y.iterateDeletedStructs(tr, stackItem.insertions, visit(true))
      Y.iterateDeletedStructs(tr, stackItem.deletions, visit(false))
    })
    return step
  }

  const nameOfRoot = new Map<unknown, string>(Object.entries(r).map(([n, t]) => [t, n]))
  const rootName = (type: unknown) => nameOfRoot.get(type) ?? ''

  function byOther(map: EntryMap, key: string): boolean {
    const item = map._map.get(key)
    return !!item && !item.deleted && item.id.client !== doc.clientID
  }

  function othersOnInserted(step: Step): boolean {
    if (!step.lines.size && !step.sheets.size) return false
    const onLine = (sheetId: string, id: string) =>
      step.sheets.has(sheetId) || !!step.lines.get(sheetId)?.has(id)
    for (const name of CELL_MAPS) {
      for (const key of r[name].keys()) {
        const k = parseCellKey(key)
        if (
          k &&
          (onLine(k.sheetId, k.rowId) || onLine(k.sheetId, k.colId)) &&
          byOther(r[name], key)
        )
          return true
      }
    }
    for (const name of LINE_MAPS) {
      for (const key of r[name].keys()) {
        const k = parseLineKey(key)
        if (k && onLine(k.sheetId, k.id) && byOther(r[name], key)) return true
      }
    }
    if (!step.sheets.size) return false
    for (const sheetId of step.sheets) if (byOther(r.sheetMeta, sheetId)) return true
    for (const key of r.sheetState.keys()) {
      const k = parseStateKey(key)
      if (k && step.sheets.has(k.sheetId) && byOther(r.sheetState, key)) return true
    }
    for (const name of ITEM_MAPS) {
      for (const [key, value] of r[name].entries()) {
        const sheet =
          value && typeof value === 'object' && 'sheet' in value && typeof value.sheet === 'string'
            ? value.sheet
            : undefined
        if (sheet && step.sheets.has(sheet) && byOther(r[name], key)) return true
      }
    }
    return false
  }

  function changedByOthers(step: Step, deletions: DeleteSet): number {
    let n = 0
    for (const { map, key } of step.keys) {
      const item = map._map.get(key)
      if (!item) continue
      if (item.deleted ? !Y.isDeleted(deletions, item.lastId) : item.id.client !== doc.clientID) n++
    }
    return n
  }

  const saveSelection = () => selectionToIds(doc, getSelection?.() ?? null)
  const resolveSelection = (saved: SavedSelection | null | undefined) =>
    selectionFromIds(doc, saved)

  let chain: Promise<unknown> = Promise.resolve()

  function run(which: 'undo' | 'redo'): Promise<UndoResult> {
    const next = chain.then(() => step(which))
    chain = next.catch(() => {})
    return next
  }

  async function step(which: 'undo' | 'redo'): Promise<UndoResult> {
    await glue.commit()
    await glue.settled()
    const stack = which === 'undo' ? um.undoStack : um.redoStack
    const top = stack[stack.length - 1]
    if (!top) return { done: false }
    const rawSelection: unknown = top.meta.get(SELECTION)
    const saved = rawSelection === undefined ? undefined : readSavedSelection(rawSelection)
    const info = readStep(top)
    const blocked = changedByOthers(info, top.deletions)
    if (
      othersOnInserted(info) ||
      (blocked > 0 && blocked === info.keys.length && !info.listChange)
    ) {
      stack.pop()
      changed()
      return { done: false, refused: 'edited' }
    }
    const older = stack.splice(0, stack.length - 1)
    carry = saved
    let done: boolean
    try {
      done = (which === 'undo' ? um.undo() : um.redo()) !== null
    } finally {
      carry = undefined
      stack.unshift(...older)
      changed()
    }
    await glue.settled()
    if (!done) return { done, refused: 'edited' }
    return {
      done,
      ...(blocked > 0 && { refused: 'partial' as const }),
      selection: resolveSelection(saved),
    }
  }

  return {
    undo: () => run('undo'),
    redo: () => run('redo'),
    canUndo: () => um.undoStack.length > 0,
    canRedo: () => um.redoStack.length > 0,
    onChange(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    stop() {
      listeners.clear()
      um.destroy()
    },
  }
}
