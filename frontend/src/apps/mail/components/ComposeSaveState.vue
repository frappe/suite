<template>
  <span
    class="flex items-center"
    :class="asTitle ? 'min-w-0 text-lg font-medium' : 'shrink-0 text-sm'"
    role="status"
  >
    <template v-if="state.isFailing && state.status !== 'gone'">
      <Tooltip v-if="refusal === undefined" :text="details" :disabled="!details">
        <span
          class="truncate"
          :class="
            !state.isCopyKept ? 'text-ink-red-6' : asTitle ? 'text-ink-gray-8' : 'text-ink-gray-6'
          "
        >
          {{ waitingText }}
        </span>
      </Tooltip>
      <ComposeRefusal v-else :reason="refusal" />
    </template>
  </span>
</template>

<script setup lang="ts">
import { Tooltip } from 'frappe-ui'
import { computed } from 'vue'

import ComposeRefusal from '@/apps/mail/components/ComposeRefusal.vue'
import type { SaveState } from '@/apps/mail/composables/useComposeMail'
import { formatMessageTime } from '@/apps/mail/utils/datetime'
import { translate as __ } from '@/platform/translation'

const {
  state,
  brief = false,
  asTitle = false,
} = defineProps<{
  state: SaveState
  brief?: boolean
  asTitle?: boolean
}>()

const refusal = computed(() =>
  state.failure?.kind === 'refused' ? state.failure.message : undefined,
)
const saysKept = computed(() => state.isCopyKept && !brief)
const problem = computed(() => {
  const { failure } = state
  if (failure?.kind === 'offline') return __('Offline')
  if (failure?.kind !== 'unavailable') return __('Not saved')
  if (failure.cause === 'server') return __('Server down')
  return failure.cause === 'connection' ? __('No connection') : __('Not saved')
})
const waitingText = computed(() => {
  if (saysKept.value && asTitle) return __('{0} · On this device', [problem.value])
  if (saysKept.value) return __('{0} · Kept on this device', [problem.value])
  if (state.isCopyKept || problem.value === __('Not saved')) return problem.value
  return __('{0} · Not saved', [problem.value])
})
const lastSave = computed(() => {
  if (state.lastSavedAt) return __('Last saved {0}', [formatMessageTime(state.lastSavedAt)])
  return saysKept.value && !state.isInDrafts ? __('Not saved to Drafts yet') : ''
})
const details = computed(() =>
  [state.isCopyKept && brief && __('Kept on this device'), lastSave.value]
    .filter(Boolean)
    .join(' · '),
)
</script>
