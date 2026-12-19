<template>
  <section class="rounded-7 border border-outline-gray-2">
    <div class="flex h-10 items-center gap-3 border-b px-3.5 last:border-b-0">
      <span :class="[icon, 'size-4 shrink-0 text-ink-gray-5']" aria-hidden="true" />
      <h3
        class="min-w-0 flex-1 truncate text-base font-medium"
        :class="muted ? 'text-ink-gray-5' : 'text-ink-gray-8'"
      >
        {{ title }}<span v-if="required" class="text-ink-red-5" aria-hidden="true"> *</span>
      </h3>
      <slot name="actions" />
    </div>
    <slot />
  </section>
</template>

<script setup lang="ts">
defineProps<{
  icon: string
  title: string
  muted?: boolean
  required?: boolean
}>()
</script>
