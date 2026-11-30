<template>
  <!-- A phone's search field, at the top of its search screen: filled and round, as the reply
       island and the compose page's fields are, with an ✕ that empties it once something is typed.
       The header is every phone screen's 56px, with no line under it, and no Back: Search is a
       tab, and the tab bar leads off it. -->
  <div class="flex h-14 shrink-0 items-center gap-2 px-4">
    <label
      class="bg-surface-gray-2 flex h-10 min-w-0 flex-1 items-center gap-3 rounded-full pl-3.5 pr-1"
    >
      <Search class="text-ink-gray-5 size-4 shrink-0" />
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
        <X class="size-4" />
      </button>
    </label>
  </div>
</template>

<script setup lang="ts">
import { Search, X } from 'lucide-vue-next'
import { useTemplateRef } from 'vue'

import { translate as __ } from '@/platform/translation'

defineProps<{
  /** What is searched, as the field's placeholder and its name: "Search mail". */
  label: string
}>()
const text = defineModel<string>({ required: true })
const emit = defineEmits<{
  /** The Search key. The keyboard goes, so the results can be seen. */
  commit: []
  /** The ✕: the field is empty, and keeps the caret for what is typed next. */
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
