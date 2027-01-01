<template>
  <div role="region" :aria-label="__('Unknown sender')">
    <div
      class="border-outline-amber-3 flex items-center gap-3 rounded-6 border px-3 py-2 max-sm:flex-col max-sm:items-stretch max-sm:pb-3"
    >
      <div class="flex min-w-0 flex-1 items-start gap-3">
        <span
          class="lucide-shield-alert text-ink-amber-6 mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        <div
          class="text-p-sm text-ink-gray-8 min-w-0 flex-1 [overflow-wrap:anywhere]"
          :title="emails"
        >
          {{ __('Do you want mail from') }}
          <template v-if="senders.length === 1">
            <span class="!font-medium">{{ senders[0].email }}</span
            >?
          </template>
          <template v-else-if="senders.length === 2">
            <span class="!font-medium">{{ nameOf(senders[0]) }}</span>
            {{ __('and') }}
            <span class="!font-medium">{{ nameOf(senders[1]) }}</span
            >?
          </template>
          <template v-else>
            <span class="!font-medium">{{ nameOf(senders[0]) }}</span>
            {{ __('and {0} others', [String(senders.length - 1)]) }}?
          </template>
          <div v-if="firstTime" class="text-ink-gray-6">
            {{ __('You haven’t heard from them before.') }}
          </div>
        </div>
      </div>
      <div
        class="-mr-1 flex shrink-0 items-center gap-0.5 max-sm:mr-0 max-sm:grid max-sm:grid-cols-2 max-sm:gap-2"
      >
        <Button
          variant="ghost"
          class="!text-sm max-sm:flex-1 max-sm:bg-surface-gray-2 max-sm:active:bg-surface-gray-4"
          :class="PHONE_ACTION"
          :label="__('No')"
          @click="emit('deny')"
        />
        <div class="flex items-center max-sm:min-w-0 max-sm:flex-1">
          <Button
            variant="ghost"
            class="!text-sm max-sm:flex-1 max-sm:bg-surface-gray-2 max-sm:active:bg-surface-gray-4"
            :class="PHONE_ACTION"
            :label="__('Yes')"
            @click="emit('allow')"
          />
          <Dropdown v-if="moreAnswers.length" :options="moreAnswers" align="end">
            <Button variant="ghost" class="!px-1.5" :aria-label="__('More ways to say yes')">
              <template #icon
                ><span class="lucide-chevron-down size-4" aria-hidden="true"
              /></template>
            </Button>
          </Dropdown>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button, Dropdown } from 'frappe-ui'
import { computed } from 'vue'

import { PHONE_ACTION } from '@/platform/phone-width'

type Sender = { email: string; name?: string }

const { senders, firstTime = false } = defineProps<{ senders: Sender[]; firstTime?: boolean }>()
const emit = defineEmits<{
  allow: []
  allowOne: [email: string]
  deny: []
}>()

const nameOf = (sender: Sender) => sender.name || sender.email
const emails = computed(() => senders.map((sender) => sender.email).join(', '))

const moreAnswers = computed(() =>
  senders.length > 1
    ? senders.map((sender) => ({
        label: __('Yes to {0} only', [nameOf(sender)]),
        onClick: () => emit('allowOne', sender.email),
      }))
    : [],
)
</script>
