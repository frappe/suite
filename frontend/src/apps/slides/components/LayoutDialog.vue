<template>
  <Dialog v-model:open="showLayoutDialog" size="4xl" :title="__('Select a layout')">
    <div class="no-scrollbar grid max-h-[32rem] grid-cols-3 gap-6 overflow-y-auto">
      <div
        v-for="layout in layouts"
        :key="layout.idx"
        class="aspect-video cursor-pointer overflow-hidden rounded-6 border border-outline-gray-1 hover:border-outline-gray-2"
        :style="getThumbnailCardStyles(layout.thumbnail ?? '')"
        @click="insertSlideWithLayout(layout)"
      >
        <SlidePreview v-if="layout.thumbnail == ''" :slide="layout" :scale="LAYOUT_PREVIEW_SCALE" />
      </div>
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import { Dialog } from 'frappe-ui'
import { computed, provide } from 'vue'

import SlidePreview from '@/apps/slides/components/SlidePreview.vue'
import { presentationTheme, templateList } from '@/apps/slides/stores/presentation'
import { templateMediaUrl } from '@/apps/slides/stores/templateLayouts'
import { getThumbnailCardStyles } from '@/apps/slides/utils/helpers'

interface SlideLayout {
  idx?: number | string
  thumbnail?: string | null
  [key: string]: unknown
}

interface PresentationTemplate {
  name: string
  layouts?: SlideLayout[]
}

const LAYOUT_PREVIEW_SCALE = 800 / 3 / 960

const emit = defineEmits<{ insert: [layout: SlideLayout] }>()

provide('templateMediaUrl', templateMediaUrl)

const layouts = computed<SlideLayout[]>(() => {
  const list: PresentationTemplate[] | undefined = templateList.value
  const template = list?.find((t) => t.name === presentationTheme.value)
  return template?.layouts || []
})

const showLayoutDialog = defineModel<boolean>('open', { required: true })

const insertSlideWithLayout = (layout: SlideLayout) => {
  showLayoutDialog.value = false
  emit('insert', layout)
}
</script>
