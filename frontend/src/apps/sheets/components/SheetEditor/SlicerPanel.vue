<template>
  <FloatingPanel class="sn-slicer" :style="{ left: slicer.x + 'px', top: slicer.y + 'px' }">
    <div class="sn-slicer-head" @mousedown="emit('drag-start', $event)">
      <Dropdown :options="slicerColMenu" class="sn-slicer-colsel">
        <template #default="{ open }">
          <Button
            :variant="open ? 'subtle' : 'ghost'"
            size="sm"
            icon-right="lucide-chevron-down"
            :label="slicer.label"
            :tooltip="__('Filter column')"
            @mousedown.stop
            @click.stop
          />
        </template>
      </Dropdown>
      <Button
        :aria-label="__('Remove slicer')"
        variant="ghost"
        size="sm"
        icon="lucide-x"
        :tooltip="__('Remove slicer')"
        @mousedown.stop
        @click="emit('remove')"
      />
    </div>
    <div class="sn-fp-vlinks sn-slicer-actions" @mousedown.stop>
      <Button variant="ghost" size="sm" :label="__('Select all')" @click="emit('select-all')" />
      <Button variant="ghost" size="sm" :label="__('Clear')" @click="emit('clear')" />
    </div>
    <div class="sn-slicer-values">
      <div
        v-for="row in slicer.rows"
        :key="'v:' + row.v"
        class="sn-fp-value-row"
        @click="emit('toggle', row.v)"
      >
        <Checkbox
          :model-value="row.checked"
          :aria-label="row.v === '' ? __('(Blanks)') : row.v"
          @update:model-value="emit('toggle', row.v)"
          @click.stop
        />
        <span class="sn-fp-value-text">{{ row.v === '' ? __('(Blanks)') : row.v }}</span>
      </div>
    </div>
  </FloatingPanel>
</template>

<script setup lang="ts">
import { Button, Checkbox, Dropdown } from 'frappe-ui'
import { computed } from 'vue'

import FloatingPanel from './FloatingPanel.vue'

type Slicer = {
  id: number
  col: number
  x: number
  y: number
  label: string
  options: { label: string; value: number }[]
  rows: { v: string; checked: boolean }[]
}

const props = defineProps<{ slicer: Slicer }>()
const emit = defineEmits<{
  'drag-start': [e: MouseEvent]
  'change-col': [col: number]
  remove: []
  'select-all': []
  clear: []
  toggle: [v: string]
}>()

const slicerColMenu = computed(() =>
  props.slicer.options.map((o) => ({
    label: o.label,
    icon: o.value === props.slicer.col ? 'check' : null,
    onClick: () => emit('change-col', o.value),
  })),
)
</script>

<style scoped>
.sn-slicer {
  @apply p-2.5 gap-2;
  width: 220px;
  display: flex;
  flex-direction: column;
}
.sn-slicer-head {
  @apply gap-1.5;
  display: flex;
  align-items: center;
  cursor: move;
  user-select: none;
}
.sn-slicer-colsel {
  flex: 1 1 auto;
  min-width: 0;
}
.sn-slicer-colsel :deep(button) {
  width: 100%;
  justify-content: space-between;
  font-weight: 600;
}
.sn-slicer-colsel :deep(button > span) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sn-slicer-actions {
  @apply -my-0.5;
}
.sn-slicer-values {
  @apply rounded-4 py-1;
  max-height: 220px;
  overflow-y: auto;
  border: 1px solid var(--outline-gray-2);
  background: var(--surface-base);
}

.sn-fp-vlinks {
  @apply gap-0.5;
  display: flex;
  align-items: center;
}
.sn-fp-value-row {
  @apply text-sm gap-2;
  display: flex;
  align-items: center;
  padding: 5px 10px;
  cursor: pointer;
  letter-spacing: 0.01em;
  color: var(--ink-gray-8);
}
.sn-fp-value-row:hover {
  background: var(--surface-gray-2);
}
.sn-fp-value-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
