import type { RouteLocationNormalized } from 'vue-router'

import { userStore } from '@/apps/mail/stores/user'
import {
  INBOX_FOLDER,
  isUnifiedRoute,
  mailboxForUnifiedFolder,
  mailboxIdForParam,
  mailboxParam,
  prefersUnified,
  setInAllAccounts,
  UNIFIED_THREAD_ROUTE,
  unifiedFolderRoute,
} from '@/apps/mail/utils/unifiedFolders'
import { useSessionStore } from '@/boot/session'
import suiteRouter from '@/router'

type Params = Record<string, string | string[]>

const handleSetupWizardEscape = () => {
  if (document.referrer.includes('/desk/setup-wizard')) window.location.replace('/desk')
}

const NOT_READY_ROUTE = 'mail-not-ready'

const VISITING_ROUTES = ['mail-compose', 'mail-print']

interface DefaultMailRoute {
  name: string
  params: Record<string, string>
}

const buildDefaultRoute = (
  accountId: string,
  mailboxes: { data?: { id: string }[] },
): DefaultMailRoute => {
  const firstMailbox = mailboxes.data?.[0]?.id
  if (firstMailbox) return { name: 'mail-mailbox', params: { accountId, mailbox: firstMailbox } }

  return { name: NOT_READY_ROUTE, params: {} }
}

const resolveShortcut = (
  name: string | symbol | null | undefined,
  params: Params,
  accountId: string,
  defaultRoute: { name: string; params: Record<string, string> },
) => {
  switch (name) {
    case 'mail-mailbox-shortcut':
      if (params.threadID) return { name: 'mail-mail', params: { accountId, ...params } }
      if (params.mailbox) return { name: 'mail-mailbox', params: { accountId, ...params } }
      return defaultRoute
    default:
      return defaultRoute
  }
}

export const isMailRoute = (route: Pick<RouteLocationNormalized, 'name'>): boolean =>
  typeof route.name === 'string' && route.name.startsWith('mail-')

export const mailGuard = async (to: RouteLocationNormalized) => {
  if (!isMailRoute(to)) return
  if (to.meta.area === 'admin' && !to.meta.isDashboard) return

  handleSetupWizardEscape()

  const { isLoggedIn } = useSessionStore()
  if (!isLoggedIn) return

  if (to.meta.isDashboard) {
    const { useSession } = await import('@/platform/session')
    const session = useSession()
    if (!session.capabilities.value.suiteAdmin) return '/home'
    const { userResource, loadUser } = userStore()
    await loadUser()
    return userResource.data?.has_mail_directory ? undefined : '/admin'
  }

  const { userResource, mailboxes, resolveAccount, loadUser } = userStore()
  if (!userResource.data) await loadUser()
  const user = userResource.data

  const canAdminister = !!user?.is_suite_admin && !!user?.has_mail_directory

  if (!user?.is_jmap_configured) {
    if (to.name === 'mail-mime-message') return
    if (canAdminister) return '/admin'
    if (to.meta.isDashboard) return { name: 'mail-root-shortcut' }
    return
  }

  const visits = to.params.mailbox === 'search' || VISITING_ROUTES.includes(String(to.name))
  const routeAccountId =
    !visits && to.name !== UNIFIED_THREAD_ROUTE && typeof to.params.accountId === 'string'
      ? to.params.accountId
      : undefined
  if (!visits || !userStore().accountId) resolveAccount(user?.accounts, routeAccountId)
  if (!visits && to.name !== 'mail-profile') setInAllAccounts(isUnifiedRoute(to.name))
  const accountId = userStore().accountId

  if (!mailboxes.data) await mailboxes.refetch().catch(() => {})
  const defaultRoute = buildDefaultRoute(accountId, mailboxes)

  if (to.meta.isDashboard && !canAdminister) return defaultRoute

  if (to.name === NOT_READY_ROUTE && defaultRoute.name !== NOT_READY_ROUTE) return defaultRoute

  if (to.name === 'mail-mailbox' || to.name === 'mail-mail') {
    const param = to.params.mailbox
    if (typeof param !== 'string') throw new Error('Mailbox route parameter is missing')
    const mailboxId = mailboxIdForParam(param, mailboxes.data)

    const mailboxExists =
      !mailboxes.data ||
      mailboxes.data.some((m: { id: string }) => m.id === mailboxId) ||
      ['starred', 'search'].includes(mailboxId)
    if (!mailboxExists) return defaultRoute

    const canonical = mailboxParam(mailboxId, mailboxes.data)
    if (canonical !== param)
      return {
        name: to.name,
        params: { ...to.params, mailbox: canonical },
        query: to.query,
        hash: to.hash,
        replace: true,
      }
  }

  const merges = (user?.accounts?.length ?? 0) > 1
  if (to.name === 'mail-root-shortcut' && prefersUnified() && merges)
    return { ...unifiedFolderRoute(INBOX_FOLDER), query: to.query }

  if (isUnifiedRoute(to.name) && !merges) {
    const mailboxId = mailboxForUnifiedFolder(to.params.folder, mailboxes.data)
    if (!mailboxId) return defaultRoute
    const mailbox = mailboxParam(mailboxId, mailboxes.data)
    const threadID = to.name === UNIFIED_THREAD_ROUTE ? to.params.threadID : undefined
    return {
      ...(typeof threadID === 'string'
        ? { name: 'mail-mail', params: { accountId, mailbox, threadID } }
        : { name: 'mail-mailbox', params: { accountId, mailbox } }),
      query: to.query,
      hash: to.hash,
      replace: true,
    }
  }

  if (to.meta.shortcut)
    return { ...resolveShortcut(to.name, to.params, accountId, defaultRoute), query: to.query }

  if (to.meta.isLogin) return defaultRoute
}

export default suiteRouter
