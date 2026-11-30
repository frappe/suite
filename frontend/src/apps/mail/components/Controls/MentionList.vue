<template>
  <div>
    <div
      v-if="items.length"
      class="bg-surface-base max-h-64 max-w-[calc(100vw-1rem)] min-w-56 overflow-y-auto rounded-6 p-1 shadow-lg"
    >
      <ItemListRow
        v-for="(item, index) in items"
        :key="item.email"
        :ref="(el) => setItemRef(el, index)"
        as="button"
        class="text-left"
        :selected="index === selectedIndex"
        @mousedown.prevent="selectItem(index)"
        @mouseover="selectedIndex = index"
      >
        <template #prefix>
          <Avatar :image="item.image" :label="item.display_name || item.email" size="lg" />
        </template>
        <template #label>
          <ContactOption :contact="item" />
        </template>
      </ItemListRow>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Avatar, ItemListRow } from 'frappe-ui'
import { nextTick, onBeforeUpdate, ref, watch, type ComponentPublicInstance } from 'vue'

import ContactOption from '@/apps/mail/components/Controls/ContactOption.vue'
import type { MentionCandidate } from '@/apps/mail/utils/mentionSuggestion'

const props = defineProps<{
  items: MentionCandidate[]
  command: (item: MentionCandidate) => void
}>()

const selectedIndex = ref(0)
const itemRefs = ref<(HTMLElement | null)[]>([])

onBeforeUpdate(() => (itemRefs.value = []))

const setItemRef = (el: Element | ComponentPublicInstance | null, index: number) => {
  const element = el instanceof Element ? el : el?.$el
  itemRefs.value[index] = element instanceof HTMLElement ? element : null
}

const selectItem = (index: number) => {
  const item = props.items[index]
  if (item) props.command(item)
}

const move = (by: number) => {
  const count = props.items.length
  selectedIndex.value = (selectedIndex.value + by + count) % count
  nextTick(() => itemRefs.value[selectedIndex.value]?.scrollIntoView({ block: 'nearest' }))
}

const onKeyDown = ({ event }: { event: KeyboardEvent }) => {
  if (!props.items.length) return false

  if (event.key === 'ArrowUp') return (move(-1), true)
  if (event.key === 'ArrowDown') return (move(1), true)
  if (event.key === 'Enter') return (selectItem(selectedIndex.value), true)

  return false
}

watch(
  () => props.items,
  () => (selectedIndex.value = 0),
)

defineExpose({ onKeyDown })
</script>
