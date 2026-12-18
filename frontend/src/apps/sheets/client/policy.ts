import type { OwnerRegistration } from '@/platform/server-state'

const effects = {
  save_ai_settings: { invalidates: ['get_ai_settings'] },
  spreadsheet_create: { invalidates: ['drive.node_children', 'drive.view_list'] },
  spreadsheet_cells_write: {
    invalidates: ['spreadsheet_read', 'spreadsheet_values', 'drive.view_list'],
  },
  spreadsheet_rows_append: {
    invalidates: ['spreadsheet_read', 'spreadsheet_values', 'drive.view_list'],
  },
  spreadsheet_sheet_add: {
    invalidates: [
      'spreadsheet_read',
      'spreadsheet_values',
      'spreadsheet_describe',
      'drive.view_list',
    ],
  },
  spreadsheet_row_heights_set: { invalidates: ['drive.view_list'] },
  spreadsheet_steps_apply: {
    invalidates: [
      'spreadsheet_read',
      'spreadsheet_values',
      'spreadsheet_describe',
      'drive.view_list',
    ],
  },
  spreadsheet_xlsx_save: { invalidates: ['drive.node_children', 'drive.view_list'] },
  sync_changes_post: 'none',
  sync_copied_version_post: 'none',
  sync_session_post: 'none',
  sync_version_post: 'none',
} as const

export const registration: OwnerRegistration = {
  policy(reference) {
    if (reference.kind === 'query') return {}
    const effect = Object.entries(effects).find(([id]) => id === reference.id)?.[1]
    if (!effect) throw new TypeError(`Missing sheets effects: ${reference.id}`)
    return { effects: effect }
  },
}
