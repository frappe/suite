import type { Router } from 'vue-router'

import type { ComposeMailData } from '@/apps/mail/types'

let pending: PendingCompose = {}

export type PendingCompose = { draft?: ComposeMailData; startAt?: 'to' }

export const takePendingCompose = () => {
  const taken = pending
  pending = {}
  return taken
}

export const openComposePage = (
  router: Router,
  accountId: string,
  draft?: ComposeMailData,
  startAt?: PendingCompose['startAt'],
) => {
  pending = { draft, startAt }
  return router.push({ name: 'mail-compose', params: { accountId } })
}
