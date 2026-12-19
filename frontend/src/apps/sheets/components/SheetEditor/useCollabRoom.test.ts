import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { watch } from 'vue'

import type { CollabSession } from '@/platform/collab'

import type { OpenSheetOptions } from '../../collab/open-sync'
import { roots } from '../../collab/schema'
import { fakeServer } from '../../collab/test-room'
import { cmd, makeStores, newClient, openTab } from '../../collab/test-tabs'
import { openYjsSync, type OpenSyncOptions } from '../../collab/yjs-sync'
import { useCollabRoom, type SheetConversion } from './useCollabRoom'

const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('frappe-ui', () => ({ toast }))
vi.mock('@/api', () => ({ api: {}, client: {} }))
vi.mock('@/platform/session', () => ({
  useSession: () => ({ user: { value: { id: 'me@x' } } }),
}))

const TIMEOUT = 30_000

const session = fromPartial<CollabSession>({ nodeId: 'n1' })

afterEach(() => {
  toast.info.mockClear()
  toast.warning.mockClear()
})

async function seeded() {
  const t = await openTab('seed')
  t.glue.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 1, col: 1, input: 'start' }))
  await t.glue.commit()
  return fakeServer(t.doc)
}

function editor(server: ReturnType<typeof fakeServer>, extra = {}) {
  const onRemote = vi.fn()
  const onReopen = vi.fn()
  const collab = useCollabRoom({
    session,
    getStores: makeStores,
    getSelection: () => ({ sheet: 'Sheet1', r0: 0, c0: 0, r1: 0, c1: 0 }),
    onRemote,
    onReopen,
    readConversion: async () => ({ state: 'converted' as const }),
    startEngine: newClient,
    open: (o: OpenSyncOptions) => openYjsSync({ ...o, open: server.open }),
    ...extra,
  })
  return { collab, onRemote, onReopen }
}

const sent = (server: ReturnType<typeof fakeServer>, i = 0) =>
  [...roots(server.rooms[i]!.doc).inputs.values()].sort()

