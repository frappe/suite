import { toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

const MAX_COMMENT_BYTES = 65_535

export function fitsInComment(text: string) {
  const isFitting = new TextEncoder().encode(text).length <= MAX_COMMENT_BYTES
  if (!isFitting) {
    toast.error(__('This comment is too long. Shorten it and try again.'))
  }

  return isFitting
}
