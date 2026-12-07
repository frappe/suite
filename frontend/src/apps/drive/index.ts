import {
  computed,
  defineAsyncComponent,
  getCurrentInstance,
  onBeforeUnmount,
  onMounted,
  ref,
  type ComputedRef,
} from 'vue'
import { useRouter, type RouteLocationPathRaw, type Router } from 'vue-router'

import { api, client, useQuery } from '@/api'
import FilesIcon from '@/apps/drive/AreaIcon.vue'
import { driveLinks } from '@/apps/drive/client/links'
import { createDocument, defaultDocumentTitle, recordVisit } from '@/apps/drive/client/nodes'
import { openDriveDocumentSession, type DocumentSession } from '@/apps/drive/client/session'
import { DRIVE_ROLES, type DriveBreadcrumb, type DriveNode } from '@/apps/drive/client/types'
import { announceTrash } from '@/apps/drive/files/features/changeToast'
import { openingFileState } from '@/apps/drive/files/features/document/openingLocation'
import { nodeActions, type ActionNode } from '@/apps/drive/files/features/nodeActions'
import { observePreviewRefresh } from '@/apps/drive/files/features/previewRefresh'
import { preloadShareDialog, readShare } from '@/apps/drive/files/features/share/opening'
import { usePaletteSearch } from '@/apps/drive/files/features/usePaletteSearch'
import { useLocationTitle } from '@/apps/drive/files/internal/locations'
import { slugify } from '@/apps/drive/files/internal/slugify'
import { type AreaDefinition, type PaletteSearchSource } from '@/platform/contracts'
import { presentDialog, rememberDialogContext } from '@/platform/dialog-host'
import { toast } from '@/platform/feedback'
import { newDocumentState, openingTitleState } from '@/platform/page-meta'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { buildUrl, isRefusal, TransportError, type RequestContext } from '@/platform/transport'

export type {
  CredentialGroup,
  CredentialGrouper,
  DocumentSession,
  DocumentThread,
  DocumentVersion,
  MediaHandle,
  MediaStatus,
  SessionState,
} from '@/apps/drive/client/session'
export { CredentialOverflowError } from '@/apps/drive/client/links'
export { documentCredentials } from '@/apps/drive/client/session'
export { openMediaReader, type MediaReader } from '@/apps/drive/client/mediaReader'
export { hasDefaultDocumentTitle, nodeContentUrl } from '@/apps/drive/client/nodes'

export function rememberDriveLink(token: string, node: string): void {
  driveLinks.seed(token, node)
}

export function holdsDriveLink(node: string): boolean {
  return driveLinks.linkFor(node) !== null
}

export { useDriveGuestName } from '@/apps/drive/files/features/side-panel/comments/guestName'

export { GUEST_NAME_LIMIT, type GuestCommentName } from '@/apps/drive/client/guestName'

export { default as DriveCommentAuthor } from '@/apps/drive/files/features/CommentAuthor.vue'

export {
  useDocumentComments,
  type DocumentComments,
} from '@/apps/drive/files/features/side-panel/comments/useDocumentComments'
export {
  keepDraft as keepCommentDraft,
  readDrafts as readCommentDrafts,
  type CommentDraft,
} from '@/apps/drive/files/features/side-panel/comments/commentDrafts'
export type {
  CommentAnchors,
  ThreadPlace,
  ThreadPlaces,
} from '@/apps/drive/files/features/side-panel/comments/places'

export { default as DriveMentionList } from '@/apps/drive/files/features/side-panel/comments/MentionList.vue'
export {
  rankMentionsFor,
  searchMentions,
  useUsers,
} from '@/apps/drive/files/features/side-panel/comments/useUsers'
export type { MentionUser } from '@/apps/drive/files/features/side-panel/comments/people'

export { default as DriveFileCard } from '@/apps/drive/files/features/FileCard.vue'

export function useDrivePreviewRefresh(
  refresh: () => unknown,
  rows: () => readonly Pick<DriveNodeSummary, 'preview'>[],
): void {
  let stop: (() => void) | undefined
  onMounted(() => {
    stop = observePreviewRefresh({
      refresh: async () => {
        await refresh()
      },
      rows,
    })
  })
  onBeforeUnmount(() => stop?.())
}

export { formatModified as formatDriveListingDate } from '@/apps/drive/files/internal/format'

export { formatDate as formatDriveDateTime } from '@/apps/drive/files/internal/format'
export { formatBytes as formatDriveBytes } from '@/apps/drive/files/internal/format'

