<script setup lang="ts">
import { dialog, toast } from 'frappe-ui'
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'

import {
  DriveDocumentHeader,
  DriveDocumentMenu,
  driveNodeRoute,
  starAction,
  useDocumentComments,
  useDriveDocumentActions,
  type DocumentPanel,
  type DocumentSession,
  type DocumentVersion,
} from '@/apps/drive'
import type { ChangedCell } from '@/apps/sheets/collab/changes'
import SheetEditor from '@/apps/sheets/components/SheetEditor/index.vue'
import SheetNotice from '@/apps/sheets/components/SheetEditor/SheetNotice.vue'
import { usePhone } from '@/apps/sheets/components/SheetEditor/usePhone'
import { useHideShellPhoneNav } from '@/platform/phone-chrome'
import { useHideRail } from '@/platform/rail'
import { useSession } from '@/platform/session'
import { openAreaShortcuts } from '@/platform/shortcuts'
import { translate as __ } from '@/platform/translation'

import { createSheetAccess } from './access'
import { cellCommentAnchors } from './commentPlaces'
import { useDocumentLeaveGuard, type DocumentSaveState } from './navigation'
import { cellAnchor, type CellAnchor } from './records'
import { clearRecovery, downloadRecovery, keepRecovery, readRecovery } from './recovery'
import SheetSidePanel from './SheetSidePanel.vue'
import SheetVersionBar from './SheetVersionBar.vue'
import {
  copyFromVersion,
  errorText,
  fetchVersion,
  nextStep,
  readPreview,
  versionTitle,
  type VersionPreview,
} from './versions'

interface SheetEditorHandle {
  readonly activeCell: string
  readonly currentSheet: string
  readonly sheetNames: readonly string[]
  readonly saveState: DocumentSaveState
  flushSave(): Promise<void>
  workbookJson(): Promise<string>
  hasDraft(): boolean
  hasUnsentWork(): boolean
  goToCell(sheet: string, cell: string): boolean
  closeNotes(): void
  readonly hasLoadError: boolean
  readonly isCollab: boolean
  restoreVersion(seq: string, bytes: () => Promise<Uint8Array>): Promise<string>
  loseAccess(lost: 'lost_edit' | 'lost_read'): Promise<void>
  regainAccess(mayEdit: () => boolean): Promise<void>
  whenLoaded(): Promise<void>
  docState(): Promise<Uint8Array | null>
  showChanges(cells: readonly ChangedCell[] | null): void
  exportXLSX(): Promise<void>
}
const props = defineProps<{
  session: DocumentSession
  focused?: boolean
  follow?: string | null
}>()
const emit = defineEmits<{ 'update:follow': [user: string | null] }>()
const router = useRouter()

function goHome() {
  void router.push({ name: 'home' })
}
const editor = ref<SheetEditorHandle | null>(null)
const panel = ref<DocumentPanel | null>(null)
const bodyRevision = ref(0)
const restoring = ref(false)
const hasRecovery = ref(readRecovery(props.session.nodeId) !== null)
const copying = ref(false)
let offer: ReturnType<typeof toast.warning> | null = null
const access = createSheetAccess(props.session, {
  narrowed() {
    const current = editor.value
    if (current?.isCollab) {
      if (current.hasUnsentWork() || current.hasDraft()) void keepForDownload()
      void current.loseAccess(access.readable.value ? 'lost_edit' : 'lost_read')
      return
    }
    const unsaved = current !== null && (current.saveState !== 'clean' || current.hasDraft())
    if (!unsaved) {
      toast.warning(__('This spreadsheet is now view only'))
      return
    }
    void keepForDownload()
  },
  widened() {
    if (editor.value?.isCollab) {
      void editor.value.regainAccess(() => access.writable.value)
      toast.info(__('You can edit this spreadsheet again'))
      return
    }
    bodyRevision.value += 1
    toast.info(__('You can edit this spreadsheet again'))
  },
})
const preview = shallowRef<VersionPreview | null>(null)
const previewStep = ref<number | null>(null)
const picked = shallowRef<DocumentVersion | null>(null)
let liveState: Uint8Array | null = null
let liveIsCollab = false
let previewPick = 0
let pickLoad: Promise<void> = Promise.resolve()
const sidePanel = useTemplateRef('sidePanel')
const panelDock = shallowRef<HTMLElement>()
let scrolled: { list: Element; top: number } | null = null
const account = useSession()
const canCopy = computed(
  () => props.session.folder.value !== null && account.status.value === 'authenticated',
)
const editorKey = computed(() =>
  preview.value ? `version-${preview.value.version.seq}` : `sheet-${bodyRevision.value}`,
)
const phone = usePhone()
const mayEditHere = computed(() => access.writable.value && !phone.value)
const editorWritable = computed(
  () => mayEditHere.value && !restoring.value && preview.value === null,
)
useHideRail(() => !props.focused && access.readable.value && !editor.value?.hasLoadError)
useHideShellPhoneNav(
  () => !props.focused && access.readable.value && !editor.value?.hasLoadError && !phone.value,
)
const cursor = computed<CellAnchor | null>(() =>
  editor.value
    ? {
        sheet: editor.value.currentSheet,
        cell: editor.value.activeCell,
      }
    : null,
)

