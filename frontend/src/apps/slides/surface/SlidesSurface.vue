<script setup lang="ts">
import type { Editor } from '@tiptap/core'
import { useMediaQuery } from '@vueuse/core'
import { Button, dialog, Skeleton, toast } from 'frappe-ui'
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api, client } from '@/api'
import {
  DriveDocumentSidePanel as DocumentSidePanel,
  DriveDocumentHeader,
  DriveDocumentMenu,
  fetchVersion,
  imagesNotice,
  missingImages,
  restoreImages,
  useDocumentComments,
  DriveVersionShownBar as VersionShownBar,
  waitForFocusBack,
  type DocumentPanel,
  type DocumentSession,
  type DocumentVersion,
  type MissingImage,
} from '@/apps/drive'
import '@/apps/slides/styles/fonts.css'
import '@/apps/slides/styles/scrollbars.css'
import LayoutDialog from '@/apps/slides/components/LayoutDialog.vue'
import NavigationPanel from '@/apps/slides/components/NavigationPanel.vue'
import OfflineCopyButton from '@/apps/slides/components/OfflineCopyButton.vue'
import PresentButton from '@/apps/slides/components/PresentButton.vue'
import PropertiesPanel from '@/apps/slides/components/PropertiesPanel.vue'
import SlideContainer from '@/apps/slides/components/SlideContainer.vue'
import ThemeDialog from '@/apps/slides/components/ThemeDialog.vue'
import Toolbar from '@/apps/slides/components/Toolbar.vue'
import { useCommandHistory } from '@/apps/slides/composables/useCommandHistory'
import { useNavigationPanel } from '@/apps/slides/composables/useNavigationPanel'
import { useShortcuts } from '@/apps/slides/composables/useShortcuts'
import { activeEditor } from '@/apps/slides/composables/useTextEditor'
import { useOldDraft } from '@/apps/slides/recovery/useOldDraft'
import { setDocumentMedia } from '@/apps/slides/stores/documentMedia'
import { focusElementId, resetFocus } from '@/apps/slides/stores/element'
import {
  actionOrder as historyMetaActionOrder,
  actions as historyMetaActions,
  setCommandHistory,
} from '@/apps/slides/stores/historyMeta'
import { flushLive } from '@/apps/slides/stores/liveDeck'
import {
  offlineCopyStatus,
  pruneOfflineCopy,
  refreshOfflineStatus,
  removeRowedOfflineCopy,
  warmOfflineCopyAssets,
} from '@/apps/slides/stores/offlineCopy'
import {
  contextFor,
  initPresentationDoc,
  inReadonlyMode,
  loadTemplates,
  presentationDoc,
  presentationId,
  presentationTheme,
  resetEditorState,
  rowSlides,
  setDocumentContext,
  slidesLength,
  templateList,
  viewOnly,
} from '@/apps/slides/stores/presentation'
import {
  changeEditorSlide,
  currentSlide,
  focusedSlide,
  handleInsertSlide,
  setSlideIndex,
  slideIndex,
  slides,
} from '@/apps/slides/stores/slide'
import { inSlideShowMode, startSlideShow } from '@/apps/slides/stores/slideshow'
import {
  drawTemplateLayouts,
  firstLayout,
  setTemplateReader,
} from '@/apps/slides/stores/templateLayouts'
import { cancelVisit, rememberVisit } from '@/apps/slides/stores/visitedCopies'
import { stopVisitedMedia, storeVisitedMedia } from '@/apps/slides/stores/visitedMedia'
import type { SlideData } from '@/apps/slides/types'
import { drawnFontsLoaded, warmBundledFonts } from '@/apps/slides/utils/bundledFonts'
import { isMediaOwner } from '@/apps/slides/utils/mediaUploads'
import { collectMediaSources } from '@/apps/slides/utils/pinTargets'
import { postToServiceWorker, registerSlidesWorker } from '@/apps/slides/utils/serviceWorker'
import { readSavedDocument, watchConversion } from '@/platform/collab'
import { othersPresentWarning, type RestoreNotice } from '@/platform/collab/restoreNotices'
import UsersBar from '@/platform/collab/UsersBar.vue'
import { useHideRail } from '@/platform/rail'
import { getCookieSessionUser, useSession } from '@/platform/session'
import { useInteractionWithin } from '@/platform/shortcuts'
import { translate as __ } from '@/platform/translation'
import { translate } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import { createSlidesAccess } from './access'
import {
  CompositeGroupLoader,
  indexOfPlace,
  mergeCompositeSlides,
  placeAt,
  type CompositeItem,
  type MergedCompositeSlide,
} from './compositeGroups'
import { withSavedSlides } from './compositeSaved'
import { conversionNotice, type ConversionStatus } from './conversionNotice'
import { createDeckMedia } from './deckMedia'
import ExportView from './ExportView.vue'
import { resolveDocumentUnload, useDocumentLeaveGuard, type DocumentSaveState } from './navigation'
import { useNewPresentationTheme } from './newPresentation'
import PreviewCapture from './PreviewCapture.vue'
import { fileTitle, saveThroughBrowser } from './recovery'
import SlidesVersionPreview from './SlidesVersionPreview.vue'
import SurfaceNotice from './SurfaceNotice.vue'
import { useConvertedRoom } from './useConvertedRoom'
import { useUnsavedRecovery } from './useUnsavedRecovery'
import { convertedVersion, readVersionBody, versionImages } from './versions'
import { versionSlides } from './versionSlides'