export { documentIcon as driveDocumentIcon } from '@/apps/drive/files/internal/icons'
export {
  nodeIcon as driveNodeIcon,
  nodeIconTint as driveNodeIconTint,
} from '@/apps/drive/files/internal/icons'

export type { DriveNotification } from '@/apps/drive/client/notifications'
export { DRIVE_ROLES } from '@/apps/drive/client/types'

export function loadDriveNodeSummary(node: string): Promise<DriveNodeSummary> {
  return client.query(api.drive.nodes.get, { node })
}

export type DriveNodeSummary = Pick<
  DriveNode,
  | 'name'
  | 'title'
  | 'kind'
  | 'mime'
  | 'content_doctype'
  | 'content_docname'
  | 'state'
  | 'access'
  | 'preview'
  | 'opened_at'
  | 'favourite'
>

export { RECOVERY_COPIES_TITLE } from '@/apps/drive/files/pages/recoveryCopies'

const drivePaletteSearch: PaletteSearchSource = {
  label: () => __('Drive'),
  use: (term) => usePaletteSearch(term, driveNodeRoute),
}

export const filesArea: AreaDefinition = {
  id: 'files',
  label: () => __('Drive'),
  icon: FilesIcon,
  to: '/drive',
  skeleton: { sidebarTitle: () => __('Drive'), pane: 'list' },
  loadRoutes: () => import('@/apps/drive/files/pages/routes'),
  paletteSearch: drivePaletteSearch,
}

export const DriveStorageUsage = defineAsyncComponent(
  () => import('@/apps/drive/files/features/settings/DriveStorageUsage.vue'),
)

export { driveSettings } from '@/apps/drive/files/features/settings/settingsGroup'

export interface DriveDocumentCreation {
  readonly isPending: boolean
  readonly canCreate: boolean
  run(input: { content_doctype: string; beside?: DocumentSession }): Promise<DriveNodeSummary>
}

const withoutShareLinks: RequestContext = { partition: () => '', scope: () => ({}) }

async function createBeside(
  session: DocumentSession,
  contentDoctype: string,
): Promise<DriveNodeSummary | null> {
  const folder = session.folder.value
  if (!folder || folder.role < DRIVE_ROLES.upload) return null

  try {
    return await client.mutation(
      api.drive.nodes.createDocument,
      {
        kind: 'document',
        parent_node: folder.name,
        content_doctype: contentDoctype,
        title: defaultDocumentTitle(contentDoctype),
        deduplicate_title: true,
      },
      { context: withoutShareLinks, silent: true },
    )
  } catch (error) {
    if (isRefusal(error)) return null
    throw error
  }
}

export function useDriveDocumentCreation(): DriveDocumentCreation {
  const discovered = useQuery(api.drive.roots.list, {})
  const creating = ref(false)
  const resolving = ref(false)
  return {
    get isPending() {
      return resolving.value || creating.value
    },
    get canCreate() {
      // A Suite Guest invited without My files has nowhere to create a document.
      if (discovered.data?.personal === null) return false
      const refusal = discovered.error
      return !(refusal instanceof TransportError && refusal.type === 'DriveNotFound')
    },
    async run({ content_doctype, beside }) {
      const sibling = beside && (await createBeside(beside, content_doctype))
      if (sibling) return sibling

      resolving.value = true
      let parent: string | undefined
      try {
        parent = (discovered.data ?? (await discovered.refetch()))?.personal?.node
      } finally {
        resolving.value = false
      }
      if (!parent) {
        const message =
          (discovered.error instanceof TransportError && discovered.error.type !== 'NetworkError'
            ? __(discovered.error.message)
            : null) ?? __('Could not open My files')
        void import('@/platform/feedback').then(({ toast }) => toast.error(message))
        throw new Error(message)
      }
      creating.value = true
      try {
        return await createDocument({ parent_node: parent, content_doctype })
      } finally {
        creating.value = false
      }
    },
  }
}

export async function downloadDriveDocument(session: DocumentSession): Promise<void> {
  const { downloadItems } = await import('@/apps/drive/files/features/downloads')
  await downloadItems([
    {
      name: session.nodeId,
      title: session.title.value,
      kind: 'document',
      access: session.access.value,
    },
  ])
}

export function recordDriveVisit(node: string): Promise<void> {
  return recordVisit(node)
}

export const DOCUMENT_VIEW_SEGMENTS = ['present']