watch(
  () => editor.value?.saveState,
  (now, before) => {
    if (before !== 'saving' || now !== 'clean' || !access.writable.value || !hasRecovery.value)
      return
    clearRecovery(props.session.nodeId)
    hasRecovery.value = false
    if (offer !== null) toast.dismiss(offer)
    offer = null
  },
)

const comments = useDocumentComments(props.session, {
  isShown: () => props.session.panels.value.includes('comments'),
  isOpen: () => panel.value === 'comments',
  anchors: cellCommentAnchors,
})

function showPanel(next: DocumentPanel | null) {
  panel.value = next
  if (next) editor.value?.closeNotes()
}

function commentOnCell() {
  if (access.canComment.value && cursor.value) {
    comments.drafts.start(cellAnchor(cursor.value))
  }

  showPanel('comments')
}

const header = useTemplateRef<{ focusTitle(): void }>('header')
const documentActions = useDriveDocumentActions(props.session)
const versionHistory = computed(() =>
  props.session.panels.value.includes('versions')
    ? [
        {
          label: __('Version history'),
          icon: 'lucide-history',
          onClick: () => showPanel('versions'),
        },
      ]
    : [],
)
function openVersions() {
  if (props.session.panels.value.includes('versions')) showPanel('versions')
}
const fileActions = computed(() => ({
  copy: documentActions.value.file,
  document: [
    ...(access.writable.value
      ? [{ label: __('Rename'), icon: 'lucide-pencil', onClick: () => header.value?.focusTitle() }]
      : []),
    ...starAction(props.session),
    ...versionHistory.value,
  ],
  remove: documentActions.value.remove,
}))
const menuSettings = [
  { label: __('Keyboard shortcuts'), icon: 'lucide-keyboard', onClick: () => openAreaShortcuts() },
]
const menuPanels = computed(() => props.session.panels.value.filter((name) => name === 'comments'))

const openComments = computed(() =>
  props.session.panels.value.includes('comments') ? commentOnCell : undefined,
)
const sheetNames = computed(() => editor.value?.sheetNames ?? [])
function goToCell(sheet: string, cell: string) {
  return editor.value?.goToCell(sheet, cell) ?? false
}
function togglePanel(name: DocumentPanel) {
  showPanel(panel.value === name ? null : name)
}
watch(panel, (now) => {
  if (now === 'comments') void leavePreview()
})
function keepPanelDock(aside: unknown) {
  if (aside instanceof HTMLElement) panelDock.value = aside
}
function rememberScroll(event: Event) {
  if (event.target instanceof Element)
    scrolled = { list: event.target, top: event.target.scrollTop }
}
watch(
  panelDock,
  () => {
    if (scrolled) scrolled.list.scrollTop = scrolled.top
  },
  { flush: 'post' },
)
watch(editor, async (current) => {
  const shown = preview.value
  if (!current || !shown) return
  await current.whenLoaded()
  if (editor.value === current) current.showChanges(shown.changes)
})

