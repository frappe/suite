<script setup lang="ts">
import { Button } from 'frappe-ui'
import { ref } from 'vue'

import { translate as __ } from '@/platform/translation'

const {
  title,
  retry,
  retryDisabled = false,
  variant = 'page',
} = defineProps<{
  title: string
  retry: () => Promise<unknown>
  retryDisabled?: boolean
  variant?: 'page' | 'section'
}>()

const retrying = ref(false)
async function onRetry() {
  if (retrying.value) return
  retrying.value = true
  try {
    await retry()
  } catch {
  } finally {
    retrying.value = false
  }
}
</script>

<template>
  <div
    role="alert"
    :class="
      variant === 'page'
        ? 'flex flex-col items-center gap-3 py-12 text-center'
        : 'flex items-center gap-3'
    "
  >
    <template v-if="variant === 'page'">
      <div class="rounded-full bg-surface-gray-2 p-3 text-ink-gray-5">
        <span class="lucide-cloud-off size-6" aria-hidden="true" />
      </div>
      <p class="text-base-medium text-ink-gray-8">{{ title }}</p>
    </template>
    <div v-else class="flex min-w-0 flex-1 items-start gap-3 text-p-sm text-ink-gray-6">
      <span class="flex h-[1lh] shrink-0 items-center" aria-hidden="true">
        <span class="lucide-circle-alert size-4 text-ink-red-4" />
      </span>
      <p class="min-w-0">{{ title }}</p>
    </div>
    <Button
      :size="variant === 'section' ? 'sm' : 'md'"
      :icon-left="variant === 'page' ? 'lucide-refresh-cw' : undefined"
      :label="__('Retry')"
      :loading="retrying"
      :disabled="retryDisabled"
      @click="onRetry"
    />
  </div>
</template>
