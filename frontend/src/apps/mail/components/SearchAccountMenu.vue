<template>
  <AdaptiveDropdown v-if="hasMultipleAccounts" :options="options" :title="__('Search in')">
    <Button
      :size="size"
      :variant="size === 'md' ? 'outline' : 'subtle'"
      class="max-w-56 shrink-0 rounded-4"
      :class="{ 'text-sm': size === 'sm' }"
      :label="label"
      :aria-label="__('Searching {0}', [label])"
    >
      <template #suffix>
        <span class="lucide-chevron-down text-ink-gray-5 size-4 shrink-0" aria-hidden="true" />
      </template>
    </Button>
  </AdaptiveDropdown>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'

import { useSearchAccount } from '@/apps/mail/composables/useSearchAccount'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { translate as __ } from '@/platform/translation'

const { size = 'sm' } = defineProps<{ size?: 'sm' | 'md' }>()

const { hasMultipleAccounts, label, options } = useSearchAccount()
</script>
