<template>
  <div
    class="group flex w-full items-center gap-2"
    :class="{ 'cursor-pointer': !focused }"
    @click="input?.focus()"
  >
    <div class="grid min-w-0 max-w-full">
      <span
        aria-hidden="true"
        class="invisible col-start-1 row-start-1 overflow-hidden whitespace-pre text-xl font-semibold tracking-tight"
        >{{ title || placeholder }}</span
      >
      <input
        ref="input"
        v-model="title"
        size="1"
        :autofocus
        :placeholder
        class="col-start-1 row-start-1 w-full border-none bg-transparent p-0 text-xl font-semibold tracking-tight text-ink-gray-8 decoration-[--ink-gray-4] decoration-dotted underline-offset-4 outline-none placeholder:text-ink-gray-4 focus:ring-0"
        :class="{ 'cursor-pointer group-hover:underline': !focused }"
        @focus="focused = true"
        @blur="focused = false"
      />
    </div>
    <button
      v-if="title && !focused"
      class="shrink-0 cursor-pointer text-ink-gray-4"
      :title="__('Edit title')"
    >
      <Pencil class="icon size-4" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { Pencil } from 'lucide-vue-next'
import { ref, useTemplateRef } from 'vue'

import { translate as __ } from '@/platform/translation'

const title = defineModel<string | undefined>()
const { placeholder, autofocus = false } = defineProps<{
  placeholder: string
  autofocus?: boolean
}>()

const input = useTemplateRef<HTMLInputElement>('input')
const focused = ref(false)

defineExpose({
  focusAndSelect: () => {
    input.value?.focus()
    input.value?.select()
  },
})
</script>