function previewVersion(version: DocumentVersion | null) {
  if (!version) return leavePreview()
  const isPicked = picked.value?.seq === version.seq
  picked.value = version
  if (preview.value?.version.seq === version.seq) preview.value = { ...preview.value, version }
  if (!isPicked) pickLoad = loadPick(version, ++previewPick)
  return pickLoad
}
async function loadPick(version: DocumentVersion, pick: number) {
  if (preview.value?.version.seq === version.seq) return
  try {
    if (!preview.value) {
      await flushEdits()
      liveIsCollab = editor.value?.isCollab === true
      liveState = (await editor.value?.docState()) ?? null
    }
    const bytes = await fetchVersion(props.session, version.seq)
    const read = await readPreview(version, bytes, liveState)
    if (pick !== previewPick) return
    preview.value = { ...read, version: picked.value ?? version }
    previewStep.value = null
  } catch (error) {
    if (pick !== previewPick) return
    picked.value = preview.value?.version ?? null
    toast.error(errorText(error, __('This version could not be shown')))
  }
}
async function leavePreview() {
  previewPick += 1
  picked.value = null
  if (!preview.value) return
  preview.value = null
  liveState = null
  await nextTick()
  await editor.value?.whenLoaded()
}
function stepThroughChanges(delta: 1 | -1) {
  const changes = preview.value?.changes ?? []
  previewStep.value = nextStep(previewStep.value, delta, changes.length)
  const target = previewStep.value === null ? undefined : changes[previewStep.value]
  if (target) editor.value?.goToCell(target.sheet, target.cell)
}
function confirmRestore(version: DocumentVersion) {
  dialog.confirm({
    title: __('Restore this version?'),
    message: __(
      'The spreadsheet goes back to this version. Its current state is kept as a new version first.',
    ),
    confirmLabel: __('Restore'),
    onConfirm: async () => {
      await restoreVersion(String(version.seq))
      toast.success(__('Version restored'))
      await sidePanel.value?.reloadVersions()
    },
  })
}
async function downloadVersion(version: DocumentVersion) {
  await previewVersion(version)
  await nextTick()
  const shown = editor.value
  const isStillShown = () => editor.value === shown && preview.value?.version.seq === version.seq
  if (!shown || !isStillShown()) return
  try {
    await shown.whenLoaded()
    if (!isStillShown()) return
    await shown.exportXLSX()
  } catch {
    toast.error(__('Could not download this version'))
  }
}
function makeCopy(version: DocumentVersion) {
  const folder = props.session.folder.value
  if (!folder) return
  dialog.prompt({
    title: __('Make a copy'),
    fields: [
      {
        name: 'title',
        label: __('Name'),
        required: true,
        defaultValue: `${props.session.title.value} (${versionTitle(version)})`,
      },
    ],
    confirmLabel: __('Make a copy'),
    onConfirm: async ({ values }) => {
      const shown = preview.value?.version.seq === version.seq ? preview.value.bytes : null
      const bytes = shown ?? (await fetchVersion(props.session, version.seq))
      const title = String(values.title ?? '').trim()
      const copy = await copyFromVersion(props.session, folder.name, bytes, title, version.seq)
      toast.success(__('Copy made'), {
        action: {
          label: __('Open'),
          onClick: () => openInNewTab(copy),
        },
      })
    },
  })
}
function openInNewTab(node: { name: string; title: string }) {
  window.open(driveNodeRoute(node.name, node.title).path, '_blank', 'noopener')
}

async function flushEdits() {
  await editor.value?.flushSave()
  if (editor.value && editor.value.saveState !== 'clean') {
    throw new Error(
      'Your latest changes are not saved yet. Try again when the spreadsheet is saved.',
    )
  }
}
async function restoreVersion(seq: string) {
  const isLive = preview.value ? liveIsCollab : editor.value?.isCollab === true
  if (isLive && globalThis.navigator?.onLine === false)
    throw new Error(
      __("You're offline, so the version was not restored. Try again when you're back online."),
    )
  await leavePreview()
  await flushEdits()
  if (isLive && !editor.value?.isCollab)
    throw new Error(
      __(
        'The spreadsheet is not connected yet, so the version was not restored. Try again in a moment.',
      ),
    )
  restoring.value = true
  try {
    if (editor.value?.isCollab) {
      await editor.value.restoreVersion(seq, async () => {
        const url = props.session.versions.contentUrl(seq)
        const response = await props.session.credentials.fetch(url)
        if (!response.ok) throw new Error(__('The version could not be read.'))
        return new Uint8Array(await response.arrayBuffer())
      })
      return
    }
    await props.session.versions.restore(seq)
    bodyRevision.value += 1
  } finally {
    restoring.value = false
  }
}
async function keepForDownload() {
  if (!(await retainRecovery())) return
  if (offer !== null) toast.dismiss(offer)
  offer = toast.warning(__("Can't edit now. Unsaved changes are kept on this device."), {
    duration: Number.POSITIVE_INFINITY,
    action: {
      label: __('Download'),
      onClick: downloadChanges,
    },
  })
}
async function retainRecovery(): Promise<boolean> {
  const reading = editor.value?.workbookJson()
  if (!reading) return false
  copying.value = true
  try {
    keepRecovery(props.session.nodeId, await reading)
    hasRecovery.value = true
    return true
  } catch {
    toast.error(__('Could not keep your changes'))
    return false
  } finally {
    copying.value = false
  }
}
async function downloadChanges() {
  try {
    const downloaded = await downloadRecovery(props.session.nodeId, props.session.title.value)
    hasRecovery.value = false
    if (!downloaded) toast.error(__('No recovery copy is kept for this spreadsheet'))
  } catch {
    toast.error(__('Could not download your changes'))
  }
}
useDocumentLeaveGuard(
  {
    state: () => editor.value?.saveState ?? 'clean',
    flush: async () => {
      await editor.value?.flushSave()
    },
    retainRecovery: async () => {
      await retainRecovery()
    },
  },
  props.focused,
)
</script>

