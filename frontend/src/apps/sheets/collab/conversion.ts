import * as Y from 'yjs'

import { createWorkbookClient, type WorkbookClient } from '../core/client'
import { dateOrderIn, valueFromDayFirst } from '../core/date-order'
import { base64ToBytes } from '../core/snapshot-codec'
import { createWorkerHost } from '../core/worker'
import { createChartEngine } from '../engine/charts'
import { createCommentsEngine } from '../engine/comments'
import { createCondFormatEngine } from '../engine/cond-format'
import { createFormatsEngine } from '../engine/formats'
import { createMergeEngine } from '../engine/merge'
import { createNamedRanges } from '../engine/named-ranges'
import { createPivotEngine } from '../engine/pivot'
import { createProtectionEngine } from '../engine/protection'
import { createSlicerEngine } from '../engine/slicers'
import { createValidationEngine } from '../engine/validation'
import { applyLegacyPlan, planLegacySheet } from '../utils/legacy-sheet'
import { unpackSheet } from '../utils/sheet-codec'
import { docToHtml } from './html'
import { writeWorkbookToDoc } from './load'
import { setDateOrder } from './schema'

type Dropped =
  | { kind: 'renamed-sheet'; from: string; to: string }
  | { kind: 'skipped-cells'; count: number }
  | { kind: 'name-not-a-key'; name: string }

export const OPEN_KEY = /^[A-Za-z0-9_.:-]{1,128}$/

export type ConverterAnswer =
  | {
      kind: 'converted'
      state: Uint8Array
      from: 'yjs'
      dropped: Dropped[]
      anchors: Record<string, never>
      threads: never[]
      html: string
    }
  | { kind: 'failed'; reason: 'too_large' | 'check' }

export function inProcessClient(bytes: Uint8Array | null): Promise<WorkbookClient> {
  const host = createWorkerHost()
  interface InProcessPort {
    onmessage: ((event: { data: unknown }) => void) | null
    postMessage(message: unknown): void
  }
  const port: InProcessPort = {
    onmessage: null,
    postMessage(message: unknown) {
      setTimeout(() => port.onmessage?.({ data: host.handle(structuredClone(message)) }), 0)
    },
  }
  return createWorkbookClient({ port, snapshotBytes: bytes })
}
interface HeldResult {
  snapshot(): Record<string, unknown>
  restore(v: Record<string, unknown>): void
}

function held(): HeldResult {
  let value: Record<string, unknown> = {}
  return { snapshot: () => structuredClone(value), restore: (v) => (value = v) }
}

function sideStores() {
  return {
    formats: createFormatsEngine(),
    comments: createCommentsEngine(),
    validation: createValidationEngine(),
    merge: createMergeEngine(),
    protection: createProtectionEngine(),
    sortFilter: held(),
    view: held(),
    condFormat: createCondFormatEngine(),
    slicers: createSlicerEngine(),
    charts: createChartEngine(),
    pivot: createPivotEngine(),
    namedRanges: createNamedRanges(),
  }
}

type Saved = Record<string, unknown>

function isUnreadableDevelop(sheet: unknown): boolean {
  if (sheet == null) return false
  const snap = unpackSheet(sheet)
  return !isPlainObject(snap) || !snap.sheets || typeof snap.sheets !== 'object'
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFlatView(view: Record<string, unknown>): boolean {
  return 'colW' in view || 'rowH' in view || 'freezeRows' in view
}

function renameKeys(snap: unknown, renamed: Record<string, string>): Record<string, unknown> {
  if (snap == null) return {}
  if (!isPlainObject(snap)) throw new Error('Saved per-sheet state must be a map')
  return Object.fromEntries(Object.entries(snap).map(([k, v]) => [renamed[k] ?? k, v]))
}

export async function convertSheetsData(
  sheetsData: string | null,
  maxState: number,
): Promise<ConverterAnswer> {
  let saved: Saved
  try {
    const parsed: unknown = JSON.parse(sheetsData || '{}')
    if (!isPlainObject(parsed)) return { kind: 'failed', reason: 'check' }
    saved = parsed
  } catch {
    return { kind: 'failed', reason: 'check' }
  }
  if (!saved || typeof saved !== 'object' || '_z' in saved || isUnreadableDevelop(saved.sheet)) {
    return { kind: 'failed', reason: 'check' }
  }

  let engine: Uint8Array | null
  let client: WorkbookClient
  try {
    engine = typeof saved.engine === 'string' ? base64ToBytes(saved.engine) : null
    client = await inProcessClient(engine)
  } catch {
    return { kind: 'failed', reason: 'check' }
  }
  try {
    const dropped: Dropped[] = []
    const order = typeof saved.time_zone === 'string' ? dateOrderIn(saved.time_zone) : 'mdy'
    const plan = engine
      ? null
      : planLegacySheet(saved.sheet, order === 'dmy' ? valueFromDayFirst : undefined)
    const renamed = plan?.renamed ?? {}
    if (plan) {
      if (!(await applyLegacyPlan(client, plan)).ok) return { kind: 'failed', reason: 'check' }
      for (const [from, to] of Object.entries(renamed))
        dropped.push({ kind: 'renamed-sheet', from, to })
      if (plan.skipped) dropped.push({ kind: 'skipped-cells', count: plan.skipped })
    }
    await client.idle()

    const stores = sideStores()
    const names = isPlainObject(saved.namedRanges) ? saved.namedRanges.entries : undefined
    if (isPlainObject(names)) {
      for (const [key, entry] of Object.entries(names)) {
        if (OPEN_KEY.test(key)) continue
        delete names[key]
        const name = isPlainObject(entry) && typeof entry.name === 'string' ? entry.name : key
        dropped.push({ kind: 'name-not-a-key', name })
      }
    }
    try {
      const restore: [keyof typeof stores, unknown][] = [
        ['formats', saved.formats],
        ['merge', saved.merge],
        ['comments', plan ? null : saved.comments],
        ['validation', saved.validation],
        ['protection', saved.protection],
        ['condFormat', saved.condFormat],
        ['slicers', saved.slicers],
        ['pivot', saved.pivot],
        ['charts', saved.charts],
        ['namedRanges', saved.namedRanges],
      ]
      for (const [name, snap] of restore) {
        if (snap) {
          // SAFETY: this table pairs each saved snapshot key with its matching engine owner; restore owns decoding, and malformed snapshots are refused below.
          void (stores[name].restore as (s: unknown) => void)(snap)
        }
      }
      const view = isPlainObject(saved.view) ? saved.view : {}
      stores.view.restore(
        isFlatView(view)
          ? { [plan?.current ?? client.sheets[0]!]: view }
          : renameKeys(view, renamed),
      )
      stores.sortFilter.restore(renameKeys(saved.sortFilter, renamed))
      for (const [from, to] of Object.entries(renamed)) {
        for (const store of Object.values(stores)) {
          if ('renameSheet' in store) store.renameSheet(from, to)
        }
      }
    } catch {
      return { kind: 'failed', reason: 'check' }
    }

    const doc = new Y.Doc()
    await writeWorkbookToDoc(doc, client, stores)
    if (order === 'dmy') setDateOrder(doc, order)
    const state = Y.encodeStateAsUpdate(doc)
    if (state.length > maxState) return { kind: 'failed', reason: 'too_large' }
    return {
      kind: 'converted',
      state,
      from: 'yjs',
      dropped,
      anchors: {},
      threads: [],
      html: docToHtml(doc),
    }
  } finally {
    client.terminate()
  }
}
