import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'

import type { CollabSession } from '@/platform/collab'

import type { WorkbookClient } from '../core/client'
import { validateCommand, type Command } from '../core/commands'
import { parseCellId } from '../utils/cells'
import type { CachedEngine, EngineCache } from './engine-cache'
import { openSheetRoom, type SheetRoom } from './room'
import { randomEdit, rng } from './test-fuzz'
import { fakeServer, SERVER } from './test-room'
import {
  cmd,
  displays,
  inputs,
  makeStores,
  newClient,
  openTab,
  storeState,
  type Stores,
  type Tab,
} from './test-tabs'

const TIMEOUT = 60_000
const session = fromPartial<CollabSession>({ nodeId: 'n1' })

function memoryCache({ build = 'b1', minCells = 0 } = {}) {
  const entries = new Map<string, CachedEngine>()
  const cache: EngineCache = {
    build,
    minCells,
    read: vi.fn(async (doc: string) => entries.get(doc) ?? null),
    write: vi.fn(async (doc: string, entry: CachedEngine) => void entries.set(doc, entry)),
    drop: vi.fn(async (doc: string) => void entries.delete(doc)),
  }
  return { cache, entries }
}

function countInputs(cmds: Command[]): number {
  let n = 0
  for (const c of cmds) {
    if (c.type === 'setInput') n++
    if (c.type === 'batch') n += countInputs(c.payload.commands)
  }
  return n
}

interface Opened {
  sheet: SheetRoom
  client: WorkbookClient
  stores: Stores
  fromCache: boolean
  setInputs: () => number
  saved: () => Promise<void>
}

async function openFrom(
  doc: Y.Doc,
  cache: EngineCache,
  {
    refuseCatchUp = false,
    whileRefused,
  }: { refuseCatchUp?: boolean; whileRefused?: (room: Y.Doc) => void } = {},
): Promise<Opened> {
  const server = fakeServer(doc)
  const client = await newClient()
  const sent: Command[] = []
  const dispatch = client.dispatch.bind(client)
  const refusals: ((f: { command: Command; error: string }) => void)[] = []
  const onCommandError = client.onCommandError.bind(client)
  client.onCommandError = (cb) => {
    refusals.push(cb)
    const off = onCommandError(cb)
    return () => {
      refusals.splice(refusals.indexOf(cb), 1)
      off()
    }
  }
  client.dispatch = (c: unknown) => {
    const command = validateCommand(c)
    sent.push(command)
    const catchUp =
      command.type === 'batch' && command.payload.commands.some((x) => x.type === 'setRangeStyle')
    if (refuseCatchUp && catchUp) {
      refuseCatchUp = false
      for (const cb of refusals.slice()) cb({ command, error: 'refused' })
      if (whileRefused) setTimeout(() => whileRefused(server.rooms[0]!.doc), 0)
      return
    }
    dispatch(c)
  }
  let restored = 0
  const restore = client.restore.bind(client)
  client.restore = async (bytes, options) => {
    await restore(bytes, options)
    restored++
  }
  const snapshots: Promise<Uint8Array>[] = []
  const snapshot = client.snapshot.bind(client)
  client.snapshot = () => {
    const taken = snapshot()
    snapshots.push(taken)
    return taken
  }
  const writes = () => vi.mocked(cache.write).mock.calls.length
  const before = writes()
  const stores = makeStores()
  const opened = await openSheetRoom({
    session,
    client,
    stores,
    open: server.open,
    cache,
  })
  if (opened.state !== 'live') throw new Error(opened.state)
  await opened.sheet.glue.settled()
  await new Promise((resolve) => setTimeout(resolve, 20))
  await opened.sheet.glue.settled()
  const fromCache = restored > 0
  return {
    sheet: opened.sheet,
    client,
    stores,
    fromCache,
    setInputs: () => countInputs(sent),
    async saved() {
      if (!snapshots.length) return
      await Promise.all(snapshots)
      await vi.waitFor(() => expect(writes()).toBeGreaterThan(before))
    },
  }
}

