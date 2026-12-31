// Generated from src/apps/slides/client/contract.json. Do not edit.
import type { MutationRef, PageRef, QueryRef } from '@/platform/transport'

export type PresentationCreateOutputAccessShape = {
  role?: number
  via_link?: string | null
  own_role?: number
  source_node?: string | null
  source_principal?: string | null
  can_manage?: boolean
}

export type PresentationCreateOutputAudienceShape = {
  kind: 'public' | 'organization' | 'link' | 'people'
  people: number
}

export type PresentationCreateOutputBreadcrumbShape = {
  name: string
  title: string
  kind: string
  role: number
}

export type PresentationCreateOutputPerson = {
  id: string
  full_name: string
  user_image: string | null
  email: string | null
  is_guest: boolean
}

export type PresentationCreateOutputPreviewShape = { url: string; expires: number }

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
  owner: PresentationCreateOutputPerson
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: PresentationCreateOutputAccessShape
  audience?: PresentationCreateOutputAudienceShape
  breadcrumbs?: Array<PresentationCreateOutputBreadcrumbShape>
  contents_size?: number
  preview?: PresentationCreateOutputPreviewShape | null
  opened_at?: string | null
  favourite?: boolean
  rev: number
}

export type PresentationCreateError =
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

const operationPresentationCreate: MutationRef<
  PresentationCreateInput,
  PresentationCreateOutput,
  PresentationCreateError
> = {
  id: 'presentation_create',
  owner: 'slides',
  kind: 'mutation',
  publicName: 'presentations.create',
  method: 'POST',
  path: 'presentations',
  prefix: '/api/suite/slides/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [
    'DriveError',
    'RateLimitExceededError',
    'DriveNotFound',
    'DriveForbidden',
    'DriveLocked',
    'DriveLinkExpired',
    'SlidesRefused',
    'WriteRefused',
    'WriteBusy',
    'DriveOverQuota',
    'DriveStorageUnmeasured',
    'DriveConflict',
  ],
  loadValidators: async () => (await import('./validators')).validatorsOf('presentation_create'),
}

export type PresentationWriteOutputAccessShape = {
  role?: number
  via_link?: string | null
  own_role?: number
  source_node?: string | null
  source_principal?: string | null
  can_manage?: boolean
}

export type PresentationWriteOutputAudienceShape = {
  kind: 'public' | 'organization' | 'link' | 'people'
  people: number
}

export type PresentationWriteOutputBreadcrumbShape = {
  name: string
  title: string
  kind: string
  role: number
}

export type PresentationWriteOutputPerson = {
  id: string
  full_name: string
  user_image: string | null
  email: string | null
  is_guest: boolean
}

export type PresentationWriteOutputPreviewShape = { url: string; expires: number }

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
  owner: PresentationWriteOutputPerson
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: PresentationWriteOutputAccessShape
  audience?: PresentationWriteOutputAudienceShape
  breadcrumbs?: Array<PresentationWriteOutputBreadcrumbShape>
  contents_size?: number
  preview?: PresentationWriteOutputPreviewShape | null
  opened_at?: string | null
  favourite?: boolean
  rev: number
}

export type PresentationWriteError =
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

const operationPresentationWrite: MutationRef<
  PresentationWriteInput,
  PresentationWriteOutput,
  PresentationWriteError
> = {
  id: 'presentation_write',
  owner: 'slides',
  kind: 'mutation',
  publicName: 'presentations.write',
  method: 'POST',
  path: 'presentations/{node}/slides',
  prefix: '/api/suite/slides/',
  pathParams: ['node'],
  nodeParams: ['node'],
  entity: null,
  errors: [
    'DriveError',
    'RateLimitExceededError',
    'DriveNotFound',
    'DriveForbidden',
    'DriveLocked',
    'DriveLinkExpired',
    'SlidesRefused',
    'WriteRefused',
    'WriteBusy',
    'DriveOverQuota',
    'DriveStorageUnmeasured',
  ],
  loadValidators: async () => (await import('./validators')).validatorsOf('presentation_write'),
}

