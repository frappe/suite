<template>
  <div class="flex flex-col items-start gap-1.5">
    <p class="text-base-medium text-ink-gray-8">{{ title }}</p>
    <p class="text-p-base text-ink-gray-6">{{ description }}</p>
    <slot />
  </div>
</template>

<script setup lang="ts">
defineProps<{
  title: string
  description: string
}>()
</script>