async function closeAfterSave(o: Opened): Promise<void> {
  await o.saved()
  await o.sheet.close()
}

async function view(client: WorkbookClient, stores: Stores) {
  const t = fromPartial<Tab>({ client, stores })
  return {
    sheets: client.sheets,
    inputs: await inputs(t),
    displays: await displays(t),
    stores: storeState(t),
  }
}

async function rebuilt(doc: Y.Doc) {
  const t = await openTab('fresh', doc)
  return view(t.client, t.stores)
}

async function seeded(): Promise<Tab> {
  const t = await openTab('A')
  const put = (row: number, col: number, input: string) =>
    t.glue.dispatch(cmd('setInput', { sheet: 'Sheet1', row, col, input }))
  for (let r = 1; r <= 6; r++) {
    put(r, 1, String(r * 10))
    put(r, 2, `=A${r}*2`)
  }
  put(7, 1, '=SUM(A1:A6)')
  put(8, 1, '=SUM(B1:B6)')
  t.stores.formats.applyToRange(['A1'], { bold: true }, 'Sheet1')
  await t.glue.commit()
  return t
}

describe('opening from the saved IronCalc copy', { timeout: TIMEOUT }, () => {
  it('saves the built copy on the first open and loads it on the next open, cell by cell unchanged', async () => {
    const a = await seeded()
    const { cache, entries } = memoryCache()

    const first = await openFrom(a.doc, cache)
    expect(first.setInputs()).toBeGreaterThan(10)
    await closeAfterSave(first)
    expect(entries.has('n1')).toBe(true)

    const second = await openFrom(a.doc, cache)
    expect(second.setInputs()).toBe(0)
    expect(await view(second.client, second.stores)).toEqual(await rebuilt(a.doc))
  })

  it('catches up on what other people edited while the sheet was closed', async () => {
    const a = await seeded()
    const { cache } = memoryCache()
    await closeAfterSave(await openFrom(a.doc, cache))

    a.glue.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 2, col: 1, input: '7' }))
    a.glue.dispatch(cmd('insertRows', { sheet: 'Sheet1', row: 1, count: 2 }))
    a.glue.dispatch(
      cmd('clearContents', { sheet: 'Sheet1', range: { r1: 5, c1: 2, r2: 5, c2: 2 } }),
    )
    a.glue.dispatch(cmd('addSheet', { name: 'Two' }))
    a.glue.dispatch(cmd('setInput', { sheet: 'Two', row: 1, col: 1, input: '=Sheet1!A9*3' }))
    a.stores.formats.applyToRange(['C3'], { fill: '#ff0' }, 'Sheet1')
    await a.glue.commit()

    const second = await openFrom(a.doc, cache)
    expect(second.fromCache).toBe(true)
    expect(second.setInputs()).toBeLessThan(15)
    expect(await view(second.client, second.stores)).toEqual(await rebuilt(a.doc))
  })

  it('saves the caught-up copy, so the open after that starts from it', async () => {
    const a = await seeded()
    const { cache, entries } = memoryCache()
    await closeAfterSave(await openFrom(a.doc, cache))
    a.glue.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 3, col: 1, input: '99' }))
    await a.glue.commit()
    await closeAfterSave(await openFrom(a.doc, cache))
    expect(entries.get('n1')!.pieces).toHaveLength(2)

    const third = await openFrom(a.doc, cache)
    expect(third.setInputs()).toBe(0)
    expect(await view(third.client, third.stores)).toEqual(await rebuilt(a.doc))
  })

  it('rebuilds in full when the saved copy holds an edit the room no longer has', async () => {
    const a = await seeded()
    const { cache } = memoryCache()
    const lost = await openTab('lost', a.doc)
    lost.glue.dispatch(
      cmd('clearContents', { sheet: 'Sheet1', range: { r1: 1, c1: 1, r2: 1, c2: 1 } }),
    )
    await lost.glue.commit()
    await closeAfterSave(await openFrom(lost.doc, cache))

    const second = await openFrom(a.doc, cache)
    expect(second.fromCache).toBe(false)
    expect(second.setInputs()).toBeGreaterThan(10)
    expect(await view(second.client, second.stores)).toEqual(await rebuilt(a.doc))
  })

  it('rebuilds in full when the saved IronCalc bytes cannot be read', async () => {
    const a = await seeded()
    const { cache, entries } = memoryCache()
    await closeAfterSave(await openFrom(a.doc, cache))
    entries.get('n1')!.engine = new Uint8Array([1, 2, 3])

    const second = await openFrom(a.doc, cache)
    expect(second.setInputs()).toBeGreaterThan(10)
    expect(await view(second.client, second.stores)).toEqual(await rebuilt(a.doc))
  })

  it('rebuilds in full when the saved copy comes from another build', async () => {
    const a = await seeded()
    const old = memoryCache({ build: 'old' })
    await closeAfterSave(await openFrom(a.doc, old.cache))
    const { cache, entries } = memoryCache({ build: 'new' })
    entries.set('n1', old.entries.get('n1')!)

    const second = await openFrom(a.doc, cache)
    expect(second.setInputs()).toBeGreaterThan(10)
    expect(entries.get('n1')!.build).toBe('new')
  })

  it('rebuilds in full when the room holds another copy of the document', async () => {
    const a = await seeded()
    const { cache, entries } = memoryCache()
    await closeAfterSave(await openFrom(a.doc, cache))
    entries.get('n1')!.lineage = 'other'

    const second = await openFrom(a.doc, cache)
    expect(second.setInputs()).toBeGreaterThan(10)
  })

  it('catches up when other people replaced the only sheet', async () => {
    const a = await seeded()
    const { cache } = memoryCache()
    await closeAfterSave(await openFrom(a.doc, cache))
    a.glue.dispatch(cmd('addSheet', { name: 'Data' }))
    a.glue.dispatch(cmd('setInput', { sheet: 'Data', row: 1, col: 1, input: '5' }))
    a.glue.dispatch(cmd('deleteSheet', { sheet: 'Sheet1' }))
    await a.glue.commit()

    const second = await openFrom(a.doc, cache)
    expect(await view(second.client, second.stores)).toEqual(await rebuilt(a.doc))
  })

  it('rebuilds in full, and saves that, when IronCalc refuses part of the catch-up', async () => {
    const a = await seeded()
    const { cache, entries } = memoryCache()
    await closeAfterSave(await openFrom(a.doc, cache))
    a.glue.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 2, col: 1, input: '7' }))
    await a.glue.commit()

    const second = await openFrom(a.doc, cache, { refuseCatchUp: true })
    expect(second.fromCache).toBe(true)
    expect(second.setInputs()).toBeGreaterThan(10)
    expect(await view(second.client, second.stores)).toEqual(await rebuilt(a.doc))
    await closeAfterSave(second)

    const third = await openFrom(a.doc, cache)
    expect(third.setInputs()).toBe(0)
    expect(await view(third.client, third.stores)).toEqual(await rebuilt(a.doc))
    expect(entries.get('n1')!.pieces).toHaveLength(2)
  })

  it('keeps a remote edit that lands while a refused catch-up is undone out of the saved copy', async () => {
    const a = await seeded()
    const { cache } = memoryCache()
    await closeAfterSave(await openFrom(a.doc, cache))
    a.glue.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 2, col: 1, input: '7' }))
    await a.glue.commit()
    const late = await openTab('late', a.doc)
    late.glue.dispatch(cmd('insertRows', { sheet: 'Sheet1', row: 1, count: 2 }))
    await late.glue.commit()
    const lateUpdate = Y.encodeStateAsUpdate(late.doc, Y.encodeStateVector(a.doc))

    const second = await openFrom(a.doc, cache, {
      refuseCatchUp: true,
      whileRefused: (room) => Y.applyUpdate(room, lateUpdate, SERVER),
    })
    Y.applyUpdate(a.doc, lateUpdate)
    expect(await view(second.client, second.stores)).toEqual(await rebuilt(a.doc))
    await closeAfterSave(second)

    const third = await openFrom(a.doc, cache)
    expect(third.fromCache).toBe(true)
    expect(await view(third.client, third.stores)).toEqual(await rebuilt(a.doc))
  })

  it('drops defined names kept in the saved bytes, as a fresh build has none', async () => {
    const a = await seeded()
    const { cache, entries } = memoryCache()
    const first = await openFrom(a.doc, cache)
    await first.saved()
    first.client.dispatch(cmd('setDefinedName', { name: 'rate', formula: 'Sheet1!$A$1' }))
    const entry = entries.get('n1')!
    entry.engine = await first.client.toBytes()
    await first.sheet.close()
    a.glue.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 9, col: 1, input: '=rate*2' }))
    await a.glue.commit()

    const second = await openFrom(a.doc, cache)
    expect(await view(second.client, second.stores)).toEqual(await rebuilt(a.doc))
  })

  it('does not save a copy of a sheet smaller than the cache minimum', async () => {
    const a = await seeded()
    const { cache, entries } = memoryCache({ minCells: 1000 })
    await closeAfterSave(await openFrom(a.doc, cache))
    expect(entries.size).toBe(0)
  })
})

