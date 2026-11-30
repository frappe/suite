<template>
  <div class="sn-filter-panel">
    <div class="sn-fp-title">{{ __('Column {0}', [colLabel(col)]) }}</div>
    <div class="sn-fp-row">
      <Button
        class="sn-fp-grow"
        size="sm"
        icon-left="lucide-arrow-up"
        :label="__('A → Z')"
        :tooltip="__('Sort ascending')"
        @click="emit('sort', 'asc')"
      />
      <Button
        class="sn-fp-grow"
        size="sm"
        icon-left="lucide-arrow-down"
        :label="__('Z → A')"
        :tooltip="__('Sort descending')"
        @click="emit('sort', 'desc')"
      />
    </div>

    <div class="sn-fp-mode" role="tablist" :aria-label="__('Filter mode')">
      <Button
        class="sn-fp-grow"
        size="sm"
        :variant="panel.mode === 'values' ? 'subtle' : 'ghost'"
        :label="__('Values')"
        @click="panel.mode = 'values'"
      />
      <Button
        class="sn-fp-grow"
        size="sm"
        :variant="panel.mode === 'condition' ? 'subtle' : 'ghost'"
        :label="__('Condition')"
        @click="panel.mode = 'condition'"
      />
    </div>

    <template v-if="panel.mode === 'values'">
      <div class="sn-fp-vlinks">
        <Button
          variant="ghost"
          size="sm"
          :label="valueSearchActive ? __('Select shown') : __('Select all')"
          @click="selectAllFilterValues"
        />
        <Button
          variant="ghost"
          size="sm"
          :label="valueSearchActive ? __('Clear shown') : __('Clear')"
          @click="clearAllFilterValues"
        />
        <span class="sn-fp-count">{{ __('Displaying {0}', [panel.valueSet.size]) }}</span>
      </div>
      <FormControl v-model="panel.valueSearch" type="text" size="sm" :placeholder="__('Search…')">
        <template #prefix>
          <FeatherIcon name="search" class="sn-fp-search-icon" />
        </template>
      </FormControl>
      <div class="sn-fp-values">
        <div
          v-for="v in filteredFilterValues"
          :key="v || '__blanks__'"
          class="sn-fp-value-row"
          @click="toggleFilterValue(v)"
        >
          <Checkbox
            :model-value="panel.valueSet.has(v)"
            :aria-label="v === '' ? __('(Blanks)') : v"
            @update:model-value="toggleFilterValue(v)"
            @click.stop
          />
          <span class="sn-fp-value-text">{{ v === '' ? __('(Blanks)') : v }}</span>
        </div>
        <div v-if="!filteredFilterValues.length" class="sn-fp-empty">
          {{ __('No matching values') }}
        </div>
      </div>
    </template>

    <template v-else>
      <FormControl
        v-model="panel.operator"
        type="select"
        size="sm"
        :options="FILTER_OPERATOR_OPTIONS"
        :aria-label="__('Condition')"
      />
      <FormControl
        v-if="!['empty', 'notempty'].includes(panel.operator)"
        v-model="panel.value"
        type="text"
        size="sm"
        :placeholder="__('Value')"
        @keydown.enter="applyFilter"
      />
    </template>

    <div class="sn-fp-actions">
      <Button
        class="sn-fp-grow"
        variant="solid"
        size="sm"
        :label="__('Apply')"
        @click="applyFilter"
      />
      <Button class="sn-fp-grow" size="sm" :label="__('Clear')" @click="emit('clear')" />
      <Button class="sn-fp-grow" size="sm" :label="__('Close')" @click="emit('close')" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button, Checkbox, FormControl } from 'frappe-ui'
import { Icon as FeatherIcon } from 'frappe-ui/experimental'
import { computed, onBeforeUnmount, onMounted, reactive } from 'vue'

import { translate as __ } from '@/platform/translation'

import { colLabel } from '../../utils/cells.js'

type FilterSpec = { operator: string; value?: string; values?: string[] }

const props = defineProps<{
  col: number
  allValues: string[]
  spec: FilterSpec | null
}>()
const emit = defineEmits<{
  apply: [spec: FilterSpec | null]
  clear: []
  close: []
  sort: [dir: 'asc' | 'desc']
}>()

