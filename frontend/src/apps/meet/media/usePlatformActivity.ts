import { toast } from 'frappe-ui'
import { provide } from 'vue'

import { translate as __ } from '@/platform/translation'

import { useChatStore } from '../composables/useChatStore'
import type { CurrentUser } from '../composables/useCurrentUser'
import { isPollPayload, pollKey, type PollNotification } from '../composables/usePoll'
import { usePollStore } from '../composables/usePollStore'
import { useRaiseHand } from '../composables/useRaiseHand'
import { useRaiseHandStore } from '../composables/useRaiseHandStore'
import { useReactions } from '../composables/useReactions'
import { useReactionStore } from '../composables/useReactionStore'
import { isUnknownRecord } from '../types'
import audioNotifications from '../utils/audioNotifications'
import type { createPlatformChat } from './platformChat'

export function usePlatformActivity(
  transport: ReturnType<typeof createPlatformChat>['activity'],
  currentUser: Pick<CurrentUser, 'currentUser'>,
) {
  const hands = useRaiseHandStore()
  const reactions = useReactionStore()
  const polls = usePollStore()
  const chat = useChatStore()
  let generation = 0
  const reaction = useReactions({ reactionStore: reactions, currentUser, sfuClient: transport })
  const hand = useRaiseHand({ raiseHandStore: hands, currentUser, sfuClient: transport })

  function setup(notify: (notification: PollNotification) => void) {
    reaction.setupReactionEvents()
    hand.setupRaiseHandEvents()
    transport.on('existing_polls', (value) => {
      if (
        isUnknownRecord(value) &&
        Array.isArray(value.polls) &&
        value.polls.every(isPollPayload)
      ) {
        polls.polls = Object.fromEntries(
          value.polls.map((poll) => [
            poll.pollId,
            polls.polls[poll.pollId]?.hasVoted ? { ...poll, hasVoted: true } : poll,
          ]),
        )
      }
    })
    transport.on('poll:new', (value) => {
      if (!isPollPayload(value)) return
      polls.updatePoll(value)
      if (value.createdBy !== currentUser.currentUser.value.user_id && !chat.isChatOpen) {
        chat.hasUnreadMessages = true
        notify({
          message: value.question,
          fromUser: value.createdBy,
          fromName: value.createdByName || value.createdBy,
          type: 'poll',
        })
        void audioNotifications.playChatNotification()
      }
    })
    transport.on('poll:update', (value) => {
      if (isPollPayload(value)) polls.updatePoll(value)
    })

    return () => {
      generation += 1
      transport.off('existing_raised_hands')
      transport.off('existing_polls')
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
      if (!transport.isConnected()) {
        toast.error(__('Could not connect to the meeting server'))
        return
      }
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
      if (!transport.isConnected()) {
        toast.error(__('Could not connect to the meeting server'))
        return
      }
      const started = generation
      try {
        await transport.vote(pollId, optionId)
        if (started === generation) polls.markPollAsVoted(pollId)
      } catch (error) {
        toast.error(__('Could not submit the vote'))
        throw error
      }
    },
  })

  return {
    hands,
    reactions,
    setup,
    sendReaction: reaction.onSendReaction,
    toggleHand: hand.toggleRaiseHand,
    async lowerHand(target: string) {
      try {
        await transport.sendRaiseHand(false, target)
      } catch (error) {
        console.error('Failed to lower hand:', error)
      }
    },
  }
}
