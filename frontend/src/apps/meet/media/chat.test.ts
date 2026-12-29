import { beforeEach, expect, it, vi } from 'vitest'

import { api } from '@/api'
import type { SocketLike } from '@/platform/realtime'
import { TransportError } from '@/platform/transport'

import { createCallEncryption, type CallEncryption } from './callEncryption'
import { createChat } from './chat'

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
const chatSnapshot = {
  messages: [],
  reactions: [],
  pinnedId: null,
  pinnedRetained: false,
  hostOnlyChat: false,
}
const snapshot = {
  ...chatSnapshot,
  pinned: null,
  channel: 'first',
  revision: 0,
  hands: {},
  polls: [],
}

function setup(
  getEncryption: () => CallEncryption | undefined = () => undefined,
  onMuted?: () => void,
) {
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
    ...createChat(
      () => connection,
      () => socket,
      getEncryption,
      onMuted,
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
  expect(history).toHaveBeenCalledWith(chatSnapshot)
  expect(pin).toHaveBeenCalledWith({ pinned: null })
  expect(messages).toHaveBeenCalledExactlyOnceWith(message)

  receive('meet_chat', { channel: 'other', revision: 2, events: [['chat:message', message]] })
  receive('meet_chat', { channel: 'first', revision: 1, events: [['chat:message', message]] })
  expect(messages).toHaveBeenCalledTimes(1)

  const corrected = { ...message, message: 'Updated', edited: true }
  mutation.mockResolvedValueOnce({ ...snapshot, revision: 2, messages: [corrected] })
  receive('meet_chat', {
    channel: 'first',
    revision: 2,
    events: [['chat:edited', { messageId: 'next' }]],
  })
  await Promise.resolve()
  expect(history).toHaveBeenLastCalledWith({ ...chatSnapshot, messages: [corrected] })
  expect(messages).toHaveBeenCalledTimes(1)
})

it('rejoins after disconnect and ignores an in-flight snapshot for a rotated room', async () => {
  const { setAccess, transport, socket, receive } = setup()
  const stale = Promise.withResolvers<typeof snapshot>()
  mutation.mockReturnValueOnce(stale.promise)
  const rotated = { ...snapshot, channel: 'new', revision: 2, hostOnlyChat: true }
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
  expect(history).toHaveBeenCalledExactlyOnceWith({ ...chatSnapshot, hostOnlyChat: true })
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

  expect(history).toHaveBeenCalledExactlyOnceWith(chatSnapshot)
  expect(socket.emit).not.toHaveBeenCalled()

  const missedPin = { ...snapshot, pinnedId: 'pinned-while-offline', revision: 2 }
  mutation.mockResolvedValueOnce(missedPin)
  setAccess({ ...access, revision: 2 })
  await Promise.resolve()
  expect(history).toHaveBeenLastCalledWith({ ...chatSnapshot, pinnedId: 'pinned-while-offline' })
})

