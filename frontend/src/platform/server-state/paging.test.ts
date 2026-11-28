import { fromAny } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'

import { createTransport, type MutationRef, type PageRef } from '@/platform/transport'

import { createApiClient } from './index'

type Row = { id: string; read: boolean }
type Input = { start?: number; filter: string }
const page: PageRef<Input, Row, string, { rows: Row[]; more: boolean }> = {
  kind: 'query',
  owner: 'fixture',
  id: 'list',
  method: 'GET',
  path: '/list',
  page: { offset: 'start', rows: 'rows', more: 'more' },
}
const mark: MutationRef<{ id: string }, null> = {
  kind: 'mutation',
  owner: 'fixture',
  id: 'mark',
  method: 'POST',
  path: '/mark',
}
const scopes: ReturnType<typeof effectScope>[] = []
const clients: ReturnType<typeof createApiClient>[] = []
afterEach(() => {
  scopes.splice(0).forEach((scope) => scope.stop())
  clients.splice(0).forEach((client) => client.dispose())
})
function observer<T>(run: () => T): T {
  const scope = effectScope()
  scopes.push(scope)
  return scope.run(run)!
}
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(status < 400 ? { data } : { errors: [data] }), { status })
}
function client(fetch: typeof globalThis.fetch) {
  const engine = createApiClient(
    {
      fixture: async () => ({
        policy: (reference) =>
          reference.kind === 'query'
            ? {}
            : {
                effects: {
                  invalidates: ['list'],
                  optimisticReads: {
                    references: ['fixture.list'],
                    update(input, _query, data) {
                      if (
                        !data ||
                        typeof data !== 'object' ||
                        !('rows' in data) ||
                        !Array.isArray(data.rows)
                      )
                        return undefined
                      const id =
                        input && typeof input === 'object' && 'id' in input ? input.id : undefined
                      return {
                        ...data,
                        rows: data.rows.map((row: Row) =>
                          row.id === id ? { ...row, read: true } : row,
                        ),
                      }
                    },
                  },
                },
              },
      }),
    },
    { transport: createTransport({ fetch, retryBaseMs: 0 }) },
  )
  clients.push(engine)
  return engine
}

