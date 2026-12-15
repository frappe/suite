<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed, onBeforeUnmount, onMounted, provide, ref } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'

import { DriveDocumentHeader, type DocumentSession } from '@/apps/drive'
import UsersBar from '@/platform/collab/UsersBar.vue'
import { useHideRail } from '@/platform/rail'
import { useInteractionWithin } from '@/platform/shortcuts'
import { translate as __ } from '@/platform/translation'

import DrawEditor from '../App.vue'
import { DRAWING_DOCUMENT } from '../canvas/drawingDocument'
import { createLiveDrawing } from './liveDrawing'

const props = defineProps<{ session: DocumentSession; focused?: boolean; follow?: string | null }>()
const emit = defineEmits<{ 'update:follow': [user: string | null] }>()
const surfaceRoot = ref<HTMLElement | null>(null)
const interactedWithin = useInteractionWithin(
  (target) => !!surfaceRoot.value && surfaceRoot.value.contains(target),
)
const drawing = createLiveDrawing(props.session, {
  follow: () => props.follow ?? null,
  onUnfollow: () => emit('update:follow', null),
  ownsKeyboard: () => !props.focused || interactedWithin.value,
})
provide(DRAWING_DOCUMENT, drawing)
const editor = ref<InstanceType<typeof DrawEditor> | null>(null)
const {
  mode,
  readable,
  editable,
  saveState,
  isPaused,
  isUnreadable,
  hasUnsent,
  collaborators,
  room,
} = drawing

useHideRail(() => !props.focused && readable.value && mode.value !== 'failed')

const notice = computed(() => {
  if (mode.value === 'converting')
    return __('This drawing is being upgraded for live editing. It opens for editing shortly.')
  if (mode.value === 'refused')
    return __('This drawing could not be upgraded for live editing, so it opens read only.')
  if (mode.value === 'failed') return __('Could not open this drawing.')
  if (isUnreadable.value)
    return __(
      'This drawing grew past what the canvas can show. Editing is paused so nothing is lost.',
    )
  if (isPaused.value && hasUnsent.value)
    return __('Editing paused. Your latest changes are kept on this device.')
  if (isPaused.value) return __('Editing paused. Reload to keep drawing.')
  return ''
})

function reload() {
  if (props.focused) void drawing.reopen()
  else location.reload()
}

async function leave(): Promise<boolean> {
  await editor.value?.flush()
  if (!hasUnsent.value || room.value?.status.isKeptOnDevice) return true
  return window.confirm(__('Some changes have not reached the server yet. Leave this drawing?'))
}

function warnUnsent(event: BeforeUnloadEvent) {
  if (hasUnsent.value && !room.value?.status.isKeptOnDevice) event.preventDefault()
}

if (!props.focused) {
  onBeforeRouteLeave(leave)
  onBeforeRouteUpdate((to, from) => (to.params.node === from.params.node ? true : leave()))
}
onMounted(() => {
  if (!props.focused) window.addEventListener('beforeunload', warnUnsent)
  void drawing.open()
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', warnUnsent)
  editor.value?.commitNow()
  drawing.close()
})
</script>

<template>
  <div
    ref="surfaceRoot"
    class="flex h-full min-h-0 w-full min-w-0 flex-col bg-surface-base text-ink-gray-8"
  >
    <div v-if="!readable" class="m-auto px-6 text-center" role="alert">
      {{ __('You no longer have permission to read this drawing.') }}
    </div>
    <template v-else>
      <DriveDocumentHeader
        v-if="!focused"
        :session="session"
        title-label="Drawing title"
        :save-state="saveState"
        :view-only="!editable && mode === 'live' && !isPaused"
        :state-badge="isPaused ? __('Editing paused') : ''"
      >
        <template #actions>
          <UsersBar v-if="collaborators.length" :users="collaborators" />
        </template>
      </DriveDocumentHeader>
      <div
        v-if="notice"
        class="flex flex-wrap items-center gap-2 border-b border-outline-gray-2 px-3 py-2 text-sm"
        role="status"
      >
        <span>{{ notice }}</span>
        <Button v-if="mode === 'failed' || isPaused" :label="__('Reload')" @click="reload" />
      </div>
      <DrawEditor ref="editor" class="min-h-0 flex-1" />
    </template>
  </div>
</template>
