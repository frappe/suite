import { toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

export function offerUnaddedText(text: string): void {
  if (!text.trim()) return
  toast.warning(__('You can no longer edit this drawing, so your text was not added.'), {
    duration: Number.POSITIVE_INFINITY,
    action: {
      label: __('Copy text'),
      onClick: () => void navigator.clipboard.writeText(text).catch(() => {}),
    },
  })
}
