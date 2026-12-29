import { userStore } from '@/apps/mail/stores/user'
import type { MailboxData } from '@/apps/mail/types'
import { mailboxForUnifiedFolder } from '@/apps/mail/utils/unifiedFolders'

/** @returns The folders a search can look in. In one account they are the ones given, by id; across every account they are those All Inboxes lists, by the slug the accounts share. */
export const searchFolders = (allAccounts: boolean, mailboxes?: MailboxData[] | null) => {
  if (!allAccounts) return mailboxes ?? []
  return (userStore().unifiedFolders.data ?? []).map(({ slug, name, role, icon, color }) => ({
    id: slug,
    slug,
    _name: name,
    role,
    icon,
    color,
  }))
}

/** @returns The folder a search keeps when it moves from the account these mailboxes are in to every account, or back, if there is one. */
export const movedSearchFolder = (
  folder: string,
  toAllAccounts: boolean,
  mailboxes?: MailboxData[] | null,
) =>
  toAllAccounts
    ? (mailboxes?.find(({ id }) => id === folder)?.slug ?? undefined)
    : mailboxForUnifiedFolder(folder, mailboxes)