export function driveNodeRoute(
  node: DriveNodeSummary | { name: string; title: string; kind: string } | string,
  title?: string,
  kind = 'document',
): RouteLocationPathRaw {
  const id = typeof node === 'string' ? node : node.name
  const label = typeof node === 'string' ? (title ?? '') : node.title
  const nodeKind = typeof node === 'string' ? kind : node.kind
  const isFolder = nodeKind === 'folder'
  const titleSlug = slugify(label)
  const slug = !isFolder && DOCUMENT_VIEW_SEGMENTS.includes(titleSlug) ? '' : titleSlug
  const prefix = isFolder ? '/drive/f' : '/d'
  const address = encodeURIComponent(id)
  const base = `${prefix}/${address}`
  const state = openingTitleState(label)
  if (nodeKind === 'file') Object.assign(state, openingFileState())
  return { path: `${base}${slug ? `/${slug}` : ''}`, state }
}

export function newDocumentRoute(node: DriveNodeSummary): RouteLocationPathRaw {
  const route = driveNodeRoute(node)
  const marked = node.content_doctype ? newDocumentState(node.content_doctype) : {}
  return { ...route, query: { new: '1' }, state: { ...route.state, ...marked } }
}

export interface DriveDocumentAction {
  label: string
  icon: string
  theme?: 'red'
  onClick: () => void
}

export function useDriveDocumentActions(
  session: DocumentSession,
): ComputedRef<{ file: DriveDocumentAction[]; remove: DriveDocumentAction[] }> {
  const account = useSession()
  const actions = documentActions(session)
  return computed(() => {
    const folder = session.folder.value
    const can = nodeActions(actionNodeOf(session), account.status.value === 'authenticated')
    const canUploadToFolder = folder !== null && folder.role >= DRIVE_ROLES.upload
    return {
      file: canUploadToFolder && can.copy ? [actions.copy] : [],
      remove: can.trash ? [actions.trash] : [],
    }
  })
}

function documentActions(session: DocumentSession) {
  const router = useRouter()
  const locationTitle = useLocationTitle()
  function folderRoute() {
    return folderRouteOf(session.folder.value, locationTitle)
  }

  return {
    copy: {
      label: __('Make a copy'),
      icon: 'lucide-copy',
      onClick: () => void duplicateDocument(session, session.folder.value, router),
    },
    trash: {
      label: __('Move to trash'),
      icon: 'lucide-trash-2',
      theme: 'red' as const,
      onClick: () => void trashDocument(session, router, folderRoute()),
    },
  }
}

function folderRouteOf(
  folder: DriveBreadcrumb | null,
  locationTitle: (crumb: DriveBreadcrumb) => string,
): RouteLocationPathRaw {
  if (!folder) {
    return { path: '/drive' }
  }

  return driveNodeRoute(folder.name, locationTitle(folder), 'folder')
}

async function duplicateDocument(
  session: DocumentSession,
  folder: DriveBreadcrumb | null,
  router: Router,
) {
  if (!folder) {
    return
  }

  try {
    await router.push(driveNodeRoute(await session.copy(folder.name)))
  } catch (error) {
    toast.error(
      (error instanceof TransportError && error.message) ||
        __('Could not make a copy of this file'),
    )
  }
}

async function trashDocument(session: DocumentSession, router: Router, back: RouteLocationPathRaw) {
  const item = { node: session.nodeId, title: session.title.value }
  try {
    await client.mutation(api.drive.nodes.trash, { node: item.node, state: 'Trashed' })
  } catch (error) {
    toast.error(
      (error instanceof TransportError && error.message) || __('Could not move this file to trash'),
    )
    return
  }

  announceTrash([item])
  await router.push(back)
}

function actionNodeOf(session: DocumentSession): ActionNode {
  return {
    name: session.nodeId,
    kind: 'document',
    state: session.state.value,
    trash_root: null,
    access: session.access.value,
  }
}

const OPENING_EXPAND = 'access,preview,breadcrumbs'
export function documentSessionUrls(nodeId: string): string[] {
  return [
    buildUrl(api.drive.nodes.get, { node: nodeId, expand: OPENING_EXPAND }),
    buildUrl(api.drive.nodes.media, { node: nodeId }),
  ]
}
export async function openDocumentSession(nodeId: string) {
  rememberDialogContext(getCurrentInstance()?.appContext)
  void loadDocumentHeader()
  const node = await client.query(api.drive.nodes.get, { node: nodeId, expand: OPENING_EXPAND })
  if (node.content_doctype && node.content_docname)
    return openDriveDocumentSession(nodeId, { node })
  const { openFilePreviewSession } = await import('@/apps/drive/files/features/preview/session')
  return openFilePreviewSession(nodeId, node)
}

export { isDriveLocked, isDriveNodeLocked } from '@/apps/drive/client/unlock'

export {
  driveUploadProgress,
  type DriveUploadProgress,
} from '@/apps/drive/files/features/uploads/progress'

