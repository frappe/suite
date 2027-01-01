// Generated from src/apps/drive/client/contract.json. Do not edit.
import { operationsOf } from '@/platform/transport/operations'

const { query, page, mutation } = operationsOf(
  'drive',
  '/api/suite/drive/',
  () => import('./validators'),
)

export type AccessShape = {
  role?: number
  via_link?: string | null
  own_role?: number
  source_node?: string | null
  source_principal?: string | null
  can_manage?: boolean
}

export type AudienceShape = { kind: 'public' | 'organization' | 'link' | 'people'; people: number }

export type BreadcrumbShape = { name: string; title: string; kind: string; role: number }

export type Person = {
  id: string
  full_name: string
  user_image: string | null
  email: string | null
  is_guest: boolean
}

export type PreviewShape = { url: string; expires: number }

export type BatchPatch = {
  title?: string
  parent_node?: string
  expect_parent_node?: string
  state?: 'Active' | 'Trashed'
  content_modified?: string
}

export type BatchFailure = { node: string; type: string; message: string }

export type AccessChangeShape = {
  principal: string
  role_before: number
  role_after: number
  person?: Person
}

export type MoverAccessShape = {
  role_before: number
  role_after: number
  gains: boolean
  loses: boolean
}

export type NodeShape = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  trashed_at: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: Person
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: AccessShape
  audience?: AudienceShape
  breadcrumbs?: Array<BreadcrumbShape>
  contents_size?: number
  preview?: PreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type MediaItem = {
  node: string
  title: string
  mime: string | null
  size: number
  url: string
  expires: number
}

export type ChunkedUpload = { upload_id: string; mode: 'chunked' }

export type DirectUpload = {
  upload_id: string
  mode: 'direct'
  url: string
  fields: { [key: string]: string }
}

export type ActivityShape = {
  name: string
  node: string
  action:
    | 'create'
    | 'rename'
    | 'move'
    | 'edit'
    | 'comment'
    | 'trash'
    | 'restore'
    | 'delete'
    | 'share_add'
    | 'share_edit'
    | 'share_remove'
  actor: string
  at: string | null
  via_link: string | null
  client: string | null
  agent: AgentShape | null
  detail: { [key: string]: unknown }
}

export type AgentShape = { via: string; name: string | null }

export type ExplainRowShape = {
  node: string
  depth: number
  principal: string
  role: number
  expires_on: string | null
  pass: number
  held: boolean
  winner: boolean
}

export type ExplainShape = { role: number; source: string; rows: Array<ExplainRowShape> }

export type GrantShape = {
  name: string
  node: string
  principal: string
  role: number
  person?: Person
  expires_on: string | null
  has_password: boolean
  sent_to: string | null
  url?: string
}

export type InheritedGrantShape = {
  grant: GrantShape | RedactedGrantShape
  redacted: boolean
  source_node: string
  source_title: string
}

export type PrincipalAccessShape = {
  principal: string
  role: number
  source_principal: string | null
  source_node: string | null
  source_title: string | null
}

export type RedactedGrantShape = {
  node: string
  principal: '$LINK'
  role: number
  expires_on: string | null
  has_password: boolean
}

export type ArchivedRootShape = {
  root: string
  user: string | null
  used_bytes: number
  quota_bytes: number
}

export type VersionShape = {
  name: string
  node: string
  seq: number
  kind: string
  label: string | null
  pinned: number
  actor: string
  agent: AgentShape | null
  person: Person
  deleted_author: string | null
  size: number
  creation: string | null
}

export type CommentShape = {
  name: string
  thread: string
  node: string
  content: string
  author: string
  author_name: string | null
  agent: AgentShape | null
  person?: Person
  mentions: Array<string>
  creation: string | null
  modified: string | null
}

export type ThreadShape = {
  name: string
  node: string
  anchor: string
  resolved: boolean
  resolved_by: string | null
  resolved_at: string | null
  creation: string | null
  comments: Array<CommentShape>
}

export type DownloadNotificationShape = {
  name: string
  read: number
  creation: string | null
  download: DownloadShape
}

export type DownloadShape = {
  name: string
  title: string
  status: 'Preparing' | 'Ready' | 'Failed' | 'Expired'
  delivery: 'Inbox' | 'Page'
  size: number | null
  expires_at: string | null
  error: string | null
  url: string | null
}

export type InboxMessage = {
  subject: string
  detail: string | null
  url: string | null
  names: Array<string>
  actor: Person | null
  app: 'calendar' | null
}

export type MessageNotificationShape = {
  name: string
  read: number
  creation: string | null
  message: InboxMessage
}

export type NotificationShape = {
  name: string
  read: number
  creation: string | null
  activity: ActivityShape
  node_title: string
  node_kind: string
  node_mime: string | null
  node_content_doctype: string | null
  actor: Person
}

export type RootLocation = { node: string; title: string }

