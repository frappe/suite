<template>
  <div class="flex justify-center px-3.5 py-3 sm:px-5">
    <button
      type="button"
      class="text-p-sm rounded px-1 text-ink-gray-5 hover:text-ink-gray-8 focus-visible:ring-2 focus-visible:ring-outline-gray-3 focus-visible:outline-none"
      @click="emit('toggle')"
    >
      {{ label }}
    </button>
  </div>
</template>

<script setup lang="ts">
defineProps<{ label: string }>()
const emit = defineEmits<{ toggle: [] }>()
</script>
