<template>
  <Alert
    class="sn-import-banner"
    theme="blue"
    :title="__('Imported from {0}', [notes.source])"
    :description="importDescription(notes)"
    dismissible
    @dismiss="emit('close')"
  />
</template>

<script setup lang="ts">
import { Alert } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'

import type { ImportNotes } from '../../sync/importWorkbook'
import { importDescription } from './importDescription'

defineProps<{ notes: ImportNotes }>()
const emit = defineEmits<{ close: [] }>()
</script>

<style scoped>
.sn-import-banner {
  flex-shrink: 0;
  @apply mt-2 mx-4 mb-0;
}
</style>
