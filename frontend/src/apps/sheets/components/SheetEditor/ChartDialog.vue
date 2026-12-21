<template>
  <Dialog v-model:open="show" :title="chartId ? __('Edit chart') : __('Insert chart')" size="4xl">
    <template #default>
      <DialogDescription class="sr-only">{{
        __('Choose the data range and the type of the chart.')
      }}</DialogDescription>
      <div class="cd-body">
        <div class="cd-section">
          <p class="cd-label">{{ __('Source range') }}</p>
          <div class="cd-range-row">
            <FormControl
              v-model="rangeInput"
              type="text"
              :placeholder="__('e.g. A1:D20')"
              class="cd-range-input"
              @blur="detect"
              @keydown.enter.prevent="detect"
            />
            <Button size="sm" variant="outline" :label="__('Detect')" @click="detect" />
            <FormControl
              type="checkbox"
              v-model="hasHeader"
              :label="__('First row is header')"
              class="cd-header-toggle"
              @change="onHeaderToggle"
            />
          </div>
          <p v-if="rangeError" class="cd-error">{{ rangeError }}</p>
        </div>

        <div class="cd-section">
          <p class="cd-label">{{ __('Chart type') }}</p>
          <div class="cd-type-grid">
            <button
              v-for="t in CHART_TYPES"
              :key="t"
              class="cd-type-btn"
              :class="{ 'cd-type-btn--active': chartType === t }"
              @click="chartType = t"
            >
              <span :class="[CHART_ICONS[t], 'cd-type-icon']" aria-hidden="true" />
              <span>{{ _label(t) }}</span>
            </button>
          </div>
        </div>

        <div v-if="columns.length" class="cd-grid">
          <div class="cd-encoding">
            <p class="cd-label">{{ __('Title') }}</p>
            <FormControl v-model="title" type="text" :placeholder="__('(optional)')" />

            <p class="cd-label" style="margin-top: 14px">
              {{ chartType === 'pie' ? __('Labels') : __('X axis') }}
            </p>
            <Combobox
              :model-value="String(xCol)"
              :options="columnOptions"
              trigger="button"
              :placeholder="__('Pick a column')"
              @update:model-value="onXAxisChange"
            />

            <p class="cd-label" style="margin-top: 14px">
              {{ chartType === 'pie' ? __('Aggregate slices') : __('Aggregate') }}
            </p>
            <FormControl type="select" v-model="opts.aggregate" :options="CHART_AGGREGATIONS" />
            <p v-if="opts.aggregate !== 'none'" class="cd-hint">
              {{
                chartType === 'pie'
                  ? __('Rows sharing the same label are grouped and summarised.')
                  : __('Rows sharing the same X value are grouped and summarised.')
              }}
            </p>

            <div class="cd-series-head" style="margin-top: 14px">
              <p class="cd-label" style="margin: 0">
                {{ chartType === 'pie' ? __('Values') : __('Series') }}
                <span class="cd-series-count">{{ yCols.length }} / {{ columns.length - 1 }}</span>
              </p>
              <Button
                size="sm"
                variant="ghost"
                :label="__('Numeric only')"
                @click="selectNumericSeries"
              />
            </div>
            <FormControl
              v-model="seriesFilter"
              type="text"
              :placeholder="__('Filter columns…')"
              class="cd-series-filter"
            />
            <div class="cd-series-list" ref="seriesListRef">
              <div class="cd-series-row cd-series-row--master" @click="toggleMasterSelection">
                <FormControl
                  type="checkbox"
                  :model-value="masterCheckState === 'all'"
                  @update:model-value="toggleMasterSelection"
                  @click.stop
                />
                <span class="cd-series-label">
                  <strong>{{ masterCheckLabel }}</strong>
                </span>
              </div>
              <div
                v-for="col in filteredColumns"
                :key="col.idx"
                class="cd-series-row"
                :class="{ 'cd-series-row--disabled': col.idx === xCol }"
                @click="col.idx !== xCol && _toggleY(col.idx)"
              >
                <FormControl
                  type="checkbox"
                  :model-value="yCols.includes(col.idx)"
                  :disabled="col.idx === xCol"
                  @update:model-value="_toggleY(col.idx)"
                  @click.stop
                />
                <span class="cd-series-label">{{ col.label }}</span>
                <span v-if="col.isNumeric" class="cd-series-tag">#</span>
              </div>
              <div v-if="!filteredColumns.length" class="cd-series-empty">
                {{ __('No columns match "{0}"', [seriesFilter]) }}
              </div>
            </div>

            <p class="cd-label" style="margin-top: 14px">{{ __('Options') }}</p>
            <div class="cd-options">
              <FormControl
                v-if="chartType !== 'pie'"
                type="checkbox"
                v-model="opts.showLegend"
                :label="__('Show legend')"
              />
              <FormControl
                type="checkbox"
                v-model="opts.dataLabels"
                :label="__('Show data labels')"
              />
              <FormControl
                v-if="chartType !== 'pie'"
                type="checkbox"
                v-model="opts.gridLines"
                :label="__('Show grid lines')"
              />
              <FormControl
                v-if="chartType === 'line' || chartType === 'area'"
                type="checkbox"
                v-model="opts.smooth"
                :label="__('Smooth curves')"
              />
              <FormControl
                v-if="chartType === 'bar' || chartType === 'area'"
                type="checkbox"
                v-model="opts.stacked"
                :label="__('Stacked')"
              />
            </div>

            <div class="cd-colors-head" style="margin-top: 14px">
              <p class="cd-label" style="margin: 0">{{ __('Colors') }}</p>
              <Button
                v-if="hasCustomColors"
                size="sm"
                variant="ghost"
                :label="__('Reset')"
                @click="resetColors"
              />
            </div>
            <div class="cd-palettes">
              <button
                type="button"
                class="cd-palette"
                :class="{ 'cd-palette--active': !hasCustomColors }"
                :title="__('Default')"
                @click="resetColors"
              >
                <span
                  v-for="(c, i) in defaultColors.slice(0, 5)"
                  :key="i"
                  class="cd-palette-stop"
                  :style="{ background: c }"
                />
              </button>
              <button
                v-for="p in CHART_PALETTES"
                :key="p.name"
                type="button"
                class="cd-palette"
                :class="{ 'cd-palette--active': activePaletteName === p.name }"
                :title="p.name"
                @click="applyPalette(p)"
              >
                <span
                  v-for="(c, i) in p.colors.slice(0, 5)"
                  :key="i"
                  class="cd-palette-stop"
                  :style="{ background: c }"
                />
              </button>
            </div>
            <div
              v-if="chartType !== 'pie' && selectedSeries.length && effectiveColors.length"
              class="cd-series-colors"
            >
              <div v-for="s in selectedSeries" :key="s.idx" class="cd-series-color">
                <ColorPicker
                  :model-value="s.color"
                  :title="__('{0} colour', [s.label])"
                  :fallback="s.color"
                  @update:model-value="setSeriesColor(s.idx, $event)"
                />
                <span class="cd-series-color-label">{{ s.label }}</span>
              </div>
            </div>
          </div>

          <div class="cd-preview">
            <p class="cd-label">{{ __('Preview') }}</p>
            <div class="cd-preview-frame">
              <ChartView
                v-if="previewConfig"
                :config="previewConfig"
                :matrix="previewMatrix"
                :num-fmts="numFmts"
                width="auto"
                height="auto"
              />
              <div v-else class="cd-preview-placeholder">
                {{ __('Pick a series to see a preview') }}
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <template #actions>
      <div class="flex flex-row-reverse gap-2">
        <Button
          variant="solid"
          :disabled="!canCommit"
          :label="chartId ? __('Update chart') : __('Insert chart')"
          @click="onConfirm"
        />
        <Button @click="show = false">{{ __('Cancel') }}</Button>
      </div>
    </template>
  </Dialog>
