<template>
  <div class="flex gap-8">
    <Button
      :label="__('Back')"
      size="lg"
      :variant="'outline'"
      class="bg-transparent text-white opacity-70 transition-opacity duration-300 hover:opacity-100"
    >
      <template #prefix>
        <span class="lucide-chevron-left size-4" aria-hidden="true" />
      </template>
    </Button>
    <Button
      :label="__('Replay')"
      size="lg"
      class="opacity-90 transition-opacity duration-200 hover:opacity-100"
      @click.stop="$emit('restartSlideShow')"
    >
      <template #prefix>
        <span class="lucide-rotate-ccw size-4" aria-hidden="true" />
      </template>
    </Button>
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'

defineEmits<{ restartSlideShow: [] }>()
</script>

<style lang="scss" scoped></style>
