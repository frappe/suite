<template>
  <DefineAction v-slot="{ action }">
    <Button
      variant="ghost"
      class="max-sm:!h-8 max-sm:!w-8 touch-target"
      :tooltip="action.label"
      :aria-label="action.label"
      @click="action.onClick"
    >
      <template #icon>
        <span :class="action.icon" class="icon max-sm:!size-4.5" aria-hidden="true" />
      </template>
    </Button>
  </DefineAction>
  <DefineLater>
    <ReminderMenu
      v-if="remindOnly"
      v-model:open="laterOpen"
      @pick="(at: string) => emit('remind', at)"
    >
      <template v-if="!isMobile" #default>
        <Button variant="ghost" :tooltip="laterLabel" :aria-label="laterLabel">
          <template #icon>
            <span class="lucide-bell-plus icon" aria-hidden="true" />
          </template>
        </Button>
      </template>
    </ReminderMenu>
    <SnoozeMenu
      v-else-if="snoozable || inSnoozed"
      v-model:open="laterOpen"
      :changing="inSnoozed"
      @pick="(until: string) => emit('snooze', until)"
    >
      <template v-if="!isMobile" #default>
        <Button variant="ghost" :tooltip="laterLabel" :aria-label="laterLabel">
          <template #icon>
            <span class="lucide-clock icon" aria-hidden="true" />
          </template>
        </Button>
      </template>
    </SnoozeMenu>
    <Button
      v-if="inSnoozed && !isMobile"
      variant="ghost"
      :tooltip="__('Unsnooze')"
      :aria-label="__('Unsnooze')"
      @click="emit('unsnooze')"
    >
      <template #icon>
        <span class="lucide-alarm-clock-off icon" aria-hidden="true" />
      </template>
    </Button>
  </DefineLater>
  <div
    class="bg-surface-base sticky top-0 flex items-center px-3.5 py-2.5 max-sm:min-h-14 max-sm:py-0 sm:border-b"
  >
    <Button
      variant="ghost"
      class="mr-2 shrink-0 max-sm:-ml-2 max-sm:!h-8 max-sm:!w-8 touch-target"
      :aria-label="__('Back')"
      @click="$router.push(backRoute)"
    >
      <template #icon>
        <span class="lucide-chevron-left icon max-sm:!size-4.5" aria-hidden="true" />
      </template>
    </Button>
    <div class="flex min-w-0 flex-1 items-center gap-4 max-sm:justify-end max-sm:gap-2">
      <LockedActions v-if="thread?.length" :locked>
        <div class="flex min-w-0 items-center gap-2 max-sm:gap-1.5">
          <div v-if="visibleActions.length" class="flex items-center space-x-2">
            <ReuseAction v-for="action in visibleActions" :key="action.label" :action />
          </div>
          <Divider v-if="visibleActions.length && !inDrafts && !isMobile" v-bind="GROUP_LINE" />
          <div v-if="!inDrafts && !isMobile" class="flex items-center space-x-2">
            <AdaptiveDropdown :options="moveToOptions" :title="__('Move to')">
              <Button
                variant="ghost"
                class="max-sm:!h-8 max-sm:!w-8 touch-target"
                :tooltip="__('Move to')"
                :aria-label="__('Move to')"
              >
                <template #icon>
                  <span class="lucide-folder-input icon max-sm:!size-4.5" aria-hidden="true" />
                </template>
              </Button>
            </AdaptiveDropdown>
            <AdaptiveDropdown
              v-if="folderOptions.length"
              :options="folderOptions"
              :title="__('Folders')"
            >
              <Button
                variant="ghost"
                class="max-sm:!h-8 max-sm:!w-8 touch-target"
                :tooltip="__('Folders')"
                :aria-label="__('Folders')"
              >
                <template #icon>
                  <span class="lucide-folders icon max-sm:!size-4.5" aria-hidden="true" />
                </template>
              </Button>
            </AdaptiveDropdown>
          </div>
          <Divider
            v-if="(visibleActions.length || !inDrafts) && hasLaterGroup"
            v-bind="GROUP_LINE"
          />
          <div v-if="hasLaterGroup" class="flex items-center space-x-2">
            <ReuseLater />
            <Button
              v-if="pinnable"
              variant="ghost"
              :tooltip="pinned ? __('Unpin') : __('Pin to top')"
              :aria-label="pinned ? __('Unpin') : __('Pin to top')"
              @click="emit('setPinned', !pinned, pinFolder)"
            >
              <template #icon>
                <span
                  v-if="pinned"
                  class="lucide-pin icon"
                  :style="PINNED_PIN_STYLE"
                  aria-hidden="true"
                />
                <span v-else class="lucide-pin icon" aria-hidden="true" />
              </template>
            </Button>
          </div>
          <div v-if="isMobile" class="absolute">
            <ReuseLater />
            <AdaptiveDropdown
              v-if="!inDrafts"
              v-model:open="moveToOpen"
              :options="moveToOptions"
              :title="__('Move to')"
            />
            <AdaptiveDropdown
              v-if="!inDrafts && folderOptions.length"
              v-model:open="foldersOpen"
              :options="folderOptions"
              :title="__('Folders')"
            />
          </div>
        </div>
        <AdaptiveDropdown v-if="isMobile && moreSheetOptions.length" :options="moreSheetOptions">
          <Button
            variant="ghost"
            class="max-sm:!h-8 max-sm:!w-8 touch-target"
            :aria-label="__('More')"
          >
            <template #icon>
              <span class="lucide-ellipsis icon max-sm:!size-4.5" aria-hidden="true" />
            </template>
          </Button>
        </AdaptiveDropdown>
      </LockedActions>
      <ThreadActionsOutline v-else-if="!failed" class="animate-pulse" :drafts="inDrafts" />
      <div v-if="threads.includes(threadID) && !isMobile" class="!ml-auto flex space-x-2">
        <Button
          variant="ghost"
          :tooltip="__('Previous conversation (↑/K)')"
          :aria-label="__('Previous conversation')"
          aria-keyshortcuts="ArrowUp K"
          :disabled="threadID === threads[0]"
          @click="emit('prevThread')"
        >
          <template #icon>
            <span class="lucide-chevron-up icon" aria-hidden="true" />
          </template>
        </Button>

        <Button
          variant="ghost"
          :tooltip="__('Next conversation (↓/J)')"
          :aria-label="__('Next conversation')"
          aria-keyshortcuts="ArrowDown J"
          :disabled="threadID === threads.at(-1) && !canGoNext"
          @click="emit('nextThread')"
        >
          <template #icon>
            <span class="lucide-chevron-down icon" aria-hidden="true" />
          </template>
        </Button>
      </div>
      <div
        v-else-if="threadsLoading && !isMobile"
        class="!ml-auto flex animate-pulse space-x-2"
        aria-hidden="true"
        data-outline="thread-steps"
      >
        <ThreadButtonOutline v-for="n in 2" :key="n" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { createReusableTemplate } from '@vueuse/core'
