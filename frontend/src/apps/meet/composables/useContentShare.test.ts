import { fromPartial } from '@total-typescript/shoehorn'
import type { Socket } from 'socket.io-client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, type EffectScope } from 'vue'

import { api, client } from '@/api'
import { toast } from '@/platform/feedback'

import { createContentShare, KEEP_ALIVE_MS, type ContentShare } from './useContentShare'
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

const server: FakeServer = {
  share: null,
  reads: 0,
  kept: 0,
  stops: 0,
  failReads: 0,
  heldRole: null,
  resolveRole: null,
  holdNextRead: false,
  resolveRead: null,
}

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
    server.share = shared({ sharer: 'me@example.com', node: String(input.node) })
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
}

interface FakeTimers {
  scheduled: (() => void)[]
  cleared: number
  later: FakeTimer[]
  next: number
}

const timers: FakeTimers = { scheduled: [], cleared: 0, later: [], next: 0 }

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
        expect(ms).toBe(KEEP_ALIVE_MS)
        timers.scheduled.push(run)
        return timers.scheduled.length
      }),
      clearInterval: () => {
        timers.cleared += 1
      },
      setTimeout: (run: () => void, ms: number) => {
        timers.next += 1
        timers.later.push({ id: timers.next, run, ms, cleared: false })
        return timers.next
      },
      clearTimeout: (timer) => {
        const pending = timers.later.find((entry) => entry.id === Number(timer))
        if (pending) pending.cleared = true
      },
    }),
  )
  if (!controller) throw new Error('The test scope stopped before the share was created')
  return { controller, announce, reconnect }
}

interface RetryContext {
  controller: ReturnType<typeof opened>['controller']
  announce: ReturnType<typeof opened>['announce']
  pending: FakeTimer
}

async function settled() {
  await vi.waitFor(() =>
    expect(vi.mocked(client.mutation).mock.results.every((r) => r.type !== 'incomplete')).toBe(
      true,
    ),
  )
  await nextTick()
  await Promise.resolve()
}

