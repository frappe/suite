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
        :width="chart.position?.width || 480"
        :height="chart.position?.height || 320"
      />

      <div v-if="selectedId === chart.id" class="co-actions" @mousedown.stop>
        <button class="co-action" :title="__('Edit chart')" @click="$emit('edit', chart.id)">
          <FeatherIcon name="pencil" class="co-action-icon" />
        </button>
        <button class="co-action" :title="__('Refresh data')" @click="$emit('refresh', chart.id)">
          <FeatherIcon name="refresh-cw" class="co-action-icon" />
        </button>
        <button
          class="co-action co-action--danger"
          :title="__('Delete chart')"
          @click="$emit('delete', chart.id)"
        >
          <FeatherIcon name="trash-2" class="co-action-icon" />
        </button>
      </div>

      <div
        v-if="selectedId === chart.id"
        class="co-resize"
        @mousedown.stop="_startResize(chart, $event)"
      />
    </div>
  </div>
</template>

<script setup>
import { Icon as FeatherIcon } from 'frappe-ui/experimental'
import { computed, defineAsyncComponent, ref } from 'vue'

import { translate as __ } from '@/platform/translation'

const ChartView = defineAsyncComponent(() => import('./ChartView.vue'))

const props = defineProps({
  charts: { type: Array, default: () => [] },
  currentSheet: { type: String, required: true },
  getSource: { type: Function, required: true },
  dataVersion: { type: Number, default: 0 },
  selectedId: { type: String, default: '' },
  suppressed: { type: Boolean, default: false },
})
const emit = defineEmits(['select', 'edit', 'delete', 'refresh', 'move', 'resize'])

const chartsForSheet = computed(() =>
  props.charts.filter((c) => c.position?.sheet === props.currentSheet),
)

function _hostStyle(chart) {
  const p = chart.position || {}
  return {
    transform: `translate(${p.x || 0}px, ${p.y || 0}px)`,
    width: (p.width || 480) + 'px',
    height: (p.height || 320) + 'px',
  }
}

const _sourceCache = new Map()
function _sourceFor(chart) {
  const numFmts = chart.chartType === 'scatter'
  const key = `${chart.sourceSheet}\x00${chart.sourceRange}\x00${numFmts}\x00${props.dataVersion}`
  const hit = _sourceCache.get(chart.id)
  if (hit && hit.key === key) return hit.source
  const source = props.getSource(chart.sourceSheet, chart.sourceRange, { numFmts })
  _sourceCache.set(chart.id, { key, source })
  return source
}

let _drag = null

function _startDrag(chart, e) {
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

function _onDragMove(e) {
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

let _resize = null

function _startResize(chart, e) {
  emit('select', chart.id)
  _resize = {
    id: chart.id,
    startX: e.clientX,
    startY: e.clientY,
    origW: chart.position?.width || 480,
    origH: chart.position?.height || 320,
  }
  document.addEventListener('mousemove', _onResizeMove)
  document.addEventListener('mouseup', _onResizeEnd)
}

function _onResizeMove(e) {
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

function _onLayerMousedown(e) {
  if (e.target.closest('.co-host')) return
  emit('select', '')
}
</script>

<style scoped>
.co-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 25;
}
.co-host {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: auto;
  cursor: move;
  background: var(--surface-base, #ffffff);
  border-radius: 10px;
  border: 1px solid var(--outline-gray-2, #e5e5e5);
  box-shadow:
    0 0 0 1px rgba(0, 0, 0, 0.02),
    0 4px 12px -4px rgba(0, 0, 0, 0.08);
  transition:
    border-color 0.12s,
    box-shadow 0.12s;
}
.co-host:hover {
  border-color: var(--outline-gray-3, #d4d4d4);
}
.co-host--selected {
  border-color: var(--ink-cyan-6, #0891b2);
  box-shadow:
    0 0 0 2px rgba(8, 145, 178, 0.18),
    0 6px 16px -4px rgba(0, 0, 0, 0.12);
}

.co-actions {
  position: absolute;
  top: -36px;
  right: 0;
  display: flex;
  gap: 4px;
  padding: 4px;
  background: var(--surface-base);
  border: 1px solid var(--outline-gray-2);
  border-radius: 8px;
  box-shadow: 0 4px 12px -4px rgba(0, 0, 0, 0.12);
}
.co-action {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 0;
  border-radius: 4px;
  color: var(--ink-gray-7);
  cursor: pointer;
  transition:
    background-color 0.1s,
    color 0.1s;
}
.co-action:hover {
  background: var(--surface-gray-2);
  color: var(--ink-gray-9);
}
.co-action--danger:hover {
  background: var(--surface-red-1, #fee2e2);
  color: var(--ink-red-6, #dc2626);
}
.co-action-icon {
  width: 14px;
  height: 14px;
}

.co-resize {
  position: absolute;
  bottom: -4px;
  right: -4px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--ink-cyan-6, #0891b2);
  border: 2px solid var(--surface-base);
  cursor: nwse-resize;
}
</style>
