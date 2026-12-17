import { userStore } from '@/apps/calendar/stores/user'
import { organisedElsewhere } from '@/apps/calendar/utils/guestCopy'

/**
 * Whether someone else organises an event, judged as the server judges it: by the reader's
 * participant identities, not every address their account may send mail as.
 *
 * @returns A check to call with the event, inside a computed where it should follow loading.
 */
export function useGuestCopy() {
  const store = userStore()
  return (event: { organizer?: string | null; account?: string }) =>
    organisedElsewhere(event, {
      account: store.accountId,
      emails: (store.participantIdentities.data ?? []).map((identity) => identity.email),
    })
}
