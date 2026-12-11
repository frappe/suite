import { fromPartial } from '@total-typescript/shoehorn'
import { toast } from 'frappe-ui'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { computed, createApp, h, inject } from 'vue'

import { api, client, type OutputOf } from '@/api'
import type { SocketLike } from '@/platform/realtime'

import { useChatStore } from '../composables/useChatStore'
import { pollKey, usePoll } from '../composables/usePoll'
import { usePollStore } from '../composables/usePollStore'
import { useRaiseHand } from '../composables/useRaiseHand'
import { useRaiseHandStore } from '../composables/useRaiseHandStore'
import { useReactions } from '../composables/useReactions'
import { useReactionStore } from '../composables/useReactionStore'
import audioNotifications from '../utils/audioNotifications'
import { E2EEMeeting } from '../utils/media/E2EEMeeting'
import type { SignalChannel } from '../utils/media/SignalChannel'
import { SFUClient } from '../utils/SFUClient'
import { createPlatformChat } from './platformChat'
import { usePlatformActivity } from './usePlatformActivity'

vi.mock('frappe-ui', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('../utils/audioNotifications', () => ({
  default: { playChatNotification: vi.fn(), playRaiseHandNotification: vi.fn() },
}))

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

describe.each(['stock', 'Jetbridge'] as const)('call activity over %s', (backend) => {
  function setup() {
    vi.clearAllMocks()
    E2EEMeeting.instance = new E2EEMeeting()
    const pinia = createPinia()
    setActivePinia(pinia)
    const hands = useRaiseHandStore()
    const reactions = useReactionStore()
    const polls = usePollStore()
    const chat = useChatStore()
    const notify = vi.fn()
    const currentUser = { currentUser: computed(() => ({ user_id: 'me', full_name: 'Me' })) }
    const inbound = new Map<string, (...args: unknown[]) => void>()
    let revision = 0

    const signal: SignalChannel = {
      connect: vi.fn(),
      disconnect: vi.fn(),
      emit: vi.fn((_event, _payload, ack) => ack?.({ success: true })),
      on: (event, handler) => inbound.set(event, handler),
      off: (event) => inbound.delete(event),
      isConnected: () => true,
      id: () => 'sfu-socket',
      updateAuth: vi.fn(),
    }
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
    const stock = new SFUClient(signal)
    const platform = createPlatformChat(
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
        if (backend === 'stock') {
          stock.connected = true
          const deps = { sfuClient: stock, currentUser }
          const reaction = useReactions({ ...deps, reactionStore: reactions })
          const hand = useRaiseHand({ ...deps, raiseHandStore: hands })
          const poll = usePoll({
            ...deps,
            currentUser: fromPartial(currentUser),
            pollStore: polls,
          })
          reaction.setupReactionEvents()
          hand.setupRaiseHandEvents()
          poll.setupPollEvents(notify)
          stock.registerEventHandlers()
          sendReaction = reaction.onSendReaction
          toggleHand = hand.toggleRaiseHand
          vote = poll.submitVote
          return () => null
        }
        const activity = usePlatformActivity(platform.activity, currentUser)
        dispose = activity.setup(notify)
        platform.setAccess(access())
        sendReaction = activity.sendReaction
        toggleHand = activity.toggleHand
        return () => h(PollControls)
      },
    })
    app.use(pinia).mount(root)
    onTestFinished(() => {
      dispose()
      reactions.$reset()
      platform.setAccess(undefined)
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
      signal,
      mutation,
      sendReaction: (emoji: string) => sendReaction(emoji),
      toggleHand: () => toggleHand(),
      submitVote: (pollId: string, optionId: string) => vote(pollId, optionId),
      live(event: string, value: unknown) {
        if (backend === 'stock') return inbound.get(event)?.(value)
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
        if (backend === 'stock') {
          inbound.get('existing_raised_hands')?.({ hands: value.hands })
          inbound.get('existing_polls')?.({ polls: value.polls })
        } else {
          snapshot = value
          revision++
          platform.setAccess(access())
        }
      },
    }
  }

  it('shows the sender immediately, receives a remote reaction, and expires both at five seconds', async () => {
    vi.useFakeTimers()
    const call = setup()
    await Promise.resolve()
    call.sendReaction('🎉')
    expect(call.reactions.reactions.me?.emoji).toBe('🎉')
    const [send, args] =
      backend === 'stock'
        ? [call.signal.emit, ['reaction:send', { reaction: '🎉' }]]
        : [
            call.mutation,
            [api.meet.activity.react, { ...connection, emoji: '🎉' }, { silent: true }],
          ]
    expect(send).toHaveBeenCalledWith(...args)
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
    expect(audioNotifications.playRaiseHandNotification).toHaveBeenCalledTimes(1)
    await call.toggleHand()
    expect(call.hands.raisedHands).toEqual({})
    call.restore({ hands: { guest: time }, polls: [] })
    await Promise.resolve()
    expect(call.hands.raisedHands).toEqual({ guest: time })
    call.live('hand_raised', { participantId: 'guest', raised: false, timestamp: time })
    expect(call.hands.raisedHands).toEqual({})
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
