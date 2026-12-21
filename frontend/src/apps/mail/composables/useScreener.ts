import { toast } from 'frappe-ui'
import { computed, effectScope, reactive, ref, watch } from 'vue'

import { api, client, type InputOf } from '@/api'
import { userStore } from '@/apps/mail/stores/user'
import { afterUndos, matchesScreenedValue, raiseToast } from '@/apps/mail/utils'
import { useUndo } from '@/apps/mail/utils/composables'
import { undoActed, type Acted } from '@/apps/mail/utils/conversationActs'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

const version = ref(0)

const SHARED_MAIL_DOMAINS = new Set([
  'aol.com',
  'gmail.com',
  'gmx.com',
  'googlemail.com',
  'hotmail.com',
  'icloud.com',
  'live.com',
  'mac.com',
  'mail.com',
  'me.com',
  'msn.com',
  'outlook.com',
  'proton.me',
  'protonmail.com',
  'rediffmail.com',
  'yahoo.co.in',
  'yahoo.com',
  'yandex.com',
  'zoho.com',
])

export const trustableDomains = (emails: string[]) =>
  [...new Set(emails.map((email) => email.split('@').pop()?.toLowerCase() ?? ''))].flatMap(
    (domain) => (domain && !SHARED_MAIL_DOMAINS.has(domain) ? [`@${domain}`] : []),
  )

type Destination = 'inbox' | 'archive' | 'trash'

export type SavedMail = InputOf<typeof api.mail.messages.setFolders>['mails'][number]

export type Screenable = {
  account?: string
  from_email?: string
  unscreened?: 0 | 1 | boolean
  unscreened_senders?: string[]
}

let shared: ReturnType<typeof createShared> | undefined

export const useScreener = () => (shared ??= effectScope(true).run(createShared)!)

