<template>
  <MailRow
    :to="opensAsDraft ? undefined : to"
    :is-selected
    :selectable
    :locked="!!acting"
    :selection-mode
    :hide-avatar
    :unread="!mail.seen"
    :hide-sender
    :avatar-label="avatarLabel"
    :select-label="selectLabel"
    :avatar-image="mail.user_image"
    :datetime="mail.received_at"
    :subject-placeholder="!mail.subject"
    :preview-placeholder="!preview"
    :account-label="accountLabel"
    :draggable
    :has-extra="hasExtra(true)"
    :swipes
    @swipe="onSwipe"
    @hover-intent="prefetch(mail)"
    @set-selected="(selected: boolean) => emit('setSelected', selected)"
    @drag-start="(e: DragEvent) => emit('dragStart', e)"
    @drag-end="emit('dragEnd')"
    @click="openDraft"
  >
    <template #sender>
      <span
        v-for="(part, i) in senderParts"
        :key="i"
        :class="part.unread ? '!font-semibold' : mail.seen ? '!font-medium' : '!font-normal'"
      >
        <HighlightedText :text="part.text ?? ''" :term="searchTerm" />
      </span>
    </template>

    <template #badges="{ isHovered }">
      <span
        v-if="messageCount > 1"
        class="text-ink-gray-5 shrink-0 text-xs"
        :aria-label="__('{0} messages', [messageCount])"
      >
        {{ messageCount }}
      </span>
      <Tooltip v-if="screened" :text="unknownSendersLabel">
        <span class="flex shrink-0 outline-none" tabindex="-1">
          <span
            class="lucide-user-round-search text-ink-gray-5 size-3.5"
            :aria-label="unknownSendersLabel"
          />
        </span>
      </Tooltip>
      <UnsavedBadge v-if="unsaved" />
      <DraftBadge v-if="(mail.draft || liveDraft) && !drafts" size="sm" />
      <Badge
        v-if="mail.snoozed_until"
        size="sm"
        theme="gray"
        :label="formatDateTime(mail.snoozed_until, 'ddd, MMM D, h:mm A')"
      />
      <Badge v-if="mail.returned" size="sm" theme="amber">
        {{ returnedLabel }}
        <Tooltip :text="__('Remove from Reminders')">
          <button
            type="button"
            class="flex shrink-0 cursor-pointer items-center justify-center before:absolute before:size-8"
            :class="{ 'hidden [@media(hover:none)]:flex': !isHovered }"
            :aria-label="__('Remove from Reminders')"
            @click.stop.prevent="clear"
          >
            <span class="lucide-x size-3" aria-hidden="true" />
          </button>
        </Tooltip>
      </Badge>
      <Tooltip
        v-if="mail.remind_at"
        :text="
          __('Reminder on {0} if nobody replies', [
            formatDateTime(mail.remind_at, 'ddd, MMM D, h:mm A'),
          ])
        "
      >
        <span
          class="lucide-bell-ring text-ink-gray-5 size-3.5 shrink-0"
          :aria-label="
            __('Reminder on {0} if nobody replies', [
              formatDateTime(mail.remind_at, 'ddd, MMM D, h:mm A'),
            ])
          "
        />
      </Tooltip>
    </template>

    <template #subject>
      <HighlightedText :text="mail.subject || __('[No subject]')" :term="searchTerm" />
    </template>
    <template #preview>
      <span v-if="acting" class="flex min-w-0 items-center gap-1.5" role="status">
        <span class="lucide-loader size-3.5 shrink-0 animate-spin" aria-hidden="true" />
        <span class="truncate">{{ actingText(acting) }}</span>
      </span>
      <HighlightedText v-else :text="preview || __('— No message body —')" :term="searchTerm" />
    </template>

    <template #trailing="{ isHovered }">
      <LockedActions :locked="!!acting">
        <MailRowActions
          :is-hovered
          :threads="[mail]"
          :drafts
          :unarchive
          :pinnable
          @set-pinned="(pinned: boolean) => emit('setPinned', pinned)"
          @set-seen="(seen: boolean) => emit('setSeen', seen)"
          @archive="emit('archiveThread')"
          @unarchive="emit('unarchiveThread')"
          @trash="emit('trashThread')"
          @delete="emit('deleteThread')"
          @set-flagged="(flagged: boolean) => emit('setFlagged', flagged)"
        />
      </LockedActions>
    </template>

    <template #extra="{ isFullWidth }">
      <div
        v-if="hasExtra(isFullWidth)"
        class="flex min-w-0 items-center gap-1.5"
        :class="{ 'min-w-fit': isFullWidth }"
      >
        <Tooltip
          v-for="(attachment, idx) in attachments.slice(0, 2)"
          :key="idx"
          :text="attachment.filename"
        >
          <AttachmentCapsule
            :file-name="attachment.filename"
            :blob-i-d="attachment.blob_id"
            :type="attachment.type"
            :account="accountId"
            compact
            truncate-middle
            class="min-w-0 shrink"
            :class="isFullWidth ? 'max-w-36' : 'max-w-44'"
            @click.stop.prevent="openAttachment(idx)"
          />
        </Tooltip>
        <Popover v-if="attachments.length > 2" side="bottom">
          <template #trigger>
            <span class="flex shrink-0">
              <Tooltip :text="__('View remaining attachments')">
                <AttachmentCapsule
                  :file-name="`+${String(attachments.length - 2)}`"
                  compact
                  class="shrink-0"
                  @click.prevent
                />
              </Tooltip>
            </span>
          </template>
          <template #default>
            <div class="max-h-80 overflow-y-auto p-1">
              <Tooltip
                v-for="(attachment, idx) in attachments.slice(2)"
                :key="idx"
                :text="attachment.filename"
              >
                <div
                  class="group/capsule hover:bg-surface-gray-1 flex max-w-60 cursor-pointer space-x-2 truncate rounded-4 px-2 py-1.5"
                  @click.stop.prevent="openAttachment(idx + 2)"
                >
                  <div class="text-ink-gray-4">
                    <span
                      v-if="currentlyDownloading.includes(attachment.blob_id)"
                      class="lucide-loader h-4 w-4 shrink-0 animate-spin"
                      aria-hidden="true"
                    />
                    <template v-else>
                      <span
                        v-if="typeof getFileIcon(attachment.type) === 'string'"
                        :class="getFileIcon(attachment.type)"
                        class="h-4 w-4 shrink-0 sm:group-hover/capsule:hidden"
                        aria-hidden="true"
                      />
                      <component
                        :is="getFileIcon(attachment.type)"
                        v-else
                        class="h-4 w-4 shrink-0 sm:group-hover/capsule:hidden"
                      />
                      <button
                        class="hidden sm:group-hover/capsule:block"
                        :aria-label="__('Download {0}', [attachment.filename])"
                        @click.stop.prevent="downloadAttachment(attachment)"
                      >
                        <span
                          class="lucide-download hover:text-ink-gray-8 h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                      </button>
                    </template>
                  </div>
                  <span class="truncate text-sm">{{ attachment.filename }}</span>
                </div>
              </Tooltip>
            </div>
          </template>
        </Popover>
        <template v-if="isFullWidth && mailboxesToShow.length">
          <Badge
            v-for="m in mailboxesToShow"
            :key="m.mailbox_id"
            size="lg"
            variant="subtle"
            :class="CHIP_CLASS"
            :label="m.mailbox_name"
          />
          <Badge
            v-if="moreMailboxes"
            size="lg"
            variant="subtle"
            :class="CHIP_CLASS"
            :label="`+${moreMailboxes}`"
          />
        </template>
      </div>
      <div v-if="!isFullWidth && mailboxesToShow.length" class="flex items-center gap-1.5">
        <Badge
          v-for="m in mailboxesToShow"
          :key="m.mailbox_id"
          size="lg"
          variant="subtle"
          :class="CHIP_CLASS"
          :label="m.mailbox_name"
        />
        <Badge
          v-if="moreMailboxes"
          size="lg"
          variant="subtle"
          :class="CHIP_CLASS"
          :label="`+${moreMailboxes}`"
        />
      </div>
    </template>

    <AttachmentViewer
      v-model="showAttachmentViewer"
      :attachments="mail.attachments"
      :initial-index="attachmentIndex"
      :account="accountId"
    />
  </MailRow>
