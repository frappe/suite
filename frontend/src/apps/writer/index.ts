import type { DocumentTypeDefinition } from '@/platform/contracts'
import { translate as __ } from '@/platform/translation'

export const writerDocument: DocumentTypeDefinition = {
  key: 'writer',
  contentDoctype: 'Writer Document',
  newLabel: () => __('Document'),
  icon: 'writer',
  hasTemplates: true,
  loadSurface: async () => (await import('@/apps/writer/surface/WriterSurface.vue')).default,
  focusable: true,
  loadOpeningEditor: async () => (await import('@/apps/writer/opening/OpeningEditor.vue')).default,
  loadUnsavedWork: async () => (await import('@/apps/writer/recovery/UnsavedWork.vue')).default,
  listUnsavedCopies: async () => (await import('@/apps/writer/recovery/entries')).copyEntries(),
}