it('uses admitted HTTP credentials for writes and maps chat actions to the API inputs', async () => {
  const { transport } = setup()
  await transport.sendChatMessage('Reply', { replyToId: 'message', clientId: 'untrusted' })
  await transport.editChatMessage('message', 'Updated')
  await transport.setChatReaction({ messageId: 'message', emoji: '👍', active: true })
  await transport.sendChatPin('message', 'unpin')
  expect(mutation.mock.calls).toEqual([
    [
      api.meet.chat.send,
      { ...connection, message: 'Reply', reply_to_id: 'message', client_id: 'untrusted' },
      { silent: true },
    ],
    [
      api.meet.chat.edit,
      { ...connection, message_id: 'message', message: 'Updated' },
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

it('shares the chat subscription for activity while keeping reactions outside snapshot sequencing', async () => {
  const { setAccess, transport, activity, receive, socket } = setup()
  const history = vi.fn()
  const reaction = vi.fn()
  const hand = vi.fn()
  const poll = vi.fn()
  const chat = vi.fn()
  activity.on('existing_raised_hands', history)
  activity.on('reaction:message', reaction)
  activity.on('hand_raised', hand)
  activity.on('poll:update', poll)
  transport.on('chat:message', chat)

  const raised = { participantId: 'guest', raised: true, timestamp: 'now' }
  const emoji = { fromUser: 'guest', reaction: '🎉' }
  const result = { pollId: 'p', isActive: true }
  const message = { messageId: 'new', message: 'Hello' }
  setAccess(access)
  receive('meet_chat', { channel: 'first', revision: null, events: [['reaction:message', emoji]] })
  receive('meet_chat', { channel: 'first', revision: null, events: [['hand_raised', raised]] })
  receive('meet_chat', { channel: 'old', revision: null, events: [['reaction:message', emoji]] })
  receive('meet_chat', { channel: 'first', revision: 1, events: [['hand_raised', raised]] })
  receive('meet_chat', { channel: 'first', revision: 2, events: [['poll:update', result]] })
  receive('meet_chat', { channel: 'first', revision: 3, events: [['chat:message', message]] })

  expect(reaction).toHaveBeenCalledExactlyOnceWith(emoji)
  expect(hand).not.toHaveBeenCalled()
  await Promise.resolve()
  expect(socket.emit).toHaveBeenCalledExactlyOnceWith('task_subscribe', 'first')
  expect(history).toHaveBeenCalledWith({ hands: {} })
  expect(hand).toHaveBeenCalledExactlyOnceWith(raised)
  expect(poll).toHaveBeenCalledExactlyOnceWith(result)
  expect(chat).toHaveBeenCalledExactlyOnceWith(message)
})

it('authenticates each alternate activity command with the admitted connection', async () => {
  const { activity } = setup()
  activity.sendReaction('🎉')
  await activity.sendRaiseHand(false, 'participant')
  await activity.createPoll('Ready?', [{ text: 'Yes' }, { text: 'No' }])
  await activity.vote('p', 'a')

  const opts = { silent: true }
  expect(mutation.mock.calls).toEqual([
    [api.meet.activity.react, { ...connection, emoji: '🎉' }, opts],
    [api.meet.activity.hand, { ...connection, raised: false, target: 'participant' }, opts],
    [
      api.meet.activity.create_poll,
      { ...connection, question: 'Ready?', options: ['Yes', 'No'] },
      opts,
    ],
    [api.meet.activity.vote, { ...connection, poll_id: 'p', option_id: 'a' }, opts],
  ])
})

it('delivers restriction changes in revision order while ignoring stale call status', async () => {
  const { setAccess, transport, receive } = setup()
  const restriction = vi.fn()
  transport.on('chat:restriction_updated', restriction)
  setAccess(access)
  await Promise.resolve()

  receive('meet_chat', {
    channel: 'first',
    revision: 1,
    events: [['chat:restriction_updated', { enabled: true }]],
  })
  setAccess({ ...access, hostOnlyChat: false })

  expect(restriction.mock.calls).toEqual([[{ enabled: false }], [{ enabled: true }]])
})

it('reports a send the host has restricted', async () => {
  const { transport } = setup()
  const failure = vi.fn()
  transport.on('chat:refused', failure)
  mutation.mockRejectedValueOnce(
    new TransportError({
      type: 'ChatRestricted',
      message: 'Only hosts and co-hosts can send messages right now.',
      status: 403,
      fromServer: true,
    }),
  )

  await expect(transport.sendChatMessage('Blocked')).rejects.toThrow('Only hosts and co-hosts')
  expect(failure).toHaveBeenCalledExactlyOnceWith({
    code: 'HOST_ONLY_CHAT',
    error: 'Only hosts and co-hosts can send messages right now.',
    timestamp: expect.stringMatching(/^.+Z$/),
  })
})

it('reports a refused host control and normalizes raise-hand acknowledgments', async () => {
  const { activity, transport } = setup()
  const failure = vi.fn()
  transport.on('chat:refused', failure)
  mutation.mockResolvedValueOnce({ ok: true })
  await expect(activity.sendRaiseHand(true)).resolves.toEqual({ success: true })

  mutation.mockRejectedValueOnce(
    new TransportError({
      type: 'ValidationError',
      message: 'Participant does not have a raised hand',
      status: 400,
      fromServer: true,
    }),
  )
  await expect(activity.sendRaiseHand(false, 'peer')).rejects.toThrow(
    'Participant does not have a raised hand',
  )
  expect(failure).toHaveBeenCalledExactlyOnceWith({
    error: 'Participant does not have a raised hand',
    timestamp: expect.stringMatching(/^.+Z$/),
  })
})

it('seals what it sends and shows only text it can open, in order', async () => {
  const offers: { sender_id: number; key_package: string }[] = []
  let epoch = 0
  const encryption = createCallEncryption({
    meetingId: 'room',
    participantId: () => 'guest',
    snapshot: () => ({
      state: 'joined',
      participants: [{ connection: 'c', subject: 'guest' }],
      publications: [],
      remoteTracks: [],
      localTracks: {},
      visibleCameraLimit: 16,
    }),
    server: {
      offer: async (offer) => ({ accepted: offers.push(offer) > 0 }),
      commit: async (commit) => ({ accepted: (epoch = commit.epoch) > 0 }),
      changes: async () => ({
        revision: epoch,
        epoch,
        epochs: [],
        members: offers.map((offer) => ({ participant: 'guest', ...offer, keyed: epoch > 0 })),
      }),
    },
  })
  await encryption.start(5000)
  let current: CallEncryption | undefined = encryption
  const { setAccess, transport, activity, receive } = setup(() => current)
  const [history, message] = [vi.fn(), vi.fn()]
  message.mockImplementationOnce(() => {
    throw new Error('listener failed')
  })
  transport.on('chat:snapshot', history)
  transport.on('chat:message', message)

  await transport.sendChatMessage('Secret')
  const creating = activity.createPoll('Where?', [{ text: 'Here' }, { text: 'There' }])
  current = undefined
  await creating.catch(() => {})
  current = encryption
  const [[, sent], [, poll]] = mutation.mock.calls
  for (const text of [sent.message, poll.question, ...poll.options])
    expect(text).toMatch(/^e2ee:1:/)

  const old = { messageId: 'old', message: `e2ee:0:${'A'.repeat(60)}` }
  const first = { messageId: 'first', message: await encryption.seal('First') }
  mutation.mockResolvedValue({ ...snapshot, messages: [old, first] })
  setAccess(access)
  await vi.waitFor(() =>
    expect(history).toHaveBeenCalledWith({
      ...chatSnapshot,
      messages: [{ messageId: 'first', message: 'First' }],
      unavailable: true,
    }),
  )
  const reply = { ...first, messageId: 'reply', replyTo: old }
  const plain = { messageId: 'plain', message: 'Injected by the server' }
  for (const [index, item] of [reply, plain, { ...first, messageId: 'last' }].entries())
    receive('meet_chat', {
      channel: 'first',
      revision: index + 1,
      events: [['chat:message', item]],
    })
  await vi.waitFor(() => expect(message).toHaveBeenCalledTimes(2))
  expect(message.mock.calls.map(([value]) => [value.messageId, value.message])).toEqual([
    ['reply', 'First'],
    ['last', 'First'],
  ])
  expect(message.mock.calls[0][0].replyTo.message).toBe('Earlier encrypted message unavailable')
  encryption.close()
})

it('reports a mute only to the person the host muted', () => {
  const onMuted = vi.fn()
  const { setAccess, receive } = setup(undefined, onMuted)
  setAccess(access)
  const mute = (participantId: string) =>
    receive('meet_chat', {
      channel: 'first',
      revision: null,
      events: [['participant:muted', { participantId }]],
    })

  mute('someone-else')
  expect(onMuted).not.toHaveBeenCalled()
  mute('guest')
  expect(onMuted).toHaveBeenCalledOnce()
})