import { Button, Checkbox, Divider } from 'frappe-ui'
import { computed, h, ref } from 'vue'
import { useRoute } from 'vue-router'

import LockedActions from '@/apps/mail/components/LockedActions.vue'
import ReminderMenu from '@/apps/mail/components/ReminderMenu.vue'
import SnoozeMenu from '@/apps/mail/components/SnoozeMenu.vue'
import ThreadActionsOutline from '@/apps/mail/components/ThreadActionsOutline.vue'
import ThreadButtonOutline from '@/apps/mail/components/ThreadButtonOutline.vue'
import { FOLDER_ICON_COLOR_MAP, PINNED_PIN_STYLE } from '@/apps/mail/constants'
import { takesPins } from '@/apps/mail/stores/user'
import type { Mail, MailboxData } from '@/apps/mail/types'
import { getIcon, getMailboxName, isMac } from '@/apps/mail/utils'
import { injectAccountScope } from '@/apps/mail/utils/accountScope'
import { useScreenSize } from '@/apps/mail/utils/composables'
import { filedOf, folderTicks } from '@/apps/mail/utils/folderTicks'
import { canMoveToMailbox, commonMailboxIds } from '@/apps/mail/utils/mailboxTargets'
import { archivable, holdsReceivedMail, unarchivable } from '@/apps/mail/utils/receivedMail'
import { GROUP_LINE } from '@/apps/mail/utils/toolbarGroups'
import {
  INBOX_FOLDER,
  mailboxForUnifiedFolder,
  mailboxIdForParam,
  UNIFIED_ROUTE,
  UNIFIED_THREAD_ROUTE,
} from '@/apps/mail/utils/unifiedFolders'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { NamedIcon } from '@/platform/named-icon'

const { thread, threads, threadsLoading, canGoNext, remindable, locked } = defineProps<{
  thread: Mail[]
  locked?: boolean
  threads: string[]
  threadsLoading?: boolean
  canGoNext?: boolean
  remindable?: boolean
  failed?: boolean
}>()
const emit = defineEmits([
  'setSeen',
  'setPinned',
  'snooze',
  'unsnooze',
  'remind',
  'archiveThread',
  'unarchiveThread',
  'moveThread',
  'addThreadToMailbox',
  'removeThreadFromMailbox',
  'setSpamStatus',
  'deleteThread',
  'prevThread',
  'nextThread',
  'print',
])

const { isMobile } = useScreenSize()
const route = useRoute()
const { mailboxes, mailboxIds } = injectAccountScope()