const CONVERSION_POLL_MS = 15_000

const Slideshow = defineAsyncComponent(() => import('@/apps/slides/pages/Slideshow.vue'))

const props = defineProps<{
  session: DocumentSession
  focused?: boolean
  follow?: string | null
}>()
const emit = defineEmits<{ 'update:follow': [user: string | null] }>()
const loading = ref(true)
const loaded = ref(false)
const loadError = ref('')
const route = useRoute()
const router = useRouter()
const userSession = useSession()
const presenting = computed(
  () => route.name === 'slides-slideshow' && loaded.value && slides.value.length > 0,
)
const presentedSlide = computed(() => Math.max(1, Math.trunc(Number(route.query.slide)) || 1))
const online = ref(typeof navigator === 'undefined' ? true : navigator.onLine)
const composite = ref(false)
const compositeItems = ref<CompositeItem[]>([])
const panel = ref<DocumentPanel | null>(null)
const previewed = ref<DocumentVersion | null>(null)
watch(panel, (shown) => {
  if (shown !== 'versions') {
    previewed.value = null
  }
})
const isCommentsOpen = () => panel.value === 'comments'
const comments = useDocumentComments(props.session, {
  isShown: isCommentsOpen,
  isOpen: isCommentsOpen,
})
const exporting = ref(false)
const printedSlides = shallowRef<Record<string, unknown>[] | null>(null)
const exportedSlides = computed(() => printedSlides.value ?? slides.value)
const {
  canDownloadChanges,
  narrowed,
  widened,
  retainRecovery,
  retainStickyOrOffer,
  retainOrWarn,
  syncRoomKept,
  downloadChanges,
  discardChanges,
} = useUnsavedRecovery(props.session, {
  isWritable: () => access.writable.value,
  isReadable: () => access.readable.value,
  load,
  loseAccess: (lost) => convertedRoom.loseAccess(lost),
  regainAccess: () => convertedRoom.regainAccess(),
  isKeptByRoom: () => convertedRoom.isKeptByRoom(),
  flatten: (element) => convertedRoom.flatten(element),
})
const { oldDraftNotice, settleOldDraft, downloadOldDraft, dismissOldDraft } = useOldDraft(
  props.session,
  {
    isEditor: () => !viewOnly.value,
  },
)
const previewCapture = useTemplateRef<InstanceType<typeof PreviewCapture>>('previewCapture')
const exportView = useTemplateRef<InstanceType<typeof ExportView>>('exportView')
const sidePanel = useTemplateRef<InstanceType<typeof DocumentSidePanel>>('sidePanel')
const access = createSlidesAccess(props.session, {
  narrowed: () => void narrowed(),
  widened: () => void widened(),
})
const restoring = ref(false)
const isConverted = ref(false)
const conversion = ref<ConversionStatus | null>(null)
const onLayer = computed(() => isConverted.value || !!conversion.value)
const notice = computed(() => {
  if (!conversion.value || !access.readable.value) {
    return ''
  }

  return conversionNotice(conversion.value)
})
const editable = computed(
  () =>
    access.writable.value &&
    !composite.value &&
    !restoring.value &&
    isConverted.value &&
    convertedRoom.allowsEditing.value,
)
const canRestoreVersions = computed(
  () =>
    access.writable.value &&
    !restoring.value &&
    (!onLayer.value || (isConverted.value && convertedRoom.allowsEditing.value)),
)
const phone = useMediaQuery('(max-width: 767px)')
const convertedRoom = useConvertedRoom({
  session: props.session,
  mayEdit: () =>
    access.writable.value &&
    !!userSession.user.value &&
    !composite.value &&
    !restoring.value &&
    !phone.value,
  isPresenting: () => route.name === 'slides-slideshow',
  retainRecovery,
  retainStickyOrOffer,
  onThreadsChanged: () => void comments.refresh(),
  onVersionRestored: (restored) => void sidePanel.value?.tellRestoredByOther(restored),
  onAccessRefused: (reason) => {
    if (access.writable.value && (!props.focused || reason !== 'lost_read')) {
      void props.session.refreshAccess().catch(() => {})
    }
  },
  onCopyKept: () => void syncRoomKept(),
})
provide('livePresence', convertedRoom.presence)
let programmatic: string | null = null
watch(
  () =>
    [
      props.follow ? (convertedRoom.slideOfUser.value.get(props.follow) ?? null) : null,
      slides.value,
    ] as const,
  ([target]) => {
    const index = target ? slides.value.findIndex((slide) => slide.clientId === target) : -1
    programmatic = target
    if (index >= 0 && index !== slideIndex.value) changeEditorSlide(index, false)
  },
  { immediate: true },
)
watch(
  () => currentSlide.value?.clientId ?? null,
  (shown, previous) => {
    if (programmatic === shown) {
      programmatic = null
      return
    }
    programmatic = null
    if (props.follow && loaded.value && slides.value.some((slide) => slide.clientId === previous))
      emit('update:follow', null)
  },
)
const roomPeople = convertedRoom.people
const { isNavigationPanelOpen } = useNavigationPanel()
const canvasReadonly = computed(() => inReadonlyMode.value || phone.value)
const editing = computed(() => !canvasReadonly.value)
const fitsSlide = computed(() => phone.value || (props.focused && !editing.value))
const isNoticeBesidePanel = computed(() => !fitsSlide.value && isNavigationPanelOpen.value)
const isPanelOverProperties = computed(() => editing.value && !previewed.value)
const { open: showThemeDialog, offer: offerTheme } = useNewPresentationTheme(
  props.session.contentDocname,
  computed(() => !inReadonlyMode.value),
)
useHideRail(() => !props.focused)

