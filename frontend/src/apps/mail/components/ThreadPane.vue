<template>
  <div
    ref="listColumn"
    class="sticky top-16 flex flex-col"
    :class="[
      split ? SPLIT_LIST_CLASS : 'w-full',
      isMobile && 'transition-transform duration-300 ease-[var(--page-slide-ease)]',
      { '-translate-x-1/4': isMobile && threadOpen },
      { 'max-w-[calc(100%-25rem)] lg:max-w-[calc(100%-30rem)]': split && listWidth },
    ]"
    :style="split && listWidth ? { width: `${listWidth}px` } : undefined"
  >
    <slot name="list" />
    <div
      v-if="split"
      role="separator"
      aria-orientation="vertical"
      :aria-label="__('Resize list')"
      :aria-valuenow="listColumn?.offsetWidth"
      tabindex="0"
      class="group/resize absolute -right-1.5 top-0 z-10 flex h-full w-3 cursor-col-resize justify-center focus:outline-none"
      @pointerdown="startResize"
      @dblclick="resetWidth"
      @keydown.left.prevent="nudge(-16)"
      @keydown.right.prevent="nudge(16)"
    >
      <span
        class="h-full w-0.5 transition-colors group-hover/resize:bg-outline-gray-3 group-focus-visible/resize:bg-outline-gray-3"
        :class="{ 'bg-outline-gray-3': resizing }"
      />
    </div>
  </div>

  <Teleport :to="overlayLayer ?? 'body'" :disabled="!isMobile">
    <div
      class="bg-surface-base"
      :class="{
        'overflow-hidden': isMobile,
        [SPLIT_PANE_CLASS]: split,
        'absolute bottom-0 left-0 right-0 top-0': !isMobile && !showReadingPane,
        'fixed inset-0 z-30 pt-[env(safe-area-inset-top)] transition-[transform,visibility] duration-300 ease-[var(--page-slide-ease)]':
          isMobile,
        'invisible translate-x-full': isMobile && !threadOpen,
        hidden: !isMobile && !showReadingPane && !threadOpen,
      }"
      @touchstart.passive="emit('touchStart', $event)"
      @touchmove="emit('touchMove', $event)"
      @touchend.passive="emit('touchEnd', $event)"
      @touchcancel.passive="emit('touchCancel', $event)"
    >
      <div class="relative h-full overflow-y-auto">
        <slot />
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { usePortalTarget } from 'frappe-ui'
import { computed, onBeforeUnmount, ref, useTemplateRef } from 'vue'

import { SPLIT_LIST_CLASS, SPLIT_PANE_CLASS } from '@/apps/mail/constants'
import { useReadingPane, useScreenSize } from '@/apps/mail/utils/composables'
import { clampListWidth, readListWidth, writeListWidth } from '@/apps/mail/utils/splitWidth'

const { threadOpen } = defineProps<{
  threadOpen: boolean
}>()

const emit = defineEmits<{
  touchStart: [TouchEvent]
  touchMove: [TouchEvent]
  touchEnd: [TouchEvent]
  touchCancel: [TouchEvent]
}>()

const { isMobile } = useScreenSize()
const overlayLayer = usePortalTarget()
const showReadingPane = useReadingPane()
const split = computed(() => !isMobile.value && showReadingPane.value)

const listColumn = useTemplateRef('listColumn')
const listWidth = ref(readListWidth())
const resizing = ref(false)

const clampTo = (width: number) => {
  const row = listColumn.value?.parentElement?.clientWidth ?? window.innerWidth
  return clampListWidth(width, row, window.innerWidth >= 1024)
}

let stopResize: (() => void) | undefined

const startResize = (event: PointerEvent) => {
  const checkedEventTarget = event.currentTarget
  if (!(checkedEventTarget instanceof HTMLElement)) return

  if (event.button !== 0 || !listColumn.value) return
  event.preventDefault()
  const handle = checkedEventTarget
  handle.setPointerCapture(event.pointerId)
  const startX = event.clientX
  const startWidth = listColumn.value.offsetWidth
  resizing.value = true
  document.body.style.userSelect = 'none'
  document.body.style.cursor = 'col-resize'

  const move = (e: PointerEvent) => (listWidth.value = clampTo(startWidth + e.clientX - startX))
  const end = () => {
    stopResize = undefined
    resizing.value = false
    document.body.style.userSelect = ''
    document.body.style.cursor = ''
    handle.removeEventListener('pointermove', move)
    handle.removeEventListener('pointerup', end)
    handle.removeEventListener('pointercancel', end)
    handle.removeEventListener('lostpointercapture', end)
    writeListWidth(listWidth.value)
  }
  stopResize = end
  handle.addEventListener('pointermove', move)
  handle.addEventListener('pointerup', end)
  handle.addEventListener('pointercancel', end)
  handle.addEventListener('lostpointercapture', end)
}
onBeforeUnmount(() => stopResize?.())

const nudge = (by: number) => {
  if (!listColumn.value) return
  listWidth.value = clampTo(listColumn.value.offsetWidth + by)
  writeListWidth(listWidth.value)
}

const resetWidth = () => {
  listWidth.value = undefined
  writeListWidth()
}
</script>