const createShared = () => {
  const store = userStore()

  const { prependUndoAction, setUndoAction, undo } = useUndo()

  const accountOf = (account?: string) =>
    store.userResource?.data?.accounts?.find((a) => a.id === (account ?? store.accountId))

  const isActive = (account?: string) => !!accountOf(account)?.enable_screening
  const active = computed(() => isActive())

  const decided = reactive(new Set<string>())
  const keyOf = (account: string, email: string) => `${account}\n${email.toLowerCase()}`
  const decide = (account: string, emails: string[]) =>
    emails.forEach((email) => decided.add(keyOf(account, email)))
  const undecide = (account: string, emails: string[]) =>
    emails.forEach((email) => decided.delete(keyOf(account, email)))
  watch(
    () => store.accountId,
    () => decided.clear(),
  )
  const isDecided = (account: string, email: string) =>
    [...decided].some((key) => {
      const [owner, value] = key.split('\n')
      return owner === account && matchesScreenedValue(email, value)
    })

  const waitingSenders = (item?: Screenable, account?: string): string[] => {
    const owner = account ?? item?.account ?? store.accountId
    if (!isActive(owner) || !item?.unscreened) return []
    const senders = item.unscreened_senders ?? (item.from_email ? [item.from_email] : [])
    return senders.filter((email) => !isDecided(owner, email))
  }

  const isScreened = (item?: Screenable, account?: string) =>
    waitingSenders(item, account).length > 0

  const settled = () => {
    store.mailboxes.refetch().catch(() => {})
    version.value++
  }

  const failed = (error: unknown) =>
    raiseToast(
      (error instanceof TransportError &&
      error.type !== 'NetworkError' &&
      error.type !== 'AbortError'
        ? __(error.message)
        : null) || __('Could not update screened senders'),
      'error',
    )

  const reverseVerdict = (account: string, emails: string[], ids: string[]) => {
    undecide(account, emails)
    return client
      .mutation(api.mail.screener.undo, { account, from_emails: emails, ids })
      .then(settled)
  }

  const allow = async (
    emails: string[],
    {
      account = store.accountId,
      destination = 'inbox',
      message = emails.length === 1
        ? __('Sender marked as trusted')
        : __('Senders marked as trusted'),
    }: { account?: string; destination?: Destination; message?: string } = {},
  ) => {
    decide(account, emails)
    const landed = client.mutation(api.mail.screener.allow, {
      account,
      from_emails: emails,
      destination,
    })
    const shown = raiseToast(message, 'success', {
      label: __('Undo'),
      onClick: () =>
        void landed.then(
          (allowed) => reverseVerdict(account, emails, Object.values(allowed).flat()),
          () => {},
        ),
    })
    try {
      return await landed
    } catch (error) {
      undecide(account, emails)
      toast.dismiss(shown)
      failed(error)
    } finally {
      settled()
    }
  }

  const junkOldMail = async (
    emails: string[],
    account = store.accountId,
    alsoUndo?: () => void,
  ) => {
    let moved: string[]
    try {
      moved = await client.mutation(api.mail.screening.junkInbox, { account, from_emails: emails })
    } catch (error) {
      failed(error)
      return
    }
    setUndoAction(() => {
      alsoUndo?.()
      void client
        .mutation(api.mail.messages.spam, { account, ids: moved, spam: false })
        .then(settled)
    })
    settled()
    raiseToast(
      moved.length === 1
        ? __('1 more moved to Junk')
        : __('{0} more moved to Junk', [String(moved.length)]),
      'success',
      { label: __('Undo'), onClick: undo },
    )
  }

  const oldMailPrompt = ref<{ account: string; emails: string[]; count: number } | null>(null)

  const rememberOldMailChoice = (choice: 'Move to Junk' | 'Keep', account = store.accountId) =>
    client
      .mutation(api.mail.settings.updateAccount, {
        account,
        changes: { on_block_old_mail: choice },
      })
      .then(() => store.userResource.refetch())
      .catch(failed)

  const raiseBlocked = (
    emails: string[],
    revert: () => void,
    landed: Promise<number>,
    account = store.accountId,
  ) => {
    let undone = false
    const takeBack = () => {
      undone = true
      void landed.then(revert, () => {})
    }
    setUndoAction(takeBack)
    const shown = raiseToast(
      emails.length === 1
        ? __('Sender blocked. Future mail will go to Junk.')
        : __('Senders blocked. Future mail will go to Junk.'),
      'success',
      { label: __('Undo'), onClick: undo },
    )
    void landed.then(
      (oldMail) => {
        if (!oldMail || undone) return
        const setting = accountOf(account)?.on_block_old_mail
        if (setting === 'Move to Junk') void junkOldMail(emails, account, revert)
        else if (setting !== 'Keep') oldMailPrompt.value = { account, emails, count: oldMail }
      },
      () => toast.dismiss(shown),
    )
  }

  const deny = async (
    emails: string[],
    {
      account = store.accountId,
      mails = [],
      junking,
    }: { account?: string; mails?: SavedMail[]; junking?: () => Promise<Acted> } = {},
  ) => {
    decide(account, emails)
    let putBack = (): Promise<unknown> => Promise.resolve()
    const landed = (async () => {
      const junked = Object.values(
        await client.mutation(api.mail.screener.reject, { account, from_emails: emails }),
      ).flat()
      const rest = mails.filter((mail) => !junked.includes(mail.id))
      let acted: Acted | undefined
      putBack = () =>
        Promise.all([
          (acted ? undoActed(acted) : Promise.resolve()).then(() =>
            reverseVerdict(account, emails, junked),
          ),
          rest.length &&
            client.mutation(api.mail.messages.setFolders, { account, mails: rest }, afterUndos),
        ]).then(settled)
      try {
        acted = await junking?.()
        const blocked = await client.mutation(api.mail.screening.block, {
          account,
          from_emails: emails,
          ids: rest.map((mail) => mail.id),
        })
        return blocked.inbox
      } catch (error) {
        await putBack().catch(() => {})
        throw error
      }
    })()
    raiseBlocked(emails, () => void putBack().catch(failed), landed, account)
    try {
      await landed
      return true
    } catch (error) {
      undecide(account, emails)
      failed(error)
      return false
    } finally {
      settled()
    }
  }

  const acceptSenders = (
    emails: string[],
    account = store.accountId,
    landed: Promise<boolean> = Promise.resolve(true),
  ) => {
    decide(account, emails)
    const accepted = landed
      .then((ok) =>
        ok
          ? client.mutation(api.mail.screener.allow, {
              account,
              from_emails: emails,
              destination: 'inbox',
            })
          : undefined,
      )
      .then(
        (ids) => {
          if (!ids) undecide(account, emails)
          return ids
        },
        (error) => {
          undecide(account, emails)
          failed(error)
          return undefined
        },
      )
      .finally(settled)
    return () =>
      accepted
        .then((ids) => {
          undecide(account, emails)
          if (ids) return reverseVerdict(account, emails, Object.values(ids).flat())
        })
        .catch(failed)
  }

  const sendersOf = (items: Screenable[], account?: string) => [
    ...new Set(items.flatMap((item) => waitingSenders(item, account))),
  ]

  const acceptOnAction = (items: Screenable[], landed?: Promise<boolean>, account?: string) => {
    const emails = sendersOf(items, account)
    if (emails.length && landed)
      prependUndoAction(acceptSenders(emails, account ?? items[0]?.account, landed))
  }

  const acceptWithUndo = (items: Screenable[], revert?: () => void, account?: string) => {
    const emails = sendersOf(items, account)
    if (!emails.length) return
    const reverse = acceptSenders(emails, account ?? items[0]?.account)
    setUndoAction(() => {
      revert?.()
      void reverse()
    })
    raiseToast(
      emails.length === 1 ? __('Sender marked as trusted') : __('Senders marked as trusted'),
      'success',
      { label: __('Undo'), onClick: undo },
    )
  }

  return {
    active,
    isActive,
    version,
    acceptOnAction,
    acceptWithUndo,
    sendersOf,
    waitingSenders,
    isScreened,
    allow,
    deny,
    raiseBlocked,
    oldMailPrompt,
    junkOldMail,
    rememberOldMailChoice,
  }
}