<template>
  <div class="relative h-full min-h-0 w-full min-w-0 overflow-hidden bg-surface-base">
    <div
      v-if="!access.readable.value && !copying"
      class="flex h-full flex-col items-center justify-center px-6 text-center"
    >
      <span class="lucide-lock-keyhole size-6 text-ink-gray-5" aria-hidden="true" />
      <p class="mt-2 text-p-sm text-ink-gray-6">
        {{ __('You no longer have permission to read this spreadsheet.') }}
      </p>
    </div>
    <template v-else>
      <SheetEditor
        :id="session.contentDocname"
        :key="editorKey"
        ref="editor"
        :writable="editorWritable"
        :title="session.title.value"
        :request-context="session.credentials.context"
        :collab-session="preview ? undefined : session"
        :version="preview?.bytes"
        :open-comments="openComments"
        :file-actions="focused ? undefined : fileActions"
        :follow-user="follow ?? undefined"
        :focused="focused"
        @unfollow="emit('update:follow', null)"
        @close="goHome"
        @reopen="bodyRevision += 1"
        @notes-opened="panel = null"
        @open-versions="openVersions"
      >
        <template #header="{ viewOnly, phoneMenu, status: EditorStatus, actions: EditorActions }">
          <div v-if="focused" class="hidden">
            <component :is="EditorActions" />
          </div>
          <DriveDocumentHeader
            v-else
            ref="header"
            class="sheets-header"
            :session="session"
            title-label="Spreadsheet title"
            :save-state="editor?.saveState ?? null"
            :view-only="viewOnly"
            :recoverable="hasRecovery"
            @download-changes="downloadChanges"
          >
            <template #status>
              <component :is="EditorStatus" />
            </template>
            <template #actions>
              <component :is="EditorActions" />
            </template>
            <template #menu>
              <DriveDocumentMenu
                :session="session"
                :panels="menuPanels"
                :panel="panel"
                :settings="menuSettings"
                :file="[]"
                :discard="phone ? [...phoneMenu, ...versionHistory] : versionHistory"
                :remove="[]"
                @toggle-panel="togglePanel"
              />
            </template>
          </DriveDocumentHeader>
        </template>

        <template v-if="preview" #banner>
          <SheetVersionBar
            :preview="preview"
            :step="previewStep"
            :writable="mayEditHere"
            :can-copy="canCopy"
            :restoring="restoring"
            @exit="leavePreview"
            @step="stepThroughChanges"
            @copy="makeCopy(preview.version)"
            @restore="confirmRestore(preview.version)"
          />
        </template>
        <template v-else-if="phone && access.writable.value" #banner>
          <SheetNotice icon="lucide-monitor" data-phone-notice>
            {{ __('Editing is available on desktop') }}
          </SheetNotice>
        </template>

        <template #aside>
          <div :ref="keepPanelDock" class="contents" />
        </template>
      </SheetEditor>
      <Teleport v-if="panelDock" :to="panelDock">
        <SheetSidePanel
          ref="sidePanel"
          v-model:panel="panel"
          :session="session"
          :comments="comments"
          :sheets="sheetNames"
          :can-comment="access.canComment.value"
          :can-edit-document="mayEditHere"
          :go-to-cell="goToCell"
          :previewed-version="picked"
          :is-restoring-version="restoring"
          :save-first="flushEdits"
          @update:previewed-version="previewVersion"
          @restore-version="confirmRestore"
          @download-version="downloadVersion"
          @back="leavePreview"
          @scroll.capture.passive="rememberScroll"
        />
      </Teleport>
    </template>
  </div>
</template>

<style src="../layers.css"></style>

<style scoped>
:deep(.sn-root) {
  height: 100%;
  min-height: 0;
}

.sheets-header {
  container: sn-topbar / inline-size;
  justify-content: space-between;
  background: var(--sn-bar-bg);
  position: relative;
  z-index: var(--sn-z-topbar);
}
.sheets-header :deep(button:not(:disabled, .bg-surface-gray-10):hover) {
  background: var(--sn-bar-hover);
}
.sheets-header :deep(button[data-state='open']),
.sheets-header :deep(button[data-panel][aria-pressed='true']) {
  background: var(--sn-bar-on);
}
.sheets-header :deep(button[data-panel][aria-pressed='true']) {
  box-shadow: inset 0 0 0 1px var(--sn-bar-on-edge);
}
.sheets-header :deep(.text-ink-gray-5) {
  color: var(--sn-bar-muted);
}
</style>
