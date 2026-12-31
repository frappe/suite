// Generated from src/apps/sheets/client/contract.json. Do not edit.
import type { MutationRef, PageRef, QueryRef } from '@/platform/transport'

export type SpreadsheetCreateInputSheetCells = {
  name: string
  rows?: Array<Array<string | number | number | boolean | null>>
}

export type SpreadsheetCreateOutputAccessShape = {
  role?: number
  via_link?: string | null
  own_role?: number
  source_node?: string | null
  source_principal?: string | null
  can_manage?: boolean
}

export type SpreadsheetCreateOutputAudienceShape = {
  kind: 'public' | 'organization' | 'link' | 'people'
  people: number
}

export type SpreadsheetCreateOutputBreadcrumbShape = {
  name: string
  title: string
  kind: string
  role: number
}

export type SpreadsheetCreateOutputPerson = {
  id: string
  full_name: string
  user_image: string | null
  email: string | null
  is_guest: boolean
}

export type SpreadsheetCreateOutputPreviewShape = { url: string; expires: number }

export type SpreadsheetCreateInput = {
  parent: string
  title: string
  sheets: Array<SpreadsheetCreateInputSheetCells>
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
  owner: SpreadsheetCreateOutputPerson
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: SpreadsheetCreateOutputAccessShape
  audience?: SpreadsheetCreateOutputAudienceShape
  breadcrumbs?: Array<SpreadsheetCreateOutputBreadcrumbShape>
  contents_size?: number
  preview?: SpreadsheetCreateOutputPreviewShape | null
  opened_at?: string | null
  favourite?: boolean
  rev: number
}

export type SpreadsheetCreateError =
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

const operationSpreadsheetCreate: MutationRef<
  SpreadsheetCreateInput,
  SpreadsheetCreateOutput,
  SpreadsheetCreateError
> = {
  id: 'spreadsheet_create',
  owner: 'sheets',
  kind: 'mutation',
  publicName: 'spreadsheets.create',
  method: 'POST',
  path: 'spreadsheets',
  prefix: '/api/suite/sheets/',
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
    'SheetsRefused',
    'WriteRefused',
    'WriteBusy',
    'DriveConflict',
  ],
  loadValidators: async () => (await import('./validators')).validatorsOf('spreadsheet_create'),
}

export type SpreadsheetCellsWriteOutputAccessShape = {
  role?: number
  via_link?: string | null
  own_role?: number
  source_node?: string | null
  source_principal?: string | null
  can_manage?: boolean
}

export type SpreadsheetCellsWriteOutputAudienceShape = {
  kind: 'public' | 'organization' | 'link' | 'people'
  people: number
}

export type SpreadsheetCellsWriteOutputBreadcrumbShape = {
  name: string
  title: string
  kind: string
  role: number
}

export type SpreadsheetCellsWriteOutputPerson = {
  id: string
  full_name: string
  user_image: string | null
  email: string | null
  is_guest: boolean
}

export type SpreadsheetCellsWriteOutputPreviewShape = { url: string; expires: number }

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
  owner: SpreadsheetCellsWriteOutputPerson
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: SpreadsheetCellsWriteOutputAccessShape
  audience?: SpreadsheetCellsWriteOutputAudienceShape
  breadcrumbs?: Array<SpreadsheetCellsWriteOutputBreadcrumbShape>
  contents_size?: number
  preview?: SpreadsheetCellsWriteOutputPreviewShape | null
  opened_at?: string | null
  favourite?: boolean
  rev: number
}

export type SpreadsheetCellsWriteError =
  | 'DriveError'
  | 'RateLimitExceededError'
  | 'DriveNotFound'
  | 'DriveForbidden'
  | 'DriveLocked'
  | 'DriveLinkExpired'
  | 'SheetsRefused'
  | 'WriteRefused'
  | 'WriteBusy'

const operationSpreadsheetCellsWrite: MutationRef<
  SpreadsheetCellsWriteInput,
  SpreadsheetCellsWriteOutput,
  SpreadsheetCellsWriteError
> = {
  id: 'spreadsheet_cells_write',
  owner: 'sheets',
  kind: 'mutation',
  publicName: 'spreadsheets.writeCells',
  method: 'POST',
  path: 'spreadsheets/{node}/cells',
  prefix: '/api/suite/sheets/',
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
    'SheetsRefused',
    'WriteRefused',
    'WriteBusy',
  ],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('spreadsheet_cells_write'),
}

