<template>
  <Dialog v-model:open="show" :title="chartId ? __('Edit chart') : __('Insert chart')" size="4xl">
    <template #default>
      <DialogDescription class="sr-only">{{
        __('Choose the data range and the type of the chart.')
      }}</DialogDescription>
      <div
        class="flex flex-col gap-5 md:grid md:h-112 md:max-h-[calc(100dvh-18rem)] md:min-h-64 md:grid-cols-[minmax(0,1fr)_16rem]"
      >
        <div class="flex min-w-0 flex-col gap-3 md:min-h-0">
          <TabButtons
            :model-value="chartType"
            :options="chartTypeOptions"
            :aria-label="__('Chart type')"
            @update:model-value="(v) => (chartType = String(v))"
          />
          <div
            class="h-72 shrink-0 overflow-hidden rounded-4 border border-outline-gray-2 bg-surface-base p-1 md:h-auto md:min-h-0 md:flex-1"
          >
            <ChartView
              v-if="previewConfig"
              :config="previewConfig"
              :matrix="matrix"
              :num-fmts="numFmts"
              width="auto"
              height="auto"
            />
            <div
              v-else
              class="flex h-full items-center justify-center p-4 text-center text-sm text-ink-gray-5"
            >
              {{ previewHint }}
            </div>
          </div>
        </div>

        <Tabs
          :model-value="settingsTab"
          class="flex min-w-0 flex-col gap-3 md:min-h-0"
          @update:model-value="(v) => (settingsTab = String(v))"
        >
          <TabList variant="subtle" :aria-label="__('Chart settings')">
            <TabTrigger value="setup" :label="__('Setup')" />
            <TabTrigger value="customize" :label="__('Customize')" />
          </TabList>

          <TabPanel
            value="setup"
            class="-m-1 flex-col gap-4 p-1 data-[state=active]:flex md:min-h-0 md:flex-1 md:overflow-y-auto"
          >
            <div class="flex flex-col gap-2">
              <div class="flex items-end gap-2">
                <FormControl
                  v-model="rangeInput"
                  type="text"
                  :label="__('Data range')"
                  :placeholder="__('e.g. A1:D20')"
                  class="min-w-0 flex-1"
                  @blur="detect"
                  @keydown.enter.prevent="detect"
                />
                <Button size="sm" variant="outline" :label="__('Detect')" @click="detect" />
              </div>
              <ErrorMessage :message="rangeError" />
              <Checkbox
                :model-value="hasHeader"
                :label="__('First row is header')"
                @update:model-value="onHeaderToggle"
              />
            </div>

            <template v-if="columns.length">
              <Combobox
                :model-value="String(xCol)"
                :options="columnOptions"
                trigger="button"
                :label="chartType === 'pie' ? __('Labels') : __('X axis')"
                :placeholder="__('Pick a column')"
                @update:model-value="onXAxisChange"
              />

              <div
                class="flex flex-col gap-2"
                role="group"
                :aria-labelledby="`${headingId}-series`"
              >
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-baseline gap-1.5">
                    <span :id="`${headingId}-series`" class="text-sm text-ink-gray-5">{{
                      chartType === 'pie' ? __('Values') : __('Series')
                    }}</span>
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
                <template v-if="filteredColumns.length">
                  <Checkbox
                    :model-value="masterCheckState === 'all'"
                    :indeterminate="masterCheckState === 'some'"
                    :label="seriesFilter ? __('Select visible') : __('Select all')"
                    @update:model-value="toggleMasterSelection"
                  />
                  <div class="-m-1 flex max-h-55 flex-col gap-2 overflow-y-auto p-1">
                    <div
                      v-for="col in filteredColumns"
                      :key="col.idx"
                      class="flex items-center justify-between gap-2"
                    >
                      <Checkbox
                        class="min-w-0 [overflow-wrap:anywhere]"
                        :model-value="yCols.includes(col.idx)"
                        :label="col.label"
                        @update:model-value="_toggleY(col.idx)"
                      />
                      <span
                        v-if="col.isNumeric"
                        class="rounded-1 bg-surface-gray-2 px-1.5 text-2xs-semibold text-ink-gray-6"
                        :title="__('Numbers')"
                        >#</span
                      >
                    </div>
                  </div>
                </template>
                <div v-else class="py-3 text-center text-xs text-ink-gray-5">
                  {{ __('No columns match "{0}"', [seriesFilter]) }}
                </div>
              </div>

              <FormControl
                v-model="opts.aggregate"
                type="select"
                :label="__('Combine rows')"
                :options="CHART_AGGREGATIONS"
                :description="
                  opts.aggregate === 'none'
                    ? undefined
                    : chartType === 'pie'
                      ? __('Rows sharing the same label are grouped and summarised.')
                      : __('Rows sharing the same X value are grouped and summarised.')
                "
              />
            </template>
          </TabPanel>

          <TabPanel
            value="customize"
            class="-m-1 flex-col gap-4 p-1 data-[state=active]:flex md:min-h-0 md:flex-1 md:overflow-y-auto"
          >
            <FormControl
              v-model="title"
              type="text"
              :label="__('Title')"
              :placeholder="__('(optional)')"
            />

            <div class="flex flex-col gap-1" role="group" :aria-labelledby="`${headingId}-display`">
              <span :id="`${headingId}-display`" class="mb-1 text-sm text-ink-gray-5">{{
                __('Display')
              }}</span>
              <Switch v-if="chartType !== 'pie'" v-model="opts.showLegend" :label="__('Legend')" />
              <Switch v-model="opts.dataLabels" :label="__('Data labels')" />
              <Switch
                v-if="chartType !== 'pie'"
                v-model="opts.gridLines"
                :label="__('Grid lines')"
              />
              <Switch
                v-if="chartType === 'line' || chartType === 'area'"
                v-model="opts.smooth"
                :label="__('Smooth curves')"
              />
              <Switch
                v-if="chartType === 'bar' || chartType === 'area'"
                v-model="opts.stacked"
                :label="__('Stacked')"
              />
            </div>

            <div
              class="flex flex-col gap-1.5"
              role="group"
              :aria-labelledby="`${headingId}-colours`"
            >
              <div class="flex min-h-7 items-center justify-between gap-2">
                <span :id="`${headingId}-colours`" class="text-sm text-ink-gray-5">{{
                  __('Colours')
                }}</span>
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
                  v-for="p in paletteChoices"
                  :key="p.name"
                  type="button"
                  class="flex h-6 w-12 overflow-hidden rounded-1 border"
                  :class="
                    p.active
                      ? 'border-outline-gray-5 ring-2 ring-outline-gray-2'
                      : 'border-outline-gray-2 hover:border-outline-gray-3'
                  "
                  :title="p.name"
                  :aria-label="p.name"
                  :aria-pressed="p.active"
                  @click="opts.colorScheme = p.scheme"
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
                class="mt-1 flex flex-col gap-1"
              >
                <div
                  v-for="s in selectedSeries"
                  :key="s.idx"
                  class="flex min-w-0 items-center gap-2 text-sm text-ink-gray-8"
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
          </TabPanel>
        </Tabs>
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

