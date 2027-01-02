<template>
  <div
    class="absolute bottom-10 left-1/2 z-10 flex -translate-x-1/2 items-center justify-center gap-1 rounded-4 bg-surface-elevation-1 p-0.5 shadow-md"
  >
    <Tooltip text="Text" :hover-delay="700">
      <div
        class="cursor-pointer rounded-4 p-2 hover:bg-surface-gray-3"
        @click="addTextElement(null)"
      >
        <span class="lucide-type size-4 text-ink-gray-7" aria-hidden="true" />
      </div>
    </Tooltip>

    <Tooltip text="Media" :hover-delay="700">
      <div class="cursor-pointer rounded-4 p-2 hover:bg-surface-gray-3" @click="openFilePicker">
        <span class="lucide-image-plus size-4 text-ink-gray-7" aria-hidden="true" />
      </div>
    </Tooltip>

    <ToolDropdown :tooltip="__('Shapes')" icon="lucide-shapes" :options="shapeTools" />

    <ToolDropdown :tooltip="__('Lines')" :icon="Polyline" :options="lineTools" />

    <TableDropdown />

    <input
      ref="filePicker"
      type="file"
      class="hidden"
      :accept="allowedImageFileTypes.concat('video/*').join(',')"
      @change="addMedia"
    />
  </div>
</template>

<script setup lang="ts">
import { Tooltip } from 'frappe-ui'
import { useTemplateRef } from 'vue'

import TableDropdown from '@/apps/slides/components/TableDropdown.vue'
import ToolDropdown from '@/apps/slides/components/ToolDropdown.vue'
import Polyline from '@/apps/slides/icons/Polyline.vue'
import { addTextElement } from '@/apps/slides/stores/element'
import { allowedImageFileTypes } from '@/apps/slides/utils/constants'
import { handleUploadedMedia } from '@/apps/slides/utils/mediaUploads'
import { lineTools, shapeTools } from '@/apps/slides/utils/toolbarTools'

const filePicker = useTemplateRef<HTMLInputElement>('filePicker')

const openFilePicker = () => filePicker.value?.click()

const addMedia = (e: Event) => {
  if (!(e.target instanceof HTMLInputElement)) return
  const file = e.target.files?.[0]
  if (file) handleUploadedMedia([file])
  e.target.value = ''
}
</script>
