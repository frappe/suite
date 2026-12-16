<template>
  <AdaptiveDropdown :options="options" :title="__('Attach')">
    <slot />
  </AdaptiveDropdown>
  <input ref="fileInput" type="file" class="hidden" multiple @change="onFilesSelected" />
</template>
<script setup lang="ts">
import { useTemplateRef } from 'vue'

import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { translate as __ } from '@/platform/translation'

const emit = defineEmits<{
  selectFiles: [files: File[]]
  attachFromDrive: []
}>()

const fileInput = useTemplateRef('fileInput')

const options = [
  {
    label: __('Upload from computer'),
    icon: 'lucide-monitor-up',
    onClick: () => fileInput.value?.click(),
  },
  {
    label: __('Attach from Drive'),
    icon: 'lucide-hard-drive',
    onClick: () => emit('attachFromDrive'),
  },
]

const onFilesSelected = (e: Event) => {
  const input = e.target
  if (!(input instanceof HTMLInputElement)) return

  const files = Array.from(input.files ?? [])
  input.value = ''
  if (files.length) emit('selectFiles', files)
}
</script>
