import { toast } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'

import type { ChatQuote } from '../../../../../suite/meet/types'
import { E2EE_CHAT_PREFIX, MAX_CHAT_TEXT_BYTES } from '../../../../../suite/meet/types/chatLimits'
import {
  isChatReaction,
  type ChatReactionRequest,
  type ChatReactionsUpdated,
} from '../../../../../suite/meet/types/chatReactions'
import { isUnknownRecord } from '../types'
import audioNotificationManager from '../utils/audioNotifications'
import { E2EEMeeting } from '../utils/media/E2EEMeeting'
import { SFUResponseError, type SFUClient } from '../utils/SFUClient'
import type { ChatMessage, ChatStore } from './useChatStore'
import type { CurrentUser } from './useCurrentUser'

interface ChatAPI {
  setupChatEvents: (notify?: (notification: ChatNotification) => void) => () => void
  editMessage: (messageId: string, text: string) => Promise<boolean>
  onSendChat: (text: string, replyToId?: string) => Promise<boolean>
  setReaction: (data: ChatReactionRequest) => Promise<void>
  toggleRestriction: (enabled: boolean) => void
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

async function encryptChatMessage(key: CryptoKey, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encoded = new TextEncoder().encode(text)
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded)

  const combined = new Uint8Array(iv.length + encrypted.byteLength)
  combined.set(iv)
  combined.set(new Uint8Array(encrypted), iv.length)

  const binary = Array.from(combined)
    .map((b) => String.fromCharCode(b))
    .join('')
  return E2EE_CHAT_PREFIX + btoa(binary)
}

async function decryptChatMessage(key: CryptoKey, encryptedMessage: string): Promise<string> {
  const payload = encryptedMessage.slice(E2EE_CHAT_PREFIX.length)
  const binary = atob(payload)
  const combined = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    combined[i] = binary.charCodeAt(i)
  }

  const iv = combined.slice(0, 12)
  const ciphertext = combined.slice(12)

  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext)
  return new TextDecoder().decode(decrypted)
}

export type ChatTransport = Pick<
  SFUClient,
  | 'on'
  | 'off'
  | 'isConnected'
  | 'sendChatMessage'
  | 'editChatMessage'
  | 'setChatReaction'
  | 'sendChatPin'
>