const releaseContext = setDocumentContext(
  props.session.contentDocname,
  props.session.credentials.context,
)
const deckMedia = createDeckMedia(
  (id) => props.session.media(id),
  props.session.credentials,
  client,
)
const releaseMedia = setDocumentMedia(deckMedia.media)
const releaseTemplateReader = setTemplateReader(readSource)
const history = useCommandHistory(slides, {
  actions: historyMetaActions,
  actionOrder: historyMetaActionOrder,
})
setCommandHistory(history)
const surfaceRoot = useTemplateRef<HTMLElement>('surfaceRoot')
const keyboardInSurface = props.focused
  ? useInteractionWithin((target) => !!surfaceRoot.value?.contains(target))
  : null
const ownsKeyboard = () => !keyboardInSurface || keyboardInSurface.value
useShortcuts(
  computed(() => canvasReadonly.value || !!previewed.value),
  inSlideShowMode,
  ownsKeyboard,
  () => !props.focused,
)
provide('ownsKeyboard', ownsKeyboard)
provide('inReadonlyMode', canvasReadonly)
provide('inSlideShowMode', inSlideShowMode)
provide('isOnline', online)

const showLayoutDialog = ref(false)
const insertIndex = ref(0)
provide('openLayoutDialog', (index: number) => {
  insertIndex.value = index
  showLayoutDialog.value = true
  void drawTemplateLayouts([presentationTheme.value])
})
function insertLayout(layout: unknown) {
  handleInsertSlide(insertIndex.value, layout)
}

async function writeTheme(theme: string) {
  showThemeDialog.value = false
  showThemeChange.value = false
  if (inReadonlyMode.value) {
    return
  }

  try {
    const { modified } = await client.mutation(
      api.slides.documents.updateTheme,
      { name: props.session.contentDocname, theme },
      { context: contextFor(props.session.contentDocname) },
    )
    if (isLeft || !presentationDoc.value) {
      return
    }

    Object.assign(presentationDoc.value, { theme, modified })
  } catch (error) {
    const message =
      error instanceof TransportError && error.type !== 'NetworkError' && error.message
    toast.error(message || __('Could not change the theme'))
  }
}

async function fillTheme(theme: string) {
  showThemeDialog.value = false
  const template = templateList.value.find(({ name }) => name === theme)
  if (inReadonlyMode.value || !template) {
    return
  }

  await drawTemplateLayouts([theme])
  const layout = firstLayout(template)
  if (!layout) {
    toast.error(__('This theme has no slides to start from'))
    return
  }

  try {
    const adopted = await client.mutation(
      api.slides.media.adoptSlide,
      { parent: props.session.contentDocname, slide: layout },
      { context: contextFor(props.session.contentDocname) },
    )
    const [slide] = template.is_converted
      ? [{ ...adopted, elements: JSON.parse(String(adopted.elements)) }]
      : rowSlides([adopted])
    if (!convertedRoom.fillBlank(slide)) {
      toast.error(__('Only a new, empty presentation can take a theme'))
      return
    }
  } catch (error) {
    const message =
      error instanceof TransportError && error.type !== 'NetworkError' && error.message
    toast.error(message || __('Could not change the theme'))
    return
  }

  await writeTheme(theme)
}

