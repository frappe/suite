import { inject } from 'vue'

import { getAttachmentUrl } from '@/apps/slides/utils/mediaUploads'

type TemplateMediaUrl = (id: string) => string

export function useMediaUrl() {
  const templateMediaUrl = inject<TemplateMediaUrl | null>('templateMediaUrl', null)
  return (src: string): string => templateMediaUrl?.(src) || getAttachmentUrl(src)
}
