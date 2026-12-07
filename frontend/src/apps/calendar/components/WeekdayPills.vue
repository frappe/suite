<template>
  <div class="flex items-center gap-1.5 sm:gap-2">
    <button
      v-for="day in days"
      :key="day.value"
      type="button"
      class="text-sm-medium grid size-9 shrink-0 place-items-center rounded-full transition-colors"
      :class="
        selected.includes(day.value)
          ? 'bg-surface-gray-3 text-ink-gray-9'
          : 'text-ink-gray-4 hover:bg-surface-gray-2'
      "
      :aria-pressed="selected.includes(day.value)"
      :aria-label="day.label"
      @click="emit('toggle', day.value)"
    >
      {{ day.label.charAt(0) }}
    </button>
  </div>
</template>

<script setup lang="ts" generic="Day extends string">
defineProps<{ days: readonly { label: string; value: Day }[]; selected: readonly Day[] }>()
const emit = defineEmits<{ toggle: [day: Day] }>()
</script>
