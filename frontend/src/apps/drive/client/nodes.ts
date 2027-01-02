import { api, client } from '@/api'

import type {
  NodeCreateCreateDocumentInput,
  NodeCreateCreateFolderInput,
  NodeCreateCreateLinkInput,
} from './generated'
import type { DriveBreadcrumb, DriveNode } from './types'

export type CreateNodeInput =
  | NodeCreateCreateFolderInput
  | NodeCreateCreateLinkInput
  | NodeCreateCreateDocumentInput

export async function createNode(input: CreateNodeInput): Promise<DriveNode> {
  const options = { silent: true }
  if (input.kind === 'folder') return client.mutation(api.drive.nodes.createFolder, input, options)
  if (input.kind === 'link') return client.mutation(api.drive.nodes.createLink, input, options)
  return client.mutation(api.drive.nodes.createDocument, input, options)
}

export function defaultDocumentTitle(contentDoctype: string | undefined): string {
  if (contentDoctype === 'Sheet') return 'Untitled spreadsheet'
  if (contentDoctype === 'Presentation') return 'Untitled presentation'
  if (contentDoctype === 'Drawing') return 'Untitled drawing'
  return 'Untitled document'
}

export async function createDocument(input: {
  parent_node: string
  content_doctype: string
  title?: string
  from_node?: string
}): Promise<DriveNode> {
  const title = input.title ?? defaultDocumentTitle(input.content_doctype)
  return client.mutation(api.drive.nodes.createDocument, {
    ...input,
    title,
    kind: 'document',
    deduplicate_title: true,
  })
}

const SPREADSHEET_FILE = /\.(xlsx|csv)$/i

export function opensAsSpreadsheet(node: Pick<DriveNode, 'kind' | 'title'>): boolean {
  return node.kind === 'file' && SPREADSHEET_FILE.test(node.title)
}

export function openAsSpreadsheet(file: {
  name: string
  title: string
  parent_node: string
}): Promise<DriveNode> {
  return createDocument({
    parent_node: file.parent_node,
    content_doctype: 'Sheet',
    title: file.title.replace(SPREADSHEET_FILE, ''),
    from_node: file.name,
  })
}

export async function findChild(
  parent: string,
  title: string,
  signal?: AbortSignal,
): Promise<DriveNode | null> {
  let cursor: string | undefined
  do {
    const page = await client.query(
      api.drive.nodes.children,
      { node: parent, limit: 200, cursor, order_by: 'title', ascending: true, expand: 'access' },
      { signal },
    )
    const match = page.rows.find((row) => row.title === title && row.state === 'Active')
    if (match) return match
    cursor = page.next_cursor ?? undefined
  } while (cursor)
  return null
}

export async function recordVisit(node: string): Promise<void> {
  await client.mutation(api.drive.nodes.visit, { node }, { silent: true })
}
export function hasDefaultDocumentTitle(title: string): boolean {
  return title.startsWith('Untitled document')
}
export function nodeContentUrl(
  node: string,
  { download = false, revision = 0 }: { download?: boolean; revision?: number } = {},
): string {
  const query = new URLSearchParams()
  if (download) query.set('download', '1')
  if (revision) query.set('v', String(revision))
  return `/api/suite/drive/nodes/${encodeURIComponent(node)}/content${query.size ? `?${query}` : ''}`
}

const FOLDER_KINDS = new Set(['folder', 'root'])

export function folderOf(node: DriveNode): DriveBreadcrumb | null {
  const trail = node.breadcrumbs ?? []
  const parent = trail.at(-1)
  if (!parent || parent.name !== node.parent_node || !FOLDER_KINDS.has(parent.kind)) {
    return null
  }

  return trail.some((step) => step.kind === 'document') ? null : parent
}
