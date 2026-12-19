<template>
  <div
    role="button"
    tabindex="0"
    class="flex cursor-pointer flex-col"
    :aria-label="__('Edit draft')"
    @click="emit('open')"
    @keydown.enter.self="emit('open')"
  >
    <div class="flex items-start gap-3 pb-4">
      <Avatar :label="sender" :image="mail.user_image" size="2xl" />
      <div class="flex min-w-0 flex-1 flex-col text-sm">
        <div class="-mr-2 flex h-6 items-center gap-2">
          <span class="min-w-0 truncate text-[15px] !font-semibold">
            {{ sender }}
          </span>
          <DraftBadge class="shrink-0" />
          <div class="ml-auto flex shrink-0" @click.stop>
            <AdaptiveDropdown :options align="end">
              <Button variant="ghost" class="touch-target !size-8" :aria-label="__('More')">
                <template #icon>
                  <span class="lucide-ellipsis text-ink-gray-5 icon !size-4.5" aria-hidden="true" />
                </template>
              </Button>
            </AdaptiveDropdown>
          </div>
        </div>
        <span v-if="to" class="h-4 truncate leading-4">{{ to }}</span>
        <div class="mt-1 flex h-5 items-center">
          <MailDate :datetime="mail.received_at" />
        </div>
      </div>
    </div>
    <p
      class="line-clamp-3 whitespace-pre-line text-base"
      :class="written ? 'text-ink-gray-8' : 'text-ink-gray-4'"
    >
      {{ written || __('Nothing written yet') }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { Avatar, Button } from 'frappe-ui'
import { computed } from 'vue'

import DraftBadge from '@/apps/mail/components/DraftBadge.vue'
import MailDate from '@/apps/mail/components/MailDate.vue'
import type { Mail } from '@/apps/mail/types'
import { writtenText } from '@/apps/mail/utils/draftText'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { translate as __ } from '@/platform/translation'

const { mail, body, signature } = defineProps<{
  mail: Mail
  body?: string
  sender: string
  to: string
  signature?: string
}>()
const emit = defineEmits<{ open: []; discard: [] }>()

const written = computed(() => writtenText(body, signature))
const options = [
  { label: __('Edit draft'), icon: 'lucide-square-pen', onClick: () => emit('open') },
  {
    label: __('Discard'),
    icon: 'lucide-trash-2',
    theme: 'red' as const,
    onClick: () => emit('discard'),
  },
]
</script>