<script setup lang="ts">
import {
  Button,
  Checkbox,
  Combobox,
  Dialog,
  ErrorMessage,
  FormControl,
  Switch,
  TabButtons,
  TabList,
  TabPanel,
  Tabs,
  TabTrigger,
} from 'frappe-ui'
import { DialogDescription } from 'reka-ui'
import {
  computed,
  defineAsyncComponent,
  effectScope,
  onScopeDispose,
  reactive,
  ref,
  shallowRef,
  useId,
  watch,
  type ComputedRef,
} from 'vue'

import { translate as __ } from '@/platform/translation'

import {
  CHART_AGGREGATIONS,
  CHART_PALETTES,
  CHART_TYPES,
  type ChartOptions,
  type ChartSpec,
  type ChartType,
} from '../../engine/charts.js'
import {
  columnShapes,
  guessEncoding,
  guessHasHeader,
  type ColumnShape,
} from '../../engine/data-shape.js'
import type { Rect } from '../../engine/types.js'
import { parseCellId } from '../../utils/cells.js'
import ColorPicker from './ColorPicker.vue'

const ChartView = defineAsyncComponent(() => import('./ChartView.vue'))

const CHART_TYPE_LABELS: Record<ChartType, () => string> = {
  line: () => __('Line'),
  bar: () => __('Bar'),
  pie: () => __('Pie'),
  area: () => __('Area'),
  scatter: () => __('Scatter'),
}
const chartTypeOptions = computed(() =>
  CHART_TYPES.map((value) => ({ value, label: CHART_TYPE_LABELS[value]() })),
)

interface ChartReadResult {
  displays?: unknown[][]
  numFmts?: (string | null | undefined)[][] | null
}

interface ChartColumnShape extends ColumnShape {
  label: string
}

interface ChartFormOptions extends Omit<Required<ChartOptions>, 'colorScheme'> {
  colorScheme: string[] | undefined
}

interface ChartPalette {
  name: string
  colors: string[]
}

