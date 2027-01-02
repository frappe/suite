<template>
  <Dialog
    v-model:open="show"
    :title="pivotId ? __('Edit pivot table') : __('Create pivot table')"
    size="lg"
    :dismissible="pickerOpenCount === 0"
  >
    <template #default>
      <DialogDescription class="sr-only">{{
        __('Choose the source range and the fields of the pivot table.')
      }}</DialogDescription>
      <div class="flex flex-col gap-5">
        <div class="flex flex-col gap-2">
          <div class="flex min-w-0 items-end gap-2">
            <div class="w-40 shrink-0">
              <FormControl
                type="select"
                v-model="sourceSheetInput"
                :label="__('Source')"
                :options="sheetOptions"
                @update:model-value="detectFields"
              />
            </div>
            <FormControl
              v-model="rangeInput"
              type="text"
              :placeholder="__('e.g. A1:F100')"
              :aria-label="__('Source range')"
              class="min-w-0 flex-1"
              @blur="detectFields"
              @keydown.enter.prevent="detectFields"
            />
            <Button
              size="sm"
              variant="outline"
              :label="__('Detect fields')"
              @click="detectFields"
            />
          </div>
          <FormControl
            type="checkbox"
            v-model="hasHeader"
            :label="__('First row is header')"
            @change="onHeaderToggle"
          />
          <ErrorMessage :message="rangeError" />
        </div>

        <div v-if="availableFields.length" class="grid grid-cols-3 gap-3">
          <div class="pv-bucket">
            <p class="pv-bucket-label">
              <span class="lucide-text-align-start size-3" aria-hidden="true" />
              {{ __('Rows') }}
            </p>
            <div class="pv-bucket-body">
              <div v-for="f in rowFields" :key="f" class="pv-chip">
                <span class="pv-chip-label">{{ f }}</span>
                <Button
                  variant="ghost"
                  size="xs"
                  icon="lucide-x"
                  class="pv-chip-x"
                  :aria-label="__('Remove {0}', [f])"
                  @click="removeFrom('rows', f)"
                />
              </div>
              <PivotFieldPicker
                :fields="pickableFields('rows')"
                @select="(f) => addTo('rows', f)"
                @opened="pickerOpenCount++"
                @closed="pickerOpenCount--"
              >
                <template #default="{ isOpen }">
                  <Button
                    size="sm"
                    :variant="isOpen ? 'subtle' : 'ghost'"
                    icon="lucide-plus"
                    :label="__('Add field')"
                    aria-haspopup="listbox"
                    :aria-expanded="isOpen"
                    class="pv-add-btn"
                  />
                </template>
              </PivotFieldPicker>
            </div>
          </div>

          <div class="pv-bucket">
            <p class="pv-bucket-label">
              <span class="lucide-columns-2 size-3" aria-hidden="true" /> {{ __('Columns') }}
            </p>
            <div class="pv-bucket-body">
              <div v-for="f in colFields" :key="f" class="pv-chip">
                <span class="pv-chip-label">{{ f }}</span>
                <Button
                  variant="ghost"
                  size="xs"
                  icon="lucide-x"
                  class="pv-chip-x"
                  :aria-label="__('Remove {0}', [f])"
                  @click="removeFrom('cols', f)"
                />
              </div>
              <PivotFieldPicker
                :fields="pickableFields('cols')"
                @select="(f) => addTo('cols', f)"
                @opened="pickerOpenCount++"
                @closed="pickerOpenCount--"
              >
                <template #default="{ isOpen }">
                  <Button
                    size="sm"
                    :variant="isOpen ? 'subtle' : 'ghost'"
                    icon="lucide-plus"
                    :label="__('Add field')"
                    aria-haspopup="listbox"
                    :aria-expanded="isOpen"
                    class="pv-add-btn"
                  />
                </template>
              </PivotFieldPicker>
            </div>
          </div>

          <div class="pv-bucket">
            <p class="pv-bucket-label">
              <span class="lucide-hash size-3" aria-hidden="true" /> {{ __('Values') }}
            </p>
            <div class="pv-bucket-body">
              <div v-for="v in valueFields" :key="v.field" class="pv-chip pv-chip--value">
                <Dropdown :options="aggOpts(v)" @update:open="onAggDropdownToggle">
                  <Button
                    variant="subtle"
                    size="xs"
                    icon-right="lucide-chevron-down"
                    :label="v.agg.toUpperCase()"
                    class="pv-agg-btn"
                  />
                </Dropdown>
                <span class="pv-chip-label">{{ v.field }}</span>
                <Button
                  variant="ghost"
                  size="xs"
                  icon="lucide-x"
                  class="pv-chip-x"
                  :aria-label="__('Remove {0}', [v.field])"
                  @click="removeFrom('values', v.field)"
                />
              </div>
              <PivotFieldPicker
                :fields="pickableFields('values')"
                @select="(f) => addTo('values', f)"
                @opened="pickerOpenCount++"
                @closed="pickerOpenCount--"
              >
                <template #default="{ isOpen }">
                  <Button
                    size="sm"
                    :variant="isOpen ? 'subtle' : 'ghost'"
                    icon="lucide-plus"
                    :label="__('Add field')"
                    aria-haspopup="listbox"
                    :aria-expanded="isOpen"
                    class="pv-add-btn"
                  />
                </template>
              </PivotFieldPicker>
            </div>
          </div>
        </div>

        <div v-if="previewTable.length" class="flex flex-col gap-1.5">
          <div class="flex items-baseline gap-1.5">
            <FormLabel :label="__('Preview')" />
            <span class="text-sm text-ink-gray-5">{{ __('(first 6 rows)') }}</span>
          </div>
          <div class="max-h-50 overflow-auto rounded-4 border border-outline-gray-2">
            <table class="w-full border-collapse text-xs">
              <thead>
                <tr>
                  <th v-for="(h, i) in previewTable[0]" :key="i" class="pv-th">{{ h }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(row, ri) in previewTable.slice(1)"
                  :key="ri"
                  :class="{ 'pv-total-row': ri === previewTable.length - 2 }"
                >
                  <td
                    v-for="(cell, ci) in row"
                    :key="ci"
                    class="pv-td"
                    :class="{ 'pv-td--num': typeof cell === 'number' }"
                  >
                    {{ typeof cell === 'number' ? Number(cell.toPrecision(15)) : cell }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </template>

    <template #actions>
      <div class="flex flex-row-reverse gap-2">
        <Button
          variant="solid"
          :disabled="!canCreate"
          :label="pivotId ? __('Update pivot') : __('Create pivot')"
          @click="onConfirm"
        />
        <Button @click="show = false">{{ __('Cancel') }}</Button>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog, Dropdown, ErrorMessage, FormControl, FormLabel } from 'frappe-ui'
import { DialogDescription } from 'reka-ui'
import { computed, ref, watch } from 'vue'

import { guessHasHeader } from '../../engine/data-shape.js'
import {
  AGG_OPTIONS,
  computePivot,
  parseRangeRect,
  pivotFieldNames,
  rangeReader,
  type PivotSpec,
  type PivotValue,
} from '../../engine/pivot.js'
import type { Rect } from '../../engine/types.js'
import PivotFieldPicker from './PivotFieldPicker.vue'

type PivotValueField = Required<PivotValue>
type PivotBucket = 'rows' | 'cols' | 'values'

const props = withDefaults(
  defineProps<{
    modelValue?: boolean
    readRange: (sheet: string, rect: Rect) => Promise<unknown[][] | null> | unknown[][] | null
    sheetNames?: string[]
    currentSheet?: string
    initialRange?: string
    pivotId?: string
    existingConfig?: PivotSpec | null
  }>(),
  {
    modelValue: false,
    sheetNames: () => [],
    currentSheet: '',
    initialRange: '',
    pivotId: '',
    existingConfig: null,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  confirm: [config: PivotSpec & { id?: string }]
}>()

const show = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
})