export type LargestNode = {
  node: string
  title: string
  size: number
  mime: string | null
  kind: 'file' | 'document'
  type: string
}

export type TypeBytes = { type: string; bytes: number }

export type AdminSiteSettings = {
  is_admin: boolean
  preview_size: number
  webdav_enabled: boolean
  webdav_allowed_methods: string
  default_personal_quota: number
  shared_quota: number
}

export type SiteSettings = { is_admin: boolean; preview_size: number }

export type WebdavConnection = {
  globally_enabled: boolean
  is_admin: boolean
  server_url: string
  username: string
  enabled_for_user: boolean
  two_factor_blocked: boolean
  api_key: string | null
}

export type WebdavHidden = Record<string, never>

export type WebdavOff = { globally_enabled: boolean; is_admin: boolean }

export type NodeCreateCreateFolderInput = { kind: 'folder'; parent_node: string; title: string }

export type NodeCreateCreateFolderOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  trashed_at: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: Person
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: AccessShape
  audience?: AudienceShape
  breadcrumbs?: Array<BreadcrumbShape>
  contents_size?: number
  preview?: PreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type NodeCreateCreateFileInput = {
  kind: 'file'
  parent_node: string
  title: string
  blob: string
  size: number
  mime: string
  content_modified?: string
}

export type NodeCreateCreateFileOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  trashed_at: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: Person
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: AccessShape
  audience?: AudienceShape
  breadcrumbs?: Array<BreadcrumbShape>
  contents_size?: number
  preview?: PreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type NodeCreateCreateLinkInput = {
  kind: 'link'
  parent_node: string
  title: string
  url: string
}

export type NodeCreateCreateLinkOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  trashed_at: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: Person
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: AccessShape
  audience?: AudienceShape
  breadcrumbs?: Array<BreadcrumbShape>
  contents_size?: number
  preview?: PreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type NodeCreateCreateDocumentInput = {
  kind: 'document'
  parent_node: string
  title: string
  content_doctype: string
  from_node?: string
  is_template?: boolean
  deduplicate_title?: boolean
}

export type NodeCreateCreateDocumentOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  trashed_at: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: Person
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: AccessShape
  audience?: AudienceShape
  breadcrumbs?: Array<BreadcrumbShape>
  contents_size?: number
  preview?: PreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type NodeBatchInput = { nodes: Array<string>; patch: BatchPatch }

export type NodeBatchOutput = { ok: Array<string>; failed: Array<BatchFailure> }

export type NodeBatchPurgeInput = { nodes: Array<string> }

export type NodeBatchPurgeOutput = { ok: Array<string>; failed: Array<BatchFailure> }

export type NodeGetInput = { expand?: string; node: string }

export type NodeGetOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  trashed_at: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: Person
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: AccessShape
  audience?: AudienceShape
  breadcrumbs?: Array<BreadcrumbShape>
  contents_size?: number
  preview?: PreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type NodePatchRenameInput = { title: string; node: string }

export type NodePatchRenameOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  trashed_at: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: Person
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: AccessShape
  audience?: AudienceShape
  breadcrumbs?: Array<BreadcrumbShape>
  contents_size?: number
  preview?: PreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type NodePatchMoveInput = { parent_node: string; expect_parent_node?: string; node: string }

export type NodePatchMoveOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  trashed_at: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: Person
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: AccessShape
  audience?: AudienceShape
  breadcrumbs?: Array<BreadcrumbShape>
  contents_size?: number
  preview?: PreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type NodePatchTrashInput = { state: 'Trashed'; node: string }

export type NodePatchTrashOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  trashed_at: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: Person
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: AccessShape
  audience?: AudienceShape
  breadcrumbs?: Array<BreadcrumbShape>
  contents_size?: number
  preview?: PreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type NodePatchRestoreInput = { state: 'Active'; parent_node?: string; node: string }

export type NodePatchRestoreOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  trashed_at: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: Person
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: AccessShape
  audience?: AudienceShape
  breadcrumbs?: Array<BreadcrumbShape>
  contents_size?: number
  preview?: PreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type NodePatchStampInput = { content_modified: string; node: string }

export type NodePatchStampOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  trashed_at: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: Person
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: AccessShape
  audience?: AudienceShape
  breadcrumbs?: Array<BreadcrumbShape>
  contents_size?: number
  preview?: PreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type NodeMovePreviewInput = { parent_node: string; node: string }

export type NodeMovePreviewOutput = {
  gains: Array<AccessChangeShape>
  losses: Array<AccessChangeShape>
  mover: MoverAccessShape
  new_owner: Person | null
  changes_closed_items: boolean
  can_move_back: boolean
}

export type NodePurgeInput = { node: string }

export type NodePurgeOutput = { count: number }

export type NodeChildrenInput = {
  limit?: number
  cursor?: string
  order_by?: string
  ascending?: boolean
  type?: string
  expand?: string
  node: string
}

