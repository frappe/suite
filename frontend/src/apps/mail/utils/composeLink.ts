import type { RouteLocationRaw } from 'vue-router'

import type { MailRecipient } from '@/apps/mail/types'

export const composeLink = (to: readonly MailRecipient[]): RouteLocationRaw => ({
  path: '/mail',
  query: { compose: '1', to: to.map(({ email }) => email).join(',') },
})