export type SpreadsheetRowsAppendOutputAccessShape = {
  role?: number
  via_link?: string | null
  own_role?: number
  source_node?: string | null
  source_principal?: string | null
  can_manage?: boolean
}

export type SpreadsheetRowsAppendOutputAudienceShape = {
  kind: 'public' | 'organization' | 'link' | 'people'
  people: number
}

export type SpreadsheetRowsAppendOutputBreadcrumbShape = {
  name: string
  title: string
  kind: string
  role: number
}

export type SpreadsheetRowsAppendOutputPerson = {
  id: string
  full_name: string
  user_image: string | null
  email: string | null
  is_guest: boolean
}

export type SpreadsheetRowsAppendOutputPreviewShape = { url: string; expires: number }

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
  owner: SpreadsheetRowsAppendOutputPerson
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: SpreadsheetRowsAppendOutputAccessShape
  audience?: SpreadsheetRowsAppendOutputAudienceShape
  breadcrumbs?: Array<SpreadsheetRowsAppendOutputBreadcrumbShape>
  contents_size?: number
  preview?: SpreadsheetRowsAppendOutputPreviewShape | null
  opened_at?: string | null
  favourite?: boolean
  rev: number
}

export type SpreadsheetRowsAppendError =
  | 'DriveError'
  | 'RateLimitExceededError'
  | 'DriveNotFound'
  | 'DriveForbidden'
  | 'DriveLocked'
  | 'DriveLinkExpired'
  | 'SheetsRefused'
  | 'WriteRefused'
  | 'WriteBusy'

const operationSpreadsheetRowsAppend: MutationRef<
  SpreadsheetRowsAppendInput,
  SpreadsheetRowsAppendOutput,
  SpreadsheetRowsAppendError
> = {
  id: 'spreadsheet_rows_append',
  owner: 'sheets',
  kind: 'mutation',
  publicName: 'spreadsheets.appendRows',
  method: 'POST',
  path: 'spreadsheets/{node}/rows',
  prefix: '/api/suite/sheets/',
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
    'SheetsRefused',
    'WriteRefused',
    'WriteBusy',
  ],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('spreadsheet_rows_append'),
}

export type SpreadsheetSheetAddOutputAccessShape = {
  role?: number
  via_link?: string | null
  own_role?: number
  source_node?: string | null
  source_principal?: string | null
  can_manage?: boolean
}

export type SpreadsheetSheetAddOutputAudienceShape = {
  kind: 'public' | 'organization' | 'link' | 'people'
  people: number
}

export type SpreadsheetSheetAddOutputBreadcrumbShape = {
  name: string
  title: string
  kind: string
  role: number
}

export type SpreadsheetSheetAddOutputPerson = {
  id: string
  full_name: string
  user_image: string | null
  email: string | null
  is_guest: boolean
}

export type SpreadsheetSheetAddOutputPreviewShape = { url: string; expires: number }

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
  owner: SpreadsheetSheetAddOutputPerson
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: SpreadsheetSheetAddOutputAccessShape
  audience?: SpreadsheetSheetAddOutputAudienceShape
  breadcrumbs?: Array<SpreadsheetSheetAddOutputBreadcrumbShape>
  contents_size?: number
  preview?: SpreadsheetSheetAddOutputPreviewShape | null
  opened_at?: string | null
  favourite?: boolean
  rev: number
}

export type SpreadsheetSheetAddError =
  | 'DriveError'
  | 'RateLimitExceededError'
  | 'DriveNotFound'
  | 'DriveForbidden'
  | 'DriveLocked'
  | 'DriveLinkExpired'
  | 'SheetsRefused'
  | 'WriteRefused'
  | 'WriteBusy'

const operationSpreadsheetSheetAdd: MutationRef<
  SpreadsheetSheetAddInput,
  SpreadsheetSheetAddOutput,
  SpreadsheetSheetAddError
> = {
  id: 'spreadsheet_sheet_add',
  owner: 'sheets',
  kind: 'mutation',
  publicName: 'spreadsheets.addSheet',
  method: 'POST',
  path: 'spreadsheets/{node}/sheets',
  prefix: '/api/suite/sheets/',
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
    'SheetsRefused',
    'WriteRefused',
    'WriteBusy',
  ],
  loadValidators: async () => (await import('./validators')).validatorsOf('spreadsheet_sheet_add'),
}

