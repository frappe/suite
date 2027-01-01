import { isUnknownRecord } from '../types'
import type { ChatTransport } from './useChat'
import type { CurrentUser } from './useCurrentUser'
import type { RaiseHandStore } from './useRaiseHandStore'

interface RaiseHandAPI {
  setupRaiseHandEvents: (onOthersHandRaised: () => void) => void
  toggleRaiseHand: () => Promise<void>
}

export function useRaiseHand(deps: {
  raiseHandStore: RaiseHandStore
  currentUser: Pick<CurrentUser, 'currentUser'>
  transport: Pick<ChatTransport, 'on' | 'isConnected'> & {
    sendRaiseHand(raised: boolean): Promise<unknown>
  }
}): RaiseHandAPI {
  const { raiseHandStore, currentUser, transport } = deps

  const setupRaiseHandEvents = (onOthersHandRaised: () => void) => {
    transport.on('hand_raised', (value: unknown) => {
      if (
        !isUnknownRecord(value) ||
        typeof value.participantId !== 'string' ||
        typeof value.raised !== 'boolean'
      )
        return
      const participantId = value.participantId
      const raised = value.raised

      if (raised) {
        raiseHandStore.raiseHand(
          participantId,
          typeof value.timestamp === 'string' ? value.timestamp : new Date().toISOString(),
        )
        if (participantId !== currentUser.currentUser.value?.user_id) onOthersHandRaised()
      } else {
        raiseHandStore.lowerHand(participantId)
      }
    })

    transport.on('existing_raised_hands', (value: unknown) => {
      if (!isUnknownRecord(value) || !isUnknownRecord(value.hands)) return
      const hands: Record<string, string> = {}
      for (const [participantId, timestamp] of Object.entries(value.hands)) {
        if (typeof timestamp === 'string') hands[participantId] = timestamp
      }
      raiseHandStore.setHands(hands)
    })
  }

  const toggleRaiseHand = async () => {
    try {
      const currentUserId = currentUser.currentUser.value?.user_id
      if (!currentUserId) return

      const isCurrentlyRaised = !!raiseHandStore.raisedHands?.[currentUserId]
      const newRaisedState = !isCurrentlyRaised

      if (newRaisedState) {
        raiseHandStore.raiseHand(currentUserId, new Date().toISOString())
      } else {
        raiseHandStore.lowerHand(currentUserId)
      }

      if (transport.isConnected()) {
        try {
          await transport.sendRaiseHand(newRaisedState)
        } catch (serverError) {
          if (isCurrentlyRaised) {
            raiseHandStore.raiseHand(currentUserId, new Date().toISOString())
          } else {
            raiseHandStore.lowerHand(currentUserId)
          }
          console.error('Failed to toggle raise hand on server:', serverError)
        }
      } else {
        if (isCurrentlyRaised) {
          raiseHandStore.raiseHand(currentUserId, new Date().toISOString())
        } else {
          raiseHandStore.lowerHand(currentUserId)
        }
        console.error('Cannot toggle raise hand: not connected')
      }
    } catch (error) {
      console.error('Failed to toggle raise hand:', error)
    }
  }

  return {
    setupRaiseHandEvents,
    toggleRaiseHand,
  }
}
