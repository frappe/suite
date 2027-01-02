<template>
  <Select
    :modelValue="modelValue"
    variant="ghost"
    :options="options"
    class="-me-1"
    @update:modelValue="
      (value) => emit('update:modelValue', value != null ? String(value) : undefined)
    "
  >
    <template #trigger="{ selectedOption }">
      <span v-if="selectedOption?.value === 'none'" :class="noneLabelClasses">{{
        __('None')
      }}</span>
      <span
        v-else
        :class="
          linePreviewClasses(
            selectedOption?.value != null ? String(selectedOption.value) : undefined,
          )
        "
      />
      <span :class="chevronClasses" />
    </template>
    <template #item-label="{ item }">
      <span v-if="item.value === 'none'" :class="noneLabelClasses">{{ __('None') }}</span>
      <span v-else :class="linePreviewClasses(String(item.value))" />
    </template>
  </Select>
</template>

<script setup lang="ts">
import { Select, type SelectOption } from 'frappe-ui'

import { chevronClasses } from '@/apps/slides/utils/constants'

withDefaults(
  defineProps<{
    modelValue?: string
    options: SelectOption[]
  }>(),
  {
    modelValue: 'solid',
  },
)

const emit = defineEmits<{ 'update:modelValue': [value: string | undefined] }>()

const lineStyleClasses = {
  solid: 'border-solid',
  dashed: 'border-dashed',
  dotted: 'border-dotted',
}

const isLineStyle = (style: string): style is keyof typeof lineStyleClasses =>
  style in lineStyleClasses

const linePreviewClasses = (style?: string) => [
  'block w-10 border-t-[1.5px] border-outline-gray-7',
  style && isLineStyle(style) ? lineStyleClasses[style] : undefined,
]

const noneLabelClasses = 'select-none font-text text-base text-ink-gray-7'
</script>