export type SpreadsheetRowHeightsSetOutputAccessShape = {
  role?: number
  via_link?: string | null
  own_role?: number
  source_node?: string | null
  source_principal?: string | null
  can_manage?: boolean
}

export type SpreadsheetRowHeightsSetOutputAudienceShape = {
  kind: 'public' | 'organization' | 'link' | 'people'
  people: number
}

export type SpreadsheetRowHeightsSetOutputBreadcrumbShape = {
  name: string
  title: string
  kind: string
  role: number
}

export type SpreadsheetRowHeightsSetOutputPerson = {
  id: string
  full_name: string
  user_image: string | null
  email: string | null
  is_guest: boolean
}

export type SpreadsheetRowHeightsSetOutputPreviewShape = { url: string; expires: number }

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
  owner: SpreadsheetRowHeightsSetOutputPerson
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: SpreadsheetRowHeightsSetOutputAccessShape
  audience?: SpreadsheetRowHeightsSetOutputAudienceShape
  breadcrumbs?: Array<SpreadsheetRowHeightsSetOutputBreadcrumbShape>
  contents_size?: number
  preview?: SpreadsheetRowHeightsSetOutputPreviewShape | null
  opened_at?: string | null
  favourite?: boolean
  rev: number
}

export type SpreadsheetRowHeightsSetError =
  | 'DriveError'
  | 'RateLimitExceededError'
  | 'DriveNotFound'
  | 'DriveForbidden'
  | 'DriveLocked'
  | 'DriveLinkExpired'
  | 'SheetsRefused'
  | 'WriteRefused'
  | 'WriteBusy'

const operationSpreadsheetRowHeightsSet: MutationRef<
  SpreadsheetRowHeightsSetInput,
  SpreadsheetRowHeightsSetOutput,
  SpreadsheetRowHeightsSetError
> = {
  id: 'spreadsheet_row_heights_set',
  owner: 'sheets',
  kind: 'mutation',
  publicName: 'spreadsheets.setRowHeights',
  method: 'POST',
  path: 'spreadsheets/{node}/row-heights',
  prefix: '/api/suite/sheets/',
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
    'SheetsRefused',
    'WriteRefused',
    'WriteBusy',
  ],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('spreadsheet_row_heights_set'),
}

export type SpreadsheetStepsApplyOutputAccessShape = {
  role?: number
  via_link?: string | null
  own_role?: number
  source_node?: string | null
  source_principal?: string | null
  can_manage?: boolean
}

export type SpreadsheetStepsApplyOutputAudienceShape = {
  kind: 'public' | 'organization' | 'link' | 'people'
  people: number
}

export type SpreadsheetStepsApplyOutputBreadcrumbShape = {
  name: string
  title: string
  kind: string
  role: number
}

export type SpreadsheetStepsApplyOutputPerson = {
  id: string
  full_name: string
  user_image: string | null
  email: string | null
  is_guest: boolean
}

export type SpreadsheetStepsApplyOutputPreviewShape = { url: string; expires: number }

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
  owner: SpreadsheetStepsApplyOutputPerson
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: SpreadsheetStepsApplyOutputAccessShape
  audience?: SpreadsheetStepsApplyOutputAudienceShape
  breadcrumbs?: Array<SpreadsheetStepsApplyOutputBreadcrumbShape>
  contents_size?: number
  preview?: SpreadsheetStepsApplyOutputPreviewShape | null
  opened_at?: string | null
  favourite?: boolean
  rev: number
}

export type SpreadsheetStepsApplyError =
  | 'DriveError'
  | 'RateLimitExceededError'
  | 'DriveNotFound'
  | 'DriveForbidden'
  | 'DriveLocked'
  | 'DriveLinkExpired'
  | 'SheetsRefused'
  | 'WriteRefused'
  | 'WriteBusy'

const operationSpreadsheetStepsApply: MutationRef<
  SpreadsheetStepsApplyInput,
  SpreadsheetStepsApplyOutput,
  SpreadsheetStepsApplyError
> = {
  id: 'spreadsheet_steps_apply',
  owner: 'sheets',
  kind: 'mutation',
  publicName: 'spreadsheets.applySteps',
  method: 'POST',
  path: 'spreadsheets/{node}/steps',
  prefix: '/api/suite/sheets/',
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
    'SheetsRefused',
    'WriteRefused',
    'WriteBusy',
  ],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('spreadsheet_steps_apply'),
}