export type PresentationSlideWriteOutputAccessShape = {
  role?: number
  via_link?: string | null
  own_role?: number
  source_node?: string | null
  source_principal?: string | null
  can_manage?: boolean
}

export type PresentationSlideWriteOutputAudienceShape = {
  kind: 'public' | 'organization' | 'link' | 'people'
  people: number
}

export type PresentationSlideWriteOutputBreadcrumbShape = {
  name: string
  title: string
  kind: string
  role: number
}

export type PresentationSlideWriteOutputPerson = {
  id: string
  full_name: string
  user_image: string | null
  email: string | null
  is_guest: boolean
}

export type PresentationSlideWriteOutputPreviewShape = { url: string; expires: number }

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
  owner: PresentationSlideWriteOutputPerson
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: PresentationSlideWriteOutputAccessShape
  audience?: PresentationSlideWriteOutputAudienceShape
  breadcrumbs?: Array<PresentationSlideWriteOutputBreadcrumbShape>
  contents_size?: number
  preview?: PresentationSlideWriteOutputPreviewShape | null
  opened_at?: string | null
  favourite?: boolean
  rev: number
}

export type PresentationSlideWriteError =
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

const operationPresentationSlideWrite: MutationRef<
  PresentationSlideWriteInput,
  PresentationSlideWriteOutput,
  PresentationSlideWriteError
> = {
  id: 'presentation_slide_write',
  owner: 'slides',
  kind: 'mutation',
  publicName: 'presentations.writeSlide',
  method: 'POST',
  path: 'presentations/{node}/slides/{slide_id}',
  prefix: '/api/suite/slides/',
  pathParams: ['node', 'slide_id'],
  nodeParams: ['node'],
  entity: null,
  errors: [
    'DriveError',
    'RateLimitExceededError',
    'DriveNotFound',
    'DriveForbidden',
    'DriveLocked',
    'DriveLinkExpired',
    'SlidesRefused',
    'WriteRefused',
    'WriteBusy',
    'DriveOverQuota',
    'DriveStorageUnmeasured',
  ],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('presentation_slide_write'),
}

export type PresentationReadInput = { node: string }

export type PresentationReadOutput = { slides: Array<{ [key: string]: unknown }> }

export type PresentationReadError =
  | 'DriveError'
  | 'RateLimitExceededError'
  | 'DriveNotFound'
  | 'DriveForbidden'
  | 'DriveLocked'
  | 'DriveLinkExpired'
  | 'SlidesRefused'
  | 'WriteRefused'
  | 'WriteBusy'

const operationPresentationRead: QueryRef<
  PresentationReadInput,
  PresentationReadOutput,
  PresentationReadError
> = {
  id: 'presentation_read',
  owner: 'slides',
  kind: 'query',
  publicName: 'presentations.read',
  method: 'GET',
  path: 'presentations/{node}',
  prefix: '/api/suite/slides/',
  pathParams: ['node'],
  nodeParams: ['node'],
  entity: null,
  errors: [
    'DriveError',
    'RateLimitExceededError',
    'DriveNotFound',
    'DriveForbidden',
    'DriveLocked',
    'DriveLinkExpired',
    'SlidesRefused',
    'WriteRefused',
    'WriteBusy',
  ],
  loadValidators: async () => (await import('./validators')).validatorsOf('presentation_read'),
}

export type AgentGuideInput = Record<string, never>

export type AgentGuideOutput = Blob

export type AgentGuideError = never

const operationAgentGuide: QueryRef<AgentGuideInput, AgentGuideOutput, AgentGuideError> = {
  id: 'agent_guide',
  owner: 'slides',
  kind: 'query',
  publicName: 'agentGuide.read',
  bytes: true,
  method: 'GET',
  path: 'agent-guide',
  prefix: '/api/suite/slides/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('agent_guide'),
}