</template>

<script setup>
import { Button, Combobox, Dialog, FormControl } from 'frappe-ui'
import { DialogDescription } from 'reka-ui'
import {
  computed,
  defineAsyncComponent,
  effectScope,
  onScopeDispose,
  reactive,
  ref,
  shallowRef,
  watch,
} from 'vue'

import { CHART_AGGREGATIONS, CHART_PALETTES, CHART_TYPES } from '../../engine/charts.js'
import { columnShapes, guessEncoding, guessHasHeader } from '../../engine/data-shape.js'
import { parseCellId } from '../../utils/cells.js'
import ColorPicker from './ColorPicker.vue'

const ChartView = defineAsyncComponent(() => import('./ChartView.vue'))

const CHART_ICONS = {
  line: 'lucide-trending-up',
  bar: 'lucide-chart-column',
  area: 'lucide-activity',
  pie: 'lucide-chart-pie',
  scatter: 'lucide-git-commit-horizontal',
}

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  readRange: { type: Function, required: true },
  usedExtent: { type: Function, required: true },
  currentSheet: { type: String, default: '' },
  initialRange: { type: String, default: '' },
  chartId: { type: String, default: '' },
  existingConfig: { type: Object, default: null },
})
const emit = defineEmits(['update:modelValue', 'confirm'])