const rangeInput = ref('')
const rangeError = ref('')
const availableFields = ref<string[]>([])
const rowFields = ref<string[]>([])
const colFields = ref<string[]>([])
const valueFields = ref<PivotValueField[]>([])
const hasHeader = ref(true)
let headerSetByHand = false

const pickerOpenCount = ref(0)

const sourceSheetInput = ref('')

const sheetOptions = computed(() => {
  return props.sheetNames.map((n) => ({ label: n, value: n }))
})

watch(show, (open) => {
  if (!open) return
  headerSetByHand = false
  if (props.existingConfig) {
    const c = props.existingConfig
    hasHeader.value = c.hasHeader !== false
    rangeInput.value = c.sourceRange || ''
    rowFields.value = [...(c.rows || [])]
    colFields.value = [...(c.cols || [])]
    valueFields.value = (c.values || []).map((v) => ({ field: v.field, agg: v.agg || 'sum' }))
    sourceSheetInput.value = _pickSourceSheet(c)
    detectFields()
  } else {
    rangeInput.value = props.initialRange || ''
    hasHeader.value = true
    sourceSheetInput.value = props.currentSheet || sheetOptions.value[0]?.value || ''
    rowFields.value = []
    colFields.value = []
    valueFields.value = []
    availableFields.value = []
    if (rangeInput.value) detectFields()
  }
})

function _pickSourceSheet(cfg: PivotSpec | null) {
  const saved = cfg?.sourceSheet
  if (saved && saved !== cfg?.outputSheet) return saved
  const all = sheetOptions.value.map((o) => o.value)
  return all.find((n) => n !== cfg?.outputSheet) || saved || props.currentSheet || ''
}

const source = ref<{ key: string; read: ReturnType<typeof rangeReader> } | null>(null)
const _sourceKey = () => `${sourceSheetInput.value}\0${rangeInput.value.trim()}`

