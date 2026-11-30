import { onBeforeUnmount, onMounted } from 'vue'

import { commitCrop, cropElement } from '@/apps/slides/stores/imageCrop'

export const useCropExit = (controlsFrame) => {
  let swallowNextClick = false

  const onDocumentMousedown = (e) => {
    swallowNextClick = false

    if (!cropElement.value) return
    if (controlsFrame.value?.contains(e.target)) return

    e.preventDefault()
    e.stopPropagation()

    if (e.button == 2) return

    swallowNextClick = true
    commitCrop()
  }

  const onDocumentClick = (e) => {
    if (!swallowNextClick) return
    swallowNextClick = false

    e.preventDefault()
    e.stopPropagation()
  }

  onMounted(() => {
    document.addEventListener('mousedown', onDocumentMousedown, true)
    document.addEventListener('click', onDocumentClick, true)
  })

  onBeforeUnmount(() => {
    document.removeEventListener('mousedown', onDocumentMousedown, true)
    document.removeEventListener('click', onDocumentClick, true)
  })
}
