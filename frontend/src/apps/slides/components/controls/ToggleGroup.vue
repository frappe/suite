<template>
  <div :class="rowClasses">
    <span v-if="label" :class="labelClasses">{{ label }}</span>
    <div class="inline-flex items-center gap-1 rounded-4 bg-surface-base p-px">
      <Tooltip v-for="option in options" :key="option.value" :text="option.label" :hover-delay="0">
        <Button
          variant="ghost"
          size="xs"
          :class="getButtonClass(option.value)"
          :aria-label="option.label"
          :aria-pressed="isActive(option.value)"
          @click="toggle(option.value)"
        >
          <template #icon>
            <span
              v-if="typeof option.icon === 'string'"
              :class="[option.icon, getIconClass(option.value)]"
              aria-hidden="true"
            />
            <component :is="option.icon" v-else :class="getIconClass(option.value)" />
          </template>
        </Button>
      </Tooltip>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button, Tooltip } from 'frappe-ui'
import type { Component } from 'vue'

import { labelClasses } from '@/apps/slides/utils/constants'

interface ToggleGroupOption {
  value: string
  label: string
  icon: Component | string
}

const model = defineModel<string[]>({ default: () => [] })

withDefaults(
  defineProps<{
    label?: string
    options?: readonly ToggleGroupOption[]
  }>(),
  {
    options: () => [],
  },
)

const isActive = (value: string) => model.value.includes(value)

const getButtonClass = (value: string) => [buttonClasses, isActive(value) && activeClasses]

const getIconClass = (value: string) => [
  iconClasses,
  isActive(value) ? 'text-ink-gray-7' : 'text-ink-gray-6',
]

const toggle = (value: string) => {
  if (model.value.includes(value)) {
    model.value = model.value.filter((item) => item !== value)
  } else {
    model.value = [...model.value, value]
  }
}

const rowClasses = 'flex h-7 w-full items-center justify-between'
const buttonClasses = '!size-6.5 !rounded-[7px]'
const activeClasses = '!bg-surface-elevation-3 shadow-sm'
const iconClasses = 'size-4 stroke-[1.5]'
</script>