const show = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})

const rangeInput = ref('')
const rangeError = ref('')
const chartType = ref('bar')
const title = ref('')
const hasHeader = ref(true)
const xCol = ref(0)
const yCols = ref([])
const opts = reactive({
  showLegend: true,
  smooth: false,
  stacked: false,
  dataLabels: true,
  gridLines: true,
  colorScheme: undefined,
  aggregate: 'none',
})

const matrix = ref([])
const numFmts = ref(null)
const columns = ref([])
const seriesFilter = ref('')

let headerSetByHand = false
let encodingSetByHand = false
let detectedRange = ''

watch(show, (open) => {
  if (!open) return
  headerSetByHand = false
  encodingSetByHand = false
  detectedRange = ''
  if (props.existingConfig) {
    const c = props.existingConfig
    rangeInput.value = c.sourceRange || ''
    chartType.value = c.chartType || 'bar'
    title.value = c.title || ''
    hasHeader.value = c.hasHeader !== false
    xCol.value = c.encoding?.x ?? 0
    yCols.value = c.encoding?.y ? [...c.encoding.y] : []
    Object.assign(opts, {
      showLegend: true,
      smooth: false,
      stacked: false,
      dataLabels: false,
      gridLines: true,
      colorScheme: undefined,
      aggregate: 'none',
      ...c.options,
    })
    detect()
  } else {
    rangeInput.value = props.initialRange || ''
    chartType.value = 'bar'
    title.value = ''
    hasHeader.value = true
    xCol.value = 0
    yCols.value = []
    Object.assign(opts, {
      showLegend: true,
      smooth: false,
      stacked: false,
      dataLabels: true,
      gridLines: true,
      colorScheme: undefined,
      aggregate: 'none',
    })
    if (rangeInput.value) detect()
  }
})

let _detectSeq = 0

async function detect() {
  const mine = ++_detectSeq
  let range = rangeInput.value.trim()
  if (!range) {
    range = _autoDetectRange()
    if (!range) {
      rangeError.value = 'No data found on this sheet. Type a range like A1:D20.'
      matrix.value = []
      columns.value = []
      return
    }
    rangeInput.value = range
  }
  const [start, end] = range.includes(':') ? range.split(':') : [range, range]
  const a = parseCellId(start.trim().toUpperCase()),
    b = parseCellId(end.trim().toUpperCase())
  const read =
    a && b
      ? await props.readRange(props.currentSheet, {
          r0: Math.min(a.row, b.row),
          c0: Math.min(a.col, b.col),
          r1: Math.max(a.row, b.row),
          c1: Math.max(a.col, b.col),
        })
      : null
  if (mine !== _detectSeq) return
  const data = read?.displays
  if (!data || !data.length) {
    rangeError.value = 'Could not read range.'
    matrix.value = []
    columns.value = []
    return
  }
  rangeError.value = ''
  matrix.value = data
  numFmts.value = read.numFmts ?? null
  const rangeKey = range.toUpperCase()
  if (rangeKey !== detectedRange) {
    encodingSetByHand = false
    detectedRange = rangeKey
  }
  if (!props.existingConfig && !headerSetByHand) hasHeader.value = guessHasHeader(data)
  const header = hasHeader.value ? data[0] : null
  columns.value = columnShapes(data, hasHeader.value ? 1 : 0).map((c) => ({
    ...c,
    label: header?.[c.idx] ? String(header[c.idx]) : `Column ${_colLetter(c.idx)}`,
  }))
  if (props.existingConfig ? yCols.value.length === 0 : !encodingSetByHand) {
    const guess = guessEncoding(columns.value)
    xCol.value = guess.x
    yCols.value = guess.y
  }
}

function onHeaderToggle() {
  headerSetByHand = true
  detect()
}

const columnOptions = computed(() =>
  columns.value.map((c) => ({ label: c.label, value: String(c.idx) })),
)

function onXAxisChange(opt) {
  if (!opt) return
  encodingSetByHand = true
  xCol.value = parseInt(opt, 10)
  if (yCols.value.includes(xCol.value)) {
    yCols.value = yCols.value.filter((v) => v !== xCol.value)
  }
}

const filteredColumns = computed(() => {
  const q = seriesFilter.value.trim().toLowerCase()
  if (!q) return columns.value
  return columns.value.filter((c) => c.label.toLowerCase().includes(q))
})

function _toggleY(idx) {
  encodingSetByHand = true
  if (yCols.value.includes(idx)) yCols.value = yCols.value.filter((v) => v !== idx)
  else yCols.value = [...yCols.value, idx].sort((a, b) => a - b)
}

