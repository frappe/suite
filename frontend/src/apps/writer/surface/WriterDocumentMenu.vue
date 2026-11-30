<script setup lang="ts">
import type { Editor } from '@tiptap/core'
import { computed, ref } from 'vue'

import {
  DriveDocumentMenu,
  waitForFocusBack,
  type DocumentPanel,
  type DocumentSession,
} from '@/apps/drive'
import emitter from '@/apps/writer/emitter'
import { listTabs } from '@/apps/writer/extensions/tabs'
import { toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

import { downloadDocx, downloadMarkdown, exportHTML, type ExportScope } from './exports'

const props = defineProps<{
  session: DocumentSession
  editor: Editor | null
  settings: Record<string, unknown>
  editable: boolean
  canSaveVersion: boolean
  canLock: boolean
  isLocked: boolean
  panels?: readonly DocumentPanel[]
  panel?: DocumentPanel | null
}>()

const emit = defineEmits<{
  saveVersion: []
  setLocked: [lock: boolean]
  togglePanel: [panel: DocumentPanel]
}>()

const DOCX_TYPES = '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const hasTabs = ref(false)
const focusBack = waitForFocusBack()

function noteTabs(open: boolean) {
  if (open && props.editor) {
    hasTabs.value = listTabs(props.editor).length > 1
  }
}

type Download = (html: string) => Promise<void>

async function download(save: Download, scope: ExportScope) {
  if (!props.editor) return
  try {
    await save(exportHTML(props.editor, scope))
  } catch (error) {
    console.error(error)
    toast.error(__('Could not export this document'))
  }
}

function exportOption(label: string, save: Download) {
  const icon = 'lucide-download'
  if (!hasTabs.value) return { label, icon, onClick: () => void download(save, 'document') }
  return {
    label,
    icon,
    submenu: [
      { label: __('Current tab'), onClick: () => void download(save, 'tab') },
      { label: __('All tabs'), onClick: () => void download(save, 'document') },
    ],
  }
}

function pickVersion() {
  focusBack.wait(() => emit('saveVersion'))
}

function saveVersionOnFocusBack() {
  focusBack.focused()
}

const review = computed(() =>
  props.canSaveVersion
    ? [{ label: __('Save version'), icon: 'lucide-bookmark', onClick: pickVersion }]
    : [],
)

const lock = computed(() => {
  if (!props.canLock) return []
  const isLocked = props.isLocked
  return [
    {
      label: isLocked ? __('Unlock') : __('Lock'),
      icon: isLocked ? 'lucide-lock-open' : 'lucide-lock',
      onClick: () => emit('setLocked', !isLocked),
    },
  ]
})

const transfer = computed(() => {
  const title = props.session.title.value
  return [
    exportOption(__('Export as DOCX'), (html) =>
      downloadDocx(html, title, props.settings, props.session.credentials.fetch),
    ),
    exportOption(__('Export as Markdown'), (html) =>
      downloadMarkdown(html, title, props.session.credentials.fetch),
    ),
    {
      label: __('Export as PDF'),
      icon: 'lucide-download',
      onClick: () => emitter.emit('print-file'),
    },
    ...(props.editable
      ? [{ label: __('Import DOCX'), icon: 'lucide-upload', onClick: pickDocx }]
      : []),
  ]
})

function pickDocx() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = DOCX_TYPES
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    if (file) void importFile(file)
  })
  input.click()
}

async function importFile(file: File) {
  const editor = props.editor
  if (!editor || !props.editable) return
  const { importDocx } = await import('@/apps/writer/utils/docximporter')
  await importDocx(file, { editor: { value: editor }, currentFileId: props.session.nodeId })
}
</script>

<template>
  <DriveDocumentMenu
    :session="session"
    :panels="panels"
    :panel="panel"
    :review="review"
    :transfer="transfer"
    :settings="lock"
    :disabled="!editor && !panels?.length"
    @toggle-panel="emit('togglePanel', $event)"
    @open="noteTabs"
    @focus-back="saveVersionOnFocusBack"
  />
</template>
