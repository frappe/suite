<template>
  <div class="flex h-14 shrink-0 items-center gap-2 px-4">
    <label
      class="bg-surface-gray-2 flex h-10 min-w-0 flex-1 items-center gap-3 rounded-full pl-3.5 pr-1"
    >
      <span class="lucide-search text-ink-gray-5 size-4 shrink-0" aria-hidden="true" />
      <input
        ref="field"
        v-model="text"
        type="search"
        enterkeyhint="search"
        autocomplete="off"
        :placeholder="label"
        :aria-label="label"
        class="text-ink-gray-8 placeholder-ink-gray-4 min-w-0 flex-1 border-none bg-transparent p-0 text-lg focus:ring-0 [&::-webkit-search-cancel-button]:hidden"
        @keydown.enter.prevent="commit"
      />
      <button
        v-if="text"
        type="button"
        :aria-label="__('Clear')"
        class="text-ink-gray-5 active:bg-surface-gray-3 flex size-8 shrink-0 items-center justify-center rounded-full"
        @mousedown.prevent
        @click="clear"
      >
        <span class="lucide-x size-4" aria-hidden="true" />
      </button>
    </label>
  </div>
</template>

<script setup lang="ts">
import { useTemplateRef } from 'vue'

import { translate as __ } from '@/platform/translation'

defineProps<{
  label: string
}>()
const text = defineModel<string>({ required: true })
const emit = defineEmits<{
  commit: []
  clear: []
}>()

const field = useTemplateRef<HTMLInputElement>('field')
const commit = () => {
  field.value?.blur()
  emit('commit')
}
const clear = () => {
  text.value = ''
  emit('clear')
  field.value?.focus()
}
defineExpose({ focus: () => field.value?.focus() })
</script>
