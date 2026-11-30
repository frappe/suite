import { useResizeObserver } from '@vueuse/core'
import { computed, onMounted, ref, shallowRef, watch, type Ref } from 'vue'

import type { DriveNode } from '@/apps/drive/client/types'

import {
  fitColumns,
  FITTED_WIDTHS,
  isMeasuredColumn,
  LIST_COLUMNS,
  MEASURED_COLUMNS,
  measuredWidth,
  WIDE_ONLY,
  type MeasuredColumn,
} from './listColumns'
import type { FilesColumn } from './presentation'

export function useListColumns(options: {
  listing: Ref<HTMLElement | null>
  chosen: () => readonly FilesColumn[]
  rows: () => readonly DriveNode[]
  labelOf: (column: MeasuredColumn, row: DriveNode) => string | null
}) {
  const shownColumns = computed(() =>
    LIST_COLUMNS.filter((column) => options.chosen().includes(column)),
  )
  const listingWidth = shallowRef<number>()
  useResizeObserver(options.listing, ([entry]) => (listingWidth.value = entry?.contentRect.width))
  const measured = shallowRef<Partial<Record<MeasuredColumn, number>>>({})

  function trackWidth(column: FilesColumn) {
    if (isMeasuredColumn(column)) return measured.value[column] ?? MEASURED_COLUMNS[column].max
    return FITTED_WIDTHS[column]
  }

  const desktopColumns = computed(() => {
    const width = listingWidth.value
    if (width === undefined) return shownColumns.value
    return fitColumns(shownColumns.value, width, trackWidth)
  })

  const rulerLabels = computed(() => {
    const labels: Partial<Record<MeasuredColumn, string[]>> = {}
    for (const column of shownColumns.value.filter(isMeasuredColumn)) {
      const found = options.rows().flatMap((row) => options.labelOf(column, row) ?? [])
      labels[column] = [...new Set(found)]
    }
    return labels
  })

  const ruler = ref<HTMLElement | null>(null)
  watch([rulerLabels, ruler], measureColumns, { flush: 'post', immediate: true })
  onMounted(() => void document.fonts?.ready.then(measureColumns))

  function measureColumns() {
    const next = { ...measured.value }
    for (const column of LIST_COLUMNS.filter(isMeasuredColumn)) {
      const group = ruler.value?.querySelector(`[data-column="${column}"]`)
      if (!group) continue
      const widths = [...group.children].map((label) => label.getBoundingClientRect().width)
      if (widths.some(Boolean)) next[column] = measuredWidth(column, widths.filter(Boolean))
    }
    measured.value = next
  }

  const tracks = computed(() => {
    const of = (list: FilesColumn[]) => [
      'minmax(0,1fr)',
      ...list.map((column) => `${trackWidth(column)}px`),
      '2.5rem',
    ]
    return {
      base: of(shownColumns.value.filter((column) => !WIDE_ONLY.has(column))),
      md: of(desktopColumns.value),
    }
  })

  function columnClass(column: FilesColumn) {
    const onDesktop = desktopColumns.value.includes(column)
    if (!WIDE_ONLY.has(column)) return onDesktop ? undefined : 'md:hidden'
    return onDesktop ? 'hidden md:flex' : 'hidden'
  }

  return { shownColumns, tracks, columnClass, rulerLabels, ruler }
}