export type GetPublicPresentationOutputConversionStatus = {
  state: string
  reason?: string
  rooms?: GetPublicPresentationOutputRooms
}

export type GetPublicPresentationOutputReferenceAnswer = {
  reference: string
  index: number
  presentation: string | null
  node: string | null
  readable: boolean
  composite: boolean | null
  slides: Array<GetPublicPresentationOutputSlide> | null
}

export type GetPublicPresentationOutputRooms = {
  epoch: number
  keys: Array<string>
  epoch_seconds: number
  server_time: number
}

export type GetPublicPresentationOutputSlide = {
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

export type GetPublicPresentationInput = { name: string }

export type GetPublicPresentationOutput = {
  name: string
  modified: string
  modified_by: string
  node: string
  is_composite: boolean | (0 | 1)
  theme: string | null
  slides?: Array<GetPublicPresentationOutputSlide>
  references?: Array<GetPublicPresentationOutputReferenceAnswer>
  is_converted?: boolean
  conversion?: GetPublicPresentationOutputConversionStatus
}

export type GetPublicPresentationError = never

const operationGetPublicPresentation: QueryRef<
  GetPublicPresentationInput,
  GetPublicPresentationOutput,
  GetPublicPresentationError
> = {
  id: 'get_public_presentation',
  owner: 'slides',
  kind: 'query',
  publicName: 'documents.get',
  envelope: 'message',
  method: 'GET',
  path: '/api/method/suite.slides.doctype.presentation.presentation.get_public_presentation',
  prefix: '/api/suite/slides/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_public_presentation'),
}

export type GetCompositePresentationOutputConversionStatus = {
  state: string
  reason?: string
  rooms?: GetCompositePresentationOutputRooms
}

export type GetCompositePresentationOutputReferenceAnswer = {
  reference: string
  index: number
  presentation: string | null
  node: string | null
  readable: boolean
  composite: boolean | null
  slides: Array<GetCompositePresentationOutputSlide> | null
}

export type GetCompositePresentationOutputRooms = {
  epoch: number
  keys: Array<string>
  epoch_seconds: number
  server_time: number
}

export type GetCompositePresentationOutputSlide = {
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

export type GetCompositePresentationInput = { name: string }

export type GetCompositePresentationOutput = {
  name: string
  modified: string
  modified_by: string
  node: string
  is_composite: boolean | (0 | 1)
  theme: string | null
  slides?: Array<GetCompositePresentationOutputSlide>
  references?: Array<GetCompositePresentationOutputReferenceAnswer>
  is_converted?: boolean
  conversion?: GetCompositePresentationOutputConversionStatus
}

export type GetCompositePresentationError = never

const operationGetCompositePresentation: QueryRef<
  GetCompositePresentationInput,
  GetCompositePresentationOutput,
  GetCompositePresentationError
> = {
  id: 'get_composite_presentation',
  owner: 'slides',
  kind: 'query',
  publicName: 'documents.composite',
  envelope: 'message',
  method: 'GET',
  path: '/api/method/suite.slides.doctype.presentation.presentation.get_composite_presentation',
  prefix: '/api/suite/slides/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_composite_presentation'),
}

export type IsCompositePresentationInput = { name: string }

export type IsCompositePresentationOutput = boolean

export type IsCompositePresentationError = never

const operationIsCompositePresentation: QueryRef<
  IsCompositePresentationInput,
  IsCompositePresentationOutput,
  IsCompositePresentationError
> = {
  id: 'is_composite_presentation',
  owner: 'slides',
  kind: 'query',
  publicName: 'documents.isComposite',
  envelope: 'message',
  method: 'GET',
  path: '/api/method/suite.slides.doctype.presentation.presentation.is_composite_presentation',
  prefix: '/api/suite/slides/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('is_composite_presentation'),
}

export type ApplyThemeInput = { name: string; theme: string }