const mailbox = computed(() =>
  route.name === UNIFIED_THREAD_ROUTE
    ? (mailboxForUnifiedFolder(route.params.folder, mailboxes.value.data ?? []) ?? '')
    : mailboxIdForParam(route.params.mailbox, mailboxes.value.data ?? []),
)
const threadID = computed(() =>
  Array.isArray(route.params.threadID) ? (route.params.threadID[0] ?? '') : route.params.threadID,
)

const backRoute = computed(() =>
  route.name === UNIFIED_THREAD_ROUTE
    ? { name: UNIFIED_ROUTE, params: { folder: route.params.folder }, query: route.query }
    : { name: 'mail-mailbox', params: { mailbox: route.params.mailbox }, query: route.query },
)

const threadMailboxes = computed(() =>
  commonMailboxIds((thread ?? []).filter((mail: Mail) => mail.id)),
)

const inDrafts = computed(() =>
  route.name === UNIFIED_THREAD_ROUTE
    ? route.params.folder === 'drafts'
    : !!mailboxIds.value.drafts && mailbox.value === mailboxIds.value.drafts,
)
const holdsReceived = computed(() =>
  holdsReceivedMail(
    (thread ?? []).filter((mail: Mail) => mail.id),
    mailboxIds.value.sent,
  ),
)

const pinFolder = computed(() =>
  (route.name !== UNIFIED_THREAD_ROUTE || route.params.folder === INBOX_FOLDER) &&
  takesPins(mailboxes.value.data?.find((box: MailboxData) => box.id === mailbox.value))
    ? mailbox.value
    : '',
)
const inFolder = computed(() =>
  (thread ?? []).filter(
    (mail: Mail) =>
      mail.id && !mail.draft && mail.mailboxes.some((box) => box.mailbox_id === pinFolder.value),
  ),
)
const pinnable = computed(() => !!pinFolder.value && inFolder.value.length > 0)
const pinned = computed(() =>
  inFolder.value.some((mail: Mail) => mail.pinned_in?.includes(pinFolder.value)),
)

const viewingSent = computed(() => mailbox.value === mailboxIds.value.sent)
const received = computed(() => (thread ?? []).filter((mail: Mail) => mail.id && !mail.draft))
const isIn = (mail: Mail, box: string) => mail.mailboxes.some((m) => m.mailbox_id === box)
const inSnoozed = computed(
  () =>
    !viewingSent.value && received.value.some((mail: Mail) => isIn(mail, mailboxIds.value.snoozed)),
)
const snoozable = computed(
  () =>
    !viewingSent.value &&
    !inSnoozed.value &&
    received.value.some(
      (mail: Mail) => isIn(mail, mailboxIds.value.inbox) || isIn(mail, mailboxIds.value.archive),
    ),
)

const remindOnly = computed(() => viewingSent.value && !!remindable)

const laterOpen = ref(false)
const laterLabel = computed(() => {
  if (inSnoozed.value) return __('Change snooze time')
  return remindOnly.value ? __('Remind me if no reply') : __('Snooze')
})

const moveToOpen = ref(false)
const foldersOpen = ref(false)

const moreSheetOptions = computed(() => {
  const filing = inDrafts.value
    ? []
    : [
        {
          label: __('Move to'),
          icon: 'lucide-folder-input',
          onClick: () => (moveToOpen.value = true),
          drillsIn: true,
        },
        ...(folderOptions.value.length
          ? [
              {
                label: __('Folders'),
                icon: 'lucide-folders',
                onClick: () => (foldersOpen.value = true),
                drillsIn: true,
              },
            ]
          : []),
      ]
  const later = laterOptions.value
  return [...filing, ...(later.length ? [{ group: '', options: later }] : [])]
})

const laterOptions = computed(() => [
  ...(snoozable.value || inSnoozed.value || remindOnly.value
    ? [
        {
          label: laterLabel.value,
          icon: remindOnly.value ? 'lucide-bell-plus' : 'lucide-clock',
          onClick: () => (laterOpen.value = true),
          drillsIn: true,
        },
      ]
    : []),
  ...(inSnoozed.value
    ? [{ label: __('Unsnooze'), icon: 'lucide-alarm-clock-off', onClick: () => emit('unsnooze') }]
    : []),
  ...(pinnable.value
    ? [
        {
          label: pinned.value ? __('Unpin') : __('Pin to top'),
          icon: pinned.value ? 'lucide-pin-off' : 'lucide-pin',
          onClick: () => emit('setPinned', !pinned.value, pinFolder.value),
        },
      ]
    : []),
  ...(!inDrafts.value
    ? [{ label: __('Print'), icon: 'lucide-printer', onClick: () => emit('print') }]
    : []),
])