const FILTER_OPERATOR_OPTIONS = [
  {
    label: 'Contains',
    value: 'contains',
  },
  {
    label: 'Equals',
    value: 'equals',
  },
  {
    label: 'Greater than',
    value: 'gt',
  },
  {
    label: 'Less than',
    value: 'lt',
  },
  {
    label: 'Is empty',
    value: 'empty',
  },
  {
    label: 'Is not empty',
    value: 'notempty',
  },
]

const panel = reactive({
  mode: 'values',
  operator: 'contains',
  value: '',
  valueSet: new Set<string>(),
  valueSearch: '',
})
const existing = props.spec
if (existing?.operator === 'inSet') {
  panel.valueSet = new Set(existing.values || [])
} else if (existing) {
  panel.mode = 'condition'
  panel.operator = existing.operator || 'contains'
  panel.value = existing.value || ''
  panel.valueSet = new Set(props.allValues)
} else {
  panel.valueSet = new Set(props.allValues)
}

const filteredFilterValues = computed(() => {
  const q = panel.valueSearch.trim().toLowerCase()
  if (!q) return props.allValues
  return props.allValues.filter((v) => String(v).toLowerCase().includes(q))
})

const valueSearchActive = computed(() => panel.valueSearch.trim() !== '')
function toggleFilterValue(v: string) {
  if (panel.valueSet.has(v)) panel.valueSet.delete(v)
  else panel.valueSet.add(v)
}
function selectAllFilterValues() {
  for (const v of filteredFilterValues.value) panel.valueSet.add(v)
}
function clearAllFilterValues() {
  for (const v of filteredFilterValues.value) panel.valueSet.delete(v)
}

function applyFilter() {
  if (panel.mode === 'values') {
    if (panel.valueSet.size === props.allValues.length) emit('apply', null)
    else emit('apply', { operator: 'inSet', values: [...panel.valueSet] })
  } else {
    emit('apply', { operator: panel.operator, value: panel.value })
  }
}

function _filterPanelOutsideClick(e: MouseEvent) {
  const t = e.target
  if (!t || !(t instanceof Element)) return
  if (t.closest('.sn-filter-panel')) return
  if (t.closest('.sn-filter-btn')) return
  if (t.closest('[data-slot="content"]')) return
  emit('close')
}
onMounted(() => document.addEventListener('mousedown', _filterPanelOutsideClick, true))
onBeforeUnmount(() => document.removeEventListener('mousedown', _filterPanelOutsideClick, true))
</script>

<style scoped>
.sn-filter-panel {
  position: absolute;
  z-index: 100;
  background: var(--surface-elevation-2);
  border: 1px solid var(--outline-elevation-2);
  border-radius: 10px;
  box-shadow:
    0 0 1px rgba(0, 0, 0, 0.35),
    0 6px 8px -4px rgba(0, 0, 0, 0.1);
  padding: 12px;
  width: 260px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sn-fp-title {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--ink-gray-8);
  padding-bottom: 2px;
}
.sn-fp-row {
  display: flex;
  gap: 4px;
}
.sn-fp-mode {
  display: flex;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--outline-gray-2);
  border-radius: 8px;
  background: var(--surface-base);
}
.sn-fp-actions {
  display: flex;
  gap: 4px;
  padding-top: 2px;
}
.sn-fp-grow {
  flex: 1;
}

.sn-fp-vlinks {
  display: flex;
  align-items: center;
  gap: 2px;
}
.sn-fp-count {
  margin-left: auto;
  font-size: 11px;
  letter-spacing: 0.02em;
  color: var(--ink-gray-5);
}
.sn-fp-search-icon {
  width: 13px;
  height: 13px;
  color: var(--ink-gray-5);
}
.sn-fp-values {
  max-height: 200px;
  overflow-y: auto;
  border: 1px solid var(--outline-gray-2);
  border-radius: 8px;
  padding: 4px 0;
  background: var(--surface-base);
}
.sn-fp-value-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  cursor: pointer;
  font-size: 13px;
  letter-spacing: 0.01em;
  color: var(--ink-gray-8);
}
.sn-fp-value-row:hover {
  background: var(--surface-gray-2);
}
.sn-fp-value-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sn-fp-empty {
  padding: 12px 10px;
  font-size: 12px;
  color: var(--ink-gray-5);
  text-align: center;
}
</style>
