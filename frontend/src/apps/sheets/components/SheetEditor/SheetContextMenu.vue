<template>
  <div
    class="sn-ctx-menu"
    :style="
      menu.useBottom
        ? {
            left: menu.x + 'px',
            bottom: menu.bottom + 'px',
            maxHeight: menu.maxH + 'px',
          }
        : {
            left: menu.x + 'px',
            top: menu.y + 'px',
            maxHeight: menu.maxH + 'px',
          }
    "
  >
    <p v-if="!canArrange" class="px-2 py-1.5 text-xs text-ink-gray-5">
      {{ __('Adding, deleting, moving and sorting need internet') }}
    </p>
    <template v-if="menu.mode === 'colHeader'">
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-arrow-left"
        :label="insertLabels.left"
        :disabled="!canArrange"
        @click="emit('insert-col', false)"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-arrow-right"
        :label="insertLabels.right"
        :disabled="!canArrange"
        @click="emit('insert-col', true)"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-plus"
        :label="__('Insert N columns…')"
        :disabled="!canArrange"
        @click="emit('insert-many', 'col')"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-trash-2"
        :label="removeLabels.deleteCols"
        :disabled="!canArrange"
        @click="emit('delete-col')"
      />
      <hr class="sn-ctx-sep" />
      <Button
        v-if="menu.targetCol > 0"
        variant="ghost"
        size="sm"
        icon-left="lucide-chevron-left"
        :label="__('Move column left')"
        :disabled="!canArrange"
        @click="emit('move-col-left')"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-chevron-right"
        :label="__('Move column right')"
        :disabled="!canArrange"
        @click="emit('move-col-right')"
      />
      <hr class="sn-ctx-sep" />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-arrow-down-a-z"
        :label="__('Sort A → Z')"
        :disabled="!canArrange"
        @click="emit('sort', 'asc')"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-arrow-down-z-a"
        :label="__('Sort Z → A')"
        :disabled="!canArrange"
        @click="emit('sort', 'desc')"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-arrow-down-wide-narrow"
        :label="__('Sort range…')"
        :disabled="!canArrange"
        @click="emit('sort-range')"
      />
      <hr class="sn-ctx-sep" />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-maximize-2"
        :label="__('Auto-fit width')"
        @click="emit('auto-fit-col')"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-eye-off"
        :label="removeLabels.hideCols"
        @click="emit('hide-cols')"
      />
      <Button
        v-if="hasHiddenCols"
        variant="ghost"
        size="sm"
        icon-left="lucide-eye"
        :label="__('Unhide all columns')"
        @click="emit('unhide-all-cols')"
      />
      <hr class="sn-ctx-sep" />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-snowflake"
        :label="__('Freeze columns up to this column')"
        @click="emit('freeze-col')"
      />
      <Button
        v-if="freezeCols > 0"
        variant="ghost"
        size="sm"
        icon-left="lucide-x"
        :label="__('Unfreeze columns')"
        @click="emit('unfreeze-cols')"
      />
    </template>

    <template v-else-if="menu.mode === 'rowHeader'">
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-arrow-up"
        :label="insertLabels.above"
        :disabled="!canArrange"
        @click="emit('insert-row', false)"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-arrow-down"
        :label="insertLabels.below"
        :disabled="!canArrange"
        @click="emit('insert-row', true)"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-plus"
        :label="__('Insert N rows…')"
        :disabled="!canArrange"
        @click="emit('insert-many', 'row')"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-trash-2"
        :label="removeLabels.deleteRows"
        :disabled="!canArrange"
        @click="emit('delete-row')"
      />
      <hr class="sn-ctx-sep" />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-maximize-2"
        :label="__('Auto-fit height')"
        @click="emit('auto-fit-row')"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-eye-off"
        :label="removeLabels.hideRows"
        @click="emit('hide-rows')"
      />
      <Button
        v-if="hasHiddenRows"
        variant="ghost"
        size="sm"
        icon-left="lucide-eye"
        :label="__('Unhide all rows')"
        @click="emit('unhide-all-rows')"
      />
      <hr class="sn-ctx-sep" />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-snowflake"
        :label="__('Freeze rows up to this row')"
        @click="emit('freeze-row')"
      />
      <Button
        v-if="freezeRows > 0"
        variant="ghost"
        size="sm"
        icon-left="lucide-x"
        :label="__('Unfreeze rows')"
        @click="emit('unfreeze-rows')"
      />
    </template>

    <template v-else>
      <Button
        v-if="canPaste"
        variant="ghost"
        size="sm"
        icon-left="lucide-clipboard"
        :label="__('Paste values only')"
        @click="emit('paste-special', 'values')"
      />
      <Button
        v-if="canPaste"
        variant="ghost"
        size="sm"
        icon-left="lucide-clipboard"
        :label="__('Paste formats only')"
        @click="emit('paste-special', 'formats')"
      />
      <Button
        v-if="canPaste"
        variant="ghost"
        size="sm"
        icon-left="lucide-clipboard"
        :label="__('Paste formulas only')"
        @click="emit('paste-special', 'formulas')"
      />
      <hr v-if="canPaste" class="sn-ctx-sep" />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-arrow-up"
        :label="insertLabels.above"
        :disabled="!canArrange"
        @click="emit('insert-row', false)"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-arrow-down"
        :label="insertLabels.below"
        :disabled="!canArrange"
        @click="emit('insert-row', true)"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-trash-2"
        :label="removeLabels.deleteRows"
        :disabled="!canArrange"
        @click="emit('delete-row')"
      />
      <hr class="sn-ctx-sep" />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-arrow-left"
        :label="insertLabels.left"
        :disabled="!canArrange"
        @click="emit('insert-col', false)"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-arrow-right"
        :label="insertLabels.right"
        :disabled="!canArrange"
        @click="emit('insert-col', true)"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-trash-2"
        :label="removeLabels.deleteCols"
        :disabled="!canArrange"
        @click="emit('delete-col')"
      />
      <hr class="sn-ctx-sep" />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-maximize-2"
        :label="__('Auto-fit width')"
        @click="emit('auto-fit-col')"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-maximize-2"
        :label="__('Auto-fit height')"
        @click="emit('auto-fit-row')"
      />
      <hr class="sn-ctx-sep" />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-snowflake"
        :label="__('Freeze rows up to this row')"
        @click="emit('freeze-row')"
      />
      <Button
        v-if="freezeRows > 0"
        variant="ghost"
        size="sm"
        icon-left="lucide-x"
        :label="__('Unfreeze rows')"
        @click="emit('unfreeze-rows')"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-snowflake"
        :label="__('Freeze columns up to this column')"
        @click="emit('freeze-col')"
      />
      <Button
        v-if="freezeCols > 0"
        variant="ghost"
        size="sm"
        icon-left="lucide-x"
        :label="__('Unfreeze columns')"
        @click="emit('unfreeze-cols')"
      />
      <hr class="sn-ctx-sep" />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-arrow-down-a-z"
        :label="__('Sort A → Z')"
        :disabled="!canArrange"
        @click="emit('sort', 'asc')"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-arrow-down-z-a"
        :label="__('Sort Z → A')"
        :disabled="!canArrange"
        @click="emit('sort', 'desc')"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-arrow-down-wide-narrow"
        :label="__('Sort range…')"
        :disabled="!canArrange"
        @click="emit('sort-range')"
      />
      <hr class="sn-ctx-sep" />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-square-check"
        :label="__('Data validation…')"
        @click="emit('validation')"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-blend"
        :label="__('Conditional format…')"
        @click="emit('cond-format')"
      />
      <Button
        v-if="!rangeProtected"
        variant="ghost"
        size="sm"
        icon-left="lucide-lock"
        :label="__('Protect range')"
        @click="emit('protect')"
      />
      <Button
        v-else
        variant="ghost"
        size="sm"
        icon-left="lucide-unlock"
        :label="__('Remove protection')"
        @click="emit('unprotect')"
      />
      <hr class="sn-ctx-sep" />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-columns"
        :label="__('Split text to columns')"
        @click="emit('split-text')"
      />
      <hr class="sn-ctx-sep" />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-layout"
        :label="__('Insert pivot table…')"
        @click="emit('pivot')"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-chart-bar"
        :label="__('Insert chart…')"
        @click="emit('chart')"
      />
      <Button
        variant="ghost"
        size="sm"
        icon-left="lucide-filter"
        :label="__('Insert slicer')"
        @click="emit('slicer')"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed } from 'vue'

