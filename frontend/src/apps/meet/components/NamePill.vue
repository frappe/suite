<template>
  <div
    class="bg-black/60 text-white rounded-full pointer-events-none min-w-0 max-w-full whitespace-nowrap overflow-hidden w-fit flex items-center gap-2"
    :class="pillClasses"
  >
    <span class="min-w-0 truncate leading-normal">{{ name }}</span>
    <slot />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

type Size = 'xs' | 'sm' | 'md'

interface Props {
  name: string
  size?: Size
}

const props = withDefaults(defineProps<Props>(), {
  size: 'sm',
})

const pillClasses = computed(() => {
  const classes: string[] = []

  switch (props.size) {
    case 'xs':
      classes.push('text-[10px]', 'px-1')
      break
    case 'sm':
      classes.push('text-xs', 'px-2', 'py-1')
      break
    case 'md':
      classes.push('text-sm', 'px-2', 'h-7')
      break
  }

  return classes
})
</script>
