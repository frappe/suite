<script setup lang="ts">
import { useEventListener, useIntervalFn, useMediaQuery } from '@vueuse/core'
import { Button, Spinner, TabButtons } from 'frappe-ui'
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter, type RouteLocationPathRaw } from 'vue-router'

import { api, useInfiniteQuery, useMutation, useQuery } from '@/api'
import { driveNodeRoute, useDriveDialogs } from '@/apps/drive'
import { nodeContentUrl, openAsSpreadsheet, opensAsSpreadsheet } from '@/apps/drive/client/nodes'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { isRefusal } from '@/platform/transport'

import { formatBytes } from '../../internal/format'
import { rootPath, trashLocation, useLocationTitle } from '../../internal/locations'
import { previewKind } from '../../internal/previewKind'
import { announceTrash } from '../changeToast'
import DocumentHeader from '../document/DocumentHeader.vue'
import DocumentMenu from '../document/DocumentMenu.vue'
import { starAction } from '../document/header'
import { nodeActions } from '../nodeActions'
import { readPresentationPreference, resolvePresentation } from '../presentation'
import { copyLink } from '../share/shareFormat'
import { useTrashActions } from '../trash/useTrashActions'
import { offeredTypes, typeQuery, typesFromQuery } from '../typeFilter'
import { uploadTargetOf } from '../uploads/queue'
import { keepImages, releaseImages } from './imageCache'
import { arrowsStep, escapeLeaves } from './keys'
import { rememberShown } from './lastShown'
import PdfPreview from './PdfPreview.vue'
import PreviewFailed from './PreviewFailed.vue'
import PreviewFallback from './PreviewFallback.vue'
import PreviewImage from './PreviewImage.vue'
import type { FilePreviewSession } from './session'
import { TEXT_PREVIEW_LIMIT } from './textContent'
import TextPreview from './TextPreview.vue'
import UploadNewVersion from './UploadNewVersion.vue'

const RENEW_BEFORE_EXPIRY_MS = 2 * 60_000
const RENEWAL_RETRY_MS = 30_000
const MIN_RENEWAL_MS = 60_000
const MAX_RENEWAL_MS = 10 * 60_000

