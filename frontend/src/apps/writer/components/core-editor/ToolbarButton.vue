<template>
  <Tooltip :side>
    <template #content>
      {{ label }}<span v-if="shortcut" class="ms-2 opacity-60">{{ formatShortcut(shortcut) }}</span>
      <p v-if="description" class="max-w-56 opacity-60">{{ description }}</p>
    </template>
    <button
      type="button"
      :class="
        $slots.default || menu ? ['writer-select', compact && 'writer-select-compact'] : toolClass
      "
      :aria-label="label"
      :aria-keyshortcuts="shortcut && formatShortcut(shortcut, false).replace('Ctrl', 'Control')"
      :aria-pressed="pressed"
      :disabled
      v-bind="$attrs"
    >
      <slot>
        <span :class="[icon, compact ? 'size-3.5' : 'size-4']" aria-hidden="true" />
      </slot>
      <span v-if="menu" class="lucide-chevron-down size-3.5" aria-hidden="true" />
    </button>
  </Tooltip>
</template>

<script setup lang="ts">
import { Tooltip } from 'frappe-ui'
import { computed } from 'vue'

import { formatShortcut } from './formatting'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    label: string
    description?: string
    icon?: string
    shortcut?: string
    pressed?: boolean
    disabled?: boolean
    compact?: boolean
    menu?: boolean
    side?: 'top' | 'bottom'
  }>(),
  { description: undefined, icon: undefined, shortcut: undefined, pressed: undefined, side: 'top' },
)

const toolClass = computed(() => ['writer-tool', props.compact ? 'size-6' : 'size-7'])
</script>
