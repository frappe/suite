import type { Router } from 'vue-router'

import type { ComposeMailData } from '@/apps/mail/types'
import { pageHandoff } from '@/platform/page-slide'

export type PendingCompose = { draft?: ComposeMailData; startAt?: 'to'; isPageLoad?: true }

const handoff = pageHandoff<PendingCompose>()

export const takePendingCompose = (): PendingCompose => handoff.take() ?? { isPageLoad: true }

export const openComposePage = (
  router: Router,
  accountId: string,
  draft?: ComposeMailData,
  startAt?: PendingCompose['startAt'],
) => handoff.open(router, { name: 'mail-compose', params: { accountId } }, { draft, startAt })