const moreActions = computed((): Action[] => [
  {
    label: __('Mark as unread (U)'),
    onClick: () => emit('setSeen', false),
    icon: 'lucide-mail',
    condition: () => !inDrafts.value,
  },
  {
    label: __('Archive (E)'),
    onClick: () => emit('archiveThread'),
    icon: 'lucide-archive',
    condition: () =>
      !inDrafts.value &&
      archivable(
        (thread ?? []).filter((mail: Mail) => mail.id),
        mailboxIds.value,
      ),
  },
  {
    label: __('Unarchive'),
    onClick: () => emit('unarchiveThread'),
    icon: 'lucide-archive-restore',
    condition: () =>
      !inDrafts.value &&
      unarchivable(
        (thread ?? []).filter((mail: Mail) => mail.id),
        mailboxIds.value,
      ),
  },
  {
    label: __('Mark as Junk (!)'),
    onClick: () => emit('setSpamStatus', true),
    icon: 'lucide-circle-alert',
    condition: () =>
      !inDrafts.value &&
      holdsReceived.value &&
      !threadMailboxes.value.some((m: string) =>
        [mailboxIds.value.junk, mailboxIds.value.drafts].includes(m),
      ),
  },
  {
    label: __('Mark as Not Junk'),
    onClick: () => emit('setSpamStatus', false),
    icon: 'lucide-circle-check',
    condition: () => threadMailboxes.value.includes(mailboxIds.value.junk),
  },
  {
    label: __('Move to Trash (Delete)'),
    onClick: () =>
      route.name === UNIFIED_THREAD_ROUTE
        ? emit('deleteThread')
        : emit('moveThread', mailboxIds.value.trash),
    icon: 'lucide-trash-2',
    condition: () => !inDrafts.value && !threadMailboxes.value.includes(mailboxIds.value.trash),
  },
  {
    label: __('Discard (Delete)'),
    onClick: () => emit('deleteThread'),
    icon: 'lucide-trash-2',
    condition: () => inDrafts.value,
  },
  {
    label: __('Delete conversation (Shift+Delete)'),
    onClick: () => emit('deleteThread'),
    icon: 'lucide-trash-2',
    condition: () => threadMailboxes.value.includes(mailboxIds.value.trash),
  },
  {
    label: isMac ? __('Print (⌘+P)') : __('Print (Ctrl+P)'),
    onClick: () => emit('print'),
    icon: 'lucide-printer',
    condition: () => !inDrafts.value && !isMobile.value,
  },
])

const visibleActions = computed(() => moreActions.value.filter((action) => action.condition()))
const hasLaterGroup = computed(
  () =>
    !isMobile.value && (pinnable.value || snoozable.value || inSnoozed.value || remindOnly.value),
)

const [DefineAction, ReuseAction] = createReusableTemplate<{ action: Action }>()
const [DefineLater, ReuseLater] = createReusableTemplate()

const showFiling = computed(() =>
  threadMailboxes.value.every((m) => ![mailboxIds.value.junk, mailboxIds.value.trash].includes(m)),
)

const fileableFolders = computed(() =>
  showFiling.value
    ? (mailboxes.value.data ?? []).filter((m) => !m.role || ['inbox', 'archive'].includes(m.role))
    : [],
)

const folderOptions = computed(() => {
  const mails = (thread ?? []).filter((mail: Mail) => mail.id)
  const ticks = folderTicks(
    [filedOf(mails)],
    fileableFolders.value.map((m) => m.id),
  )
  return fileableFolders.value.map((mailbox, i) => {
    const { ticked, removable } = ticks[i]
    const blocked = ticked === 'all' && !removable
    return {
      label: getMailboxName(mailbox),
      slots: {
        prefix: () =>
          h(Checkbox, {
            modelValue: ticked === 'all',
            indeterminate: ticked === 'some',
            disabled: blocked,
            class: 'pointer-events-none',
          }),
      },
      disabled: blocked,
      keepOpen: true,
      onClick: (event?: Event) => {
        event?.preventDefault()
        if (blocked) return
        if (ticked === 'all') emit('removeThreadFromMailbox', mailbox.id)
        else emit('addThreadToMailbox', mailbox.id)
      },
    }
  })
})

const moveToOptions = computed(() =>
  (mailboxes.value.data ?? [])
    .filter((m) => canMoveToMailbox(m.id, threadMailboxes.value, mailboxIds.value))
    .map((m) => getMailboxOption(m, 'moveThread')),
)

const getMailboxOption = (mailbox: MailboxData, emitName: 'moveThread') => ({
  label: getMailboxName(mailbox),
  icon: h(NamedIcon, { name: getIcon(mailbox), class: FOLDER_ICON_COLOR_MAP[mailbox.color!] }),
  onClick: () => emit(emitName, mailbox.id),
})

interface Action {
  label: string
  onClick: () => void
  icon: string
  condition: () => boolean
}
</script>
