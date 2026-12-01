import { toast } from 'frappe-ui'
import { provide } from 'vue'

import { translate as __ } from '@/platform/translation'

import { useChatStore } from '../composables/useChatStore'
import { isPollPayload, pollKey } from '../composables/usePoll'
import { usePollStore } from '../composables/usePollStore'
import { useRaiseHandStore } from '../composables/useRaiseHandStore'
import { useReactionStore } from '../composables/useReactionStore'
import { isUnknownRecord } from '../types'
import audioNotifications from '../utils/audioNotifications'
import type { createPlatformChat } from './platformChat'

export function usePlatformActivity(
  transport: ReturnType<typeof createPlatformChat>['activity'],
  participantId: () => string | undefined,
) {
  const hands = useRaiseHandStore()
  const reactions = useReactionStore()
  const polls = usePollStore()
  const chat = useChatStore()
  let generation = 0

  function setup() {
    transport.on('activity:snapshot', (value) => {
      if (!isUnknownRecord(value)) return
      if (isUnknownRecord(value.hands)) {
        hands.setHands(
          Object.fromEntries(
            Object.entries(value.hands).filter(
              (entry): entry is [string, string] => typeof entry[1] === 'string',
            ),
          ),
        )
      }
      if (Array.isArray(value.polls) && value.polls.every(isPollPayload)) {
        polls.polls = Object.fromEntries(
          value.polls.map((poll) => [
            poll.pollId,
            polls.polls[poll.pollId]?.hasVoted ? { ...poll, hasVoted: true } : poll,
          ]),
        )
      }
    })
    transport.on('reaction:message', (value) => {
      if (
        isUnknownRecord(value) &&
        typeof value.fromUser === 'string' &&
        typeof value.reaction === 'string'
      ) {
        reactions.showReactionForUser(value.fromUser, value.reaction)
      }
    })
    transport.on('hand_raised', (value) => {
      if (
        !isUnknownRecord(value) ||
        typeof value.participantId !== 'string' ||
        typeof value.raised !== 'boolean' ||
        typeof value.timestamp !== 'string'
      )
        return
      if (value.raised) {
        hands.raiseHand(value.participantId, value.timestamp)
        audioNotifications.playRaiseHandNotification()
      } else {
        hands.lowerHand(value.participantId)
      }
    })
    transport.on('poll:new', (value) => {
      if (!isPollPayload(value)) return
      polls.updatePoll(value)
      if (value.createdBy !== participantId() && !chat.isChatOpen) {
        chat.hasUnreadMessages = true
        audioNotifications.playChatNotification()
      }
    })
    transport.on('poll:update', (value) => {
      if (isPollPayload(value)) polls.updatePoll(value)
    })

    return () => {
      generation += 1
      transport.off('activity:snapshot')
      transport.off('reaction:message')
      transport.off('hand_raised')
      transport.off('poll:new')
      transport.off('poll:update')
      hands.$reset()
      reactions.$reset()
      polls.$reset()
    }
  }

  provide(pollKey, {
    async createPoll(question, options) {
      const started = generation
      try {
        const poll = await transport.createPoll(question, options)
        if (started !== generation) return
        // A realtime update can arrive before the creation response.
        if (!polls.polls[poll.pollId]) polls.addPoll(poll)
        toast.success(__('Poll created'))
      } catch {
        toast.error(__('Could not create the poll'))
      }
    },
    async submitVote(pollId, optionId) {
      const started = generation
      try {
        await transport.vote(pollId, optionId)
        if (started === generation) polls.markPollAsVoted(pollId)
      } catch (error) {
        toast.error(__('Could not submit the vote'))
        throw error
      }
    },
    async closePoll(pollId) {
      try {
        await transport.closePoll(pollId)
      } catch {
        toast.error(__('Could not close the poll'))
      }
    },
  })

  async function sendReaction(emoji: string) {
    try {
      await transport.react(emoji)
    } catch {
      toast.error(__('Could not send the reaction'))
    }
  }

  async function setHand(raised: boolean, target?: string) {
    try {
      await transport.hand(raised, target)
    } catch {
      toast.error(__('Could not update the raised hand'))
    }
  }

  return { hands, reactions, setup, sendReaction, setHand }
}
