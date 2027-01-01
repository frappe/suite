import { fromPartial } from '@total-typescript/shoehorn'
import { toast } from 'frappe-ui'
import { createPinia } from 'pinia'
import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { client } from '@/api'
import type { SocketLike } from '@/platform/realtime'

import { createChat } from '../../media/chat'
import { useChat } from '../useChat'
import { useChatStore, type ChatMessage, type ChatStore } from '../useChatStore'

vi.mock('frappe-ui', () => ({
  toast: { error: vi.fn() },
}))

vi.mock('../../utils/audioNotifications', () => ({
  default: { playChatNotification: vi.fn() },
}))

function makeChatStore(): ChatStore {
  const messages: ChatMessage[] = []
  return fromPartial<ChatStore>({
    isChatOpen: true,
    chatMessages: messages,
    hasUnreadMessages: false,
    hostOnlyChat: false,
    pinnedMessage: null,
    setPinnedMessage: vi.fn(),
    toggleChat: vi.fn(),
    markAsRead: vi.fn(),
    addMessage: vi.fn((message: ChatMessage) => messages.push(message)),
    $reset: vi.fn(),
  })
}

function makeTransport() {
  const handlers = new Map<string, (data: unknown) => void>()
  return {
    on: vi.fn((event: string, handler: (data: unknown) => void) => {
      handlers.set(event, handler)
    }),
    off: vi.fn((event: string, handler: (data: unknown) => void) => {
      if (handlers.get(event) === handler) handlers.delete(event)
    }),
    isConnected: vi.fn(() => true),
    sendChatMessage: vi.fn(),
    sendChatPin: vi.fn(),
    emitSnapshot: (data: unknown) => handlers.get('chat:snapshot')?.(data),
    emitChatMessage: (data: unknown) => handlers.get('chat:message')?.(data),
    emitPinUpdated: (data: unknown) => handlers.get('chat:pin_updated')?.(data),
    emitExistingPinned: (data: unknown) => handlers.get('existing_pinned_message')?.(data),
  }
}

const currentUser = {
  currentUser: {
    value: {
      user_id: 'alice@example.com',
      full_name: 'Alice',
      name: 'Alice',
    },
  },
}

