<template>
  <div v-if="cropElement">
    <div :style="ghostFrameStyles">
      <div :style="contentBoxStyles">
        <img :src="getAttachmentUrl(cropElement.src)" :style="fadedImageStyles" />
        <div :style="brightWindowStyles">
          <img :src="getAttachmentUrl(cropElement.src)" :style="imageBoxStyles" />
        </div>
      </div>
    </div>
    <div ref="controlsFrame" :style="controlsFrameStyles">
      <div :style="windowStyles" @mousedown.stop="startPan" @dblclick.stop="commitCrop">
        <CropHandle
          v-for="handle in HANDLES"
          :key="handle"
          :handle="handle"
          @mousedown.stop="startResize($event, handle)"
        />
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onDeactivated, useTemplateRef, type CSSProperties } from 'vue'

import CropHandle from '@/apps/slides/components/CropHandle.vue'
import { useCropExit } from '@/apps/slides/composables/useCropExit'
import { useCropPan } from '@/apps/slides/composables/useCropPan'
import { useCropResize } from '@/apps/slides/composables/useCropResize'
import { cancelCrop, commitCrop, cropElement, draftCrop } from '@/apps/slides/stores/imageCrop'
import { interactionOffset } from '@/apps/slides/stores/interaction'
import { slideBounds } from '@/apps/slides/stores/slide'
import { selectionColor } from '@/apps/slides/utils/constants'
import { getBorderInset, getCroppedImageBox } from '@/apps/slides/utils/cropGeometry'
import { getAttachmentUrl } from '@/apps/slides/utils/mediaUploads'

const HANDLES = [
  'top-left',
  'top',
  'top-right',
  'right',
  'bottom-right',
  'bottom',
  'bottom-left',
  'left',
]

const GHOST_OPACITY = 0.4

const controlsFrame = useTemplateRef<HTMLElement>('controlsFrame')

const getFrameStyles = (zIndex: number): CSSProperties => {
  const el = cropElement.value
  if (!el) return {}
  return {
    position: 'absolute',
    left: `${(el.left ?? 0) + interactionOffset.left}px`,
    top: `${(el.top ?? 0) + interactionOffset.top}px`,
    width: `${(el.width ?? 0) + interactionOffset.width}px`,
    height: `${(el.height ?? 0) + interactionOffset.height}px`,
    transform: `rotate(${el.rotation || 0}deg)`,
    transformOrigin: 'center center',
    zIndex,
    pointerEvents: 'none',
  }
}

const ghostFrameStyles = computed(() => getFrameStyles(10000))

const controlsFrameStyles = computed(() => getFrameStyles(10001))

const borderInset = computed(() => (cropElement.value ? getBorderInset(cropElement.value) : 0))

const contentBoxStyles = computed<CSSProperties>(() => ({
  position: 'absolute',
  inset: `${borderInset.value}px`,
  transform: `scale(${cropElement.value?.invertX || 1}, ${cropElement.value?.invertY || 1})`,
}))

const imageBoxStyles = computed<CSSProperties>(() => {
  const box = getCroppedImageBox(draftCrop.value, { width: 100, height: 100 })
  return {
    position: 'absolute',
    left: `${box.left}%`,
    top: `${box.top}%`,
    width: `${box.width}%`,
    height: `${box.height}%`,
    maxWidth: 'none',
  }
})

const fadedImageStyles = computed<CSSProperties>(() => ({
  ...imageBoxStyles.value,
  opacity: GHOST_OPACITY,
}))

const brightWindowStyles: CSSProperties = {
  position: 'absolute',
  inset: 0,
  overflow: 'hidden',
}

const windowStyles = computed<CSSProperties>(() => {
  const scale = slideBounds.scale || 1
  return {
    position: 'absolute',
    inset: `${borderInset.value}px`,
    outline: `${selectionColor} dashed ${1.5 / scale}px`,
    outlineOffset: `-${0.75 / scale}px`,
    cursor: 'move',
    pointerEvents: 'auto',
  }
})

const { startPan } = useCropPan(borderInset)

const { startResize } = useCropResize(borderInset)

useCropExit(controlsFrame)

onBeforeUnmount(cancelCrop)

onDeactivated(cancelCrop)
</script>
