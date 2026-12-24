import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { watch } from 'vue'

import type { CollabSession } from '@/platform/collab'

import type {
  OpenedSync,
  Selection,
  SheetSync,
  SyncEvents,
  SyncStatus,
  UndoResult,
} from '../../sync/editor/sheetSync'
import type { OpenSheetOptions } from '../../sync/editor/start'
import { useCollabRoom } from './useCollabRoom'

const toast = vi.hoisted(() => ({ info: vi.fn(), warning: vi.fn() }))
vi.mock('frappe-ui', () => ({ toast }))
vi.mock('@/api', () => ({ api: {}, client: {} }))
vi.mock('@/platform/session', () => ({
  useSession: () => ({ user: { value: { id: 'me@x' } } }),
}))

const session = fromPartial<CollabSession>({ nodeId: 'n1' })

afterEach(() => {
  toast.info.mockClear()
  toast.warning.mockClear()
})

const settled: SyncStatus = {
  saveState: 'clean',
  editingState: 'editing',
  banner: null,
  canArrange: true,
  hasUnsent: false,
  isKeptOnDevice: false,
  undoneChange: null,
  shouldReopen: false,
}

class FakeSync {
  status = settled
  canUndo = false
  canRedo = false
  isDayFirst = false
  splitsLargeChanges = false
  server = null
  shared: Selection | null = null
  pending: unknown[] = []
  readonly commits: unknown[][] = []
  undone: UndoResult = { done: true }
  private events: SyncEvents | null = null
  readonly flush = vi.fn(async () => {})
  readonly close = vi.fn(async () => {})
  readonly loseAccess = vi.fn(async () => {})
  readonly regainAccess = vi.fn(async () => {})

  listen(events: SyncEvents) {
    this.events = events
    return () => (this.events = null)
  }

  dispatch(command: unknown) {
    this.pending.push(command)
  }

  async commit() {
    if (!this.pending.length) return
    this.commits.push(this.pending)
    this.pending = []
    this.canUndo = true
    this.events?.undo()
  }

  showPivot(_id: string, _table: readonly unknown[][], write: () => void) {
    write()
  }

  async undo() {
    return this.undone
  }

  async redo() {
    return { done: false }
  }

  sharedSelection() {
    return this.shared
  }

  people() {
    return { users: [], cursors: new Map(), followers: 0 }
  }

  setStatus(next: Partial<SyncStatus>) {
    this.status = { ...this.status, ...next }
    this.events?.status()
  }

  hear(): SyncEvents {
    return this.events!
  }
}

const live = (sync: FakeSync) => async (): Promise<OpenedSync> => ({
  state: 'live',
  sync: fromPartial<SheetSync>(sync),
})

const typed = (input: string) => ({ type: 'setInput', payload: { input } })

const inputs = (commit: unknown[] | undefined): string[] =>
  (commit ?? []).map((command) => JSON.parse(JSON.stringify(command)).payload.input)

function editor(open: (options: OpenSheetOptions) => Promise<OpenedSync>, extra = {}) {
  const onRemote = vi.fn()
  const onReopen = vi.fn()
  const collab = useCollabRoom({
    session,
    getStores: () => ({}),
    getSelection: () => ({ sheet: 'Sheet1', r0: 0, c0: 0, r1: 0, c1: 0 }),
    onRemote,
    onReopen,
    startEngine: vi.fn(),
    open,
    ...extra,
  })
  return { collab, onRemote, onReopen }
}

