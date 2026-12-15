import type { DocumentTypeDefinition } from '@/platform/contracts'
import { translate as __ } from '@/platform/translation'

export const drawDocument: DocumentTypeDefinition = {
  key: 'draw',
  contentDoctype: 'Drawing',
  newLabel: () => __('Drawing'),
  icon: 'draw',
  focusable: true,
  loadSurface: async () => (await import('./surface/DrawSurface.vue')).default,
}