const props = defineProps<{ session: FilePreviewSession }>()
const route = useRoute()
const router = useRouter()
const dialogs = useDriveDialogs()
const locationTitle = useLocationTitle()
const file = computed(() => props.session)
const mime = computed(() => file.value.mime ?? '')
const previewUrl = computed(() => file.value.preview.value?.url ?? '')
const revision = ref(0)
const viaLink = computed(() => !!props.session.access.value.via_link)
const signedView = useQuery(api.drive.nodes.contentUrl, () =>
  viaLink.value ? { node: props.session.nodeId } : false,
)
const signedDownload = useQuery(api.drive.nodes.contentUrl, () =>
  viaLink.value ? { node: props.session.nodeId, download: true } : false,
)
useIntervalFn(() => viaLink.value && void signedDownload.refetch(), 10 * 60_000)
const shownUrl = ref('')
let shownRenewsAt = 0
let renewed = false
let frameRetry = 0
let frameRenewal: ReturnType<typeof setTimeout> | undefined
let unmounted = false
function showSigned() {
  shownUrl.value = signedView.data?.url ?? ''
  const expires = signedView.data?.expires
  const left = expires ? expires * 1000 - Date.now() - RENEW_BEFORE_EXPIRY_MS : Infinity
  shownRenewsAt = Date.now() + Math.min(Math.max(left, MIN_RENEWAL_MS), MAX_RENEWAL_MS)
  frameRetry = 0
}
function scheduleFrameRenewal(delayMs: number) {
  clearTimeout(frameRenewal)
  if (unmounted || !framesSignedUrl.value) return
  frameRenewal = setTimeout(() => void renewShown(), Math.max(0, delayMs))
}
watch(
  [() => props.session.nodeId, () => signedView.data?.url],
  ([node], [previous]) => {
    if (node !== previous) {
      showSigned()
      renewed = false
    } else if (!shownUrl.value) showSigned()
  },
  { immediate: true },
)
async function renewShown() {
  clearTimeout(frameRenewal)
  const asked = props.session.nodeId
  try {
    await signedView.refetch()
  } catch (error) {
    if (unmounted || props.session.nodeId !== asked) return
    if (isRefusal(error)) shownUrl.value = ''
    else {
      frameRetry += 1
      scheduleFrameRenewal(Math.min(RENEWAL_RETRY_MS * frameRetry, MIN_RENEWAL_MS))
    }
    return
  }
  if (unmounted || props.session.nodeId !== asked) return
  showSigned()
  scheduleFrameRenewal(shownRenewsAt - Date.now())
}
const contentUrl = computed(() =>
  viaLink.value
    ? shownUrl.value
    : nodeContentUrl(props.session.nodeId, { revision: revision.value }),
)
const downloadUrl = computed(() =>
  viaLink.value
    ? (signedDownload.data?.url ?? '')
    : nodeContentUrl(props.session.nodeId, { download: true, revision: revision.value }),
)
const empty = computed(() => file.value.size.value === 0)
const account = useSession()
const signedIn = computed(() => account.status.value === 'authenticated')
const trashed = computed(() => props.session.state.value === 'Trashed')
const can = computed(() =>
  nodeActions(
    {
      name: props.session.nodeId,
      kind: 'file',
      state: props.session.state.value,
      trash_root: file.value.trashRoot.value,
      access: props.session.access.value,
    },
    signedIn.value,
  ),
)
const parent = computed(() => file.value.parent.value)
const canReplace = computed(() => !!parent.value && can.value.rename)
const isSpreadsheetFile = computed(() =>
  opensAsSpreadsheet({ kind: 'file', title: props.session.title.value }),
)
const parentFolder = useQuery(api.drive.nodes.get, () =>
  parent.value && isSpreadsheetFile.value && can.value.copy
    ? { node: parent.value, expand: 'access' }
    : false,
)
const opensAsSheet = computed(
  () => isSpreadsheetFile.value && can.value.copy && !!uploadTargetOf(parentFolder.data),
)
const sheetLoading = computed(
  () =>
    isSpreadsheetFile.value &&
    can.value.copy &&
    !!parent.value &&
    parentFolder.status === 'pending',
)
const openingAsSheet = ref(false)
async function openAsSheet() {
  if (!parent.value) return
  openingAsSheet.value = true
  const sheet = await openAsSpreadsheet({
    name: props.session.nodeId,
    title: props.session.title.value,
    parent_node: parent.value,
  }).catch(() => null)
  openingAsSheet.value = false
  if (sheet) await router.push(driveNodeRoute(sheet))
}
const inTrashedFolder = computed(
  () => trashed.value && file.value.trashRoot.value !== props.session.nodeId,
)
const trash = useTrashActions(() => (trashed.value ? file.value.root : null))
const discovered = useQuery(api.drive.roots.list, () => (signedIn.value ? {} : false))
const trashMutation = useMutation(api.drive.nodes.trash)

const header = ref<{ focusTitle(): void } | null>(null)
const upload = ref<{ pick(): void } | null>(null)

const types = computed(() => typesFromQuery(route.query.type, offeredTypes({ folders: true })))
const typeFilter = computed(() => ({ type: typeQuery(types.value) }))

const folder = computed(() => file.value.folder.value)
function openedFromFolder(folderId: string): RouteLocationPathRaw | null {
  const back = router.options.history.state.back
  if (typeof back !== 'string') return null
  const opener = router.resolve(back)
  const showsFolder =
    opener.params.node === folderId || opener.path === rootPath(folderId, discovered.data)
  return showsFolder && !opener.query.q ? { path: opener.path, query: opener.query } : null
}
const location = computed(() => {
  const crumb = folder.value
  if (!crumb) return null
  const label = locationTitle(crumb)
  const to = openedFromFolder(crumb.name) ?? {
    ...driveNodeRoute(crumb.name, label, 'folder'),
    query: typeFilter.value,
  }
  return { label, to }
})

const order = resolvePresentation({}, readPresentationPreference())
const siblings = useInfiniteQuery(api.drive.nodes.children, () =>
  folder.value
    ? {
        node: folder.value.name,
        order_by: order.sort,
        ascending: order.dir === 'asc',
        type: types.value.length ? types.value.map((option) => option.value).join(',') : undefined,
        limit: 200,
      }
    : false,
)
const files = computed(() =>
  siblings.rows.filter(
    (row) => row.kind === 'file' && row.state === (inTrashedFolder.value ? 'Trashed' : 'Active'),
  ),
)
const current = computed(() => String(route.params.node ?? props.session.nodeId))
const position = computed(() => files.value.findIndex((row) => row.name === current.value))
const previous = computed(() => (position.value > 0 ? files.value[position.value - 1] : null))
const next = computed(() =>
  position.value !== -1 && position.value < files.value.length - 1
    ? files.value[position.value + 1]
    : null,
)

