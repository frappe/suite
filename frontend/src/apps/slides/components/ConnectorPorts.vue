<template>
  <div v-for="port in ports" :key="port.key" :style="port.style"></div>
</template>

<script setup lang="ts">
import { computed, type CSSProperties } from 'vue'

import { bindPreview, getTargetBox, pendingConnector } from '@/apps/slides/stores/interaction'
import { slideBounds } from '@/apps/slides/stores/slide'
import { getPort, SIDES } from '@/apps/slides/utils/connectors'
import { getHandleBaseStyles, portColor } from '@/apps/slides/utils/constants'

const PORT_SIZE = 8

const ports = computed<Array<{ key: string; style: CSSProperties }>>(() => {
  const preview = bindPreview.value
  if (!preview) return []
  const box = getTargetBox(preview.elementId)
  if (!box) return []

  const scale = slideBounds.scale || 1
  const size = PORT_SIZE / scale
  const sides = pendingConnector.value ? SIDES.filter((side) => side !== preview.anchor) : SIDES
  return sides.map((side) => {
    const point = getPort(box, side)
    const snapped = preview.anchor === side
    return {
      key: `${preview.elementId}-${side}`,
      style: {
        ...getHandleBaseStyles(scale),
        zIndex: 10002,
        left: `${point.x - size / 2}px`,
        top: `${point.y - size / 2}px`,
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: '9999px',
        border: `${1 / scale}px solid ${portColor}`,
        backgroundColor: snapped ? portColor : '#ffffff',
        pointerEvents: 'none',
        animation: 'connector-port-in 120ms ease-out',
      },
    }
  })
})
</script>

<style>
@keyframes connector-port-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
</style>
