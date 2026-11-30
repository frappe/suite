<template>
  <KeyboardShortcutsDialog
    v-model:open="open"
    :title="__('Keyboard shortcuts')"
    :search-threshold="Infinity"
  >
    <template #default="{ groups }">
      <ShortcutsList :registry="groups" />
    </template>
  </KeyboardShortcutsDialog>
</template>

<script setup lang="ts">
import { KeyboardShortcutsDialog } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'

import ShortcutsList from './ShortcutsList.vue'

const open = defineModel<boolean>('open', { required: true })
</script>
