<template>
  <div v-for="(place, i) in rows" :key="i" class="flex h-9 items-center gap-3">
    <span
      :class="[i === 0 && 'lucide-map-pin', 'size-4 shrink-0 text-ink-gray-5']"
      aria-hidden="true"
    />
    <TextInput
      :model-value="place"
      variant="ghost"
      :aria-label="__('Location {0}', [i + 1])"
      :placeholder="i ? __('Add another location') : __('Add location')"
      class="group/field -ms-2 min-w-0 flex-1 [&:hover_input]:bg-surface-gray-2 [&_input:focus]:bg-surface-gray-2 [&_input]:text-base"
      @update:model-value="(value: string | number) => set(i, String(value))"
      @blur="tidy"
    >
      <!-- Inside the field, so every field runs the full width; nudged into the column of the guest
           ✕s and the chevron above. Hovering darkens the mark only. -->
      <template v-if="place" #suffix>
        <button
          type="button"
          :aria-label="__('Remove location')"
          class="-me-1 flex size-6 items-center justify-center rounded-3 text-ink-gray-5 opacity-0 transition-colors hover:text-ink-gray-8 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3 group-focus-within/field:opacity-100 group-hover/field:opacity-100 [@media(hover:none)]:opacity-100"
          @click="remove(i)"
        >
          <span class="lucide-x size-4" aria-hidden="true" />
        </button>
      </template>
    </TextInput>
  </div>
</template>

<script setup lang="ts">
import { TextInput } from 'frappe-ui'
import { computed } from 'vue'

import { translate as __ } from '@/platform/translation'

// Up to three places: a room, an address or a link each. Each is a row of its own, and there is
// always one empty row to type the next place into. Empty ones are dropped on save.
const locations = defineModel<string[]>({ required: true })

const MOST = 3
const rows = computed(() => {
  const list = locations.value
  return list.length < MOST && (!list.length || list[list.length - 1]) ? [...list, ''] : list
})
const set = (at: number, value: string) => {
  const list = [...rows.value]
  list[at] = value
  locations.value = list
}
const remove = (at: number) => (locations.value = locations.value.filter((_, i) => i !== at))
// Leaving a row that was emptied drops it, so the list closes up.
const tidy = () => {
  const list = locations.value
  const kept = list.filter((place, i) => place.trim() || i === list.length - 1)
  if (kept.length !== list.length) locations.value = kept
}
</script>