const showThemeChange = ref(false)
watch([showThemeDialog, showThemeChange], (opened) => {
  if (opened.some(Boolean)) {
    void drawTemplateLayouts()
  }
})
const menuFocusBack = waitForFocusBack()
const offlineCopy = ref<InstanceType<typeof OfflineCopyButton> | null>(null)
const reviewMenuItems = computed(() => [
  {
    label: translate('Save version'),
    icon: 'lucide-bookmark',
    condition: () => canRestoreVersions.value,
    onClick: () => menuFocusBack.wait(() => void sidePanel.value?.nameVersion()),
  },
])
const settingsMenuItems = computed(() => [
  {
    label: translate('Theme'),
    icon: 'lucide-swatch-book',
    condition: () => !inReadonlyMode.value,
    onClick: () => {
      showThemeChange.value = true
    },
  },
])
const discardMenuItems = computed(() => [
  {
    label: translate('Discard my changes'),
    icon: 'lucide-trash-2',
    theme: 'red' as const,
    condition: () => canDownloadChanges.value,
    onClick: discardChanges,
  },
])
const transferMenuItems = computed(() => [
  {
    label: translate('Export as PDF'),
    icon: 'lucide-download',
    condition: () => !phone.value && !deckUnavailable.value,
    onClick: exportPdf,
  },
  {
    label: offlineCopy.value?.statusText ?? '',
    icon: 'lucide-cloud-download',
    condition: () => showsOfflineCopy.value,
    onClick: () => offlineCopy.value?.open(),
  },
])

watch(
  () => props.session.title.value,
  (title) => {
    if (presentationDoc.value) presentationDoc.value.title = title
  },
)
watch([() => route.name, loaded, () => slides.value.length], ([name, done, count]) => {
  if (name === 'slides-slideshow' && done && !count) {
    void router.replace({ name: 'document-host', params: route.params, query: route.query })
  }
})
watch(
  editable,
  (canEdit) => {
    viewOnly.value = !canEdit
    if (canEdit) void loadTemplates()
    if (!canEdit || focusElementId.value) {
      // SAFETY: the untyped text editor store holds the open element's editor, or null
      const editor = activeEditor.value as Editor | null
      editor?.setEditable(canEdit)
    }
  },
  {
    immediate: true,
    flush: 'sync',
  },
)
watch(phone, (isPhone) => {
  if (isPhone) resetFocus()
})
const slidePosition = computed(() => (slideIndex.value ?? 0) + 1)
function showSlide(step: number) {
  changeEditorSlide((slideIndex.value ?? 0) + step, false)
}

function showPanel(next: DocumentPanel | null) {
  panel.value = next
}

function confirmRestore(version: DocumentVersion) {
  if (isConverted.value) {
    void confirmLiveRestore(version)
    return
  }

  dialog.confirm({
    title: translate('Restore this version?'),
    message: translate(
      'The presentation goes back to this version. Its current state is kept as a new version first.',
    ),
    confirmLabel: translate('Restore'),
    onConfirm: async () => {
      await restoreRows(version)
      toast.success(__('Version restored'))
      void sidePanel.value?.reloadVersions()
    },
  })
}

async function restoreRows(version: DocumentVersion) {
  restoring.value = true
  try {
    await props.session.versions.restore(String(version.seq))
    previewed.value = null
    await load()
    if (!loadError.value) previewCapture.value?.captureAfterPause()
  } finally {
    restoring.value = false
  }
}

function storedFile(version: DocumentVersion, bytes: Uint8Array) {
  const title = fileTitle(props.session.title.value)
  return new File([new Uint8Array(bytes)], `${title} (v${version.seq}).json`, {
    type: 'application/json',
  })
}

function offerStoredFile(version: DocumentVersion, bytes: Uint8Array) {
  const file = storedFile(version, bytes)
  toast.error(__("This version can't be restored"), {
    action: { label: __('Download'), onClick: () => saveThroughBrowser(file) },
  })
}

async function versionToRestore(version: DocumentVersion) {
  try {
    const bytes = await fetchVersion(props.session, version.seq)
    const body = await readVersionBody(bytes).catch(() => null)
    if (!body) {
      offerStoredFile(version, bytes)
      return null
    }

    return { bytes, images: await missingImages(props.session, versionImages(body)) }
  } catch (error) {
    console.error(error)
    toast.error(__('Could not restore the version'))
    return null
  }
}

async function confirmLiveRestore(version: DocumentVersion) {
  const stored = await versionToRestore(version)
  if (!stored) {
    return
  }

  const { bytes, images } = stored
  const message = [
    translate(
      'The presentation goes back to this version for everyone. Its current state is kept as a version first.',
    ),
    othersPresentWarning(roomPeople.value, userSession.user.value?.id ?? '', 'presentation'),
    imagesNotice(images),
  ]
  dialog.confirm({
    title: translate('Restore this version?'),
    message: message.filter(Boolean).join(' '),
    confirmLabel: translate('Restore'),
    onConfirm: () => restoreLive(version, bytes, images),
  })
}

async function restoreLive(version: DocumentVersion, bytes: Uint8Array, images: MissingImage[]) {
  try {
    await restoreImages(props.session, images)
    const restored = await convertedRoom.restore(version.seq, bytes, () =>
      convertedVersion(props.session, version.seq),
    )
    if (!restored.isRestored) {
      tellNotRestored(version, bytes, restored)
      return
    }

    toast.success(restored.message)
    previewed.value = null
    void sidePanel.value?.reloadVersions()
    previewCapture.value?.captureAfterPause()
  } catch (error) {
    console.error(error)
    toast.error(__('Could not restore the version'))
  }
}

