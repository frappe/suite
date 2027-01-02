<template>
  <div
    class="co-layer"
    :style="suppressed ? { visibility: 'hidden', pointerEvents: 'none' } : null"
    @mousedown="_onLayerMousedown"
  >
    <div
      v-for="chart in chartsForSheet"
      :key="chart.id"
      class="co-host"
      :class="{ 'co-host--selected': selectedId === chart.id }"
      :style="_hostStyle(chart)"
      @mousedown.stop="_startDrag(chart, $event)"
      @dblclick.stop="$emit('edit', chart.id)"
    >
      <ChartView
        :config="chart"
        :matrix="_sourceFor(chart).matrix"
        :num-fmts="_sourceFor(chart).numFmts"
        :width="chartBox(chart.position).width"
        :height="chartBox(chart.position).height"
      />

      <div v-if="selectedId === chart.id" class="co-actions" @mousedown.stop>
        <Button
          variant="ghost"
          icon="lucide-pencil"
          :aria-label="__('Edit chart')"
          :tooltip="__('Edit chart')"
          @click="$emit('edit', chart.id)"
        />
        <Button
          variant="ghost"
          icon="lucide-refresh-cw"
          :aria-label="__('Refresh data')"
          :tooltip="__('Refresh data')"
          @click="$emit('refresh', chart.id)"
        />
        <Button
          variant="ghost"
          theme="red"
          icon="lucide-trash-2"
          :aria-label="__('Delete chart')"
          :tooltip="__('Delete chart')"
          @click="$emit('delete', chart.id)"
        />
      </div>

      <div
        v-if="selectedId === chart.id"
        class="co-resize"
        @mousedown.stop="_startResize(chart, $event)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed, defineAsyncComponent } from 'vue'

import { chartBox, type ChartConfig } from '../../engine/charts.js'

const ChartView = defineAsyncComponent(() => import('./ChartView.vue'))

interface ChartSource {
  matrix: unknown[][]
  numFmts?: (string | null | undefined)[][] | null
}

const props = withDefaults(
  defineProps<{
    charts?: ChartConfig[]
    currentSheet: string
    getSource: (sheet: string, range: string) => ChartSource
    dataVersion?: number
    selectedId?: string
    suppressed?: boolean
  }>(),
  {
    charts: () => [],
    dataVersion: 0,
    selectedId: '',
    suppressed: false,
  },
)
const emit = defineEmits<{
  select: [id: string]
  edit: [id: string]
  delete: [id: string]
  refresh: [id: string]
  move: [id: string, pos: { x: number; y: number }]
  resize: [id: string, size: { width: number; height: number }]
}>()

const chartsForSheet = computed(() =>
  props.charts.filter((c) => c.position?.sheet === props.currentSheet),
)

function _hostStyle(chart: ChartConfig) {
  const p = chartBox(chart.position)
  return {
    transform: `translate(${p.x}px, ${p.y}px)`,
    width: p.width + 'px',
    height: p.height + 'px',
  }
}

const _sourceCache = new Map<string, { key: string; source: ChartSource }>()
function _sourceFor(chart: ChartConfig): ChartSource {
  const sheet = chart.sourceSheet ?? ''
  const range = chart.sourceRange ?? ''
  const key = `${sheet}\x00${range}\x00${props.dataVersion}`
  const hit = _sourceCache.get(chart.id)
  if (hit && hit.key === key) return hit.source
  const source = props.getSource(sheet, range)
  _sourceCache.set(chart.id, { key, source })
  return source
}

let _drag: { id: string; startX: number; startY: number; origX: number; origY: number } | null =
  null

function _startDrag(chart: ChartConfig, e: MouseEvent) {
  emit('select', chart.id)
  _drag = {
    id: chart.id,
    startX: e.clientX,
    startY: e.clientY,
    origX: chart.position?.x || 0,
    origY: chart.position?.y || 0,
  }
  document.addEventListener('mousemove', _onDragMove)
  document.addEventListener('mouseup', _onDragEnd)
}

function _onDragMove(e: MouseEvent) {
  if (!_drag) return
  const nx = Math.max(0, _drag.origX + (e.clientX - _drag.startX))
  const ny = Math.max(0, _drag.origY + (e.clientY - _drag.startY))
  emit('move', _drag.id, { x: nx, y: ny })
}

function _onDragEnd() {
  document.removeEventListener('mousemove', _onDragMove)
  document.removeEventListener('mouseup', _onDragEnd)
  _drag = null
}

let _resize: { id: string; startX: number; startY: number; origW: number; origH: number } | null =
  null

function _startResize(chart: ChartConfig, e: MouseEvent) {
  emit('select', chart.id)
  _resize = {
    id: chart.id,
    startX: e.clientX,
    startY: e.clientY,
    origW: chartBox(chart.position).width,
    origH: chartBox(chart.position).height,
  }
  document.addEventListener('mousemove', _onResizeMove)
  document.addEventListener('mouseup', _onResizeEnd)
}

function _onResizeMove(e: MouseEvent) {
  if (!_resize) return
  const nw = Math.max(200, _resize.origW + (e.clientX - _resize.startX))
  const nh = Math.max(160, _resize.origH + (e.clientY - _resize.startY))
  emit('resize', _resize.id, { width: nw, height: nh })
}

function _onResizeEnd() {
  document.removeEventListener('mousemove', _onResizeMove)
  document.removeEventListener('mouseup', _onResizeEnd)
  _resize = null
}

function _onLayerMousedown(e: MouseEvent) {
  if (e.target instanceof Element && e.target.closest('.co-host')) return
  emit('select', '')
}
</script>

<style scoped>
.co-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: var(--sn-z-grid-charts);
}
.co-host {
  @apply rounded-5 shadow-sm;
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: auto;
  cursor: move;
  background: var(--surface-base);
  @apply border border-outline-gray-2;
  transition:
    border-color 0.12s,
    box-shadow 0.12s;
}
.co-host:hover {
  border-color: var(--outline-gray-3);
}
.co-host--selected {
  @apply shadow-md ring-2;
  --tw-ring-color: color-mix(in srgb, var(--ink-cyan-6) 18%, transparent);
  border-color: var(--ink-cyan-6);
}

.co-actions {
  @apply rounded-4 shadow-md;
  position: absolute;
  @apply -top-9;
  right: 0;
  display: flex;
  @apply gap-1 p-1;
  background: var(--surface-base);
  @apply border border-outline-gray-2;
}
.co-resize {
  @apply rounded-full;
  position: absolute;
  @apply -bottom-1 -right-1 size-3;
  background: var(--ink-cyan-6);
  border: 2px solid var(--surface-base);
  cursor: nwse-resize;
}
</style>