function show(row: { name: string; title: string; kind: string } | null) {
  if (row) void router.replace({ ...driveNodeRoute(row), query: typeFilter.value })
}

watch(
  current,
  (node) => {
    const { back } = router.options.history.state
    const isFile = node === props.session.nodeId || files.value.some((row) => row.name === node)
    if (typeof back === 'string' && isFile) rememberShown(back, node)
  },
  { immediate: true },
)
function leave() {
  if (location.value)
    return void router.push({ ...location.value.to, state: { reveal: current.value } })
  if (typeof router.options.history.state.back === 'string') return router.back()
  if (signedIn.value) void router.push('/drive')
}

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)
    return
  if (event.key === 'Escape') {
    if (escapeLeaves(event.target instanceof Element ? event.target : null)) leave()
    return
  }
  if (!arrowsStep(document.activeElement)) return
  if (event.key === 'ArrowLeft') show(previous.value)
  else if (event.key === 'ArrowRight') show(next.value)
})

const narrow = useMediaQuery('(max-width: 767px)')
const downloadInMenu = computed(() => narrow.value && !empty.value && !!downloadUrl.value)
const fullscreenInMenu = computed(() => narrow.value && canFullscreen.value)

const menu = computed(() => ({
  link: [
    ...(fullscreenInMenu.value
      ? [{ label: __('Fullscreen'), icon: 'lucide-maximize', onClick: enterFullscreen }]
      : []),
    ...(opensAsSheet.value
      ? [{ label: __('Open as spreadsheet'), icon: 'lucide-sheet', onClick: openAsSheet }]
      : []),
    ...(can.value.copyLink
      ? [{ label: 'Copy link', icon: 'lucide-link', onClick: copyFileLink }]
      : []),
    {
      label: 'Details',
      icon: 'lucide-info',
      onClick: () => void dialogs.showDetails(props.session.nodeId),
    },
  ],
  transfer: [
    ...(downloadInMenu.value
      ? [
          {
            label: __('Download'),
            icon: 'lucide-download',
            onClick: () => window.location.assign(downloadUrl.value),
          },
        ]
      : []),
    ...(canReplace.value
      ? [
          {
            label: 'Upload new version',
            icon: 'lucide-upload',
            onClick: () => upload.value?.pick(),
          },
        ]
      : []),
  ],
  file: [
    ...(can.value.rename
      ? [{ label: 'Rename', icon: 'lucide-pencil', onClick: () => header.value?.focusTitle() }]
      : []),
    ...(can.value.move ? [{ label: 'Move', icon: 'lucide-folder-input', onClick: move }] : []),
    ...(can.value.copy
      ? [
          {
            label: 'Make a copy',
            icon: 'lucide-copy',
            onClick: () => dialogs.copy(props.session.nodeId),
          },
        ]
      : []),
    ...starAction(props.session),
  ],
  remove: [
    ...(can.value.trash
      ? [
          {
            label: 'Move to trash',
            icon: 'lucide-trash-2',
            theme: 'red' as const,
            onClick: moveToTrash,
          },
        ]
      : []),
    ...(can.value.restore ? [{ label: 'Restore', icon: 'lucide-undo-2', onClick: restore }] : []),
    ...(can.value.deleteForever
      ? [
          {
            label: 'Delete forever',
            icon: 'lucide-trash-2',
            theme: 'red' as const,
            onClick: deleteForever,
          },
        ]
      : []),
  ],
}))

const item = computed(() => ({ node: props.session.nodeId, title: props.session.title.value }))

function copyFileLink() {
  const page = driveNodeRoute(props.session.nodeId, props.session.title.value, 'file')
  return copyLink(router.resolve(page).href)
}

async function moveToTrash() {
  const trashed = item.value
  await trashMutation.run({ node: trashed.node, state: 'Trashed' })
  announceTrash([trashed])
  await router.push(location.value?.to ?? '/drive')
}

async function restore() {
  await trash.restore([item.value])
}

async function deleteForever() {
  const result = await trash.purge([item.value])
  if (!result?.ok.length) return
  await router.replace(trashLocation(file.value, discovered.data))
}

async function move() {
  if (await dialogs.move(props.session.nodeId)) await file.value.refreshPreview()
}

