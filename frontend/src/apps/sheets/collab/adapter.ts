import type { CollabAdapter } from '@/platform/collab'

import { docToHtml } from './html'
import { SCHEMA_VERSION } from './schema'
import { readSavedSelection } from './selection'

export const SHEETS_APP = 'sheets'

export const sheetsAdapter: CollabAdapter = {
  app: SHEETS_APP,
  schemaVersion: SCHEMA_VERSION,
  toPeerPosition: readSavedSelection,
  toHtml: docToHtml,
}