describe('useChat', () => {
  function setup(chatStore: ChatStore, notify = vi.fn()) {
    const listeners = new Map<string, (value: unknown) => void>()
    const socket: SocketLike = {
      connected: true,
      on(event, listener) {
        listeners.set(event, listener)
        return this
      },
      off(event) {
        listeners.delete(event)
        return this
      },
      emit() {
        return this
      },
    }
    let revision = 0
    let snapshot = {
      channel: 'channel',
      revision,
      messages: [],
      reactions: [],
      pinned: null,
      pinnedId: null,
      pinnedRetained: false,
      hostOnlyChat: false,
    }
    const send = vi.fn()
    const mutation = vi.spyOn(client, 'mutation').mockImplementation(async (operation, input) => {
      return operation.publicName === 'chat.history' ? snapshot : send(input)
    })
    const callChat = createChat(
      () => ({ meeting_id: 'meeting', call_id: 'call', connection_id: 'connection' }),
      () => socket,
    )
    const access = () => ({
      channel: 'channel',
      participantId: 'alice@example.com',
      hostOnlyChat: false,
      revision,
    })
    const emitSnapshot = (value: unknown) => {
      snapshot = { ...snapshot, ...fromPartial<typeof snapshot>(value), revision: ++revision }
      callChat.setAccess(access())
    }
    const emitChatMessage = (value: unknown) => {
      listeners.get('meet_chat')?.({
        channel: 'channel',
        revision: ++revision,
        events: [['chat:message', value]],
      })
    }
    const chat = useChat({
      chatStore,
      currentUser: fromPartial(currentUser),
      transport: callChat.transport,
    })
    const disposeEvents = chat.setupChatEvents(notify)
    callChat.setAccess(access())
    onTestFinished(() => {
      disposeEvents()
      callChat.setAccess(undefined)
      mutation.mockRestore()
    })
    return { chat, emitSnapshot, emitChatMessage, send }
  }

  it('restores missed chat and replaces stale reaction counts without notifying or duplicating messages', async () => {
    const chatStore = useChatStore(createPinia())
    const notify = vi.fn()
    const { emitSnapshot } = setup(chatStore, notify)
    await Promise.resolve()

    const original = { messageId: 'm1', message: 'Original', fromUser: 'bob', fromName: 'Bob' }
    chatStore.addMessage({
      id: 1,
      messageId: 'm1',
      message: 'Original',
      user_id: 'bob',
      user_name: 'Bob',
      timestamp: '2026-11-24T12:00:00Z',
    })
    chatStore.setReactions({ messageId: 'm1', reactions: [{ emoji: '👍', userIds: ['alice'] }] })
    emitSnapshot({
      messages: [
        { ...original, message: 'Updated', edited: true },
        {
          messageId: 'm2',
          message: 'Reply while you were away',
          fromUser: 'bob',
          fromName: 'Bob',
          replyTo: original,
        },
      ],
      reactions: [{ messageId: 'm2', reactions: [{ emoji: '❤️', userIds: ['bob'] }] }],
      pinnedId: null,
      pinnedRetained: false,
      hostOnlyChat: true,
    })

    await vi.waitFor(() =>
      expect(chatStore.chatMessages.map(({ messageId }) => messageId)).toEqual(['m1', 'm2']),
    )
    expect(chatStore.chatMessages[0]).toMatchObject({ id: 1, message: 'Updated', edited: true })
    expect(chatStore.chatMessages[1]?.replyTo?.message).toBe('Original')
    expect(chatStore.reactionsByMessage).toEqual({ m2: [{ emoji: '❤️', userIds: ['bob'] }] })
    expect(chatStore.hostOnlyChat).toBe(true)
    expect(notify).not.toHaveBeenCalled()
  })

  it('notifies for inbound messages while chat is closed', async () => {
    const chatStore = useChatStore(createPinia())
    chatStore.isChatOpen = false
    const notify = vi.fn()
    const { emitChatMessage } = setup(chatStore, notify)
    await Promise.resolve()

    emitChatMessage({
      fromUser: 'bob@example.com',
      fromName: 'Bob',
      message: 'Hello',
    })
    await Promise.resolve()

    expect(notify).toHaveBeenCalledWith({
      message: 'Hello',
      fromUser: 'bob@example.com',
      fromName: 'Bob',
      type: 'chat',
    })
  })

  it('shows an error without sending an oversized draft', async () => {
    const chatStore = useChatStore(createPinia())
    const { chat, send } = setup(chatStore)

    await expect(chat.onSendChat('🙂'.repeat(8192) + '!')).resolves.toBe(false)
    expect(toast.error).toHaveBeenCalledWith('This message is too long. Shorten it and try again.')
    expect(send).not.toHaveBeenCalled()
    expect(chatStore.chatMessages).toEqual([])
  })

  it('reports a rejected send as failed and leaves it out of the timeline', async () => {
    const chatStore = useChatStore(createPinia())
    const { chat, send } = setup(chatStore)
    send.mockRejectedValue(new Error('Connection lost'))

    await expect(chat.onSendChat('Please keep this draft')).resolves.toBe(false)
    expect(send).toHaveBeenCalled()
    expect(chatStore.chatMessages).toEqual([])
  })

  it('sends each message under its own ID, so the server does not take it for a repeat', async () => {
    const { chat, send } = setup(useChatStore(createPinia()))
    send.mockResolvedValue({ success: true, timestamp: '2026-07-28T12:02:00.000Z' })

    await chat.onSendChat('One')
    await chat.onSendChat('Two')

    const ids = send.mock.calls.map(([input]) => input.client_id)
    expect(ids).toEqual([expect.any(String), expect.any(String)])
    expect(new Set(ids).size).toBe(2)
  })

  it('uses the server timestamp for locally sent messages', async () => {
    const chatStore = useChatStore(createPinia())
    const timestamp = '2026-07-28T12:02:00.000Z'
    const { chat, send } = setup(chatStore)
    send.mockResolvedValue({ success: true, timestamp, messageId: 'msg-1' })

    await chat.onSendChat('After the poll')

    expect(chatStore.chatMessages.at(-1)?.timestamp).toBe(timestamp)
    expect(chatStore.chatMessages.at(-1)?.messageId).toBe('msg-1')
  })
})