export type SpreadsheetReadOutputLineSizes = {
  rows: { [key: string]: { [key: string]: number | boolean } }
  cols: { [key: string]: { [key: string]: number | boolean } }
}

export type SpreadsheetReadOutputSheetObject = {
  id: string
  type: string
  range?: string
  value: { [key: string]: unknown }
}

export type SpreadsheetReadOutputTypedSheet = {
  name: string
  rows: Array<Array<string>>
  start?: string
  formats?: { [key: string]: { [key: string]: unknown } }
  sizes?: SpreadsheetReadOutputLineSizes
  merges?: Array<string>
  objects?: Array<SpreadsheetReadOutputSheetObject>
}

export type SpreadsheetReadInput = { range?: string; include?: string; node: string }

export type SpreadsheetReadOutput = { sheets: Array<SpreadsheetReadOutputTypedSheet>; rev?: number }

export type SpreadsheetReadError =
  | 'DriveError'
  | 'RateLimitExceededError'
  | 'DriveNotFound'
  | 'DriveForbidden'
  | 'DriveLocked'
  | 'DriveLinkExpired'
  | 'SheetsRefused'
  | 'WriteRefused'
  | 'WriteBusy'

const operationSpreadsheetRead: QueryRef<
  SpreadsheetReadInput,
  SpreadsheetReadOutput,
  SpreadsheetReadError
> = {
  id: 'spreadsheet_read',
  owner: 'sheets',
  kind: 'query',
  publicName: 'spreadsheets.read',
  method: 'GET',
  path: 'spreadsheets/{node}',
  prefix: '/api/suite/sheets/',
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
    'SheetsRefused',
    'WriteRefused',
    'WriteBusy',
  ],
  loadValidators: async () => (await import('./validators')).validatorsOf('spreadsheet_read'),
}

export type SpreadsheetValuesOutputLineSizes = {
  rows: { [key: string]: { [key: string]: number | boolean } }
  cols: { [key: string]: { [key: string]: number | boolean } }
}

export type SpreadsheetValuesOutputSheetObject = {
  id: string
  type: string
  range?: string
  value: { [key: string]: unknown }
}

export type SpreadsheetValuesOutputTypedSheet = {
  name: string
  rows: Array<Array<string>>
  start?: string
  formats?: { [key: string]: { [key: string]: unknown } }
  sizes?: SpreadsheetValuesOutputLineSizes
  merges?: Array<string>
  objects?: Array<SpreadsheetValuesOutputSheetObject>
}

export type SpreadsheetValuesInput = { range?: string; include?: string; node: string }

export type SpreadsheetValuesOutput = {
  sheets: Array<SpreadsheetValuesOutputTypedSheet>
  rev?: number
}

export type SpreadsheetValuesError =
  | 'DriveError'
  | 'RateLimitExceededError'
  | 'DriveNotFound'
  | 'DriveForbidden'
  | 'DriveLocked'
  | 'DriveLinkExpired'
  | 'SheetsRefused'
  | 'WriteRefused'
  | 'WriteBusy'

const operationSpreadsheetValues: QueryRef<
  SpreadsheetValuesInput,
  SpreadsheetValuesOutput,
  SpreadsheetValuesError
> = {
  id: 'spreadsheet_values',
  owner: 'sheets',
  kind: 'query',
  publicName: 'spreadsheets.readValues',
  method: 'GET',
  path: 'spreadsheets/{node}/values',
  prefix: '/api/suite/sheets/',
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
    'SheetsRefused',
    'WriteRefused',
    'WriteBusy',
  ],
  loadValidators: async () => (await import('./validators')).validatorsOf('spreadsheet_values'),
}

export type SpreadsheetDescribeOutputFrozen = { rows: number; cols: number }

export type SpreadsheetDescribeOutputPlacedObject = { id: string; type: string; range?: string }

export type SpreadsheetDescribeOutputSheetOutline = {
  name: string
  used: string | null
  frozen: SpreadsheetDescribeOutputFrozen
  merges: Array<string>
  protected: Array<string>
  locked: boolean
  objects: Array<SpreadsheetDescribeOutputPlacedObject>
}

export type SpreadsheetDescribeInput = { node: string }

export type SpreadsheetDescribeOutput = {
  sheets: Array<SpreadsheetDescribeOutputSheetOutline>
  rev: number
}

