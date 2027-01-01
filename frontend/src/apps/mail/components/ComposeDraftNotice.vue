<template>
  <div
    v-if="isGone && inline"
    ref="notice"
    role="alert"
    tabindex="-1"
    class="flex items-center gap-1 border-b py-2 pl-4 pr-2 outline-none"
  >
    <span class="text-ink-gray-8 min-w-0 flex-1 truncate text-base">
      {{ __('Changed elsewhere') }}
    </span>
    <Button variant="ghost" :label="__('Discard')" @click="emit('discard')" />
    <Button
      class="!bg-surface-gray-3 hover:!bg-surface-gray-4 !rounded-full"
      :label="__('Keep mine')"
      @click="emit('keepAsNew')"
    />
  </div>
  <div
    v-else-if="isGone"
    ref="notice"
    role="alert"
    tabindex="-1"
    class="absolute inset-0 z-30 flex flex-col items-center justify-center overflow-hidden rounded-b-[11px] p-4 text-center outline-none"
  >
    <div class="bg-surface-base absolute inset-0 opacity-85" />
    <p class="text-p-base text-ink-gray-9 relative font-medium">
      {{ __('Your changes are not saved') }}
    </p>
    <p class="text-p-sm text-ink-gray-7 relative mt-1 text-balance">
      {{ __('This draft was sent, edited or discarded elsewhere.') }}
    </p>
    <div class="relative mt-3 flex items-center gap-2">
      <Button variant="ghost" :label="__('Discard')" @click="emit('discard')" />
      <Button :label="__('Keep as new draft')" @click="emit('keepAsNew')" />
    </div>
  </div>
  <div
    ref="content"
    class="contents"
    :class="{ '*:opacity-50': isGone && inline }"
    :inert="isGone || undefined"
  >
    <slot />
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { nextTick, useTemplateRef, watch } from 'vue'

import { translate as __ } from '@/platform/translation'

const { isGone = false, inline = false } = defineProps<{ isGone?: boolean; inline?: boolean }>()
const emit = defineEmits(['keepAsNew', 'discard'])
const notice = useTemplateRef('notice')
const content = useTemplateRef('content')

watch(
  () => isGone,
  async (gone) => {
    if (!gone || !content.value?.contains(document.activeElement)) return
    await nextTick()
    notice.value?.focus()
  },
)
</script>
