<template>
  <div
    class="flex h-full w-72 flex-col border-l border-outline-elevation-1 bg-surface-elevation-1"
    @mousedown="keepEditorFocus"
  >
    <template v-if="activeElementIds.length">
      <div class="flex shrink-0 items-center justify-between px-4 py-3">
        <span :class="labelClasses">{{ selectionLabel }}</span>
        <button
          type="button"
          :title="isSelectionLocked ? __('Unlock') : __('Lock')"
          :class="lockClasses"
          @click="toggleLock()"
        >
          <span v-if="isSelectionLocked" class="lucide-lock size-3.5" aria-hidden="true" />
          <span v-else class="lucide-lock-open size-3.5" aria-hidden="true" />
        </button>
      </div>
      <hr class="border-t" />
    </template>
    <div class="no-scrollbar flex-1 overflow-y-auto px-4">
      <div v-if="activeElementIds.length">
        <FrameSection />
        <hr class="border-t" />
        <ArrangeSection />
        <template v-if="activeElement?.type === 'table'">
          <hr class="border-t" />
          <TableSection />
          <hr class="border-t" />
          <TableGridSection />
          <hr class="border-t" />
          <TableCellSection />
        </template>
        <template v-if="showFont">
          <hr class="border-t" />
          <FontSection />
          <hr class="border-t" />
          <ParagraphSection />
        </template>
        <template v-if="isShapeSelection && !isEditingShapeText">
          <hr class="border-t" />
          <ShapeStyleSection />
        </template>
        <template v-if="activeElement?.type === 'image'">
          <hr class="border-t" />
          <ImageSection />
        </template>
        <template v-if="activeElement?.type === 'video'">
          <hr class="border-t" />
          <PlaybackSection />
        </template>
        <template v-if="isMediaSelection">
          <hr class="border-t" />
          <BorderSection :key="activeElementIds.join()" />
        </template>
        <template v-if="showShadow">
          <hr class="border-t" />
          <ShadowSection :key="activeElementIds.join()" />
        </template>
        <hr class="border-t" />
        <AppearanceSection />
      </div>
      <div v-else-if="currentSlide">
        <BackgroundSection />
        <hr class="border-t" />
        <TransitionSection />
        <hr class="border-t" />
        <SlidePlaybackSection />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, provide } from 'vue'

import {
  activeElement,
  activeElementIds,
  activeElements,
  firstEditableElement,
  focusElementId,
  isSelectionLocked,
  toggleLock,
} from '@/apps/slides/stores/element'
import { currentSlide } from '@/apps/slides/stores/slide'
import { labelClasses } from '@/apps/slides/utils/constants'

import AppearanceSection from './AppearanceSection.vue'
import ArrangeSection from './ArrangeSection.vue'
import BackgroundSection from './BackgroundSection.vue'
import BorderSection from './BorderSection.vue'
import FontSection from './FontSection.vue'
import FrameSection from './FrameSection.vue'
import ImageSection from './ImageSection.vue'
import ParagraphSection from './ParagraphSection.vue'
import PlaybackSection from './PlaybackSection.vue'
import ShadowSection from './ShadowSection.vue'
import ShapeStyleSection from './ShapeStyleSection.vue'
import SlidePlaybackSection from './SlidePlaybackSection.vue'
import TableCellSection from './TableCellSection.vue'
import TableGridSection from './TableGridSection.vue'
import TableSection from './TableSection.vue'
import TransitionSection from './TransitionSection.vue'

provide('sectionInert', isSelectionLocked)

const isEditingShapeText = computed(
  () => activeElement.value?.type === 'shape' && focusElementId.value === activeElement.value?.id,
)

const isSelectionOf = (...types: string[]) =>
  Boolean(firstEditableElement.value) &&
  activeElements.value.every((el: { type?: string }) => !!el.type && types.includes(el.type))

const showFont = computed(() => isSelectionOf('text', 'table') || isEditingShapeText.value)
const isShapeSelection = computed(() => isSelectionOf('shape'))
const isMediaSelection = computed(() => isSelectionOf('image', 'video'))
const showShadow = computed(() => isSelectionOf('image', 'video', 'shape'))

const selectionLabel = computed(() => {
  const count = activeElementIds.value.length
  if (count > 1) return `${count} elements`
  const type = activeElement.value?.type
  return type ? type[0].toUpperCase() + type.slice(1) : ''
})

const lockClasses = computed(() => [
  'flex size-6 cursor-pointer items-center justify-center rounded-4 hover:bg-surface-gray-3',
  isSelectionLocked.value ? 'bg-surface-gray-3 text-ink-gray-7' : 'text-ink-gray-6',
])

const keepEditorFocus = (e: MouseEvent) => {
  if (e.target instanceof Element && e.target.closest('input, textarea')) return
  e.preventDefault()
}
</script>