function selectNumericSeries() {
  encodingSetByHand = true
  yCols.value = columns.value.filter((c) => c.idx !== xCol.value && c.isNumeric).map((c) => c.idx)
}

const chartTokens = shallowRef(null)
const tokenScope = effectScope()
onScopeDispose(() => tokenScope.stop())
watch(
  () => props.modelValue,
  async (open) => {
    if (!open || chartTokens.value) return
    const { useChartTokens } = await import('frappe-ui/charts')
    chartTokens.value ??= tokenScope.run(() => useChartTokens(ref()).tokens)
  },
  { immediate: true },
)
const defaultColors = computed(() => chartTokens.value?.value.categorical ?? [])
const effectiveColors = computed(() =>
  opts.colorScheme && opts.colorScheme.length ? opts.colorScheme : defaultColors.value,
)
const hasCustomColors = computed(
  () => Array.isArray(opts.colorScheme) && opts.colorScheme.length > 0,
)

const activePaletteName = computed(() => {
  if (!hasCustomColors.value) return null
  const cur = opts.colorScheme
  const match = CHART_PALETTES.find(
    (p) =>
      p.colors.length === cur.length &&
      p.colors.every((c, i) => c.toLowerCase() === String(cur[i]).toLowerCase()),
  )
  return match ? match.name : null
})

const selectedSeries = computed(() =>
  yCols.value.map((idx, pos) => ({
    idx,
    label: columns.value.find((c) => c.idx === idx)?.label || `Column ${_colLetter(idx)}`,
    color: effectiveColors.value[pos % effectiveColors.value.length],
  })),
)

function applyPalette(p) {
  opts.colorScheme = [...p.colors]
}

function setSeriesColor(colIdx, hex) {
  const pos = yCols.value.indexOf(colIdx)
  if (pos < 0) return
  const base = [...effectiveColors.value]
  const fill = defaultColors.value.length ? defaultColors.value : [hex]
  while (base.length <= pos) base.push(fill[base.length % fill.length])
  base[pos] = hex
  opts.colorScheme = base
}

function resetColors() {
  opts.colorScheme = undefined
}

const _selectableVisible = computed(() => filteredColumns.value.filter((c) => c.idx !== xCol.value))
const masterCheckState = computed(() => {
  const sel = _selectableVisible.value
  if (!sel.length) return 'none'
  const selectedHere = sel.filter((c) => yCols.value.includes(c.idx)).length
  if (selectedHere === 0) return 'none'
  if (selectedHere === sel.length) return 'all'
  return 'some'
})
const masterCheckLabel = computed(() => {
  if (masterCheckState.value === 'all')
    return seriesFilter.value ? 'Deselect visible' : 'Deselect all'
  if (masterCheckState.value === 'some') return 'Deselect visible'
  return seriesFilter.value ? 'Select visible' : 'Select all'
})

function toggleMasterSelection() {
  encodingSetByHand = true
  const visibleIdx = _selectableVisible.value.map((c) => c.idx)
  if (masterCheckState.value === 'all') {
    yCols.value = yCols.value.filter((idx) => !visibleIdx.includes(idx))
  } else {
    const merged = new Set(yCols.value)
    for (const idx of visibleIdx) merged.add(idx)
    yCols.value = [...merged].sort((a, b) => a - b)
  }
}

const previewConfig = computed(() => {
  if (!matrix.value.length || !yCols.value.length) return null
  return {
    chartType: chartType.value,
    title: title.value,
    hasHeader: hasHeader.value,
    encoding: { x: xCol.value, y: yCols.value },
    options: { ...opts },
  }
})
const previewMatrix = computed(() => matrix.value)

const canCommit = computed(
  () => !!previewConfig.value && !rangeError.value && rangeInput.value.trim().length > 0,
)

function onConfirm() {
  if (!canCommit.value) return
  emit('confirm', {
    id: props.chartId || undefined,
    sourceSheet: props.currentSheet,
    sourceRange: rangeInput.value.trim(),
    chartType: chartType.value,
    title: title.value,
    hasHeader: hasHeader.value,
    encoding: { x: xCol.value, y: [...yCols.value] },
    options: JSON.parse(JSON.stringify({ ...opts })),
  })
  show.value = false
}