async function _parseFields() {
  const range = rangeInput.value.trim()
  if (!range) {
    rangeError.value = 'Enter a range first.'
    return false
  }
  const rect = parseRangeRect(range)
  const key = _sourceKey()
  const data = rect ? await props.readRange(sourceSheetInput.value, rect) : null
  if (key !== _sourceKey()) return false
  if (!rect || !data || !data[0]) {
    rangeError.value = 'Could not read range.'
    return false
  }
  rangeError.value = ''
  source.value = { key, read: rangeReader(rect, data) }
  if (!props.existingConfig && !headerSetByHand) hasHeader.value = guessHasHeader(data)
  const names: string[] = pivotFieldNames(data[0], hasHeader.value)
  availableFields.value = names.filter((_, i) =>
    hasHeader.value ? data[0][i] !== '' : data.some((row) => row[i] !== '' && row[i] != null),
  )
  return true
}

function onHeaderToggle() {
  headerSetByHand = true
  _parseFields()
    .then((ok) => {
      if (!ok) return
      const have = new Set(availableFields.value)
      rowFields.value = rowFields.value.filter((f) => have.has(f))
      colFields.value = colFields.value.filter((f) => have.has(f))
      valueFields.value = valueFields.value.filter((v) => have.has(v.field))
    })
    .catch((e) => {
      rangeError.value = 'Could not read range.'
      console.error('[sheets] reading the pivot source failed', e)
    })
}

function detectFields() {
  _parseFields().catch((e) => {
    rangeError.value = 'Could not read range.'
    console.error('[sheets] reading the pivot source failed', e)
  })
}

function pickableFields(bucket: PivotBucket) {
  const taken =
    bucket === 'rows'
      ? new Set(rowFields.value)
      : bucket === 'cols'
        ? new Set(colFields.value)
        : new Set(valueFields.value.map((v) => v.field))
  return availableFields.value.filter((f) => !taken.has(f))
}

function addTo(bucket: PivotBucket, f: string) {
  if (bucket === 'rows' && !rowFields.value.includes(f)) rowFields.value.push(f)
  if (bucket === 'cols' && !colFields.value.includes(f)) colFields.value.push(f)
  if (bucket === 'values' && !valueFields.value.some((v) => v.field === f))
    valueFields.value.push({ field: f, agg: 'sum' })
}

function removeFrom(bucket: PivotBucket, f: string) {
  if (bucket === 'rows') rowFields.value = rowFields.value.filter((x) => x !== f)
  if (bucket === 'cols') colFields.value = colFields.value.filter((x) => x !== f)
  if (bucket === 'values') valueFields.value = valueFields.value.filter((v) => v.field !== f)
}

function aggOpts(v: PivotValueField) {
  return AGG_OPTIONS.map((o: { label: string; value: string }) => ({
    label: o.label,
    onClick: () => {
      v.agg = o.value
    },
  }))
}

function onAggDropdownToggle(open: boolean) {
  pickerOpenCount.value += open ? 1 : -1
}

const previewTable = computed(() => {
  if (!rowFields.value.length || !valueFields.value.length || !rangeInput.value) return []
  const src = source.value
  if (!src || src.key !== _sourceKey()) return []
  const config = {
    sourceSheet: sourceSheetInput.value,
    sourceRange: rangeInput.value.trim(),
    hasHeader: hasHeader.value,
    rows: rowFields.value,
    cols: colFields.value,
    values: valueFields.value,
  }
  const table = computePivot(config, src.read)
  return table.slice(0, 7)
})

const canCreate = computed(
  () =>
    availableFields.value.length > 0 &&
    rowFields.value.length > 0 &&
    valueFields.value.length > 0 &&
    !rangeError.value,
)

function onConfirm() {
  if (!canCreate.value) return
  emit('confirm', {
    id: props.pivotId || undefined,
    sourceSheet: sourceSheetInput.value,
    sourceRange: rangeInput.value.trim(),
    hasHeader: hasHeader.value,
    rows: [...rowFields.value],
    cols: [...colFields.value],
    values: valueFields.value.map((v) => ({ ...v })),
  })
  show.value = false
}
</script>

<style scoped>
.pv-bucket {
  @apply flex min-h-25 flex-col rounded-4 border border-outline-gray-2 px-2.5 pb-2 pt-2.5;
}
.pv-bucket-label {
  @apply mb-2 flex items-center gap-1 text-sm text-ink-gray-6;
}
.pv-bucket-body {
  @apply flex flex-1 flex-col gap-1;
}

.pv-chip {
  @apply flex items-center gap-1 rounded-3 bg-surface-gray-2 py-0.5 pl-2 pr-1.5 text-xs text-ink-gray-8;
}
.pv-chip--value {
  @apply pl-1;
}
.pv-chip-label {
  @apply flex-1 truncate;
}
.pv-chip-x,
.pv-agg-btn {
  @apply shrink-0;
}

.pv-add-btn {
  @apply mt-0.5;
}
.pv-add-btn :deep(button) {
  @apply text-xs text-ink-gray-5;
}

.pv-th {
  @apply sticky top-0 whitespace-nowrap border-b border-outline-gray-2 bg-surface-gray-2 px-2.5 py-1.5 text-left text-xs-semibold text-ink-gray-7;
}
.pv-td {
  @apply whitespace-nowrap border-b border-outline-gray-1 px-2.5 py-1 text-ink-gray-8;
}
.pv-td--num {
  @apply text-right tabular-nums;
}
.pv-total-row .pv-td {
  @apply bg-surface-gray-1 text-xs-semibold;
}
</style>
