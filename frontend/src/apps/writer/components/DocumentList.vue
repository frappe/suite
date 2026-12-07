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
        <div class="text-xs text-ink-gray-6">{{ __('Edited {0}', [item.relativeModified]) }}</div>
      </button>
      <span v-if="loading" class="text-xs text-ink-gray-5 p-1">{{ __('Loading…') }}</span>
    </div>
  </div>
</template>

<script>
import { translate as __ } from '@/platform/translation/translate'

export default {
  props: {
    items: {
      type: Array,
      required: true,
    },
    editor: {
      type: Object,
      required: true,
    },
    loading: Boolean,
  },
  data() {
    return {
      selectedIndex: 0,
    }
  },
  watch: {
    items() {
      this.selectedIndex = 0
    },
  },
  methods: {
    __,
    onKeyDown({ event }) {
      if (event.key === 'ArrowUp') {
        this.upHandler()
        return true
      }
      if (event.key === 'ArrowDown') {
        this.downHandler()
        return true
      }
      if (event.key === 'Enter') {
        this.enterHandler()
        return true
      }
      return false
    },
    upHandler() {
      this.selectedIndex = (this.selectedIndex + this.items.length - 1) % this.items.length
    },
    downHandler() {
      this.selectedIndex = (this.selectedIndex + 1) % this.items.length
    },
    enterHandler() {
      this.selectItem(this.selectedIndex)
    },
    selectItem(index) {
      const item = this.items[index]
      if (item) {
        this.editor.commands.embedDocument(item)
      }
    },
  },
}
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
