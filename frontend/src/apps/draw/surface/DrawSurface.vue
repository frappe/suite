<script setup lang="ts">
import { Button, dialog, toast } from 'frappe-ui'
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'

import {
  DriveDocumentHeader,
  DriveDocumentMenu,
  DriveDocumentSidePanel,
  DriveVersionShownBar,
  fetchVersion,
  useDocumentComments,
  type DocumentPanel,
  type DocumentSession,
  type DocumentVersion,
} from '@/apps/drive'
import { othersPresentWarning } from '@/platform/collab/restoreNotices'
import UsersBar from '@/platform/collab/UsersBar.vue'
import { versionTitle } from '@/platform/collab/versionDates'
import { LoadFailed } from '@/platform/load-failed'
import { useHideRail } from '@/platform/rail'
import { useSession } from '@/platform/session'
import { useInteractionWithin } from '@/platform/shortcuts'
import { translate as __ } from '@/platform/translation'

import DrawEditor from '../App.vue'
import { DRAWING_DOCUMENT } from '../canvas/drawingDocument'
import { SHAPE_LIMIT } from '../canvas/selection'
import DrawVersionPreview from './DrawVersionPreview.vue'
import { canExport, exportDrawing, saveFile, type ExportFormat } from './exportDrawing'
import { createLiveDrawing } from './liveDrawing'
import {
  addsToScene,
  draftFile,
  offerOldDrafts,
  type DraftChoice,
  type OldDraft,
} from './oldDrafts'
import { usePhone } from './usePhone'

const props = defineProps<{ session: DocumentSession; focused?: boolean; follow?: string | null }>()
const emit = defineEmits<{ 'update:follow': [user: string | null] }>()
const surfaceRoot = ref<HTMLElement | null>(null)
const interactedWithin = useInteractionWithin(
  (target) => !!surfaceRoot.value && surfaceRoot.value.contains(target),
)
const panel = ref<DocumentPanel | null>(null)
const previewed = ref<DocumentVersion | null>(null)
const sidePanel = shallowRef<InstanceType<typeof DriveDocumentSidePanel> | null>(null)
const phone = usePhone()
const userSession = useSession()
const drawing = createLiveDrawing(props.session, {
  follow: () => props.follow ?? null,
  onUnfollow: () => emit('update:follow', null),
  ownsKeyboard: () => !previewed.value && (!props.focused || interactedWithin.value),
  onVersionRestored: (restored) => void sidePanel.value?.tellRestoredByOther(restored),
  mayEdit: () => !phone.value,
})
provide(DRAWING_DOCUMENT, drawing)
const editor = ref<InstanceType<typeof DrawEditor> | null>(null)
const {
  mode,
  readable,
  editable,
  writable,
  saveState,
  isPaused,
  isUnreadable,
  hasTooManyShapes,
  skippedShapes,
  refusedReason,
  sizeLimit,
  hasUnsent,
  collaborators,
  room,
} = drawing

const SIZE_LIMIT = '4 MB'

useHideRail(() => !props.focused && readable.value && mode.value !== 'failed')

const notice = computed(() => {
  if (mode.value === 'converting')
    return __('This drawing is being upgraded for live editing. It opens for editing shortly.')
  if (mode.value === 'refused' && refusedReason.value === 'too_large')
    return __(
      'This drawing is larger than the {0} a drawing can hold for live editing, so it opens read only.',
      [SIZE_LIMIT],
    )
  if (mode.value === 'refused')
    return __('This drawing could not be upgraded for live editing, so it opens read only.')
  if (hasTooManyShapes.value)
    return __(
      'This drawing has more than {0} shapes, the most Draw can show. Editing is paused so nothing is lost.',
      [SHAPE_LIMIT.toLocaleString()],
    )
  if (isUnreadable.value)
    return __(
      "This drawing has content this version of Draw can't show. Editing is paused so nothing is lost. Reload to get the latest version.",
    )
  if (sizeLimit.value === 'full')
    return __(
      'This drawing reached its {0} size limit, so your last change was not saved. Reload, then delete shapes to free space.',
      [SIZE_LIMIT],
    )
  if (isPaused.value && hasUnsent.value)
    return __('Editing paused. Your latest changes are kept on this device.')
  if (isPaused.value) return __('Editing paused. Reload to keep drawing.')
  if (sizeLimit.value === 'near')
    return __('This drawing is at its {0} size limit. Delete shapes to free space.', [SIZE_LIMIT])
  if (skippedShapes.value === 1)
    return __(
      "1 shape in this drawing can't be shown in this version of Draw. It is kept, but hidden.",
    )
  if (skippedShapes.value)
    return __(
      "{0} shapes in this drawing can't be shown in this version of Draw. They are kept, but hidden.",
      [skippedShapes.value],
    )
  return ''
})

const explainsWhatShows = computed(
  () =>
    mode.value === 'refused' ||
    hasTooManyShapes.value ||
    isUnreadable.value ||
    skippedShapes.value > 0,
)

const asksGuestToSignIn = computed(
  () =>
    !userSession.user.value &&
    readable.value &&
    mode.value !== 'failed' &&
    !explainsWhatShows.value,
)