describe('useCollabRoom', { timeout: TIMEOUT }, () => {
  it('answers disabled when Sheets collaboration is off, and stays off', async () => {
    const { collab } = editor(fakeServer(), {
      open: async () => ({ state: 'disabled' as const }),
    })
    expect(await collab.open(await newClient())).toBe('disabled')
    expect(collab.isLive.value).toBe(false)
    expect(collab.banner.value).toBeNull()
  })

  it('sends each action as one commit, which is one undo step', async () => {
    const server = await seeded()
    const { collab } = editor(server)
    expect(await collab.open(await newClient())).toBe('live')
    collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 2, col: 1, input: 'a' }))
    collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 3, col: 1, input: 'b' }))
    await collab.commit()
    expect(sent(server)).toEqual(['a', 'b', 'start'])
    expect(collab.canUndo.value).toBe(true)
    await collab.undo()
    expect(sent(server)).toEqual(['start'])
    expect(collab.canUndo.value).toBe(false)
    expect(collab.canRedo.value).toBe(true)
  })

  it('commits loose commands at most the bound after the first one, however many follow', async () => {
    const server = await seeded()
    const { collab } = editor(server, { commitSoonMs: 150 })
    await collab.open(await newClient())
    const start = Date.now()
    for (let i = 0; i < 6; i++) {
      collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 20 + i, col: 1, input: `t${i}` }))
      await new Promise((r) => setTimeout(r, 50))
    }
    await vi.waitFor(() => expect(sent(server)).toContain('t0'))
    expect(Date.now() - start).toBeLessThan(400)
  })

  it("keeps this tab's selection on its cells when another tab inserts rows above", async () => {
    const server = await seeded()
    let selection = { sheet: 'Sheet1', r0: 0, c0: 0, r1: 0, c1: 0 }
    const a = editor(server, { getSelection: () => selection })
    const b = editor(server)
    await a.collab.open(await newClient())
    await b.collab.open(await newClient())
    a.collab.shareSelection(selection)
    expect(a.collab.followSelection()).toBeNull()
    b.collab.dispatch(cmd('insertRows', { sheet: 'Sheet1', row: 1, count: 2 }))
    await b.collab.commit()
    server.deliver()
    expect(a.collab.followSelection()).toEqual({ sheet: 'Sheet1', r0: 2, c0: 0, r1: 2, c1: 0 })
    selection = { sheet: 'Sheet1', r0: 2, c0: 0, r1: 2, c1: 0 }
    expect(a.collab.followSelection()).toBeNull()
  })

  it('commits a command whose action never said it ended', async () => {
    const server = await seeded()
    const { collab } = editor(server, { commitSoonMs: 50 })
    await collab.open(await newClient())
    collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 5, col: 2, input: 'loose' }))
    await new Promise((r) => setTimeout(r, 0))
    expect(sent(server)).not.toContain('loose')
    await vi.waitFor(() => expect(sent(server)).toContain('loose'))
  })

  it('makes one commit of every end-of-action mark in one task', async () => {
    const server = await seeded()
    const { collab } = editor(server)
    await collab.open(await newClient())
    collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 7, col: 1, input: 'once' }))
    const marks = [collab.commit(), collab.commit(), collab.commit()]
    expect(new Set(marks).size).toBe(1)
    await marks[0]
    expect(sent(server)).toContain('once')
    await collab.undo()
    expect(sent(server)).toEqual(['start'])
  })

  const splitting = (server: ReturnType<typeof fakeServer>) => (o: OpenSyncOptions) =>
    openYjsSync({ ...o, open: server.open }).then((opened) =>
      opened.state === 'live'
        ? { ...opened, sync: Object.assign(opened.sync, { splitsLargeChanges: true }) }
        : opened,
    )

  it('keeps an import that takes long one action, saving all along, and one undo takes it back', async () => {
    const server = await seeded()
    const { collab } = editor(server, { commitSoonMs: 10, open: splitting(server) })
    await collab.open(await newClient())
    const changes: string[][] = []
    let finish = () => {}
    const writing = new Promise<void>((resolve) => (finish = resolve))
    const imported = collab.holdCommits(async () => {
      collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 2, col: 1, input: 'one' }))
      await new Promise((r) => setTimeout(r, 50))
      void collab.commit()
      collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 3, col: 1, input: 'two' }))
      await writing
      return 2
    })
    await new Promise((r) => setTimeout(r, 50))
    expect(sent(server)).toEqual(['start'])
    expect(collab.saveState.value).toBe('saving')
    const stop = watch(collab.saveState, () => changes.push(sent(server)), { flush: 'sync' })
    finish()
    expect(await imported).toBe(2)
    stop()
    for (const saved of changes) expect(saved).toEqual(['one', 'start', 'two'])
    expect(sent(server)).toEqual(['one', 'start', 'two'])
    await collab.undo()
    expect(sent(server)).toEqual(['start'])
  })

  it('keeps an edit typed just before an import out of the import', async () => {
    const server = await seeded()
    const { collab } = editor(server, { commitSoonMs: 10_000, open: splitting(server) })
    await collab.open(await newClient())
    collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 2, col: 1, input: 'typed' }))
    await collab.holdCommits(async () => {
      collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 3, col: 1, input: 'imported' }))
    })
    await collab.undo()
    expect(sent(server)).toEqual(['start', 'typed'])
  })

  it('saves an import in parts, shown as saving, on a sync that cannot split a change', async () => {
    const server = await seeded()
    const { collab } = editor(server, { commitSoonMs: 10 })
    await collab.open(await newClient())
    let finish = () => {}
    const writing = new Promise<void>((resolve) => (finish = resolve))
    const imported = collab.holdCommits(async () => {
      collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 2, col: 1, input: 'one' }))
      await writing
    })
    await new Promise((r) => setTimeout(r, 50))
    expect(sent(server)).toEqual(['one', 'start'])
    expect(collab.saveState.value).toBe('saving')
    finish()
    await imported
  })

  it('never commits pivot output on its own', async () => {
    const server = await seeded()
    const { collab } = editor(server, { commitSoonMs: 10 })
    await collab.open(await newClient())
    collab.showPivot('pivot', [], () =>
      collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 9, col: 1, input: 'pivot' })),
    )
    await new Promise((r) => setTimeout(r, 50))
    expect(server.rooms[0]!.outbox).toEqual([])
    expect(collab.canUndo.value).toBe(false)
  })

  it('sends an action still open before the room closes or flushes', async () => {
    const server = await seeded()
    const { collab } = editor(server)
    await collab.open(await newClient())
    collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 3, col: 3, input: 'flushed' }))
    await collab.flush()
    expect(sent(server)).toContain('flushed')
    expect(server.rooms[0]!.flush).toHaveBeenCalled()
    collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 4, col: 3, input: 'closing' }))
    await collab.close()
    expect(sent(server)).toContain('closing')
    collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 5, col: 3, input: 'gone' }))
  })

  it('closes a room that finishes opening after the editor has gone', async () => {
    const server = await seeded()
    const { collab } = editor(server)
    const client = await newClient()
    const opened = collab.open(client)
    await collab.close()
    expect(server.rooms[0]!.close).toHaveBeenCalledTimes(1)
    client.terminate()
    expect(await opened).toBe('disabled')
  })

  it('tells the room when access is lost and back', async () => {
    const server = await seeded()
    const { collab } = editor(server)
    await collab.open(await newClient())
    await collab.loseAccess('lost_edit')
    expect(server.rooms[0]!.loseAccess).toHaveBeenCalledWith('lost_edit')
    const mayEdit = () => true
    await collab.regainAccess(mayEdit)
    expect(server.rooms[0]!.regainAccess).toHaveBeenCalledWith(mayEdit)
  })

  it("tells the person when someone else's edit is in the way of an undo", async () => {
    const server = await seeded()
    const a = editor(server)
    const b = editor(server)
    await a.collab.open(await newClient())
    await b.collab.open(await newClient())
    a.collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 1, col: 1, input: 'mine' }))
    await a.collab.commit()
    server.deliver()
    b.collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 1, col: 1, input: 'theirs' }))
    await b.collab.commit()
    server.deliver()
    const result = await a.collab.undo()
    expect(result?.refused).toBe('edited')
    expect(toast.info).toHaveBeenCalledWith("Can't undo: someone else edited it")
    expect(sent(server)).toEqual(['theirs'])
  })

  it("hands another tab's change to the editor to repaint", async () => {
    const server = await seeded()
    const a = editor(server)
    const b = editor(server)
    await a.collab.open(await newClient())
    await b.collab.open(await newClient())
    a.collab.dispatch(cmd('setInput', { sheet: 'Sheet1', row: 9, col: 9, input: 'x' }))
    await a.collab.commit()
    server.deliver()
    expect(b.onRemote).toHaveBeenCalledWith(expect.objectContaining({ cells: true }))
  })

  it('follows the room: saving, full, lost access, viewer', async () => {
    const server = await seeded()
    const { collab } = editor(server)
    await collab.open(await newClient())
    const room = server.rooms[0]!
    expect(collab.saveState.value).toBe('clean')
    room.setStatus({ saveState: 'saving', unsentCount: 1 })
    expect(collab.saveState.value).toBe('saving')
    room.setStatus({ saveState: 'clean', unsentCount: 0, isAtLimit: true })
    expect(collab.banner.value?.text).toBe('This sheet is full: delete some data to keep editing.')
    expect(collab.editingState.value).toBe('editing')
    room.setStatus({ isAtLimit: false, canWrite: false, blockReason: 'lost_edit' })
    expect(collab.editingState.value).toBe('closed')
    expect(collab.banner.value?.text).toBe('You can no longer edit this spreadsheet.')
    room.setStatus({ blockReason: null })
    expect(collab.editingState.value).toBe('closed')
    expect(collab.banner.value).toBeNull()
  })

  it('asks to be opened again when the room needs it and nothing is kept nowhere', async () => {
    const server = await seeded()
    const { collab, onReopen } = editor(server)
    await collab.open(await newClient())
    server.rooms[0]!.setStatus({ isReopenNeeded: true, unsentCount: 2, isKeptOnDevice: false })
    expect(onReopen).not.toHaveBeenCalled()
    server.rooms[0]!.setStatus({ unsentCount: 0 })
    expect(onReopen).toHaveBeenCalled()
  })

  it.each([true, false])(
    'says a change refused as too large for a full sheet was undone, once, and reopens (kept on device: %s)',
    async (isKeptOnDevice) => {
      const server = await seeded()
      const { collab, onReopen } = editor(server)
      await collab.open(await newClient())
      const room = server.rooms[0]!
      room.setStatus({
        canWrite: false,
        saveState: 'failed',
        stopReason: 'document_full',
        unsentCount: 1,
        isKeptOnDevice,
      })
      expect(toast.warning).toHaveBeenCalledTimes(1)
      expect(onReopen).not.toHaveBeenCalled()
      room.setStatus({ isReopenNeeded: true })
      room.setStatus({ keptCopyCount: 1 })
      expect(toast.warning).toHaveBeenCalledTimes(1)
      expect(toast.warning).toHaveBeenCalledWith(
        'This change is too large for this sheet. Nothing was changed.',
      )
      expect(onReopen).toHaveBeenCalled()
    },
  )

  it('shows a sheet waiting for its conversion read-only, then reopens once it is converted', async () => {
    let state: SheetConversion['state'] = 'pending'
    const readConversion = vi.fn(async () => ({ state }))
    const { collab, onReopen } = editor(fakeServer(), {
      open: async () => ({ state: 'unconverted' as const }),
      readConversion,
      maxRetryMs: 5,
    })
    expect(await collab.open(await newClient())).toBe('unconverted')
    expect(collab.editingState.value).toBe('closed')
    expect(collab.banner.value?.text).toContain('being upgraded')
    await vi.waitFor(() => expect(readConversion.mock.calls.length).toBeGreaterThan(1))
    expect(onReopen).not.toHaveBeenCalled()
    state = 'converted'
    await vi.waitFor(() => expect(onReopen).toHaveBeenCalledTimes(1))
    await collab.close()
  })

  it('shows an imported sheet as being prepared, read-only and without a banner, until it opens', async () => {
    const onStillPreparing = vi.fn()
    const { collab } = editor(fakeServer(), {
      maxRetryMs: 5,
      onStillPreparing,
      open: async ({ keepWaiting }: OpenSheetOptions) => {
        expect(collab.preparing.value).toBe(false)
        expect(await keepWaiting()).toBe(true)
        expect(await keepWaiting()).toBe(true)
        expect(collab.preparing.value).toBe(true)
        expect(collab.banner.value).toBeNull()
        expect(collab.editingState.value).toBe('closed')
        return { state: 'failed' as const }
      },
    })
    expect(await collab.open(await newClient())).toBe('failed')
    expect(onStillPreparing).toHaveBeenCalledTimes(2)
    expect(collab.preparing.value).toBe(false)
    expect(collab.banner.value).toBeNull()
  })

  it('shows an import whose cells could not be typed in read-only, naming its file', async () => {
    const { collab } = editor(fakeServer(), { open: async () => ({ state: 'failed' as const }) })
    expect(await collab.open(await newClient())).toBe('failed')

    collab.showFailedImport('Forecast.xlsx')
    expect(collab.banner.value?.text).toBe(
      "Forecast.xlsx couldn't be converted to a sheet. It's shown read-only and nothing was changed.",
    )
    expect(collab.editingState.value).toBe('closed')
    collab.showFailedImport(null)
    expect(collab.banner.value?.text).toBe(
      "This spreadsheet couldn't be converted to a sheet. It's shown read-only and nothing was changed.",
    )
  })

  it('asks again about a preparing or converting sheet soon, then less often, at most 5 s apart', async () => {
    const client = await newClient()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      const gapsBetween = (times: number[]) => times.slice(1).map((t, i) => t - times[i]!)
      const expectGrowing = (gaps: number[]) => {
        expect(gaps[0]).toBeGreaterThanOrEqual(400)
        expect(gaps[0]).toBeLessThanOrEqual(600)
        for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeGreaterThanOrEqual(gaps[i - 1]!)
        expect(gaps[2]).toBeGreaterThan(gaps[0]!)
        expect(Math.max(...gaps)).toBe(5000)
      }

      const preparingAsks: number[] = []
      const preparing = editor(fakeServer(), {
        open: async ({ keepWaiting }: OpenSheetOptions) => {
          preparingAsks.push(Date.now())
          for (let i = 0; i < 12; i++) {
            await keepWaiting()
            preparingAsks.push(Date.now())
          }
          return { state: 'failed' as const }
        },
      })
      const opened = preparing.collab.open(client)
      await vi.runAllTimersAsync()
      expect(await opened).toBe('failed')
      expectGrowing(gapsBetween(preparingAsks))

      const conversionAsks: number[] = []
      const converting = editor(fakeServer(), {
        open: async () => ({ state: 'unconverted' as const }),
        readConversion: async (): Promise<SheetConversion> => {
          conversionAsks.push(Date.now())
          return { state: conversionAsks.length > 12 ? 'converted' : 'pending' }
        },
      })
      expect(await converting.collab.open(client)).toBe('unconverted')
      await vi.runAllTimersAsync()
      expect(converting.onReopen).toHaveBeenCalledTimes(1)
      expectGrowing(gapsBetween(conversionAsks))
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops waiting for an imported sheet when the editor closes', async () => {
    const client = await newClient()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const { collab } = editor(fakeServer(), {
        open: async ({ keepWaiting }: OpenSheetOptions) => ({
          state: (await keepWaiting()) ? ('failed' as const) : ('disabled' as const),
        }),
      })
      const opened = collab.open(client)
      await vi.waitFor(() => expect(collab.preparing.value).toBe(true))
      await collab.close()
      expect(await opened).toBe('disabled')
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows a refused conversion with its reason, and stops asking', async () => {
    const readConversion = vi.fn(async (): Promise<SheetConversion> => ({
      state: 'refused',
      outcome: 'check',
      reason: 'check: orphan',
    }))
    const { collab, onReopen } = editor(fakeServer(), {
      open: async () => ({ state: 'unconverted' as const }),
      readConversion,
      maxRetryMs: 5,
    })
    expect(await collab.open(await newClient())).toBe('unconverted')

    await vi.waitFor(() => expect(collab.banner.value?.text).toContain("couldn't be upgraded"))
    expect(collab.banner.value?.text).toContain('Reason: check: orphan.')
    expect(collab.banner.value?.text).not.toContain('being upgraded')
    expect(collab.editingState.value).toBe('closed')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(readConversion).toHaveBeenCalledTimes(1)
    expect(onReopen).not.toHaveBeenCalled()
    await collab.close()
  })

  it('says a sheet refused as too large is too large to edit together', async () => {
    const { collab } = editor(fakeServer(), {
      open: async () => ({ state: 'unconverted' as const }),
      readConversion: async (): Promise<SheetConversion> => ({
        state: 'refused',
        outcome: 'too_large',
      }),
      maxRetryMs: 5,
    })
    await collab.open(await newClient())

    await vi.waitFor(() =>
      expect(collab.banner.value?.text).toBe(
        'This spreadsheet is too large to edit together, so it stays read-only.',
      ),
    )
    expect(collab.editingState.value).toBe('closed')
    await collab.close()
  })

  it('closes the room', async () => {
    const server = await seeded()
    const { collab } = editor(server)
    await collab.open(await newClient())
    await collab.close()
    expect(server.rooms[0]!.close).toHaveBeenCalledTimes(1)
    expect(collab.isLive.value).toBe(false)
  })
})
