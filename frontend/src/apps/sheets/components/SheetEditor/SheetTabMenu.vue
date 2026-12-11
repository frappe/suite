<template>
  <div ref="host" class="sn-ctx-menu" :style="{ left: menu.x + 'px', bottom: menu.bottom + 'px' }">
    <Dropdown
      v-if="host"
      v-model:open="open"
      :options="options"
      :portal-to="host"
      side="top"
      :offset="0"
    >
      <span class="sn-ctx-anchor" aria-hidden="true" />
    </Dropdown>
  </div>
</template>

<script setup lang="ts">
import { Dropdown } from 'frappe-ui'
import { computed, h, ref, watch } from 'vue'

import { translate as __ } from '@/platform/translation'

const props = defineProps<{
  menu: { x: number; bottom: number }
  locked: boolean
  color: string
  canDelete: boolean
}>()
const emit = defineEmits<{
  rename: []
  duplicate: []
  'set-color': [color: string]
  close: []
  'toggle-protect': []
  delete: []
}>()

const host = ref<HTMLElement | null>(null)
const open = ref(true)
watch(open, (isOpen) => {
  if (!isOpen) emit('close')
})

const TAB_COLOURS: [string, string][] = [
  [__('Red'), '#ef4444'],
  [__('Orange'), '#f97316'],
  [__('Yellow'), '#eab308'],
  [__('Green'), '#22c55e'],
  [__('Teal'), '#14b8a6'],
  [__('Blue'), '#3b82f6'],
  [__('Purple'), '#a855f7'],
  [__('Pink'), '#ec4899'],
  [__('Gray'), '#6b7280'],
]

const dot = (colour: string) => () =>
  h('span', {
    class: 'sn-tab-dot',
    style: colour ? { background: colour } : undefined,
    'aria-hidden': 'true',
  })

const options = computed(() => {
  const current = props.color.toLowerCase()
  const colourItem = (label: string, colour: string) => ({
    label,
    selected: current === colour,
    slots: { prefix: dot(colour) },
    onClick: () => emit('set-color', colour),
  })
  return [
    {
      group: '',
      hideLabel: true,
      options: [
        { label: __('Rename'), icon: 'lucide-edit-2', onClick: () => emit('rename') },
        { label: __('Duplicate'), icon: 'lucide-copy', onClick: () => emit('duplicate') },
        {
          label: __('Tab colour'),
          icon: 'lucide-palette',
          submenu: [
            colourItem(__('No colour'), ''),
            ...TAB_COLOURS.map(([label, colour]) => colourItem(label, colour)),
          ],
        },
        {
          label: props.locked ? __('Unprotect sheet') : __('Protect sheet'),
          icon: props.locked ? 'lucide-unlock' : 'lucide-lock',
          onClick: () => emit('toggle-protect'),
        },
      ],
    },
    {
      group: '',
      hideLabel: true,
      options: [
        {
          label: __('Delete'),
          icon: 'lucide-trash-2',
          theme: 'red' as const,
          disabled: !props.canDelete,
          onClick: () => emit('delete'),
        },
      ],
    },
  ]
})
</script>

<style scoped>
.sn-ctx-menu {
  position: fixed;
  z-index: 9000;
  width: 0;
  height: 0;
}
.sn-ctx-anchor {
  display: block;
  width: 1px;
  height: 1px;
}
.sn-ctx-menu :deep(.sn-tab-dot) {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  border-radius: 9999px;
  border: 1px solid var(--outline-gray-2);
}
</style>
