import type { Router } from 'vue-router'

import type { ComposeMailData } from '@/apps/mail/types'
import { slideChange } from '@/platform/page-slide'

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
  let failure: Awaited<ReturnType<Router['push']>>
  return slideChange('up', async () => {
    failure = await router.push({ name: 'mail-compose', params: { accountId } })
  }).then(() => failure)
}