export type NodeChildrenOutput = { rows: Array<NodeShape>; next_cursor: string | null }

export type NodeCopyInput = { parent_node: string; title?: string; node: string }

export type NodeCopyOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  trashed_at: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: Person
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: AccessShape
  audience?: AudienceShape
  breadcrumbs?: Array<BreadcrumbShape>
  contents_size?: number
  preview?: PreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type NodePutContentInput = {
  upload_id: string
  checksum?: string
  content_modified?: string
  node: string
}

export type NodePutContentOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  trashed_at: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: Person
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: AccessShape
  audience?: AudienceShape
  breadcrumbs?: Array<BreadcrumbShape>
  contents_size?: number
  preview?: PreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type NodeContentUrlInput = { download?: boolean; node: string }

export type NodeContentUrlOutput = { url: string; expires: number }

export type NodeGetContentInput = { format?: string; download?: boolean; node: string }

export type NodeGetContentOutput = Blob

export type NodeMediaInput = { node: string }

export type NodeMediaOutput = { media: Array<MediaItem> }

export type NodePreviewInput = { image: string; mime: string; node: string }

export type NodePreviewOutput = { preview: PreviewShape | null }

export type UploadCreateInput = {
  parent_node: string
  filename: string
  size: number
  mime?: string
  replaces?: string
}

export type UploadCreateOutput = ChunkedUpload | DirectUpload

export type UploadChunkInput = { offset: number; upload_id: string; chunk: unknown } & {
  chunk: Blob
}

export type UploadChunkOutput = { upload_id: string; received: number }

export type UploadFinishInput = {
  parent_node?: string
  title?: string
  replaces?: string
  checksum?: string
  content_modified?: string
  upload_id: string
}

export type UploadFinishOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  trashed_at: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: Person
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: AccessShape
  audience?: AudienceShape
  breadcrumbs?: Array<BreadcrumbShape>
  contents_size?: number
  preview?: PreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type UploadFromFileInput = { parent_node: string; file: string }