function tellNotRestored(version: DocumentVersion, bytes: Uint8Array, refused: RestoreNotice) {
  if (!refused.canDownload) {
    toast.error(refused.message)
    return
  }

  toast.error(refused.message, {
    description: refused.detail,
    action: { label: __('Download'), onClick: () => void downloadVersion(version, bytes) },
  })
}

async function downloadVersion(version: DocumentVersion, bytes: Uint8Array) {
  let shown: Record<string, unknown>[]
  try {
    shown = versionSlides(await readVersionBody(bytes))
  } catch {
    saveThroughBrowser(storedFile(version, bytes))
    return
  }

  panel.value = 'versions'
  previewed.value = version
  printedSlides.value = shown
  exportPdf()
}

async function downloadListedVersion(version: DocumentVersion) {
  let bytes: Uint8Array
  try {
    bytes = await fetchVersion(props.session, version.seq)
  } catch (error) {
    console.error(error)
    toast.error(__('Could not download this version'))
    return
  }

  await downloadVersion(version, bytes)
}

let isWaitingToPrint = false
async function printDrawnPages() {
  const pages = exportView.value?.$el
  if (!pages) return

  try {
    await drawnFontsLoaded(pages)
  } catch {}

  if (!exportView.value) return

  window.addEventListener(
    'afterprint',
    () => {
      exporting.value = false
      printedSlides.value = null
    },
    {
      once: true,
    },
  )
  window.print()
}
function exportPdf() {
  if (isWaitingToPrint) return

  isWaitingToPrint = true
  exporting.value = true
  void nextTick(() => {
    window.setTimeout(() => {
      void printDrawnPages().finally(() => {
        isWaitingToPrint = false
      })
    }, 200)
  })
}
async function readSource(nodeId: string) {
  const credentials = props.session.credentials.group([nodeId])[0]
  return readSavedDocument({ nodeId, credentials })
}

async function loadComposite(run: number) {
  const manifest = await client.query(
    api.slides.composites.manifest,
    {
      name: props.session.contentDocname,
    },
    {
      context: props.session.credentials.heldContext,
    },
  )
  if (!isCurrent(run)) return

  let shown: MergedCompositeSlide[] = []
  const loader = new CompositeGroupLoader(
    manifest,
    props.session.credentials,
    async (references, context) => {
      const group = await client.query(
        api.slides.composites.group,
        {
          name: props.session.contentDocname,
          references,
        },
        {
          context,
        },
      )
      return { references: await withSavedSlides(group.references, readSource) }
    },
    (items) => {
      if (!isCurrent(run)) return

      compositeItems.value = items.map((item) => ({
        ...item,
      }))
      deckMedia.addReferences(items)
      const place = placeAt(shown, slideIndex.value ?? 0)
      shown = mergeCompositeSlides(items)
      const merged = shown.map((entry) =>
        entry.slide ? normalizeCompositeSlide(entry.slide) : placeholderSlide(entry),
      )
      slides.value = merged
      slidesLength.value = merged.length
      if (merged.length) setSlideIndex((place ? indexOfPlace(shown, place) : 0) + 1)
    },
  )
  compositeItems.value = loader.items.map((item) => ({
    ...item,
  }))
  await loader.load()
}

let latestLoad = 0
let isLeft = false
function isCurrent(run: number) {
  return !isLeft && run === latestLoad
}
async function load() {
  if (isLeft) return

  const run = ++latestLoad
  const name = props.session.contentDocname
  loading.value = true
  loadError.value = ''
  try {
    const readonly = !access.writable.value || composite.value || !!conversion.value
    const doc = await initPresentationDoc(props.session.contentDocname, readonly)
    if (!isCurrent(run)) return

    if (presentationDoc.value) presentationDoc.value.title = props.session.title.value

    setSlideIndex(presentedSlide.value)
    composite.value = !!doc?.is_composite
    isConverted.value = !!doc?.is_converted
    const status = doc?.conversion
    conversion.value =
      status && typeof status === 'object' && 'state' in status && typeof status.state === 'string'
        ? {
            state: status.state,
            ...('reason' in status && typeof status.reason === 'string'
              ? { reason: status.reason }
              : { reason: undefined }),
          }
        : null
    conversionKeys = roomKeys(status)
    if (isConverted.value) {
      await showConvertedSlides(run)
      if (!isCurrent(run)) return

      void settleOldDraft()
      if (!canPin.value) {
        removeRowedOfflineCopy(name).catch(() => {})
      }
    }

    if (!isCurrent(run)) return

    if (composite.value) {
      await loadComposite(run)
    } else if (!conversion.value) {
      void offerTheme()
    }

    if (!isCurrent(run)) return

    if (!composite.value || compositeItems.value.every((item) => item.status === 'ready')) {
      pruneOfflineCopy(presentationId.value).catch(() => {})
    }
  } catch (error) {
    if (!isCurrent(run)) return
    loadError.value = error instanceof Error ? error.message : 'Could not open this presentation.'
    previewCapture.value?.cancelCapture()
  } finally {
    if (isCurrent(run)) {
      loading.value = false
      loaded.value = true
    }
  }
}

