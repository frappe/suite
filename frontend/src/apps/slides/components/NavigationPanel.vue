<template>
  <div :class="[panelClasses, attrs.class]" @click.stop>
    <div v-if="slidesLength" class="flex items-center justify-between px-4 pt-3">
      <span :class="labelClasses">{{ __('Slide') }}</span>
      <span :class="labelClasses">{{
        __('{0} of {1}', [(slideIndex ?? 0) + 1, slidesLength])
      }}</span>
    </div>
    <div
      ref="scrollableArea"
      class="faded-scroll [--fade-length:6px] min-h-0 flex-1 overflow-y-auto p-4 pt-3 no-scrollbar"
    >
      <component :is="menuWrapper" v-bind="menuWrapperProps">
        <div :style="virtualContainerStyles">
          <div
            v-for="virtualRow in virtualRows"
            :key="String(virtualRow.key)"
            :class="getRowClasses(orderedSlides[virtualRow.index])"
            :style="getRowStyles(virtualRow)"
            @click="handleSlideClick(orderedSlides[virtualRow.index])"
            @mousedown="startSort($event, virtualRow.index)"
            @contextmenu="handleSlideContextMenu(virtualRow.index)"
          >
            <ThumbnailContainer
              :slide="orderedSlides[virtualRow.index]"
              :is-active="isSlideActive(orderedSlides[virtualRow.index])"
              :scale="thumbnailScale"
              :height="thumbnailHeight"
            />
          </div>
        </div>
      </component>

      <div
        v-if="!inReadonlyMode && presentationDoc"
        :class="insertButtonClasses"
        @click="openLayoutDialog(slidesLength - 1)"
      >
        <span class="lucide-plus size-4" aria-hidden="true" />
        <span class="font-text text-base">{{ __('Add slide') }}</span>
      </div>
    </div>
  </div>

  <div v-if="!isNavigationPanelOpen" :class="toggleButtonClasses" @click="toggleNavigationPanel">
    <span class="lucide-chevron-right size-4" aria-hidden="true" />
  </div>
</template>

<script setup lang="ts">
import { useVirtualizer, type VirtualItem } from '@tanstack/vue-virtual'
import { ContextMenu } from 'frappe-ui'
import {
  computed,
  inject,
  nextTick,
  onActivated,
  ref,
  useAttrs,
  useTemplateRef,
  watch,
  type CSSProperties,
  type Ref,
} from 'vue'

import ThumbnailContainer from '@/apps/slides/components/ThumbnailContainer.vue'
import { useDragSort } from '@/apps/slides/composables/useDragSort'
import { useNavigationPanel } from '@/apps/slides/composables/useNavigationPanel'
import { reorderSlidesCommand } from '@/apps/slides/stores/commands'
import { resetFocus } from '@/apps/slides/stores/element'
import { commandHistory } from '@/apps/slides/stores/historyMeta'
import { presentationDoc, slidesLength } from '@/apps/slides/stores/presentation'
import { focusedSlide, slideIndex, slides } from '@/apps/slides/stores/slide'
import type { SlideData } from '@/apps/slides/types'
import { labelClasses } from '@/apps/slides/utils/constants'
import { buildSlideContextOptions } from '@/apps/slides/utils/slideMenu'

const attrs = useAttrs()

const inReadonlyMode = inject<Ref<boolean>>('inReadonlyMode', ref(false))

const emit = defineEmits<{
  changeSlide: [index: number]
}>()

const openLayoutDialog = inject<(index: number) => void>('openLayoutDialog', () => {})

const activeOptions = ref<ReturnType<typeof buildSlideContextOptions>>([])

const menuWrapper = computed(() => (inReadonlyMode.value ? 'div' : ContextMenu))
const menuWrapperProps = computed(() =>
  inReadonlyMode.value ? {} : { options: activeOptions.value },
)

const handleSlideContextMenu = (index: number) => {
  if (inReadonlyMode.value) return
  activeOptions.value = buildSlideContextOptions({ index, openLayoutDialog })
}

const SLIDE_WIDTH = 960
const SLIDE_ASPECT = 540 / 960
const ROW_GAP = 8

const PANEL_WIDTH = 224
const PANEL_PADDING_X = 16
const THUMBNAIL_WIDTH = PANEL_WIDTH - PANEL_PADDING_X * 2
const thumbnailScale = THUMBNAIL_WIDTH / SLIDE_WIDTH
const thumbnailHeight = THUMBNAIL_WIDTH * SLIDE_ASPECT
const rowSize = thumbnailHeight + ROW_GAP * 2

const scrollableArea = useTemplateRef<HTMLDivElement>('scrollableArea')

const { isNavigationPanelOpen, toggleNavigationPanel } = useNavigationPanel()

