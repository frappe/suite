<template>
  <PopoverRoot :open="isOpen" @update:open="updateOpen">
    <PopoverTrigger as-child>
      <slot name="trigger" />
    </PopoverTrigger>

    <PopoverPortal>
      <PopoverContent
        :side="'top'"
        :align="'center'"
        :side-offset="12"
        class="rounded-8 bg-surface-base p-3 shadow-xl max-w-sm w-full z-[70]"
        data-testid="reaction-picker"
      >
        <div class="grid grid-cols-7 gap-2">
          <button
            v-for="emoji in reactionEmojis"
            :key="emoji"
            type="button"
            class="mx-auto flex items-center justify-center size-9 rounded-6 bg-surface-gray-2 hover:bg-surface-gray-3 transition-colors text-lg"
            :aria-label="__('Send {0} reaction', [emoji])"
            :data-testid="`reaction-${emoji}`"
            @click="handleReactionSelect(emoji)"
          >
            {{ emoji }}
          </button>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'

import { translate as __ } from '@/platform/translation'

defineProps<{
  isOpen?: boolean
}>()

const emit = defineEmits<{
  select: [emoji: string]
  'update:open': [value: boolean]
}>()

const reactionEmojis = [
  '👍',
  '👎',
  '💖',
  '🎉',
  '😂',
  '👏',
  '🤔',
  '😮',
  '😢',
  '🤝',
  '✨',
  '🔥',
  '💯',
  '🙏',
]

const handleReactionSelect = (emoji: string) => {
  emit('select', emoji)
}

const updateOpen = (value: boolean) => {
  emit('update:open', value)
}
</script>