async function typeTyped(t: Tab, r: ReturnType<typeof rng>): Promise<void> {
  const input = r.pick(['25%', '$7', '1.5', '=A1*2', '=A1+B1', '3', ''])
  const at = { sheet: 'Sheet1', row: 1 + r.int(4), col: 1 + r.int(3) }
  t.glue.dispatch(
    input
      ? cmd('setInput', { ...at, input })
      : cmd('clearContents', {
          sheet: 'Sheet1',
          range: { r1: at.row, c1: at.col, r2: at.row, c2: at.col },
        }),
  )
  await t.glue.commit()
}

async function formulaValues(client: WorkbookClient, stores: Stores) {
  const before = await view(client, stores)
  const plain = []
  for (const [cell, input] of Object.entries(before.inputs)) {
    if (!input.startsWith('=')) continue
    const sheet = cell.slice(0, cell.lastIndexOf('!'))
    const p = parseCellId(cell.slice(cell.lastIndexOf('!') + 1))!
    const range = { r1: p.row + 1, c1: p.col + 1, r2: p.row + 1, c2: p.col + 1 }
    plain.push(cmd('setRangeStyle', { sheet, range, style: { num_fmt: 'general' } }))
  }
  if (plain.length) client.dispatch(cmd('batch', { commands: plain }))
  return view(client, stores)
}

const SEEDS = Number(process.env.CACHE_FUZZ_SEEDS ?? 20)

describe('fuzz: a cached open matches a full rebuild', () => {
  it(`${SEEDS} random runs`, { timeout: 600_000 }, async () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const r = rng(seed)
      const a = await openTab('A')
      const made = new Set<string>()
      const { cache } = memoryCache()
      for (let open = 0; open < 3; open++) {
        for (let i = 0; i < 6 + r.int(10); i++) {
          if (r.int(4)) await randomEdit(a, r, made)
          else await typeTyped(a, r)
        }
        const o = await openFrom(a.doc, cache)
        const fresh = await openTab('fresh', a.doc)
        expect({
          seed,
          open,
          fromCache: o.fromCache,
          ...(await formulaValues(o.client, o.stores)),
        }).toEqual({
          seed,
          open,
          fromCache: open > 0,
          ...(await formulaValues(fresh.client, fresh.stores)),
        })
        await closeAfterSave(o)
      }
    }
  })
})
