<script setup lang="ts">
import { translate as __ } from '@/platform/translation'

import PreviewFallback from './PreviewFallback.vue'

defineProps<{ download?: string }>()
</script>

<template>
  <PreviewFallback
    :title="__('Could not load the preview')"
    :message="__('Download this file to open it.')"
    :download="download"
  />
</template>
