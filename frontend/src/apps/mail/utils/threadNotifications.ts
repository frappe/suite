import type { Router } from 'vue-router'

import { api, client } from '@/api'
import { closeNotifications, shownNotificationPaths } from '@/platform/pwa'

export function closeThreadNotifications(
  router: Router,
  account: string | undefined,
  threadIds: readonly string[],
): void {
  if (!account || !threadIds.length) return
  void closeNotifications((path) => {
    const thread = threadAt(router, path)
    return thread?.account === account && threadIds.includes(thread.thread_id)
  })
}

export async function closeReadElsewhere(router: Router): Promise<void> {
  const threads = (await shownNotificationPaths()).flatMap((path) => threadAt(router, path) ?? [])
  if (!threads.length) return
  let read: Thread[]
  try {
    read = await client.query(api.mail.threads.read, { threads })
  } catch {
    return
  }
  const closed = new Set(read.map(threadKey))
  await closeNotifications((path) => {
    const thread = threadAt(router, path)
    return thread !== null && closed.has(threadKey(thread))
  })
}

interface Thread {
  account: string
  thread_id: string
}

const threadKey = (thread: Thread) => JSON.stringify([thread.account, thread.thread_id])

function threadAt(router: Router, path: string): Thread | null {
  const { name, params } = router.resolve(path)
  if (name !== MAIL_THREAD_ROUTE) return null
  const { accountId, threadID } = params
  if (typeof accountId !== 'string' || typeof threadID !== 'string') return null
  return { account: accountId, thread_id: threadID }
}

const MAIL_THREAD_ROUTE = 'mail-mail'