const handleSortEnd = (sortChange: { oldIndex: number; newIndex: number } | null) => {
  if (!sortChange) return

  resetFocus()
  commandHistory?.execute(reorderSlidesCommand(sortChange))
}

const slideSort = useDragSort(scrollableArea, slidesLength, rowSize, handleSortEnd)

function startSort(event: MouseEvent, index: number) {
  slideSort.handleSortStart(event, index)
}

const insertButtonClasses =
  'mb-10 flex aspect-video w-full cursor-pointer items-center justify-center gap-2 rounded-6 bg-surface-gray-2 text-ink-gray-5 hover:bg-surface-gray-3'

const panelClasses = computed(() => {
  const positionClass = isNavigationPanelOpen.value ? 'left-0' : '-left-56'
  const baseClasses = [
    'w-56',
    'flex',
    'flex-col',
    'border-r',
    'border-outline-elevation-1',
    'bg-surface-elevation-1',
    'transition-all',
    'duration-300',
    'ease-in-out',
  ]
  return [...baseClasses, positionClass]
})

const toggleButtonClasses = computed(() => {
  const baseClasses = 'flex cursor-pointer items-center bg-surface-elevation-1'
  if (isNavigationPanelOpen.value) {
    return `${baseClasses} border border-outline-elevation-1 fixed -left-0.4 bottom-0 h-10 w-48 justify-between p-4`
  }
  return `${baseClasses} absolute top-1/2 transform -transform-y-1/2 h-12 w-4 justify-center rounded-r-6 shadow-xl`
})

const orderedSlides = computed<SlideData[]>(() => {
  const startIndex = slideSort.itemStartIndex.value
  const previewIndex = slideSort.itemPreviewIndex.value

  if (startIndex == null || previewIndex == null) {
    return slides.value
  }

  const nextSlides = [...slides.value]

  const [draggedSlide] = nextSlides.splice(startIndex, 1)
  nextSlides.splice(previewIndex, 0, draggedSlide)

  return nextSlides
})

const rowVirtualizer = useVirtualizer(
  computed(() => ({
    count: slides.value.length,
    getScrollElement: () => scrollableArea.value,
    estimateSize: () => rowSize,
    overscan: 3,
  })),
)

const virtualRows = computed(() => rowVirtualizer.value.getVirtualItems())
const totalSize = computed(() => rowVirtualizer.value.getTotalSize())

const virtualContainerStyles = computed<CSSProperties>(() => ({
  height: `${totalSize.value}px`,
  width: '100%',
  position: 'relative',
}))

const isSlideActive = (slide: SlideData) => slideIndex.value === slides.value.indexOf(slide)

const handleSlideClick = async (slide: SlideData) => {
  if (slideSort.shouldIgnoreClick()) return

  const index = slides.value.indexOf(slide)

  if (isSlideActive(slide) && !inReadonlyMode.value) {
    resetFocus()
    focusedSlide.value = index
    return
  }
  emit('changeSlide', index)
}

const scrollToVirtualItem = (index: number, behavior: 'auto' | 'smooth' = 'smooth') => {
  rowVirtualizer.value.scrollToIndex(index, {
    align: 'center',
    behavior,
  })
}

const isItemFullyVisible = (scrollElement: HTMLElement, virtualItem: VirtualItem) => {
  const viewportTop = scrollElement.scrollTop
  const viewportBottom = viewportTop + scrollElement.clientHeight

  const itemTop = virtualItem.start
  const itemBottom = virtualItem.end

  return itemTop >= viewportTop && itemBottom <= viewportBottom
}

const scrollToSlide = (index: number) => {
  const scrollElement = scrollableArea.value
  if (!scrollElement) return

  const virtualItem = rowVirtualizer.value.getVirtualItems().find((v) => v.index === index)
  if (!virtualItem) {
    return scrollToVirtualItem(index, 'auto')
  }

  const fullyVisible = isItemFullyVisible(scrollElement, virtualItem)
  if (!fullyVisible) {
    scrollToVirtualItem(index)
  }
}

const getRowClasses = (slide: SlideData) => [
  'virtual-row-wrapper',
  { 'is-active': isSlideActive(slide) },
]

const getRowStyles = (virtualRow: VirtualItem): CSSProperties => ({
  position: 'absolute',
  top: 0,
  left: 0,
  width: '100%',
  height: `${virtualRow.size}px`,
  transform: `translateY(${virtualRow.start}px)`,
})

watch(
  () => slideIndex.value,
  (index) => {
    if (!isNavigationPanelOpen.value) return
    scrollToSlide(index)
  },
)

onActivated(() => {
  nextTick(() => {
    const scrollElement = scrollableArea.value
    if (!scrollElement || !isNavigationPanelOpen.value) return
    scrollElement.dispatchEvent(new Event('scroll'))
    rowVirtualizer.value.scrollToIndex(slideIndex.value, { align: 'start', behavior: 'auto' })
  })
})
</script>
