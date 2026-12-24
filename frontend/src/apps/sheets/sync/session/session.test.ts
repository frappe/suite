import 'fake-indexeddb/auto'

import { createHash } from 'node:crypto'
import { setTimeout as realWait } from 'node:timers/promises'
import { gunzipSync, gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import formatUndo from '../__fixtures__/format-undo.json'
import type { SavedCopy } from '../copy'
import { DATA, emptyCopy, MAIN, set, TestWorkbook } from '../test-workbook'
import { APPLY_VERSION } from '../version'
import { openDevice } from './device'
import { openSession, openSheet, Session } from './session'
import { MemoryDevice } from './simulation/device'
import { answerRequest, jsonAnswer } from './simulation/http'
import { TestServer, type EditMax } from './simulation/server'
import type {
  CellArea,
  Edit,
  Notice,
  SessionEvents,
  SessionHost,
  SheetSession,
  SyncAnswer,
  SyncRequest,
} from './types'

type Answering = (request: SyncRequest) => SyncAnswer | undefined

const ADA = 'ada@example.com'
let lastNode = 0

class Net {
  readonly server: TestServer

  constructor({ editMax }: { editMax?: EditMax } = {}) {
    this.server = new TestServer(emptyCopy.head.tabs, { editMax })
  }

  readonly copies = new Map([[0, emptyCopy]])
  readonly node = `sheet-${++lastNode}`
  isOnline = true
  readonly away = new Set<string>()
  answer: Answering = () => undefined
  private device?: MemoryDevice
  private readonly sessions = new Map<SheetSession, string>()

  host(user = ADA): SessionHost {
    return {
      node: this.node,
      user,
      joinRooms: () => {},
      request: async (sent) => {
        if (!this.isOnline || this.away.has(user)) throw new TypeError('Failed to fetch')
        const request = sent.body ? { ...sent, body: unzipped(sent.body) } : sent
        const before = this.server.head
        const answer = this.answer(request) ?? answerRequest(request, this.server, this.copies)
        if (this.server.head > before) this.announce(before)
        return answer
      },
    }
  }

  announce(after: number): void {
    const { lineage, epoch, head } = this.server
    const message = { lineage, epoch, head, changes: this.server.changes(after) }
    queueMicrotask(() => {
      for (const [session, user] of this.sessions)
        if (this.isOnline && !this.away.has(user))
          session.heard({ kind: 'changes', message: structuredClone(message) })
    })
  }

  async open(user?: string, events: SessionEvents = {}, device?: MemoryDevice): Promise<Tab> {
    const host = this.host(user)
    this.device = device
    const opened = await (device ? openSession(host, device) : openSheet(host))
    if (opened.state !== 'open') throw new Error('The sheet is on the old system')
    this.sessions.set(opened.session, host.user)
    if (this.isOnline) opened.session.heard({ kind: 'joined' })
    const tab = new Tab(opened.session)
    opened.session.listen(events)
    await settle(1)
    return tab
  }

  private async stored(): Promise<void> {
    const device = this.device ?? (await openDevice(ADA, this.node))
    for (let i = 0; i < 200; i++) {
      const held = await device?.copy()
      const rev = held && (held.changes.at(-1)?.rev ?? held.copy.head.rev)
      if (rev === this.server.head) return
      await settle()
    }
    throw new Error('The sheet was never stored')
  }

  crash({ session }: Tab): void {
    this.sessions.delete(session)
    if (session instanceof Session) session.stop()
  }

  async go(isOnline: boolean): Promise<void> {
    if (!isOnline) await this.stored()
    this.isOnline = isOnline
    for (const session of this.sessions.keys())
      session.heard({ kind: isOnline ? 'online' : 'offline' })
    await settle()
  }

  async goAway(user: string, isAway: boolean): Promise<void> {
    if (isAway) this.away.add(user)
    else this.away.delete(user)
    for (const [session, of] of this.sessions)
      if (of === user) session.heard({ kind: isAway ? 'offline' : 'online' })
    await settle()
  }
}

class Tab {
  readonly notices: Notice['kind'][] = []
  readonly told: Notice[] = []

  constructor(readonly session: SheetSession) {
    session.listen({
      noticed: (notice) => {
        this.notices.push(notice.kind)
        this.told.push(notice)
      },
    })
  }

  type(cell: string, text: string) {
    return this.session.edit(typed(cell, text))
  }

  text(cell: string): string | null {
    return this.session.workbook.cellText(MAIN, ...placeOf(cell))
  }

  shown(cell: string): string | null {
    return this.session.workbook.shown(MAIN, ...placeOf(cell))
  }
}

function unzipped(body: Uint8Array): Uint8Array<ArrayBuffer> {
  const isGzip = body[0] === 0x1f && body[1] === 0x8b
  return new Uint8Array(isGzip ? gunzipSync(body) : body)
}

function placeOf(cell: string): [string, string] {
  return [`0.${cell.slice(1)}`, `0.${cell.charCodeAt(0) - 64}`]
}

function typed(cell: string, text: string): Edit {
  const [row, col] = placeOf(cell)
  return { op: 'set', sheet: MAIN, cells: [{ row, col, text }] }
}

const deleteRow: Edit = { op: 'delete', sheet: MAIN, axis: 'row', ids: [[0, 9, 1]] }

async function settle(ms = 0): Promise<void> {
  for (let i = 0; i < 12; i++) await new Promise((resolve) => setImmediate(resolve))
  await vi.advanceTimersByTimeAsync(ms)
  for (let i = 0; i < 12; i++) await new Promise((resolve) => setImmediate(resolve))
}

async function until(isTrue: () => boolean, ms = 0): Promise<void> {
  for (let i = 0; i < 200 && !isTrue(); i++) await settle(ms)
}

class FakeLocks {
  private readonly held = new Map<string, () => void>()
  private readonly waiting: [string, () => void][] = []

  request = (
    name: string,
    { ifAvailable, signal }: LockOptions,
    hold: (lock: unknown) => Promise<void> | undefined,
  ): Promise<void> => {
    const take = async () => {
      this.held.set(name, () => {})
      await hold({ name })
      this.free(name)
    }
    if (!this.held.has(name)) return take()
    if (ifAvailable) return Promise.resolve(hold(null))
    return new Promise((_, reject) => {
      signal?.addEventListener('abort', () => reject(new Error('aborted')))
      this.waiting.push([name, () => void take()])
    })
  }

  private free(name: string): void {
    this.held.delete(name)
    const next = this.waiting.findIndex(([wanted]) => wanted === name)
    if (next >= 0) this.waiting.splice(next, 1)[0]?.[1]()
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('a sheet on the new sync', () => {
  it('shows an edit at once, sends it and counts it until it is saved', async () => {
    const net = new Net()
    const recalculated = vi.fn()
    const ada = await net.open(undefined, { recalculated })
    const ben = await net.open('ben@example.com')

    const { state } = ada.type('A1', '2')
    ada.type('B1', '=A1*2')

    expect([state, ada.shown('B1'), ada.session.status.unsent]).toEqual(['shown', '4', 2])
    await settle(100)
    expect([ada.session.status.unsent, ben.shown('B1'), net.server.head]).toEqual([0, '4', 2])
    expect(ada.shown('B1')).toBe('4')
    expect(recalculated).not.toHaveBeenCalled()
  })

  it('makes one change and one undo step of everything between begin and finish', async () => {
    const net = new Net()
    const tab = await net.open()
    const { session } = tab

    session.begin()
    tab.type('A1', 'a')
    tab.type('A2', 'b')
    await settle(100)
    expect([tab.text('A2'), net.server.head]).toEqual(['b', 0])
    session.finish({ selection: 'A1:A2' })
    await settle(100)
    expect(net.server.head).toBe(1)
    expect(session.undo()).toMatchObject({ state: 'shown', memo: { selection: 'A1:A2' } })
    expect([tab.text('A1'), tab.text('A2')]).toEqual(['', ''])

    session.begin()
    tab.type('A1', 'never')
    session.cancel()
    await settle(100)
    expect([tab.text('A1'), net.server.head]).toEqual(['', 2])
  })

  it('keeps the last 1,000 undo steps and redoes them all', async () => {
    const net = new Net()
    const tab = await net.open()
    const { session } = tab

    for (let i = 1; i <= 1005; i++) tab.type('A1', `${i}`)
    await until(() => session.status.unsent === 0, 10)

    let undone = 0
    while (session.undo().state !== 'nothing') undone++
    await until(() => session.status.unsent === 0, 10)
    expect([undone, tab.text('A1'), session.status.canUndo]).toEqual([1000, '5', false])

    expect(session.redo().state).toBe('shown')
    await until(() => session.status.unsent === 0, 10)
    expect([tab.text('A1'), session.status.canRedo, net.server.head]).toEqual(['6', true, 2006])
  }, 20_000)

  it('does not show an import again in full for each change someone else makes meanwhile', async () => {
    const net = new Net()
    const ada = await net.open()
    const ben = await net.open('ben@example.com')
    const column = (col: number): Edit => {
      const cells = []
      for (let r = 1; r <= 1000; r++) cells.push({ row: `0.${r}`, col: `0.${col}`, text: `${r}` })
      return { op: 'set', sheet: MAIN, cells }
    }
    const tried = vi.spyOn(ada.session.workbook, 'try')
    const triedCells = () =>
      tried.mock.calls
        .flatMap(([steps]) => steps)
        .reduce((count, step) => {
          if ('cells' in step) return count + step.cells.length
          if ('texts' in step) return count + step.texts.flat().length
          return count + 1
        }, 0)

    ada.session.begin()
    for (let col = 1; col <= 10; col++) {
      ada.session.edit(column(col))
      ben.type('Z1', `ben ${col}`)
      await settle(100)
    }
    expect(triedCells()).toBeLessThan(25_000)
    tried.mockRestore()

    ada.session.finish()
    await until(() => ada.session.status.unsent === 0 && ben.text('J1000') === '1000', 100)
    expect([ada.text('Z1'), ada.text('J1000'), ben.text('A1')]).toEqual(['ben 10', '1000', '1'])
    ada.session.undo()
    await until(() => ben.text('A1') === '', 100)
    expect([ben.text('A1'), ben.text('J1000'), ben.text('Z1'), ada.notices]).toEqual([
      '',
      '',
      'ben 10',
      [],
    ])
  }, 20_000)

  it('shows what someone else writes at once while a small edit is still open', async () => {
    const net = new Net()
    const ada = await net.open()
    const ben = await net.open('ben@example.com')

    ada.session.begin()
    ada.type('A1', 'mine')
    ben.type('B1', 'theirs')
    await settle(100)
    expect(ada.text('B1')).toBe('theirs')
    ada.session.edit({
      ...typed('B1', 'mine'),
      cells: [{ row: '0.1', col: '0.2', text: 'mine', saw: '' }],
    })
    ada.session.finish()
    await until(() => ada.session.status.unsent === 0, 100)
    await settle(100)

    expect([ada.text('B1'), ben.text('B1'), ben.text('A1'), ada.notices]).toEqual([
      'theirs',
      'theirs',
      'mine',
      ['changed'],
    ])
  })

  const big: Edit = {
    op: 'set',
    sheet: MAIN,
    cells: Array.from({ length: 6000 }, (_, i) => ({
      row: `0.${(i % 1000) + 1}`,
      col: `0.${Math.floor(i / 1000) + 10}`,
      text: 'x',
    })),
  }

  it('keeps what someone else wrote over a cell an import holds, and tells the importer', async () => {
    const net = new Net()
    const ada = await net.open()
    const ben = await net.open('ben@example.com')

    ada.session.begin()
    ada.session.edit(big)
    ada.type('A1', 'imported')
    await settle(100)
    ben.type('A1', 'theirs')
    await settle(100)
    ada.type('A2', 'imported')
    ada.session.finish()
    await until(() => ada.session.status.unsent === 0, 100)
    await settle(100)

    expect([ada.text('A1'), ben.text('A1'), ben.text('A2')]).toEqual(['theirs', 'theirs', ''])
    expect(ada.notices).toEqual(['changed'])
  })

  it('lets an import write over a cell someone else changed before the import got to it', async () => {
    const net = new Net()
    const ada = await net.open()
    const ben = await net.open('ben@example.com')

    ada.session.begin()
    ada.session.edit(big)
    ada.type('A1', 'imported')
    await settle(100)
    ben.type('A2', 'theirs')
    await settle(100)
    expect(ada.text('A2')).toBe('')
    ada.type('A2', 'imported')
    ada.type('A3', 'imported')
    ada.session.finish()
    await until(() => ada.session.status.unsent === 0, 100)
    await settle(100)

    expect([ada.text('A2'), ben.text('A2'), ben.text('A3'), ada.notices]).toEqual([
      'imported',
      'imported',
      'imported',
      [],
    ])
  })

  it('sends the undo of a first format as the change the server test pushes', async () => {
    const net = new Net()
    const tab = await net.open()
    const bold: Edit = {
      op: 'format',
      sheet: MAIN,
      ranges: [[[[0, 1, 1]], [[0, 1, 1]]]],
      set: { bold: true },
    }

    tab.session.edit(bold)
    await settle(100)
    tab.session.undo()
    await settle(100)

    expect(net.server.changes(0).map(({ change }) => change)).toEqual(formatUndo)
  })

  it('sends half an emoji as a mark that every server takes', async () => {
    const net = new Net()
    const tab = await net.open()
    tab.type('A1', 'a\ud83d')
    tab.session.edit({ op: 'tab', do: 'rename', sheet: MAIN, name: 'b\ud83d' })
    await settle(100)
    const names = net.server.lists.live().map(({ name }) => name)
    expect([tab.text('A1'), names[0]]).toEqual(['a\ufffd', 'b\ufffd'])
  })

  it('keeps cell edits made offline and refuses layout changes with a reason', async () => {
    const net = new Net()
    const tab = await net.open()
    await net.go(false)

    expect(tab.type('A1', 'offline').state).toBe('shown')
    expect(tab.session.edit(deleteRow)).toMatchObject({
      state: 'refused',
      notice: { kind: 'needs-internet' },
    })
    expect(tab.session.status).toMatchObject({ unsent: 1, trouble: 'offline' })

    await net.go(true)
    await settle(100)
    expect(net.server.head).toBe(1)
    expect(tab.session.status).toMatchObject({ unsent: 0, trouble: null, canChangeLayout: true })
  })

  it('back online, tells one count for all the changes someone else wrote over meanwhile', async () => {
    const net = new Net()
    const ada = await net.open()
    const ben = await net.open('ben@example.com')
    await net.goAway(ADA, true)
    const cells = Array.from({ length: 12 }, (_, i) => `A${i + 1}`)
    for (const cell of cells) ada.type(cell, 'mine')
    for (const cell of cells) ben.type(cell, 'theirs')
    await settle(2000)

    await net.goAway(ADA, false)
    await until(() => ada.session.status.unsent === 0, 100)
    await settle(2000)
    expect(ada.text('A12')).toBe('theirs')
    expect(ada.told).toEqual([
      expect.objectContaining({
        kind: 'changed',
        actions: expect.any(Array),
        cells: expect.any(Array),
      }),
    ])
    expect(ada.told[0]?.cells).toHaveLength(12)
    expect(ada.told[0]?.actions).toHaveLength(12)
  })

  it('tells a single change someone else wrote over as before, without a count', async () => {
    const net = new Net()
    const ada = await net.open()
    const ben = await net.open('ben@example.com')
    await net.goAway(ADA, true)
    ada.type('A1', 'mine')
    ben.type('A1', 'theirs')
    await settle(2000)

    await net.goAway(ADA, false)
    await until(() => ada.session.status.unsent === 0, 100)
    await settle(2000)
    expect(ada.told).toEqual([
      { kind: 'changed', actions: [expect.any(String)], cells: [expect.anything()] },
    ])
  })

  it('catches up in batches without recalculating for each one', async () => {
    const net = new Net()
    const recalculated = vi.fn()
    const slow = await net.open('ben@example.com', { recalculated })
    const ada = await net.open()
    await net.go(false)
    net.isOnline = true
    ada.session.heard({ kind: 'online' })
    await settle()
    for (let i = 1; i <= 200; i++) ada.type('A1', String(i))
    ada.type('B1', '=A1*2')
    await settle(1000)
    recalculated.mockClear()

    slow.session.heard({ kind: 'online' })
    await settle(1000)

    expect(slow.shown('B1')).toBe('400')
    expect(recalculated.mock.calls.length).toBeLessThanOrEqual(2)
  })

  it('opens view-only with more than 1 million filled cells', async () => {
    const net = new Net()
    const texts = Array.from({ length: 1_000_001 }, () => 'a')
    const copy = { ...emptyCopy, chunks: { unused: { v: 1 as const, rows: [['0.1', texts]] } } }
    net.answer = ({ address }) =>
      address === 'copy' ? jsonAnswer(200, { files: 1, ...copy }) : undefined

    const tab = await net.open()

    expect(tab.session.status).toMatchObject({ canEdit: false, trouble: 'too-many-cells' })
    expect(tab.type('A1', 'x')).toMatchObject({ state: 'refused', notice: { kind: 'read-only' } })
  })
})

describe('an edit too large for one change', () => {
  const zipped = (value: unknown) => gzipSync(JSON.stringify(value)).length
  const editMax: EditMax = { bytes: 2 ** 20, sizeOf: zipped }
  const sent = async (tab: Tab) => {
    for (let i = 0; i < 400 && (tab.session.status.unsent || !i); i++) {
      await settle(100)
      await realWait(5)
    }
    await settle(100)
  }
  const long = (mark: string, length = 900) => {
    let text = mark
    for (let i = 0; text.length < length; i++)
      text += createHash('sha256').update(`${mark}:${i}`).digest('base64url')
    return text.slice(0, length)
  }
  const textOf = (mark: string, row: number, col: number) => long(`${mark}${row}.${col}`)
  const wide = (mark: string): Edit => {
    const cells = []
    for (let r = 1; r <= 1000; r++)
      for (const c of [1, 2]) cells.push({ row: `0.${r}`, col: `0.${c}`, text: textOf(mark, r, c) })
    return { op: 'set', sheet: MAIN, cells }
  }

  it('lands whole in pieces, other tabs get all of it, and one undo takes it all back', async () => {
    const net = new Net({ editMax })
    const ada = await net.open()
    const ben = await net.open()
    expect(zipped(wide('x'))).toBeGreaterThan(editMax.bytes)

    expect(ada.session.edit(wide('x')).state).toBe('shown')
    await sent(ada)
    const pieces = net.server.head
    expect(pieces).toBeGreaterThan(1)
    expect([ada.notices, ben.text('A1'), ben.text('B1000')]).toEqual([
      [],
      textOf('x', 1, 1),
      textOf('x', 1000, 2),
    ])

    ada.type('C1', 'small')
    await sent(ada)
    expect(net.server.head).toBe(pieces + 1)

    ada.session.undo()
    ada.session.undo()
    await sent(ada)
    expect([ada.notices, ben.text('A1'), ben.text('B1000'), ben.text('C1')]).toEqual([
      [],
      '',
      '',
      '',
    ])
    expect(ada.session.status.canUndo).toBe(false)

    ada.session.redo()
    await sent(ada)
    expect([ada.notices, ben.text('A1'), ben.text('B1000')]).toEqual([
      [],
      textOf('x', 1, 1),
      textOf('x', 1000, 2),
    ])
  }, 20_000)

  it('keeps its own pieces as shown when they land, without writing them again', async () => {
    const net = new Net({ editMax })
    const ada = await net.open()
    const ben = await net.open()
    expect(ada.session.edit(wide('k')).state).toBe('shown')
    const { workbook } = ada.session
    const applied = vi.spyOn(workbook, 'apply')
    const tried = vi.spyOn(workbook, 'try')
    await sent(ada)
    expect(net.server.head).toBeGreaterThan(1)
    expect([applied.mock.calls.length, tried.mock.calls.length]).toEqual([0, 0])
    expect([ada.text('A1'), ada.text('B1000'), ben.text('A1'), ben.text('B1000')]).toEqual([
      textOf('k', 1, 1),
      textOf('k', 1000, 2),
      textOf('k', 1, 1),
      textOf('k', 1000, 2),
    ])

    ada.session.undo()
    await sent(ada)
    expect([ada.notices, ada.text('A1'), ben.text('B1000')]).toEqual([[], '', ''])
  }, 20_000)

  it('splits an action made of many edits, as an import is, and one undo takes it all back', async () => {
    const net = new Net({ editMax })
    const ada = await net.open()
    const ben = await net.open()
    ada.session.begin()
    ada.session.edit(wide('i'))
    ada.session.edit(typed('C1', 'last'))
    expect(ada.session.finish().state).toBe('shown')
    await sent(ada)
    expect(net.server.head).toBeGreaterThan(1)
    expect([ben.text('A1'), ben.text('B1000'), ben.text('C1')]).toEqual([
      textOf('i', 1, 1),
      textOf('i', 1000, 2),
      'last',
    ])

    ada.session.undo()
    await sent(ada)
    expect([ada.notices, ben.text('A1'), ben.text('B1000'), ben.text('C1')]).toEqual([
      [],
      '',
      '',
      '',
    ])
  }, 20_000)

  describe('an action that deletes a tab and writes a cell again', () => {
    const deleteData: Edit = { op: 'tab', do: 'delete', sheet: DATA }

    it('keeps the last write in every piece of a split action, and one undo takes it all back', async () => {
      const net = new Net({ editMax })
      const ada = await net.open()
      const ben = await net.open('ben@example.com')
      ada.session.begin()
      ada.session.edit(deleteData)
      ada.type('C1', '=sum(d1:d2)')
      ada.session.edit(wide('i'))
      ada.type('C1', 'second')
      ada.type('A1', 'again')
      ada.type('C2', 'after')
      ada.session.finish()
      await sent(ada)
      expect(net.server.head).toBeGreaterThan(1)
      const cells = ['A1', 'B1000', 'C1', 'C2']
      const landed = ['again', textOf('i', 1000, 2), 'second', 'after']
      for (const tab of [ada, ben, await net.open('cas@example.com')])
        expect(cells.map((cell) => tab.text(cell))).toEqual(landed)

      ada.session.undo()
      await sent(ada)
      expect(cells.map((cell) => ben.text(cell))).toEqual(['', '', '', ''])
      expect([ben.session.workbook.lists.live().length, ada.notices]).toEqual([2, []])
    }, 20_000)

    it("keeps someone else's text typed meanwhile, and tells the writer", async () => {
      const net = new Net()
      const ada = await net.open()
      const ben = await net.open('ben@example.com')
      ada.session.begin()
      ada.session.edit(deleteData)
      ada.type('A1', 'first')
      ada.type('A1', 'second')
      ben.type('A1', 'theirs')
      await until(() => net.server.head === 1, 100)
      ada.session.finish()
      await sent(ada)
      await settle(100)
      expect([ada.text('A1'), ben.text('A1'), ada.notices]).toEqual([
        'theirs',
        'theirs',
        ['changed'],
      ])
    })

    it.each([
      { when: 'before it hears that the first piece landed', isHeard: false },
      { when: 'between two pieces', isHeard: true },
    ])(
      'keeps the last write when its tab closes $when',
      async ({ isHeard }) => {
        const net = new Net({ editMax })
        const ada = await net.open()
        let pushes = 0
        net.answer = (request) => {
          if (request.address !== 'push' || ++pushes > 1)
            return pushes > 1 ? jsonAnswer(503, {}) : undefined
          if (isHeard) return undefined
          net.server.push(JSON.parse(new TextDecoder().decode(request.body)))
          net.isOnline = false
          return jsonAnswer(503, {})
        }
        ada.session.begin()
        ada.session.edit(deleteData)
        ada.type('C1', '=sum(d1:d2)')
        ada.session.edit(wide('i'))
        ada.type('C1', 'second')
        ada.type('C2', 'after')
        ada.session.finish()
        for (let i = 0; i < 100 && pushes < (isHeard ? 2 : 1); i++) {
          await settle(100)
          await realWait(5)
        }
        await settle(100)
        await realWait(50)
        net.crash(ada)
        net.answer = () => undefined
        net.isOnline = true
        const again = await net.open()
        await sent(again)
        const ben = await net.open('ben@example.com')
        expect([ben.text('C1'), ben.text('C2'), ben.text('B1000'), again.notices]).toEqual([
          'second',
          'after',
          textOf('i', 1000, 2),
          [],
        ])
      },
      20_000,
    )

    it("keeps someone else's text typed between two of its pieces", async () => {
      const net = new Net({ editMax })
      const ada = await net.open()
      const ben = await net.open('ben@example.com')
      let isBetween = true
      net.answer = (request) => {
        if (request.address !== 'push' || !isBetween || !net.server.head) return undefined
        isBetween = false
        ben.type('C1', 'theirs')
        return jsonAnswer(503, {})
      }
      ada.session.begin()
      ada.session.edit(deleteData)
      ada.type('C1', 'first')
      ada.session.edit(wide('i'))
      ada.type('C1', 'second')
      ada.session.finish()
      await sent(ada)
      await sent(ben)
      expect([isBetween, ada.text('C1'), ben.text('C1'), ada.notices]).toEqual([
        false,
        'theirs',
        'theirs',
        ['changed'],
      ])
    }, 20_000)
  })

  it('drops the rest of an action when one of its pieces is refused, and undo takes back what landed', async () => {
    const net = new Net({ editMax })
    const ada = await net.open()
    let isRefused = false
    net.answer = (request) => {
      if (request.address !== 'push' || isRefused) return undefined
      const push = JSON.parse(new TextDecoder().decode(request.body))
      if (push.changes.length < 2) return undefined
      isRefused = true
      const landed = net.server.push({ ...push, changes: push.changes.slice(0, 1) })
      const rest = push.changes
        .slice(1)
        .map(({ seq }: { seq: number }) => ({ seq, refused: 'old' }))
      return jsonAnswer(200, { ...landed, answers: [...landed.answers, ...rest] })
    }
    ada.session.edit(wide('p'))
    await sent(ada)
    expect([net.server.head, ada.notices]).toEqual([1, ['too-old']])
    expect([ada.text('A1'), ada.text('B1000')]).toEqual([textOf('p', 1, 1), ''])

    ada.session.undo()
    await sent(ada)
    const ben = await net.open()
    expect([ada.notices, ada.text('A1'), ben.text('A1'), ben.text('A500')]).toEqual([
      ['too-old'],
      '',
      '',
      '',
    ])
  })

  it('keeps a cut and paste one move, refused whole when it is too large', async () => {
    const net = new Net({ editMax })
    const ada = await net.open()
    ada.session.edit(wide('m'))
    await sent(ada)
    const head = net.server.head
    const from = { sheet: MAIN, rows: [[0, 1, 1000]], cols: [[0, 1, 2]] } satisfies CellArea
    ada.session.edit({ op: 'moveCells', from, to: { sheet: MAIN, row: '0.1', col: '0.4' } })
    await sent(ada)
    expect([net.server.head, ada.notices, ada.text('A1'), ada.text('D1') ?? '']).toEqual([
      head,
      ['too-large'],
      textOf('m', 1, 1),
      '',
    ])
  })

  it('still refuses one cell that alone is too large, with the same notice', async () => {
    const net = new Net({ editMax })
    const ada = await net.open()
    ada.type('A1', long('y', 2_000_000))
    await sent(ada)
    expect([ada.text('A1') ?? '', net.server.head, ada.notices]).toEqual(['', 0, ['too-large']])
  })
})

describe('unsent changes', () => {
  it('survive a crash, are saved once and come before newer ones', async () => {
    const net = new Net()
    const first = await net.open()
    await net.go(false)
    first.type('A1', 'from the first tab')
    first.type('A2', 'old')
    await settle()
    net.crash(first)

    const second = await net.open()
    expect(second.session.status.isOpenedOffline).toBe(true)
    expect(second.text('A1')).toBe('from the first tab')
    second.type('A2', 'newer')
    await settle()
    net.crash(second)

    net.isOnline = true
    const third = await net.open()
    await settle(1000)
    expect([third.text('A1'), third.text('A2'), third.session.status.unsent]).toEqual([
      'from the first tab',
      'newer',
      0,
    ])
    expect(net.server.head).toBe(3)
    await net.go(false)
    net.crash(third)
    const offline = await net.open()
    offline.type('B1', 'typed offline')
    await settle()
    net.crash(offline)
    const taker = await net.open()
    expect(taker.text('B1')).toBe('typed offline')
    await net.go(true)
    await settle(1000)
    expect([net.server.head, taker.session.status.unsent]).toEqual([4, 0])
    net.crash(taker)

    const later = await net.open()
    await settle(1000)
    expect([later.text('A2'), net.server.head]).toEqual(['newer', 4])
  })

  it('of several tabs opened offline are sent in the order the tabs were opened', async () => {
    const net = new Net()
    const opened = await net.open()
    await net.go(false)
    net.crash(opened)
    for (const text of ['1', '2', '3', '4', '5', '6']) {
      const tab = await net.open()
      tab.type('A1', text)
      await settle(10)
      net.crash(tab)
    }
    net.isOnline = true
    const last = await net.open()
    await settle(2000)
    expect(last.text('A1')).toBe('6')
  })

  it('are saved once when the answer was lost with the tab', async () => {
    const net = new Net()
    const tab = await net.open()
    net.answer = (request) => {
      if (request.address !== 'push') return undefined
      answerRequest(request, net.server, net.copies)
      throw new TypeError('Failed to fetch')
    }
    tab.type('A1', 'once')
    await settle()
    net.crash(tab)
    net.answer = () => undefined

    const next = await net.open()
    await settle(1000)

    expect([next.text('A1'), net.server.head, next.session.status.unsent]).toEqual(['once', 1, 0])
  })

  it('of one tab stay its own while it is open, and go to the other when it closes', async () => {
    vi.stubGlobal('navigator', { locks: new FakeLocks() })
    const net = new Net()
    const [first, second] = [await net.open(), await net.open()]
    expect(first.session.newIds(1)?.[0]).not.toBe(second.session.newIds(1)?.[0])
    await net.go(false)
    first.type('A1', 'first')
    second.type('B1', 'second')
    await settle()
    expect([first.text('B1'), second.text('A1')]).toEqual(['', ''])

    await first.session.close()
    await until(() => second.session.status.unsent === 2)
    expect([second.text('A1'), second.session.status.unsent]).toEqual(['first', 2])

    await net.go(true)
    await settle(1000)
    expect([net.server.head, second.session.status.unsent]).toEqual([2, 0])
  })

  it('of a closed tab land where they were typed, also when the other tab was behind', async () => {
    vi.stubGlobal('navigator', { locks: new FakeLocks() })
    const net = new Net()
    const [ahead, behind] = [await net.open(), await net.open()]
    const ben = await net.open('ben@example.com')
    for (const [cell, text] of Object.entries({ A1: '3', A2: '2', A3: '1' })) ben.type(cell, text)
    await settle(100)
    const heard = vi.spyOn(behind.session, 'heard').mockImplementation(() => {})
    ben.session.edit({
      op: 'sort',
      sheet: MAIN,
      rows: [[0, 1, 3]],
      cols: [[0, 1, 1]],
      by: [{ col: '0.1', direction: 'asc' }],
    })
    await settle(100)
    heard.mockRestore()
    await net.go(false)
    ahead.type('C1', 'beside 1')
    await settle()
    await ahead.session.close()
    await until(() => behind.session.status.unsent === 1)

    await net.go(true)
    await settle(2000)

    expect([behind.text('A1'), behind.text('C1'), behind.text('C3')]).toEqual(['1', 'beside 1', ''])
    expect(net.server.head).toBe(5)
  })

  it('typed while another tab reads what was left are taken over too', async () => {
    vi.stubGlobal('navigator', { locks: new FakeLocks() })
    const net = new Net()
    const device = new MemoryDevice()
    const first = await net.open(undefined, {}, device)
    await net.go(false)
    first.type('A1', 'one')
    await settle()
    const read = device.leftovers.bind(device)
    vi.spyOn(device, 'leftovers').mockImplementationOnce(async () => {
      const found = await read()
      first.type('A2', 'two')
      await first.session.close()
      return found
    })

    const second = await net.open(undefined, {}, device)

    expect([second.text('A1'), second.text('A2')]).toEqual(['one', 'two'])
  })

  it('the browser could not store are stored again, and said to be at risk until then', async () => {
    const net = new Net()
    const device = new MemoryDevice()
    const tab = await net.open(undefined, {}, device)
    net.answer = ({ address }) =>
      address === 'push' ? jsonAnswer(423, { collab: 'busy', retry_ms: 60_000 }) : undefined
    const full = vi.spyOn(device, 'keepUnsent').mockRejectedValue(new Error('QuotaExceededError'))
    tab.type('A1', 'large')
    await settle()
    expect(tab.session.status.isKeptOnDevice).toBe(false)

    full.mockRestore()
    tab.type('A2', 'small')
    await settle()
    expect(tab.session.status.isKeptOnDevice).toBe(true)
    expect((await device.leftovers())[0]?.work.unsent).toHaveLength(2)
  })

  it('typed over a refused too-large change are stored without it, and land after a reload', async () => {
    const net = new Net()
    const device = new MemoryDevice()
    const tab = await net.open(undefined, {}, device)
    net.answer = ({ address, body }) => {
      if (address !== 'push') return undefined
      if ((body?.length ?? 0) > 2000) return jsonAnswer(413, {})
      return jsonAnswer(423, { collab: 'busy', retry_ms: 60_000 })
    }
    tab.type('A3', 'x'.repeat(3000))
    tab.type('A3', 'mine')
    await settle(100)
    expect(tab.text('A3')).toBe('mine')

    net.crash(tab)
    net.answer = () => undefined
    const again = await net.open(undefined, {}, device)
    await settle(100)

    expect([again.text('A3'), again.session.status.unsent, again.notices]).toEqual(['mine', 0, []])
    expect(net.server.changes(0)).toHaveLength(1)
  })

  it('in an unfinished action survive opening the sheet again', async () => {
    const net = new Net()
    const tab = await net.open()
    tab.session.begin()
    tab.type('A1', 'kept')
    net.server.epoch++
    tab.session.heard({ kind: 'visible' })
    await settle(1000)
    tab.session.finish()
    await settle(1000)
    expect([tab.text('A1'), net.server.head]).toEqual(['kept', 1])
  })

  it('are set aside when someone may no longer edit', async () => {
    const net = new Net()
    const tab = await net.open()
    net.answer = ({ address }) => (address === 'push' ? jsonAnswer(403, {}) : undefined)
    tab.type('B2', 'mine')
    await settle(100)

    expect(tab.session.status).toMatchObject({ canEdit: false, unsent: 0, trouble: 'lost-edit' })
    expect(tab.text('B2')).toBe('')
    expect(await tab.session.kept()).toMatchObject([
      { reason: 'lost-edit', cells: [{ tab: 'Main', row: 1, col: 1, text: 'mine' }] },
    ])
  })
})

describe('without internet', () => {
  it('opens with what arrived while the copy was still being stored', async () => {
    const device = await openDevice('ada@example.com', 'stored')
    const place = { lineage: 'L1', epoch: 1, apply: 1, canWrite: true }
    const change = { rev: 1, session: 1, seq: 1, change: { v: 1, frame: 0, ops: [] } }
    await Promise.all([
      device?.keepCopy(place, emptyCopy, []),
      device?.keepChanges(place, [change]),
    ])
    expect((await device?.copy())?.changes).toEqual([change])
  })

  it('opens only what this person opened before, and nothing after access was lost', async () => {
    const net = new Net()
    const tab = await net.open()
    tab.type('A1', 'seen')
    await settle(100)
    await net.go(false)
    net.crash(tab)

    await expect(openSheet(net.host('eve@example.com'))).rejects.toThrow('Failed to fetch')
    const offline = await net.open()
    expect([offline.text('A1'), offline.session.status.canChangeLayout]).toEqual(['seen', false])
    net.crash(offline)

    net.isOnline = true
    net.answer = () => jsonAnswer(404, { collab: 'not_found' })
    await expect(openSheet(net.host())).rejects.toMatchObject({ status: 404 })
    net.isOnline = false
    await expect(openSheet(net.host())).rejects.toThrow('Failed to fetch')
  })
})

describe('what the server answers to a change', () => {
  const refuseOnce = (net: Net, refused: string) => {
    let left = 1
    net.answer = (request) => {
      if (request.address !== 'push' || left-- <= 0) return undefined
      const { changes } = JSON.parse(new TextDecoder().decode(request.body))
      const answers = changes.map(({ seq }: { seq: number }) => ({ seq, refused }))
      return jsonAnswer(200, { epoch: net.server.epoch, head: net.server.head, answers })
    }
  }

  it.each(['lineage', 'session', 'epoch'])(
    '%s: opens the sheet again and saves it',
    async (refused) => {
      const net = new Net()
      const reopened = vi.fn()
      const tab = await net.open(undefined, { reopened })
      refuseOnce(net, refused)
      tab.type('A1', 'kept')
      await settle(2000)
      expect([reopened.mock.calls.length, tab.text('A1'), net.server.head]).toEqual([1, 'kept', 1])
    },
  )

  it.each(['a', 'b', 'c', 'd', 'e', 'restore', 'behind', 'something new'])(
    '%s: sends it again',
    async (refused) => {
      const net = new Net()
      const tab = await net.open()
      refuseOnce(net, refused)
      tab.type('A1', 'kept')
      await settle(2000)
      expect([tab.text('A1'), net.server.head, tab.notices]).toEqual(['kept', 1, []])
    },
  )

  it.each([
    ['v', 'refused'],
    ['size', 'too-large'],
    ['old', 'too-old'],
    ['frame', 'refused'],
    ['id', 'refused'],
    ['name', 'name-taken'],
    ['was', 'renamed'],
    ['last-tab', 'last-tab'],
    ['copy', 'no-version'],
    ['grid', 'grid-full'],
    ['malformed', 'refused'],
  ])('%s: takes it back and says %s', async (refused, notice) => {
    const net = new Net()
    const tab = await net.open()
    refuseOnce(net, refused)
    tab.type('A1', 'no')
    await settle(2000)
    expect([tab.text('A1'), net.server.head, tab.notices]).toEqual(['', 0, [notice]])
  })

  it('a rev this sheet already has: counts it as saved, and sends it once', async () => {
    const net = new Net()
    const tab = await net.open()
    tab.type('A1', 'first')
    await settle(100)
    let pushes = 0
    net.answer = ({ address }) => {
      if (address !== 'push') return undefined
      pushes++
      return jsonAnswer(200, { epoch: 1, head: 1, answers: [{ seq: 2, rev: 1 }] })
    }
    tab.type('A2', 'landed before')
    await settle(500)
    expect([pushes, tab.session.status.unsent]).toEqual([1, 0])
  })

  it('a change that is taken back: formulas that used it are right again', async () => {
    const net = new Net()
    const tab = await net.open()
    tab.type('A1', '2')
    tab.type('B1', '=A1*2')
    await settle(100)
    net.answer = ({ address }) =>
      address === 'push' ? jsonAnswer(413, { collab: 'size' }) : undefined
    tab.type('A1', '50')
    await settle(100)
    expect([tab.text('A1'), tab.shown('B1'), tab.notices]).toEqual(['2', '4', ['too-large']])
  })

  it('another version of the code: asks for a reload and keeps the change', async () => {
    const net = new Net()
    const tab = await net.open()
    refuseOnce(net, 'version')
    tab.type('A1', 'kept')
    await settle(2000)
    expect(tab.session.status).toMatchObject({ trouble: 'new-version', unsent: 1 })
  })

  it('a deploy of newer code while a tab is open: the old tab asks for a reload and saves nothing', async () => {
    const net = new Net()
    const tab = await net.open()
    tab.type('A1', 'before')
    await settle(100)
    net.server.apply = APPLY_VERSION + 1
    net.server.epoch++
    tab.type('A1', 'after')
    tab.session.heard({ kind: 'visible' })
    await settle(2000)
    expect([tab.session.status.trouble, tab.session.status.unsent, net.server.head]).toEqual([
      'new-version',
      1,
      1,
    ])
  })

  it('a push that is too large: sends its changes one by one', async () => {
    const net = new Net()
    const tab = await net.open()
    await net.go(false)
    for (const cell of ['A1', 'A2', 'A3']) tab.type(cell, 'x')
    net.answer = (request) => {
      if (request.address !== 'push') return undefined
      const { changes } = JSON.parse(new TextDecoder().decode(request.body))
      return changes.length > 1 ? jsonAnswer(413, { collab: 'size' }) : undefined
    }
    await net.go(true)
    await settle(2000)
    expect([net.server.head, tab.notices]).toEqual([3, []])
  })

  it.each([
    ['busy', jsonAnswer(423, { collab: 'busy', retry_ms: 300 })],
    ['a server error', jsonAnswer(502, 'Bad gateway')],
    ['nothing it knows', jsonAnswer(200, { hello: 'world' })],
  ])('%s: waits and sends again', async (_, answer) => {
    const net = new Net()
    const tab = await net.open()
    let left = 2
    net.answer = ({ address }) => (address === 'push' && left-- > 0 ? answer : undefined)
    tab.type('A1', 'kept')
    await settle(5000)
    expect([net.server.head, tab.notices, tab.session.status.unsent]).toEqual([1, [], 0])
  })
})

it('a sheet opens, saves and catches up although the server is busy or restarting', async () => {
  const net = new Net()
  const left = { session: 1, pull: 2 }
  net.answer = ({ address }) => {
    if (address === 'session' && left.session-- > 0)
      return jsonAnswer(423, { collab: 'busy', retry_ms: 300 })
    return address === 'pull' && left.pull-- > 0 ? jsonAnswer(502, 'Bad gateway') : undefined
  }
  const tab = await net.open()
  tab.type('A1', 'saved')
  await until(() => net.server.head === 1, 1000)
  await settle(1000)
  expect([net.server.head, tab.session.status.unsent]).toEqual([1, 0])
})

it('a missed live update is found again', async () => {
  const net = new Net()
  const [ada, ben] = [await net.open(), await net.open('ben@example.com')]
  const heard = vi.spyOn(ben.session, 'heard').mockImplementation(() => {})
  ada.type('A1', 'missed')
  await settle(100)
  heard.mockRestore()
  expect(ben.text('A1')).toBe('')
  await settle(300_000)
  expect(ben.text('A1')).toBe('missed')
})

it.each(['old', 'preparing', 'failed'])(
  'a sheet that is %s says so instead of opening',
  async (state) => {
    const net = new Net()
    net.answer = () => jsonAnswer(200, { state })
    expect(await openSheet(net.host())).toEqual({ state })
  },
)

it('asks for changes when its own access changed, not when that of another document did', async () => {
  const net = new Net()
  const tab = await net.open()
  let pulls = 0
  net.answer = ({ address }) => {
    if (address === 'pull') pulls++
    return undefined
  }
  tab.session.heard({ kind: 'access', message: { lineage: 'another', kind: 'threads' } })
  await settle(100)
  expect(pulls).toBe(0)
  tab.session.heard({ kind: 'access', message: { lineage: 'L1', kind: 'access' } })
  await settle(100)
  expect(pulls).toBe(1)
})

it('a tab that no longer hears its own changes asks for new ones itself', async () => {
  const net = new Net()
  const [ada, ben] = [await net.open(), await net.open('ben@example.com')]
  vi.spyOn(ada.session, 'heard').mockImplementation(() => {})
  for (const text of ['1', '2', '3']) {
    ada.type('A1', text)
    await settle(2500)
  }
  ben.type('B1', 'from ben')
  await settle(5000)
  expect(ada.text('B1')).toBe('from ben')
})

describe('a big sheet with a fast file', () => {
  const big = new TestWorkbook().do(set({ A1: '7', A2: '=A1*2' }))
  const full = big.save(0)
  const fastFile = big.saveFast(full.head, APPLY_VERSION)
  const hollow: SavedCopy = { head: full.head, chunks: {} }

  function fastNet(copy: SavedCopy, file: () => SyncAnswer) {
    const net = new Net()
    const asked: SyncRequest[] = []
    net.copies.set(0, copy)
    net.answer = (request) => {
      if (request.address === 'copy' && request.file === 'fast') {
        asked.push(request)
        return file()
      }
      if (request.address !== 'open') return undefined
      const answer = answerRequest(request, net.server, net.copies)
      const opened: Record<string, unknown> = JSON.parse(new TextDecoder().decode(answer.bytes))
      return jsonAnswer(200, { ...opened, fast: true })
    }
    return { net, asked }
  }

  const fastAnswer = (): SyncAnswer => ({ status: 200, bytes: fastFile.slice() })

  it('opens from the fast file when the server has one', async () => {
    const { net, asked } = fastNet(hollow, fastAnswer)
    const tab = await net.open()
    expect(asked).toEqual([{ address: 'copy', rev: 0, file: 'fast' }])
    expect([tab.text('A1'), tab.text('A2'), tab.shown('A2')]).toEqual(['7', '=A1*2', '14'])
  })

  it.each([
    ['there is no fast file', () => jsonAnswer(404, { collab: 'not_found' })],
    [
      'the bytes are wrong',
      () => ({ status: 200, bytes: fastFile.map((byte, i) => (i === 40 ? byte ^ 1 : byte)) }),
    ],
    [
      'the request fails',
      (): SyncAnswer => {
        throw new TypeError('Failed to fetch')
      },
    ],
  ])('opens from the saved copy without a notice when %s', async (_, file) => {
    const { net, asked } = fastNet(full, file)
    const tab = await net.open()
    expect(asked).toHaveLength(1)
    expect([tab.text('A1'), tab.shown('A2'), tab.notices, tab.session.status.trouble]).toEqual([
      '7',
      '14',
      [],
      null,
    ])
  })

  it('asks for no fast file when the server has none', async () => {
    const net = new Net()
    const asked: SyncRequest[] = []
    net.answer = (request) => {
      asked.push(request)
      return undefined
    }
    await net.open()
    expect(asked.some(({ address, file }) => address === 'copy' && file === 'fast')).toBe(false)
  })

  it('saves edits made after a fast open, and another tab sees them', async () => {
    const { net } = fastNet(hollow, fastAnswer)
    const [ada, ben] = [await net.open(), await net.open('ben@example.com')]
    ada.type('B1', '=A2+1')
    await settle(100)
    expect([ada.session.status.unsent, net.server.head, ben.shown('B1')]).toEqual([0, 1, '15'])
  })
})
