<template>
  <Dropdown v-if="tableOptions" :options="tableOptions">
    <ToolbarButton icon="lucide-table" :label="__('Table options')" />
  </Dropdown>
  <ToolbarButton
    v-else
    icon="lucide-table"
    :label="__('Table')"
    @click="(event: MouseEvent) => openTableSizePicker(editor, event.currentTarget as Element)"
  />
</template>

<script setup lang="ts">
import type { Editor } from '@tiptap/core'
import { Dropdown } from 'frappe-ui'
import { toRef } from 'vue'

import { translate as __ } from '@/platform/translation'

import ToolbarButton from '../ToolbarButton.vue'
import { useLiveEditorState } from '../useEditorVersion'
import { TableEditing } from './tableEditing'
import { tableMenu } from './tableMenus'
import { openTableSizePicker } from './tableSizePicker'
import { selectionTarget } from './useTableTarget'

const props = defineProps<{ editor: Editor }>()

const { live } = useLiveEditorState(toRef(props, 'editor'))

const tableOptions = live(() => {
  const target = selectionTarget(props.editor)
  if (!target) return null
  return tableMenu({ table: new TableEditing(props.editor, target.cell), target })
})
</script>
