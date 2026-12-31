// Generated from src/apps/writer/client/contract.json. Do not edit.
import { operationsOf } from '@/platform/transport/operations'

const { query, page, mutation } = operationsOf(
  'writer',
  '/api/suite/writer/',
  () => import('./validators'),
)

export type ConversionStatus = { state: string; reason?: string; rooms?: Rooms }

export type Rooms = {
  epoch: number
  keys: Array<string>
  epoch_seconds: number
  server_time: number
}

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

export type DocumentInput = { name: string }

export type DocumentOutput = {
  name: string
  collab?: number
  content?: string | null
  html?: string | null
  ycomments?: string | null
  settings?: string | { [key: string]: unknown } | null
  conversion?: ConversionStatus
  content_modified?: string
}

export type DocumentSettingsInput = { data: string; name: string }

export type DocumentSettingsOutput = null

export type DocumentCreateInput = { parent: string; title: string; markdown: string }

export type DocumentCreateOutput = {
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
  rev: number
}

export type DocumentWriteInput = { markdown: string; mode: 'replace' | 'append'; node: string }

export type DocumentWriteOutput = {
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
  rev: number
}

export type AgentGuideInput = Record<string, never>

export type AgentGuideOutput = Blob

export type OldBodyInput = { node: string }

export type OldBodyOutput = { content?: string }

export type ConvertVersionInput = { node: string; seq: number }

export type ConvertVersionOutput = { state?: string; reason?: string; pending?: boolean }

export const api = {
  documents: {
    get: query<DocumentInput, DocumentOutput, 'DoesNotExistError' | 'PermissionError'>(
      'document',
      'documents.get',
      'GET',
      'documents/{name}',
    ),
    updateSettings: mutation<
      DocumentSettingsInput,
      DocumentSettingsOutput,
      'DoesNotExistError' | 'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('document_settings', 'documents.updateSettings', 'POST', 'documents/{name}/settings', {
      empty: true,
    }),
    create: mutation<
      DocumentCreateInput,
      DocumentCreateOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'MarkdownRefused'
      | 'WriteRefused'
      | 'WriteBusy'
      | 'DriveConflict'
    >('document_create', 'documents.create', 'POST', 'documents'),
    write: mutation<
      DocumentWriteInput,
      DocumentWriteOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'MarkdownRefused'
      | 'WriteRefused'
      | 'WriteBusy'
    >('document_write', 'documents.write', 'POST', 'documents/{node}/body'),
    oldBody: query<OldBodyInput, OldBodyOutput>(
      'old_body',
      'documents.oldBody',
      'GET',
      '/api/v2/method/suite.writer.api.docs.old_body',
    ),
  },
  agentGuide: {
    read: query<AgentGuideInput, AgentGuideOutput>(
      'agent_guide',
      'agentGuide.read',
      'GET',
      'agent-guide',
      { bytes: true },
    ),
  },
  versions: {
    convert: mutation<ConvertVersionInput, ConvertVersionOutput>(
      'convert_version',
      'versions.convert',
      'POST',
      '/api/v2/method/suite.writer.api.docs.convert_version',
    ),
  },
} as const
