export const DRIVE_NODE_TAG = 'DriveNode'

export type DriveListingType =
  'folder' | 'document' | 'spreadsheet' | 'presentation' | 'pdf' | 'image' | 'video' | 'audio'

export function listingTypesParam(
  types: readonly DriveListingType[] | undefined,
): string | undefined {
  return types?.length ? types.join(',') : undefined
}

export const DRIVE_ROLES = {
  read: 10,
  comment: 20,
  upload: 30,
  edit: 40,
  manage: 50,
} as const

export type DocumentPanel = 'comments' | 'versions'

export interface DriveAccess {
  role?: number
  via_link?: string | null
  own_role?: number
  source_node?: string | null
  source_principal?: string | null
  can_manage?: boolean
}

export interface DriveAudience {
  kind: 'public' | 'organization' | 'link' | 'people'
  people: number
}

export interface DriveBreadcrumb {
  name: string
  title: string
  kind: string
  role: number
}

export interface DrivePreview {
  url: string
  expires: number
}

export interface DrivePerson {
  id: string
  full_name: string
  user_image: string | null
  email: string | null
  is_guest: boolean
}

export interface DriveNode {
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
  owner: DrivePerson
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: DriveAccess
  audience?: DriveAudience
  breadcrumbs?: DriveBreadcrumb[]
  preview?: DrivePreview | null
  contents_size?: number
  opened_at?: string | null
  favourite?: boolean
}

export interface DrivePage<Row = DriveNode> {
  rows: Row[]
  next_cursor: string | null
}

export interface DriveFailure {
  node: string
  type: string
  message: string
}

export interface DriveBatchResult {
  ok: string[]
  failed: DriveFailure[]
}

export interface DriveRoots {
  personal: { node: string; title: string } | null
  organization: { node: string; title: string } | null
}

export function hasRole(node: Pick<DriveNode, 'access'> | null | undefined, role: number): boolean {
  return (node?.access?.role ?? 0) >= role
}

export function canManage(node: Pick<DriveNode, 'access'> | null | undefined): boolean {
  return node?.access?.can_manage ?? hasRole(node, DRIVE_ROLES.manage)
}

export function documentPanels(access: DriveAccess, isSignedIn: boolean): DocumentPanel[] {
  const role = access.role ?? 0
  const panels: DocumentPanel[] = []
  if (isSignedIn || role >= DRIVE_ROLES.comment) panels.push('comments')
  if (isSignedIn || role >= DRIVE_ROLES.edit) panels.push('versions')
  return panels
}