async function replaced() {
  await file.value.refreshPreview()
  revision.value += 1
  if (viaLink.value) await Promise.all([renewShown(), signedDownload.refetch()])
}
const preview = computed(() =>
  previewKind({
    title: props.session.title.value,
    mime: file.value.mime,
    hasPreview: !!previewUrl.value,
  }),
)
const markdown = computed(
  () =>
    preview.value.kind === 'text' &&
    preview.value.language === 'markdown' &&
    file.value.size.value <= TEXT_PREVIEW_LIMIT,
)
const markdownViews = computed(() => [
  { label: 'Preview', value: 'preview', icon: narrow.value ? 'lucide-eye' : undefined },
  { label: 'Source', value: 'source', icon: narrow.value ? 'lucide-code' : undefined },
])
const markdownView = ref<'preview' | 'source'>('preview')
watch(
  () => props.session.nodeId,
  () => (markdownView.value = 'preview'),
)
function chooseMarkdownView(value: string | number) {
  markdownView.value = value === 'preview' ? 'preview' : 'source'
}
const stage = useTemplateRef<HTMLElement>('stage')
const canFullscreen = computed(
  () =>
    !!document.fullscreenEnabled && !empty.value && !['none', 'audio'].includes(preview.value.kind),
)
function enterFullscreen() {
  void stage.value?.requestFullscreen().catch(() => {})
}
const WEB_IMAGES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/svg+xml',
  'image/bmp',
])
const source = computed(() =>
  WEB_IMAGES.has(mime.value) || !previewUrl.value ? contentUrl.value : previewUrl.value,
)

const PRELOAD_LIMIT = 20 * 1024 * 1024
watch(
  [files, source, preview],
  () => {
    const own = files.value.findIndex((row) => row.name === props.session.nodeId)
    const neighbours = (own === -1 || viaLink.value ? [] : files.value)
      .filter(
        (row, index) =>
          Math.abs(index - own) === 1 &&
          WEB_IMAGES.has(row.mime ?? '') &&
          row.size <= PRELOAD_LIMIT,
      )
      .map((row) => nodeContentUrl(row.name))
    keepImages(preview.value.kind === 'image' ? source.value : null, neighbours)
  },
  { immediate: true },
)
onBeforeUnmount(releaseImages)
const mediaFailed = ref(false)
watch(contentUrl, () => (mediaFailed.value = false))
let resumeAt: number | null = null

async function loadFailed(event?: Event) {
  if (!viaLink.value || renewed) {
    mediaFailed.value = true
    return
  }
  renewed = true
  const player = event?.currentTarget
  resumeAt = player instanceof HTMLMediaElement ? player.currentTime : null
  await renewShown()
}

function mediaLoaded(event: Event) {
  renewed = false
  const player = event.currentTarget
  if (resumeAt !== null && player instanceof HTMLMediaElement) player.currentTime = resumeAt
  resumeAt = null
}
const framesSignedUrl = computed(
  () => viaLink.value && preview.value.kind === 'pdf' && !narrow.value && !!shownUrl.value,
)
watch(
  [framesSignedUrl, shownUrl],
  ([frames]) => {
    if (frames) scheduleFrameRenewal(shownRenewsAt - Date.now())
    else clearTimeout(frameRenewal)
  },
  { immediate: true },
)
useEventListener(document, 'visibilitychange', () => {
  if (
    document.visibilityState === 'visible' &&
    framesSignedUrl.value &&
    Date.now() >= shownRenewsAt
  )
    void renewShown()
})
onBeforeUnmount(() => {
  unmounted = true
  clearTimeout(frameRenewal)
})
const pagerLoading = computed(() => !!folder.value && siblings.status === 'pending')
</script>