function signInHref() {
  return `/login?redirect-to=${encodeURIComponent(location.pathname)}`
}

const stateBadge = computed(() => {
  if (isPaused.value) return __('Editing paused')
  if (phone.value && writable.value) return __('View only on phone')
  return ''
})

const panels = computed(() => props.session.panels.value.filter((name) => name === 'versions'))
const comments = useDocumentComments(props.session, { isShown: () => false, isOpen: () => false })
const isRestoring = ref(false)
const canEditVersions = computed(() => editable.value && !!room.value)

const isExportable = ref(false)
const transfer = computed(() => [
  {
    label: __('Export as PNG'),
    icon: 'lucide-download',
    disabled: !isExportable.value,
    submenu: [
      { label: __('White background'), onClick: () => void exportAs('png') },
      { label: __('Transparent background'), onClick: () => void exportAs('png', true) },
    ],
  },
  {
    label: __('Export as SVG'),
    icon: 'lucide-download',
    disabled: !isExportable.value,
    onClick: () => void exportAs('svg'),
  },
])

function noteMenu(open: boolean) {
  if (open) isExportable.value = canExport(drawing.currentScene(), drawing.currentSelection())
}

async function exportAs(format: ExportFormat, transparent = false) {
  await finishInput()
  try {
    const { file, missing } = await exportDrawing({
      scene: drawing.currentScene(),
      selection: drawing.currentSelection(),
      format,
      transparent,
      loadPicture: drawing.loadPicture,
      fetch: props.session.credentials.fetch,
    })
    if (file) saveFile(file, `${props.session.title.value}.${format}`)
    if (missing.length) {
      const names = await Promise.all(missing.map((source) => drawing.pictureName(source)))
      toast.warning(
        file
          ? __('Some pictures could not be loaded, so they were left out')
          : __('The pictures could not be loaded, so nothing was exported'),
        { description: names.join(', ') },
      )
    } else if (!file) {
      toast.error(__('There is nothing to export'))
    }
  } catch (error) {
    console.error(error)
    toast.error(__('Could not export this drawing'))
  }
}

function togglePanel(name: DocumentPanel) {
  panel.value = panel.value === name ? null : name
}

function confirmRestore(version: DocumentVersion) {
  const message = [
    __(
      'The drawing goes back to this version for everyone. Its current state is kept as a version first.',
    ),
    othersPresentWarning(collaborators.value, userSession.user.value?.id ?? '', 'document'),
  ]
  dialog.confirm({
    title: __('Restore this version?'),
    message: message.filter(Boolean).join(' '),
    confirmLabel: __('Restore'),
    onConfirm: () => restore(version),
  })
}

async function restore(version: DocumentVersion) {
  isRestoring.value = true
  try {
    const bytes = await fetchVersion(props.session, version.seq)
    await finishInput()
    const restored = await drawing.restoreVersion(version.seq, bytes)
    if (!restored.isRestored) {
      toast.error(restored.message, restored.detail ? { description: restored.detail } : {})
      return
    }

    toast.success(restored.message)
    previewed.value = null
    void sidePanel.value?.reloadVersions()
  } catch (error) {
    console.error(error)
    toast.error(__('Could not restore the version'))
  } finally {
    isRestoring.value = false
  }
}

async function downloadVersion(version: DocumentVersion) {
  let bytes: Uint8Array
  try {
    bytes = await fetchVersion(props.session, version.seq)
  } catch (error) {
    console.error(error)
    toast.error(__('Could not download this version'))
    return
  }

  saveFile(
    new Blob([new Uint8Array(bytes)], { type: 'application/json' }),
    `${props.session.title.value} (${versionTitle(version)}).json`,
  )
}

let isDraftOffered = false
watch(
  editable,
  (now) => {
    if (!now || isDraftOffered) return
    isDraftOffered = true
    void offerOldDrafts({
      user: useSession().user.value?.id ?? '',
      docname: props.session.contentDocname,
      current: () => drawing.currentScene(),
      ask: askAboutDraft,
    })
  },
  { immediate: true },
)

function askAboutDraft(draft: OldDraft): Promise<DraftChoice> {
  const when = draft.savedAt ? new Date(draft.savedAt).toLocaleString() : __('an earlier visit')
  const canRestore = addsToScene(draft.scene, drawing.currentScene())
  const message = canRestore
    ? __(
        'Changes to this drawing from {0} were kept on this device but never reached the server. Restore adds them to the drawing; Download saves them as a file. Either way, they are then removed from this device.',
        [when],
      )
    : __(
        'Changes to this drawing from {0} were kept on this device but never reached the server. They only remove shapes, which Restore cannot do here; Download saves them as a file and then removes them from this device.',
        [when],
      )
  return new Promise((resolve) => {
    const restore = {
      label: __('Restore'),
      variant: 'solid' as const,
      onClick: async () => {
        await finishInput()
        await drawing.restoreShapes(draft.scene)
        toast.success(__('Unsaved changes restored. Undo removes them.'))
        resolve('restored')
      },
    }
    dialog.confirm({
      title: __('Unsaved changes found'),
      message,
      actions: [
        ...(canRestore ? [restore] : []),
        {
          label: __('Download'),
          onClick: () => {
            saveFile(draftFile(draft), `${props.session.title.value} (unsaved changes).json`)
            resolve('downloaded')
          },
        },
        { label: __('Later'), onClick: () => resolve('later') },
      ],
      onCancel: () => resolve('later'),
    })
  })
}

