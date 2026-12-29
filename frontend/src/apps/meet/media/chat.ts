import { api, client, type InputOf, type OutputOf } from '@/api'
import { getRealtimeSocket } from '@/platform/realtime'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import { ChatRefusedError, type ChatTransport } from '../composables/useChat'
import { isUnknownRecord } from '../types'
import type { CallEncryption } from './callEncryption'

const event = 'meet_chat'
const durableEvents = new Set([
  'chat:edited',
  'chat:message',
  'chat:message_evicted',
  'chat:pin_updated',
  'chat:reactions_updated',
  'chat:restriction_updated',
  'hand_raised',
  'poll:new',
  'poll:update',
])

export interface ChatAccess {
  channel: string
  revision: number
  participantId: string
  hostOnlyChat: boolean
}

type HistoryInput = InputOf<typeof api.meet.chat.history>
type HistoryOutput = OutputOf<typeof api.meet.chat.history>
type Listener = (value: unknown) => void
type Update = [event: string, value: unknown]

export function createChat(
  getParams: () => HistoryInput | undefined,
  getSocket = getRealtimeSocket,
  getEncryption: () => CallEncryption | undefined = () => undefined,
  onMuted: () => void = () => {},
) {
  const listeners = new Map<string, Listener>()
  const pending = new Map<number, Update[]>()
  let socket: ReturnType<typeof getSocket> | undefined
  let access: ChatAccess | undefined
  let revision = -1
  let generation = 0
  let syncing = false
  let latestEdit = -1

  function params(): HistoryInput {
    const current = getParams()
    if (!current) throw new Error(__('Meeting chat is disconnected.'))
    return current
  }

  let delivery = Promise.resolve()

  function dispatch(name: string, value: unknown) {
    const encryption = getEncryption()
    const listener = listeners.get(name)
    if (!encryption || !listener) {
      listener?.(value)
      return
    }
    delivery = delivery
      .then(async () => {
        const opened = await encryption.open(value)
        if (opened === undefined || listeners.get(name) !== listener) return
        listener(name === 'chat:snapshot' ? markUnavailable(value, opened) : opened)
      })
      .catch((error: unknown) => console.error('Failed to deliver a chat update:', error))
  }

  function markUnavailable(sealed: unknown, opened: unknown) {
    if (!isUnknownRecord(sealed) || !isUnknownRecord(opened)) return opened
    const count = (messages: unknown) => (Array.isArray(messages) ? messages.length : 0)
    return { ...opened, unavailable: count(opened.messages) < count(sealed.messages) }
  }

  async function seal(text: string) {
    const encryption = getEncryption()
    return encryption ? encryption.seal(text) : text
  }

  function flush() {
    for (const next of pending.keys()) {
      if (next <= revision) pending.delete(next)
    }
    while (pending.has(revision + 1)) {
      if (revision < latestEdit) return
      revision += 1
      for (const [name, value] of pending.get(revision) ?? []) dispatch(name, value)
      pending.delete(revision)
    }
  }

  async function sync() {
    if (syncing || !access) return
    syncing = true
    const requestedEdit = latestEdit
    let refresh = false
    const started = generation
    try {
      const snapshot: HistoryOutput = await client.mutation(api.meet.chat.history, params(), {
        silent: true,
      })
      if (started !== generation || snapshot.channel !== access?.channel) return
      revision = snapshot.revision
      const { messages, reactions, pinnedId, pinnedRetained, hostOnlyChat } = snapshot
      dispatch('chat:snapshot', { messages, reactions, pinnedId, pinnedRetained, hostOnlyChat })
      dispatch('existing_pinned_message', { pinned: snapshot.pinned })
      dispatch('existing_raised_hands', { hands: snapshot.hands })
      dispatch('existing_polls', { polls: snapshot.polls })
      flush()
      refresh = latestEdit > requestedEdit && latestEdit > revision
    } catch {
      return
    } finally {
      if (started === generation) {
        syncing = false
        if (refresh) void sync()
      }
    }
  }

  function receive(value: unknown) {
    if (!isUnknownRecord(value) || !access || value.channel !== access.channel) return
    if (!Array.isArray(value.events)) return
    if (value.revision === null) {
      const entry: unknown = value.events.length === 1 ? value.events[0] : undefined
      if (Array.isArray(entry) && entry[0] === 'reaction:message') {
        dispatch('reaction:message', entry[1])
      }
      if (Array.isArray(entry) && entry[0] === 'keys:changed') getEncryption()?.update()
      if (
        Array.isArray(entry) &&
        entry[0] === 'participant:muted' &&
        isUnknownRecord(entry[1]) &&
        entry[1].participantId === access.participantId
      )
        onMuted()
      return
    }
    if (
      typeof value.revision !== 'number' ||
      !Number.isSafeInteger(value.revision) ||
      value.revision <= revision
    )
      return

    const events: unknown[] = value.events
    const updates: Update[] = []
    for (const entry of events) {
      if (!Array.isArray(entry)) return
      const [name, payload]: unknown[] = entry
      if (typeof name !== 'string' || !durableEvents.has(name)) return
      updates.push([name, payload])
    }
    if (updates.some(([name]) => name === 'chat:edited')) {
      latestEdit = Math.max(latestEdit, value.revision)
    }
    pending.set(value.revision, updates)
    if (!syncing && revision >= 0) flush()
    if (pending.size) void sync()
  }

  function reset() {
    generation += 1
    revision = -1
    latestEdit = -1
    syncing = false
    pending.clear()
  }

  function subscribe() {
    reset()
    if (!access) return
    if (socket?.connected) socket.emit('task_subscribe', access.channel)
    void sync()
  }

  function setAccess(next: ChatAccess | undefined) {
    const previous = access
    access = next
    if (previous?.channel !== next?.channel) {
      if (previous && socket?.connected) socket.emit('task_unsubscribe', previous.channel)
      if (!next) {
        reset()
        socket?.off(event, receive)
        socket?.off('connect', subscribe)
        socket?.off('disconnect', reset)
        socket = undefined
        return
      }
      if (!socket) {
        socket = getSocket()
        socket.on(event, receive)
        socket.on('connect', subscribe)
        socket.on('disconnect', reset)
      }
      dispatch('chat:restriction_updated', { enabled: next.hostOnlyChat })
      subscribe()
    }
    if (!next) return
    if (revision < next.revision || pending.size) void sync()
  }

  const transport: ChatTransport = {
    on(name, listener) {
      listeners.set(name, listener)
    },
    off(name) {
      listeners.delete(name)
    },
    isConnected: () => Boolean(access),
    async sendChatMessage(text, { clientId, replyToId } = {}) {
      try {
        const message = await seal(text)
        return await client.mutation(
          api.meet.chat.send,
          {
            ...params(),
            message,
            client_id: clientId || undefined,
            reply_to_id: replyToId || undefined,
          },
          { silent: true },
        )
      } catch (error) {
        if (!(error instanceof TransportError) || !error.details.fromServer) throw error
        if (error.type === 'ChatRestricted') {
          dispatch('chat:refused', {
            code: 'HOST_ONLY_CHAT',
            error: error.message,
            timestamp: new Date().toISOString(),
          })
        }
        throw new ChatRefusedError(error.message)
      }
    },
    async editChatMessage(messageId, message) {
      await client.mutation(
        api.meet.chat.edit,
        { ...params(), message_id: messageId, message: await seal(message) },
        { silent: true },
      )
    },
    async setChatReaction({ messageId, emoji, active }) {
      try {
        const { ok } = await client.mutation(
          api.meet.chat.react,
          { ...params(), message_id: messageId, emoji, active },
          { silent: true },
        )
        return { success: ok }
      } catch (error) {
        if (error instanceof TransportError && error.details.fromServer) {
          throw new ChatRefusedError(error.message)
        }
        throw error
      }
    },
    async sendChatPin(messageId, action = 'pin') {
      const { ok } = await client.mutation(
        api.meet.chat.pin,
        { ...params(), message_id: messageId, action },
        { silent: true },
      )
      return { success: ok }
    },
  }

  const activity = {
    on: transport.on,
    off: transport.off,
    isConnected: transport.isConnected,
    sendReaction(emoji: string) {
      void client
        .mutation(api.meet.activity.react, { ...params(), emoji }, { silent: true })
        .catch((error: unknown) => console.error('Failed to send reaction message:', error))
    },
    async sendRaiseHand(raised: boolean, target?: string) {
      try {
        const { ok } = await client.mutation(
          api.meet.activity.hand,
          { ...params(), raised, target },
          { silent: true },
        )
        return { success: ok }
      } catch (error) {
        if (!(error instanceof TransportError) || !error.details.fromServer) throw error
        if (target === undefined) throw new ChatRefusedError('Internal error')
        dispatch('chat:refused', { error: error.message, timestamp: new Date().toISOString() })
        throw new ChatRefusedError(error.message)
      }
    },
    async createPoll(question: string, options: { text: string }[]) {
      const texts = options.map((option) => option.text)
      const [sealedQuestion, ...sealedOptions] = await Promise.all([question, ...texts].map(seal))
      const poll = await client.mutation(
        api.meet.activity.create_poll,
        { ...params(), question: sealedQuestion, options: sealedOptions },
        { silent: true },
      )
      if (!getEncryption()) return poll
      return {
        ...poll,
        question,
        options: poll.options.map((option, index) => ({ ...option, text: texts[index] })),
      }
    },
    vote(pollId: string, optionId: string) {
      return client.mutation(
        api.meet.activity.vote,
        { ...params(), poll_id: pollId, option_id: optionId },
        { silent: true },
      )
    },
  }

  return { transport, activity, setAccess }
}
