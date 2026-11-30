import { useRouter } from 'vue-router'

import { composeLink, useMailCompose, type MailRecipient } from '@/apps/mail'

export function useEmailParticipants({
  closeCard,
  isPhone,
}: {
  closeCard: () => Promise<unknown>
  isPhone: () => boolean
}): (people: MailRecipient[]) => Promise<void> {
  const router = useRouter()
  const mail = useMailCompose()
  return async (people) => {
    if (isPhone()) {
      await router.push(composeLink(people))
      return
    }
    await closeCard()
    await mail.compose(people)
  }
}
