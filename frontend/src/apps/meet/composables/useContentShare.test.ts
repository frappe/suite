import { fromPartial } from '@total-typescript/shoehorn'
import type { Socket } from 'socket.io-client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref, type EffectScope } from 'vue'

import { api, client } from '@/api'
import { toast } from '@/platform/feedback'

import { createContentShare, type ContentShare } from './useContentShare'
import { useGridLayout } from './useGridLayout'

vi.mock('@/platform/feedback', () => ({ toast: { info: vi.fn() } }))

vi.mock('@/api', async (original) => ({
  ...(await original<typeof import('@/api')>()),
  client: { mutation: vi.fn() },
}))

interface FakeServer {
  share: ContentShare | null
  reads: number
  kept: number
  stops: number
  failReads: number
  heldRole: ContentShare | null
  resolveRole: (() => void) | null
  holdNextRead: boolean
  resolveRead: (() => void) | null
}

const freshServer = (): FakeServer => ({
  share: null,
  reads: 0,
  kept: 0,
  stops: 0,
  failReads: 0,
  heldRole: null,
  resolveRole: null,
  holdNextRead: false,
  resolveRead: null,
})

const server = freshServer()

function shared(changes: Partial<ContentShare> = {}): ContentShare {
  return {
    name: 'share-1',
    version: 1,
    sharer: 'ana@example.com',
    sharer_name: 'Ana',
    node: 'node-1',
    content_doctype: 'Writer Document',
    title: 'Agenda',
    role: 'edit',
    granted: true,
    token: 'token-1',
    ...changes,
  }
}

interface ShareRequest {
  node?: string
  share?: string
  role?: ContentShare['role']
}

function answer(reference: unknown, input: ShareRequest) {
  if (reference === api.meet.contentShares.current) {
    server.reads += 1
    if (server.failReads > 0) {
      server.failReads -= 1
      throw new Error('rate limited')
    }
    if (server.holdNextRead) {
      server.holdNextRead = false
      const reply = server.share
      return new Promise<ContentShare | null>((resolve) => {
        server.resolveRead = () => resolve(reply)
      })
    }
    return server.share
  }
  if (reference === api.meet.contentShares.start) {
    server.share = shared({
      sharer: 'me@example.com',
      node: String(input.node),
      token: 'local-token',
    })
    return server.share
  }
  if (reference === api.meet.contentShares.setRole) {
    if (server.heldRole) {
      const reply = server.heldRole
      return new Promise<ContentShare>((resolve) => {
        server.resolveRole = () => resolve(reply)
      })
    }
    if (server.share) {
      server.share = {
        ...server.share,
        role: input.role ?? server.share.role,
        version: server.share.version + 1,
      }
    }
    return server.share
  }
  if (reference === api.meet.contentShares.keepAlive) {
    server.kept += 1
    return server.share?.name === input.share
  }
  if (reference === api.meet.contentShares.stop) {
    server.stops += 1
    server.share = null
    return null
  }
  throw new Error('unexpected request')
}

function fakeSocket() {
  const listeners = new Map<string, (value: unknown) => void>()
  return {
    announce: (share: Partial<ContentShare> | null) =>
      listeners.get('meeting:content_share')?.({ meeting_id: 'room-1', share }),
    reconnect: () => listeners.get('connect')?.(undefined),
    socket: fromPartial<Socket>({
      on: (event: string, listener: (value: unknown) => void) => listeners.set(event, listener),
      off: (event: string) => listeners.delete(event),
    }),
  }
}

const grid = useGridLayout()
let scope: EffectScope | null = null
const joined = ref(true)

interface FakeTimer {
  id: number
  run: () => void
  ms: number
  cleared: boolean
  fired: boolean
}

interface FakeTimers {
  intervals: FakeTimer[]
  later: FakeTimer[]
  next: number
}

const timers: FakeTimers = {
  intervals: [],
  later: [],
  next: 0,
}

function pendingTimers(list: readonly FakeTimer[]): FakeTimer[] {
  return list.filter((entry) => !entry.cleared && !entry.fired)
}

function activeMs(list: readonly FakeTimer[]): number[] {
  const delays: number[] = []
  for (const entry of list) {
    if (!entry.cleared && !entry.fired) delays.push(entry.ms)
  }
  return delays
}

function fireNext(list: readonly FakeTimer[]) {
  const next = pendingTimers(list)[0]
  if (!next) throw new Error('Expected a pending timer')
  next.fired = true
  next.run()
}

