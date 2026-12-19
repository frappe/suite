<template>
  <MailRow
    :is-selected
    :selectable
    :selection-mode
    :hide-avatar
    :account-label="accountLabel"
    :unread="!!unreadCount"
    :avatar-label="avatarLabel"
    :select-label="selectLabel"
    :avatar-image="latest.user_image"
    :datetime="latest.received_at"
    :subject-placeholder="!latest.subject"
    :preview-placeholder="!latest.preview"
    role="button"
    :aria-expanded="expanded"
    @click="!selectionMode && emit('toggle')"
    @set-selected="(selected: boolean) => emit('setSelected', selected)"
  >
    <template #sender>{{ sender }}</template>

    <template #badges>
      <Badge size="sm" :aria-label="__('{0} conversations', [threads.length])">
        <span class="flex items-center gap-1">
          <span class="lucide-layers-2 h-3 w-3" aria-hidden="true" />
          {{ threads.length }}
        </span>
      </Badge>
    </template>

    <template #subject>{{ latest.subject || __('[No subject]') }}</template>
    <template #preview>{{ latest.preview || __('— No message body —') }}</template>

    <template #trailing="{ isHovered }">
      <MailRowActions
        :is-hovered
        :threads
        :show-star="false"
        :drafts
        :unarchive
        @set-seen="(seen: boolean) => emit('setSeen', seen)"
        @archive="emit('archiveThreads')"
        @unarchive="emit('unarchiveThreads')"
        @trash="emit('trashThreads')"
        @delete="emit('deleteThreads')"
      />
      <span
        class="icon text-ink-gray-5"
        :class="expanded ? 'lucide-chevron-down' : 'lucide-chevron-right'"
        aria-hidden="true"
      />
    </template>
  </MailRow>
</template>

<script setup lang="ts">
import { Badge } from 'frappe-ui'
import { computed } from 'vue'

import MailRow from '@/apps/mail/components/MailRow.vue'
import MailRowActions from '@/apps/mail/components/MailRowActions.vue'
import type { Thread } from '@/apps/mail/types'
import { useOwnEmails } from '@/apps/mail/utils/composables'
import {
  threadAvatarLabel,
  threadDisplayName,
  threadParticipants,
} from '@/apps/mail/utils/participants'

const {
  threads,
  expanded,
  isSelected,
  selectable = true,
  selectionMode = false,
  hideAvatar,
  accountLabel,
  drafts = false,
} = defineProps<{
  threads: Thread[]
  expanded: boolean
  isSelected: boolean
  selectable?: boolean
  selectionMode?: boolean
  hideAvatar?: boolean
  accountLabel?: string
  drafts?: boolean
  unarchive?: boolean
}>()

const emit = defineEmits<{
  toggle: []
  setSelected: [selected: boolean]
  setSeen: [seen: boolean]
  archiveThreads: []
  unarchiveThreads: []
  trashThreads: []
  deleteThreads: []
}>()

const latest = computed(() => threads[0])

const ownEmails = useOwnEmails()
const participants = computed(() => threadParticipants(latest.value, ownEmails.value))

const sender = computed(() => threadDisplayName(participants.value, latest.value))

const avatarLabel = computed(() =>
  threadAvatarLabel(participants.value, latest.value, ownEmails.value),
)

const selectLabel = computed(() =>
  sender.value
    ? __('Select {0} conversations from {1}', [threads.length, sender.value])
    : __('Select {0} conversations', [threads.length]),
)

const unreadCount = computed(() => threads.filter((t) => !t.seen).length)
</script>
