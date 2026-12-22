<template>
  <div
    class="cv-wrap"
    :class="{ 'cv-no-legend': config.options?.showLegend === false }"
    :style="_wrapStyle"
  >
    <component :is="CHARTS[built.kind]" v-if="built" v-bind="built.props" />
  </div>
</template>

<script setup>
import { AreaChart, BarChart, DonutChart, LineChart, ScatterChart } from 'frappe-ui/charts'
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'

import { chartProps } from '../../engine/chart-data.js'

const CHARTS = {
  bar: BarChart,
  line: LineChart,
  area: AreaChart,
  scatter: ScatterChart,
  donut: DonutChart,
}

const _toCssDim = (v) => (v === 'auto' || v == null ? '100%' : typeof v === 'number' ? v + 'px' : v)

const props = defineProps({
  config: { type: Object, required: true },
  matrix: { type: Array, default: () => [] },
  numFmts: { type: Array, default: null },
  width: { type: [Number, String], default: 480 },
  height: { type: [Number, String], default: 320 },
})

const _wrapStyle = computed(() => ({
  width: _toCssDim(props.width),
  height: _toCssDim(props.height),
}))

const built = shallowRef(null)
let _rafId = 0

watch(
  [() => props.config, () => props.matrix, () => props.numFmts],
  () => {
    cancelAnimationFrame(_rafId)
    _rafId = requestAnimationFrame(() => {
      built.value = chartProps(props.config, props.matrix, props.numFmts)
    })
  },
  { immediate: true, deep: true },
)

onBeforeUnmount(() => cancelAnimationFrame(_rafId))
</script>

<style scoped>
.cv-wrap {
  @apply rounded-4 p-3;
  position: relative;
  background: var(--surface-base);
  overflow: hidden;
}
.cv-no-legend :deep([data-slot='chart-legend']) {
  display: none;
}
</style>
