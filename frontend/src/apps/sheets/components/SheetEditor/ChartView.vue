<template>
  <div
    class="cv-wrap"
    :class="{ 'cv-no-legend': config.options?.showLegend === false }"
    :style="_wrapStyle"
  >
    <BarChart v-if="built?.kind === 'bar'" v-bind="built.props" />
    <LineChart v-else-if="built?.kind === 'line'" v-bind="built.props" />
    <AreaChart v-else-if="built?.kind === 'area'" v-bind="built.props" />
    <ScatterChart v-else-if="built?.kind === 'scatter'" v-bind="built.props" />
    <DonutChart v-else-if="built?.kind === 'donut'" v-bind="built.props" />
  </div>
</template>

<script setup lang="ts">
import { AreaChart, BarChart, DonutChart, LineChart, ScatterChart } from 'frappe-ui/charts'
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'

import { chartProps, type BuiltChart } from '../../engine/chart-data.js'
import type { ChartSpec } from '../../engine/charts.js'

const _toCssDim = (v: number | string | null | undefined) =>
  v === 'auto' || v == null ? '100%' : typeof v === 'number' ? v + 'px' : v

const props = withDefaults(
  defineProps<{
    config: ChartSpec
    matrix?: unknown[][]
    numFmts?: (string | null | undefined)[][] | null
    width?: number | string
    height?: number | string
  }>(),
  {
    matrix: () => [],
    numFmts: null,
    width: 480,
    height: 320,
  },
)

const _wrapStyle = computed(() => ({
  width: _toCssDim(props.width),
  height: _toCssDim(props.height),
}))

const built = shallowRef<BuiltChart | null>(null)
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