</template>

<script setup lang="ts">
import { Badge, Popover, Tooltip } from 'frappe-ui'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import AttachmentCapsule from '@/apps/mail/components/AttachmentCapsule.vue'
import AttachmentViewer from '@/apps/mail/components/AttachmentViewer.vue'
import DraftBadge from '@/apps/mail/components/DraftBadge.vue'
import LockedActions from '@/apps/mail/components/LockedActions.vue'
import MailRow from '@/apps/mail/components/MailRow.vue'
import MailRowActions from '@/apps/mail/components/MailRowActions.vue'
import UnsavedBadge from '@/apps/mail/components/UnsavedBadge.vue'
import { openComposePage } from '@/apps/mail/composables/composeHandoff'
import { useClearReturned } from '@/apps/mail/composables/useClearReturned'
import { useRowPrefetch } from '@/apps/mail/composables/useConversationPrefetch'
import { useRowActions, type RowActionKey } from '@/apps/mail/composables/useRowActions'
import type { RowSwipeAction, SwipeSide } from '@/apps/mail/composables/useRowSwipe'
import { useScreener } from '@/apps/mail/composables/useScreener'
import { getAttachmentUrl } from '@/apps/mail/resources'
import { userStore } from '@/apps/mail/stores/user'
import type { Attachment, Thread } from '@/apps/mail/types'
import {
  composeOfDraft,
  downloadUrlAsFile,
  getFileIcon,
  getFormattedRecipients,
} from '@/apps/mail/utils'
import { pageAccountScope } from '@/apps/mail/utils/accountScope'
import { useOwnEmails, useScreenSize } from '@/apps/mail/utils/composables'
import { actingText, useActingProgress } from '@/apps/mail/utils/conversationActs'
import { formatDateTime } from '@/apps/mail/utils/datetime'
import type { DraftCopy } from '@/apps/mail/utils/draftCopies'
import { draftInList, previewOf } from '@/apps/mail/utils/draftsInList'
import {
  threadAvatarLabel,
  threadDisplayName,
  threadParticipants,
  threadSenderParts,
} from '@/apps/mail/utils/participants'
import { isReceived, receivedFolders, searchFolders } from '@/apps/mail/utils/receivedMail'
import { lockedHereFor } from '@/apps/mail/utils/runningActs'
import { returnedReason } from '@/apps/mail/utils/snoozeTimes'
import { threadLink } from '@/apps/mail/utils/unifiedFolders'
import HighlightedText from '@/components/HighlightedText.vue'

