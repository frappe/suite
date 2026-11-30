import type { Router } from 'vue-router'

import { closeNotifications } from '@/platform/pwa'

export function closeThreadNotifications(
  router: Router,
  account: string | undefined,
  threadIds: readonly string[],
): void {
  if (!account || !threadIds.length) return
  void closeNotifications((path) => {
    const { name, params } = router.resolve(path)
    return (
      name === MAIL_THREAD_ROUTE &&
      params.accountId === account &&
      typeof params.threadID === 'string' &&
      threadIds.includes(params.threadID)
    )
  })
}

const MAIL_THREAD_ROUTE = 'mail-mail'
