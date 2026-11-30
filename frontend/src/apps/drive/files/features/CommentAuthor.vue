<template>
  <span class="flex min-w-0 items-baseline gap-1">
    <template v-if="author === 'Guest'">
      <template v-if="authorName"
        ><bdi dir="auto" class="min-w-0 truncate" data-part="name">{{ authorName }}</bdi
        >{{ ' ' }}</template
      >
      <span class="shrink-0" data-part="marker">{{
        authorName ? `· ${__('Guest')}` : __('Guest')
      }}</span>
    </template>
    <span v-else class="min-w-0 truncate"><slot /></span>
  </span>
</template>

<script setup lang="ts">
import { translate as __ } from '@/platform/translation'

defineProps<{
  author: string | null
  authorName: string | null
}>()

defineSlots<{ default?: () => unknown }>()
</script>