export type ApplyThemeOutput = { modified: string }

export type ApplyThemeError = never

const operationApplyTheme: MutationRef<ApplyThemeInput, ApplyThemeOutput, ApplyThemeError> = {
  id: 'apply_theme',
  owner: 'slides',
  kind: 'mutation',
  publicName: 'documents.applyTheme',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.slides.doctype.presentation.presentation.apply_theme',
  prefix: '/api/suite/slides/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('apply_theme'),
}

export type UpdateThemeInput = { name: string; theme: string }

export type UpdateThemeOutput = { modified: string; base_modified: string }

export type UpdateThemeError = never

const operationUpdateTheme: MutationRef<UpdateThemeInput, UpdateThemeOutput, UpdateThemeError> = {
  id: 'update_theme',
  owner: 'slides',
  kind: 'mutation',
  publicName: 'documents.updateTheme',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.slides.doctype.presentation.presentation.update_theme',
  prefix: '/api/suite/slides/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('update_theme'),
}

export type GetTemplatesOutputSlide = {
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

export type GetTemplatesOutputTemplate = {
  name: string
  node: string
  title: string
  slug: string
  creation: string
  is_template: 1
  is_converted: boolean
  thumbnails: Array<string>
  layouts: Array<GetTemplatesOutputSlide>
}

export type GetTemplatesInput = Record<string, never>

export type GetTemplatesOutput = Array<GetTemplatesOutputTemplate>

export type GetTemplatesError = never

const operationGetTemplates: QueryRef<GetTemplatesInput, GetTemplatesOutput, GetTemplatesError> = {
  id: 'get_templates',
  owner: 'slides',
  kind: 'query',
  publicName: 'templates.list',
  envelope: 'message',
  method: 'GET',
  path: '/api/method/suite.slides.doctype.presentation.presentation.get_templates',
  prefix: '/api/suite/slides/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_templates'),
}

export type GetUpdatedJsonInput = {
  presentation: string
  elements: Array<{ [key: string]: unknown }>
}

export type GetUpdatedJsonOutput = Array<{ [key: string]: unknown }>

export type GetUpdatedJsonError = never

const operationGetUpdatedJson: MutationRef<
  GetUpdatedJsonInput,
  GetUpdatedJsonOutput,
  GetUpdatedJsonError
> = {
  id: 'get_updated_json',
  owner: 'slides',
  kind: 'mutation',
  publicName: 'media.adoptElements',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.slides.doctype.presentation.presentation.get_updated_json',
  prefix: '/api/suite/slides/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_updated_json'),
}

export type UpdateSlideAttachmentsInput = {
  parent: string
  slide: { [key: string]: unknown } | string
}

export type UpdateSlideAttachmentsOutput = { [key: string]: unknown }

export type UpdateSlideAttachmentsError = never

const operationUpdateSlideAttachments: MutationRef<
  UpdateSlideAttachmentsInput,
  UpdateSlideAttachmentsOutput,
  UpdateSlideAttachmentsError
> = {
  id: 'update_slide_attachments',
  owner: 'slides',
  kind: 'mutation',
  publicName: 'media.adoptSlide',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.slides.doctype.presentation.presentation.update_slide_attachments',
  prefix: '/api/suite/slides/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('update_slide_attachments'),
}

export type CompositeManifestOutputReference = {
  reference: string
  index: number
  presentation: string | null
  node: string | null
}

export type CompositeManifestInput = { name: string }

export type CompositeManifestOutput = {
  presentation: string
  node: string
  modified: string
  group_limit: number
  reference_count: number
  references: Array<CompositeManifestOutputReference>
}

export type CompositeManifestError = never

const operationCompositeManifest: QueryRef<
  CompositeManifestInput,
  CompositeManifestOutput,
  CompositeManifestError