export type SpreadsheetDescribeError =
  | 'DriveError'
  | 'RateLimitExceededError'
  | 'DriveNotFound'
  | 'DriveForbidden'
  | 'DriveLocked'
  | 'DriveLinkExpired'
  | 'SheetsRefused'
  | 'WriteRefused'
  | 'WriteBusy'

const operationSpreadsheetDescribe: QueryRef<
  SpreadsheetDescribeInput,
  SpreadsheetDescribeOutput,
  SpreadsheetDescribeError
> = {
  id: 'spreadsheet_describe',
  owner: 'sheets',
  kind: 'query',
  publicName: 'spreadsheets.describe',
  method: 'GET',
  path: 'spreadsheets/{node}/describe',
  prefix: '/api/suite/sheets/',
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
    'SheetsRefused',
    'WriteRefused',
    'WriteBusy',
  ],
  loadValidators: async () => (await import('./validators')).validatorsOf('spreadsheet_describe'),
}

export type SpreadsheetXlsxInput = { node: string }

export type SpreadsheetXlsxOutput = Blob

export type SpreadsheetXlsxError =
  | 'DriveError'
  | 'RateLimitExceededError'
  | 'DriveNotFound'
  | 'DriveForbidden'
  | 'DriveLocked'
  | 'DriveLinkExpired'
  | 'SheetsRefused'
  | 'WriteBusy'

const operationSpreadsheetXlsx: QueryRef<
  SpreadsheetXlsxInput,
  SpreadsheetXlsxOutput,
  SpreadsheetXlsxError
> = {
  id: 'spreadsheet_xlsx',
  owner: 'sheets',
  kind: 'query',
  publicName: 'spreadsheets.downloadXlsx',
  bytes: true,
  method: 'GET',
  path: 'spreadsheets/{node}/xlsx',
  prefix: '/api/suite/sheets/',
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
    'SheetsRefused',
    'WriteBusy',
  ],
  loadValidators: async () => (await import('./validators')).validatorsOf('spreadsheet_xlsx'),
}

export type SpreadsheetXlsxSaveOutputAccessShape = {
  role?: number
  via_link?: string | null
  own_role?: number
  source_node?: string | null
  source_principal?: string | null
  can_manage?: boolean
}

export type SpreadsheetXlsxSaveOutputAudienceShape = {
  kind: 'public' | 'organization' | 'link' | 'people'
  people: number
}

export type SpreadsheetXlsxSaveOutputBreadcrumbShape = {
  name: string
  title: string
  kind: string
  role: number
}

export type SpreadsheetXlsxSaveOutputPerson = {
  id: string
  full_name: string
  user_image: string | null
  email: string | null
  is_guest: boolean
}

export type SpreadsheetXlsxSaveOutputPreviewShape = { url: string; expires: number }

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
  owner: SpreadsheetXlsxSaveOutputPerson
  creation: string | null
  modified: string | null
  content_modified: string | null
  access?: SpreadsheetXlsxSaveOutputAccessShape
  audience?: SpreadsheetXlsxSaveOutputAudienceShape
  breadcrumbs?: Array<SpreadsheetXlsxSaveOutputBreadcrumbShape>
  contents_size?: number
  preview?: SpreadsheetXlsxSaveOutputPreviewShape | null
  opened_at?: string | null
  favourite?: boolean
}

export type SpreadsheetXlsxSaveError =
  | 'DriveError'
  | 'RateLimitExceededError'
  | 'DriveNotFound'
  | 'DriveForbidden'
  | 'DriveLocked'
  | 'DriveLinkExpired'
  | 'SheetsRefused'
  | 'WriteBusy'
  | 'DriveConflict'

const operationSpreadsheetXlsxSave: MutationRef<
  SpreadsheetXlsxSaveInput,
  SpreadsheetXlsxSaveOutput,
  SpreadsheetXlsxSaveError
> = {
  id: 'spreadsheet_xlsx_save',
  owner: 'sheets',
  kind: 'mutation',
  publicName: 'spreadsheets.saveXlsx',
  method: 'POST',
  path: 'spreadsheets/{node}/xlsx',
  prefix: '/api/suite/sheets/',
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
    'SheetsRefused',
    'WriteBusy',
    'DriveConflict',
  ],
  loadValidators: async () => (await import('./validators')).validatorsOf('spreadsheet_xlsx_save'),
}

export type AgentGuideInput = Record<string, never>

export type AgentGuideOutput = Blob

export type AgentGuideError = never

