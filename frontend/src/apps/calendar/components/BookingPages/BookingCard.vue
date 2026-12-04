<template>
  <div class="rounded-7 border-outline-gray-2 border">
    <div class="flex h-10 items-center gap-3 border-b px-3.5">
      <span :class="[icon, 'text-ink-gray-5 size-4 shrink-0']" aria-hidden="true" />
      <span
        class="leading-tighter flex-1 text-base font-medium"
        :class="muted && 'text-ink-gray-5'"
      >
        {{ title }}
      </span>
      <slot name="actions" />
    </div>
    <slot />
  </div>
</template>

<script setup lang="ts">
defineProps<{ icon: string; title: string; muted?: boolean }>()
</script>
