<template>
  <div :class="rowClasses">
    <span v-if="label" :class="labelClasses">{{ label }}</span>
    <div class="flex items-center gap-1">
      <Tooltip v-for="option in options" :key="option.value" :text="option.label" :hover-delay="0">
        <button
          type="button"
          :class="getButtonClasses(option)"
          :disabled="option.disabled"
          @click="emit('select', option.value)"
          @mouseenter="emit('hover', option.value)"
          @mouseleave="emit('hover', null)"
        >
          <span
            v-if="typeof option.icon === 'string'"
            class="size-4"
            :class="[option.icon, { 'text-ink-gray-4': option.disabled }]"
            aria-hidden="true"
          />
          <component
            :is="option.icon"
            v-else
            class="size-4"
            :class="{ 'text-ink-gray-4': option.disabled }"
          />
        </button>
      </Tooltip>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Tooltip } from 'frappe-ui'
import type { Component } from 'vue'

import { labelClasses } from '@/apps/slides/utils/constants'

interface ButtonGroupOption {
  value: string
  label: string
  icon: Component | string
  disabled?: boolean
}

const props = withDefaults(
  defineProps<{
    label?: string
    options?: ButtonGroupOption[]
    active?: string[]
  }>(),
  {
    options: () => [],
    active: () => [],
  },
)

const emit = defineEmits<{
  select: [value: string]
  hover: [value: string | null]
}>()

const rowClasses = 'flex h-7 w-full items-center justify-between'
const buttonClasses =
  'flex cursor-pointer items-center justify-center rounded-4 p-1 text-ink-gray-6 hover:bg-surface-gray-3'
const activeClasses = 'bg-surface-gray-3 text-ink-gray-7'
const disabledClasses = 'pointer-events-none'

const getButtonClasses = (option: ButtonGroupOption) => [
  buttonClasses,
  props.active.includes(option.value) && activeClasses,
  option.disabled && disabledClasses,
]
</script>
