<script setup lang="ts">
import type { Editor } from '@tiptap/vue-3'
import { Skeleton } from 'frappe-ui'
import {
  computed,
  inject,
  nextTick,
  onBeforeUnmount,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue'

import { fetchVersion, type DocumentSession } from '@/apps/drive'
import PreviewPane from '@/apps/writer/components/PreviewPane.vue'
import { DRIVE_FILE_URL } from '@/apps/writer/extensions/drive-files'
import { DOCUMENT_MEDIA } from '@/apps/writer/extensions/drive-media'
import type { LayoutSettings } from '@/apps/writer/utils/editor-layout'
import { previewEditor } from '@/apps/writer/utils/preview-editor'

import { readVersion } from './versions'

const props = defineProps<{
  session: DocumentSession
  seq: number
  settings: LayoutSettings
}>()

const media = inject(DOCUMENT_MEDIA, null)
const driveFileUrl = inject(DRIVE_FILE_URL, null)

const editor = shallowRef<Editor | null>(null)
const loading = ref(true)
const failed = ref(false)

let latestRequest = 0

async function showVersion(seq: number) {
  const thisRequest = ++latestRequest
  loading.value = !editor.value

  try {
    const version = await readVersion(await fetchVersion(props.session, seq))
    if (thisRequest !== latestRequest) return

    const previousEditor = editor.value
    failed.value = false
    editor.value = previewEditor(
      version.content,
      media,
      () => {
        failed.value = true
      },
      driveFileUrl,
    )
    await nextTick()
    previousEditor?.destroy()
  } catch {
    if (thisRequest === latestRequest) {
      failed.value = true
    }
  } finally {
    if (thisRequest === latestRequest) {
      loading.value = false
    }
  }
}

watch(() => props.seq, showVersion, { immediate: true })

const pane = useTemplateRef<InstanceType<typeof PreviewPane>>('pane')
defineExpose({ scroller: computed(() => pane.value?.scroller ?? null) })

onBeforeUnmount(() => {
  latestRequest++
  editor.value?.destroy()
})
</script>

<template>
  <PreviewPane
    ref="pane"
    :editor="editor"
    :settings="settings"
    :label="__('Version preview')"
    :is-loading="loading"
    :is-failed="failed"
  >
    <template #loading>
      <div class="space-y-3 px-5 pt-6">
        <Skeleton
          v-for="width in ['70%', '92%', '84%', '60%']"
          :key="width"
          class="h-3.5 rounded-4"
          :style="{ width }"
        />
      </div>
    </template>
    <template #failed>{{ __("This version can't be shown.") }}</template>
  </PreviewPane>
</template>