const {
  mailbox,
  mail,
  isSelected,
  accountId,
  accountLabel,
  selectable = true,
  hideSender = false,
  drafts = false,
  unarchive = false,
  selectionMode = false,
  threadRouteName = 'mail-mail',
  hideAvatar = false,
  outgoing = undefined,
  screened = false,
  pinnable = false,
  unsaved,
} = defineProps<{
  mailbox: string
  mail: Thread
  isSelected: boolean
  accountId?: string
  accountLabel?: string
  selectable?: boolean
  hideSender?: boolean
  drafts?: boolean
  unarchive?: boolean
  draggable?: boolean
  selectionMode?: boolean
  threadRouteName?: string
  hideAvatar?: boolean
  outgoing?: boolean
  screened?: boolean
  pinnable?: boolean
  unsaved?: DraftCopy
}>()

const emit = defineEmits([
  'setSeen',
  'archiveThread',
  'unarchiveThread',
  'trashThread',
  'deleteThread',
  'setFlagged',
  'setPinned',
  'setSelected',
  'openUnsaved',
  'dragStart',
  'dragEnd',
])

const route = useRoute()
const user = userStore()
const { mailboxes } = user
const scope = pageAccountScope()
const mailboxIds = computed(() => scope?.mailboxIds.value ?? user.mailboxIds)
const screener = useScreener()

const unknownSendersLabel = computed(() =>
  screener.waitingSenders(mail).length > 1 ? __('Unknown senders') : __('Unknown sender'),
)
const ownEmails = useOwnEmails()

const liveDraft = computed(() => draftInList(String(accountId || route.params.accountId), mail))
const preview = computed(() =>
  unsaved ? previewOf(unsaved.mail.html_body ?? '') : (liveDraft.value?.preview ?? mail.preview),
)
const returnedLabel = computed(() => returnedReason(!!mail.no_reply))
const { clearReturned } = useClearReturned()
const clear = () => clearReturned([mail], accountId || String(route.params.accountId))

const to = computed(() =>
  threadLink({
    routeName: threadRouteName,
    accountId: accountId || route.params.accountId,
    mailbox,
    mailboxes: mailboxes.data,
    threadId: mail.thread_id,
    query: route.query,
  }),
)

const { isMobile } = useScreenSize()
const opensAsDraft = computed(
  () => drafts && isMobile.value && mail.message_count === 1 && !!mail.draft_message,
)
const router = useRouter()
const openDraft = (event: MouseEvent) => {
  if (!opensAsDraft.value) return
  if (event.target instanceof Element && event.target.closest('button')) return
  if (unsaved) return emit('openUnsaved')
  if (!mail.draft_message) return
  const draft = { ...composeOfDraft(mail.draft_message), in_reply_to: '', in_reply_to_id: '' }
  void openComposePage(router, String(accountId || route.params.accountId), draft)
}

