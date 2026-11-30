<template>
  <div class="flex items-center gap-2">
    <Button
      variant="ghost"
      icon="lucide-arrow-left"
      :aria-label="label"
      class="-ms-1.5"
      @click="emit('back')"
    />
    <h3 class="text-base-medium text-ink-gray-8 truncate">{{ title }}</h3>
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'

defineProps<{
  title: string
  label: string
}>()
const emit = defineEmits<{ back: [] }>()
</script>
