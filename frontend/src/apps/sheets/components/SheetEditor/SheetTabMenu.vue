<template>
  <PointMenu
    :position="{ left: menu.x + 'px', bottom: menu.bottom + 'px' }"
    :options="options"
    side="top"
    @close="emit('close')"
  />
</template>

<script setup lang="ts">
import { computed, h } from 'vue'

import { translate as __ } from '@/platform/translation'

import PointMenu from './PointMenu.vue'

const props = defineProps<{
  menu: { x: number; bottom: number }
  locked: boolean
  color: string
  canDelete: boolean
  peers?: { user: string; full_name: string }[]
  readOnly?: boolean
}>()
const emit = defineEmits<{
  rename: []
  duplicate: []
  'set-color': [color: string]
  close: []
  'toggle-protect': []
  delete: []
  'go-to': [user: string]
}>()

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
  const peerGroup = props.peers?.length
    ? [
        {
          group: '',
          hideLabel: true,
          options: props.peers.map((p) => ({
            label: __('Go to {0}', [p.full_name]),
            icon: 'lucide-user',
            onClick: () => emit('go-to', p.user),
          })),
        },
      ]
    : []
  if (props.readOnly) return peerGroup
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
    ...peerGroup,
  ]
})
</script>

<style scoped>
.sn-ctx-menu :deep(.sn-tab-dot) {
  @apply rounded-full;
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  border: 1px solid var(--outline-gray-2);
}
</style>
