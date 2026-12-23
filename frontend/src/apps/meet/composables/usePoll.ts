import type { InjectionKey } from 'vue'

import { PollPayloadFE } from '../types'

interface PollAPI {
  createPoll: (question: string, options: { text: string }[]) => Promise<void>
  submitVote: (pollId: string, optionId: string) => Promise<void>
}

export const pollKey: InjectionKey<PollAPI> = Symbol('poll')

export interface PollNotification {
  message: string
  fromUser: string
  fromName: string
  type: 'poll'
}

function isPollOption(value: unknown): value is PollPayloadFE['options'][number] {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'text' in value &&
    typeof value.text === 'string' &&
    'votes' in value &&
    typeof value.votes === 'number'
  )
}

export function isPollPayload(value: unknown): value is PollPayloadFE {
  return (
    typeof value === 'object' &&
    value !== null &&
    'pollId' in value &&
    typeof value.pollId === 'string' &&
    'createdBy' in value &&
    typeof value.createdBy === 'string' &&
    (!('createdByName' in value) ||
      value.createdByName === undefined ||
      typeof value.createdByName === 'string') &&
    'question' in value &&
    typeof value.question === 'string' &&
    'options' in value &&
    Array.isArray(value.options) &&
    value.options.every(isPollOption) &&
    'isActive' in value &&
    typeof value.isActive === 'boolean' &&
    (!('hasVoted' in value) ||
      value.hasVoted === undefined ||
      typeof value.hasVoted === 'boolean') &&
    'createdAt' in value &&
    typeof value.createdAt === 'string'
  )
}
