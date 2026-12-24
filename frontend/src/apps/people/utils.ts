import { toast } from 'frappe-ui'

import { htmlText } from '@/platform/htmlText'
import { translate as __ } from '@/platform/translation'

export const raiseToast = (message: string, type = 'success') => {
  if (type === 'success') return toast.success(message)

  toast.error(htmlText(message) || __('Could not perform the action. Try again later.'))
}

export const extractNameFromEmail = (email: string) =>
  email
    .split('@')[0]
    .replace(/[._-]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
