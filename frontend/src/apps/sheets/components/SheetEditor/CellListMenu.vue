<template>
  <PointMenu class="sn-list-menu" :position="position" :options="items" @close="emit('close')">
    <template #item-chip="{ item }">
      <span
        class="sn-list-chip"
        :style="{ background: chipColor(item.value, rule), color: chipListInk(item.value, rule) }"
        >{{ item.label }}</span
      >
    </template>
  </PointMenu>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { translate as __ } from '@/platform/translation'

import { chipColor, chipListInk } from '../../canvas/chip-geometry'
import type { ValidationRule } from '../../engine/validation'
import PointMenu from './PointMenu.vue'

const props = defineProps<{
  x: number
  y: number
  width: number
  options: string[]
  rule: Pick<ValidationRule, 'colors' | 'options'> | null
  value: string
}>()
const emit = defineEmits<{ pick: [value: string]; edit: []; close: [] }>()

const position = computed(() => ({ left: `${props.x}px`, top: `${props.y}px` }))
const minWidth = computed(() => `${Math.max(140, props.width)}px`)

function picked(isOn: boolean) {
  return isOn ? { selected: true, icon: 'lucide-check' } : { selected: false }
}

const items = computed(() => [
  {
    group: 'options',
    hideLabel: true,
    options: props.options.map((opt) => ({
      label: opt,
      value: opt,
      slot: 'chip',
      ...picked(opt === props.value),
      onClick: () => emit('pick', opt),
    })),
  },
  ...(props.value
    ? [
        {
          group: 'clear',
          hideLabel: true,
          options: [{ label: __('Clear'), icon: 'lucide-x', onClick: () => emit('pick', '') }],
        },
      ]
    : []),
  {
    group: 'edit',
    hideLabel: true,
    options: [{ label: __('Edit options'), icon: 'lucide-pencil', onClick: () => emit('edit') }],
  },
])
</script>

<style scoped>
.sn-list-menu :deep([data-slot='content']) {
  min-width: v-bind(minWidth);
  max-height: 280px;
}
.sn-list-chip {
  @apply rounded-full;
  max-width: 200px;
  padding: 2px 10px;
  color: var(--ink-gray-9);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