function opened(localUserId = 'me@example.com') {
  const { socket, announce, reconnect } = fakeSocket()
  scope = effectScope()
  const controller = scope.run(() =>
    createContentShare({
      meetingId: 'room-1',
      socket,
      grid,
      localUserId: () => localUserId,
      canModerate: () => false,
      isJoined: () => joined.value,
      guestProof: () => null,
      setInterval: fromPartial<typeof globalThis.setInterval>((run: () => void, ms: number) => {
        const id = ++timers.next
        timers.intervals.push({ id, run, ms, cleared: false, fired: false })
        return id
      }),
      clearInterval: (timer) => {
        const entry = timers.intervals.find((item) => item.id === Number(timer))
        if (entry) entry.cleared = true
      },
      setTimeout: (run: () => void, ms: number) => {
        const id = ++timers.next
        timers.later.push({ id, run, ms, cleared: false, fired: false })
        return id
      },
      clearTimeout: (timer) => {
        const entry = timers.later.find((item) => item.id === Number(timer))
        if (entry) entry.cleared = true
      },
    }),
  )
  if (!controller) throw new Error('The test scope stopped before the share was created')
  return { controller, announce, reconnect }
}

function settled() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0))
}

describe('a call’s content share', () => {
  beforeEach(() => {
    vi.mocked(client.mutation).mockImplementation(
      fromPartial(async (reference: unknown, input: ShareRequest) => answer(reference, input)),
    )
    Object.assign(server, freshServer())
    Object.assign(timers, { intervals: [], later: [], next: 0 })
    grid.resetGridLayout()
    joined.value = true
  })

  afterEach(() => {
    scope?.stop()
    scope = null
    vi.clearAllMocks()
  })

  it('shows and pins the share once joined, clears it when it ends, and recovers on reconnect', async () => {
    server.share = shared()
    joined.value = false
    const { controller, announce, reconnect } = opened()
    await settled()
    expect([controller.share.value, server.reads]).toEqual([null, 0])

    joined.value = true
    await settled()
    expect(controller.share.value?.token).toBe('token-1')
    expect(grid.pinnedTiles.value).toEqual([{ type: 'content', id: 'share-1' }])

    server.share = null
    announce(null)
    await settled()
    expect(controller.share.value).toBeNull()
    expect(grid.pinnedTiles.value).toEqual([])

    server.share = shared({ name: 'share-2' })
    reconnect()
    await settled()
    expect(controller.share.value?.name).toBe('share-2')
  })

  it('asks again only when an announced share moves on, so a rotated token arrives', async () => {
    server.share = shared()
    const { controller, announce } = opened()
    await settled()

    announce({ name: 'share-1', version: 1 })
    await settled()
    expect(server.reads).toBe(1)

    server.share = shared({ version: 2, token: 'token-2' })
    announce({ name: 'share-1', version: 2 })
    await settled()

    expect([server.reads, controller.share.value?.token]).toEqual([2, 'token-2'])
  })

  it('keeps a newer rotation when a delayed role change answer arrives while it is read', async () => {
    server.share = shared({ sharer: 'me@example.com' })
    const { controller, announce } = opened()
    await settled()
    server.heldRole = shared({
      sharer: 'me@example.com',
      role: 'view',
      version: 2,
      token: 'token-2',
    })
    const changing = controller.setRole('view')
    await vi.waitFor(() => expect(server.resolveRole).not.toBeNull())
    server.share = shared({ sharer: 'me@example.com', version: 3, token: 'token-3' })
    server.holdNextRead = true
    announce({ name: 'share-1', version: 3 })
    await vi.waitFor(() => expect(server.resolveRead).not.toBeNull())

    server.resolveRole!()
    await changing
    server.resolveRead!()
    await settled()

    expect([controller.share.value?.version, controller.share.value?.token]).toEqual([3, 'token-3'])
  })

  it('keeps only the local sharer’s share alive every 30s and cancels the interval on stop', async () => {
    server.share = shared()
    const { controller } = opened('me@example.com')
    await settled()
    expect([controller.share.value?.sharer, timers.intervals]).toEqual(['ana@example.com', []])

    await controller.start('node-9', 'view')
    await settled()
    expect([activeMs(timers.intervals), server.kept]).toEqual([[30_000], 1])
    pendingTimers(timers.intervals)[0]!.run()
    await settled()
    expect(server.kept).toBe(2)

    await controller.stop()
    await settled()
    expect([controller.share.value, activeMs(timers.intervals)]).toEqual([null, []])
  })

  it('tells the others when someone starts or stops sharing, but not the sharer or on leave', async () => {
    server.share = shared()
    const { announce } = opened()
    await settled()
    server.share = null
    announce(null)
    await settled()
    expect(vi.mocked(toast.info).mock.calls.map(([text]) => text)).toEqual([
      'Ana is sharing Agenda',
      'Ana stopped sharing',
    ])

    scope?.stop()
    vi.mocked(toast.info).mockClear()
    const own = opened('ana@example.com')
    server.share = shared()
    own.announce({ name: 'share-1', version: 1 })
    await settled()
    server.share = null
    own.announce(null)
    await settled()
    expect(toast.info).not.toHaveBeenCalled()

    scope?.stop()
    vi.mocked(toast.info).mockClear()
    server.share = shared()
    opened()
    await settled()
    vi.mocked(toast.info).mockClear()
    joined.value = false
    await settled()
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('stops only its own share on leave or close, preserves it on reload, and clears timers on dispose', async () => {
    server.share = shared()
    const viewer = opened()
    await settled()
    await viewer.controller.leave()
    expect(server.stops).toBe(0)
    scope?.stop()

    const first = opened()
    await settled()
    await first.controller.start('node-9', 'view')
    await settled()
    expect(activeMs(timers.intervals)).toEqual([30_000])
    window.dispatchEvent(new Event('pagehide'))
    scope?.stop()
    await settled()
    expect([server.stops, activeMs(timers.intervals)]).toEqual([0, []])

    const second = opened()
    await settled()
    expect(second.controller.share.value?.name).toBe('share-1')
    scope?.stop()
    await settled()
    expect([server.stops, activeMs(timers.intervals)]).toEqual([1, []])

    server.share = shared({ sharer: 'ana@example.com' })
    const sharer = opened('ana@example.com')
    await settled()
    await sharer.controller.leave()
    expect(server.stops).toBe(2)
  })

  it('focuses the document only while one is shared, and forgets it when the share changes', async () => {
    const { controller, announce } = opened()
    await settled()
    controller.focusDocument(true)
    expect(controller.documentFocused.value).toBe(false)

    server.share = shared()
    announce({ name: 'share-1', version: 1 })
    await settled()
    controller.focusDocument(true)
    expect(controller.documentFocused.value).toBe(true)

    server.share = null
    announce(null)
    await settled()
    expect(controller.documentFocused.value).toBe(false)
  })

  it('retries failed reads at 1s, 3s, and 9s, stops when exhausted, and resets on a new event', async () => {
    server.share = shared()
    const { controller, announce } = opened()
    await settled()
    server.failReads = 4
    server.share = shared({ version: 2, token: 'token-2' })

    announce({ name: 'share-1', version: 2 })
    await settled()
    expect(activeMs(timers.later)).toEqual([1_000])

    fireNext(timers.later)
    await settled()
    expect([controller.share.value?.token, activeMs(timers.later)]).toEqual(['token-1', [3_000]])

    fireNext(timers.later)
    await settled()
    expect(activeMs(timers.later)).toEqual([9_000])

    fireNext(timers.later)
    await settled()
    expect(activeMs(timers.later)).toEqual([])

    server.failReads = 1
    server.share = shared({ version: 3, token: 'token-3' })
    announce({ name: 'share-1', version: 3 })
    await settled()
    expect(activeMs(timers.later)).toEqual([1_000])

    fireNext(timers.later)
    await settled()
    expect(controller.share.value?.token).toBe('token-3')
  })

  type CancelCase = readonly [
    name: string,
    act: (ctx: ReturnType<typeof opened>) => Promise<void> | void,
    expectedReadsDelta: number,
    expectedToken: string | null,
    first?: ContentShare,
  ]

  const CANCEL_CASES: readonly CancelCase[] = [
    [
      'a newer announcement arrives',
      ({ announce }) => {
        server.failReads = 0
        server.share = shared({ version: 3, token: 'token-3' })
        announce({ name: 'share-1', version: 3 })
      },
      1,
      'token-3',
    ],
    [
      'the share ends',
      ({ announce }) => {
        server.share = null
        announce(null)
      },
      1,
      null,
    ],
    [
      'the local sharer stops sharing',
      ({ controller }) => controller.stop(),
      0,
      null,
      shared({ sharer: 'me@example.com' }),
    ],
    [
      'the local user starts sharing',
      ({ controller }) => controller.start('node-9', 'view'),
      0,
      'local-token',
    ],
    ['the scope disposes', () => scope?.stop(), 0, 'token-1'],
  ]

  it.each(CANCEL_CASES)(
    'cancels an armed retry timer when %s',
    async (_name, act, expectedReadsDelta, expectedToken, first) => {
      server.share = first ?? shared()
      const ctx = opened()
      await settled()
      server.failReads = 1
      server.share = shared({ version: 2, token: 'token-2' })
      ctx.announce({ name: 'share-1', version: 2 })
      await settled()
      const pending = pendingTimers(timers.later)[0]!
      expect(pending.ms).toBe(1_000)

      const readsBefore = server.reads
      await act(ctx)
      await settled()
      const readsAfterAction = server.reads
      pending.run()
      await settled()

      expect([pending.cleared, readsAfterAction - readsBefore, server.reads]).toEqual([
        true,
        expectedReadsDelta,
        readsAfterAction,
      ])
      expect(ctx.controller.share.value?.token ?? null).toBe(expectedToken)
    },
  )

  it('keeps a newer share and its retry when a delayed stop event arrives', async () => {
    server.share = shared({ name: 'share-2', version: 2 })
    const { controller, announce } = opened()
    await settled()
    server.failReads = 2
    server.share = shared({ name: 'share-2', version: 3, token: 'token-3' })
    announce({ name: 'share-2', version: 3 })
    await settled()
    expect(activeMs(timers.later)).toEqual([1_000])

    announce(null)
    await settled()
    expect([controller.share.value?.name, activeMs(timers.later)]).toEqual(['share-2', [1_000]])

    fireNext(timers.later)
    await settled()
    expect(controller.share.value?.token).toBe('token-3')
  })
})