describe('shared paging and access contexts', () => {
  it('refreshes every loaded page, rolls back refused optimism, and ends at the continuation flag', async () => {
    let rows: Row[] = ['a', 'b', 'c', 'd'].map((id) => ({ id, read: false }))
    let refuse: ((response: Response) => void) | undefined
    const engine = client(
      vi.fn(async (url, init) => {
        if (init?.method === 'POST')
          return new Promise<Response>((resolve) => {
            refuse = resolve
          })
        const start = Number(new URL(String(url), 'http://test').searchParams.get('start') || 0)
        return json({ rows: rows.slice(start, start + 2), more: start + 2 < rows.length })
      }),
    )
    const list = observer(() => engine.useInfiniteQuery(page, { filter: 'all' }))
    await vi.waitFor(() => expect(list.rows).toHaveLength(2))
    await list.fetchNext()
    expect(list.rows.map((row) => row.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(list.hasNext).toBe(false)
    const write = engine.client.mutation(mark, { id: 'c' }, { silent: true })
    const rejection = expect(write).rejects.toMatchObject({ type: 'PermissionError' })
    await vi.waitFor(() => expect(list.rows[2].read).toBe(true))
    refuse!(json({ type: 'PermissionError', message: 'Read only' }, 403))
    await rejection
    expect(list.rows[2].read).toBe(false)
    rows = [{ id: 'new', read: false }, ...rows.slice(0, 2)]
    await list.refetch()
    expect(list.rows.map((row) => row.id)).toEqual(['new', 'a', 'b'])
    expect(list.hasNext).toBe(false)
  })

  it('ends total-based paging on an empty page and immediately detaches a disabled filter', async () => {
    const totalPage: PageRef<Input, Row, string, { rows: Row[]; total: number }> = {
      kind: 'query',
      owner: 'fixture',
      id: 'list',
      method: 'GET',
      path: '/list',
      page: { offset: 'start', rows: 'rows', total: 'total' },
    }
    const engine = client(
      vi.fn(async (url) => {
        const start = Number(new URL(String(url), 'http://test').searchParams.get('start') || 0)
        return json({ rows: start ? [] : [{ id: 'a', read: false }], total: 20 })
      }),
    )
    const input = ref<Input | false>({ filter: 'all' })
    const list = observer(() => engine.useInfiniteQuery(totalPage, input))
    await vi.waitFor(() => expect(list.rows).toHaveLength(1))
    await list.fetchNext()
    expect(list.hasNext).toBe(false)
    input.value = false
    expect(list.rows).toEqual([])
    expect(list.isFetching).toBe(false)
    await list.refetch()
  })

  it('keeps a failed next window available for explicit retry across background refreshes', async () => {
    let failing = true
    let firstReads = 0
    let nextReads = 0
    const engine = client(
      vi.fn(async (url) => {
        const start = Number(new URL(String(url), 'http://test').searchParams.get('start') || 0)
        if (start) {
          nextReads += 1
          return failing
            ? json({ type: 'PermissionError', message: 'Window unavailable' }, 403)
            : json({ rows: [{ id: 'b', read: false }], more: false })
        }
        firstReads += 1
        return json({ rows: [{ id: 'a', read: false }], more: true })
      }),
    )
    const input = ref({ filter: 'all' })
    const list = observer(() => engine.useInfiniteQuery(page, input))
    await vi.waitFor(() => expect(list.rows).toHaveLength(1))
    await expect(list.fetchNext()).rejects.toMatchObject({ type: 'PermissionError' })
    expect(list.error?.message).toBe('Window unavailable')

    engine.invalidate(() => true)
    await vi.waitFor(() => expect(firstReads).toBe(2))
    await vi.waitFor(() => expect(list.isFetching).toBe(false))
    expect(list.error?.message).toBe('Window unavailable')
    expect(list.rows.map((row) => row.id)).toEqual(['a'])
    expect(nextReads).toBe(1)

    failing = false
    await list.fetchNext()
    expect(list.error).toBeNull()
    expect(list.rows.map((row) => row.id)).toEqual(['a', 'b'])
    input.value = { filter: 'other' }
    expect(list.error).toBeNull()
  })

  it('separates credential contexts, rejects a reply after access changes, and sends write keepalive', async () => {
    const held: Array<(response: Response) => void> = []
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise((resolve) => held.push(resolve)))
    const engine = client(fetch)
    let access = 'A'
    const contextA = {
      partition: () => access,
      scope: () => ({ headers: { 'X-Link': 'secret-A' } }),
    }
    const contextB = { partition: () => 'B', scope: () => ({ headers: { 'X-Link': 'secret-B' } }) }
    const a = engine.client.query(page, { filter: 'all' }, { context: contextA })
    const b = engine.client.query(page, { filter: 'all' }, { context: contextB })
    const canceled = expect(a).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    access = 'new-A'
    held[0](json({ rows: [], more: false }))
    held[1](json({ rows: [{ id: 'b', read: false }], more: false }))
    await canceled
    expect((await b).rows[0].id).toBe('b')
    const write = engine.client.mutation(mark, { id: 'b' }, { context: contextB, keepalive: true })
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3))
    expect(fetch.mock.calls[2][1]?.keepalive).toBe(true)
    expect(new Headers(fetch.mock.calls[2][1]?.headers).get('X-Link')).toBe('secret-B')
    held[2](json(null))
    await write
  })
})