const props = withDefaults(
  defineProps<{
    modelValue?: boolean
    readRange: (
      sheet: string,
      rect: Rect,
    ) => Promise<ChartReadResult | null> | ChartReadResult | null
    usedExtent: () => { maxRow: number; maxCol: number } | null
    currentSheet?: string
    initialRange?: string
    chartId?: string
    existingConfig?: ChartSpec | null
  }>(),
  {
    modelValue: false,
    currentSheet: '',
    initialRange: '',
    chartId: '',
    existingConfig: null,
  },
)
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  confirm: [config: ChartSpec & { id?: string }]
}>()

const show = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
})

const headingId = useId()
const settingsTab = ref('setup')
const rangeInput = ref('')
const rangeError = ref('')
const chartType = ref('bar')
const title = ref('')
const hasHeader = ref(true)
const xCol = ref(0)
const yCols = ref<number[]>([])
const opts = reactive<ChartFormOptions>({
  showLegend: true,
  smooth: false,
  stacked: false,
  dataLabels: true,
  gridLines: true,
  colorScheme: undefined,
  aggregate: 'none',
})

const matrix = ref<unknown[][]>([])
const numFmts = ref<(string | null | undefined)[][] | null>(null)
const columns = ref<ChartColumnShape[]>([])
const seriesFilter = ref('')

let headerSetByHand = false
let encodingSetByHand = false
let detectedRange = ''

watch(show, (open) => {
  if (!open) return
  headerSetByHand = false
  encodingSetByHand = false
  detectedRange = ''
  settingsTab.value = 'setup'
  seriesFilter.value = ''
  rangeError.value = ''
  matrix.value = []
  columns.value = []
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

function onHeaderToggle(on: boolean | 0 | 1 | undefined) {
  hasHeader.value = Boolean(on)
  headerSetByHand = true
  detect()
}

const columnOptions = computed(() =>
  columns.value.map((c) => ({ label: c.label, value: String(c.idx) })),
)

function onXAxisChange(opt: string | number | null | undefined) {
  if (opt == null) return
  encodingSetByHand = true
  xCol.value = parseInt(String(opt), 10)
  if (yCols.value.includes(xCol.value)) {
    yCols.value = yCols.value.filter((v) => v !== xCol.value)
  }
}

const filteredColumns = computed(() => {
  const q = seriesFilter.value.trim().toLowerCase()
  return columns.value.filter((c) => c.idx !== xCol.value && c.label.toLowerCase().includes(q))
})

function _toggleY(idx: number) {
  encodingSetByHand = true
  if (yCols.value.includes(idx)) yCols.value = yCols.value.filter((v) => v !== idx)
  else yCols.value = [...yCols.value, idx].sort((a, b) => a - b)
}

function selectNumericSeries() {
  encodingSetByHand = true
  yCols.value = columns.value.filter((c) => c.idx !== xCol.value && c.isNumeric).map((c) => c.idx)
}

const chartTokens = shallowRef<ComputedRef<{ categorical?: string[] }> | null>(null)
const tokenScope = effectScope()
onScopeDispose(() => tokenScope.stop())
watch(
  () => props.modelValue,
  async (open) => {
    if (!open || chartTokens.value) return
    const { useChartTokens } = await import('frappe-ui/charts')
    chartTokens.value ??= tokenScope.run(() => useChartTokens(ref()).tokens) ?? null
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

const palettes: readonly ChartPalette[] = CHART_PALETTES

const activePaletteName = computed(() => {
  const cur = opts.colorScheme
  if (!cur || !cur.length) return null
  const match = palettes.find(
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

const paletteChoices = computed(() => [
  {
    name: __('Default'),
    colors: defaultColors.value,
    scheme: undefined,
    active: !hasCustomColors.value,
  },
  ...palettes.map((p) => ({
    name: p.name,
    colors: p.colors,
    scheme: [...p.colors],
    active: activePaletteName.value === p.name,
  })),
])

function setSeriesColor(colIdx: number, hex: string) {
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

const masterCheckState = computed(() => {
  const sel = filteredColumns.value
  if (!sel.length) return 'none'
  const selectedHere = sel.filter((c) => yCols.value.includes(c.idx)).length
  if (selectedHere === 0) return 'none'
  if (selectedHere === sel.length) return 'all'
  return 'some'
})
function toggleMasterSelection() {
  encodingSetByHand = true
  const visibleIdx = filteredColumns.value.map((c) => c.idx)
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
const previewHint = computed(() => {
  if (columns.value.length) return __('Pick a series to see the chart')
  if (rangeError.value || !rangeInput.value.trim()) return __('Enter a data range to see the chart')
  return ''
})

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

function _colLetter(idx: number) {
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
