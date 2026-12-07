import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import type { CollabSession } from '@/platform/collab'

import type { CachedEngine, EngineCache } from '../../collab/engine-cache'
import { openSheetRoom } from '../../collab/room'
import { fakeServer } from '../../collab/test-room'
import { cmd, makeStores, newClient, openTab } from '../../collab/test-tabs'
import type { ClientOptions } from '../../core/client'
import { useWorkbook } from './useWorkbook.js'

interface Message {
  type: string
  payload: { commands?: { type: string; payload: { commands?: object[] } }[] }
}

const refusal = vi.hoisted(() => ({ count: 0 }))

vi.mock('../../core/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../core/client')>()
  const { createWorkerHost } = await import('../../core/worker')
  const refusingPort = () => {
    const host = createWorkerHost()
    const port: NonNullable<ClientOptions['port']> = {
      onmessage: null,
      postMessage(message) {
        const sent = fromPartial<Message>(structuredClone(message))
        for (const c of sent.payload.commands ?? []) {
          const inner = c.payload.commands
          if (refusal.count || !inner?.some((x) => 'type' in x && x.type === 'addSheet')) continue
          refusal.count++
          inner.push(cmd('setInput', { sheet: 'Gone', row: 1, col: 1, input: 'x' }))
        }
        setTimeout(() => port.onmessage?.(fromPartial({ data: host.handle(sent) })), 0)
      },
    }
    return port
  }
  return {
    ...actual,
    createWorkbookClient: (o: ClientOptions = {}) =>
      actual.createWorkbookClient({ ...o, port: o.port ?? refusingPort() }),
  }
})

const session = fromPartial<CollabSession>({ nodeId: 'n1' })

describe('defined names after IronCalc refuses a cached-open catch-up', () => {
  it('a formula using one shows its value, not #NAME?', async () => {
    const a = await openTab('A')
    a.glue.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 2, col: 1, input: '14' }))
    a.glue.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 1, col: 2, input: '=rate*2' }))
    a.glue.dispatch(cmd('addSheet', { name: 'Data' }))
    a.stores.namedRanges.add({ name: 'rate', sheet: 'Sheet1', range: 'A2' })
    await a.glue.commit()

    const entries = new Map<string, CachedEngine>()
    const cache: EngineCache = {
      build: 'b1',
      minCells: 0,
      read: async (doc) => entries.get(doc) ?? null,
      write: async (doc, entry) => void entries.set(doc, entry),
      drop: async (doc) => void entries.delete(doc),
      touch: async () => {},
    }
    const open = fakeServer(a.doc).open
    await openSheetRoom({ session, client: await newClient(), stores: makeStores(), open, cache })
    await vi.waitFor(() => expect(entries.size).toBe(1))
    a.glue.dispatch(cmd('addSheet', { name: 'Extra' }))
    await a.glue.commit()

    const stores = makeStores()
    const wb = useWorkbook({
      currentSheet: ref('Sheet1'),
      namedRanges: () => stores.namedRanges,
      getGrid: () => null,
      sheetNames: () => wb.engineClient()?.sheets ?? [],
      syncNames: () => {},
      onVersion: () => {},
      onUsedExtent: () => {},
      onCrash: () => {},
    })
    await wb.startEngine()
    const client = wb.engineClient()!
    await openSheetRoom({ session, client, stores, open: fakeServer(a.doc).open, cache })
    wb.resyncDefinedNames()

    const at = { sheet: 'Sheet1', cells: [{ row: 1, col: 2 }], what: ['display' as const] }
    expect(refusal.count).toBe(1)
    expect((await client.readCells(at)).cells[0]!.display).toBe('28')
  })
})