async function finishInput() {
  editor.value?.commitNow()
  await nextTick()
}

async function saveFirst() {
  await finishInput()
  await drawing.saveFirst()
}

function reload() {
  if (props.focused) void drawing.reopen()
  else location.reload()
}

async function retryOpening() {
  reload()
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
function leavePreviewOnEscape(event: KeyboardEvent) {
  const isOverlayOpen = document.querySelector('[role="dialog"], [role="menu"]')
  if (event.key === 'Escape' && !event.defaultPrevented && previewed.value && !isOverlayOpen) {
    previewed.value = null
  }
}

onMounted(() => {
  if (!props.focused) window.addEventListener('beforeunload', warnUnsent)
  document.addEventListener('keydown', leavePreviewOnEscape)
  void drawing.open()
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', warnUnsent)
  document.removeEventListener('keydown', leavePreviewOnEscape)
  editor.value?.commitNow()
  drawing.close()
})
</script>

<template>
  <div
    ref="surfaceRoot"
    class="flex h-full min-h-0 w-full min-w-0 flex-col bg-surface-base text-ink-gray-8"
  >
    <div v-if="!readable" class="m-auto max-w-md px-6 text-center" role="alert">
      <span class="lucide-lock-keyhole mx-auto block size-6 text-ink-gray-5" aria-hidden="true" />
      <p class="mt-2 text-p-sm text-ink-gray-6">
        {{ __('You no longer have permission to read this drawing.') }}
      </p>
    </div>
    <template v-else>
      <DriveDocumentHeader
        v-if="!focused"
        :session="session"
        title-label="Drawing title"
        :save-state="saveState"
        :view-only="!editable && mode === 'live' && !isPaused"
        :state-badge="stateBadge"
      >
        <template #actions>
          <UsersBar v-if="collaborators.length" :users="collaborators" />
        </template>
        <template #menu>
          <DriveDocumentMenu
            :session="session"
            :panels="panels"
            :panel="panel"
            :transfer="transfer"
            @toggle-panel="togglePanel"
            @open="noteMenu"
          />
        </template>
      </DriveDocumentHeader>
      <div
        v-if="asksGuestToSignIn"
        class="flex flex-wrap items-center gap-2 border-b border-outline-gray-2 px-3 py-2 text-sm"
        role="status"
        data-guest-notice
      >
        <span>{{ __("Guests can view drawings but can't edit them yet.") }}</span>
        <a
          class="rounded-4 px-2 py-1 font-medium text-ink-gray-8 hover:bg-surface-gray-2"
          :href="signInHref()"
        >
          {{ __('Sign in to edit') }}
        </a>
      </div>
      <div
        v-if="notice && !asksGuestToSignIn"
        class="flex flex-wrap items-center gap-2 border-b border-outline-gray-2 px-3 py-2 text-sm"
        role="status"
      >
        <span>{{ notice }}</span>
        <Button v-if="isPaused" :label="__('Reload')" @click="reload" />
      </div>
      <div class="relative flex min-h-0 flex-1">
        <div class="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <DrawEditor
            ref="editor"
            class="min-h-0 flex-1"
            :phone="phone"
            :inert="!!previewed || mode === 'failed' || undefined"
          />
          <div
            v-if="mode === 'failed' && !previewed"
            class="absolute inset-0 z-10 flex items-center justify-center bg-surface-base px-6"
            data-open-failed
          >
            <LoadFailed :title="__('Could not open this drawing.')" :retry="retryOpening" />
          </div>
          <div
            v-if="previewed"
            class="absolute inset-0 z-10 flex flex-col bg-surface-base"
            data-version-preview
          >
            <DriveVersionShownBar
              :version="previewed"
              :can-restore="canEditVersions"
              :is-restoring="isRestoring"
              @restore="confirmRestore"
              @back="previewed = null"
            />
            <DrawVersionPreview
              class="min-h-0 flex-1"
              :session="session"
              :seq="previewed.seq"
              :view="drawing.currentView()"
              :picture-url="drawing.pictureUrl"
            />
          </div>
        </div>
        <DriveDocumentSidePanel
          v-if="!focused"
          ref="sidePanel"
          v-model:panel="panel"
          v-model:previewed-version="previewed"
          :session="session"
          :can-comment="false"
          :can-share="session.canShare.value"
          :can-restore-version="canEditVersions"
          :can-save-version="canEditVersions"
          :is-restoring-version="isRestoring"
          :comments="comments"
          :places="null"
          :save-first="saveFirst"
          noun="document"
          @restore-version="confirmRestore"
          @download-version="downloadVersion"
          @back="previewed = null"
        />
      </div>
    </template>
  </div>
</template>
