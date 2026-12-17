import type { OwnerRegistration } from '@/platform/server-state'

export const registration: OwnerRegistration = {
  policy(reference) {
    if (reference.kind === 'query') return {}
    throw new TypeError(`Missing Draw effects: ${reference.id}`)
  },
}
