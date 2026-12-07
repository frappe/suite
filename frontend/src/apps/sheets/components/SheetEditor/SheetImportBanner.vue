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

import { importDescription } from '../../sync/editor/importNotes'
import type { ImportNotes } from '../../sync/importWorkbook'

defineProps<{ notes: ImportNotes }>()
const emit = defineEmits<{ close: [] }>()
</script>

<style scoped>
.sn-import-banner {
  flex-shrink: 0;
  margin: 8px 16px 0;
}
</style>
