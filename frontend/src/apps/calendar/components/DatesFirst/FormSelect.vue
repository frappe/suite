<template>
  <!-- The form's select: frappe-ui's own on the desktop, and on the phone a field of the same look
       that opens its choices in a sheet, as the phone's other menus open. -->
  <component
    :is="label ? FormControl : Select"
    v-if="!isMobile"
    v-bind="{ ...$attrs, ...(label ? { type: 'select', label } : {}) }"
    :model-value="modelValue"
    :options="options"
    :variant="variant"
    @update:model-value="(value: unknown) => (modelValue = value as string)"
  >
    <template v-if="$slots.prefix" #prefix><slot name="prefix" /></template>
    <template v-if="$slots['item-prefix']" #item-prefix="{ item }">
      <slot name="item-prefix" :item="item as T" />
    </template>
    <template v-if="$slots['item-label']" #item-label="{ item }">
      <slot name="item-label" :item="item as T" />
    </template>
  </component>
  <div v-else class="flex min-w-0 flex-col gap-1.5" :class="{ 'w-full': variant !== 'ghost' }">
    <span v-if="label" class="text-xs text-ink-gray-5">{{ label }}</span>
    <button
      type="button"
      class="flex h-7 min-w-0 items-center gap-2 rounded-4 border border-transparent px-2 text-left text-base text-ink-gray-7 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3"
      :class="[
        variant === 'ghost'
          ? 'active:bg-surface-gray-2'
          : 'w-full bg-surface-gray-2 active:bg-surface-gray-3',
        $attrs.class,
      ]"
      :aria-label="label ? undefined : name"
      aria-haspopup="dialog"
      @click="open = true"
    >
      <slot name="prefix" />
      <slot v-if="picked" name="item-prefix" :item="picked" />
      <span class="min-w-0 flex-1 truncate">{{ picked?.label }}</span>
      <span class="lucide-chevron-down size-4 shrink-0 text-ink-gray-4" aria-hidden="true" />
    </button>
    <AdaptiveDropdown v-model:open="open" :options="rows" :title="name" />
  </div>
</template>

<script setup lang="ts" generic="T extends { label: string; value: string; apart?: boolean }">
import { FormControl, Select } from 'frappe-ui'
import { computed, h, ref, useAttrs, type VNode } from 'vue'

import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { useScreenSize } from '@/platform/phone-width'

defineOptions({ inheritAttrs: false })
// label: the field's label, shown above it. Without one, aria-label names the field and its sheet.
const { options, label, variant } = defineProps<{
  options: T[]
  label?: string
  variant?: 'subtle' | 'ghost'
}>()
const modelValue = defineModel<string>()
const slots = defineSlots<{
  prefix?: () => unknown
  'item-prefix'?: (props: { item: T }) => VNode[]
  'item-label'?: (props: { item: T }) => unknown
}>()

const { isMobile } = useScreenSize()
const attrs = useAttrs()
const open = ref(false)

const name = computed(() => label ?? (attrs['aria-label'] as string | undefined))
const picked = computed(() => options.find((option) => option.value === modelValue.value))
const row = (option: T) => ({
  label: option.label,
  selected: option.value === modelValue.value,
  onClick: () => (modelValue.value = option.value),
  slots: slots['item-prefix']
    ? {
        prefix: () =>
          h(
            'span',
            { class: 'flex w-[18px] shrink-0 justify-center' },
            slots['item-prefix']?.({ item: option }),
          ),
      }
    : undefined,
})
// A choice marked `apart` starts a new stretch of the sheet, with a line over it.
const rows = computed(() => {
  const stretches: T[][] = [[]]
  for (const option of options) {
    if (option.apart) stretches.push([])
    stretches.at(-1)?.push(option)
  }
  return stretches
    .filter((stretch) => stretch.length)
    .map((stretch) => ({ group: '', hideLabel: true, options: stretch.map(row) }))
})
</script>