export function useChat(
  deps: {
    chatStore: ChatStore
    currentUser: Pick<CurrentUser, 'currentUser'>
    canPin?: () => boolean
  } & (
    { sfuClient: SFUClient; transport?: never } | { transport: ChatTransport; sfuClient?: never }
  ),
): ChatAPI {
  const { chatStore, currentUser, sfuClient, canPin = () => false } = deps
  const transport: ChatTransport = deps.transport === undefined ? deps.sfuClient : deps.transport

  const shouldEncryptChat = () => Boolean(sfuClient && E2EEMeeting.instance.hasMeetingContext())
  const isE2EERequired = () => sfuClient?.isE2EERequired?.() ?? false
  const isEncryptedChatMessage = (message: string) =>
    Boolean(sfuClient && message.startsWith(E2EE_CHAT_PREFIX))

  async function getChatKey(): Promise<CryptoKey | null> {
    return E2EEMeeting.instance.getE2EEChatKey()
  }

  async function resolvePlaintext(raw: string): Promise<string> {
    if (isEncryptedChatMessage(raw)) {
      const key = await getChatKey()
      if (!key) {
        console.warn('E2EE chat: received encrypted message but no meeting context set')
        return '[Encrypted message]'
      }
      try {
        return await decryptChatMessage(key, raw)
      } catch (e) {
        console.error('E2EE chat: decryption failed', e)
        const errName = e instanceof Error ? e.name : 'Error'
        return `[Encrypted: ${errName}]`
      }
    }
    if (isE2EERequired()) {
      return '[Unencrypted message blocked]'
    }
    return raw
  }

  async function decryptIfAvailable(key: CryptoKey, raw: string): Promise<string | null> {
    try {
      return await decryptChatMessage(key, raw)
    } catch {
      return null
    }
  }

  async function resolveQuote(quote: ChatQuote): Promise<ChatQuote> {
    if (!isEncryptedChatMessage(quote.message)) {
      return { ...quote, message: await resolvePlaintext(quote.message) }
    }

    const original = chatStore.chatMessages.find((item) => item.messageId === quote.messageId)
    if (
      original &&
      !original.message.startsWith('[Encrypted') &&
      original.message !== '[Unencrypted message blocked]'
    ) {
      return { ...quote, message: original.message }
    }

    const key = await getChatKey()
    const plaintext = key && (await decryptIfAvailable(key, quote.message))
    return { ...quote, message: plaintext ?? __('Earlier encrypted message unavailable') }
  }

  function toChatMessage(
    data: IncomingChatMessage,
    message: string,
    replyTo?: ChatQuote,
  ): ChatMessage {
    return {
      id: Date.now() + Math.random(),
      edited: data.edited,
      messageId: data.messageId,
      user_id: data.fromUser,
      user_name: data.fromName,
      message,
      replyTo,
      timestamp: data.timestamp,
    }
  }

  const setupChatEvents = (notify?: (notification: ChatNotification) => void) => {
    let disposed = false
    const subscriptions = new Map<string, (value: unknown) => void>()
    function listen(event: string, handler: (value: unknown) => void) {
      subscriptions.set(event, handler)
      transport.on(event, handler)
    }

    let pendingPinnedMessage: IncomingChatMessage | null = null
    let pinnedMessageUpdate = 0

    let snapshot: Map<string, IncomingChatMessage> | null = null
    let hydratingSnapshot: Map<string, IncomingChatMessage> | null = null
    let retrySnapshot = false
    const unavailableSnapshotIds = new Set<string>()
    const pendingLiveMessages = new Map<string, IncomingChatMessage>()

    function updateUnavailableHistory() {
      chatStore.hasUnavailableEncryptedHistory = unavailableSnapshotIds.size > 0
    }

    async function hydrateSnapshot() {
      const messages = snapshot
      if (!messages?.size) return
      if (hydratingSnapshot === messages) {
        retrySnapshot = true
        return
      }
      hydratingSnapshot = messages
      retrySnapshot = false
      try {
        for (const [id, data] of messages) {
          if (snapshot !== messages) return
          if (!data.edited && chatStore.chatMessages.some((item) => item.messageId === id)) {
            messages.delete(id)
            unavailableSnapshotIds.delete(id)
            continue
          }

          let plaintext: string | null
          if (isEncryptedChatMessage(data.message)) {
            const key = await getChatKey()
            if (!key) continue
            plaintext = await decryptIfAvailable(key, data.message)
          } else {
            plaintext = isE2EERequired() ? null : data.message
          }
          if (snapshot !== messages) return
          if (!messages.has(id)) continue
          if (plaintext === null) {
            unavailableSnapshotIds.add(id)
            continue
          }

          const replyTo = data.replyTo && (await resolveQuote(data.replyTo))
          if (snapshot !== messages) return
          if (!messages.delete(id)) continue
          unavailableSnapshotIds.delete(id)
          chatStore.addMessage(toChatMessage(data, plaintext, replyTo))
        }
        updateUnavailableHistory()
      } finally {
        if (hydratingSnapshot === messages) {
          hydratingSnapshot = null
          if (retrySnapshot && snapshot === messages) void hydrateSnapshot()
        }
      }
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
      snapshot = messages
      unavailableSnapshotIds.clear()
      updateUnavailableHistory()
      pendingLiveMessages.clear()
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
      if (sfuClient) {
        void hydrateSnapshot()
      } else {
        chatStore.hasUnavailableEncryptedHistory = value.unavailable === true
        for (const data of messages.values()) {
          chatStore.addMessage(toChatMessage(data, data.message, data.replyTo))
        }
      }
    })

    listen('chat:message_evicted', (value: unknown) => {
      if (!isUnknownRecord(value) || typeof value.messageId !== 'string') return
      snapshot?.delete(value.messageId)
      if (unavailableSnapshotIds.delete(value.messageId)) updateUnavailableHistory()
      pendingLiveMessages.delete(value.messageId)
      chatStore.evictMessage(value.messageId)
    })

    function addLiveMessage(message: ChatMessage, own = false) {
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

    async function receiveLiveMessage(data: IncomingChatMessage) {
      let plaintext: string
      if (isEncryptedChatMessage(data.message) && data.messageId) {
        const key = await getChatKey()
        if (!key || disposed) return
        const decrypted = await decryptIfAvailable(key, data.message)
        if (decrypted === null) return
        plaintext = decrypted
      } else {
        plaintext = await resolvePlaintext(data.message)
      }
      if (disposed) return
      const replyTo = data.replyTo && (await resolveQuote(data.replyTo))
      if (disposed) return
      if (data.messageId) {
        if (pendingLiveMessages.get(data.messageId) !== data) return
        pendingLiveMessages.delete(data.messageId)
      }

      const message = toChatMessage(data, plaintext, replyTo)
      if (data.edited) chatStore.addMessage(message)
      else addLiveMessage(message)
    }

    listen('chat:edited', (value: unknown) => {
      const data = normalizeChatMessage(value)
      if (!data?.messageId || !data.edited) return
      snapshot?.delete(data.messageId)
      pendingLiveMessages.set(data.messageId, data)
      void receiveLiveMessage(data)
    })

    listen('chat:message', (value: unknown) => {
      const data = normalizeChatMessage(value)
      if (!data) return
      const own = data.fromUser === currentUser.currentUser.value?.user_id
      if (!sfuClient) {
        addLiveMessage(toChatMessage(data, data.message, data.replyTo), own)
        return
      }
      if (own) return
      if (data.messageId) pendingLiveMessages.set(data.messageId, data)
      void receiveLiveMessage(data)
    })

    const applyPinnedMessage = async (value: unknown) => {
      const update = ++pinnedMessageUpdate
      if (!isUnknownRecord(value) || value.pinned == null) {
        pendingPinnedMessage = null
        chatStore.setPinnedMessage(null)
        return
      }
      const data = normalizeChatMessage(value.pinned)
      if (!data) return
      pendingPinnedMessage = data
      if (isEncryptedChatMessage(data.message) && !(await getChatKey())) return
      const plaintext = await resolvePlaintext(data.message)
      if (isEncryptedChatMessage(data.message) && plaintext.startsWith('[Encrypted')) {
        return
      }
      const replyTo = data.replyTo && (await resolveQuote(data.replyTo))
      const message = toChatMessage(data, plaintext, replyTo)
      if (update !== pinnedMessageUpdate) return
      if (message.messageId) chatStore.addMessage(message)
      chatStore.setPinnedMessage(message)
      pendingPinnedMessage = null
    }

    listen('chat:pin_updated', applyPinnedMessage)
    listen('existing_pinned_message', applyPinnedMessage)
    function onContextReady() {
      void hydrateSnapshot()
      for (const message of pendingLiveMessages.values()) void receiveLiveMessage(message)
      if (pendingPinnedMessage) {
        void applyPinnedMessage({ pinned: pendingPinnedMessage })
      }
      if (canPin() && chatStore.pinnedMessage?.messageId) {
        void pinMessage(chatStore.pinnedMessage.messageId)
      }
    }
    if (sfuClient) document.addEventListener('meet:e2ee-context-ready', onContextReady)
    listen('chat:reactions_updated', (value: unknown) => {
      const update = normalizeReactionUpdate(value)
      if (update) chatStore.setReactions(update)
    })

    listen('chat:restriction_updated', (value: unknown) => {
      if (isUnknownRecord(value) && typeof value.enabled === 'boolean') {
        chatStore.hostOnlyChat = value.enabled
      }
    })

    listen('sfu_error', (value: unknown) => {
      if (isUnknownRecord(value) && value.code === 'HOST_ONLY_CHAT') {
        toast.error(
          __('Could not send the message. The host restricted chat to hosts and co-hosts.'),
        )
        chatStore.hostOnlyChat = true
      }
    })
    return () => {
      disposed = true
      snapshot = null
      hydratingSnapshot = null
      pinnedMessageUpdate++
      pendingPinnedMessage = null
      pendingLiveMessages.clear()
      unavailableSnapshotIds.clear()
      if (sfuClient) document.removeEventListener('meet:e2ee-context-ready', onContextReady)
      for (const [event, handler] of subscriptions) transport.off(event, handler)
      subscriptions.clear()
    }
  }

  const toggleRestriction = (enabled: boolean) => {
    if (sfuClient?.isConnected()) {
      sfuClient.sendEvent('chat:toggle_restriction', { enabled })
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
        (!sfuClient && chatStore.pinnedMessage?.messageId === replyToId
          ? chatStore.pinnedMessage
          : undefined))
    const replyTo =
      original && original.messageId
        ? { messageId: original.messageId, fromName: original.user_name, message: original.message }
        : undefined

    try {
      let messageToSend = text
      if (isE2EERequired() || shouldEncryptChat()) {
        const key = await getChatKey()
        if (!key) {
          toast.error(
            __('Could not send the message. Wait for encryption to finish, then try again.'),
          )
          return false
        }
        messageToSend = await encryptChatMessage(key, text)
      }

      if (editId) {
        await transport.editChatMessage(editId, messageToSend)
        return true
      }

      const { timestamp, messageId } = await transport.sendChatMessage(messageToSend, {
        clientId: currentUser.currentUser.value?.user_id,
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
          : replyToId && error instanceof SFUResponseError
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
        error instanceof SFUResponseError
          ? error.message
          : __('Failed to update reaction. Try again.'),
      )
    } finally {
      pendingReactions.delete(key)
    }
  }

  const pinMessage = async (messageId: string, action: 'pin' | 'unpin' = 'pin') => {
    try {
      if (transport.isConnected()) {
        let encryptedMessage: string | undefined
        if (action === 'pin' && shouldEncryptChat()) {
          const message = chatStore.chatMessages.find((item) => item.messageId === messageId)
          const key = await getChatKey()
          if (message && key && !isEncryptedChatMessage(message.message)) {
            encryptedMessage = await encryptChatMessage(key, message.message)
          }
        }
        await transport.sendChatPin(messageId, action, encryptedMessage)
      }
    } catch (error) {
      console.error('Failed to pin chat message:', error)
      toast.error(__('Could not pin the message'))
    }
  }

  return {
    setupChatEvents,
    toggleRestriction,
    onSendChat,
    editMessage: (id, text) => onSendChat(text, undefined, id),
    setReaction,
    pinMessage,
  }
}