<template>
  <div class="flex h-full min-h-0 w-full min-w-0 flex-col bg-surface-base">
    <DocumentHeader
      ref="header"
      :session="session"
      title-label="File name"
      :mime="file.mime"
      :location="location"
    >
      <template #status>
        <span
          class="relative top-[0.5px] shrink-0 whitespace-nowrap ps-0.5 text-sm text-ink-gray-5"
          data-testid="file-size"
          >{{ formatBytes(file.size.value) }}</span
        >
        <UploadNewVersion
          v-if="canReplace && parent"
          ref="upload"
          :node="session.nodeId"
          :parent="parent"
          :title="session.title.value"
          @replaced="replaced"
        />
      </template>
      <template #actions>
        <TabButtons
          v-if="markdown"
          :model-value="markdownView"
          :options="markdownViews"
          :aria-label="__('Markdown view')"
          class="mr-1"
          @mousedown.prevent
          @update:model-value="chooseMarkdownView"
        />
        <div
          v-if="pagerLoading || (files.length > 1 && position !== -1)"
          class="flex items-center gap-1"
          :class="pagerLoading && 'invisible'"
          :aria-hidden="pagerLoading || undefined"
        >
          <Button
            variant="ghost"
            icon="lucide-chevron-left"
            :tooltip="__('Previous file')"
            :aria-label="__('Previous file')"
            :disabled="!previous"
            @click="show(previous)"
          />
          <span class="min-w-14 text-center text-sm tabular-nums text-ink-gray-5 max-md:hidden">{{
            __('{0} of {1}', [position + 1, files.length])
          }}</span>
          <Button
            variant="ghost"
            icon="lucide-chevron-right"
            :tooltip="__('Next file')"
            :aria-label="__('Next file')"
            :disabled="!next"
            @click="show(next)"
          />
        </div>
        <Button
          v-if="(opensAsSheet || sheetLoading) && preview.kind === 'text' && !empty && !narrow"
          :class="sheetLoading && 'invisible'"
          :label="__('Open as spreadsheet')"
          icon-left="lucide-sheet"
          :loading="openingAsSheet"
          @click="openAsSheet"
        />
        <Button
          v-if="!empty && downloadUrl && !downloadInMenu"
          variant="ghost"
          icon="lucide-download"
          :tooltip="__('Download')"
          :aria-label="__('Download')"
          :href="downloadUrl"
        />
        <Button
          v-if="canFullscreen && !fullscreenInMenu"
          variant="ghost"
          icon="lucide-maximize"
          :tooltip="__('Fullscreen')"
          :aria-label="__('Fullscreen')"
          @click="enterFullscreen"
        />
      </template>
      <template #menu>
        <DocumentMenu
          :session="session"
          :link="menu.link"
          :transfer="menu.transfer"
          :file="menu.file"
          :remove="menu.remove"
        />
      </template>
    </DocumentHeader>
    <div ref="stage" class="flex min-h-0 flex-1 flex-col bg-surface-base">
      <PreviewFailed
        v-if="!empty && viaLink && !contentUrl && signedView.status === 'error'"
        :download="downloadUrl"
      />
      <div v-else-if="!empty && !contentUrl" class="flex min-h-0 flex-1">
        <Spinner size="lg" theme="gray" class="m-auto" />
      </div>
      <TextPreview
        v-else-if="preview.kind === 'text'"
        :src="contentUrl"
        :download="downloadUrl"
        :size="file.size.value"
        :language="preview.language"
        :title="session.title.value"
        :rendered="markdown && markdownView === 'preview'"
      />
      <PreviewFallback
        v-else-if="empty"
        :title="__('Empty file')"
        :message="__('This file has no content.')"
      />
      <PreviewImage
        v-else-if="preview.kind === 'image'"
        :key="session.nodeId"
        :src="source"
        :alt="session.title.value"
        :download="downloadUrl"
      />
      <PreviewFailed
        v-else-if="(preview.kind === 'video' || preview.kind === 'audio') && mediaFailed"
        :download="downloadUrl"
      />
      <audio
        v-else-if="preview.kind === 'audio'"
        :src="contentUrl"
        controls
        class="m-auto w-full max-w-xl"
        @error="loadFailed"
        @loadeddata="mediaLoaded"
      />
      <video
        v-else-if="preview.kind === 'video'"
        :src="contentUrl"
        controls
        class="m-auto max-h-full min-h-0 max-w-full"
        @error="loadFailed"
        @loadeddata="mediaLoaded"
      />
      <PdfPreview
        v-else-if="preview.kind === 'pdf'"
        :src="contentUrl"
        :download="downloadUrl"
        :title="session.title.value"
        @failed="loadFailed()"
      />
      <PreviewFallback
        v-else-if="opensAsSheet"
        :title="__('No preview')"
        :message="
          __('Open this file as a spreadsheet to view and edit it. The file stays as it is.')
        "
        :download="downloadUrl"
      >
        <Button
          :label="__('Open as spreadsheet')"
          icon-left="lucide-sheet"
          :loading="openingAsSheet"
          @click="openAsSheet"
        />
      </PreviewFallback>
      <PreviewFallback
        v-else
        :title="__('No preview')"
        :message="__('Download this file to open it.')"
        :download="downloadUrl"
      />
    </div>
  </div>
</template>
