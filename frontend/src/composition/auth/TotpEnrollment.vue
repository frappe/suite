<template>
  <div class="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
    <div class="shrink-0 rounded-6 border border-outline-gray-2 bg-white p-2">
      <img
        :src="challenge.qr_svg_data_uri"
        :alt="__('QR code for your authenticator app')"
        class="size-36"
        draggable="false"
      />
    </div>
    <ol class="flex min-w-0 flex-1 flex-col gap-3 text-p-base text-ink-gray-7">
      <li class="flex gap-2.5">
        <span
          class="mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-gray-2 text-xs-medium text-ink-gray-7"
          >1</span
        >
        <span>{{ __('Open your authenticator app and scan this QR code.') }}</span>
      </li>
      <li class="flex gap-2.5">
        <span
          class="mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-gray-2 text-xs-medium text-ink-gray-7"
          >2</span
        >
        <span class="flex min-w-0 flex-1 flex-col gap-1.5">
          <span>{{ __('Can’t scan? Enter this key instead.') }}</span>
          <span class="flex min-w-0 items-center gap-1 rounded-4 bg-surface-gray-2 py-0.5 pl-2">
            <code class="min-w-0 flex-1 select-all break-all font-mono text-sm text-ink-gray-8">{{
              challenge.secret
            }}</code>
            <Button
              variant="ghost"
              size="sm"
              icon="lucide-copy"
              :label="__('Copy setup key')"
              @click="copySecret"
            />
          </span>
        </span>
      </li>
      <li class="flex gap-2.5">
        <span
          class="mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-gray-2 text-xs-medium text-ink-gray-7"
          >3</span
        >
        <span>{{ __('Enter the six-digit code the app shows.') }}</span>
      </li>
    </ol>
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'

import { toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

const { challenge } = defineProps<{
  challenge: { secret: string; qr_svg_data_uri: string }
}>()

async function copySecret() {
  if (typeof navigator === 'undefined' || !navigator.clipboard) return
  await navigator.clipboard.writeText(challenge.secret)
  toast.success(__('Setup key copied'))
}
</script>