const operationAgentGuide: QueryRef<AgentGuideInput, AgentGuideOutput, AgentGuideError> = {
  id: 'agent_guide',
  owner: 'sheets',
  kind: 'query',
  publicName: 'agentGuide.read',
  bytes: true,
  method: 'GET',
  path: 'agent-guide',
  prefix: '/api/suite/sheets/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('agent_guide'),
}

export type SyncGetInput = { node: string }

export type SyncGetOutput = Blob

export type SyncGetError = 'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'

const operationSyncGet: QueryRef<SyncGetInput, SyncGetOutput, SyncGetError> = {
  id: 'sync_get',
  owner: 'sheets',
  kind: 'query',
  publicName: 'sync.open',
  bytes: true,
  method: 'GET',
  path: '{node}/sync',
  prefix: '/api/suite/sheets/',
  pathParams: ['node'],
  nodeParams: ['node'],
  entity: null,
  errors: ['DriveNotFound', 'DriveForbidden', 'DriveLocked'],
  loadValidators: async () => (await import('./validators')).validatorsOf('sync_get'),
}

export type SyncChangesGetInput = { node: string }

export type SyncChangesGetOutput = Blob

export type SyncChangesGetError = 'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'

const operationSyncChangesGet: QueryRef<
  SyncChangesGetInput,
  SyncChangesGetOutput,
  SyncChangesGetError
> = {
  id: 'sync_changes_get',
  owner: 'sheets',
  kind: 'query',
  publicName: 'sync.pull',
  bytes: true,
  method: 'GET',
  path: '{node}/sync/changes',
  prefix: '/api/suite/sheets/',
  pathParams: ['node'],
  nodeParams: ['node'],
  entity: null,
  errors: ['DriveNotFound', 'DriveForbidden', 'DriveLocked'],
  loadValidators: async () => (await import('./validators')).validatorsOf('sync_changes_get'),
}

export type SyncChangesPostInput = { node: string; chunk: unknown } & { chunk: Blob }

export type SyncChangesPostOutput = { [key: string]: unknown }

export type SyncChangesPostError = 'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'

const operationSyncChangesPost: MutationRef<
  SyncChangesPostInput,
  SyncChangesPostOutput,
  SyncChangesPostError
> = {
  id: 'sync_changes_post',
  owner: 'sheets',
  kind: 'mutation',
  publicName: 'sync.push',
  method: 'POST',
  path: '{node}/sync/changes',
  prefix: '/api/suite/sheets/',
  pathParams: ['node'],
  nodeParams: ['node'],
  entity: null,
  errors: ['DriveNotFound', 'DriveForbidden', 'DriveLocked'],
  body: 'chunk',
  loadValidators: async () => (await import('./validators')).validatorsOf('sync_changes_post'),
}

export type SyncSessionPostInput = { node: string; chunk: unknown } & { chunk: Blob }

export type SyncSessionPostOutput = { [key: string]: number }

export type SyncSessionPostError = 'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'

const operationSyncSessionPost: MutationRef<
  SyncSessionPostInput,
  SyncSessionPostOutput,
  SyncSessionPostError
> = {
  id: 'sync_session_post',
  owner: 'sheets',
  kind: 'mutation',
  publicName: 'sync.startSession',
  method: 'POST',
  path: '{node}/sync/session',
  prefix: '/api/suite/sheets/',
  pathParams: ['node'],
  nodeParams: ['node'],
  entity: null,
  errors: ['DriveNotFound', 'DriveForbidden', 'DriveLocked'],
  body: 'chunk',
  loadValidators: async () => (await import('./validators')).validatorsOf('sync_session_post'),
}

export type SyncCopyGetInput = { node: string; rev: string; file: string }

export type SyncCopyGetOutput = Blob

export type SyncCopyGetError = 'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'

const operationSyncCopyGet: QueryRef<SyncCopyGetInput, SyncCopyGetOutput, SyncCopyGetError> = {
  id: 'sync_copy_get',
  owner: 'sheets',
  kind: 'query',
  publicName: 'sync.copyFile',
  bytes: true,
  method: 'GET',
  path: '{node}/sync/copy/{rev}/{file}',
  prefix: '/api/suite/sheets/',
  pathParams: ['node', 'rev', 'file'],
  nodeParams: ['node'],
  entity: null,
  errors: ['DriveNotFound', 'DriveForbidden', 'DriveLocked'],
  loadValidators: async () => (await import('./validators')).validatorsOf('sync_copy_get'),
}

