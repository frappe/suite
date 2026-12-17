<template>
  <button
    class="active:bg-surface-gray-2 flex w-full items-center gap-3 p-3 text-base"
    type="button"
  >
    <slot name="leading">
      <span
        v-if="typeof icon === 'string'"
        class="size-4 shrink-0"
        :class="[icon, iconTint]"
        aria-hidden="true"
      />
      <component :is="icon" v-else-if="icon" class="size-4 shrink-0" :class="iconTint" />
    </slot>
    <span class="min-w-0 flex-1 truncate text-left" :class="labelTint">{{ label }}</span>
    <slot name="trailing" />
    <span
      v-if="chevron"
      class="lucide-chevron-right text-ink-gray-4 size-4 shrink-0"
      aria-hidden="true"
    />
  </button>
</template>

<script setup lang="ts">
import { computed, type Component } from 'vue'

const props = withDefaults(
  defineProps<{
    label: string
    icon?: Component | string
    chevron?: boolean
    theme?: 'gray' | 'red'
  }>(),
  { chevron: true, theme: 'gray' },
)

const isRed = computed(() => props.theme === 'red')
const iconTint = computed(() => (isRed.value ? 'text-ink-red-6' : 'text-ink-gray-6'))
const labelTint = computed(() => (isRed.value ? 'text-ink-red-6' : 'text-ink-gray-8'))
</script>
