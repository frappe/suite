<template>
  <input
    ref="field"
    v-model="title"
    type="text"
    class="h-9 w-full rounded-4 border border-transparent bg-transparent px-3.5 py-0 text-xl font-medium text-ink-gray-8 placeholder-ink-gray-4 transition-colors hover:bg-surface-gray-2 focus:border-outline-gray-4 focus:bg-surface-base focus:shadow-sm focus:ring-0 focus-visible:outline-none"
    :aria-label="label"
    :placeholder="placeholder"
  />
</template>

<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'

const { autofocus } = defineProps<{ label: string; placeholder: string; autofocus?: boolean }>()
const title = defineModel<string>({ required: true })

const field = useTemplateRef('field')
onMounted(() => {
  if (autofocus) field.value?.focus()
})
</script>