describe('useChat pinning', () => {
  it('sends chat:pin with the message id via pinMessage', async () => {
    const chatStore = makeChatStore()
    const transport = makeTransport()
    const chat = useChat({
      chatStore,
      currentUser: fromPartial(currentUser),
      transport: fromPartial(transport),
    })

    await chat.pinMessage('msg-42')

    expect(transport.sendChatPin).toHaveBeenCalledWith('msg-42', 'pin')
  })

  it('updates the pinned message on chat:pin_updated', async () => {
    const chatStore = makeChatStore()
    const transport = makeTransport()
    const chat = useChat({
      chatStore,
      currentUser: fromPartial(currentUser),
      transport: fromPartial(transport),
    })
    chat.setupChatEvents(vi.fn())

    transport.emitPinUpdated({
      pinned: {
        messageId: 'msg-1',
        message: 'Pinned text',
        fromUser: 'bob@example.com',
        fromName: 'Bob',
        timestamp: '2026-07-28T12:00:00.000Z',
      },
    })
    await Promise.resolve()

    expect(chatStore.setPinnedMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        messageId: 'msg-1',
        user_id: 'bob@example.com',
        user_name: 'Bob',
        message: 'Pinned text',
      }),
    )
  })

  it('clears the pinned message when chat:pin_updated sends null', async () => {
    const chatStore = makeChatStore()
    const transport = makeTransport()
    const chat = useChat({
      chatStore,
      currentUser: fromPartial(currentUser),
      transport: fromPartial(transport),
    })
    chat.setupChatEvents(vi.fn())

    transport.emitPinUpdated({ pinned: null })
    await Promise.resolve()

    expect(chatStore.setPinnedMessage).toHaveBeenCalledWith(null)
  })

  it('restores an existing pinned message for late joiners', async () => {
    const chatStore = makeChatStore()
    const transport = makeTransport()
    const chat = useChat({
      chatStore,
      currentUser: fromPartial(currentUser),
      transport: fromPartial(transport),
    })
    chat.setupChatEvents(vi.fn())

    transport.emitExistingPinned({
      pinned: {
        messageId: 'msg-9',
        message: 'Welcome',
        fromUser: 'host@example.com',
        fromName: 'Host',
        timestamp: '2026-07-28T12:05:00.000Z',
      },
    })
    await Promise.resolve()

    expect(chatStore.setPinnedMessage).toHaveBeenCalledWith(
      expect.objectContaining({ messageId: 'msg-9', message: 'Welcome' }),
    )
    expect(chatStore.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({ messageId: 'msg-9', message: 'Welcome' }),
    )
  })

  it('carries the server message id onto inbound messages', async () => {
    const chatStore = makeChatStore()
    const transport = makeTransport()
    const chat = useChat({
      chatStore,
      currentUser: fromPartial(currentUser),
      transport: fromPartial(transport),
    })
    chat.setupChatEvents(vi.fn())

    transport.emitChatMessage({
      fromUser: 'bob@example.com',
      fromName: 'Bob',
      message: 'With an id',
      messageId: 'msg-5',
      timestamp: '2026-07-28T12:00:00.000Z',
    })
    await Promise.resolve()

    expect(chatStore.chatMessages.at(-1)?.messageId).toBe('msg-5')
  })
})
