// Generated from src/apps/slides/client/contract.json. Do not edit.
import { operationsOf } from '@/platform/transport/operations'

const { query, page, mutation } = operationsOf(
  'slides',
  '/api/suite/slides/',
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

export type ConversionStatus = { state: string; reason?: string; rooms?: Rooms }

export type ReferenceAnswer = {
  reference: string
  index: number
  presentation: string | null
  node: string | null
  readable: boolean
  composite: boolean | null
  slides: Array<Slide> | null
}

export type Rooms = {
  epoch: number
  keys: Array<string>
  epoch_seconds: number
  server_time: number
}

export type Slide = {
  name?: string
  idx?: number
  parent?: string
  client_id?: string | null
  background?: string | null
  elements?: string | Array<{ [key: string]: unknown }> | null
  thumbnail?: string | null
  transition?: string | null
  transition_duration?: string | number | null
  fade_unmatched_elements?: boolean | (0 | 1)
  advance_after?: string | number | null
}

export type Template = {
  name: string
  node: string
  title: string
  slug: string
  creation: string
  is_template: 1
  is_converted: boolean
  thumbnails: Array<string>
  layouts: Array<Slide>
}

export type Reference = {
  reference: string
  index: number
  presentation: string | null
  node: string | null
}

export type RecoveryName = { presentation: string; node: string; title: string; can_edit: boolean }

export type PresentationCreateInput = {
  parent: string
  title: string
  slides: Array<{ [key: string]: unknown }>
  template?: string
}

export type PresentationCreateOutput = {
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

export type PresentationWriteInput = {
  slides: Array<{ [key: string]: unknown }>
  mode: 'replace' | 'append'
  node: string
}

export type PresentationWriteOutput = {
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

export type PresentationSlideWriteInput = {
  slide: { [key: string]: unknown }
  node: string
  slide_id: string
}

export type PresentationSlideWriteOutput = {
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

export type PresentationReadInput = { node: string }

export type PresentationReadOutput = { slides: Array<{ [key: string]: unknown }> }

export type AgentGuideInput = Record<string, never>

export type AgentGuideOutput = Blob

export type GetPublicPresentationInput = { name: string }

export type GetPublicPresentationOutput = {
  name: string
  modified: string
  modified_by: string
  node: string
  is_composite: boolean | (0 | 1)
  theme: string | null
  slides?: Array<Slide>
  references?: Array<ReferenceAnswer>
  is_converted?: boolean
  conversion?: ConversionStatus
}

export type GetCompositePresentationInput = { name: string }

export type GetCompositePresentationOutput = {
  name: string
  modified: string
  modified_by: string
  node: string
  is_composite: boolean | (0 | 1)
  theme: string | null
  slides?: Array<Slide>
  references?: Array<ReferenceAnswer>
  is_converted?: boolean
  conversion?: ConversionStatus
}

export type IsCompositePresentationInput = { name: string }

export type IsCompositePresentationOutput = boolean

export type ApplyThemeInput = { name: string; theme: string }

export type ApplyThemeOutput = { modified: string }

export type UpdateThemeInput = { name: string; theme: string }

export type UpdateThemeOutput = { modified: string; base_modified: string }

export type GetTemplatesInput = Record<string, never>

export type GetTemplatesOutput = Array<Template>

export type GetUpdatedJsonInput = {
  presentation: string
  elements: Array<{ [key: string]: unknown }>
}

export type GetUpdatedJsonOutput = Array<{ [key: string]: unknown }>

export type UpdateSlideAttachmentsInput = {
  parent: string
  slide: { [key: string]: unknown } | string
}

export type UpdateSlideAttachmentsOutput = { [key: string]: unknown }

export type CompositeManifestInput = { name: string }

export type CompositeManifestOutput = {
  presentation: string
  node: string
  modified: string
  group_limit: number
  reference_count: number
  references: Array<Reference>
}

export type CompositeGroupInput = { name: string; references: Array<string> | string }

export type CompositeGroupOutput = {
  presentation: string
  node: string
  references: Array<ReferenceAnswer>
}

export type GetEditorAccessInput = { presentation_id: string }

export type GetEditorAccessOutput = 'edit' | 'view' | 'none'

export type ConvertVersionInput = { node: string; seq: number }

export type ConvertVersionOutput = { state?: string; reason?: string; pending?: boolean }

export type RecoveryNamesInput = { presentations: Array<string>; nodes: Array<string> }

export type RecoveryNamesOutput = Array<RecoveryName>

export const api = {
  presentations: {
    create: mutation<
      PresentationCreateInput,
      PresentationCreateOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'SlidesRefused'
      | 'WriteRefused'
      | 'WriteBusy'
      | 'DriveOverQuota'
      | 'DriveStorageUnmeasured'
      | 'DriveConflict'
    >('presentation_create', 'presentations.create', 'POST', 'presentations'),
    write: mutation<
      PresentationWriteInput,
      PresentationWriteOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'SlidesRefused'
      | 'WriteRefused'
      | 'WriteBusy'
      | 'DriveOverQuota'
      | 'DriveStorageUnmeasured'
    >('presentation_write', 'presentations.write', 'POST', 'presentations/{node}/slides'),
    writeSlide: mutation<
      PresentationSlideWriteInput,
      PresentationSlideWriteOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'SlidesRefused'
      | 'WriteRefused'
      | 'WriteBusy'
      | 'DriveOverQuota'
      | 'DriveStorageUnmeasured'
    >(
      'presentation_slide_write',
      'presentations.writeSlide',
      'POST',
      'presentations/{node}/slides/{slide_id}',
    ),
    read: query<
      PresentationReadInput,
      PresentationReadOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'SlidesRefused'
      | 'WriteRefused'
      | 'WriteBusy'
    >('presentation_read', 'presentations.read', 'GET', 'presentations/{node}'),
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
  documents: {
    get: query<GetPublicPresentationInput, GetPublicPresentationOutput>(
      'get_public_presentation',
      'documents.get',
      'GET',
      '/api/method/suite.slides.doctype.presentation.presentation.get_public_presentation',
      { envelope: 'message' },
    ),
    composite: query<GetCompositePresentationInput, GetCompositePresentationOutput>(
      'get_composite_presentation',
      'documents.composite',
      'GET',
      '/api/method/suite.slides.doctype.presentation.presentation.get_composite_presentation',
      { envelope: 'message' },
    ),
    isComposite: query<IsCompositePresentationInput, IsCompositePresentationOutput>(
      'is_composite_presentation',
      'documents.isComposite',
      'GET',
      '/api/method/suite.slides.doctype.presentation.presentation.is_composite_presentation',
      { envelope: 'message' },
    ),
    applyTheme: mutation<ApplyThemeInput, ApplyThemeOutput>(
      'apply_theme',
      'documents.applyTheme',
      'POST',
      '/api/method/suite.slides.doctype.presentation.presentation.apply_theme',
      { envelope: 'message' },
    ),
    updateTheme: mutation<UpdateThemeInput, UpdateThemeOutput>(
      'update_theme',
      'documents.updateTheme',
      'POST',
      '/api/method/suite.slides.doctype.presentation.presentation.update_theme',
      { envelope: 'message' },
    ),
    access: query<GetEditorAccessInput, GetEditorAccessOutput>(
      'get_editor_access',
      'documents.access',
      'GET',
      '/api/method/suite.slides.doctype.presentation.presentation.get_editor_access',
      { envelope: 'message' },
    ),
  },
  templates: {
    list: query<GetTemplatesInput, GetTemplatesOutput>(
      'get_templates',
      'templates.list',
      'GET',
      '/api/method/suite.slides.doctype.presentation.presentation.get_templates',
      { envelope: 'message' },
    ),
  },
  media: {
    adoptElements: mutation<GetUpdatedJsonInput, GetUpdatedJsonOutput>(
      'get_updated_json',
      'media.adoptElements',
      'POST',
      '/api/method/suite.slides.doctype.presentation.presentation.get_updated_json',
      { envelope: 'message' },
    ),
    adoptSlide: mutation<UpdateSlideAttachmentsInput, UpdateSlideAttachmentsOutput>(
      'update_slide_attachments',
      'media.adoptSlide',
      'POST',
      '/api/method/suite.slides.doctype.presentation.presentation.update_slide_attachments',
      { envelope: 'message' },
    ),
  },
  composites: {
    manifest: query<CompositeManifestInput, CompositeManifestOutput>(
      'composite_manifest',
      'composites.manifest',
      'GET',
      '/api/method/suite.slides.api.composite.composite_manifest',
      { envelope: 'message' },
    ),
    group: query<CompositeGroupInput, CompositeGroupOutput>(
      'composite_group',
      'composites.group',
      'POST',
      '/api/method/suite.slides.api.composite.composite_group',
      { envelope: 'message' },
    ),
  },
  versions: {
    convert: mutation<ConvertVersionInput, ConvertVersionOutput>(
      'convert_version',
      'versions.convert',
      'POST',
      '/api/method/suite.slides.api.versions.convert_version',
      { envelope: 'message' },
    ),
  },
  recovery: {
    names: query<RecoveryNamesInput, RecoveryNamesOutput>(
      'recovery_names',
      'recovery.names',
      'POST',
      '/api/method/suite.slides.api.recovery.recovery_names',
      { envelope: 'message' },
    ),
  },
} as const