> = {
  id: 'composite_manifest',
  owner: 'slides',
  kind: 'query',
  publicName: 'composites.manifest',
  envelope: 'message',
  method: 'GET',
  path: '/api/method/suite.slides.api.composite.composite_manifest',
  prefix: '/api/suite/slides/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('composite_manifest'),
}

export type CompositeGroupOutputReferenceAnswer = {
  reference: string
  index: number
  presentation: string | null
  node: string | null
  readable: boolean
  composite: boolean | null
  slides: Array<CompositeGroupOutputSlide> | null
}

export type CompositeGroupOutputSlide = {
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

export type CompositeGroupInput = { name: string; references: Array<string> | string }

export type CompositeGroupOutput = {
  presentation: string
  node: string
  references: Array<CompositeGroupOutputReferenceAnswer>
}

export type CompositeGroupError = never

const operationCompositeGroup: QueryRef<
  CompositeGroupInput,
  CompositeGroupOutput,
  CompositeGroupError
> = {
  id: 'composite_group',
  owner: 'slides',
  kind: 'query',
  publicName: 'composites.group',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.slides.api.composite.composite_group',
  prefix: '/api/suite/slides/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('composite_group'),
}

export type GetEditorAccessInput = { presentation_id: string }

export type GetEditorAccessOutput = 'edit' | 'view' | 'none'

export type GetEditorAccessError = never

const operationGetEditorAccess: QueryRef<
  GetEditorAccessInput,
  GetEditorAccessOutput,
  GetEditorAccessError
> = {
  id: 'get_editor_access',
  owner: 'slides',
  kind: 'query',
  publicName: 'documents.access',
  envelope: 'message',
  method: 'GET',
  path: '/api/method/suite.slides.doctype.presentation.presentation.get_editor_access',
  prefix: '/api/suite/slides/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_editor_access'),
}

export type ConvertVersionInput = { node: string; seq: number }

export type ConvertVersionOutput = { state?: string; reason?: string; pending?: boolean }

export type ConvertVersionError = never

const operationConvertVersion: MutationRef<
  ConvertVersionInput,
  ConvertVersionOutput,
  ConvertVersionError
> = {
  id: 'convert_version',
  owner: 'slides',
  kind: 'mutation',
  publicName: 'versions.convert',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.slides.api.versions.convert_version',
  prefix: '/api/suite/slides/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('convert_version'),
}

export type RecoveryNamesOutputRecoveryName = {
  presentation: string
  node: string
  title: string
  can_edit: boolean
}

export type RecoveryNamesInput = { presentations: Array<string>; nodes: Array<string> }

export type RecoveryNamesOutput = Array<RecoveryNamesOutputRecoveryName>

export type RecoveryNamesError = never

const operationRecoveryNames: QueryRef<
  RecoveryNamesInput,
  RecoveryNamesOutput,
  RecoveryNamesError
> = {
  id: 'recovery_names',
  owner: 'slides',
  kind: 'query',
  publicName: 'recovery.names',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.slides.api.recovery.recovery_names',
  prefix: '/api/suite/slides/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('recovery_names'),
}

export const api = {
  presentations: {
    create: operationPresentationCreate,
    write: operationPresentationWrite,
    writeSlide: operationPresentationSlideWrite,
    read: operationPresentationRead,
  },
  agentGuide: {
    read: operationAgentGuide,
  },
  documents: {
    get: operationGetPublicPresentation,
    composite: operationGetCompositePresentation,
    isComposite: operationIsCompositePresentation,
    applyTheme: operationApplyTheme,
    updateTheme: operationUpdateTheme,
    access: operationGetEditorAccess,
  },
  templates: {
    list: operationGetTemplates,
  },
  media: {
    adoptElements: operationGetUpdatedJson,
    adoptSlide: operationUpdateSlideAttachments,
  },
  composites: {
    manifest: operationCompositeManifest,
    group: operationCompositeGroup,
  },
  versions: {
    convert: operationConvertVersion,
  },
  recovery: {
    names: operationRecoveryNames,
  },
} as const
