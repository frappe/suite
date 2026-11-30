<template>
  <div class="cv-wrap" :style="_wrapStyle">
    <VChart
      v-if="option"
      :key="config.chartType"
      class="cv-chart"
      :option="option"
      :update-options="UPDATE_OPTS"
      autoresize
    />
    <div v-else class="cv-empty">{{ __('No data') }}</div>
  </div>
</template>

<script setup>
import { BarChart, LineChart, PieChart, ScatterChart } from 'echarts/charts'
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
} from 'echarts/components'
import { use as echartsUse } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from 'vue'

import { translate as __ } from '@/platform/translation'

import { buildOption } from '../../engine/chart-data.js'

const _toCssDim = (v) => (v === 'auto' || v == null ? '100%' : typeof v === 'number' ? v + 'px' : v)

echartsUse([
  CanvasRenderer,
  LineChart,
  BarChart,
  PieChart,
  ScatterChart,
  TitleComponent,
  TooltipComponent,
  LegendComponent,
  GridComponent,
  DataZoomComponent,
])

const VChart = defineAsyncComponent(() => import('vue-echarts'))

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

const isDark = ref(
  typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark',
)

let _themeObserver = null

onMounted(() => {
  const checkDark = () => {
    isDark.value = document.documentElement.getAttribute('data-theme') === 'dark'
  }
  checkDark()
  if (typeof MutationObserver !== 'undefined') {
    _themeObserver = new MutationObserver(checkDark)
    _themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
  }
})

const UPDATE_OPTS = { notMerge: true, lazyUpdate: false }

const option = shallowRef(null)
let _rafId = 0

watch(
  [() => props.config, () => props.matrix, () => props.numFmts, isDark],
  () => {
    cancelAnimationFrame(_rafId)
    _rafId = requestAnimationFrame(() => {
      option.value = buildOption(props.config, props.matrix, isDark.value, props.numFmts)
    })
  },
  { immediate: true, deep: true },
)

onBeforeUnmount(() => {
  cancelAnimationFrame(_rafId)
  _themeObserver?.disconnect()
})
</script>

<style scoped>
.cv-wrap {
  position: relative;
  background: var(--surface-base, #ffffff);
  border-radius: 8px;
  overflow: hidden;
}
.cv-chart {
  width: 100%;
  height: 100%;
}
.cv-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  color: var(--ink-gray-4, #a3a3a3);
  font:
    12px/1 InterVar,
    Inter,
    ui-sans-serif,
    system-ui,
    sans-serif;
}
</style>
