<template>
  <FloatingPanel
    ref="root"
    kind="popup"
    class="sn-filter-panel flex w-66 flex-col p-1 outline-none"
    role="dialog"
    tabindex="-1"
    :aria-label="__('Filter column {0}', [colLabel(col)])"
    @keydown="onKeydown"
  >
    <Button
      class="sn-fp-sort w-full !justify-start"
      variant="ghost"
      icon-left="lucide-arrow-down-a-z"
      :label="__('Sort A → Z')"
      @click="emit('sort', 'asc')"
    />
    <Button
      class="sn-fp-sort w-full !justify-start"
      variant="ghost"
      icon-left="lucide-arrow-down-z-a"
      :label="__('Sort Z → A')"
      @click="emit('sort', 'desc')"
    />
    <div class="sn-fp-divider my-1 border-t border-outline-elevation-2" />

    <div class="flex flex-col gap-2 p-1.5">
      <TabButtons
        :model-value="panel.mode"
        :options="modeOptions"
        @update:model-value="panel.mode = String($event)"
      />

      <template v-if="panel.mode === 'values'">
        <FormControl
          v-model="panel.valueSearch"
          type="text"
          size="sm"
          :placeholder="__('Search values')"
          :aria-label="__('Search values')"
        >
          <template #prefix>
            <span class="lucide-search size-4 text-ink-gray-5" aria-hidden="true" />
          </template>
        </FormControl>
        <div class="flex max-h-48 flex-col overflow-y-auto">
          <label
            class="sn-fp-check flex cursor-pointer items-center gap-2 rounded-3 px-1.5 py-1.5 text-sm text-ink-gray-8 hover:bg-surface-gray-2"
          >
            <Checkbox
              :model-value="allShownOn"
              :indeterminate="someShownOn && !allShownOn"
              :aria-label="__('Select all')"
              @update:model-value="toggleAllShown"
            />
            <span class="min-w-0 flex-1 truncate">{{ __('Select all') }}</span>
            <span class="text-xs text-ink-gray-5">{{ filteredFilterValues.length }}</span>
          </label>
          <label
            v-for="v in filteredFilterValues"
            :key="v || '__blanks__'"
            class="sn-fp-check flex cursor-pointer items-center gap-2 rounded-3 px-1.5 py-1.5 text-sm text-ink-gray-8 hover:bg-surface-gray-2"
          >
            <Checkbox
              :model-value="panel.valueSet.has(v)"
              :aria-label="v === '' ? __('(Blanks)') : v"
              @update:model-value="toggleFilterValue(v)"
            />
            <span class="min-w-0 flex-1 truncate">{{ v === '' ? __('(Blanks)') : v }}</span>
          </label>
          <p
            v-if="!filteredFilterValues.length"
            class="px-1.5 py-3 text-center text-sm text-ink-gray-5"
          >
            {{ __('No matching values') }}
          </p>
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
          :aria-label="__('Value')"
        />
      </template>
    </div>

    <div
      class="sn-fp-actions mt-1 flex items-center justify-between border-t border-outline-elevation-2 p-1.5 pt-2"
    >
      <Button variant="ghost" :label="__('Clear filter')" @click="emit('clear')" />
      <Button variant="solid" :label="__('Apply')" @click="applyFilter" />
    </div>
  </FloatingPanel>
</template>

<script setup lang="ts">
import { Button, Checkbox, FormControl, TabButtons } from 'frappe-ui'
import { computed, onBeforeUnmount, onMounted, reactive, useTemplateRef } from 'vue'

import { translate as __ } from '@/platform/translation'

import { colLabel } from '../../utils/cells.js'
import FloatingPanel from './FloatingPanel.vue'

type FilterSpec = { operator: string; value?: unknown; values?: string[] }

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
  { label: __('Contains'), value: 'contains' },
  { label: __('Equals'), value: 'equals' },
  { label: __('Greater than'), value: 'gt' },
  { label: __('Less than'), value: 'lt' },
  { label: __('Is empty'), value: 'empty' },
  { label: __('Is not empty'), value: 'notempty' },
]
const modeOptions = [
  { label: __('By values'), value: 'values' },
  { label: __('By condition'), value: 'condition' },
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
  panel.value = String(existing.value || '')
  panel.valueSet = new Set(props.allValues)
} else {
  panel.valueSet = new Set(props.allValues)
}

const filteredFilterValues = computed(() => {
  const q = panel.valueSearch.trim().toLowerCase()
  if (!q) return props.allValues
  return props.allValues.filter((v) => String(v).toLowerCase().includes(q))
})
const allShownOn = computed(
  () =>
    filteredFilterValues.value.length > 0 &&
    filteredFilterValues.value.every((v) => panel.valueSet.has(v)),
)
const someShownOn = computed(() => filteredFilterValues.value.some((v) => panel.valueSet.has(v)))

function toggleFilterValue(v: string) {
  if (panel.valueSet.has(v)) panel.valueSet.delete(v)
  else panel.valueSet.add(v)
}
function toggleAllShown() {
  const on = !allShownOn.value
  for (const v of filteredFilterValues.value) {
    if (on) panel.valueSet.add(v)
    else panel.valueSet.delete(v)
  }
}

function applyFilter() {
  if (panel.mode === 'values') {
    if (panel.valueSet.size === props.allValues.length) emit('apply', null)
    else emit('apply', { operator: 'inSet', values: [...panel.valueSet] })
  } else {
    emit('apply', { operator: panel.operator, value: panel.value })
  }
}

const root = useTemplateRef<{ $el: HTMLElement }>('root')
const panelEl = () => root.value?.$el
const NAV = '.sn-fp-sort, input[type="text"], .sn-fp-check input'

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    emit('close')
    return
  }
  const t = e.target
  if (!(t instanceof HTMLElement)) return
  if (e.key === 'Enter') {
    if (t instanceof HTMLInputElement && t.type === 'checkbox') {
      e.preventDefault()
      t.click()
    } else if (t instanceof HTMLInputElement && t.type === 'text') {
      e.preventDefault()
      applyFilter()
    }
    return
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  if (t.closest('[role="radiogroup"]')) return
  const stops = [...(panelEl()?.querySelectorAll<HTMLElement>(NAV) ?? [])]
  const at = stops.indexOf(t)
  if (at < 0 && t !== panelEl()) return
  const next = at < 0 ? 0 : at + (e.key === 'ArrowDown' ? 1 : -1)
  if (next < 0 || next >= stops.length) return
  e.preventDefault()
  e.stopPropagation()
  stops[next].focus()
}

function _filterPanelOutsideClick(e: MouseEvent) {
  const t = e.target
  if (!t || !(t instanceof Element)) return
  if (t.closest('.sn-filter-panel')) return
  if (t.closest('.sn-filter-btn')) return
  if (t.closest('[data-slot="content"]')) return
  emit('close')
}
let focusBefore: Element | null = null
onMounted(() => {
  focusBefore = document.activeElement
  document.addEventListener('mousedown', _filterPanelOutsideClick, true)
  panelEl()?.focus({ preventScroll: true })
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', _filterPanelOutsideClick, true)
  if (!panelEl()?.contains(document.activeElement)) return
  if (focusBefore instanceof HTMLElement && focusBefore.isConnected) focusBefore.focus()
})
</script>
