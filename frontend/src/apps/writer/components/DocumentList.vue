<template>
  <div>
    <div class="w-60 rounded-6 bg-surface-base p-1 text-base shadow-lg max-h-64 overflow-y-auto">
      <div v-if="!items.length && !loading" class="text-center text-ink-gray-6 text-sm py-2">
        {{ __('No documents found') }}
      </div>
      <button
        v-for="(item, index) in items"
        :key="index"
        class="flex flex-col items-start gap-0.5"
        :class="[
          index === selectedIndex ? 'bg-surface-gray-2' : '',
          'w-full whitespace-nowrap rounded-4 px-2 py-2 text-sm text-ink-gray-8',
        ]"
        @click="selectItem(index)"
        @mouseover="selectedIndex = index"
      >
        <div class="truncate max-w-56">
          {{ item.file_name }}
        </div>
        <div class="text-xs text-ink-gray-6">
          {{ __('Edited {0}', [item.relativeModified ?? '']) }}
        </div>
      </button>
      <span v-if="loading" class="text-xs text-ink-gray-5 p-1">{{ __('Loading…') }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'

import { translate as __ } from '@/platform/translation/translate'

interface DocumentListItem {
  name: string
  file_name?: string
  relativeModified?: string
  [key: string]: unknown
}

interface DocumentListEditor {
  commands: {
    embedDocument: (item: DocumentListItem) => void
  }
}

const props = defineProps<{
  items: DocumentListItem[]
  editor: DocumentListEditor
  loading?: boolean
}>()

const selectedIndex = ref(0)

watch(
  () => props.items,
  () => {
    selectedIndex.value = 0
  },
)

function upHandler() {
  selectedIndex.value = (selectedIndex.value + props.items.length - 1) % props.items.length
}

function downHandler() {
  selectedIndex.value = (selectedIndex.value + 1) % props.items.length
}

function selectItem(index: number) {
  const item = props.items[index]
  if (item) {
    props.editor.commands.embedDocument(item)
  }
}

function enterHandler() {
  selectItem(selectedIndex.value)
}

function onKeyDown({ event }: { event: KeyboardEvent }) {
  if (event.key === 'ArrowUp') {
    upHandler()
    return true
  }
  if (event.key === 'ArrowDown') {
    downHandler()
    return true
  }
  if (event.key === 'Enter') {
    enterHandler()
    return true
  }
  return false
}

defineExpose({ onKeyDown })
</script>

<style>
.item {
  display: block;
  margin: 0;
  width: 100%;
  text-align: left;
  background: transparent;
  border-radius: 0.4rem;
  border: 1px solid transparent;
  padding: 0.2rem 0.4rem;
}
.item.is-selected {
  border-color: #000;
}
</style>