describe('a call’s content share', () => {
  beforeEach(() => {
    vi.mocked(client.mutation).mockImplementation(
      fromPartial(async (reference: unknown, input: ShareRequest) => answer(reference, input)),
    )
    Object.assign(server, {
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
    Object.assign(timers, { scheduled: [], cleared: 0, later: [], next: 0 })
    grid.resetGridLayout()
    joined.value = true
  })

  afterEach(() => {
    scope?.stop()
    scope = null
    vi.clearAllMocks()
  })

  it('shows and pins the share once joined, and clears it when the share ends', async () => {
    server.share = shared()
    joined.value = false
    const { controller, announce } = opened()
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

    expect(server.reads).toBe(2)
    expect(controller.share.value?.token).toBe('token-2')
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

  it('keeps a share alive only while this person is sharing it', async () => {
    const { controller } = opened()
    await settled()

    await controller.start('node-9', 'view')
    await settled()
    expect([timers.scheduled.length, server.kept]).toEqual([1, 1])
    timers.scheduled[0]()
    await settled()
    expect(server.kept).toBe(2)

    await controller.stop()
    await settled()
    expect([controller.share.value, timers.cleared]).toEqual([null, 1])
  })

  it('tells the others when someone starts or stops sharing, but not the sharer', async () => {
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

  it('does not keep alive somebody else’s share', async () => {
    server.share = shared()
    const { controller } = opened('me@example.com')
    await settled()

    expect(controller.share.value?.sharer).toBe('ana@example.com')
    expect(timers.scheduled).toHaveLength(0)
  })

  it('asks again after the realtime connection comes back, so a share it missed arrives', async () => {
    const { controller, reconnect } = opened()
    await settled()
    server.share = shared()

    reconnect()
    await settled()

    expect(controller.share.value?.name).toBe('share-1')
  })

  it('stops its own share when the call view closes, but not when the page reloads', async () => {
    const first = opened()
    await settled()
    await first.controller.start('node-9', 'view')
    await settled()
    window.dispatchEvent(new Event('pagehide'))
    scope?.stop()
    await settled()
    expect(server.stops).toBe(0)

    const second = opened()
    await settled()
    expect(second.controller.share.value?.name).toBe('share-1')
    scope?.stop()
    await settled()
    expect(server.stops).toBe(1)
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

  it('asks again with growing waits when asking fails, so a rotated link still arrives', async () => {
    server.share = shared()
    const { controller, announce } = opened()
    await settled()
    server.failReads = 2
    server.share = shared({ version: 2, token: 'token-2' })

    announce({ name: 'share-1', version: 2 })
    await settled()
    timers.later.shift()?.run()
    await settled()
    expect(controller.share.value?.token).toBe('token-1')
    timers.later.shift()?.run()
    await settled()

    expect(controller.share.value?.token).toBe('token-2')
  })

  const RETRY_CASES: ReadonlyArray<{
    name: string
    failReads: number
    first?: ContentShare
    run: (context: RetryContext) => Promise<void>
  }> = [
    {
      name: 'cancels a pending retry when a new change asks again, so chains do not overlap',
      failReads: 1,
      run: async ({ controller, announce, pending }: RetryContext) => {
        server.failReads = 0
        server.share = shared({ version: 3, token: 'token-3' })
        const reads = server.reads
        announce({ name: 'share-1', version: 3 })
        await settled()
        pending.run()
        await settled()
        expect([pending.cleared, server.reads, controller.share.value?.token]).toEqual([
          true,
          reads + 1,
          'token-3',
        ])
      },
    },
    {
      name: 'cancels an armed retry when a share ends, so it cannot come back',
      failReads: 1,
      run: async ({ controller, announce, pending }: RetryContext) => {
        server.share = null
        announce(null)
        await settled()
        const reads = server.reads
        pending.run()
        await settled()
        expect([controller.share.value, pending.cleared, server.reads]).toEqual([null, true, reads])
      },
    },
    {
      name: 'cancels an armed retry when the local person stops sharing',
      failReads: 1,
      first: shared({ sharer: 'me@example.com' }),
      run: async ({ controller, pending }: RetryContext) => {
        await controller.stop()
        await settled()
        const reads = server.reads
        pending.run()
        await settled()
        expect([controller.share.value, pending.cleared, server.reads]).toEqual([null, true, reads])
      },
    },
    {
      name: 'cancels an armed retry when this person starts sharing',
      failReads: 1,
      run: async ({ controller, pending }: RetryContext) => {
        await controller.start('node-9', 'view')
        await settled()
        const reads = server.reads
        const token = controller.share.value?.token
        pending.run()
        await settled()
        expect([controller.share.value?.token, pending.cleared, server.reads]).toEqual([
          token,
          true,
          reads,
        ])
      },
    },
    {
      name: 'retries a new event even after a chain has used all its retries',
      failReads: 100,
      run: async ({ controller, announce }: RetryContext) => {
        timers.later.shift()?.run()
        await settled()
        timers.later.shift()?.run()
        await settled()
        expect(timers.later.filter((timer) => !timer.cleared).map((timer) => timer.ms)).toEqual([
          9000,
        ])
        server.failReads = 1
        server.share = shared({ version: 3, token: 'token-3' })
        announce({ name: 'share-1', version: 3 })
        await settled()
        expect(timers.later.filter((timer) => !timer.cleared).map((timer) => timer.ms)).toEqual([
          1000,
        ])
        timers.later.find((timer) => !timer.cleared)?.run()
        await settled()
        expect(controller.share.value?.token).toBe('token-3')
      },
    },
  ]
  it.each(RETRY_CASES)('$name', async ({ failReads, first, run }) => {
    server.share = first ?? shared()
    const { controller, announce } = opened()
    await settled()
    server.failReads = failReads
    server.share = shared({ version: 2, token: 'token-2' })
    announce({ name: 'share-1', version: 2 })
    await settled()
    const pending = timers.later.at(-1)!
    expect(pending.ms).toBe(1_000)
    await run({ controller, announce, pending })
  })

  it('keeps a newer share and its retry when a delayed stop event arrives', async () => {
    server.share = shared({ name: 'share-2', version: 2 })
    const { controller, announce } = opened()
    await settled()
    server.failReads = 2
    server.share = shared({ name: 'share-2', version: 3, token: 'token-3' })
    announce({ name: 'share-2', version: 3 })
    await settled()
    expect(timers.later.at(-1)?.ms).toBe(1_000)

    announce(null)
    await settled()
    expect([
      controller.share.value?.name,
      timers.later.filter((timer) => !timer.cleared).map((timer) => timer.ms),
    ]).toEqual(['share-2', [1_000]])

    timers.later.find((timer) => !timer.cleared)?.run()
    await settled()
    expect(controller.share.value?.token).toBe('token-3')
  })

  it('stops its own share when this person leaves the call, and nobody else’s', async () => {
    server.share = shared()
    const viewer = opened()
    await settled()
    await viewer.controller.leave()
    expect(server.stops).toBe(0)
    scope?.stop()

    const sharer = opened('ana@example.com')
    await settled()
    await sharer.controller.leave()
    expect(server.stops).toBe(1)
  })
})