function roomKeys(status: unknown): string[] {
  if (!status || typeof status !== 'object' || !('rooms' in status)) {
    return []
  }

  const { rooms } = status
  return rooms && typeof rooms === 'object' && 'keys' in rooms && Array.isArray(rooms.keys)
    ? rooms.keys
    : []
}

let conversionKeys: string[] = []
let conversionPoll: ReturnType<typeof setInterval> | undefined
let conversionWatch: ReturnType<typeof watchConversion> | null = null

function stopWaiting() {
  clearInterval(conversionPoll)
  conversionWatch?.stop()
  conversionWatch = null
}

async function checkConversion() {
  const name = props.session.contentDocname
  let doc
  try {
    doc = await client.query(api.slides.documents.get, { name }, { context: contextFor(name) })
  } catch {
    return
  }

  if (isLeft) return

  if (doc.is_converted || doc.conversion?.state === 'refused') {
    stopWaiting()
    void load()
  } else {
    conversionWatch?.setKeys(doc.conversion?.rooms?.keys ?? [])
  }
}

watch(
  () => conversion.value?.state,
  (state) => {
    stopWaiting()
    if (!state || state === 'refused') {
      return
    }

    conversionPoll = setInterval(checkConversion, CONVERSION_POLL_MS)
    conversionWatch = watchConversion(conversionKeys, () => void checkConversion())
  },
)

async function showConvertedSlides(run: number) {
  const isOpen = await convertedRoom.open(() => !isCurrent(run))
  if (!isOpen) {
    throw new Error(translate('Could not open this presentation.'))
  }

  if (isCurrent(run)) {
    setSlideIndex(presentedSlide.value)
  }
}

function normalizeCompositeSlide(value: unknown): SlideData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { elements: [] }
  const raw = Object.fromEntries(Object.entries(value))
  const slide: SlideData = { elements: [] }
  Object.assign(slide, raw)
  if (typeof raw.elements === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw.elements)
      slide.elements = Array.isArray(parsed) ? parsed : []
    } catch {
      slide.elements = []
    }
  }
  if (!Array.isArray(slide.elements)) slide.elements = []
  const clientId = raw.client_id || raw.clientId || raw.name
  if (typeof clientId === 'string') slide.clientId = clientId
  const transitionDuration = raw.transition_duration ?? raw.transitionDuration ?? 0
  if (typeof transitionDuration === 'number' || typeof transitionDuration === 'string') {
    slide.transitionDuration = transitionDuration
  }
  const fadeUnmatched = raw.fade_unmatched_elements ?? raw.fadeUnmatchedElements ?? 0
  if (typeof fadeUnmatched === 'boolean' || typeof fadeUnmatched === 'number') {
    slide.fadeUnmatchedElements = fadeUnmatched
  }
  return slide
}
function placeholderSlide(entry: { reference: string; index: number; status: string }) {
  return {
    name: `composite-placeholder-${entry.reference}`,
    clientId: `composite-placeholder-${entry.reference}`,
    idx: entry.index,
    background: '#ffffffff',
    elements: [],
    transition: 'None',
    transitionDuration: 0,
    fadeUnmatchedElements: 0,
    compositePlaceholder: entry.status,
  }
}
const saveState = computed<DocumentSaveState>(() =>
  isConverted.value ? convertedRoom.saveState.value : 'clean',
)
async function flush() {
  flushLive()
}
useDocumentLeaveGuard(
  {
    state: () => saveState.value,
    flush,
    retainRecovery,
  },
  props.focused,
)
watch(convertedRoom.saveState, (state) => {
  if (!isConverted.value) return

  if (state === 'clean') {
    previewCapture.value?.captureAfterPause()
  } else {
    previewCapture.value?.cancelCapture()
  }
})
const presentControls = ref<InstanceType<typeof PresentButton> | null>(null)
let focusedBeforeShow: Element | null = null
watch(
  presenting,
  (isPresenting) => {
    if (isPresenting) focusedBeforeShow = document.activeElement
  },
  { flush: 'sync' },
)
watch(
  presenting,
  (isPresenting) => {
    if (isPresenting) return
    const before = focusedBeforeShow?.isConnected ? focusedBeforeShow : null
    const target = before ?? presentControls.value?.$el.querySelector('button')
    if (target instanceof HTMLElement) target.focus()
  },
  { flush: 'post' },
)
function warnBeforeUnload(event: Event) {
  resolveDocumentUnload(
    { state: () => saveState.value, retainRecovery: retainOrWarn },
    event,
    props.focused,
  )
}

watch(online, () => refreshOfflineStatus(presentationId.value))
function setOnline() {
  online.value = true
}
function setOffline() {
  online.value = false
}

