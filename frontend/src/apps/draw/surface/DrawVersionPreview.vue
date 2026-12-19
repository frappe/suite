<script setup lang="ts">
import '../styles.css'

import { provide, ref, watch } from 'vue'

import { fetchVersion, type DocumentSession } from '@/apps/drive'

import { DRAWING_DOCUMENT, type CanvasView } from '../canvas/drawingDocument'
import InfiniteCanvas from '../components/InfiniteCanvas.vue'
import { createVersionDrawing } from './versionDrawing'
import { readVersionBody, versionScene } from './versions'

const props = defineProps<{
  session: DocumentSession
  seq: number
  view: CanvasView | null
  pictureUrl: (source: string) => string
}>()

const drawing = createVersionDrawing(props.pictureUrl, props.view)
provide(DRAWING_DOCUMENT, drawing)
const failed = ref(false)
let latestRequest = 0

async function showVersion(seq: number) {
  const thisRequest = ++latestRequest
  drawing.wait()
  try {
    const scene = versionScene(await readVersionBody(await fetchVersion(props.session, seq)))
    if (thisRequest !== latestRequest) return
    failed.value = false
    drawing.show(scene)
  } catch {
    if (thisRequest === latestRequest) failed.value = true
  }
}

watch(() => props.seq, showVersion, { immediate: true })
</script>

<template>
  <div class="app-shell" role="region" :aria-label="__('Version preview')">
    <p v-if="failed" class="m-auto px-6 text-center text-p-sm text-ink-gray-6" role="status">
      {{ __("This version can't be shown.") }}
    </p>
    <InfiniteCanvas v-else active-tool="select" />
  </div>
</template>
