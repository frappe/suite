import { beforeEach, expect, it, vi } from 'vitest'

import { api } from '@/api'
import type { SocketLike } from '@/platform/realtime'

import { createPlatformChat } from './platformChat'

const mutation = vi.hoisted(() => vi.fn())
vi.mock('@/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api')>()),
  client: { mutation },
}))

const connection = {
  meeting_id: 'room',
  call_id: 'call',
  connection_id: 'connection',
  guest_id: 'guest',
  guest_session_token: 'proof',
}
const access = { channel: 'first', revision: 0, participantId: 'guest', hostOnlyChat: false }
const snapshot = {
  messages: [],
  reactions: [],
  pinned: null,
  pinnedId: null,
  pinnedRetained: false,
  hostOnlyChat: false,
  channel: 'first',
  revision: 0,
}

function setup() {
  const listeners = new Map<string, (value?: unknown) => void>()
  const socket: SocketLike = {
    connected: true,
    emit: vi.fn().mockReturnThis(),
    on(event, listener) {
      listeners.set(event, listener)
      return this
    },
    off(event) {
      listeners.delete(event)
      return this
    },
  }
  return {
    ...createPlatformChat(
      () => connection,
      () => socket,
    ),
    socket,
    receive: (event: string, value?: unknown) => listeners.get(event)?.(value),
  }
}

beforeEach(() => {
  mutation.mockReset()
  mutation.mockResolvedValue(snapshot)
})

it('joins the authorized Frappe room and reconciles live events against the snapshot', async () => {
  const { setAccess, transport, socket, receive } = setup()
  const history = vi.fn()
  const messages = vi.fn()
  const pin = vi.fn()
  transport.on('chat:snapshot', history)
  transport.on('chat:message', messages)
  transport.on('existing_pinned_message', pin)
  const message = { messageId: 'next', fromUser: 'other', message: 'Live' }

  setAccess(access)
  receive('meet_chat', { channel: 'first', revision: 1, events: [['chat:message', message]] })
  expect(messages).not.toHaveBeenCalled()
  await Promise.resolve()

  expect(socket.emit).toHaveBeenCalledWith('task_subscribe', 'first')
  expect(mutation).toHaveBeenCalledWith(api.meet.chat.history, connection, { silent: true })
  expect(history).toHaveBeenCalledWith(snapshot)
  expect(pin).toHaveBeenCalledWith({ pinned: null })
  expect(messages).toHaveBeenCalledExactlyOnceWith(message)

  receive('meet_chat', { channel: 'other', revision: 2, events: [['chat:message', message]] })
  receive('meet_chat', { channel: 'first', revision: 1, events: [['chat:message', message]] })
  expect(messages).toHaveBeenCalledTimes(1)
})

it('rejoins after disconnect and ignores an in-flight snapshot for a rotated room', async () => {
  const { setAccess, transport, socket, receive } = setup()
  const stale = Promise.withResolvers<typeof snapshot>()
  mutation.mockReturnValueOnce(stale.promise)
  const rotated = { ...snapshot, channel: 'new', revision: 2 }
  mutation.mockResolvedValue(rotated)
  const history = vi.fn()
  const messages = vi.fn()
  transport.on('chat:snapshot', history)
  transport.on('chat:message', messages)

  setAccess(access)
  setAccess({ ...access, channel: 'new', revision: 2 })
  stale.resolve(snapshot)
  await Promise.resolve()
  expect(socket.emit).toHaveBeenCalledWith('task_unsubscribe', 'first')
  expect(socket.emit).toHaveBeenCalledWith('task_subscribe', 'new')
  expect(history).toHaveBeenCalledExactlyOnceWith(rotated)
  receive('meet_chat', { channel: 'first', revision: 3, events: [['chat:message', 'old']] })
  expect(messages).not.toHaveBeenCalled()

  receive('disconnect')
  receive('connect')
  await Promise.resolve()
  expect(socket.emit).toHaveBeenLastCalledWith('task_subscribe', 'new')
  expect(history).toHaveBeenCalledTimes(2)
  setAccess(undefined)
  expect(socket.emit).toHaveBeenLastCalledWith('task_unsubscribe', 'new')
  receive('connect')
  expect(mutation).toHaveBeenCalledTimes(3)
})

it('loads history and fills missed updates using call status while realtime is offline', async () => {
  const { setAccess, socket, transport } = setup()
  socket.connected = false
  const history = vi.fn()
  transport.on('chat:snapshot', history)
  setAccess(access)
  await Promise.resolve()

  expect(history).toHaveBeenCalledExactlyOnceWith(snapshot)
  expect(socket.emit).not.toHaveBeenCalled()

  const missedPin = { ...snapshot, pinnedId: 'pinned-while-offline', revision: 2 }
  mutation.mockResolvedValueOnce(missedPin)
  setAccess({ ...access, revision: 2 })
  await Promise.resolve()
  expect(history).toHaveBeenLastCalledWith(missedPin)
})

it('uses admitted HTTP credentials for writes and maps chat actions to the API inputs', async () => {
  const { transport } = setup()
  await transport.sendChatMessage('Reply', { replyToId: 'message', clientId: 'untrusted' })
  await transport.setChatReaction({ messageId: 'message', emoji: '👍', active: true })
  await transport.sendChatPin('message', 'unpin')
  expect(mutation.mock.calls).toEqual([
    [
      api.meet.chat.send,
      { ...connection, message: 'Reply', reply_to_id: 'message' },
      { silent: true },
    ],
    [
      api.meet.chat.react,
      { ...connection, message_id: 'message', emoji: '👍', active: true },
      { silent: true },
    ],
    [
      api.meet.chat.pin,
      { ...connection, message_id: 'message', action: 'unpin' },
      { silent: true },
    ],
  ])
})
