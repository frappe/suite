import type { DocumentTypeDefinition } from '@/platform/contracts'
import { translate as __ } from '@/platform/translation'

export const sheetsDocument: DocumentTypeDefinition = {
  key: 'sheets',
  contentDoctype: 'Sheet',
  newLabel: () => __('Spreadsheet'),
  icon: 'sheets',
  loadSurface: async () => (await import('@/apps/sheets/surface/SheetsSurface.vue')).default,
  focusable: true,
}
