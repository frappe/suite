<template>
  <div
    class="border-outline-amber-3 border flex items-start gap-3 rounded-6 px-3 py-2"
    role="note"
    :aria-label="__('First-time sender')"
  >
    <span class="text-p-sm flex h-[1lh] shrink-0 items-center">
      <span class="lucide-shield-alert text-ink-amber-6 size-4" aria-hidden="true" />
    </span>
    <div class="text-p-sm text-ink-gray-8 min-w-0 flex-1 [overflow-wrap:anywhere]">
      {{ __('You haven’t heard from') }}
      <WrappingAddress class="!font-medium" :email />
      {{ __('before.') }}
    </div>
  </div>
</template>

<script setup lang="ts">
import WrappingAddress from '@/apps/mail/components/WrappingAddress.vue'

defineProps<{ email: string }>()
</script>
