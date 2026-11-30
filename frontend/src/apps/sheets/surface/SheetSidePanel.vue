<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'

import {
  DriveDocumentSidePanel,
  type DocumentComments,
  type DocumentPanel,
  type DocumentSession,
  type DocumentVersion,
} from '@/apps/drive'
import { toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

import { cellLabel, cellPlaces } from './commentPlaces'
import { readAnchor } from './records'

const props = defineProps<{
  session: DocumentSession
  comments: DocumentComments
  sheets: readonly string[]
  canComment: boolean
  canEditDocument: boolean
  goToCell: (sheet: string, cell: string) => boolean
  isRestoringVersion: boolean
  saveFirst: () => Promise<void>
}>()
const emit = defineEmits<{
  restoreVersion: [version: DocumentVersion]
  downloadVersion: [version: DocumentVersion]
  back: []
}>()
const panel = defineModel<DocumentPanel | null>('panel', { required: true })
const previewedVersion = defineModel<DocumentVersion | null>('previewedVersion', { required: true })

const sharedPanel = useTemplateRef('sharedPanel')
defineExpose({ reloadVersions: () => sharedPanel.value?.reloadVersions() })

const openThread = ref<string | null>(null)
const places = computed(() => cellPlaces(props.comments.threads.value, props.sheets))

const openedThread = computed(() =>
  props.comments.threads.value.find((shown) => shown.name === openThread.value),
)

watch(
  () => openedThread.value?.name,
  () => {
    const thread = openedThread.value
    if (!thread) {
      return
    }

    const cell = readAnchor(thread.anchor)
    if (cell && !props.goToCell(cell.sheet, cell.cell)) {
      toast.info(__('{0} is no longer in this spreadsheet', [cellLabel(cell)]))
    }
  },
)

function keepFromGrid(event: KeyboardEvent) {
  if (event.key !== 'Escape') {
    event.stopPropagation()
  }
}
</script>

<template>
  <div class="contents" @click.stop @keydown="keepFromGrid">
    <DriveDocumentSidePanel
      ref="sharedPanel"
      v-model:panel="panel"
      v-model:open-thread="openThread"
      v-model:previewed-version="previewedVersion"
      :session
      :comments
      :places
      :can-comment
      :can-edit-document
      :can-share="session.canShare.value"
      :can-restore-version="canEditDocument"
      :can-save-version="canEditDocument"
      :is-restoring-version
      :save-first
      noun="spreadsheet"
      :draft-label="__('Add a comment on the cell')"
      @restore-version="emit('restoreVersion', $event)"
      @download-version="emit('downloadVersion', $event)"
      @back="emit('back')"
    />
  </div>
</template>
