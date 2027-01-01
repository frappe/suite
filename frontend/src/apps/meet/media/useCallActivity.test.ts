import { toast } from 'frappe-ui'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { computed, createApp, h, inject } from 'vue'

import { api, client, type OutputOf } from '@/api'
import type { SocketLike } from '@/platform/realtime'

import { useChatStore } from '../composables/useChatStore'
import { pollKey } from '../composables/usePoll'
import { usePollStore } from '../composables/usePollStore'
import { useRaiseHandStore } from '../composables/useRaiseHandStore'
import { useReactionStore } from '../composables/useReactionStore'
import { createChat } from './chat'
import { useCallActivity } from './useCallActivity'

vi.mock('frappe-ui', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
type ActivitySnapshot = Pick<OutputOf<typeof api.meet.chat.history>, 'hands' | 'polls'>

const time = '2026-12-01T12:00:00.000Z'
const remotePoll = {
  pollId: 'poll-1',
  createdBy: 'host',
  createdByName: 'Host',
  question: 'Which session?',
  options: [
    { id: 'opt-a', text: 'Morning', votes: 0 },
    { id: 'opt-b', text: 'Afternoon', votes: 0 },
  ],
  isActive: true,
  createdAt: time,
}
const connection = { meeting_id: 'meeting', call_id: 'call', connection_id: 'connection' }

describe('call activity', () => {
  function setup() {
    vi.clearAllMocks()
    const pinia = createPinia()
    setActivePinia(pinia)
    const hands = useRaiseHandStore()
    const reactions = useReactionStore()
    const polls = usePollStore()
    const chat = useChatStore()
    const notify = vi.fn()
    const onOthersHandRaised = vi.fn()
    const currentUser = { currentUser: computed(() => ({ user_id: 'me', full_name: 'Me' })) }
    const inbound = new Map<string, (...args: unknown[]) => void>()
    let revision = 0

    const socket: SocketLike = {
      connected: true,
      on(event, handler) {
        inbound.set(event, handler)
        return this
      },
      off(event) {
        inbound.delete(event)
        return this
      },
      emit() {
        return this
      },
    }
    let snapshot: ActivitySnapshot = {
      hands: {},
      polls: [],
    }
    const access = () => ({
      channel: 'channel',
      revision,
      participantId: 'me',
      hostOnlyChat: false,
    })
    const mutation = vi
      .spyOn(client, 'mutation')
      .mockImplementation(async (operation) =>
        operation === api.meet.chat.history
          ? { ...access(), ...snapshot, messages: [] }
          : { ok: true },
      )
    const callChat = createChat(
      () => connection,
      () => socket,
    )
    let vote: (pollId: string, optionId: string) => Promise<void>
    const PollControls = {
      setup() {
        const service = inject(pollKey)
        if (!service) throw new Error('Missing poll controls')
        vote = service.submitVote
        return () => null
      },
    }

    let sendReaction: (emoji: string) => void
    let toggleHand: () => Promise<void>
    let dispose = () => {}
    const root = document.createElement('div')
    const app = createApp({
      setup() {
        const activity = useCallActivity(callChat.activity, currentUser)
        dispose = activity.setup(notify, onOthersHandRaised)
        callChat.setAccess(access())
        sendReaction = activity.sendReaction
        toggleHand = activity.toggleHand
        return () => h(PollControls)
      },
    })
    app.use(pinia).mount(root)
    onTestFinished(() => {
      dispose()
      reactions.$reset()
      callChat.setAccess(undefined)
      app.unmount()
      mutation.mockRestore()
      vi.useRealTimers()
    })
    return {
      hands,
      reactions,
      polls,
      chat,
      notify,
      onOthersHandRaised,
      mutation,
      sendReaction: (emoji: string) => sendReaction(emoji),
      toggleHand: () => toggleHand(),
      submitVote: (pollId: string, optionId: string) => vote(pollId, optionId),
      live(event: string, value: unknown) {
        const eventRevision = event === 'reaction:message' ? null : ++revision
        inbound.get('meet_chat')?.({
          channel: 'channel',
          revision: eventRevision,
          events: [[event, value]],
        })
      },
      restore(value: {
        hands: Record<string, string>
        polls: Array<typeof remotePoll & { hasVoted: boolean }>
      }) {
        snapshot = value
        revision++
        callChat.setAccess(access())
      },
    }
  }

  it('shows the sender immediately, receives a remote reaction, and expires both at five seconds', async () => {
    vi.useFakeTimers()
    const call = setup()
    await Promise.resolve()
    call.sendReaction('🎉')
    expect(call.reactions.reactions.me?.emoji).toBe('🎉')
    expect(call.mutation).toHaveBeenCalledWith(
      api.meet.activity.react,
      { ...connection, emoji: '🎉' },
      { silent: true },
    )
    call.live('reaction:message', { fromUser: 'guest', reaction: '👍' })
    expect(call.reactions.reactions.guest?.emoji).toBe('👍')
    vi.advanceTimersByTime(4999)
    expect(Object.keys(call.reactions.reactions)).toEqual(['me', 'guest'])
    vi.advanceTimersByTime(1)
    expect(call.reactions.reactions).toEqual({})
  })

  it('optimistically raises and lowers the local hand, then reconciles live and recovered hands', async () => {
    const call = setup()
    await Promise.resolve()
    const raising = call.toggleHand()
    expect(call.hands.isHandRaised('me')).toBe(true)
    await raising
    call.live('hand_raised', { participantId: 'me', raised: true, timestamp: time })
    expect(call.hands.raisedHands).toEqual({ me: time })
    expect(call.onOthersHandRaised).not.toHaveBeenCalled()
    await call.toggleHand()
    expect(call.hands.raisedHands).toEqual({})
    call.restore({ hands: { guest: time }, polls: [] })
    await Promise.resolve()
    expect(call.hands.raisedHands).toEqual({ guest: time })
    call.live('hand_raised', { participantId: 'guest', raised: false, timestamp: time })
    expect(call.hands.raisedHands).toEqual({})
    call.live('hand_raised', { participantId: 'guest', raised: true, timestamp: time })
    expect(call.onOthersHandRaised).toHaveBeenCalledOnce()
  })

  it('reports a new poll without marking chat unread while it is open', async () => {
    const call = setup()
    call.chat.isChatOpen = true
    await Promise.resolve()
    call.live('poll:new', remotePoll)
    await vi.waitFor(() => expect(call.notify).toHaveBeenCalledOnce())
    expect(call.chat.hasUnreadMessages).toBe(false)
  })

  it('notifies on a new remote poll and silently restores a prior vote', async () => {
    const call = setup()
    await Promise.resolve()
    call.live('poll:new', remotePoll)
    await vi.waitFor(() =>
      expect(call.polls.polls[remotePoll.pollId]?.question).toBe('Which session?'),
    )
    expect(call.chat.hasUnreadMessages).toBe(true)
    expect(call.notify).toHaveBeenCalledExactlyOnceWith({
      message: 'Which session?',
      fromUser: 'host',
      fromName: 'Host',
      type: 'poll',
    })
    await call.submitVote(remotePoll.pollId, 'opt-a')
    expect(call.polls.polls[remotePoll.pollId]?.hasVoted).toBe(true)
    call.restore({
      hands: {},
      polls: [
        {
          ...remotePoll,
          hasVoted: true,
          options: [
            { id: 'opt-a', text: 'Morning', votes: 1 },
            { id: 'opt-b', text: 'Afternoon', votes: 0 },
          ],
        },
      ],
    })
    await vi.waitFor(() => expect(call.polls.polls[remotePoll.pollId]?.options[0]?.votes).toBe(1))
    expect(call.polls.polls[remotePoll.pollId]?.hasVoted).toBe(true)
    expect(call.notify).toHaveBeenCalledTimes(1)
    expect(toast.error).not.toHaveBeenCalled()
  })
})