describe('a write that takes rows out of a paged listing', () => {
  type Item = { id: string; gone?: boolean }
  const items: PageRef<{ start?: number }, Item, string, { rows: Item[]; more: boolean }> = {
    kind: 'query',
    owner: 'fixture',
    id: 'items',
    method: 'GET',
    path: '/items',
    page: { offset: 'start', rows: 'rows', more: 'more' },
    entity: { tag: 'Item', id: 'id' },
  }
  const remove: MutationRef<{ ids: string[] }, { failed: string[] }> = {
    kind: 'mutation',
    owner: 'fixture',
    id: 'remove',
    method: 'POST',
    path: '/remove',
  }
  const field = (value: unknown, key: string): unknown =>
    value && typeof value === 'object'
      ? fromAny<Record<string, unknown>, unknown>(value)[key]
      : undefined
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((id) => typeof id === 'string') : []

  let stored: string[]
  let posted: string[] | null
  let respond: (response: Response) => void
  /** The server removes the posted ids except `failed`, and says which failed. */
  function accept(failed: string[] = []) {
    stored = stored.filter((id) => !posted?.includes(id) || failed.includes(id))
    respond(json({ failed }))
  }
  const refuse = () => respond(json({ type: 'PermissionError', message: 'Read only' }, 403))
  const requested: number[] = []
  function engine() {
    stored = ['a', 'b', 'c', 'd', 'e', 'f']
    posted = null
    requested.length = 0
    const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posted = strings(field(JSON.parse(String(init.body)), 'ids'))
        return new Promise<Response>((resolve) => (respond = resolve))
      }
      const start = Number(new URL(String(url), 'http://test').searchParams.get('start') || 0)
      requested.push(start)
      return json({
        rows: stored.slice(start, start + 2).map((id) => ({ id })),
        more: start + 2 < stored.length,
      })
    })
    const api = createApiClient(
      {
        fixture: async () => ({
          policy: (reference) =>
            reference.kind === 'query'
              ? { member: (row) => row.gone !== true }
              : {
                  effects: {
                    touches: (input) => strings(field(input, 'ids')),
                    entityTag: 'Item',
                    invalidates: ['items'],
                    optimistic: () => ({ gone: true }),
                    failed: (_input, output) => strings(field(output, 'failed')),
                  },
                },
        }),
      },
      { transport: createTransport({ fetch, retryBaseMs: 0 }) },
    )
    clients.push(api)
    return api
  }
  async function twoPages(api: ReturnType<typeof engine>) {
    const list = observer(() => api.useInfiniteQuery(items, {}))
    await vi.waitFor(() => expect(list.rows).toHaveLength(2))
    await list.fetchNext()
    expect(ids(list)).toEqual(['a', 'b', 'c', 'd'])
    return list
  }
  const ids = (list: { rows: readonly Item[] }) => list.rows.map((row) => row.id)

  it('hides the row before the answer, and a refusal puts it back in its place', async () => {
    const api = engine()
    const list = await twoPages(api)

    const write = api.client.mutation(remove, { ids: ['b'] }, { silent: true })
    const rejection = expect(write).rejects.toMatchObject({ type: 'PermissionError' })
    await vi.waitFor(() => expect(ids(list)).toEqual(['a', 'c', 'd']))
    refuse()
    await rejection

    expect(ids(list)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('reads the next page after the hidden row, so paging neither skips nor repeats a row', async () => {
    const api = engine()
    const list = await twoPages(api)

    const write = api.client.mutation(remove, { ids: ['b'] }, { silent: true })
    await vi.waitFor(() => expect(ids(list)).toEqual(['a', 'c', 'd']))
    await list.fetchNext()
    expect(requested.at(-1)).toBe(4)
    expect(ids(list)).toEqual(['a', 'c', 'd', 'e', 'f'])

    accept()
    await write
    await vi.waitFor(() => expect(list.isFetching).toBe(false))
    expect(ids(list)).toEqual(['a', 'c', 'd', 'e', 'f'])
    expect(list.hasNext).toBe(false)
  })

  it('brings back only the rows a batch answers as failed', async () => {
    const api = engine()
    const list = await twoPages(api)

    const write = api.client.mutation(remove, { ids: ['a', 'b', 'c', 'd'] }, { silent: true })
    await vi.waitFor(() => expect(ids(list)).toEqual([]))
    accept(['b', 'd'])
    await write

    expect(ids(list)).toEqual(['b', 'd'])
    await vi.waitFor(() => expect(list.isFetching).toBe(false))
    expect(ids(list)).toEqual(['b', 'd', 'e', 'f'])
  })

  it('brings back every row when the batch fails as a whole', async () => {
    const api = engine()
    const list = await twoPages(api)

    const write = api.client.mutation(remove, { ids: ['a', 'c'] }, { silent: true })
    const rejection = expect(write).rejects.toMatchObject({ type: 'PermissionError' })
    await vi.waitFor(() => expect(ids(list)).toEqual(['b', 'd']))
    refuse()
    await rejection

    expect(ids(list)).toEqual(['a', 'b', 'c', 'd'])
  })
})

it('clears pending without recording a refusal when write access changes during an observed save', async () => {
  let complete: ((response: Response) => void) | undefined
  const network = vi.fn(
    async () =>
      new Promise<Response>((resolve) => {
        complete = resolve
      }),
  )
  const engine = client(network)
  let access = 'first'
  const context = { partition: () => access, scope: () => ({}) }
  const save = observer(() => engine.useMutation(mark, { context, silent: true }))
  const result = save.run({ id: 'a' })
  const refused = expect(result).rejects.toMatchObject({ name: 'AbortError' })
  await vi.waitFor(() => expect(network).toHaveBeenCalledOnce())
  access = 'second'
  complete!(json(null))
  await refused
  expect(save.isPending).toBe(false)
  expect(save.error).toBeNull()
})

describe('reading the first page again', () => {
  type Mail = { id: string; at: number }
  const list: PageRef<
    { cursor?: string },
    Mail,
    string,
    { rows: Mail[]; next_cursor: string | null }
  > = {
    kind: 'query',
    owner: 'fixture',
    id: 'mail',
    method: 'GET',
    path: '/mail',
    page: { cursor: 'cursor', rows: 'rows', next: 'next_cursor' },
  }
  // Newest first, three to a page, each page after the row the cursor names.
  const serve = (rows: () => Mail[]) => {
    const reads: (string | null)[] = []
    const fetch = vi.fn(async (url: string | URL | Request) => {
      const cursor = new URL(String(url), 'http://test').searchParams.get('cursor')
      reads.push(cursor)
      const sorted = [...rows()].sort((a, b) => b.at - a.at)
      const start = cursor ? sorted.findIndex((row) => row.id === cursor) + 1 : 0
      const window = sorted.slice(start, start + 3)
      return json({
        rows: window,
        next_cursor: start + 3 < sorted.length ? window.at(-1)!.id : null,
      })
    })
    return { fetch, reads }
  }
  const ids = (rows: readonly Mail[]) => rows.map((row) => row.id)

  it('reads one page, moves a row up out of the pages below, and keeps what it pushed down', async () => {
    let rows: Mail[] = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({ id, at: 10 - i }))
    const server = serve(() => rows)
    const engine = client(server.fetch)
    const mail = observer(() => engine.useInfiniteQuery(list, {}))
    await vi.waitFor(() => expect(ids(mail.rows)).toEqual(['a', 'b', 'c']))
    await mail.fetchNext()
    expect(ids(mail.rows)).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])

    // `e` gets a new message and goes to the top; `b` is removed.
    rows = rows.flatMap((row) =>
      row.id === 'b' ? [] : row.id === 'e' ? [{ id: 'e', at: 20 }] : [row],
    )
    server.reads.length = 0
    await mail.refreshFirst?.(
      (row) => row.id,
      (row, last) => row.at <= last.at,
    )

    expect(server.reads).toEqual([null])
    expect(ids(mail.rows)).toEqual(['e', 'a', 'c', 'd', 'f'])
  })
})

describe('reading rows', () => {
  it('copies the loaded pages once per change, not on every read', async () => {
    const engine = client(
      vi.fn(async () => json({ rows: [{ id: 'a', read: false }], more: false })),
    )
    const list = observer(() => engine.useInfiniteQuery(page, { filter: 'all' }))
    await vi.waitFor(() => expect(list.rows).toHaveLength(1))

    const first = list.rows[0]
    expect(list.rows[0]).toBe(first)
    expect(list.hasNext).toBe(false)
    expect(list.rows[0]).toBe(first)

    await list.refetch()
    expect(list.rows[0]).not.toBe(first)
  })
})
