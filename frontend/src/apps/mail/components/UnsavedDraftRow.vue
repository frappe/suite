<template>
  <MailRow
    :is-selected="false"
    locked
    :hide-avatar
    :avatar-label="getSenderInitial({ from_name: user?.data.full_name }) ?? ''"
    :avatar-image="user?.data.user_image ?? undefined"
    :select-label="__('Only on this device, so it cannot be selected')"
    :datetime="new Date(draft.savedAt).toISOString()"
    :subject-placeholder="!draft.mail.subject"
    :preview-placeholder="!preview"
    :account-label
    :swipes="{ left: { icon: 'lucide-trash-2', label: __('Discard'), tone: 'red' } }"
    role="button"
    tabindex="0"
    class="focus-visible:!bg-surface-gray-1"
    @click="open"
    @keydown.enter.self="emit('reopen')"
    @swipe="emit('discard')"
  >
    <template #sender>{{ header }}</template>
    <template #badges><UnsavedBadge /></template>
    <template #subject>{{ draft.mail.subject || __('[No subject]') }}</template>
    <template #preview>{{ preview || __('— No message body —') }}</template>
    <template #trailing="{ isHovered }">
      <Tooltip v-if="isHovered && !isMobile" :text="__('Discard')">
        <Button
          variant="ghost"
          class="!size-5 !p-0"
          :aria-label="__('Discard')"
          @click.stop.prevent="emit('discard')"
        >
          <template #icon>
            <span class="lucide-trash-2 text-ink-gray-5 size-4" aria-hidden="true" />
          </template>
        </Button>
      </Tooltip>
    </template>
  </MailRow>
</template>

<script setup lang="ts">
import { Button, Tooltip } from 'frappe-ui'
import { computed, inject } from 'vue'

import MailRow from '@/apps/mail/components/MailRow.vue'
import UnsavedBadge from '@/apps/mail/components/UnsavedBadge.vue'
import type { MailRecipient, Recipient, UserResource } from '@/apps/mail/types'
import { getFormattedRecipients } from '@/apps/mail/utils'
import { useScreenSize } from '@/apps/mail/utils/composables'
import type { DraftCopy } from '@/apps/mail/utils/draftCopies'
import { previewOf } from '@/apps/mail/utils/draftsInList'
import { getSenderInitial } from '@/apps/mail/utils/participants'

const { draft } = defineProps<{
  draft: DraftCopy
  accountLabel?: string
  hideAvatar?: boolean
}>()
const emit = defineEmits<{ reopen: []; discard: [] }>()

const user = inject<UserResource>('$user')
const { isMobile } = useScreenSize()

const typed = (type: Recipient['type'], people: MailRecipient[] = []): Recipient[] =>
  people.map(({ email, display_name }) => ({ type, email, display_name: display_name ?? null }))
const recipients = computed(() => [
  ...typed('To', draft.mail.to),
  ...typed('Cc', draft.mail.cc),
  ...typed('Bcc', draft.mail.bcc),
])
const header = computed(() => getFormattedRecipients(recipients.value) || __('To:'))
const preview = computed(() => previewOf(draft.mail.html_body ?? ''))

const open = (event: MouseEvent) => {
  if (event.target instanceof Element && event.target.closest('button')) return
  emit('reopen')
}
</script>
