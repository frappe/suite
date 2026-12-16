<template>
  <div :class="{ 'bg-surface-base sticky bottom-0 z-20': isMobile }">
    <div class="flex items-center gap-2 overflow-hidden pt-2.5" :class="{ 'pb-2.5': isMobile }">
      <div v-if="!isMobile" class="flex shrink-0 items-center">
        <Button
          variant="solid"
          :label="__('Send')"
          :tooltip="__('Send ({0}+Enter)', [modifier])"
          :disabled="isRecipientsEmpty || isUploading"
          :loading="isSending"
          class="!rounded-r-none !pr-2"
          @click="emit('sendMail')"
        />
        <Dropdown :options="sendOptions">
          <Button
            variant="solid"
            :aria-label="__('Schedule send')"
            :tooltip="__('Schedule send ({0}+Shift+Enter)', [modifier])"
            :disabled="isRecipientsEmpty || isUploading"
            class="!rounded-l-none border-l border-white/20 dark:border-black/20"
          >
            <template #icon>
              <span class="lucide-chevron-down h-4 w-4" aria-hidden="true" />
            </template>
          </Button>
        </Dropdown>
      </div>
      <template v-if="!isMobile">
        <ComposeReminderButton
          :remind-at
          @remind="(at: string) => emit('remind', at)"
          @clear="emit('clearRemind')"
        />
        <div class="h-4 w-0.5 shrink-0 border-l" />
      </template>
      <div class="flex min-w-0 items-center gap-1 overflow-x-auto" :class="{ 'px-3': isMobile }">
        <EditorFixedMenu :items="menu" class="shrink-0" />
        <EmojiPicker v-if="!isMobile" @select="emit('appendEmoji', $event)">
          <Button
            variant="ghost"
            class="max-h-6 max-w-6"
            :tooltip="__('Insert emoji')"
            :aria-label="__('Insert emoji')"
          >
            <template #icon>
              <span class="lucide-laugh text-ink-gray-8 h-4 w-4" aria-hidden="true" />
            </template>
          </Button>
        </EmojiPicker>
        <ComposeAttachMenu
          @select-files="(files: File[]) => emit('selectFiles', files)"
          @attach-from-drive="emit('attachFromDrive')"
        >
          <Button
            variant="ghost"
            class="max-h-6 max-w-6"
            :tooltip="__('Attach')"
            :aria-label="__('Attach')"
          >
            <template #icon>
              <span class="lucide-paperclip text-ink-gray-8 h-4 w-4" aria-hidden="true" />
            </template>
          </Button>
        </ComposeAttachMenu>
      </div>

      <Button
        v-if="saveFailed"
        variant="ghost"
        theme="red"
        class="ml-auto shrink-0"
        :label="__('Not saved · Retry')"
        @click="emit('retrySave')"
      />
      <Button
        v-if="!isMobile"
        variant="ghost"
        class="shrink-0"
        :class="{ 'ml-auto': !saveFailed }"
        :aria-label="__('Discard')"
        :tooltip="__('Discard ({0}+D)', [modifier])"
        @click="emit('discardMail')"
      >
        <template #icon><span class="lucide-trash-2 size-4" aria-hidden="true" /></template>
      </Button>
    </div>
  </div>
</template>
<script setup lang="ts">
import { Button, Dropdown } from 'frappe-ui'
import { EditorFixedMenu } from 'frappe-ui/editor'
import { computed, watch } from 'vue'

import ComposeAttachMenu from '@/apps/mail/components/ComposeAttachMenu.vue'
import ComposeReminderButton from '@/apps/mail/components/ComposeReminderButton.vue'
import { isMac } from '@/apps/mail/utils'
import { useScreenSize } from '@/apps/mail/utils/composables'
import { useEditorMenu } from '@/apps/mail/utils/editorMenu'
import EmojiPicker from '@/platform/emoji-picker/EmojiPicker.vue'
import { prepareEmojiPicker } from '@/platform/emoji-picker/prepareEmojiPicker'

const { isRecipientsEmpty, isUploading, isSending, saveFailed, remindAt } = defineProps<{
  isRecipientsEmpty: boolean
  isUploading?: boolean
  isSending?: boolean
  saveFailed?: boolean
  remindAt?: string
}>()

const emit = defineEmits([
  'appendEmoji',
  'selectFiles',
  'attachFromDrive',
  'discardMail',
  'sendMail',
  'scheduleSend',
  'remind',
  'clearRemind',
  'retrySave',
])

const modifier = computed(() => (isMac ? '⌘' : 'Ctrl'))

const sendOptions = [
  {
    label: __('Schedule send'),
    icon: 'lucide-calendar-clock',
    onClick: () => emit('scheduleSend'),
  },
]

const { isMobile } = useScreenSize()
watch(
  isMobile,
  (mobile) => {
    if (!mobile) void prepareEmojiPicker()
  },
  { immediate: true },
)
const menu = useEditorMenu(() => true)
</script>
