<template>
  <CoreEditor
    ref="textEditor"
    v-model:edited="edited"
    :file
    :document
    :settings
    :editable
    :extensions
    :comment-on-selection
    collaborative
    @save="handleSave"
  >
    <template v-for="(_, name) in $slots" #[name]>
      <slot :name="name" />
    </template>
  </CoreEditor>
</template>

<script setup lang="ts">
import { TextSelection } from '@tiptap/pm/state'
import { toast } from 'frappe-ui'
import { computed, nextTick, onBeforeUnmount, provide, ref, shallowRef, watch } from 'vue'

import type { DocumentThread } from '@/apps/drive'
import { writerBinding } from '@/apps/writer/collab/binding'
import { CommentShortcut } from '@/apps/writer/collab/commentShortcut'
import {
  redrawThreads,
  showThread,
  ThreadHighlights,
  type ThreadPlaces,
} from '@/apps/writer/collab/highlights'
import { anchorSelection } from '@/apps/writer/collab/places'
import { withUploads } from '@/apps/writer/collab/saving'
import { withinTenSeconds } from '@/apps/writer/collab/timeout'
import { ThreadsAfterUndo } from '@/apps/writer/collab/undone-anchors'
import { PasteSizeGuard } from '@/apps/writer/extensions/paste-size-guard'
import { FIRST_TAB_ID, tabIdAt } from '@/apps/writer/extensions/tabs'
import { OpeningHandover } from '@/apps/writer/opening/openingEditor'
import type {
  EditorFile,
  WriterDocument,
  WriterSettings,
} from '@/apps/writer/surface/writerDocument'
import type { CollabRoom } from '@/platform/collab'
import { peopleOf, presenceColours } from '@/platform/collab/peers'

import CoreEditor from './CoreEditor.vue'

const props = defineProps<{
  room: CollabRoom
  file: EditorFile
  document: WriterDocument
  settings: WriterSettings
  editable: boolean
  threads: DocumentThread[]
  litThread?: string | null
  draftAnchors?: string[]
}>()

const openThread = defineModel<string | null>('openThread', { default: null })
const emit = defineEmits<{
  comment: [anchor: string]
  commentOnDocument: []
  reanchor: [anchors: Record<string, string>]
}>()

const edited = ref(false)
const textEditor = ref<InstanceType<typeof CoreEditor> | null>(null)

const editor = computed(() => textEditor.value?.editor)
provide('editor', editor)

const presence = props.room.presence
const roster = shallowRef(presence?.peers ?? [])
const stopListening = presence?.onChange(() => {
  roster.value = presence.peers
})
onBeforeUnmount(() => stopListening?.())

const peers = computed(() => {
  const colours = presence && presenceColours(presence)
  return peopleOf(roster.value, colours || new Map())
})
const places = shallowRef<ThreadPlaces>(new Map())
const isFrozen = ref(false)
const uploading = computed(() => textEditor.value?.uploading ?? 0)

defineExpose({ editor, peers, places, isFrozen, uploading })

function handleFrozen() {
  isFrozen.value = true
}

const extensions = [
  ...writerBinding(props.room, handleFrozen),
  PasteSizeGuard.configure({
    limits: () => props.room.status.limits,
    atLimit: () => props.room.status.isAtLimit,
    onTooLarge: () => toast.error(__('Too large to add at once. Add it in parts.')),
    onNearFull: () => toast.warning(__('This document is nearly full. Some changes may not save.')),
  }),
  ThreadHighlights.configure({
    threads: () => props.threads,
    drafts: () => props.draftAnchors ?? [],
    onPlaced: (placed) => {
      places.value = placed
    },
    open: () => openThread.value,
    lit: () => props.litThread ?? null,
    onOpened: (name) => {
      openThread.value = name
    },
  }),
  ThreadsAfterUndo.configure({
    threads: () => props.threads,
    moved: (anchors) => emit('reanchor', anchors),
  }),
  CommentShortcut.configure({
    onText: commentOnSelection,
    onDocument: () => emit('commentOnDocument'),
  }),
  OpeningHandover.configure({ node: props.file.doc.name }),
]

watch([() => props.threads, () => props.draftAnchors, openThread, () => props.litThread], () => {
  if (editor.value) {
    redrawThreads(editor.value.view)
  }
})

watch(openThread, async (name) => {
  const instance = editor.value
  if (!name || !instance) {
    return
  }

  const place = places.value.get(name)
  const resolved = props.threads.find((thread) => thread.name === name)?.resolved
  if (place?.kind === 'text' && !resolved) {
    const tab = tabIdAt(instance.state.doc, place.from)
    if (tab !== (instance.storage.tab.activeTabId ?? FIRST_TAB_ID)) {
      instance.chain().setTextSelection(place.from).changeTab(tab, true, false).run()
      await nextTick()
    }
  }

  showThread(instance.view, name)
})

function commentOnSelection() {
  const view = editor.value?.view
  const anchor = view && anchorSelection(view.state)
  if (!anchor) {
    return
  }

  const { tr } = view.state
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.selection.to)))
  emit('comment', anchor)
}

async function handleSave(_manual: boolean, _html: string | null, done?: () => void) {
  const room = withUploads(props.room, uploading)
  await withinTenSeconds(room.flush())
  if (room.status.saveState === 'clean') {
    done?.()
  } else if (done) {
    toast.warning(__('Not saved yet. Your changes are kept in this tab.'))
  }
}
</script>
