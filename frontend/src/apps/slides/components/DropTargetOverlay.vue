<template>
  <div
    class="absolute left-0 top-0 size-full opacity-10"
    :style="{ backgroundColor: selectionColor }"
    @dragleave.prevent="handleDragLeave"
    @dragover.prevent
    @drop="handleMediaDrop"
  ></div>
</template>

<script setup>
import { nextTick } from 'vue'

import { inCropMode } from '@/apps/slides/stores/imageCrop'
import { currentSlide } from '@/apps/slides/stores/slide'
import { selectionColor } from '@/apps/slides/utils/constants'
import { handleUploadedMedia } from '@/apps/slides/utils/mediaUploads'

const emit = defineEmits(['hideOverlay'])

const handleDragLeave = (e) => {
  e.preventDefault()
  emit('hideOverlay')
}

const getTargetElement = (e) => {
  const target = document.elementFromPoint(e.clientX, e.clientY).closest('[data-index]')

  if (!target) return null

  const elementId = target.getAttribute('data-index')
  const element = currentSlide.value.elements.find((el) => el.id == elementId)

  if (element && !element.locked && ['image', 'video'].includes(element.type)) {
    return element
  }
}

const handleMediaDrop = async (e) => {
  e.preventDefault()
  emit('hideOverlay')

  if (inCropMode.value) return

  nextTick(() => {
    const targetElement = getTargetElement(e)
    handleUploadedMedia(e.dataTransfer.files, targetElement)
  })
}
</script>