export type UploadFromFileOutput = {
  name: string
  title: string
  kind: string
  parent_node: string | null
  root: string
  state: string
  trash_root: string | null
  trashed_at: string | null
  size: number
  mime: string | null
  url: string | null
  content_doctype: string | null
  content_docname: string | null
  is_template: number
  owner: Person
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: AccessShape
  audience?: AudienceShape
  breadcrumbs?: Array<BreadcrumbShape>
  contents_size?: number
  preview?: PreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type NodeActivityInput = { limit?: number; cursor?: string; node: string }

export type NodeActivityOutput = { rows: Array<ActivityShape>; next_cursor: string | null }

export type NodeVisitInput = { node: string }

export type NodeVisitOutput = { count: number }

export type NodePutFavouriteInput = { node: string }

export type NodePutFavouriteOutput = { count: number }

export type NodeDeleteFavouriteInput = { node: string }

export type NodeDeleteFavouriteOutput = { count: number }

export type NodeGrantsInput = { inherited?: boolean; principal?: string; node: string }

export type NodeGrantsOutput = {
  grants: Array<GrantShape>
  owner: Person | null
  inherited?: Array<InheritedGrantShape>
  access?: Array<PrincipalAccessShape>
  explain?: ExplainShape
}

export type NodePutGrantInput = {
  role: number
  expires_on?: string | null
  password?: string | null
  send_to?: string
  notify?: boolean
  node: string
  principal: string
}

export type NodePutGrantOutput = {
  name: string
  node: string
  principal: string
  role: number
  person?: Person
  expires_on: string | null
  has_password: boolean
  sent_to: string | null
  url?: string
}

export type NodeDeleteGrantInput = { below?: boolean; node: string; principal: string }

export type NodeDeleteGrantOutput = { count: number }

export type GrantPatchInput = {
  role: number
  expires_on?: string | null
  password?: string | null
  grant: string
}

export type GrantPatchOutput = {
  name: string
  node: string
  principal: string
  role: number
  person?: Person
  expires_on: string | null
  has_password: boolean
  sent_to: string | null
  url?: string
}

export type GrantDeleteInput = { grant: string }

export type GrantDeleteOutput = { count: number }

export type GrantRotateInput = { grant: string }

export type GrantRotateOutput = {
  name: string
  node: string
  principal: string
  role: number
  person?: Person
  expires_on: string | null
  has_password: boolean
  sent_to: string | null
  url?: string
}

export type LinkUnlockInput = { token: string; password: string }

export type LinkUnlockOutput = { ticket: string; expires: number }

export type ViewClearRecentsInput = { nodes?: Array<string> }

export type ViewClearRecentsOutput = { count: number }

export type ViewListInput = {
  limit?: number
  cursor?: string
  root?: string
  content_doctype?: string
  term?: string
  type?: string
  expand?: string
  view: string
}

export type ViewListOutput = {
  rows: Array<NodeShape | ArchivedRootShape>
  next_cursor: string | null
}

export type NodeVersionsInput = { limit?: number; cursor?: string; node: string }

export type NodeVersionsOutput = { rows: Array<VersionShape>; next_cursor: string | null }

export type NodeVersionCreateInput = {
  kind?: 'auto' | 'named' | 'milestone'
  label?: string
  node: string
}

export type NodeVersionCreateOutput = {
  name: string
  node: string
  seq: number
  kind: string
  label: string | null
  pinned: number
  actor: string
  agent: AgentShape | null
  person: Person
  deleted_author: string | null
  size: number
  creation: string | null
}

export type NodeVersionPatchInput = { label?: string; pinned?: boolean; node: string; seq: string }

export type NodeVersionPatchOutput = {
  name: string
  node: string
  seq: number
  kind: string
  label: string | null
  pinned: number
  actor: string
  agent: AgentShape | null
  person: Person
  deleted_author: string | null
  size: number
  creation: string | null
}

export type NodeVersionDeleteInput = { node: string; seq: string }

export type NodeVersionDeleteOutput = { count: number }

export type NodeVersionContentInput = { node: string; seq: string }

export type NodeVersionContentOutput = Blob

export type NodeVersionRestoreInput = { node: string; seq: string }

export type NodeVersionRestoreOutput = VersionShape | null

export type NodeThreadsInput = { resolved?: boolean; node: string }

export type NodeThreadsOutput = { threads: Array<ThreadShape> }

export type NodeThreadCreateInput = {
  anchor: string
  text: string
  author_name?: string
  client_id?: string
  node: string
}

export type NodeThreadCreateOutput = {
  name: string
  node: string
  anchor: string
  resolved: boolean
  resolved_by: string | null
  resolved_at: string | null
  creation: string | null
  comments: Array<CommentShape>
}

export type NodeThreadsReanchorInput = { anchors: { [key: string]: string }; node: string }

export type NodeThreadsReanchorOutput = { threads: Array<ThreadShape> }

export type ThreadPatchInput = { resolved: boolean; thread: string }

export type ThreadPatchOutput = {
  name: string
  node: string
  anchor: string
  resolved: boolean
  resolved_by: string | null
  resolved_at: string | null
  creation: string | null
  comments: Array<CommentShape>
}

export type ThreadCommentCreateInput = {
  text: string
  author_name?: string
  client_id?: string
  thread: string
}

export type ThreadCommentCreateOutput = {
  name: string
  thread: string
  node: string
  content: string
  author: string
  author_name: string | null
  agent: AgentShape | null
  person?: Person
  mentions: Array<string>
  creation: string | null
  modified: string | null
}

export type CommentPatchInput = { text: string; comment: string }

export type CommentPatchOutput = {
  name: string
  thread: string
  node: string
  content: string
  author: string
  author_name: string | null
  agent: AgentShape | null
  person?: Person
  mentions: Array<string>
  creation: string | null
  modified: string | null
}

export type CommentDeleteInput = { comment: string }

export type CommentDeleteOutput = { count: number }

export type NotificationsListInput = { limit?: number; cursor?: string; unread?: boolean }

export type NotificationsListOutput = {
  rows: Array<NotificationShape | DownloadNotificationShape | MessageNotificationShape>
  next_cursor: string | null
}

export type NotificationsUnreadCountInput = Record<string, never>

export type NotificationsUnreadCountOutput = { unread: number }

export type NotificationsReadNotificationNamesInput = { notifications: Array<string> }

export type NotificationsReadNotificationNamesOutput = { count: number }

export type NotificationsReadAllNotificationsInput = { all: true }

export type NotificationsReadAllNotificationsOutput = { count: number }

export type DownloadStartInput = { nodes: Array<string> }

export type DownloadStartOutput = {
  name: string
  title: string
  status: 'Preparing' | 'Ready' | 'Failed' | 'Expired'
  delivery: 'Inbox' | 'Page'
  size: number | null
  expires_at: string | null
  error: string | null
  url: string | null
}

export type DownloadGetInput = { download: string }

export type DownloadGetOutput = {
  name: string
  title: string
  status: 'Preparing' | 'Ready' | 'Failed' | 'Expired'
  delivery: 'Inbox' | 'Page'
  size: number | null
  expires_at: string | null
  error: string | null
  url: string | null
}

export type DownloadContentInput = { download: string }

export type DownloadContentOutput = Blob

export type RootsDiscoverInput = Record<string, never>

export type RootsDiscoverOutput = {
  personal: RootLocation | null
  organization: RootLocation | null
}

export type RootUsageInput = { expand?: 'breakdown'; root: string }

export type RootUsageOutput = {
  used_bytes: number
  reserved_bytes: number
  quota_bytes: number | null
  effective_quota: number
  by_type?: Array<TypeBytes>
  largest?: Array<LargestNode>
}

export type RootPatchRootQuotaInput = { quota_bytes: number; root: string }

export type RootPatchRootQuotaOutput = {
  name: string
  node: string
  kind: string
  user: string | null
  state: string
  quota_bytes: number
  used_bytes: number
  title: string
}

export type RootPatchRootArchiveInput = { state: 'Archived'; root: string }

export type RootPatchRootArchiveOutput = {
  name: string
  node: string
  kind: string
  user: string | null
  state: string
  quota_bytes: number
  used_bytes: number
  title: string
}

export type RootPurgeInput = { root: string }

export type RootPurgeOutput = { count: number }

export type RootEmptyTrashInput = { root: string }

export type RootEmptyTrashOutput = { count: number }

export type SettingsGetInput = Record<string, never>

export type SettingsGetOutput = {
  webdav_enabled: boolean
  writer_settings: { [key: string]: unknown }
}

export type SettingsPatchInput = { webdav_enabled: boolean }

export type SettingsPatchOutput = {
  webdav_enabled: boolean
  writer_settings: { [key: string]: unknown }
}

export type SiteSettingsGetInput = Record<string, never>

export type SiteSettingsGetOutput = SiteSettings | AdminSiteSettings

export type SiteSettingsPatchInput = { webdav_enabled: boolean }

export type SiteSettingsPatchOutput = {
  is_admin: boolean
  preview_size: number
  webdav_enabled: boolean
  webdav_allowed_methods: string
  default_personal_quota: number
  shared_quota: number
}

export type WebdavGetInput = Record<string, never>

export type WebdavGetOutput = WebdavHidden | WebdavOff | WebdavConnection

export const api = {
  nodes: {
    createFolder: mutation<
      NodeCreateCreateFolderInput,
      NodeCreateCreateFolderOutput,
      'DriveForbidden' | 'DriveConflict' | 'DriveOverQuota'
    >('node_create.create_folder', 'nodes.createFolder', 'POST', 'nodes', {
      entity: { tag: 'DriveNode', id: 'name', version: 'modified' },
    }),
    createFile: mutation<
      NodeCreateCreateFileInput,
      NodeCreateCreateFileOutput,
      'DriveForbidden' | 'DriveConflict' | 'DriveOverQuota'
    >('node_create.create_file', 'nodes.createFile', 'POST', 'nodes', {
      entity: { tag: 'DriveNode', id: 'name', version: 'modified' },
    }),
    createLink: mutation<
      NodeCreateCreateLinkInput,
      NodeCreateCreateLinkOutput,
      'DriveForbidden' | 'DriveConflict' | 'DriveOverQuota'
    >('node_create.create_link', 'nodes.createLink', 'POST', 'nodes', {
      entity: { tag: 'DriveNode', id: 'name', version: 'modified' },
    }),
    createDocument: mutation<
      NodeCreateCreateDocumentInput,
      NodeCreateCreateDocumentOutput,
      'DriveForbidden' | 'DriveConflict' | 'DriveOverQuota'
    >('node_create.create_document', 'nodes.createDocument', 'POST', 'nodes', {
      entity: { tag: 'DriveNode', id: 'name', version: 'modified' },
    }),
    batch: mutation<NodeBatchInput, NodeBatchOutput>(
      'node_batch',
      'nodes.batch',
      'POST',
      'nodes/batch',
    ),
    purgeBatch: mutation<NodeBatchPurgeInput, NodeBatchPurgeOutput>(
      'node_batch_purge',
      'nodes.purgeBatch',
      'POST',
      'nodes/batch/purge',
    ),
    get: query<NodeGetInput, NodeGetOutput, 'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired'>(
      'node_get',
      'nodes.get',
      'GET',
      'nodes/{node}',
      { entity: { tag: 'DriveNode', id: 'name', version: 'modified' } },
    ),
    rename: mutation<
      NodePatchRenameInput,
      NodePatchRenameOutput,
      | 'DriveNotFound'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'DriveForbidden'
      | 'DriveConflict'
      | 'DriveMoved'
      | 'DriveRestoreDestinationRequired'
      | 'DriveOverQuota'
    >('node_patch.rename', 'nodes.rename', 'PATCH', 'nodes/{node}', {
      entity: { tag: 'DriveNode', id: 'name', version: 'modified' },
    }),
    move: mutation<
      NodePatchMoveInput,
      NodePatchMoveOutput,
      | 'DriveNotFound'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'DriveForbidden'
      | 'DriveConflict'
      | 'DriveMoved'
      | 'DriveRestoreDestinationRequired'
      | 'DriveOverQuota'
    >('node_patch.move', 'nodes.move', 'PATCH', 'nodes/{node}', {
      entity: { tag: 'DriveNode', id: 'name', version: 'modified' },
    }),
    trash: mutation<
      NodePatchTrashInput,
      NodePatchTrashOutput,
      | 'DriveNotFound'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'DriveForbidden'
      | 'DriveConflict'
      | 'DriveMoved'
      | 'DriveRestoreDestinationRequired'
      | 'DriveOverQuota'
    >('node_patch.trash', 'nodes.trash', 'PATCH', 'nodes/{node}', {
      entity: { tag: 'DriveNode', id: 'name', version: 'modified' },
    }),
    restore: mutation<
      NodePatchRestoreInput,
      NodePatchRestoreOutput,
      | 'DriveNotFound'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'DriveForbidden'
      | 'DriveConflict'
      | 'DriveMoved'
      | 'DriveRestoreDestinationRequired'
      | 'DriveOverQuota'
    >('node_patch.restore', 'nodes.restore', 'PATCH', 'nodes/{node}', {
      entity: { tag: 'DriveNode', id: 'name', version: 'modified' },
    }),
    stamp: mutation<
      NodePatchStampInput,
      NodePatchStampOutput,
      | 'DriveNotFound'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'DriveForbidden'
      | 'DriveConflict'
      | 'DriveMoved'
      | 'DriveRestoreDestinationRequired'
      | 'DriveOverQuota'
    >('node_patch.stamp', 'nodes.stamp', 'PATCH', 'nodes/{node}', {
      entity: { tag: 'DriveNode', id: 'name', version: 'modified' },
    }),
    previewMove: query<
      NodeMovePreviewInput,
      NodeMovePreviewOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden'
    >('node_move_preview', 'nodes.previewMove', 'GET', 'nodes/{node}/move-preview'),
    purge: mutation<
      NodePurgeInput,
      NodePurgeOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden' | 'DriveConflict'
    >('node_purge', 'nodes.purge', 'DELETE', 'nodes/{node}'),
    children: page<
      NodeChildrenInput,
      NodeChildrenOutput,
      NodeChildrenOutput['rows'][number],
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveConflict'
    >(
      { cursor: 'cursor', rows: 'rows', next: 'next_cursor' },
      'node_children',
      'nodes.children',
      'GET',
      'nodes/{node}/children',
      { entity: { tag: 'DriveNode', id: 'name', version: 'modified' } },
    ),
    copy: mutation<
      NodeCopyInput,
      NodeCopyOutput,
      | 'DriveNotFound'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'DriveForbidden'
      | 'DriveConflict'
      | 'DriveOverQuota'
    >('node_copy', 'nodes.copy', 'POST', 'nodes/{node}/copy', {
      entity: { tag: 'DriveNode', id: 'name', version: 'modified' },
    }),
    replaceContent: mutation<
      NodePutContentInput,
      NodePutContentOutput,
      | 'DriveNotFound'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'DriveForbidden'
      | 'DriveConflict'
      | 'DriveOverQuota'
      | 'DriveFileTooLarge'
    >('node_put_content', 'nodes.replaceContent', 'PUT', 'nodes/{node}/content', {
      entity: { tag: 'DriveNode', id: 'name', version: 'modified' },
    }),
    contentUrl: query<
      NodeContentUrlInput,
      NodeContentUrlOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden' | 'DriveConflict'
    >('node_content_url', 'nodes.contentUrl', 'GET', 'nodes/{node}/content-url'),
    download: query<
      NodeGetContentInput,
      NodeGetContentOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden' | 'DriveConflict'
    >('node_get_content', 'nodes.download', 'GET', 'nodes/{node}/content', { bytes: true }),
    media: query<
      NodeMediaInput,
      NodeMediaOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveConflict'
    >('node_media', 'nodes.media', 'GET', 'nodes/{node}/media'),
    setPreview: mutation<
      NodePreviewInput,
      NodePreviewOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden'
    >('node_preview', 'nodes.setPreview', 'POST', 'nodes/{node}/preview'),
    activity: page<
      NodeActivityInput,
      NodeActivityOutput,
      NodeActivityOutput['rows'][number],
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden' | 'DriveConflict'
    >(
      { cursor: 'cursor', rows: 'rows', next: 'next_cursor' },
      'node_activity',
      'nodes.activity',
      'GET',
      'nodes/{node}/activity',
    ),
    visit: mutation<
      NodeVisitInput,
      NodeVisitOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveConflict'
    >('node_visit', 'nodes.visit', 'POST', 'nodes/{node}/visit'),
    star: mutation<
      NodePutFavouriteInput,
      NodePutFavouriteOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden'
    >('node_put_favourite', 'nodes.star', 'PUT', 'nodes/{node}/favourite'),
    unstar: mutation<
      NodeDeleteFavouriteInput,
      NodeDeleteFavouriteOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired'
    >('node_delete_favourite', 'nodes.unstar', 'DELETE', 'nodes/{node}/favourite'),
  },
  uploads: {
    create: mutation<
      UploadCreateInput,
      UploadCreateOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveConflict' | 'DriveOverQuota' | 'DriveFileTooLarge'
    >('upload_create', 'uploads.create', 'POST', 'uploads'),
    chunk: mutation<
      UploadChunkInput,
      UploadChunkOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveConflict' | 'DriveFileTooLarge'
    >('upload_chunk', 'uploads.chunk', 'PUT', 'uploads/{upload_id}/chunk', { body: 'chunk' }),
    finish: mutation<
      UploadFinishInput,
      UploadFinishOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveConflict' | 'DriveOverQuota' | 'DriveFileTooLarge'
    >('upload_finish', 'uploads.finish', 'POST', 'uploads/{upload_id}/finish', {
      entity: { tag: 'DriveNode', id: 'name', version: 'modified' },
    }),
    fromFile: mutation<
      UploadFromFileInput,
      UploadFromFileOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveConflict' | 'DriveOverQuota'
    >('upload_from_file', 'uploads.fromFile', 'POST', 'uploads/from-file', {
      entity: { tag: 'DriveNode', id: 'name', version: 'modified' },
    }),
  },
  grants: {
    list: query<
      NodeGrantsInput,
      NodeGrantsOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden'
    >('node_grants', 'grants.list', 'GET', 'nodes/{node}/grants'),
    put: mutation<
      NodePutGrantInput,
      NodePutGrantOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden'
    >('node_put_grant', 'grants.put', 'PUT', 'nodes/{node}/grants/{principal:path}'),
    remove: mutation<
      NodeDeleteGrantInput,
      NodeDeleteGrantOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden'
    >('node_delete_grant', 'grants.remove', 'DELETE', 'nodes/{node}/grants/{principal:path}'),
    update: mutation<GrantPatchInput, GrantPatchOutput, 'DriveNotFound' | 'DriveForbidden'>(
      'grant_patch',
      'grants.update',
      'PATCH',
      'grants/{grant}',
    ),
    delete: mutation<GrantDeleteInput, GrantDeleteOutput, 'DriveNotFound' | 'DriveForbidden'>(
      'grant_delete',
      'grants.delete',
      'DELETE',
      'grants/{grant}',
    ),
    rotate: mutation<GrantRotateInput, GrantRotateOutput, 'DriveNotFound' | 'DriveForbidden'>(
      'grant_rotate',
      'grants.rotate',
      'POST',
      'grants/{grant}/rotate',
    ),
  },
  links: {
    unlock: mutation<
      LinkUnlockInput,
      LinkUnlockOutput,
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'RateLimitExceededError'
    >('link_unlock', 'links.unlock', 'POST', 'links/unlock'),
  },
  views: {
    clearRecent: mutation<ViewClearRecentsInput, ViewClearRecentsOutput>(
      'view_clear_recents',
      'views.clearRecent',
      'DELETE',
      'views/recents',
    ),
    list: page<
      ViewListInput,
      ViewListOutput,
      ViewListOutput['rows'][number],
      'DriveNotFound' | 'DriveForbidden'
    >(
      { cursor: 'cursor', rows: 'rows', next: 'next_cursor' },
      'view_list',
      'views.list',
      'GET',
      'views/{view}',
      { entity: { tag: 'DriveNode', id: 'name', version: 'modified' } },
    ),
  },
  versions: {
    list: page<
      NodeVersionsInput,
      NodeVersionsOutput,
      NodeVersionsOutput['rows'][number],
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveConflict'
    >(
      { cursor: 'cursor', rows: 'rows', next: 'next_cursor' },
      'node_versions',
      'versions.list',
      'GET',
      'nodes/{node}/versions',
    ),
    create: mutation<
      NodeVersionCreateInput,
      NodeVersionCreateOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden' | 'DriveConflict'
    >('node_version_create', 'versions.create', 'POST', 'nodes/{node}/versions'),
    update: mutation<
      NodeVersionPatchInput,
      NodeVersionPatchOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden' | 'DriveConflict'
    >('node_version_patch', 'versions.update', 'PATCH', 'nodes/{node}/versions/{seq}'),
    delete: mutation<
      NodeVersionDeleteInput,
      NodeVersionDeleteOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden' | 'DriveConflict'
    >('node_version_delete', 'versions.delete', 'DELETE', 'nodes/{node}/versions/{seq}'),
    download: query<
      NodeVersionContentInput,
      NodeVersionContentOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveConflict'
    >('node_version_content', 'versions.download', 'GET', 'nodes/{node}/versions/{seq}/content', {
      bytes: true,
    }),
    restore: mutation<
      NodeVersionRestoreInput,
      NodeVersionRestoreOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden' | 'DriveConflict'
    >('node_version_restore', 'versions.restore', 'POST', 'nodes/{node}/versions/{seq}/restore'),
  },
  threads: {
    list: query<
      NodeThreadsInput,
      NodeThreadsOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveConflict'
    >('node_threads', 'threads.list', 'GET', 'nodes/{node}/threads'),
    create: mutation<
      NodeThreadCreateInput,
      NodeThreadCreateOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden' | 'DriveConflict'
    >('node_thread_create', 'threads.create', 'POST', 'nodes/{node}/threads'),
    reanchor: mutation<
      NodeThreadsReanchorInput,
      NodeThreadsReanchorOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveForbidden' | 'DriveConflict'
    >('node_threads_reanchor', 'threads.reanchor', 'PATCH', 'nodes/{node}/threads'),
    resolve: mutation<
      ThreadPatchInput,
      ThreadPatchOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveConflict'
    >('thread_patch', 'threads.resolve', 'PATCH', 'threads/{thread}'),
  },
  comments: {
    create: mutation<
      ThreadCommentCreateInput,
      ThreadCommentCreateOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveConflict'
    >('thread_comment_create', 'comments.create', 'POST', 'threads/{thread}/comments'),
    update: mutation<
      CommentPatchInput,
      CommentPatchOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveConflict'
    >('comment_patch', 'comments.update', 'PATCH', 'comments/{comment}'),
    delete: mutation<
      CommentDeleteInput,
      CommentDeleteOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveConflict'
    >('comment_delete', 'comments.delete', 'DELETE', 'comments/{comment}'),
  },
  notifications: {
    list: page<
      NotificationsListInput,
      NotificationsListOutput,
      NotificationsListOutput['rows'][number]
    >(
      { cursor: 'cursor', rows: 'rows', next: 'next_cursor' },
      'notifications_list',
      'notifications.list',
      'GET',
      'notifications',
    ),
    unreadCount: query<NotificationsUnreadCountInput, NotificationsUnreadCountOutput>(
      'notifications_unread_count',
      'notifications.unreadCount',
      'GET',
      'notifications/unread-count',
    ),
    markRead: mutation<
      NotificationsReadNotificationNamesInput,
      NotificationsReadNotificationNamesOutput
    >(
      'notifications_read.notification_names',
      'notifications.markRead',
      'POST',
      'notifications/read',
    ),
    markAllRead: mutation<
      NotificationsReadAllNotificationsInput,
      NotificationsReadAllNotificationsOutput
    >(
      'notifications_read.all_notifications',
      'notifications.markAllRead',
      'POST',
      'notifications/read',
    ),
  },
  downloads: {
    start: mutation<
      DownloadStartInput,
      DownloadStartOutput,
      'DriveNotFound' | 'DriveLocked' | 'DriveLinkExpired' | 'DriveConflict'
    >('download_start', 'downloads.start', 'POST', 'downloads'),
    get: query<DownloadGetInput, DownloadGetOutput, 'DriveNotFound'>(
      'download_get',
      'downloads.get',
      'GET',
      'downloads/{download}',
    ),
    content: query<DownloadContentInput, DownloadContentOutput, 'DriveNotFound'>(
      'download_content',
      'downloads.content',
      'GET',
      'downloads/{download}/content',
      { bytes: true },
    ),
  },
  roots: {
    list: query<RootsDiscoverInput, RootsDiscoverOutput>(
      'roots_discover',
      'roots.list',
      'GET',
      'roots',
    ),
    usage: query<RootUsageInput, RootUsageOutput, 'DriveNotFound' | 'DriveForbidden'>(
      'root_usage',
      'roots.usage',
      'GET',
      'roots/{root}/usage',
    ),
    setQuota: mutation<
      RootPatchRootQuotaInput,
      RootPatchRootQuotaOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveConflict'
    >('root_patch.root_quota', 'roots.setQuota', 'PATCH', 'roots/{root}'),
    archive: mutation<
      RootPatchRootArchiveInput,
      RootPatchRootArchiveOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveConflict'
    >('root_patch.root_archive', 'roots.archive', 'PATCH', 'roots/{root}'),
    purge: mutation<
      RootPurgeInput,
      RootPurgeOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveConflict'
    >('root_purge', 'roots.purge', 'DELETE', 'roots/{root}'),
    emptyTrash: mutation<
      RootEmptyTrashInput,
      RootEmptyTrashOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveConflict'
    >('root_empty_trash', 'roots.emptyTrash', 'POST', 'roots/{root}/trash/empty'),
  },
  settings: {
    get: query<SettingsGetInput, SettingsGetOutput>(
      'settings_get',
      'settings.get',
      'GET',
      'settings',
    ),
    update: mutation<SettingsPatchInput, SettingsPatchOutput>(
      'settings_patch',
      'settings.update',
      'PATCH',
      'settings',
    ),
  },
  siteSettings: {
    get: query<SiteSettingsGetInput, SiteSettingsGetOutput>(
      'site_settings_get',
      'siteSettings.get',
      'GET',
      'site-settings',
    ),
    update: mutation<SiteSettingsPatchInput, SiteSettingsPatchOutput, 'DriveForbidden'>(
      'site_settings_patch',
      'siteSettings.update',
      'PATCH',
      'site-settings',
    ),
  },
  webdav: {
    get: query<WebdavGetInput, WebdavGetOutput>('webdav_get', 'webdav.get', 'GET', 'webdav'),
  },
} as const
