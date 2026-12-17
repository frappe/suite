import { describe, expect, it, vi } from 'vitest'
import * as yjs from 'yjs'

import { adapterAt, base64, fakeServer, fakeTime, idle, join, text } from './test-support'
import type { CollabRoom, OpenOptions } from './types'

describe('collab room live', () => {
  function type(room: CollabRoom, word: string) {
    const ytext = room.doc.getText('t')
    ytext.insert(ytext.length, word)
    return room.flush()
  }

  function row(
    server: ReturnType<typeof fakeServer>,
    rev: number,
    extra: { lineage?: string } = {},
  ) {
    return {
      lineage: 'L',
      rev,
      schema: 1,
      u: base64(server.rows[rev - 1].bytes),
      ...extra,
    }
  }

  it('two tabs see each other’s edits without waiting for a poll', async () => {
    const server = fakeServer()
    const reader = await join(server.endpoints(), { socket: server.socket() })
    const writer = await join(server.endpoints(), { socket: server.socket() })
    await idle()
    const pulls = server.pulls.length

    await type(writer, 'hello')

    expect([reader.status.liveState, text(reader), reader.appliedThrough]).toEqual([
      'live',
      'hello',
      1,
    ])
    expect(server.pulls.length).toBe(pulls)
  })

  it('a realtime service that never answers the room set leaves the tab collaborating by polling', async () => {
    fakeTime()
    const server = fakeServer()
    server.realtime.answers = false
    const reader = await join(server.endpoints(), { socket: server.socket(), pollMs: 1000 })
    const writer = await join(server.endpoints(), { socket: server.socket(), pollMs: 1000 })
    const before = reader.status.liveState
    await vi.advanceTimersByTimeAsync(5000)

    await type(writer, 'polled')
    await vi.advanceTimersByTimeAsync(6000)

    expect([before, reader.status.liveState, text(reader)]).toEqual([
      'joining',
      'polling',
      'polled',
    ])
  })

  it('a realtime restart drops tabs to polling and they catch up once it is back', async () => {
    fakeTime()
    const server = fakeServer()
    const reader = await join(server.endpoints(), { socket: server.socket() })
    const writer = await join(server.endpoints(), { socket: server.socket() })
    await vi.advanceTimersByTimeAsync(0)

    for (const socket of server.realtime.sockets) {
      socket.drop()
    }

    await type(writer, 'missed')
    await vi.advanceTimersByTimeAsync(5000)
    const whileDown = [reader.status.liveState, text(reader)]
    for (const socket of server.realtime.sockets) {
      socket.back()
    }

    await vi.advanceTimersByTimeAsync(100)

    expect(whileDown).toEqual(['polling', ''])
    expect([reader.status.liveState, text(reader)]).toEqual(['live', 'missed'])
  })

  it('a tab left alone through a long realtime outage goes live again once it is back', async () => {
    fakeTime()
    const server = fakeServer()
    const reader = await join(server.endpoints(), { socket: server.socket(), pollMs: 5000 })
    const writer = await join(server.endpoints(), { socket: server.socket(), pollMs: 5000 })
    await vi.advanceTimersByTimeAsync(0)

    for (const socket of server.realtime.sockets) {
      socket.drop()
    }

    await vi.advanceTimersByTimeAsync(120_000)
    for (const socket of server.realtime.sockets) {
      socket.connect = () => socket.back()
    }

    await vi.advanceTimersByTimeAsync(6000)
    await type(writer, 'back')
    await vi.advanceTimersByTimeAsync(100)

    expect([reader.status.liveState, writer.status.liveState, text(reader)]).toEqual([
      'live',
      'live',
      'back',
    ])
  })

  it('a writer whose own rows stop coming back three times falls back to polling until one does', async () => {
    fakeTime()
    const server = fakeServer()
    const writer = await join(server.endpoints(), { socket: server.socket() })
    await vi.advanceTimersByTimeAsync(0)
    server.realtime.publishing = false

    const states = []
    for (const word of ['a', 'b', 'c']) {
      await type(writer, word)
      await vi.advanceTimersByTimeAsync(2000)
      states.push(writer.status.liveState)
    }

    server.realtime.publishing = true
    await type(writer, 'd')

    expect(states).toEqual(['live', 'live', 'polling'])
    expect([writer.status.liveState, text(writer), writer.appliedThrough]).toEqual([
      'live',
      'abcd',
      4,
    ])
  })

  it('rows heard out of order wait for the missing one, and a hole that stays open is pulled', async () => {
    fakeTime()
    const server = fakeServer()
    const socket = server.socket()
    const reader = await join(server.endpoints(), { socket })
    const writer = await join(server.endpoints())
    await vi.advanceTimersByTimeAsync(0)
    server.realtime.publishing = false
    for (const word of ['a', 'b', 'c', 'd']) {
      await type(writer, word)
    }

    const pulls = server.pulls.length

    socket.hear('suite_collab_row', row(server, 2))
    const waiting = text(reader)
    socket.hear('suite_collab_row', row(server, 1))
    const ordered = text(reader)
    socket.hear('suite_collab_row', row(server, 4))
    await vi.advanceTimersByTimeAsync(900)
    const whileHeld = [text(reader), server.pulls.length - pulls]
    await vi.advanceTimersByTimeAsync(200)

    expect([waiting, ordered, whileHeld]).toEqual(['', 'ab', ['ab', 0]])
    expect([text(reader), server.pulls.length - pulls]).toEqual(['abcd', 1])
  })

  it('a row too big to carry inline is pulled', async () => {
    fakeTime()
    const server = fakeServer()
    const reader = await join(server.endpoints(), { socket: server.socket() })
    const writer = await join(server.endpoints(), { socket: server.socket() })
    await vi.advanceTimersByTimeAsync(0)

    await type(writer, 'x'.repeat(40_000))
    await vi.advanceTimersByTimeAsync(100)

    expect(text(reader).length).toBe(40_000)
  })

  it('a row of another lineage of the document is ignored', async () => {
    const server = fakeServer()
    const socket = server.socket()
    const reader = await join(server.endpoints(), { socket })
    const writer = await join(server.endpoints())
    server.realtime.publishing = false
    await type(writer, 'old copy')

    socket.hear('suite_collab_row', row(server, 1, { lineage: 'other' }))

    expect([text(reader), reader.appliedThrough]).toEqual(['', 0])
  })

  it('a row written by a newer editor is not applied live and the tab follows as an older editor', async () => {
    fakeTime()
    const server = fakeServer()
    const reader = await join(server.endpoints(), { socket: server.socket() })
    const writer = await join(server.endpoints(), {
      socket: server.socket(),
      adapter: adapterAt(2),
    })
    await vi.advanceTimersByTimeAsync(0)
    server.schema.now = 2

    await type(writer, 'newer')
    await vi.advanceTimersByTimeAsync(100)

    expect([text(reader), reader.status.hasNewerSchema]).toEqual(['', true])
  })

  it('a quarantine heard live sends the tab to be opened again', async () => {
    fakeTime()
    const server = fakeServer()
    const reader = await join(server.endpoints(), { socket: server.socket() })
    const writer = await join(server.endpoints())
    await type(writer, 'bad')
    await vi.advanceTimersByTimeAsync(0)

    server.quarantine(1)
    await vi.advanceTimersByTimeAsync(100)

    expect(reader.status.isReopenNeeded).toBe(true)
  })

  it('a live tab learns at once that the document is held, and when it is released, without polling', async () => {
    fakeTime()
    const server = fakeServer()
    const room = await join(server.endpoints(), { socket: server.socket() })
    await vi.advanceTimersByTimeAsync(0)

    server.hold('change')
    await vi.advanceTimersByTimeAsync(200)
    const whileHeld = [room.status.holdReason, room.status.canWrite]
    server.hold()
    await vi.advanceTimersByTimeAsync(200)

    expect(room.status.liveState).toBe('live')
    expect(whileHeld).toEqual(['change', false])
    expect([room.status.holdReason, room.status.canWrite]).toEqual([null, true])
  })

  it('a socket that gave up reconnecting is asked again when the browser comes online', async () => {
    fakeTime()
    const server = fakeServer()
    const socket = server.socket()
    await join(server.endpoints(), { socket })
    socket.connected = false

    window.dispatchEvent(new Event('online'))

    expect(socket.connects).toBe(1)
  })

  describe('the pull after a control message', () => {
    async function pullsAfterControl(
      server: ReturnType<typeof fakeServer>,
      socket: ReturnType<ReturnType<typeof fakeServer>['socket']>,
      extra: Partial<Pick<OpenOptions, 'expectedUser' | 'signedIn'>>,
      waits: number[],
    ) {
      vi.spyOn(Math, 'random').mockReturnValue(0.99)
      await join(server.endpoints(), { socket, ...extra })
      await vi.advanceTimersByTimeAsync(5000)
      const before = server.pulls.length

      server.threadsChanged()
      const pulls: number[] = []
      for (const wait of waits) {
        await vi.advanceTimersByTimeAsync(wait)
        pulls.push(server.pulls.length - before)
      }
      vi.mocked(Math.random).mockRestore()
      return pulls
    }

    it('a signed-out tab, which the server tells no count, spreads over five seconds', async () => {
      fakeTime()
      const server = fakeServer()
      const guest = { expectedUser: 'Guest', signedIn: () => 'Guest' }

      const pulls = await pullsAfterControl(server, server.socket(), guest, [4900, 100])

      expect(pulls).toEqual([0, 1])
    })

    it('a signed-in tab alone in its room still pulls within 50 ms', async () => {
      fakeTime()
      const server = fakeServer()

      const pulls = await pullsAfterControl(server, server.socket(), {}, [45, 5])

      expect(pulls).toEqual([0, 1])
    })

    it('a signed-in tab in a room of three still pulls within 150 ms', async () => {
      fakeTime()
      const server = fakeServer()
      const socket = server.socket()
      const emit = socket.emit
      socket.emit = (event, payload, ack) =>
        emit(event, payload, (answer) => ack({ ...answer, count: 2 }))

      const pulls = await pullsAfterControl(server, socket, {}, [140, 10])

      expect(pulls).toEqual([0, 1])
    })
  })

  it('a tab moves to the next epoch’s rooms early in it and leaves its rooms when closed', async () => {
    fakeTime()
    const server = fakeServer()
    const socket = server.socket()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const room = await join(server.endpoints(), { socket })
    await vi.advanceTimersByTimeAsync(0)

    await vi.advanceTimersByTimeAsync(300_000)
    const moved = [[...socket.joined], room.status.liveState]
    const now = server.roomKeys().keys
    vi.mocked(Math.random).mockRestore()
    await room.close()

    expect(moved).toEqual([now, 'live'])
    expect([...socket.joined]).toEqual([])
  })

  it.each([
    [true, { pointer: { x: 1, y: 2 } }],
    [false, null],
  ])('a reader in an app that shares readers’ positions (%s) sends %o', async (shares, sent) => {
    const server = fakeServer()
    server.access.canWrite = false
    const socket = server.socket()
    const cursors: unknown[] = []
    const emit = socket.emit
    socket.emit = (event, payload: { rooms: string[]; state?: { cursor: unknown } }, ack) => {
      if (event === 'suite_collab_presence') cursors.push(payload.state?.cursor ?? null)
      emit(event, payload, ack)
    }
    const adapter = { ...adapterAt(1), readersSharePosition: shares }
    const reader = await join(server.endpoints(), { socket, adapter })
    await idle()

    reader.presence!.awareness.setLocalStateField('cursor', { pointer: { x: 1, y: 2 } })
    await new Promise((resolve) => setTimeout(resolve, 80))

    expect(reader.status.canWrite).toBe(false)
    expect(cursors.at(-1) ?? null).toEqual(sent)
  })

  it('a peer’s caret saying it has applied a row this tab never heard makes the tab pull it', async () => {
    fakeTime()
    const server = fakeServer()
    const socket = server.socket()
    const reader = await join(server.endpoints(), { socket })
    const writer = await join(server.endpoints(), { socket: server.socket() })
    await vi.advanceTimersByTimeAsync(0)
    server.realtime.publishing = false
    await type(writer, 'unheard')
    const [key] = server.roomKeys().keys
    const pid = 2 ** 31 + 5

    socket.hear('suite_collab_presence_join', { room: key, pid, user: 'b@x.com' })
    socket.hear('suite_collab_presence', {
      room: key,
      states: [{ pid, user: 'b@x.com', n: 1, state: { at: 1 } }],
    })
    await vi.advanceTimersByTimeAsync(1100)

    expect([reader.status.liveState, text(reader), reader.presence?.peers]).toEqual([
      'live',
      'unheard',
      [{ pid, user: 'b@x.com', arrival: null, idleSince: null }],
    ])
  })

  it('a peer’s caret claiming rows that don’t exist makes the tab pull at most once in ten seconds', async () => {
    fakeTime()
    vi.setSystemTime(1_800_000_000_000)
    const server = fakeServer()
    const socket = server.socket()
    const reader = await join(server.endpoints(), { socket })
    await vi.advanceTimersByTimeAsync(0)
    const [key] = server.roomKeys().keys
    const pid = 2 ** 31 + 5
    socket.hear('suite_collab_presence_join', { room: key, pid, user: 'b@x.com' })
    function claim(clock: number, at: unknown) {
      socket.hear('suite_collab_presence', {
        room: key,
        states: [{ pid, user: 'b@x.com', n: clock, state: { at } }],
      })
    }

    server.pulls.length = 0
    for (let clock = 1; clock <= 20; clock++) {
      claim(clock, [2.5, -3, 2 ** 60][clock % 3])
      await vi.advanceTimersByTimeAsync(100)
    }

    const oddPulls = server.pulls.length
    for (let clock = 21; clock <= 270; clock++) {
      claim(clock, 1e9)
      await vi.advanceTimersByTimeAsync(100)
    }

    expect([reader.status.liveState, oddPulls, server.pulls.length]).toEqual(['live', 0, 3])
  })
  it("tells the app when another tab changes the document's comments, and only for this document", async () => {
    fakeTime()
    const server = fakeServer()
    const threadsChanged = vi.fn()
    await join(server.endpoints(), { socket: server.socket(), threadsChanged })
    await vi.advanceTimersByTimeAsync(0)
    threadsChanged.mockClear()

    server.threadsChanged()
    server.realtime.sockets[0].hear('suite_collab_ctl', { lineage: 'another', kind: 'threads' })
    await vi.advanceTimersByTimeAsync(0)

    expect(threadsChanged).toHaveBeenCalledTimes(1)
  })

  it('tells the app to read the comments again once the socket is back, since notices sent meanwhile are lost', async () => {
    fakeTime()
    const server = fakeServer()
    const threadsChanged = vi.fn()
    await join(server.endpoints(), { socket: server.socket(), threadsChanged })
    await vi.advanceTimersByTimeAsync(0)
    threadsChanged.mockClear()

    server.realtime.sockets[0].drop()
    server.threadsChanged()
    await vi.advanceTimersByTimeAsync(5000)
    const whileDown = threadsChanged.mock.calls.length
    server.realtime.sockets[0].back()
    await vi.advanceTimersByTimeAsync(100)

    expect([whileDown, threadsChanged.mock.calls.length]).toEqual([0, 1])
  })

  it('inflates raw-deflate compressed live rows without falling back to a pull', async () => {
    const server = fakeServer()
    const writer = await join(server.endpoints())
    const reader = await join(server.endpoints(), { socket: server.socket() })
    const pullsBefore = server.pulls.length

    const sampleDoc = new yjs.Doc()
    sampleDoc.clientID = 77
    sampleDoc.getText('t').insert(0, 'compressed collaborative payload '.repeat(20))
    const rawUpdate = yjs.encodeStateAsUpdate(sampleDoc)

    const stream = new CompressionStream('deflate-raw')
    const writeStream = stream.writable.getWriter()
    const written = writeStream.write(rawUpdate.slice()).then(() => writeStream.close())
    const compressed = new Uint8Array(await new Response(stream.readable).arrayBuffer())
    await written

    server.realtime.sockets[0].hear('suite_collab_row', {
      lineage: writer.lineage,
      rev: 1,
      schema: 1,
      z: base64(compressed),
    })

    await vi.waitFor(() => {
      expect(text(reader)).toBe('compressed collaborative payload '.repeat(20))
    })
    expect(server.pulls.length).toBe(pullsBefore)
  })

  it('repairs without an unhandled rejection when a compressed live row is corrupt', async () => {
    const server = fakeServer()
    const writer = await join(server.endpoints())
    const reader = await join(server.endpoints(), { socket: server.socket() })
    await type(writer, 'saved')
    const pullsBefore = server.pulls.length

    server.realtime.sockets[0].hear('suite_collab_row', {
      lineage: writer.lineage,
      rev: 1,
      schema: 1,
      z: btoa('not-valid-deflate-bytes'),
    })

    await vi.waitFor(() => {
      expect(server.pulls.length).toBeGreaterThan(pullsBefore)
    })
    expect(text(reader)).toBe('saved')
  })
})
