import { computed, ref, type ComputedRef, type Ref } from 'vue'

import type { Session } from '@/platform/session'

import type { LinkStore } from './links'

export const GUEST_NAME_LIMIT = 140

export interface GuestCommentName {
  readonly shown: ComputedRef<boolean>
  readonly text: Ref<string>
  readonly atLimit: ComputedRef<boolean>
  readonly maxLength: ComputedRef<number>
  take(): string | undefined
}

export function createGuestCommentName(
  store: Pick<LinkStore, 'guestName' | 'setGuestName'>,
  session: Pick<Session, 'status'>,
): GuestCommentName {
  const shown = computed(() => session.status.value === 'guest')
  const text = ref(store.guestName() ?? '')
  const codePoints = computed(() => [...text.value].length)
  return {
    shown,
    text,
    atLimit: computed(() => codePoints.value >= GUEST_NAME_LIMIT),
    maxLength: computed(() => text.value.length + Math.max(0, GUEST_NAME_LIMIT - codePoints.value)),
    take() {
      if (!shown.value) return undefined
      const name = text.value.trim()
      text.value = name
      store.setGuestName(name)
      return name || undefined
    },
  }
}
