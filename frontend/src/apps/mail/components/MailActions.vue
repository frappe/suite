<template>
  <div v-if="!mail.draft && !isCollapsed" class="flex" @click.stop>
    <AdaptiveDropdown :options="moreActions(mail)" align="end">
      <Button
        variant="ghost"
        class="max-sm:!h-8 max-sm:!w-8 touch-target [@media(pointer:coarse)]:after:-z-10"
        :tooltip="isMobile ? undefined : __('More')"
        :aria-label="__('More')"
      >
        <template #icon>
          <span class="lucide-ellipsis text-ink-gray-5 icon max-sm:!size-4.5" aria-hidden="true" />
        </template>
      </Button>
    </AdaptiveDropdown>
  </div>

  <Button
    v-for="action in shown(mail).filter((d) => !d.star)"
    :key="action.label"
    variant="ghost"
    class="max-sm:!h-8 max-sm:!w-8 touch-target [@media(pointer:coarse)]:after:-z-10"
    :tooltip="isMobile ? undefined : action.label"
    :aria-label="action.label"
    @click.stop="action.onClick"
  >
    <template #icon>
      <span
        v-if="typeof action.icon === 'string'"
        :class="action.icon"
        class="text-ink-gray-5 icon max-sm:!size-4.5"
        aria-hidden="true"
      />
      <component :is="action.icon" v-else class="text-ink-gray-5 icon max-sm:!size-4.5" />
    </template>
  </Button>

  <Button
    v-for="action in shown(mail).filter((d) => d.star)"
    :key="action.label"
    variant="ghost"
    class="max-sm:!h-8 max-sm:!w-8 touch-target [@media(pointer:coarse)]:after:-z-10"
    :tooltip="isMobile ? undefined : action.label"
    :aria-label="action.label"
    @click.stop="action.onClick"
  >
    <template #icon>
      <span
        v-if="typeof action.icon === 'string'"
        :class="action.icon"
        class="text-ink-gray-5 icon max-sm:!size-4.5"
        aria-hidden="true"
      />
      <component :is="action.icon" v-else class="text-ink-gray-5 icon max-sm:!size-4.5" />
    </template>
  </Button>
</template>

<script lang="ts" setup>
import { Button, toast } from 'frappe-ui'
import { h, inject, type VNode } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api, client, type InputOf } from '@/api'
import { useScreener } from '@/apps/mail/composables/useScreener'
import { FLAGGED_STAR_STYLE } from '@/apps/mail/constants'
import type { BodyView, ComposeMailData, Identity, Mail, ScreenedAddress } from '@/apps/mail/types'
import {
  afterLanding,
  downloadUrlAsFile,
  matchesScreenedValue,
  raiseError,
  raiseOptimisticToast,
  raiseToast,
} from '@/apps/mail/utils'
import { injectAccountScope } from '@/apps/mail/utils/accountScope'
import { useFilterBySender, useScreenSize, useUndo } from '@/apps/mail/utils/composables'
import { mailCopies, mailCopyIds } from '@/apps/mail/utils/mailCopies'
import { isReceived } from '@/apps/mail/utils/receivedMail'
import { UNIFIED_ROUTE, UNIFIED_THREAD_ROUTE } from '@/apps/mail/utils/unifiedFolders'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { translate as __ } from '@/platform/translation'

const {
  mailbox,
  mail,
  draftMail,
  isCollapsed,
  showReplyAll,
  popOutDraft,
  reply,
  replyAll,
  forward,
  reloadMails,
  dropMail,
  thread,
  hideStar = false,
  bodyView,
} = defineProps<{
  mailbox: string
  mail: Mail
  draftMail?: ComposeMailData
  isCollapsed: boolean
  showReplyAll: boolean
  popOutDraft: (mail: ComposeMailData) => void
  reply: (mail: Mail) => void
  replyAll: (mail: Mail) => void
  forward: (mail: Mail) => void
  reloadMails: (isUndo?: boolean) => void
  dropMail: (mailId: string) => () => void
  thread: Mail[]
  hideStar?: boolean
  bodyView?: BodyView
}>()
const emit = defineEmits([
  'setFlagged',
  'syncUnseen',
  'moveMail',
  'markMailSpam',
  'deleteMail',
  'print',
  'toggleAsSent',
])
const { isMobile } = useScreenSize()
const route = useRoute()
const router = useRouter()
const {
  accountId: scopeAccountId,
  mailboxIds,
  identities,
  screenedAddresses,
} = injectAccountScope()
const { setUndoAction, undo } = useUndo()
const screener = useScreener()
const { filterBySender } = useFilterBySender()
const user = inject('$user')

const isSenderBlocked = (email: string) =>
  screenedAddresses.value.data?.some(
    (a: ScreenedAddress) => a.action === 'Spam' && matchesScreenedValue(email, a.email),
  )
const shown = (mail: Mail) =>
  primaryActions(mail).filter((action) => action.condition !== false && !isCollapsed)