function _label(t) {
  return t.charAt(0).toUpperCase() + t.slice(1)
}
function _colLetter(idx) {
  let n = idx + 1,
    s = ''
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

function _autoDetectRange() {
  const ext = props.usedExtent()
  if (!ext) return ''
  return `A1:${_colLetter(ext.maxCol)}${ext.maxRow + 1}`
}
</script>

<style scoped>
.cd-body {
  max-height: calc(100dvh - 18rem);
  min-height: 12rem;
  overflow-y: auto;
  margin: -4px;
  padding: 4px;
}
.cd-section {
  margin-bottom: 18px;
}
.cd-label {
  @apply text-2xs;
  font-weight: 600;
  color: var(--ink-gray-6);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  margin: 0 0 6px;
}

.cd-range-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.cd-range-input {
  flex: 1;
}
.cd-header-toggle {
  flex-shrink: 0;
}
.cd-error {
  @apply text-xs;
  color: var(--ink-red-5);
  margin: 4px 0 0;
}
.cd-hint {
  @apply text-2xs;
  color: var(--ink-gray-5);
  margin: 5px 0 0;
  line-height: 1.4;
}

.cd-type-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 8px;
}
.cd-type-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 12px 8px;
  cursor: pointer;
  background: var(--surface-base);
  border: 1px solid var(--outline-gray-2);
  font: inherit;
  @apply rounded-4 text-xs;
  color: var(--ink-gray-7);
  transition:
    background 0.12s,
    border-color 0.12s,
    color 0.12s;
}
.cd-type-btn:hover {
  background: var(--surface-gray-2);
  border-color: var(--outline-gray-3);
}
.cd-type-btn--active {
  background: var(--surface-gray-3);
  border-color: var(--outline-gray-4);
  color: var(--ink-gray-9);
  font-weight: 500;
}
.cd-type-icon {
  width: 18px;
  height: 18px;
}

.cd-grid {
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  gap: 18px;
  align-items: stretch;
  min-height: 380px;
}
.cd-encoding {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.cd-series-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.cd-series-count {
  @apply text-2xs;
  font-weight: 500;
  color: var(--ink-gray-5);
  margin-left: 6px;
  letter-spacing: 0;
}
.cd-series-filter {
  margin-bottom: 6px;
}

.cd-series-list {
  @apply rounded-4;
  border: 1px solid var(--outline-gray-2);
  padding: 6px;
  max-height: 220px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.cd-series-row {
  @apply rounded-1 text-sm;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 6px;
  color: var(--ink-gray-8);
  cursor: pointer;
}
.cd-series-row:hover {
  background: var(--surface-gray-2);
}
.cd-series-row--master {
  @apply shadow-sm rounded-tl-4 rounded-tr-4;
  position: sticky;
  top: -6px;
  background: var(--surface-elevation-2);
  border-bottom: 1px solid var(--outline-gray-2);
  margin: -6px -6px 4px;
  padding: 8px 12px;
  z-index: var(--sn-z-raised);
}
.cd-series-row--master strong {
  color: var(--ink-gray-7);
  font-weight: 500;
}
.cd-series-row--master:hover {
  background: var(--surface-gray-1);
}
.cd-series-row--disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.cd-series-row--disabled:hover {
  background: transparent;
}
.cd-series-label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cd-series-tag {
  @apply text-2xs rounded-1;
  padding: 1px 5px;
  background: var(--surface-gray-2);
  color: var(--ink-gray-6);
  font-weight: 600;
}
.cd-series-empty {
  @apply text-xs;
  padding: 12px 6px;
  text-align: center;
  color: var(--ink-gray-5);
}

.cd-options {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.cd-colors-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.cd-palettes {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.cd-palette {
  @apply rounded-3;
  display: flex;
  overflow: hidden;
  cursor: pointer;
  height: 24px;
  width: 56px;
  padding: 0;
  background: none;
  border: 1px solid var(--outline-gray-2);
  transition:
    border-color 0.12s,
    box-shadow 0.12s;
}
.cd-palette:hover {
  border-color: var(--outline-gray-3);
}
.cd-palette--active {
  border-color: var(--outline-gray-4);
  box-shadow: 0 0 0 2px var(--surface-gray-3);
}
.cd-palette-stop {
  flex: 1;
}

.cd-series-colors {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
}
.cd-series-color {
  @apply text-sm;
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--ink-gray-8);
  min-width: 0;
}
.cd-series-color-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cd-preview {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.cd-preview-frame {
  @apply rounded-4;
  flex: 1;
  background: var(--surface-gray-1);
  border: 1px solid var(--outline-gray-2);
  min-height: 320px;
  display: flex;
  align-items: stretch;
  justify-content: stretch;
  overflow: hidden;
  padding: 8px;
}
.cd-preview-frame > * {
  flex: 1;
  min-width: 0;
  min-height: 0;
}
.cd-preview-placeholder {
  @apply text-xs;
  color: var(--ink-gray-5);
}
</style>