export const DriveUploadTracker = defineAsyncComponent(
  () => import('@/apps/drive/files/features/uploads/UploadTracker.vue'),
)

export const DriveUnlockScreen = defineAsyncComponent(
  () => import('@/apps/drive/files/features/UnlockScreen.vue'),
)

const loadDocumentHeader = () => import('@/apps/drive/files/features/document/DocumentHeader.vue')

export const DriveDocumentHeader = defineAsyncComponent(loadDocumentHeader)
export { default as DriveDocumentMenu } from '@/apps/drive/files/features/document/DocumentMenu.vue'

export { useSkeletonDelay as useDriveSkeletonDelay } from '@/apps/drive/files/features/listSkeleton'
export type { SkeletonCell as DriveSkeletonCell } from '@/apps/drive/files/features/listSkeleton'

export const DriveListSkeletonRows = defineAsyncComponent(
  () => import('@/apps/drive/files/features/ListSkeletonRows.vue'),
)

export { default as DriveDocumentHeaderSkeleton } from '@/apps/drive/files/features/document/DocumentHeaderSkeleton.vue'
export { openingLocation, opensFile } from '@/apps/drive/files/features/document/openingLocation'

export type { DocumentPanel } from '@/apps/drive/client/types'
export type { DocumentSaveState } from '@/apps/drive/files/features/document/header'
export { starAction } from '@/apps/drive/files/features/document/header'
export {
  imagesNotice,
  missingImages,
  restoreImages,
  type MissingImage,
  type VersionImage,
} from '@/apps/drive/files/features/side-panel/versions/versionImages'
export { default as DriveDocumentSidePanel } from '@/apps/drive/files/features/side-panel/DocumentSidePanel.vue'
export { default as DriveVersionShownBar } from '@/apps/drive/files/features/side-panel/versions/VersionShownBar.vue'
export { default as DriveDocumentStrip } from '@/apps/drive/files/features/DocumentStrip.vue'
export { showError } from '@/apps/drive/files/features/side-panel/versions/useDocumentPanel'
export { readStoredState } from '@/apps/drive/files/features/side-panel/versions/storedState'
export { fetchVersion } from '@/apps/drive/files/features/side-panel/versions/fetchVersion'
export { versionAuthor } from '@/apps/drive/files/features/side-panel/versions/versionAuthor'
export {
  askUntilConverted,
  type ConvertedState,
} from '@/apps/drive/files/features/side-panel/versions/askUntilConverted'
export { waitForFocusBack } from '@/apps/drive/files/features/focusBack'

export const filePreviewSurface = defineAsyncComponent(
  () => import('@/apps/drive/files/features/preview/FilePreviewSurface.vue'),
)

export interface DriveDialogs {
  move(node: string): Promise<DriveNodeSummary | undefined>
  copy(node: string): Promise<DriveNodeSummary | undefined>
  showDetails(node: string): Promise<void>
  share(node: string, known?: DriveNode): Promise<boolean>
  pickFile(options?: {
    title?: string
    action?: string
    doctypes?: readonly string[]
  }): Promise<DriveNodeSummary | undefined>
  pickFiles(options?: { title?: string; action?: string }): Promise<DriveNodeSummary[] | undefined>
}

export function useDriveDialogs(): DriveDialogs {
  const context = getCurrentInstance()?.appContext
  if (!context) throw new Error('useDriveDialogs() must be called in a component setup')
  preloadShareDialog()
  return {
    move: (node) =>
      presentDialog<DriveNodeSummary>(
        context,
        () => import('@/apps/drive/files/features/MoveNodeDialog.vue'),
        { node },
        'moved',
      ),
    copy: (node) =>
      presentDialog<DriveNodeSummary>(
        context,
        () => import('@/apps/drive/files/features/CopyNodeDialog.vue'),
        { node },
        'copied',
      ),
    showDetails: async (node) => {
      await presentDialog(context, () => import('@/apps/drive/files/features/NodeInfoDialog.vue'), {
        node,
      })
    },
    share: (node, known) => {
      const reads = readShare(node, known ?? null)
      return import('@/apps/drive/files/features/share/present').then((share) =>
        share.presentShareDialog(node, context, known, reads),
      )
    },
    pickFile: (options = {}) =>
      presentDialog<DriveNodeSummary>(
        context,
        () => import('@/apps/drive/files/features/FilePicker.vue'),
        options,
        'choose',
      ),
    pickFiles: (options = {}) =>
      presentDialog<DriveNodeSummary[]>(
        context,
        () => import('@/apps/drive/files/features/FilesPicker.vue'),
        options,
        'picked',
      ),
  }
}
