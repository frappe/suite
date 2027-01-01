// Generated from src/apps/sheets/client/contract.json. Do not edit.
import { operationsOf } from '@/platform/transport/operations'

const { query, page, mutation } = operationsOf(
  'sheets',
  '/api/suite/sheets/',
  () => import('./validators'),
)

export type SheetCells = {
  name: string
  rows?: Array<Array<string | number | number | boolean | null>>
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

export type LineSizes = {
  rows: { [key: string]: { [key: string]: number | boolean } }
  cols: { [key: string]: { [key: string]: number | boolean } }
}

export type SheetObject = {
  id: string
  type: string
  range?: string
  value: { [key: string]: unknown }
}

export type TypedSheet = {
  name: string
  rows: Array<Array<string>>
  start?: string
  formats?: { [key: string]: { [key: string]: unknown } }
  sizes?: LineSizes
  merges?: Array<string>
  objects?: Array<SheetObject>
}

export type Frozen = { rows: number; cols: number }

export type PlacedObject = { id: string; type: string; range?: string }

export type SheetOutline = {
  name: string
  used: string | null
  frozen: Frozen
  merges: Array<string>
  protected: Array<string>
  locked: boolean
  objects: Array<PlacedObject>
}

export type LinkFailure = { error: true }

export type LinkPreview = { title: string; description: string; favicon: string; host: string }

export type SpreadsheetCreateInput = {
  parent: string
  title: string
  sheets: Array<SheetCells>
  key?: string
}

export type SpreadsheetCreateOutput = {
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

export type SpreadsheetCellsWriteInput = {
  sheet: string
  start: string
  rows: Array<Array<string | number | number | boolean | null>>
  base_rev?: number
  key?: string
  node: string
}

export type SpreadsheetCellsWriteOutput = {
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

export type SpreadsheetRowsAppendInput = {
  sheet: string
  rows: Array<Array<string | number | number | boolean | null>>
  key?: string
  node: string
}

export type SpreadsheetRowsAppendOutput = {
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

export type SpreadsheetSheetAddInput = {
  name: string
  rows?: Array<Array<string | number | number | boolean | null>>
  key?: string
  node: string
}

export type SpreadsheetSheetAddOutput = {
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

export type SpreadsheetRowHeightsSetInput = {
  sheet: string
  start: number
  heights: Array<number | null>
  base_rev?: number
  key?: string
  node: string
}

export type SpreadsheetRowHeightsSetOutput = {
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

export type SpreadsheetStepsApplyInput = {
  steps: Array<{ [key: string]: unknown }>
  base_rev?: number
  key?: string
  node: string
}

export type SpreadsheetStepsApplyOutput = {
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

export type SpreadsheetReadInput = { range?: string; include?: string; node: string }

export type SpreadsheetReadOutput = { sheets: Array<TypedSheet>; rev?: number }

export type SpreadsheetValuesInput = { range?: string; include?: string; node: string }

export type SpreadsheetValuesOutput = { sheets: Array<TypedSheet>; rev?: number }

export type SpreadsheetDescribeInput = { node: string }

export type SpreadsheetDescribeOutput = { sheets: Array<SheetOutline>; rev: number }

export type SpreadsheetXlsxInput = { node: string }

export type SpreadsheetXlsxOutput = Blob

export type SpreadsheetXlsxSaveInput = { parent?: string; node: string }

export type SpreadsheetXlsxSaveOutput = {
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

export type AgentGuideInput = Record<string, never>

export type AgentGuideOutput = Blob

export type SyncGetInput = { node: string }

export type SyncGetOutput = Blob

export type SyncChangesGetInput = { node: string }

export type SyncChangesGetOutput = Blob

export type SyncChangesPostInput = { node: string; chunk: unknown } & { chunk: Blob }

export type SyncChangesPostOutput = { [key: string]: unknown }

export type SyncSessionPostInput = { node: string; chunk: unknown } & { chunk: Blob }

export type SyncSessionPostOutput = { [key: string]: number }

export type SyncCopyGetInput = { node: string; rev: string; file: string }

export type SyncCopyGetOutput = Blob

export type SyncVersionPostInput = { node: string; seq: string; chunk: unknown } & { chunk: Blob }

export type SyncVersionPostOutput = { [key: string]: number | string | null }

export type SyncCopiedVersionPostInput = {
  node: string
  source: string
  seq: string
  chunk: unknown
} & { chunk: Blob }

export type SyncCopiedVersionPostOutput = { [key: string]: boolean }

export type SyncImportNotesGetInput = { node: string }

export type SyncImportNotesGetOutput = Blob

export type SyncPreviewGetInput = { node: string }

export type SyncPreviewGetOutput = Blob

export type GetSheetInput = { name: string; compressed?: 0 | 1 }

export type GetSheetOutput = {
  name: string
  title: string
  can_write: boolean
  sheets_data: string | null
  owner: string
  node: string
}

export type GetConversionInput = { name: string }

export type GetConversionOutput = {
  state: 'converted' | 'pending' | 'refused'
  outcome?: string
  reason?: string
}

export type GetAiSettingsInput = Record<string, never>

export type GetAiSettingsOutput = { enabled: boolean; model: string; keyIsSet: boolean }

export type SaveAiSettingsInput = { api_key?: string; enabled?: 0 | 1; model?: string }

export type SaveAiSettingsOutput = { enabled: boolean; model: string; keyIsSet: boolean }

export type AiAssistInput = {
  name: string
  prompt: string
  selection: string
  cells?: string
  date_order?: 'dmy' | 'mdy'
}

export type AiAssistOutput = {
  actions: Array<{ [key: string]: unknown }>
  model: string
  source: string
}

export type GetLinkPreviewInput = { url: string }

export type GetLinkPreviewOutput = LinkPreview | LinkFailure

export const api = {
  spreadsheets: {
    create: mutation<
      SpreadsheetCreateInput,
      SpreadsheetCreateOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'SheetsRefused'
      | 'WriteRefused'
      | 'WriteBusy'
      | 'DriveConflict'
    >('spreadsheet_create', 'spreadsheets.create', 'POST', 'spreadsheets'),
    writeCells: mutation<
      SpreadsheetCellsWriteInput,
      SpreadsheetCellsWriteOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'SheetsRefused'
      | 'WriteRefused'
      | 'WriteBusy'
    >('spreadsheet_cells_write', 'spreadsheets.writeCells', 'POST', 'spreadsheets/{node}/cells'),
    appendRows: mutation<
      SpreadsheetRowsAppendInput,
      SpreadsheetRowsAppendOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'SheetsRefused'
      | 'WriteRefused'
      | 'WriteBusy'
    >('spreadsheet_rows_append', 'spreadsheets.appendRows', 'POST', 'spreadsheets/{node}/rows'),
    addSheet: mutation<
      SpreadsheetSheetAddInput,
      SpreadsheetSheetAddOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'SheetsRefused'
      | 'WriteRefused'
      | 'WriteBusy'
    >('spreadsheet_sheet_add', 'spreadsheets.addSheet', 'POST', 'spreadsheets/{node}/sheets'),
    setRowHeights: mutation<
      SpreadsheetRowHeightsSetInput,
      SpreadsheetRowHeightsSetOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'SheetsRefused'
      | 'WriteRefused'
      | 'WriteBusy'
    >(
      'spreadsheet_row_heights_set',
      'spreadsheets.setRowHeights',
      'POST',
      'spreadsheets/{node}/row-heights',
    ),
    applySteps: mutation<
      SpreadsheetStepsApplyInput,
      SpreadsheetStepsApplyOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'SheetsRefused'
      | 'WriteRefused'
      | 'WriteBusy'
    >('spreadsheet_steps_apply', 'spreadsheets.applySteps', 'POST', 'spreadsheets/{node}/steps'),
    read: query<
      SpreadsheetReadInput,
      SpreadsheetReadOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'SheetsRefused'
      | 'WriteRefused'
      | 'WriteBusy'
    >('spreadsheet_read', 'spreadsheets.read', 'GET', 'spreadsheets/{node}'),
    readValues: query<
      SpreadsheetValuesInput,
      SpreadsheetValuesOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'SheetsRefused'
      | 'WriteRefused'
      | 'WriteBusy'
    >('spreadsheet_values', 'spreadsheets.readValues', 'GET', 'spreadsheets/{node}/values'),
    describe: query<
      SpreadsheetDescribeInput,
      SpreadsheetDescribeOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'SheetsRefused'
      | 'WriteRefused'
      | 'WriteBusy'
    >('spreadsheet_describe', 'spreadsheets.describe', 'GET', 'spreadsheets/{node}/describe'),
    downloadXlsx: query<
      SpreadsheetXlsxInput,
      SpreadsheetXlsxOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'SheetsRefused'
      | 'WriteBusy'
    >('spreadsheet_xlsx', 'spreadsheets.downloadXlsx', 'GET', 'spreadsheets/{node}/xlsx', {
      bytes: true,
    }),
    saveXlsx: mutation<
      SpreadsheetXlsxSaveInput,
      SpreadsheetXlsxSaveOutput,
      | 'DriveError'
      | 'RateLimitExceededError'
      | 'DriveNotFound'
      | 'DriveForbidden'
      | 'DriveLocked'
      | 'DriveLinkExpired'
      | 'SheetsRefused'
      | 'WriteBusy'
      | 'DriveConflict'
    >('spreadsheet_xlsx_save', 'spreadsheets.saveXlsx', 'POST', 'spreadsheets/{node}/xlsx'),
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
  sync: {
    open: query<SyncGetInput, SyncGetOutput, 'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'>(
      'sync_get',
      'sync.open',
      'GET',
      '{node}/sync',
      { bytes: true },
    ),
    pull: query<
      SyncChangesGetInput,
      SyncChangesGetOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('sync_changes_get', 'sync.pull', 'GET', '{node}/sync/changes', { bytes: true }),
    push: mutation<
      SyncChangesPostInput,
      SyncChangesPostOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('sync_changes_post', 'sync.push', 'POST', '{node}/sync/changes', { body: 'chunk' }),
    startSession: mutation<
      SyncSessionPostInput,
      SyncSessionPostOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('sync_session_post', 'sync.startSession', 'POST', '{node}/sync/session', { body: 'chunk' }),
    copyFile: query<
      SyncCopyGetInput,
      SyncCopyGetOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('sync_copy_get', 'sync.copyFile', 'GET', '{node}/sync/copy/{rev}/{file}', { bytes: true }),
    prepareVersion: mutation<
      SyncVersionPostInput,
      SyncVersionPostOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('sync_version_post', 'sync.prepareVersion', 'POST', '{node}/sync/versions/{seq}', {
      body: 'chunk',
    }),
    startFromVersion: mutation<
      SyncCopiedVersionPostInput,
      SyncCopiedVersionPostOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >(
      'sync_copied_version_post',
      'sync.startFromVersion',
      'POST',
      '{node}/sync/versions/{source}/{seq}',
      { body: 'chunk' },
    ),
    importNotes: query<
      SyncImportNotesGetInput,
      SyncImportNotesGetOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('sync_import_notes_get', 'sync.importNotes', 'GET', '{node}/sync/import-notes', {
      bytes: true,
    }),
    preview: query<
      SyncPreviewGetInput,
      SyncPreviewGetOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('sync_preview_get', 'sync.preview', 'GET', '{node}/sync/preview', { bytes: true }),
  },
  documents: {
    get: query<GetSheetInput, GetSheetOutput>(
      'get_sheet',
      'documents.get',
      'GET',
      '/api/method/suite.sheets.api.get_sheet',
      { envelope: 'message' },
    ),
    conversion: query<GetConversionInput, GetConversionOutput>(
      'get_conversion',
      'documents.conversion',
      'GET',
      '/api/method/suite.sheets.api.get_conversion',
      { envelope: 'message' },
    ),
  },
  assistant: {
    settings: query<GetAiSettingsInput, GetAiSettingsOutput>(
      'get_ai_settings',
      'assistant.settings',
      'GET',
      '/api/method/suite.sheets.api.get_ai_settings',
      { envelope: 'message' },
    ),
    updateSettings: mutation<SaveAiSettingsInput, SaveAiSettingsOutput>(
      'save_ai_settings',
      'assistant.updateSettings',
      'POST',
      '/api/method/suite.sheets.api.save_ai_settings',
      { envelope: 'message' },
    ),
    ask: query<AiAssistInput, AiAssistOutput>(
      'ai_assist',
      'assistant.ask',
      'POST',
      '/api/method/suite.sheets.api.ai_assist',
      { envelope: 'message' },
    ),
  },
  links: {
    preview: query<GetLinkPreviewInput, GetLinkPreviewOutput>(
      'get_link_preview',
      'links.preview',
      'GET',
      '/api/method/suite.sheets.link_preview.get_link_preview',
      { envelope: 'message' },
    ),
  },
} as const