const deckUnavailable = computed(
  () => loading.value || !access.readable.value || !slides.value.length,
)
const asksGuestToSignIn = computed(
  () => isConverted.value && !userSession.user.value && access.writable.value,
)
function signInHref() {
  return `/login?redirect-to=${encodeURIComponent(location.pathname)}`
}
const canPin = computed(
  () =>
    'serviceWorker' in navigator &&
    'caches' in window &&
    !window.disable_slides_service_worker &&
    !presentationDoc.value?.is_composite &&
    isMediaOwner(presentationDoc.value?.owner, userSession.user.value?.id),
)
const showsOfflineCopy = computed(() => canPin.value || offlineCopyStatus.value === 'unusable')
const slidesAndPictures = computed(() =>
  [slides.value.length, ...collectMediaSources(slides.value).map(({ src }) => src)].join(' '),
)
watch([slides, slidesAndPictures, () => presentationDoc.value?.modified], () => {
  if (!slides.value.length) {
    refreshOfflineStatus(null)
    return
  }

  refreshOfflineStatus(presentationId.value)
  if (canPin.value) {
    warmOfflineCopyAssets(presentationId.value).catch((err) =>
      console.warn('Slides offline copy refresh failed:', err),
    )
  }

  if (access.readable.value && getCookieSessionUser()) {
    void rememberVisit(presentationId.value)
    void storeVisitedMedia(presentationId.value)
  }
})
const warmFonts = () => void warmBundledFonts().catch(() => {})
onMounted(() => {
  void load()
  void registerSlidesWorker()
  void postToServiceWorker('slides-entered')
  if (navigator.serviceWorker?.controller) {
    warmFonts()
  } else {
    navigator.serviceWorker?.addEventListener('controllerchange', warmFonts, { once: true })
  }
  window.addEventListener('online', setOnline)
  window.addEventListener('offline', setOffline)
  window.addEventListener('beforeunload', warnBeforeUnload)
})
onBeforeUnmount(() => {
  isLeft = true
  stopWaiting()
  resetFocus()
  convertedRoom.close()
  cancelVisit()
  stopVisitedMedia()
  void postToServiceWorker('slides-left')
  navigator.serviceWorker?.removeEventListener('controllerchange', warmFonts)
  window.removeEventListener('online', setOnline)
  window.removeEventListener('offline', setOffline)
  window.removeEventListener('beforeunload', warnBeforeUnload)
  resetFocus()
  releaseContext()
  releaseMedia()
  deckMedia.dispose()
  releaseTemplateReader()
  resetEditorState()
})
</script>