describe('useCollabRoom', () => {
  it('answers disabled when the sheet has no sync, and stays off', async () => {
    const { collab } = editor(async () => ({ state: 'disabled' }))
    expect(await collab.open()).toBe('disabled')
    expect(collab.isLive.value).toBe(false)
    expect(collab.banner.value).toBeNull()
  })

  it('answers old for a sheet that never moved to the new sync, and opens nothing', async () => {
    const { collab } = editor(async () => ({ state: 'old' }))
    expect(await collab.open()).toBe('old')
    expect(collab.isLive.value).toBe(false)
  })

  it('sends each action as one commit, and undoes through the sync', async () => {
    const sync = new FakeSync()
    const { collab } = editor(live(sync))
    expect(await collab.open()).toBe('live')
    collab.dispatch(typed('a'))
    collab.dispatch(typed('b'))
    await collab.commit()
    expect(sync.commits.map(inputs)).toEqual([['a', 'b']])
    expect(collab.canUndo.value).toBe(true)
    expect(await collab.undo()).toEqual({ done: true })
  })

  it('commits loose commands at most the bound after the first one, however many follow', async () => {
    const sync = new FakeSync()
    const { collab } = editor(live(sync), { commitSoonMs: 150 })
    await collab.open()
    const start = Date.now()
    for (let i = 0; i < 6; i++) {
      collab.dispatch(typed(`t${i}`))
      await new Promise((r) => setTimeout(r, 50))
    }
    await vi.waitFor(() => expect(inputs(sync.commits[0])).toContain('t0'))
    expect(Date.now() - start).toBeLessThan(400)
  })

  it("moves this tab's selection only when the sync has it somewhere else", async () => {
    const sync = new FakeSync()
    let selection = { sheet: 'Sheet1', r0: 0, c0: 0, r1: 0, c1: 0 }
    const { collab } = editor(live(sync), { getSelection: () => selection })
    await collab.open()
    sync.shared = selection
    expect(collab.followSelection()).toBeNull()
    sync.shared = { sheet: 'Sheet1', r0: 2, c0: 0, r1: 2, c1: 0 }
    expect(collab.followSelection()).toEqual(sync.shared)
    selection = { sheet: 'Sheet1', r0: 2, c0: 0, r1: 2, c1: 0 }
    expect(collab.followSelection()).toBeNull()
  })

  it('commits a command whose action never said it ended', async () => {
    const sync = new FakeSync()
    const { collab } = editor(live(sync), { commitSoonMs: 50 })
    await collab.open()
    collab.dispatch(typed('loose'))
    await new Promise((r) => setTimeout(r, 0))
    expect(sync.commits).toEqual([])
    await vi.waitFor(() => expect(sync.commits.map(inputs)).toEqual([['loose']]))
  })

  it('makes one commit of every end-of-action mark in one task', async () => {
    const sync = new FakeSync()
    const { collab } = editor(live(sync))
    await collab.open()
    collab.dispatch(typed('once'))
    const marks = [collab.commit(), collab.commit(), collab.commit()]
    expect(new Set(marks).size).toBe(1)
    await marks[0]
    expect(sync.commits.map(inputs)).toEqual([['once']])
  })

  it('keeps an import that takes long one action, shown as saving, on a sync that splits changes', async () => {
    const sync = Object.assign(new FakeSync(), { splitsLargeChanges: true })
    const { collab } = editor(live(sync), { commitSoonMs: 10 })
    await collab.open()
    const seen: number[] = []
    let finish = () => {}
    const writing = new Promise<void>((resolve) => (finish = resolve))
    const imported = collab.holdCommits(async () => {
      collab.dispatch(typed('one'))
      await new Promise((r) => setTimeout(r, 50))
      void collab.commit()
      collab.dispatch(typed('two'))
      await writing
      return 2
    })
    await new Promise((r) => setTimeout(r, 50))
    expect(sync.commits).toEqual([])
    expect(collab.saveState.value).toBe('saving')
    const stop = watch(collab.saveState, () => seen.push(sync.commits.length), { flush: 'sync' })
    finish()
    expect(await imported).toBe(2)
    stop()
    expect(seen.every((count) => count === 1)).toBe(true)
    expect(sync.commits.map(inputs)).toEqual([['one', 'two']])
  })

  it('keeps an edit typed just before an import out of the import', async () => {
    const sync = Object.assign(new FakeSync(), { splitsLargeChanges: true })
    const { collab } = editor(live(sync), { commitSoonMs: 10_000 })
    await collab.open()
    collab.dispatch(typed('typed'))
    await collab.holdCommits(async () => collab.dispatch(typed('imported')))
    expect(sync.commits.map(inputs)).toEqual([['typed'], ['imported']])
  })

  it('saves an import in parts, shown as saving, on a sync that cannot split a change', async () => {
    const sync = new FakeSync()
    const { collab } = editor(live(sync), { commitSoonMs: 10 })
    await collab.open()
    let finish = () => {}
    const writing = new Promise<void>((resolve) => (finish = resolve))
    const imported = collab.holdCommits(async () => {
      collab.dispatch(typed('one'))
      await writing
    })
    await new Promise((r) => setTimeout(r, 50))
    expect(sync.commits.map(inputs)).toEqual([['one']])
    expect(collab.saveState.value).toBe('saving')
    finish()
    await imported
  })

  it('never commits pivot output on its own', async () => {
    const sync = new FakeSync()
    const { collab } = editor(live(sync), { commitSoonMs: 10 })
    await collab.open()
    collab.showPivot('pivot', [], () => collab.dispatch(typed('pivot')))
    await new Promise((r) => setTimeout(r, 50))
    expect(sync.commits).toEqual([])
  })

  it('sends an action still open before the sync flushes or closes', async () => {
    const sync = new FakeSync()
    const { collab } = editor(live(sync))
    await collab.open()
    collab.dispatch(typed('flushed'))
    await collab.flush()
    expect(sync.commits.map(inputs)).toEqual([['flushed']])
    expect(sync.flush).toHaveBeenCalled()
    collab.dispatch(typed('closing'))
    await collab.close()
    expect(sync.commits.map(inputs)).toEqual([['flushed'], ['closing']])
    expect(sync.close).toHaveBeenCalledTimes(1)
    expect(collab.isLive.value).toBe(false)
    collab.dispatch(typed('gone'))
    expect(sync.pending).toEqual([])
  })

  it('closes a sync that finishes opening after the editor has gone', async () => {
    const sync = new FakeSync()
    let finish = () => {}
    const ready = new Promise<void>((resolve) => (finish = resolve))
    const { collab } = editor(async () => {
      await ready
      return live(sync)()
    })
    const opened = collab.open()
    const closing = collab.close()
    finish()
    await closing
    expect(await opened).toBe('disabled')
    expect(sync.close).toHaveBeenCalledTimes(1)
  })

  it('tells the sync when access is lost and back', async () => {
    const sync = new FakeSync()
    const { collab } = editor(live(sync))
    await collab.open()
    await collab.loseAccess('lost_edit')
    expect(sync.loseAccess).toHaveBeenCalledWith('lost_edit')
    const mayEdit = () => true
    await collab.regainAccess(mayEdit)
    expect(sync.regainAccess).toHaveBeenCalledWith(mayEdit)
  })

  it("tells the person when someone else's edit is in the way of an undo", async () => {
    const sync = new FakeSync()
    const { collab } = editor(live(sync))
    await collab.open()
    sync.undone = { done: false, refused: 'edited' }
    expect((await collab.undo())?.refused).toBe('edited')
    expect(toast.info).toHaveBeenCalledWith("Can't undo: someone else edited it")
    sync.undone = { done: true, refused: 'partial' }
    await collab.undo()
    expect(toast.info).toHaveBeenCalledWith("Some cells weren't undone: someone else edited them")
  })

  it("hands another tab's change to the editor to repaint", async () => {
    const sync = new FakeSync()
    const { collab, onRemote } = editor(live(sync))
    await collab.open()
    sync.hear().remote({ cells: true, sheets: false, stores: [] })
    expect(onRemote).toHaveBeenCalledWith(expect.objectContaining({ cells: true }))
  })

  it("follows the sync's status: saving, banner, closed", async () => {
    const sync = new FakeSync()
    const { collab } = editor(live(sync))
    await collab.open()
    expect(collab.saveState.value).toBe('clean')
    sync.setStatus({ saveState: 'saving', hasUnsent: true })
    expect(collab.saveState.value).toBe('saving')
    expect(collab.hasUnsent()).toBe(true)
    sync.setStatus({ banner: { text: 'Full' } })
    expect(collab.banner.value?.text).toBe('Full')
    sync.setStatus({ editingState: 'closed', banner: null })
    expect(collab.editingState.value).toBe('closed')
    expect(collab.banner.value).toBeNull()
  })

  it('asks to be opened again when the sync says so', async () => {
    const sync = new FakeSync()
    const { collab, onReopen } = editor(live(sync))
    await collab.open()
    expect(onReopen).not.toHaveBeenCalled()
    sync.setStatus({ shouldReopen: true })
    expect(onReopen).toHaveBeenCalled()
  })

  it('says a change that was undone, once', async () => {
    const sync = new FakeSync()
    const { collab } = editor(live(sync))
    await collab.open()
    const notice = 'This change is too large for this sheet. Nothing was changed.'
    sync.setStatus({ undoneChange: notice })
    sync.setStatus({ saveState: 'failed' })
    expect(toast.warning).toHaveBeenCalledTimes(1)
    expect(toast.warning).toHaveBeenCalledWith(notice)
  })

  it('shows an imported sheet as being prepared, read-only and without a banner, until it opens', async () => {
    const onStillPreparing = vi.fn()
    const { collab } = editor(
      async ({ keepWaiting }) => {
        expect(collab.preparing.value).toBe(false)
        expect(await keepWaiting()).toBe(true)
        expect(await keepWaiting()).toBe(true)
        expect(collab.preparing.value).toBe(true)
        expect(collab.banner.value).toBeNull()
        expect(collab.editingState.value).toBe('closed')
        return { state: 'failed' }
      },
      { maxRetryMs: 5, onStillPreparing },
    )
    expect(await collab.open()).toBe('failed')
    expect(onStillPreparing).toHaveBeenCalledTimes(2)
    expect(collab.preparing.value).toBe(false)
    expect(collab.banner.value).toBeNull()
  })

  it('shows an import whose cells could not be typed in read-only, naming its file', async () => {
    const { collab } = editor(async () => ({ state: 'failed' }))
    expect(await collab.open()).toBe('failed')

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

  it('asks again about a preparing sheet soon, then less often, at most 5 s apart', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      const asks: number[] = []
      const { collab } = editor(async ({ keepWaiting }) => {
        asks.push(Date.now())
        for (let i = 0; i < 12; i++) {
          await keepWaiting()
          asks.push(Date.now())
        }
        return { state: 'failed' }
      })
      const opened = collab.open()
      await vi.runAllTimersAsync()
      expect(await opened).toBe('failed')
      const gaps = asks.slice(1).map((t, i) => t - asks[i]!)
      expect(gaps[0]).toBeGreaterThanOrEqual(400)
      expect(gaps[0]).toBeLessThanOrEqual(600)
      for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeGreaterThanOrEqual(gaps[i - 1]!)
      expect(gaps[2]).toBeGreaterThan(gaps[0]!)
      expect(Math.max(...gaps)).toBe(5000)
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops waiting for an imported sheet when the editor closes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const { collab } = editor(async ({ keepWaiting }) => ({
        state: (await keepWaiting()) ? 'failed' : 'disabled',
      }))
      const opened = collab.open()
      await vi.waitFor(() => expect(collab.preparing.value).toBe(true))
      await collab.close()
      expect(await opened).toBe('disabled')
    } finally {
      vi.useRealTimers()
    }
  })
})
