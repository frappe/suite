import { ref } from 'vue'
import type { LocationQuery, RouteParamsRaw } from 'vue-router'

import { SECONDARY_MAILBOX_ROLES } from '@/apps/mail/stores/user'
import type { MailboxData, UnifiedFolder } from '@/apps/mail/types'
import { getIcon } from '@/apps/mail/utils'

export const UNIFIED_ROUTE = 'mail-unified'
export const UNIFIED_THREAD_ROUTE = 'mail-unified-mail'

export const STARRED_FOLDER = 'starred'
export const INBOX_FOLDER = 'inbox'

export const isUnifiedRoute = (name: unknown) =>
  name === UNIFIED_ROUTE || name === UNIFIED_THREAD_ROUTE

export const unifiedFolderRoute = (folder: string) => ({
  name: UNIFIED_ROUTE,
  params: { folder },
})

const UNIFIED_STORAGE_KEY = 'mail-unified'

const inAllAccounts = ref<boolean>()

export const setInAllAccounts = (all: boolean) => (inAllAccounts.value = all)

export const rememberUnified = (unified: boolean) => {
  setInAllAccounts(unified)
  try {
    if (unified) localStorage.setItem(UNIFIED_STORAGE_KEY, '1')
    else localStorage.removeItem(UNIFIED_STORAGE_KEY)
  } catch {}
}

export const prefersUnified = () => {
  try {
    return localStorage.getItem(UNIFIED_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

/** @returns Whether this page belongs to All accounts: a merged folder does, and so does a search opened from there, whichever account it looks in. */
export const isInAllAccounts = (route: { name?: unknown; params: Record<string, unknown> }) =>
  isUnifiedRoute(route.name) ||
  (route.params.mailbox === 'search' && (inAllAccounts.value ?? prefersUnified()))

/** @returns The Inbox to go back to from a page that is not a folder: the merged one if the user was in All accounts, else their account's. */
export const inboxRoute = (accountId: string, accounts = 0) =>
  accounts > 1 && (inAllAccounts.value ?? prefersUnified())
    ? unifiedFolderRoute(INBOX_FOLDER)
    : { name: 'mail-mailbox', params: { accountId, mailbox: INBOX_FOLDER } }

export const unifiedFolderLabel = (folder: string, folders?: UnifiedFolder[] | null) => {
  if (folder === STARRED_FOLDER) return __('Starred')
  return folders?.find((f) => f.slug === folder)?.name ?? folder
}

const isMailbox = (param: unknown, mailboxes?: MailboxData[] | null) =>
  !!mailboxes?.some((m) => m.id === param)

export const mailboxParam = (mailboxId: string, mailboxes?: MailboxData[] | null) => {
  const slug = mailboxes?.find((m) => m.id === mailboxId)?.slug
  if (!slug) return mailboxId
  return mailboxes!.filter((m) => m.slug === slug).length === 1 ? slug : mailboxId
}

export const threadLink = (options: {
  routeName: string
  accountId: string | string[]
  mailbox: string
  mailboxes?: MailboxData[] | null
  threadId: string
  query: LocationQuery
}) => {
  const params: RouteParamsRaw = { accountId: options.accountId, threadID: options.threadId }
  if (options.routeName !== UNIFIED_THREAD_ROUTE)
    params.mailbox = mailboxParam(options.mailbox, options.mailboxes)
  return { name: options.routeName, params, query: options.query }
}

export const mailboxIdForParam = (param: unknown, mailboxes?: MailboxData[] | null): string => {
  const matches = mailboxes?.filter((m) => m.slug === param) ?? []
  if (matches.length === 1) return matches[0].id
  return String(param ?? '')
}

const VIRTUAL_MAILBOXES = [STARRED_FOLDER, 'search']

let opened: { accountId: string; param: string; id: string } | null = null

export const namesList = (id: string, mailboxes?: MailboxData[] | null): boolean =>
  isMailbox(id, mailboxes) || VIRTUAL_MAILBOXES.includes(id)

export const openedMailboxId = (
  accountId: unknown,
  param: unknown,
  mailboxes?: MailboxData[] | null,
): string => {
  const id = mailboxIdForParam(param, mailboxes)
  if (!mailboxes) return id
  if (isMailbox(id, mailboxes) || VIRTUAL_MAILBOXES.includes(id)) {
    opened = { accountId: String(accountId), param: String(param), id }
    return id
  }
  if (
    opened?.accountId === String(accountId) &&
    opened.param === param &&
    isMailbox(opened.id, mailboxes)
  )
    return opened.id
  return id
}

export const currentMailboxParam = (
  accountId: unknown,
  param: unknown,
  mailboxes: MailboxData[],
): string | null => {
  const id = openedMailboxId(accountId, param, mailboxes)
  if (VIRTUAL_MAILBOXES.includes(id)) return id
  return isMailbox(id, mailboxes) ? mailboxParam(id, mailboxes) : null
}

export const unifiedFolderFor = (param: unknown, mailboxes?: MailboxData[] | null) => {
  if (param === STARRED_FOLDER) return STARRED_FOLDER
  const id = mailboxIdForParam(param, mailboxes)
  return (isMailbox(id, mailboxes) && mailboxes!.find((m) => m.id === id)!.slug) || INBOX_FOLDER
}

export const mailboxForUnifiedFolder = (folder: unknown, mailboxes?: MailboxData[] | null) => {
  if (folder === STARRED_FOLDER) return STARRED_FOLDER
  return mailboxes?.find((m) => m.slug === folder)?.id
}

export const groupUnifiedFolders = (folders?: UnifiedFolder[] | null) => {
  const all = folders ?? []
  const isSecondary = (folder: UnifiedFolder) =>
    !!folder.role && SECONDARY_MAILBOX_ROLES.includes(folder.role)
  return {
    primary: all.filter((f) => f.role && !isSecondary(f)),
    custom: all.filter((f) => !f.role),
    secondary: all
      .filter(isSecondary)
      .sort(
        (a, b) =>
          SECONDARY_MAILBOX_ROLES.indexOf(a.role!) - SECONDARY_MAILBOX_ROLES.indexOf(b.role!),
      ),
  }
}

export const unifiedFolderIcon = (folder: string, folders?: UnifiedFolder[] | null) => {
  if (folder === STARRED_FOLDER) return 'star'
  const found = folders?.find((f) => f.slug === folder)
  if (!found) return 'folder'
  return getIcon({ role: found.role, icon: found.icon, _name: found.name })
}