export type SyncVersionPostInput = { node: string; seq: string; chunk: unknown } & { chunk: Blob }

export type SyncVersionPostOutput = { [key: string]: number | string | null }

export type SyncVersionPostError = 'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'

const operationSyncVersionPost: MutationRef<
  SyncVersionPostInput,
  SyncVersionPostOutput,
  SyncVersionPostError
> = {
  id: 'sync_version_post',
  owner: 'sheets',
  kind: 'mutation',
  publicName: 'sync.prepareVersion',
  method: 'POST',
  path: '{node}/sync/versions/{seq}',
  prefix: '/api/suite/sheets/',
  pathParams: ['node', 'seq'],
  nodeParams: ['node'],
  entity: null,
  errors: ['DriveNotFound', 'DriveForbidden', 'DriveLocked'],
  body: 'chunk',
  loadValidators: async () => (await import('./validators')).validatorsOf('sync_version_post'),
}

export type SyncCopiedVersionPostInput = {
  node: string
  source: string
  seq: string
  chunk: unknown
} & { chunk: Blob }

export type SyncCopiedVersionPostOutput = { [key: string]: boolean }

export type SyncCopiedVersionPostError = 'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'

const operationSyncCopiedVersionPost: MutationRef<
  SyncCopiedVersionPostInput,
  SyncCopiedVersionPostOutput,
  SyncCopiedVersionPostError
> = {
  id: 'sync_copied_version_post',
  owner: 'sheets',
  kind: 'mutation',
  publicName: 'sync.startFromVersion',
  method: 'POST',
  path: '{node}/sync/versions/{source}/{seq}',
  prefix: '/api/suite/sheets/',
  pathParams: ['node', 'source', 'seq'],
  nodeParams: ['node'],
  entity: null,
  errors: ['DriveNotFound', 'DriveForbidden', 'DriveLocked'],
  body: 'chunk',
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('sync_copied_version_post'),
}

export type SyncImportNotesGetInput = { node: string }

export type SyncImportNotesGetOutput = Blob

export type SyncImportNotesGetError = 'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'

const operationSyncImportNotesGet: QueryRef<
  SyncImportNotesGetInput,
  SyncImportNotesGetOutput,
  SyncImportNotesGetError
> = {
  id: 'sync_import_notes_get',
  owner: 'sheets',
  kind: 'query',
  publicName: 'sync.importNotes',
  bytes: true,
  method: 'GET',
  path: '{node}/sync/import-notes',
  prefix: '/api/suite/sheets/',
  pathParams: ['node'],
  nodeParams: ['node'],
  entity: null,
  errors: ['DriveNotFound', 'DriveForbidden', 'DriveLocked'],
  loadValidators: async () => (await import('./validators')).validatorsOf('sync_import_notes_get'),
}

export type SyncPreviewGetInput = { node: string }

export type SyncPreviewGetOutput = Blob

export type SyncPreviewGetError = 'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'

const operationSyncPreviewGet: QueryRef<
  SyncPreviewGetInput,
  SyncPreviewGetOutput,
  SyncPreviewGetError
> = {
  id: 'sync_preview_get',
  owner: 'sheets',
  kind: 'query',
  publicName: 'sync.preview',
  bytes: true,
  method: 'GET',
  path: '{node}/sync/preview',
  prefix: '/api/suite/sheets/',
  pathParams: ['node'],
  nodeParams: ['node'],
  entity: null,
  errors: ['DriveNotFound', 'DriveForbidden', 'DriveLocked'],
  loadValidators: async () => (await import('./validators')).validatorsOf('sync_preview_get'),
}

export type GetSheetInput = { name: string; compressed?: 0 | 1 }

export type GetSheetOutput = {
  name: string
  title: string
  can_write: boolean
  sheets_data: string | null
  owner: string
  node: string
}

export type GetSheetError = never

const operationGetSheet: QueryRef<GetSheetInput, GetSheetOutput, GetSheetError> = {
  id: 'get_sheet',
  owner: 'sheets',
  kind: 'query',
  publicName: 'documents.get',
  envelope: 'message',
  method: 'GET',
  path: '/api/method/suite.sheets.api.get_sheet',
  prefix: '/api/suite/sheets/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_sheet'),
}

export type GetConversionInput = { name: string }

export type GetConversionOutput = {
  state: 'converted' | 'pending' | 'refused'
  outcome?: string
  reason?: string
}

