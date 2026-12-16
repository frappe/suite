import type { DropdownActionOption } from 'frappe-ui'
import { computed, onMounted, onUnmounted, ref, toValue, watch, type Ref } from 'vue'

import { translate as __ } from '@/platform/translation'

const MAX_ZOOM = 4

export function useTileZoom(
  tile: Ref<HTMLElement | null>,
  options: { enabled: () => boolean; mirror: () => boolean },
) {
  const zoom = ref(1)
  const panX = ref(0)
  const panY = ref(0)
  const panning = ref(false)
  const smoothZoom = ref(false)
  const scrollZoom = ref(false)
  const pointers = new Map<number, { x: number; y: number }>()
  let pinchDistance = 0

  const transform = computed(() => {
    const mirror = toValue(options.mirror) ? ' scaleX(-1)' : ''
    return `translate(${panX.value}px, ${panY.value}px) scale(${zoom.value})${mirror} translateZ(0)`
  })

  const videoClass = computed(() => ({
    'cursor-grabbing': zoom.value > 1 && panning.value,
    'cursor-grab touch-none': zoom.value > 1 && !panning.value,
    'transition-transform duration-150 ease-out': smoothZoom.value,
  }))

  function clampPan() {
    const bounds = tile.value
    if (!bounds || zoom.value <= 1) {
      panX.value = 0
      panY.value = 0
      return
    }
    const maxX = ((zoom.value - 1) * bounds.clientWidth) / 2
    const maxY = ((zoom.value - 1) * bounds.clientHeight) / 2
    panX.value = Math.min(maxX, Math.max(-maxX, panX.value))
    panY.value = Math.min(maxY, Math.max(-maxY, panY.value))
  }

  function resetZoom() {
    zoom.value = 1
    panX.value = 0
    panY.value = 0
    scrollZoom.value = false
  }

  function zoomBy(factor: number, smooth: boolean, anchor?: { x: number; y: number }) {
    const next = Math.min(MAX_ZOOM, Math.max(1, zoom.value * factor))
    smoothZoom.value = smooth
    if (anchor && zoom.value > 0) {
      const ratio = next / zoom.value
      panX.value = anchor.x - (anchor.x - panX.value) * ratio
      panY.value = anchor.y - (anchor.y - panY.value) * ratio
    }
    zoom.value = next
    if (next === 1) resetZoom()
    else clampPan()
  }

  function onDoubleClick() {
    if (!toValue(options.enabled)) return
    if (zoom.value > 1) {
      smoothZoom.value = true
      resetZoom()
      return
    }
    scrollZoom.value = true
    zoomBy(2, true)
  }

  function fingerDistance() {
    const [a, b] = [...pointers.values()]
    if (!a || !b) return 0
    return Math.hypot(a.x - b.x, a.y - b.y)
  }

  function onPointerDown(event: PointerEvent) {
    if (!scrollZoom.value || zoom.value <= 1 || event.button !== 0) return
    const target = event.currentTarget
    if (!(target instanceof HTMLElement)) return
    if (typeof target.setPointerCapture === 'function') {
      try {
        target.setPointerCapture(event.pointerId)
      } catch (error) {
        if (!(error instanceof DOMException)) throw error
      }
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    smoothZoom.value = false
    pinchDistance = pointers.size >= 2 ? fingerDistance() : 0
    panning.value = pointers.size === 1
  }

  function onPointerMove(event: PointerEvent) {
    const previous = pointers.get(event.pointerId)
    if (!previous || !scrollZoom.value || !tile.value) return
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.size >= 2 && pinchDistance > 0) {
      const distance = fingerDistance()
      const rect = tile.value.getBoundingClientRect()
      const [a, b] = [...pointers.values()]
      zoomBy(distance / pinchDistance, false, {
        x: (a.x + b.x) / 2 - rect.left - rect.width / 2,
        y: (a.y + b.y) / 2 - rect.top - rect.height / 2,
      })
      pinchDistance = distance
      return
    }
    panX.value += event.clientX - previous.x
    panY.value += event.clientY - previous.y
    clampPan()
  }

  function onPointerEnd(event: PointerEvent) {
    pointers.delete(event.pointerId)
    pinchDistance = pointers.size >= 2 ? fingerDistance() : 0
    panning.value = pointers.size === 1
  }

  function onWheel(event: WheelEvent) {
    if (!scrollZoom.value || zoom.value <= 1 || !toValue(options.enabled) || !tile.value) return
    event.preventDefault()
    const rect = tile.value.getBoundingClientRect()
    zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12, false, {
      x: event.clientX - rect.left - rect.width / 2,
      y: event.clientY - rect.top - rect.height / 2,
    })
  }

  onMounted(() => tile.value?.addEventListener('wheel', onWheel, { passive: false }))
  onUnmounted(() => tile.value?.removeEventListener('wheel', onWheel))

  watch(options.enabled, (enabled) => {
    if (!enabled) resetZoom()
  })

  const actions = computed(() => {
    const items: DropdownActionOption[] = []
    if (!toValue(options.enabled)) return items
    if (zoom.value < MAX_ZOOM) {
      items.push({
        label: __('Zoom in'),
        icon: 'lucide-zoom-in',
        onClick: () => {
          scrollZoom.value = true
          zoomBy(zoom.value === 1 ? 2 : 1.5, true)
        },
      })
    }
    if (zoom.value > 1) {
      items.push({
        label: __('Reset zoom'),
        icon: 'lucide-zoom-out',
        onClick: () => {
          smoothZoom.value = true
          resetZoom()
        },
      })
    }
    return items
  })

  return {
    level: zoom,
    transform,
    videoClass,
    actions,
    onPointerDown,
    onPointerMove,
    onPointerEnd,
    onDoubleClick,
  }
}