<template>
  <div
    ref="surfaceRoot"
    class="relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-surface-base"
    :inert="presenting"
    @click="focusedSlide = null"
  >
    <DriveDocumentHeader
      v-if="!focused"
      :session="session"
      title-label="Presentation title"
      :save-state="saveState"
      :view-only="!loading && !editable"
      :recoverable="canDownloadChanges"
      @download-changes="downloadChanges"
    >
      <template #actions>
        <UsersBar v-if="roomPeople.length" :users="roomPeople" />
      </template>
      <template #menu>
        <DriveDocumentMenu
          :session="session"
          :panels="session.panels.value"
          :panel="panel"
          :review="reviewMenuItems"
          :transfer="transferMenuItems"
          :settings="settingsMenuItems"
          :discard="discardMenuItems"
          @toggle-panel="(name) => showPanel(panel === name ? null : name)"
          @focus-back="menuFocusBack.focused()"
        />
        <OfflineCopyButton v-if="showsOfflineCopy" ref="offlineCopy" :trigger="false" />
      </template>
      <template #primary>
        <PresentButton
          ref="presentControls"
          :is-disabled="deckUnavailable"
          @start="startSlideShow"
        />
      </template>
    </DriveDocumentHeader>

    <div v-if="!access.readable.value" class="m-auto max-w-md px-6 text-center">
      <span class="lucide-lock-keyhole mx-auto block size-6 text-ink-gray-5" aria-hidden="true" />
      <p class="mt-2 text-p-sm text-ink-gray-6">
        {{ __('You no longer have permission to read this presentation.') }}
      </p>
    </div>
    <div
      v-else-if="loading"
      class="flex min-h-0 flex-1 bg-surface-gray-1"
      role="status"
      :aria-label="__('Opening presentation')"
    >
      <div
        class="flex w-56 shrink-0 flex-col gap-4 border-r border-outline-elevation-1 bg-surface-elevation-1 p-4 max-md:hidden"
      >
        <Skeleton class="h-4 w-24" />
        <Skeleton v-for="n in 5" :key="n" class="aspect-video w-full rounded-6" />
      </div>
      <div class="flex min-w-0 flex-1 items-center justify-center p-4 md:p-10">
        <Skeleton class="aspect-video w-full max-w-[900px] rounded-4" />
      </div>
      <div
        v-if="editable"
        class="flex w-72 shrink-0 flex-col gap-4 border-l border-outline-elevation-1 bg-surface-elevation-1 p-4 max-md:hidden"
      >
        <Skeleton class="h-4 w-28" />
        <Skeleton class="h-7 w-full" />
        <Skeleton class="h-4 w-20" />
        <Skeleton class="h-7 w-full" />
      </div>
    </div>
    <div v-else-if="loadError" class="m-auto max-w-md px-6 text-center">
      <span class="lucide-lock-keyhole mx-auto block size-6 text-ink-gray-5" aria-hidden="true" />
      <p class="mt-2 text-p-sm text-ink-gray-6">{{ loadError }}</p>
    </div>
    <div v-else class="relative flex min-h-0 flex-1">
      <div class="relative flex min-h-0 min-w-0 flex-1 flex-col bg-surface-gray-1">
        <p
          v-if="notice"
          role="status"
          class="shrink-0 border-b border-outline-gray-1 bg-surface-amber-1 px-4 py-2 text-sm text-ink-amber-7"
          :class="{ 'ml-56': isNoticeBesidePanel }"
        >
          {{ notice }}
        </p>
        <template v-if="previewed">
          <VersionShownBar
            class="bg-surface-base"
            :version="previewed"
            :can-restore="canRestoreVersions"
            :is-restoring="restoring"
            @restore="confirmRestore"
            @back="previewed = null"
          />
          <SlidesVersionPreview :session="session" :seq="String(previewed.seq)" />
        </template>
        <template v-else-if="fitsSlide">
          <div class="relative flex min-h-0 flex-1">
            <SlideContainer v-if="presentationDoc" fit />
          </div>
          <nav
            v-if="slidesLength"
            class="flex shrink-0 items-center justify-center gap-4 border-t border-outline-gray-1 bg-surface-base px-3 py-2"
            :aria-label="__('Slides')"
          >
            <Button
              icon="lucide-chevron-left"
              :aria-label="__('Previous slide')"
              variant="ghost"
              :disabled="slidePosition <= 1"
              @click="showSlide(-1)"
            />
            <span class="text-sm tabular-nums text-ink-gray-6">{{
              __('{0} of {1}', [slidePosition, slidesLength])
            }}</span>
            <Button
              icon="lucide-chevron-right"
              :aria-label="__('Next slide')"
              variant="ghost"
              :disabled="slidePosition >= slidesLength"
              @click="showSlide(1)"
            />
          </nav>
        </template>
        <template v-else>
          <div class="relative flex min-h-0 flex-1">
            <SlideContainer v-if="presentationDoc" />
          </div>
          <NavigationPanel class="absolute inset-y-0 left-0" @change-slide="changeEditorSlide" />
          <Toolbar v-if="editing && presentationDoc" />
          <PropertiesPanel
            v-if="editing"
            class="absolute inset-y-0 right-0"
            :inert="panel !== null || undefined"
          />
        </template>
      </div>
      <div :class="isPanelOverProperties ? 'absolute inset-y-0 right-0 z-20 flex' : 'contents'">
        <DocumentSidePanel
          ref="sidePanel"
          v-model:panel="panel"
          v-model:previewed-version="previewed"
          :session="session"
          :can-comment="access.canComment.value"
          :can-share="session.canShare.value"
          :can-restore-version="canRestoreVersions"
          :can-save-version="canRestoreVersions"
          :is-restoring-version="restoring"
          :comments
          :places="null"
          :save-first="convertedRoom.saveBeforeVersion"
          noun="presentation"
          @restore-version="confirmRestore"
          @download-version="downloadListedVersion"
          @back="previewed = null"
        />
      </div>
    </div>

    <SurfaceNotice
      v-if="asksGuestToSignIn && !loading"
      icon="lucide-log-in"
      :message="__('Guests can\'t edit this presentation yet.')"
    >
      <a
        class="rounded-4 px-2 py-1 text-base font-medium text-ink-gray-8 hover:bg-surface-gray-2"
        :href="signInHref()"
      >
        {{ __('Sign in to edit') }}
      </a>
    </SurfaceNotice>
    <SurfaceNotice
      v-if="oldDraftNotice && !loading"
      icon="lucide-history"
      :message="oldDraftNotice"
    >
      <Button variant="ghost" :label="__('Download')" @click="downloadOldDraft" />
      <Button variant="ghost" :label="__('Dismiss')" @click="dismissOldDraft" />
    </SurfaceNotice>

    <LayoutDialog v-model:open="showLayoutDialog" @insert="insertLayout" />
    <ThemeDialog v-model:open="showThemeDialog" @create="fillTheme($event)" />
    <ThemeDialog v-model:open="showThemeChange" update @update="writeTheme($event)" />

    <teleport to="body">
      <ExportView v-if="exporting" ref="exportView" :slides="exportedSlides" />
      <PreviewCapture v-if="editing || restoring" ref="previewCapture" :session="session" />
      <Slideshow v-if="presenting" :active-slide-id="presentedSlide" />
    </teleport>
  </div>
</template>