export type GetConversionError = never

const operationGetConversion: QueryRef<
  GetConversionInput,
  GetConversionOutput,
  GetConversionError
> = {
  id: 'get_conversion',
  owner: 'sheets',
  kind: 'query',
  publicName: 'documents.conversion',
  envelope: 'message',
  method: 'GET',
  path: '/api/method/suite.sheets.api.get_conversion',
  prefix: '/api/suite/sheets/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_conversion'),
}

export type GetAiSettingsInput = Record<string, never>

export type GetAiSettingsOutput = { enabled: boolean; model: string; keyIsSet: boolean }

export type GetAiSettingsError = never

const operationGetAiSettings: QueryRef<
  GetAiSettingsInput,
  GetAiSettingsOutput,
  GetAiSettingsError
> = {
  id: 'get_ai_settings',
  owner: 'sheets',
  kind: 'query',
  publicName: 'assistant.settings',
  envelope: 'message',
  method: 'GET',
  path: '/api/method/suite.sheets.api.get_ai_settings',
  prefix: '/api/suite/sheets/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_ai_settings'),
}

export type SaveAiSettingsInput = { api_key?: string; enabled?: 0 | 1; model?: string }

export type SaveAiSettingsOutput = { enabled: boolean; model: string; keyIsSet: boolean }

export type SaveAiSettingsError = never

const operationSaveAiSettings: MutationRef<
  SaveAiSettingsInput,
  SaveAiSettingsOutput,
  SaveAiSettingsError
> = {
  id: 'save_ai_settings',
  owner: 'sheets',
  kind: 'mutation',
  publicName: 'assistant.updateSettings',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.sheets.api.save_ai_settings',
  prefix: '/api/suite/sheets/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('save_ai_settings'),
}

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

export type AiAssistError = never

const operationAiAssist: QueryRef<AiAssistInput, AiAssistOutput, AiAssistError> = {
  id: 'ai_assist',
  owner: 'sheets',
  kind: 'query',
  publicName: 'assistant.ask',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.sheets.api.ai_assist',
  prefix: '/api/suite/sheets/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('ai_assist'),
}

export type GetLinkPreviewOutputLinkFailure = { error: true }

export type GetLinkPreviewOutputLinkPreview = {
  title: string
  description: string
  favicon: string
  host: string
}

export type GetLinkPreviewInput = { url: string }

export type GetLinkPreviewOutput = GetLinkPreviewOutputLinkPreview | GetLinkPreviewOutputLinkFailure

export type GetLinkPreviewError = never

const operationGetLinkPreview: QueryRef<
  GetLinkPreviewInput,
  GetLinkPreviewOutput,
  GetLinkPreviewError
> = {
  id: 'get_link_preview',
  owner: 'sheets',
  kind: 'query',
  publicName: 'links.preview',
  envelope: 'message',
  method: 'GET',
  path: '/api/method/suite.sheets.link_preview.get_link_preview',
  prefix: '/api/suite/sheets/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_link_preview'),
}

export const api = {
  spreadsheets: {
    create: operationSpreadsheetCreate,
    writeCells: operationSpreadsheetCellsWrite,
    appendRows: operationSpreadsheetRowsAppend,
    addSheet: operationSpreadsheetSheetAdd,
    setRowHeights: operationSpreadsheetRowHeightsSet,
    applySteps: operationSpreadsheetStepsApply,
    read: operationSpreadsheetRead,
    readValues: operationSpreadsheetValues,
    describe: operationSpreadsheetDescribe,
    downloadXlsx: operationSpreadsheetXlsx,
    saveXlsx: operationSpreadsheetXlsxSave,
  },
  agentGuide: {
    read: operationAgentGuide,
  },
  sync: {
    open: operationSyncGet,
    pull: operationSyncChangesGet,
    push: operationSyncChangesPost,
    startSession: operationSyncSessionPost,
    copyFile: operationSyncCopyGet,
    prepareVersion: operationSyncVersionPost,
    startFromVersion: operationSyncCopiedVersionPost,
    importNotes: operationSyncImportNotesGet,
    preview: operationSyncPreviewGet,
  },
  documents: {
    get: operationGetSheet,
    conversion: operationGetConversion,
  },
  assistant: {
    settings: operationGetAiSettings,
    updateSettings: operationSaveAiSettings,
    ask: operationAiAssist,
  },
  links: {
    preview: operationGetLinkPreview,
  },
} as const
