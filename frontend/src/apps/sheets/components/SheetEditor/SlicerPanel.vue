<template>
  <div class="sn-slicer" :style="{ left: slicer.x + 'px', top: slicer.y + 'px' }">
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
  </div>
</template>

<script setup lang="ts">
import { Button, Checkbox, Dropdown } from 'frappe-ui'
import { computed } from 'vue'

import { translate as __ } from '@/platform/translation'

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
  position: fixed;
  z-index: 8400;
  width: 220px;
  background: var(--surface-elevation-2);
  border: 1px solid var(--outline-elevation-2);
  border-radius: 10px;
  box-shadow:
    0 0 1px rgba(0, 0, 0, 0.35),
    0 6px 8px -4px rgba(0, 0, 0, 0.1);
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sn-slicer-head {
  display: flex;
  align-items: center;
  gap: 6px;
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
  margin: -2px 0;
}
.sn-slicer-values {
  max-height: 220px;
  overflow-y: auto;
  border: 1px solid var(--outline-gray-2);
  border-radius: 8px;
  padding: 4px 0;
  background: var(--surface-base);
}

.sn-fp-vlinks {
  display: flex;
  align-items: center;
  gap: 2px;
}
.sn-fp-value-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  cursor: pointer;
  font-size: 13px;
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
