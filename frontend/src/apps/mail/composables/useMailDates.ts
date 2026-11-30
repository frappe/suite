import { shallowRef } from 'vue'

import type { MailReader } from '@/apps/mail/utils/mailDates'
import { userTimeZone } from '@/platform/time-zone'

type MailDates = typeof import('@/apps/mail/utils/mailDates')

const loaded = shallowRef<MailDates | null | undefined>()
let loading: Promise<unknown> | undefined

const load = () =>
  (loading ??= import('@/apps/mail/utils/mailDates').then(
    (module) => (loaded.value = module),
    () => (loaded.value = null),
  ))

export function useMailDates() {
  void load()
  return loaded
}

export async function mailDatesLoaded(): Promise<void> {
  await load()
}

export const mailReader = (): MailReader => ({
  timeZone: userTimeZone(),
  locale: navigator.languages?.[0] ?? navigator.language,
})