const prefetch = useRowPrefetch()
const rowActions = useRowActions(() => ({ threads: [mail], unarchive, drafts }))
const offers = (key: RowActionKey) => rowActions.value.find((action) => action.key === key)
const filing = computed(() => offers('archive') ?? offers('unarchive'))
const binning = computed(() => offers('trash') ?? offers('delete'))
const deletesForever = computed(() => binning.value?.key === 'delete' && !drafts)
const binLabel = () => {
  if (drafts) return __('Discard')
  return deletesForever.value ? __('Delete') : __('Trash')
}
const acting = useActingProgress(() => mail.acting ?? lockedHereFor(mail.account, mail.thread_id))
const swipes = computed<Partial<Record<SwipeSide, RowSwipeAction | undefined>>>(() =>
  acting.value ? {} : swipeActions(),
)
const swipeActions = (): Partial<Record<SwipeSide, RowSwipeAction | undefined>> => ({
  left: binning.value && {
    icon: binning.value.icon,
    label: binLabel(),
    tone: 'red',
    asks: deletesForever.value,
  },
  right: filing.value && {
    icon: filing.value.icon,
    label: filing.value.key === 'unarchive' ? __('Unarchive') : __('Archive'),
    tone: 'gray',
  },
})
const onSwipe = (side: SwipeSide) => {
  if (side === 'left') return emit(binning.value?.key === 'delete' ? 'deleteThread' : 'trashThread')
  emit(filing.value?.key === 'unarchive' ? 'unarchiveThread' : 'archiveThread')
}

const allMailboxesToShow = computed(() => {
  if (mailbox === 'search')
    return searchFolders(mail, {
      sent: mail.sent ?? mailboxIds.value.sent,
      drafts: mailboxIds.value.drafts,
    })
  return mailbox === mailboxIds.value.sent || mailbox === 'starred'
    ? receivedFolders(mail, mailboxIds.value, mailbox)
    : mail.mailboxes.filter(
        (m) => ![mailbox, mailboxIds.value.sent, mailboxIds.value.drafts].includes(m.mailbox_id),
      )
})
const mailboxesToShow = computed(() => allMailboxesToShow.value.slice(0, 2))
const hasExtra = (isFullWidth: boolean) =>
  !!attachments.value.length || (isFullWidth && !!mailboxesToShow.value.length)
const CHIP_CLASS = '!h-7 !gap-1.5 !px-2.5'
const moreMailboxes = computed(() => allMailboxesToShow.value.length - mailboxesToShow.value.length)

const attachments = computed(
  () => mail.attachments.filter((m) => m.filename && m.disposition === 'attachment') || [],
)

const match = computed(() =>
  mail.match_id ? mail.match_copies?.find((copy) => copy.id === mail.match_id) : undefined,
)
const isOutgoing = computed(() => {
  if (outgoing !== undefined) return outgoing
  if (mailbox === 'search')
    return !!match.value && !isReceived(match.value, mail.sent ?? mailboxIds.value.sent)
  return mailbox === mailboxIds.value.sent || mailbox === mailboxIds.value.drafts
})

const participants = computed(() =>
  mailbox === 'search' ? [] : threadParticipants(mail, ownEmails.value),
)

const header = computed(() => {
  if (isOutgoing.value) return getFormattedRecipients(mail.recipients) || __('To:')
  return threadDisplayName(participants.value, mail)
})

const senderParts = computed(() => {
  const parts = isOutgoing.value ? [] : threadSenderParts(participants.value, !mail.seen)
  return parts.length ? parts : [{ text: header.value, unread: !mail.seen }]
})

const selectLabel = computed(() => {
  if (!isOutgoing.value)
    return header.value ? __('Select mail from {0}', [header.value]) : __('Select mail')
  const recipients = (mail.recipients ?? []).map((r) => r.display_name || r.email).join(', ')
  return recipients ? __('Select mail to {0}', [recipients]) : __('Select mail with no recipients')
})

const messageCount = computed(() => mail.message_count)

const avatarLabel = computed(() => threadAvatarLabel(participants.value, mail, ownEmails.value))

const searchTerm = computed(() =>
  mailbox === 'search'
    ? (
        ((Array.isArray(route.query.text) ? route.query.text[0] : route.query.text) ?? '') ||
        ''
      ).trim()
    : '',
)

const showAttachmentViewer = ref(false)
const attachmentIndex = ref(0)

const openAttachment = (idx: number) => {
  attachmentIndex.value = idx
  showAttachmentViewer.value = true
}

const currentlyDownloading = ref<string[]>([])

const downloadAttachment = async (attachment: Attachment) => {
  currentlyDownloading.value.push(attachment.blob_id)
  try {
    const url = await getAttachmentUrl(attachment.blob_id, attachment.type, accountId)
    if (url) downloadUrlAsFile(url, attachment.filename || 'attachment')
  } catch {
  } finally {
    currentlyDownloading.value = currentlyDownloading.value.filter(
      (id) => id !== attachment.blob_id,
    )
  }
}
</script>