import { translate as __ } from '@/platform/translation'

type ContextMenu = {
  x: number
  y: number
  bottom: number
  useBottom: boolean
  maxH: number
  targetCol: number
  mode: 'cell' | 'colHeader' | 'rowHeader'
}

const props = defineProps<{
  menu: ContextMenu
  freezeRows: number
  freezeCols: number
  hasHiddenRows: boolean
  hasHiddenCols: boolean
  canPaste: boolean
  rangeProtected: boolean
  canArrange: boolean
  rowCount: number
  colCount: number
}>()
const insertLabels = computed(() => {
  const { rowCount: rows, colCount: cols } = props
  return {
    above: rows > 1 ? __('Insert {0} rows above', [rows]) : __('Insert row above'),
    below: rows > 1 ? __('Insert {0} rows below', [rows]) : __('Insert row below'),
    left: cols > 1 ? __('Insert {0} columns left', [cols]) : __('Insert column left'),
    right: cols > 1 ? __('Insert {0} columns right', [cols]) : __('Insert column right'),
  }
})
const removeLabels = computed(() => {
  const { rowCount: rows, colCount: cols } = props
  return {
    deleteRows: rows > 1 ? __('Delete {0} rows', [rows]) : __('Delete row'),
    deleteCols: cols > 1 ? __('Delete {0} columns', [cols]) : __('Delete column'),
    hideRows: rows > 1 ? __('Hide {0} rows', [rows]) : __('Hide row'),
    hideCols: cols > 1 ? __('Hide {0} columns', [cols]) : __('Hide column'),
  }
})
const emit = defineEmits<{
  'insert-row': [below: boolean]
  'insert-col': [right: boolean]
  'insert-many': [kind: 'row' | 'col']
  'delete-row': []
  'delete-col': []
  'move-col-left': []
  'move-col-right': []
  'auto-fit-row': []
  'auto-fit-col': []
  'hide-rows': []
  'hide-cols': []
  'unhide-all-rows': []
  'unhide-all-cols': []
  'freeze-row': []
  'freeze-col': []
  'unfreeze-rows': []
  'unfreeze-cols': []
  'paste-special': [kind: 'values' | 'formats' | 'formulas']
  sort: [dir: 'asc' | 'desc']
  'sort-range': []
  validation: []
  'cond-format': []
  protect: []
  unprotect: []
  'split-text': []
  pivot: []
  chart: []
  slicer: []
}>()
</script>

<style scoped>
.sn-ctx-menu {
  position: fixed;
  z-index: 9000;
  background: var(--surface-elevation-2);
  border: 1px solid var(--outline-elevation-2);
  border-radius: 10px;
  box-shadow:
    0 0 1px rgba(0, 0, 0, 0.35),
    0 6px 8px -4px rgba(0, 0, 0, 0.1);
  padding: 4px;
  min-width: 208px;
  display: flex;
  flex-direction: column;
  gap: 1px;
  overflow-y: auto;
}
.sn-ctx-menu :deep(button) {
  width: 100%;
  justify-content: flex-start;
  padding-left: 10px;
  padding-right: 10px;
}
.sn-ctx-sep {
  height: 1px;
  background: var(--outline-gray-1);
  margin: 4px 0;
  border: none;
}
</style>
