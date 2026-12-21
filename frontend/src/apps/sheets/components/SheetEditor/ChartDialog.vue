<template>
  <Dialog v-model:open="show" :title="chartId ? __('Edit chart') : __('Insert chart')" size="4xl">
    <template #default>
      <DialogDescription class="sr-only">{{
        __('Choose the data range and the type of the chart.')
      }}</DialogDescription>
      <div class="-m-1 flex max-h-[calc(100dvh-18rem)] min-h-48 flex-col gap-4 overflow-y-auto p-1">
        <div class="flex flex-col gap-1.5">
          <div class="flex items-end gap-2.5">
            <FormControl
              v-model="rangeInput"
              type="text"
              :label="__('Source range')"
              :placeholder="__('e.g. A1:D20')"
              class="flex-1"
              @blur="detect"
              @keydown.enter.prevent="detect"
            />
            <Button size="sm" variant="outline" :label="__('Detect')" @click="detect" />
            <div class="flex h-7 shrink-0 items-center">
              <FormControl
                type="checkbox"
                v-model="hasHeader"
                :label="__('First row is header')"
                @change="onHeaderToggle"
              />
            </div>
          </div>
          <ErrorMessage :message="rangeError" />
        </div>

        <div class="flex flex-col gap-1.5">
          <FormLabel :label="__('Chart type')" />
          <div class="grid grid-cols-5 gap-2">
            <button
              v-for="t in CHART_TYPES"
              :key="t"
              class="flex cursor-pointer flex-col items-center gap-1.5 rounded-4 border px-2 py-3 transition-colors"
              :class="
                chartType === t
                  ? 'border-outline-gray-4 bg-surface-gray-3 text-ink-gray-9 text-xs-medium'
                  : 'border-outline-gray-2 bg-surface-base text-ink-gray-7 hover:border-outline-gray-3 hover:bg-surface-gray-2 text-xs'
              "
              @click="chartType = t"
            >
              <span :class="[CHART_ICONS[t], 'size-4.5']" aria-hidden="true" />
              <span>{{ _label(t) }}</span>
            </button>
          </div>
        </div>

        <div v-if="columns.length" class="flex min-h-95 shrink-0 gap-4.5">
          <div class="flex w-75 shrink-0 flex-col gap-4">
            <FormControl
              v-model="title"
              type="text"
              :label="__('Title')"
              :placeholder="__('(optional)')"
            />

            <Combobox
              :model-value="String(xCol)"
              :options="columnOptions"
              trigger="button"
              :label="chartType === 'pie' ? __('Labels') : __('X axis')"
              :placeholder="__('Pick a column')"
              @update:model-value="onXAxisChange"
            />

            <FormControl
              type="select"
              v-model="opts.aggregate"
              :label="chartType === 'pie' ? __('Aggregate slices') : __('Aggregate')"
              :options="CHART_AGGREGATIONS"
              :description="
                opts.aggregate === 'none'
                  ? undefined
                  : chartType === 'pie'
                    ? __('Rows sharing the same label are grouped and summarised.')
                    : __('Rows sharing the same X value are grouped and summarised.')
              "
            />

            <div class="flex flex-col gap-1.5">
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-baseline gap-1.5">
                  <FormLabel :label="chartType === 'pie' ? __('Values') : __('Series')" />
                  <span class="text-sm text-ink-gray-5"
                    >{{ yCols.length }} / {{ columns.length - 1 }}</span
                  >
                </div>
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
                :aria-label="__('Filter columns')"
              />
              <div
                class="flex max-h-55 flex-col gap-0.5 overflow-y-auto rounded-4 border border-outline-gray-2 p-1.5"
                ref="seriesListRef"
              >
                <div class="cd-series-row cd-series-row--master" @click="toggleMasterSelection">
                  <FormControl
                    type="checkbox"
                    :model-value="masterCheckState === 'all'"
                    @update:model-value="toggleMasterSelection"
                    @click.stop
                  />
                  <span class="flex-1 truncate text-sm-medium text-ink-gray-7">
                    {{ masterCheckLabel }}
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
                  <span class="flex-1 truncate">{{ col.label }}</span>
                  <span
                    v-if="col.isNumeric"
                    class="rounded-1 bg-surface-gray-2 px-1.5 text-2xs-semibold text-ink-gray-6"
                    >#</span
                  >
                </div>
                <div
                  v-if="!filteredColumns.length"
                  class="px-1.5 py-3 text-center text-xs text-ink-gray-5"
                >
                  {{ __('No columns match "{0}"', [seriesFilter]) }}
                </div>
              </div>
            </div>

            <div class="flex flex-col gap-1.5">
              <FormLabel :label="__('Options')" />
              <div class="flex flex-col gap-1">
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
            </div>

            <div class="flex flex-col gap-1.5">
              <div class="flex min-h-7 items-center justify-between gap-2">
                <FormLabel :label="__('Colors')" />
                <Button
                  v-if="hasCustomColors"
                  size="sm"
                  variant="ghost"
                  :label="__('Reset')"
                  @click="resetColors"
                />
              </div>
              <div class="flex flex-wrap gap-1.5">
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
                    class="flex-1"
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
                    class="flex-1"
                    :style="{ background: c }"
                  />
                </button>
              </div>
              <div
                v-if="chartType !== 'pie' && selectedSeries.length && effectiveColors.length"
                class="mt-0.5 flex flex-col gap-1"
              >
                <div
                  v-for="s in selectedSeries"
                  :key="s.idx"
                  class="cd-series-color flex min-w-0 items-center gap-2 text-sm text-ink-gray-8"
                >
                  <ColorPicker
                    :model-value="s.color"
                    :title="__('{0} colour', [s.label])"
                    :fallback="s.color"
                    @update:model-value="setSeriesColor(s.idx, $event)"
                  />
                  <span class="truncate">{{ s.label }}</span>
                </div>
              </div>
            </div>
          </div>

          <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-1.5">
            <FormLabel :label="__('Preview')" />
            <div
              class="cd-preview-frame flex min-h-80 flex-1 items-stretch overflow-hidden rounded-4 border border-outline-gray-2 bg-surface-gray-1 p-2"
            >
              <ChartView
                v-if="previewConfig"
                :config="previewConfig"
                :matrix="previewMatrix"
                :num-fmts="numFmts"
                width="auto"
                height="auto"
              />
              <div v-else class="text-xs text-ink-gray-5">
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
import { Button, Combobox, Dialog, ErrorMessage, FormControl, FormLabel } from 'frappe-ui'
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
.cd-series-row {
  @apply flex cursor-pointer items-center gap-2 rounded-1 px-1.5 py-1.5 text-sm text-ink-gray-8 hover:bg-surface-gray-2;
}
.cd-series-row--master {
  @apply sticky -top-1.5 -mx-1.5 -mt-1.5 mb-1 rounded-t-4 border-b border-outline-gray-2 px-3 py-2 shadow-sm;
  z-index: var(--sn-z-raised);
  background: var(--surface-elevation-2);
}
.cd-series-row--master:hover {
  background: var(--surface-gray-1);
}
.cd-series-row--disabled {
  @apply cursor-not-allowed opacity-50 hover:bg-transparent;
}

.cd-palette {
  @apply flex h-6 w-14 cursor-pointer overflow-hidden rounded-3 border border-outline-gray-2 p-0 hover:border-outline-gray-3;
  transition:
    border-color 0.12s,
    box-shadow 0.12s;
}
.cd-palette--active {
  @apply border-outline-gray-4 hover:border-outline-gray-4;
  box-shadow: 0 0 0 2px var(--surface-gray-3);
}

.cd-preview-frame > * {
  @apply min-h-0 min-w-0 flex-1;
}
</style>
