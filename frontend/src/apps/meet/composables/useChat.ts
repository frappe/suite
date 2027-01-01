import { toast } from 'frappe-ui'

import { randomId } from '@/platform/random-id'
import { translate as __ } from '@/platform/translation'

import { isUnknownRecord, type ChatQuote } from '../types'
import audioNotificationManager from '../utils/audioNotifications'
import {
  isChatReaction,
  type ChatReactionRequest,
  type ChatReactionsUpdated,
} from '../utils/chatReactions'
import type { ChatMessage, ChatStore } from './useChatStore'
import type { CurrentUser } from './useCurrentUser'

const MAX_CHAT_TEXT_BYTES = 32 * 1024

interface ChatAPI {
  setupChatEvents: (notify?: (notification: ChatNotification) => void) => () => void
  editMessage: (messageId: string, text: string) => Promise<boolean>
  onSendChat: (text: string, replyToId?: string) => Promise<boolean>
  setReaction: (data: ChatReactionRequest) => Promise<void>
  pinMessage: (messageId: string, action?: 'pin' | 'unpin') => void
}

interface ChatNotification {
  message: string
  fromUser: string
  fromName: string
  type: 'chat'
}

interface IncomingChatMessage {
  fromUser: string
  fromName: string
  message: string
  timestamp: string
  messageId?: string
  edited?: boolean
  replyTo?: ChatQuote
}

function normalizeChatMessage(value: unknown): IncomingChatMessage | null {
  if (
    !isUnknownRecord(value) ||
    typeof value.fromUser !== 'string' ||
    typeof value.message !== 'string'
  )
    return null
  const quote = value.replyTo
  const replyTo =
    isUnknownRecord(quote) &&
    typeof quote.messageId === 'string' &&
    typeof quote.fromName === 'string' &&
    typeof quote.message === 'string'
      ? { messageId: quote.messageId, fromName: quote.fromName, message: quote.message }
      : undefined
  return {
    replyTo,
    edited: value.edited === true,
    fromUser: value.fromUser,
    fromName: typeof value.fromName === 'string' ? value.fromName : value.fromUser,
    message: value.message,
    timestamp: typeof value.timestamp === 'string' ? value.timestamp : new Date().toISOString(),
    messageId: typeof value.messageId === 'string' ? value.messageId : undefined,
  }
}

function normalizeReactionUpdate(value: unknown): ChatReactionsUpdated | null {
  if (
    !isUnknownRecord(value) ||
    typeof value.messageId !== 'string' ||
    !Array.isArray(value.reactions)
  )
    return null
  const reactions: ChatReactionsUpdated['reactions'] = []
  const rawReactions: unknown[] = value.reactions
  for (const reaction of rawReactions) {
    if (
      !isUnknownRecord(reaction) ||
      !isChatReaction(reaction.emoji) ||
      !Array.isArray(reaction.userIds)
    )
      return null
    const rawUserIds: unknown[] = reaction.userIds
    const userIds = rawUserIds.filter((id): id is string => typeof id === 'string')
    if (userIds.length) reactions.push({ emoji: reaction.emoji, userIds })
  }
  return { messageId: value.messageId, reactions }
}

export class ChatRefusedError extends Error {}

export interface ChatTransport {
  on(event: string, listener: (value: unknown) => void): void
  off(event: string): void
  isConnected(): boolean
  sendChatMessage(
    text: string,
    options?: { clientId?: string; replyToId?: string },
  ): Promise<{ timestamp: string; messageId: string }>
  editChatMessage(messageId: string, message: string): Promise<void>
  setChatReaction(data: ChatReactionRequest): Promise<{ success: boolean }>
  sendChatPin(messageId: string, action?: 'pin' | 'unpin'): Promise<{ success: boolean }>
}

