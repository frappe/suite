import { fakeSocket } from '@suite/collab-client/test-support'
import { afterEach, expect, it } from 'vitest'

import { pageHost, type PageHost } from './page'
import type { LiveEvent } from './types'

const hosts: PageHost[] = []
afterEach(() => {
  for (const host of hosts.splice(0)) host.close()
})

function open() {
  const sent: { url: string; init: RequestInit }[] = []
  const socket = fakeSocket({ answers: true })
  const document = {
    nodeId: 'node1',
    credentials: {
      fetch: async (url: string, init: RequestInit = {}) => {
        sent.push({ url, init })
        return new Response('{"state":"live"}', { status: 200 })
      },
    },
  }
  const host = pageHost(document, socket)
  hosts.push(host)
  const heard: LiveEvent[] = []
  host.listen((event) => heard.push(event))
  return { host, socket, sent, heard }
}

const rooms = () => ({
  epoch: Math.floor(Date.now() / 150_000),
  keys: ['sc:now', 'sc:next'],
  epoch_seconds: 150,
  server_time: Date.now() / 1000,
})

it('sends each request to its address, as the user the tab expects', async () => {
  const { host, sent } = open()
  await host.request({ address: 'open' })
  await host.request({ address: 'pull', after: 7 })
  await host.request({ address: 'push', body: new Uint8Array([1]) })
  await host.request({ address: 'session', body: new Uint8Array([1]) })
  await host.request({ address: 'copy', rev: 3, file: 1 })

  expect(sent.map(({ url, init }) => `${init.method} ${url}`)).toEqual([
    'GET /api/suite/sheets/node1/sync',
    'GET /api/suite/sheets/node1/sync/changes?after=7',
    'POST /api/suite/sheets/node1/sync/changes',
    'POST /api/suite/sheets/node1/sync/session',
    'GET /api/suite/sheets/node1/sync/copy/3/1',
  ])
  expect(new Headers(sent[2]?.init.headers).get('X-Expected-User')).toBe('Guest')
})

it('joins the rooms, and passes on what is heard there and who else is here', async () => {
  const { host, socket, heard } = open()
  host.joinRooms(rooms())
  await new Promise((resolve) => setTimeout(resolve, 10))
  expect([...socket.joined]).toEqual(['sc:now', 'sc:next'])
  expect(heard).toContainEqual({ kind: 'joined' })

  const message = { lineage: 'L', epoch: 1, head: 2, changes: [] }
  socket.hear('suite_sheets_changes', message)
  expect(heard).toContainEqual({ kind: 'changes', message })

  const selection = { sheet: '0.1', row: '0.5', col: '0.2', lastRow: '0.5', lastCol: '0.3' }
  const ben = { room: 'sc:now', pid: 9, user: 'ben@example.com', arrival: 1 }
  socket.hear('suite_collab_presence', {
    room: 'sc:now',
    states: [{ ...ben, n: 1, state: { cursor: selection } }],
  })
  expect(host.presence.peers).toMatchObject([{ user: 'ben@example.com', selection }])
})

it('tells the room one more keystroke each time this tab types', async () => {
  const { host, socket } = open()
  const typed: unknown[] = []
  const emit = socket.emit
  socket.emit = (event, payload, ack) => {
    const state: unknown = 'state' in payload ? payload.state : undefined
    if (event === 'suite_collab_presence' && typeof state === 'object' && state && 'typed' in state)
      typed.push(state.typed)
    emit(event, payload, ack)
  }
  host.joinRooms(rooms())
  await new Promise((resolve) => setTimeout(resolve, 10))
  host.presence.type()
  host.presence.type()
  await new Promise((resolve) => setTimeout(resolve, 250))
  expect(typed.at(-1)).toBe(2)
})

it('passes on how many keystrokes each person has typed', async () => {
  const { host, socket } = open()
  host.joinRooms(rooms())
  await new Promise((resolve) => setTimeout(resolve, 10))
  const ben = { room: 'sc:now', pid: 9, user: 'ben@example.com', arrival: 1 }
  socket.hear('suite_collab_presence', {
    room: 'sc:now',
    states: [{ ...ben, n: 1, state: { typed: 4 } }],
  })
  expect(host.presence.peers).toMatchObject([{ user: 'ben@example.com', typed: 4 }])
})

it('sends the view inside the cursor, and whom this tab follows beside it', async () => {
  const { host, socket } = open()
  const states: Record<string, unknown>[] = []
  const emit = socket.emit
  socket.emit = (event, payload, ack) => {
    const state: unknown = 'state' in payload ? payload.state : undefined
    if (event === 'suite_collab_presence' && typeof state === 'object' && state)
      states.push({ ...state })
    emit(event, payload, ack)
  }
  host.joinRooms(rooms())
  await new Promise((resolve) => setTimeout(resolve, 10))
  const selection = { sheet: '0.1', row: '0.5', col: '0.2', lastRow: '0.5', lastCol: '0.3' }
  const view = { sheet: '0.1', row: '0.9', col: '0.2', lastRow: '0.9', lastCol: '0.2' }
  host.presence.select(selection)
  host.presence.view(view)
  host.presence.follow(9)
  await new Promise((resolve) => setTimeout(resolve, 250))
  expect(states.at(-1)).toMatchObject({ cursor: { ...selection, view }, following: 9 })

  host.presence.select(null)
  host.presence.view(null)
  await new Promise((resolve) => setTimeout(resolve, 250))
  expect(states.at(-1)).toMatchObject({ cursor: null, following: 9 })

  host.presence.follow(null)
  await new Promise((resolve) => setTimeout(resolve, 250))
  expect(states.at(-1)).not.toHaveProperty('following')
})

it("passes on each person's view and whom they follow, even with no cursor", async () => {
  const { host, socket } = open()
  host.joinRooms(rooms())
  await new Promise((resolve) => setTimeout(resolve, 10))
  const selection = { sheet: '0.1', row: '0.5', col: '0.2', lastRow: '0.5', lastCol: '0.3' }
  const view = { sheet: '0.1', row: '0.9', col: '0.2', lastRow: '0.9', lastCol: '0.2' }
  const ben = { room: 'sc:now', pid: 9, user: 'ben@example.com', arrival: 1 }
  const cy = { room: 'sc:now', pid: 10, user: 'cy@example.com', arrival: 2 }
  socket.hear('suite_collab_presence', {
    room: 'sc:now',
    states: [
      { ...ben, n: 1, state: { cursor: { ...selection, view } } },
      { ...cy, n: 1, state: { cursor: null, following: 9 } },
    ],
  })
  expect(host.presence.peers).toMatchObject([
    { user: 'ben@example.com', selection, view, following: null },
    { user: 'cy@example.com', selection: null, view: null, following: 9 },
  ])
})