const primaryActions = (mail: Mail): MailAction[] => [
  {
    label: __('Unstar'),
    star: true,
    onClick: () => emit('setFlagged', mailCopyIds(mail), false),
    icon: () =>
      h('span', {
        class: 'lucide-star',
        style: FLAGGED_STAR_STYLE,
        'aria-hidden': 'true',
      }),
    condition: !!mail.flagged && !hideStar,
  },
  {
    label: __('Star'),
    star: true,
    onClick: () => emit('setFlagged', mailCopyIds(mail), true),
    icon: 'lucide-star',
    condition: !mail.flagged && !mail.draft && !hideStar,
  },
  {
    label: __('Edit draft'),
    onClick: () => popOutDraft(draftMail!),
    icon: 'lucide-square-pen',
    condition: !!mail.draft && isMobile.value,
  },
  {
    label: showReplyAll && !isMobile.value ? __('Reply all') : __('Reply'),
    onClick: () => (showReplyAll && !isMobile.value ? replyAll(mail) : reply(mail)),
    icon: showReplyAll && !isMobile.value ? 'lucide-reply-all' : 'lucide-reply',
    condition: !mail.draft && !(isMobile.value && thread.filter((m) => !m.draft).length === 1),
  },
]
interface MailAction {
  label: string
  onClick: () => void
  icon: string | (() => VNode)
  condition?: boolean | (() => boolean)
  star?: boolean
}
const onlyMessage = () => thread.filter((m) => !m.draft).length === 1
interface GroupedAction {
  group: string
  options: MailAction[]
}
const moreActions = (mail: Mail): GroupedAction[] => [
  {
    group: '',
    options: [
      {
        label: __('Reply'),
        onClick: () => setTimeout(() => reply(mail), 300),
        icon: 'lucide-reply',
        condition: () => !mail.draft,
      },
      {
        label: __('Reply all'),
        onClick: () => setTimeout(() => replyAll(mail), 300),
        icon: 'lucide-reply-all',
        condition: () => showReplyAll,
      },
      {
        label: __('Forward'),
        onClick: () => setTimeout(() => forward(mail), 300),
        icon: 'lucide-forward',
        condition: () => !mail.draft,
      },
    ],
  },
  {
    group: '',
    options: [
      {
        label: __('Unstar'),
        onClick: () => emit('setFlagged', mailCopyIds(mail), false),
        icon: () =>
          h('span', {
            class: 'lucide-star',
            style: FLAGGED_STAR_STYLE,
            'aria-hidden': 'true',
          }),
        condition: () => !!mail.flagged,
      },
      {
        label: __('Star'),
        onClick: () => emit('setFlagged', mailCopyIds(mail), true),
        icon: 'lucide-star',
        condition: () => !mail.flagged && !mail.draft,
      },
      {
        label: __('Mark as Junk'),
        onClick: () => emit('markMailSpam', mail, true),
        icon: 'lucide-circle-alert',
        condition: () =>
          !onlyMessage() &&
          mailbox !== mailboxIds.value.drafts &&
          mail.junk === 0 &&
          isReceived(mail, mailboxIds.value.sent),
      },
      {
        label: __('Mark as Not Junk'),
        onClick: () => emit('markMailSpam', mail, false),
        icon: 'lucide-circle-check',
        condition: () => !onlyMessage() && mail.junk === 1,
      },
      {
        label: __('Move to Trash'),
        onClick: () => emit('moveMail', mail, mailboxIds.value.trash),
        icon: 'lucide-trash-2',
        condition: () => !onlyMessage(),
      },
      {
        label: __('Delete message'),
        onClick: () => emit('deleteMail', mail),
        icon: 'lucide-trash-2',
        condition: () => !onlyMessage() && mailbox === mailboxIds.value.trash,
      },
      {
        label: __('Mark unread from here'),
        onClick: () => handleMarkUnreadFromHere(),
        icon: 'lucide-mail',
        condition: () => !onlyMessage() && !mail.draft && unreadableFromHere().length > 0,
      },
      {
        label: __("Filter Sender's Messages"),
        onClick: () => filterBySender(mail.from_email),
        icon: 'lucide-list-filter',
        condition: () => !mail.draft && !!mail.from_email,
      },
      {
        label: __('Block sender'),
        onClick: () => handleBlockAddress(true),
        icon: 'lucide-ban',
        condition: () =>
          !(identities.value.data ?? []).some((i: Identity) => i.email === mail.from_email) &&
          !isSenderBlocked(mail.from_email),
      },
      {
        label: __('Unblock sender'),
        onClick: () => handleBlockAddress(false),
        icon: 'lucide-lock-open',
        condition: () => isSenderBlocked(mail.from_email),
      },
      {
        label: __('Mark domain as trusted'),
        onClick: () => trustDomain(),
        icon: 'lucide-shield-check',
        condition: () => !mail.draft && !!mail.from_email && !isDomainTrusted(mail.from_email),
      },
    ],
  },
  {
    group: '',
    options: [
      {
        label: bodyView === 'asSent' ? __('Show in dark theme') : __('Show as Sent'),
        onClick: () => emit('toggleAsSent'),
        icon: bodyView === 'asSent' ? 'lucide-moon' : 'lucide-sun',
        condition: () => !!bodyView,
      },
      {
        label: __('Print'),
        onClick: () => emit('print', mail),
        icon: 'lucide-printer',
        condition: () => !onlyMessage() && !mail.draft,
      },
      {
        label: __('Download message'),
        onClick: () => downloadEmail(),
        icon: 'lucide-download',
        condition: () => !mail.draft,
      },
      {
        label: __('See MIME Message'),
        onClick: () => window.open(`/mail/mime-message/${mail.name}`, '_blank')?.focus(),
        icon: 'lucide-code',
        condition: () => !mail.draft,
      },
      {
        label: __('View in Desk'),
        onClick: () => window.open(`/app/mail-message/${mail.name}`, '_blank')?.focus(),
        icon: 'lucide-external-link',
        condition: () => user.data.is_system_manager,
      },
    ],
  },
]
async function downloadEmail() {
  try {
    const blob = await client.query(api.mail.messages.download, {
      name: mail.name,
    })
    const url = URL.createObjectURL(blob)
    downloadUrlAsFile(url, `${mail.subject || mail.name}.eml`)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (error) {
    raiseError(error)
  }
}
function setMailsSeenSubmit({ ids }: { ids: string[] }) {
  const input: InputOf<typeof api.mail.messages.seen> = {
    account: scopeAccountId.value,
    ids,
    seen: false,
  }
  const shown = raiseToast(
    ids.length === 1 ? __('Message marked as unread') : __('Messages marked as unread'),
  )
  client.mutation(api.mail.messages.seen, input).catch(() => toast.dismiss(shown))
  router.push(
    route.name === UNIFIED_THREAD_ROUTE
      ? { name: UNIFIED_ROUTE, params: { folder: route.params.folder }, query: route.query }
      : {
          name: 'mail-mailbox',
          params: {
            accountId: route.params.accountId,
            mailbox,
          },
          query: route.query,
        },
  )
  emit('syncUnseen', ids)
}
// Your own mail is always read, so marking unread passes it by, as the server does: mail from one
// of your addresses with a copy in Sent. A shared or group address alone doesn't make it yours.
const isOwnMail = (m: Mail) =>
  (identities.value.data ?? []).some(
    (i: Identity) => i.email.toLowerCase() === (m.from_email ?? '').toLowerCase(),
  ) && mailCopies(m).some((copy) => !isReceived(copy, mailboxIds.value.sent))
const unreadableFromHere = () => {
  const idx = thread.indexOf(mail)
  if (idx === -1) return []
  return thread.slice(idx).filter((m: Mail) => !m.draft && !isOwnMail(m))
}
const handleMarkUnreadFromHere = () => {
  const ids = unreadableFromHere().flatMap(mailCopyIds)
  if (ids.length)
    setMailsSeenSubmit({
      ids,
    })
}

const senderDomain = (email: string) => `@${(email ?? '').trim().toLowerCase().split('@').pop()}`
const isDomainTrusted = (email: string) =>
  !!screenedAddresses.value.data?.some(
    (a: ScreenedAddress) =>
      a.action === 'Accepted' && a.email.trim().toLowerCase() === senderDomain(email),
  )
const trustDomain = () => {
  const shown = raiseToast(__('Domain marked as trusted'))
  client
    .mutation(api.mail.screening.set, {
      account: scopeAccountId.value,
      emails: [senderDomain(mail.from_email)],
      action: 'Accepted',
    })
    .catch((error) => {
      toast.dismiss(shown)
      raiseError(error)
    })
}
const handleBlockAddress = (block: boolean) => (block ? blockSender() : unblockSender())

const unblockSender = (isUndo = false) => {
  const forward = client.mutation(
    api.mail.screening.remove,
    { account: scopeAccountId.value, emails: [mail.from_email] },
    { silent: true },
  )
  if (isUndo) return raiseOptimisticToast(forward, { onClick: __('Sender blocked') })
  setUndoAction(
    afterLanding(forward, () => {
      const back = client.mutation(
        api.mail.screening.set,
        { account: scopeAccountId.value, emails: [mail.from_email], action: 'Spam' },
        { silent: true },
      )
      raiseOptimisticToast(back, { onClick: __('Sender blocked') })
    }),
  )
  raiseOptimisticToast(forward, { onClick: __('Sender unblocked') }, undo)
}

const blockSender = () => {
  const account = scopeAccountId.value
  const from_emails = [mail.from_email]
  const ids = mailCopyIds(mail)
  const putBack = dropMail(mail.id)
  const landed = client
    .mutation(api.mail.screening.block, { account, from_emails, ids })
    .then((blocked) => blocked.inbox)
  void landed.catch((error) => {
    putBack()
    raiseError(error)
  })
  screener.raiseBlocked(
    from_emails,
    () => {
      putBack()
      const back = Promise.all([
        client.mutation(
          api.mail.screening.remove,
          { account, emails: from_emails },
          { silent: true },
        ),
        client.mutation(api.mail.messages.spam, { account, ids, spam: false }, { silent: true }),
      ]).then(() => reloadMails(true))
      raiseOptimisticToast(back, { onClick: __('Sender unblocked') })
    },
    landed,
    account,
  )
}
</script>