export function useChat(deps: {
  chatStore: ChatStore
  currentUser: Pick<CurrentUser, 'currentUser'>
  transport: ChatTransport
}): ChatAPI {
  const { chatStore, currentUser, transport } = deps

  function toChatMessage(data: IncomingChatMessage): ChatMessage {
    return {
      id: Date.now() + Math.random(),
      edited: data.edited,
      messageId: data.messageId,
      user_id: data.fromUser,
      user_name: data.fromName,
      message: data.message,
      replyTo: data.replyTo,
      timestamp: data.timestamp,
    }
  }

  const setupChatEvents = (notify?: (notification: ChatNotification) => void) => {
    const subscriptions = new Set<string>()
    function listen(event: string, handler: (value: unknown) => void) {
      subscriptions.add(event)
      transport.on(event, handler)
    }

    listen('chat:snapshot', (value: unknown) => {
      if (
        !isUnknownRecord(value) ||
        !Array.isArray(value.messages) ||
        !Array.isArray(value.reactions)
      )
        return
      const messages = new Map<string, IncomingChatMessage>()
      const rawMessages: unknown[] = value.messages
      for (const raw of rawMessages) {
        const message = normalizeChatMessage(raw)
        if (message?.messageId) messages.set(message.messageId, message)
      }
      const pinnedId = typeof value.pinnedId === 'string' ? value.pinnedId : null
      chatStore.chatMessages = chatStore.chatMessages.filter(
        ({ messageId }) => messageId && (messages.has(messageId) || messageId === pinnedId),
      )
      chatStore.reactionsByMessage = {}
      const rawReactions: unknown[] = value.reactions
      for (const raw of rawReactions) {
        const update = normalizeReactionUpdate(raw)
        if (update) chatStore.setReactions(update)
      }
      chatStore.expiredPinnedMessageId = value.pinnedRetained === false ? pinnedId : null
      chatStore.hostOnlyChat = value.hostOnlyChat === true
      chatStore.hasUnavailableEncryptedHistory = value.unavailable === true
      for (const data of messages.values()) chatStore.addMessage(toChatMessage(data))
    })

    listen('chat:message_evicted', (value: unknown) => {
      if (!isUnknownRecord(value) || typeof value.messageId !== 'string') return
      chatStore.evictMessage(value.messageId)
    })

    function addLiveMessage(message: ChatMessage, own: boolean) {
      chatStore.addMessage(message)
      if (!own && !chatStore.isChatOpen) {
        chatStore.hasUnreadMessages = true
        notify?.({
          message: message.message,
          fromUser: message.user_id,
          fromName: message.user_name,
          type: 'chat',
        })
        audioNotificationManager.playChatNotification()
      }
    }

    listen('chat:edited', (value: unknown) => {
      const data = normalizeChatMessage(value)
      if (data?.messageId && data.edited) chatStore.addMessage(toChatMessage(data))
    })

    listen('chat:message', (value: unknown) => {
      const data = normalizeChatMessage(value)
      if (!data) return
      addLiveMessage(toChatMessage(data), data.fromUser === currentUser.currentUser.value?.user_id)
    })

    const applyPinnedMessage = (value: unknown) => {
      if (!isUnknownRecord(value) || value.pinned == null) {
        chatStore.setPinnedMessage(null)
        return
      }
      const data = normalizeChatMessage(value.pinned)
      if (!data) return
      const message = toChatMessage(data)
      if (message.messageId) chatStore.addMessage(message)
      chatStore.setPinnedMessage(message)
    }

    listen('chat:pin_updated', applyPinnedMessage)
    listen('existing_pinned_message', applyPinnedMessage)
    listen('chat:reactions_updated', (value: unknown) => {
      const update = normalizeReactionUpdate(value)
      if (update) chatStore.setReactions(update)
    })

    listen('chat:restriction_updated', (value: unknown) => {
      if (isUnknownRecord(value) && typeof value.enabled === 'boolean') {
        chatStore.hostOnlyChat = value.enabled
      }
    })

    listen('chat:refused', (value: unknown) => {
      if (isUnknownRecord(value) && value.code === 'HOST_ONLY_CHAT') {
        toast.error(
          __('Could not send the message. The host restricted chat to hosts and co-hosts.'),
        )
        chatStore.hostOnlyChat = true
      }
    })
    return () => {
      for (const event of subscriptions) transport.off(event)
    }
  }

  const onSendChat = async (text: string, replyToId?: string, editId?: string) => {
    if (new TextEncoder().encode(text).length > MAX_CHAT_TEXT_BYTES) {
      toast.error(__('This message is too long. Shorten it and try again.'))
      return false
    }
    const original =
      replyToId &&
      (chatStore.chatMessages.find((message) => message.messageId === replyToId) ??
        (chatStore.pinnedMessage?.messageId === replyToId ? chatStore.pinnedMessage : undefined))
    const replyTo =
      original && original.messageId
        ? { messageId: original.messageId, fromName: original.user_name, message: original.message }
        : undefined

    try {
      if (editId) {
        await transport.editChatMessage(editId, text)
        return true
      }

      const { timestamp, messageId } = await transport.sendChatMessage(text, {
        clientId: randomId(),
        replyToId,
      })

      const message: ChatMessage = {
        id: Date.now() + Math.random(),
        messageId,
        user_id: currentUser.currentUser.value?.user_id ?? '',
        user_name:
          currentUser.currentUser.value?.full_name ||
          currentUser.currentUser.value?.name ||
          currentUser.currentUser.value?.user_id ||
          '',
        message: text,
        replyTo,
        timestamp,
      }
      chatStore.addMessage(message)
      return true
    } catch (error) {
      console.error('Failed to send chat message:', error)
      toast.error(
        editId
          ? __('Could not edit the message')
          : replyToId && error instanceof ChatRefusedError
            ? error.message
            : __('Could not send the message'),
      )
      return false
    }
  }

  const pendingReactions = new Set<string>()
  const setReaction = async (data: ChatReactionRequest) => {
    const key = `${data.messageId}:${data.emoji}`
    if (pendingReactions.has(key)) return
    pendingReactions.add(key)
    try {
      await transport.setChatReaction(data)
    } catch (error) {
      toast.error(
        error instanceof ChatRefusedError
          ? error.message
          : __('Failed to update reaction. Try again.'),
      )
    } finally {
      pendingReactions.delete(key)
    }
  }

  const pinMessage = async (messageId: string, action: 'pin' | 'unpin' = 'pin') => {
    try {
      if (transport.isConnected()) await transport.sendChatPin(messageId, action)
    } catch (error) {
      console.error('Failed to pin chat message:', error)
      toast.error(__('Could not pin the message'))
    }
  }

  return {
    setupChatEvents,
    onSendChat,
    editMessage: (id, text) => onSendChat(text, undefined, id),
    setReaction,
    pinMessage,
  }
}
